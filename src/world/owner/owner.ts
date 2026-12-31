// Beibei in three.js: the worker's meshes (head, torso, legs, bodice, skirt, hair and a
// hand), a face painted on in the shader, a silver tiara, earrings, a necklace and two
// arms. Everything inside is in toy units; the root scales the figure up to the room.
//
// The head turns about a point low in the neck. The face mesh and the hair bend with
// it smoothly: each vertex follows the head by a weight that fades out down the neck,
// so there is no seam. The arms are tubes rebuilt every frame around a two-bone chain,
// solved with a little inverse kinematics, so a hand can rest on the lap or reach over
// and stroke Yomi's cheek wherever Yomi's head happens to be.

import * as THREE from 'three';
import gsap from 'gsap';
import type { MeshData } from '../cat/mesher';
import type { Fn } from '../cat/sdf';
import type { OwnerResult } from './owner.worker';
import { FACE, faceFront, hairField, OWNER, SCALE, skirtField, surfaceBelow, torsoField } from './shape';

/** Where the hand should be at one moment of a stroke, in world space. */
export interface Touch {
    point: THREE.Vector3;   // on Yomi's skin, under the fur
    normal: THREE.Vector3;  // out of the fur
    along: THREE.Vector3;   // the way the stroke goes
}

const v3 = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
const H = v3(OWNER.head);
const PIVOT = v3(OWNER.headPivot);
const HIPS = v3(OWNER.hips);
const PALM = v3(OWNER.palm);
const UPPER = OWNER.upperArm, FORE = OWNER.forearm;
const CONTACT = 0.024; // from Yomi's skin to the middle of the palm: fur, then the palm itself

const COLORS = {
    skin: '#fcd9ca', blush: '#f59a98', brow: '#a0705f', lash: '#2b1a13', mouthLine: '#b0504c', mouth: '#8c3838', tongue: '#ee8f8c',
    iris: '#74401f', irisDark: '#2a150c', irisLight: '#d2955a', pupil: '#180c06', sclera: '#fbf7f4',
    hair: '#c79f8a', hairLight: '#f7d6cf',
    dress: '#bcd6ef', ruffle: '#fbfaf7', silver: '#eef0f4', gem: '#2f6fe6', crystal: '#f2f6ff',
};

type FaceUniforms = { uLid: { value: number }; uHappy: { value: number }; uLook: { value: THREE.Vector2 } };

export class Owner {
    readonly root = new THREE.Group();
    readonly hitTargets: THREE.Mesh[] = [];
    readonly stats: OwnerResult['stats'];

    private readonly upper = new THREE.Group();    // pivots at the hips, leans
    private readonly content = new THREE.Group();  // model space, inside `upper`
    private readonly headRest = new THREE.Group(); // head space, where the head sits at rest
    private readonly head = new THREE.Group();     // head space, turned about the pivot
    private readonly headM = { value: new THREE.Matrix4() };
    private readonly hairM = { value: new THREE.Matrix4() };
    private readonly fadeU = { value: 0 };
    private readonly faceU: FaceUniforms = { uLid: { value: 0 }, uHappy: { value: 0 }, uLook: { value: new THREE.Vector2() } };
    private readonly flags = new Map<THREE.Mesh, { shadow: boolean; noAO: boolean }>();
    private readonly arms: Arm[] = [];

    private readonly state = { reach: 0, stroke: 0, happy: 0, lean: 0, wave: 0 };
    private waving = false;
    private readonly waveAt = new THREE.Vector3();
    private readonly waveNormal = new THREE.Vector3(0, -0.2, -1).normalize(); // the back of the hand, so the palm faces you
    private readonly waveAlong = new THREE.Vector3();
    private readonly blink = { v: 0 };
    private nextBlink = 1.5;
    private nextGlance = 5;
    private glanceUntil = 0;
    private readonly noticed = new THREE.Vector3(); // where the pointer was last moving, near her
    private noticedAt = -10;
    private clock = 0;
    private busy = false;
    private touch: ((u: number, out: Touch) => void) | null = null;
    private readonly side = -1; // the right hand pets
    private watching: THREE.Vector3 | null = null;
    private yaw = 0;
    private pitch = 0;
    private roll = 0;
    private look = new THREE.Vector2();

    // scratch space
    private readonly t = { point: new THREE.Vector3(), normal: new THREE.Vector3(), along: new THREE.Vector3() };
    private readonly tmp = new THREE.Vector3();
    private readonly tmp2 = new THREE.Vector3();
    private readonly q = new THREE.Quaternion();
    private readonly qi = new THREE.Quaternion();
    private readonly qr = new THREE.Quaternion();
    private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
    private readonly m4 = new THREE.Matrix4();

    constructor(data: OwnerResult) {
        this.stats = data.stats;
        const byName = Object.fromEntries(data.meshes.map((m) => [m.name, m]));

        // --- materials ---------------------------------------------------------------------
        const faceSkin = skinMaterial({ head: this.headM, face: this.faceU });
        const skin = skinMaterial({});
        const cloth = noFireflies(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, specularIntensity: 0.35, sheen: 0.8, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.45 }));
        const satin = noFireflies(new THREE.MeshPhysicalMaterial({ color: COLORS.ruffle, roughness: 0.45, sheen: 0.8, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.35 }));
        const hair = hairMaterial(this.hairM);
        const silver = new THREE.MeshStandardMaterial({ color: COLORS.silver, metalness: 1, roughness: 0.16 });
        const gem = gemMaterial(COLORS.gem), crystal = gemMaterial(COLORS.crystal);

        // --- hierarchy -----------------------------------------------------------------------
        this.root.scale.setScalar(SCALE);
        this.upper.position.copy(HIPS);
        this.content.position.copy(HIPS).negate();
        this.headRest.position.copy(H);
        this.root.add(this.upper);
        this.upper.add(this.content);
        this.content.add(this.headRest);
        this.headRest.add(this.head);

        // --- the worker's meshes -----------------------------------------------------------------
        // the head, which bends down the neck; its face is painted on in the shader
        const faceGeo = geometryOf(byName.face);
        const weights = new Float32Array(byName.face.position.length / 3);
        for (let i = 0; i < weights.length; i++) weights[i] = smooth(-0.2, -0.1, byName.face.position[i * 3 + 1]);
        faceGeo.setAttribute('aHead', new THREE.BufferAttribute(weights, 1));
        faceGeo.setAttribute('aHairAO', new THREE.BufferAttribute(byName.face.fur, 1));
        this.headRest.add(new THREE.Mesh(faceGeo, faceSkin));

        // torso and bodice lean; legs and skirt stay on the cushion
        const blue = new THREE.Color(COLORS.dress), white = new THREE.Color(COLORS.ruffle);
        const clothGeo = (m: MeshData) => {
            const g = geometryOf(m);
            paint(g, m, (c, _w, w) => c.copy(blue).lerp(white, w));
            return g;
        };
        this.content.add(new THREE.Mesh(geometryOf(byName.torso), skin), new THREE.Mesh(clothGeo(byName.bodice), cloth));
        this.root.add(new THREE.Mesh(geometryOf(byName.legs), skin), new THREE.Mesh(clothGeo(byName.skirt), cloth));

        // hair, which bends with the head down to the jaw and lies on the shoulders below it
        const hairMesh = new THREE.Mesh(hairGeometry(byName.hair), hair);
        this.content.add(hairMesh);

        // --- a silver tiara, earrings and a necklace ------------------------------------------------
        const hairSdf = hairField();
        this.head.add(buildTiara(hairSdf, silver, gem, crystal));
        for (const s of [-1, 1]) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0032, 0.0009, 6, 16), silver);
            ring.position.set(s * 0.134, -0.066, 0.001);
            ring.rotation.y = Math.PI / 2;
            const drop = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), crystal);
            drop.scale.set(0.0036, 0.0062, 0.0036);
            drop.position.set(s * 0.134, -0.0755, 0.001);
            this.head.add(ring, drop);
        }
        const torso = torsoField();
        const chain: THREE.Vector3[] = [];
        for (let k = 0; k < 32; k++) {
            const a = (k / 32) * Math.PI * 2;
            const fr = Math.max(0, Math.cos(a));
            chain.push(onSurface(torso, new THREE.Vector3(Math.sin(a) * 0.036, 0.304 - Math.pow(fr, 2.5) * 0.022, -0.017 + Math.cos(a) * 0.036), 0.0012));
        }
        this.content.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(chain, true), 160, 0.0009, 5, true), silver));
        const pendant = new THREE.Group();
        const pAt = onSurface(torso, new THREE.Vector3(0, 0.273, 0.06), 0.0032);
        pendant.position.copy(pAt);
        pendant.lookAt(this.tmp.copy(pAt).add(gradient(torso, pAt)));
        // a little blue heart set in silver
        const frame = new THREE.Mesh(heartGeometry(0.0066, 0.0016), silver);
        const stone = new THREE.Mesh(heartGeometry(0.0051, 0.0022), gem);
        stone.position.set(0, -0.0002, 0.0011);
        const bail = new THREE.Mesh(new THREE.TorusGeometry(0.0021, 0.0007, 6, 12), silver);
        bail.position.y = 0.0071;
        pendant.add(frame, stone, bail);
        this.content.add(pendant);
        // a little white bow where the bodice dips in the middle
        const bow = new THREE.Group();
        const lobe = new THREE.SphereGeometry(1, 12, 8);
        for (const s of [-1, 1]) {
            const l = new THREE.Mesh(lobe, satin);
            l.scale.set(0.0058, 0.0038, 0.002);
            l.position.set(s * 0.0052, 0, 0);
            l.rotation.z = s * 0.3;
            bow.add(l);
        }
        const knot = new THREE.Mesh(lobe, satin);
        knot.scale.setScalar(0.0024);
        bow.add(knot);
        bow.position.copy(onSurface(torso, new THREE.Vector3(0, 0.25, 0.07), 0.0062));
        this.content.add(bow);

        // --- arms and hands -------------------------------------------------------------------------------
        const handGeo = geometryOf(byName.hand);
        const skirt = skirtField();
        for (const s of [-1, 1]) {
            const arm = new Arm(s, v3(OWNER.shoulders[s < 0 ? 0 : 1]), handGeo, skin, skin);
            // resting on the lap: palm down, fingers forward and a little in
            const x = s * 0.05, z = 0.07;
            const y = surfaceBelow(skirt, x, z) ?? 0.13;
            arm.restPoint.set(x, y + 0.0095, z);
            arm.restNormal.set(s * 0.15, 1, 0).normalize();
            arm.restAlong.set(-s * 0.4, -0.12, 1).normalize();
            this.content.add(arm.tube, arm.hand);
            this.arms.push(arm);
        }

        this.root.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
        // the locks would throw hard shadows over the painted face, so the face takes none
        this.headRest.traverse((c) => { if ((c as THREE.Mesh).material === faceSkin) c.receiveShadow = false; });

        // everything dissolves in together; shadows and AO wait until there is a body to cast them
        const seen = new Set<THREE.Material>();
        this.root.traverse((c) => {
            const mesh = c as THREE.Mesh;
            if (!mesh.isMesh) return;
            this.flags.set(mesh, { shadow: mesh.castShadow, noAO: !!mesh.userData.noAO });
            const m = mesh.material as THREE.Material;
            if (seen.has(m)) return;
            seen.add(m);
            fadeable(m, this.fadeU);
        });

        // --- simple shapes for picking, so the pointer never tests a hundred thousand triangles -------
        const hidden = new THREE.MeshBasicMaterial({ visible: false });
        const headProxy = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 8), hidden);
        headProxy.position.set(0, 0.01, -0.005);
        this.head.add(headProxy);
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.12, 4, 10), hidden);
        body.position.set(0, 0.22, -0.012);
        this.content.add(body);
        const lap = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), hidden);
        lap.scale.set(0.19, 0.09, 0.2);
        lap.position.set(0, 0.05, 0);
        this.root.add(lap);
        this.hitTargets.push(headProxy, body, lap);

        this.setFade(0);
        this.update(0, 0, null);
    }

    /** 0 = gone, 1 = all there; in between, a fine dissolve. */
    setFade(k: number) {
        k = Math.min(1, Math.max(0, k));
        this.fadeU.value = k;
        this.root.visible = k > 0.001;
        for (const [mesh, f] of this.flags) {
            mesh.castShadow = f.shadow && k > 0.5;
            mesh.userData.noAO = f.noAO || k < 0.999;
        }
    }

    get fade() { return this.fadeU.value; }

    /** Place the human (on the cushion), facing `yaw`. */
    place(at: THREE.Vector3, yaw: number) {
        this.root.position.copy(at);
        this.root.rotation.y = yaw;
        this.root.updateMatrixWorld(true);
    }

    get petting() { return this.busy; }

    /** Somewhere to look (usually Yomi's face), in world space. */
    watch(point: THREE.Vector3 | null) {
        this.watching = point;
    }

    /** The pointer moved here (world space): her eyes follow it for a moment, then go back to Yomi. */
    notice(point: THREE.Vector3) {
        this.noticed.copy(point);
        this.noticedAt = this.clock;
    }

    /** Hi! The hand away from Yomi comes up beside her face and waves, with a big closed-eye smile. */
    waveHello() {
        if (this.waving) return;
        this.waving = true;
        this.glance(2.6);
        const st = this.state;
        gsap.timeline({ onComplete: () => { this.waving = false; } })
            .to(st, { wave: 1, duration: 0.55, ease: 'power2.out' })
            .to(st, { happy: Math.max(st.happy, 1), duration: 0.3, ease: 'power2.out' }, 0.35)
            .to(st, { happy: 0, duration: 0.4, ease: 'power2.inOut' }, 1.5)
            .to(st, { wave: 0, duration: 0.65, ease: 'power2.inOut' }, 1.9);
    }

    /** Look up at whoever is watching, for a moment: hello. */
    glance(seconds = 1.8) {
        this.glanceUntil = this.clock + seconds;
        this.nextGlance = this.clock + seconds + 5;
    }

    /** The middle of the face, in world space, for Yomi to look up at. */
    facePoint(out = new THREE.Vector3()) {
        this.head.updateWorldMatrix(true, false);
        return this.head.localToWorld(out.set(0, -0.035, 0.12));
    }

    /** Reach over and stroke. `touch(u, out)` says where the hand goes, u = 0…1 along the stroke. */
    pet(touch: (u: number, out: Touch) => void, strokes = 3) {
        if (this.busy) return null;
        this.busy = true;
        this.touch = touch;
        const st = this.state;
        const tl = gsap.timeline({ onComplete: () => { this.busy = false; this.touch = null; } });
        tl.to(st, { reach: 1, lean: 1, duration: 0.75, ease: 'power2.inOut' })
          .to(st, { happy: 1, duration: 0.45, ease: 'power2.out' }, 0.5)
          .fromTo(st, { stroke: 0 }, { stroke: strokes, duration: strokes * 0.85, ease: 'none' }, 0.75)
          .to(st, { happy: 0, duration: 0.5, ease: 'power2.inOut' }, '>-0.15')
          .to(st, { reach: 0, lean: 0, duration: 0.8, ease: 'power2.inOut' }, '<');
        return tl;
    }

    update(dt: number, time: number, camera: THREE.Camera | null) {
        if (!this.root.visible && camera) return;
        this.clock = time;
        const st = this.state;
        const k = (rate: number) => 1 - Math.exp(-dt * rate);

        // breathing, and a lean towards Yomi while petting
        const breath = Math.sin(time * 1.3);
        this.upper.scale.set(1 + breath * 0.004, 1 + breath * 0.006, 1 + breath * 0.004);
        this.upper.rotation.set(0.02 + st.lean * 0.17, 0.035 - 0.1 * st.lean, 0.012 - this.side * st.lean * 0.09);

        // gaze: Yomi, with a glance at whoever is watching now and then
        if (time > this.nextGlance && !this.busy) {
            this.glanceUntil = time + 1.8;
            this.nextGlance = time + 6 + Math.random() * 5;
        }
        const target = this.busy ? this.watching
            : camera && time < this.glanceUntil ? camera.position
            : time - this.noticedAt < 1.6 ? this.noticed // the pointer, while it moves
            : this.watching;
        let tYaw = 0, tPitch = 0.1;
        if (target) {
            this.headRest.updateWorldMatrix(true, false);
            const p = this.headRest.worldToLocal(this.tmp.copy(target));
            tYaw = THREE.MathUtils.clamp(Math.atan2(p.x, p.z), -1.1, 1.1);
            tPitch = THREE.MathUtils.clamp(Math.atan2(-p.y, Math.hypot(p.x, p.z)), -0.5, 0.85);
        }
        const settle = dt === 0 ? 1 : k(3.5);
        this.yaw += (tYaw * 0.45 - this.yaw) * settle;
        this.pitch += (tPitch * 0.5 - this.pitch) * settle; // the head goes part of the way, the eyes do the rest
        this.roll += (0.06 - this.side * st.happy * 0.12 - this.roll) * (dt === 0 ? 1 : k(4)); // a little tilt, more when happy
        this.euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
        this.head.quaternion.setFromEuler(this.euler);
        this.head.position.copy(PIVOT).sub(this.tmp2.copy(PIVOT).applyQuaternion(this.head.quaternion));
        this.head.updateMatrix();
        this.headM.value.copy(this.head.matrix);
        this.hairM.value.makeTranslation(H.x, H.y, H.z).multiply(this.head.matrix).multiply(this.m4.makeTranslation(-H.x, -H.y, -H.z));

        // eyes: the irises go the rest of the way to the target
        const lx = THREE.MathUtils.clamp((tYaw - this.yaw) * 0.55, -0.24, 0.24);
        const ly = THREE.MathUtils.clamp(-(tPitch - this.pitch) * 0.5, -0.16, 0.12);
        const ek = dt === 0 ? 1 : k(14);
        this.look.x += (lx - this.look.x) * ek;
        this.look.y += (ly - this.look.y) * ek;
        this.faceU.uLook.value.copy(this.look);

        // blinking, and happy closed eyes with an open smile while petting
        if (time > this.nextBlink) {
            gsap.timeline().to(this.blink, { v: 1, duration: 0.07, ease: 'power2.in' }).to(this.blink, { v: 0, duration: 0.13, ease: 'power2.out' });
            this.nextBlink = time + 2.5 + Math.random() * 3.5;
        }
        const happy = smooth(0.15, 0.85, st.happy);
        this.faceU.uHappy.value = happy;
        this.faceU.uLid.value = Math.max(this.blink.v, happy);

        // arms
        this.content.updateWorldMatrix(true, false);
        this.qi.copy(this.content.getWorldQuaternion(this.q)).invert();
        this.qr.copy(this.upper.quaternion).invert();
        for (const arm of this.arms) {
            // the rest pose lives on the lap, which does not lean: undo the lean for it
            const rest = arm.workRest.copy(arm.restPoint).sub(HIPS).applyQuaternion(this.qr).add(HIPS);
            const restN = arm.workRestNormal.copy(arm.restNormal).applyQuaternion(this.qr);
            const restA = arm.workRestAlong.copy(arm.restAlong).applyQuaternion(this.qr);
            if (arm.side === this.side && this.touch && st.reach > 0) {
                const u = 0.5 - 0.5 * Math.cos(Math.PI * st.stroke);
                this.touch(u, this.t);
                const p = this.content.worldToLocal(this.tmp.copy(this.t.point));
                const n = this.tmp2.copy(this.t.normal).applyQuaternion(this.qi).normalize();
                const along = arm.workAlong.copy(this.t.along).applyQuaternion(this.qi);
                along.addScaledVector(n, -along.dot(n)).normalize();
                arm.workPoint.copy(p).addScaledVector(n, CONTACT);
                arm.workNormal.copy(n);
                arm.blendTo(rest, restN, restA, arm.workPoint, arm.workNormal, along, st.reach);
            } else if (arm.side === -this.side && st.wave > 0) {
                // waving: the hand up by her cheek, rocking side to side from the wrist
                const rock = Math.sin(time * 8.5) * 0.42;
                this.waveAt.set(arm.side * 0.165 + Math.sin(time * 8.5) * 0.007, 0.415, 0.07);
                this.waveAlong.set(arm.side * Math.sin(rock), Math.cos(rock), 0);
                arm.blendTo(rest, restN, restA, this.waveAt, this.waveNormal, this.waveAlong, st.wave);
            } else {
                arm.blendTo(rest, restN, restA, rest, restN, restA, 0);
            }
            arm.solve();
        }
    }
}

// --- arms ------------------------------------------------------------------------------------------

const RINGS = 40, SEGS = 16, CAP = 6, CAP_LEN = 0.02;

/** An arm: a tube from the shoulder through the elbow to the wrist, and a hand at the end. */
class Arm {
    readonly tube: THREE.Mesh;
    readonly hand: THREE.Mesh;
    readonly restPoint = new THREE.Vector3();
    readonly restNormal = new THREE.Vector3();
    readonly restAlong = new THREE.Vector3();
    readonly workPoint = new THREE.Vector3();
    readonly workNormal = new THREE.Vector3();
    readonly workAlong = new THREE.Vector3();
    readonly workRest = new THREE.Vector3();
    readonly workRestNormal = new THREE.Vector3();
    readonly workRestAlong = new THREE.Vector3();

    private readonly pos: Float32Array;
    private readonly nrm: Float32Array;
    private readonly geo = new THREE.BufferGeometry();
    private readonly pole: THREE.Vector3;
    private readonly qa = new THREE.Quaternion();
    private readonly qb = new THREE.Quaternion();
    private readonly m4 = new THREE.Matrix4();
    private readonly palmAt = new THREE.Vector3();
    private readonly v = Array.from({ length: 14 }, () => new THREE.Vector3());
    private readonly ringP = Array.from({ length: RINGS }, () => new THREE.Vector3());
    private readonly ringT = Array.from({ length: RINGS }, () => new THREE.Vector3());
    private readonly ringS = new Float32Array(RINGS);
    private readonly table = new Float32Array(9);

    constructor(readonly side: number, readonly shoulder: THREE.Vector3, handGeo: THREE.BufferGeometry, handMat: THREE.Material, skin: THREE.Material) {
        const n = RINGS * (SEGS + 1);
        this.pos = new Float32Array(n * 3);
        this.nrm = new Float32Array(n * 3);
        const idx: number[] = [];
        for (let r = 0; r < RINGS - 1; r++)
            for (let s = 0; s < SEGS; s++) {
                const a = r * (SEGS + 1) + s, b = a + SEGS + 1;
                idx.push(a, a + 1, b, a + 1, b + 1, b);
            }
        this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
        this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
        this.geo.setIndex(idx);
        this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.25, 0.05), 0.5);
        this.tube = new THREE.Mesh(this.geo, skin);
        this.tube.frustumCulled = false;
        this.hand = new THREE.Mesh(handGeo, handMat);
        if (side < 0) this.hand.scale.x = -1; // the model is a left hand
        this.pole = new THREE.Vector3(side * 0.9, -0.45, -0.7).normalize();
    }

    /** Hand frame from the back-of-hand normal and the finger direction. */
    private frame(n: THREE.Vector3, a: THREE.Vector3, out: THREE.Quaternion) {
        const [x, up, fwd] = this.v;
        up.copy(n).normalize();
        fwd.copy(a).addScaledVector(up, -a.dot(up)).normalize();
        x.crossVectors(up, fwd);
        this.m4.makeBasis(x, up, fwd);
        return out.setFromRotationMatrix(this.m4);
    }

    /** Put the middle of the palm between two poses: k = 0 is the first, 1 the second. */
    blendTo(p0: THREE.Vector3, n0: THREE.Vector3, a0: THREE.Vector3, p1: THREE.Vector3, n1: THREE.Vector3, a1: THREE.Vector3, k: number) {
        this.palmAt.lerpVectors(p0, p1, k);
        this.palmAt.y += Math.sin(Math.PI * k) * 0.035; // lift off the lap, come down on Yomi
        this.frame(n0, a0, this.qa);
        this.frame(n1, a1, this.qb);
        this.hand.quaternion.slerpQuaternions(this.qa, this.qb, k);
        // the hand's origin is the wrist
        this.hand.position.copy(this.palmAt).sub(this.v[3].copy(PALM).applyQuaternion(this.hand.quaternion));
    }

    solve() {
        const dir = this.v[4], perp = this.v[5], elbow = this.v[6], wrist = this.v[7];
        wrist.copy(this.hand.position);
        dir.subVectors(wrist, this.shoulder);
        let len = dir.length();
        dir.normalize();
        const reach = UPPER + FORE - 0.001;
        if (len > reach) {
            // out of reach: bring the hand in rather than tear the arm
            this.hand.position.addScaledVector(dir, reach - len);
            wrist.copy(this.hand.position);
            len = reach;
        }
        len = Math.max(len, Math.abs(UPPER - FORE) + 0.005);
        const cosA = (UPPER * UPPER + len * len - FORE * FORE) / (2 * UPPER * len);
        const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
        perp.copy(this.pole).addScaledVector(dir, -this.pole.dot(dir)).normalize();
        elbow.copy(this.shoulder).addScaledVector(dir, UPPER * cosA).addScaledVector(perp, UPPER * sinA);
        this.build(this.shoulder, elbow, wrist);
    }

    /** Rebuild the tube: a dome inside the shoulder, the upper arm, a rounded elbow, the forearm. */
    private build(S: THREE.Vector3, E: THREE.Vector3, W: THREE.Vector3) {
        const dSE = this.v[8], dEW = this.v[9], A = this.v[10], C = this.v[11], a = this.v[12], b = this.v[13];
        dSE.subVectors(E, S);
        const lu = dSE.length();
        dSE.divideScalar(lu);
        dEW.subVectors(W, E);
        const lf = dEW.length();
        dEW.divideScalar(lf);
        const corner = 0.024;
        A.copy(E).addScaledVector(dSE, -Math.min(corner, lu * 0.4));
        C.copy(E).addScaledVector(dEW, Math.min(corner, lf * 0.4));
        const l1 = A.distanceTo(S);
        // the bend: a quadratic curve A → E → C, measured in a few steps
        const bez = (t: number, out: THREE.Vector3) => out.copy(A).multiplyScalar((1 - t) * (1 - t)).addScaledVector(E, 2 * t * (1 - t)).addScaledVector(C, t * t);
        const steps = 8, table = this.table;
        table[0] = 0;
        bez(0, a);
        for (let i = 1; i <= steps; i++) { bez(i / steps, b); table[i] = table[i - 1] + a.distanceTo(b); a.copy(b); }
        const lb = table[steps];
        const l2 = W.distanceTo(C);
        const total = l1 + lb + l2;
        const sElbow = l1 + lb / 2;

        for (let r = 0; r < RINGS; r++) {
            // a dome of CAP rings behind the shoulder joint, then even steps to the wrist
            const s = r < CAP ? -CAP_LEN * Math.cos((Math.PI / 2) * (r / CAP)) : ((r - CAP) / (RINGS - 1 - CAP)) * total;
            this.ringS[r] = s;
            const P = this.ringP[r], T = this.ringT[r];
            if (s < l1) { P.copy(S).addScaledVector(dSE, s); T.copy(dSE); }
            else if (s < l1 + lb) {
                const d = s - l1;
                let i = 1;
                while (i < steps && table[i] < d) i++;
                const t = (i - 1 + (d - table[i - 1]) / Math.max(1e-6, table[i] - table[i - 1])) / steps;
                bez(t, P);
                T.copy(A).multiplyScalar(-2 * (1 - t)).addScaledVector(E, 2 - 4 * t).addScaledVector(C, 2 * t).normalize();
            } else { P.copy(C).addScaledVector(dEW, s - l1 - lb); T.copy(dEW); }
        }

        // cross-section frames, carried back from the wrist so the forearm lines up with the hand
        const X = this.v[0].set(1, 0, 0).applyQuaternion(this.hand.quaternion);
        const Y = this.v[1];
        const nx = this.v[2];
        for (let r = RINGS - 1; r >= 0; r--) {
            const T = this.ringT[r], P = this.ringP[r];
            X.addScaledVector(T, -X.dot(T)).normalize();
            Y.crossVectors(T, X);
            const s = this.ringS[r];
            let rad: number, ex = 1, ey = 1;
            if (s < 0) rad = 0.0235 * Math.sqrt(Math.max(0, 1 - (s / CAP_LEN) ** 2));
            else if (s < sElbow) rad = lerpTable(s / sElbow, [[0, 0.0235], [0.3, 0.022], [1, 0.0188]]);
            else {
                const u = (s - sElbow) / (total - sElbow);
                // soft and round, tapering to the hand's own wrist so there is no step where they meet
                rad = lerpTable(u, [[0, 0.0188], [0.25, 0.0194], [1, 0.0168]]);
                const f = smooth(0.4, 1, u);
                ex = 1 + 0.06 * f; ey = 1 - 0.17 * f;
            }
            const capBend = s < 0 ? Math.asin(Math.min(1, -s / CAP_LEN)) : 0;
            for (let m = 0; m <= SEGS; m++) {
                const th = (m / SEGS) * Math.PI * 2;
                const c = Math.cos(th), sn = Math.sin(th);
                const o = (r * (SEGS + 1) + m) * 3;
                this.pos[o] = P.x + (X.x * c * ex + Y.x * sn * ey) * rad;
                this.pos[o + 1] = P.y + (X.y * c * ex + Y.y * sn * ey) * rad;
                this.pos[o + 2] = P.z + (X.z * c * ex + Y.z * sn * ey) * rad;
                nx.set(X.x * c / ex + Y.x * sn / ey, X.y * c / ex + Y.y * sn / ey, X.z * c / ex + Y.z * sn / ey).normalize();
                if (capBend > 0) nx.multiplyScalar(Math.cos(capBend)).addScaledVector(T, -Math.sin(capBend)).normalize();
                this.nrm[o] = nx.x; this.nrm[o + 1] = nx.y; this.nrm[o + 2] = nx.z;
            }
        }
        this.geo.attributes.position.needsUpdate = true;
        this.geo.attributes.normal.needsUpdate = true;
    }
}

function lerpTable(u: number, t: [number, number][]) {
    if (u <= t[0][0]) return t[0][1];
    for (let i = 1; i < t.length; i++) {
        if (u <= t[i][0]) {
            const f = (u - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
            return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * (f * f * (3 - 2 * f));
        }
    }
    return t[t.length - 1][1];
}

// --- the tiara -------------------------------------------------------------------------------------------

/**
 * A silver tiara: a fine band lying over the hair from above one ear to above the other,
 * with pointed arches standing up from it, a crystal at every point and a blue stone in
 * the middle. Built in head space, from tubes along curves, like wire.
 */
function buildTiara(hair: Fn, silver: THREE.Material, gem: THREE.Material, crystal: THREE.Material) {
    const cl = (v: THREE.Vector3) => v.clone();
    const g = new THREE.Group();
    const onHair = (a: number) => {
        const dir = new THREE.Vector3(Math.sin(a), 1.35, Math.cos(a) * 0.8).normalize();
        let t = 0.3;
        for (let i = 0; i < 160; i++) {
            const d = hair(H.x + dir.x * t, H.y + dir.y * t, H.z + dir.z * t);
            if (d < 2e-5) break;
            t -= Math.max(d * 0.8, 2e-5);
        }
        const p = dir.multiplyScalar(t);
        const n = gradient(hair, cl(p).add(H));
        return { p: p.addScaledVector(n, 0.0024), n };
    };
    const tube = (pts: THREE.Vector3[], r: number, closed = false) =>
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), Math.max(24, pts.length * 12), r, 6, closed), silver);
    const facing = (m: THREE.Object3D, at: THREE.Vector3, n: THREE.Vector3) => { m.position.copy(at); m.lookAt(cl(at).add(n)); return m; };

    const band: THREE.Vector3[] = [];
    for (let i = 0; i <= 30; i++) band.push(onHair(-1.18 + (2.36 * i) / 30).p);
    g.add(tube(band, 0.0026));

    const peaks: [number, number, number][] = [[0, 0.058, 0.22], [0.37, 0.034, 0.15], [0.68, 0.023, 0.13], [0.95, 0.014, 0.1]];
    for (const [a0, h, w] of peaks) {
        for (const a of a0 === 0 ? [0] : [-a0, a0]) {
            const c = onHair(a), l = onHair(a - w), r = onHair(a + w);
            const up = cl(c.n).add(new THREE.Vector3(0, 0.45, 0)).normalize();
            const apex = cl(c.p).addScaledVector(up, h);
            const mid = (b: THREE.Vector3) => cl(b).lerp(apex, 0.5).addScaledVector(up, h * 0.12).addScaledVector(cl(b).sub(c.p), 0.22);
            g.add(tube([l.p, mid(l.p), apex, mid(r.p), r.p], 0.0019));
            // inside each arch, a small loop of wire; in the middle one, the blue stone
            if (a === 0) {
                const at = cl(c.p).addScaledVector(up, h * 0.42);
                g.add(facing(new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0017, 6, 24), silver), at, c.n));
                const stone = facing(new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), gem), cl(at).addScaledVector(c.n, 0.001), c.n);
                stone.scale.set(0.0086, 0.011, 0.005);
                g.add(stone);
            } else {
                g.add(facing(new THREE.Mesh(new THREE.TorusGeometry(h * 0.2, 0.0011, 5, 16), silver), cl(c.p).addScaledVector(up, h * 0.38), c.n));
            }
            const tip = new THREE.Mesh(new THREE.OctahedronGeometry(a === 0 ? 0.0055 : 0.0036, 0), crystal);
            g.add(facing(tip, cl(apex).addScaledVector(up, a === 0 ? 0.0045 : 0.003), c.n));
        }
    }
    // small crystals set along the band between the arches
    for (const a of [-1.06, -0.8, -0.51, -0.18, 0.18, 0.51, 0.8, 1.06]) {
        const b = onHair(a);
        g.add(facing(new THREE.Mesh(new THREE.OctahedronGeometry(0.0027, 0), crystal), cl(b.p).addScaledVector(b.n, 0.0025), b.n));
    }
    g.traverse((m) => { m.userData.noAO = true; });
    return g;
}

// --- materials ------------------------------------------------------------------------------------------

/** A screen-space dither against `uOwnerFade`: pixels drop out evenly, so the figure dissolves in. */
const FADE_HEAD = `uniform float uOwnerFade;
float ownerDither( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
`;
const FADE_MAIN = 'void main() {\n\tif ( ownerDither( gl_FragCoord.xy ) >= uOwnerFade ) discard;';
function fadeable(m: THREE.Material, fade: { value: number }) {
    const before = m.onBeforeCompile.bind(m);
    const key = m.customProgramCacheKey();
    m.onBeforeCompile = (sh, r) => {
        before(sh, r);
        sh.uniforms.uOwnerFade = fade;
        sh.fragmentShader = FADE_HEAD + sh.fragmentShader.replace('void main() {', FADE_MAIN);
    };
    m.customProgramCacheKey = () => key + '|fade';
}

/**
 * A grazing highlight (sheen, clearcoat) can spike in the half-float buffer and survive the
 * MSAA resolve as a single white dot on an edge. Capping what a pixel sends out stops that.
 */
const CLAMP = 'outgoingLight = min( outgoingLight, vec3( 1.6 ) );\n#include <opaque_fragment>';
const CLAMP_SKIN = 'outgoingLight = min( outgoingLight, vec3( 1.25 ) );\n#include <opaque_fragment>';

function noFireflies<M extends THREE.Material>(m: M) {
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', CLAMP); };
    m.customProgramCacheKey = () => 'no-fireflies';
    return m;
}

/** A small bevelled heart, `size` from its middle to the tip, `depth` thick, centred on the origin. */
function heartGeometry(size: number, depth: number) {
    const h = new THREE.Shape();
    h.moveTo(0, -1);
    h.bezierCurveTo(-0.3, -0.62, -1.08, -0.2, -1, 0.38);
    h.bezierCurveTo(-0.92, 0.98, -0.2, 1.06, 0, 0.56);
    h.bezierCurveTo(0.2, 1.06, 0.92, 0.98, 1, 0.38);
    h.bezierCurveTo(1.08, -0.2, 0.3, -0.62, 0, -1);
    const geo = new THREE.ExtrudeGeometry(h, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.22, bevelSize: 0.16, bevelSegments: 4, curveSegments: 18 });
    geo.center();
    geo.scale(size, size, depth / 0.64);
    return geo;
}

function gemMaterial(color: string) {
    return noFireflies(new THREE.MeshPhysicalMaterial({
        color, roughness: 0.12, clearcoat: 0.7, clearcoatRoughness: 0.04, specularIntensity: 0.7, ior: 1.9,
        flatShading: true, emissive: color, emissiveIntensity: 0.18,
    }));
}

const glc = (c: string) => { const k = new THREE.Color(c); return `vec3( ${k.r.toFixed(4)}, ${k.g.toFixed(4)}, ${k.b.toFixed(4)} )`; };
const f = (v: number) => v.toFixed(5);

/**
 * The face, painted on like a toy's: big glossy eyes with sparkles and a dark lash line
 * flicked out at the corner, thin brows, round blush and a small smile. All of it is
 * drawn from the head-space position, so it stays sharp however close the camera comes.
 * The eyes close by bringing the lid line down over them (or up into a happy arc), and
 * the irises follow where she looks. Edges are softened by one pixel, from fwidth.
 */
const FACE_PAINT = `
uniform float uLid;
uniform float uHappy;
uniform vec2 uLook;
float faceEye;
float faceGlint;

float cover( float d, float w ) { return clamp( 0.5 - d / max( w, 1e-6 ), 0.0, 1.0 ); }
float stroke( vec2 p, vec2 a, vec2 b, float r0, float r1 ) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp( dot( pa, ba ) / dot( ba, ba ), 0.0, 1.0 );
    return length( pa - ba * h ) - mix( r0, r1, h );
}
/** the eye's shut line: a soft curve down, or an arc up when happy */
float shutLine( float u ) { return mix( -0.42 + 0.26 * u * u, -0.12 - 0.5 * u * u, uHappy ); }
/** the upper lid's edge, from u = -1 (inner corner) to 1 (outer) */
float lidLine( float u ) { return mix( 0.82 + 0.05 * u - 0.33 * u * u, shutLine( u ), uLid ); }

vec3 paintEye( vec3 col, vec3 p, float s ) {
    vec3 n = normalize( vec3( s * 0.3, 0.02, 1.0 ) );
    vec3 ex = normalize( cross( vec3( 0.0, 1.0, 0.0 ), n ) );
    vec3 ey = cross( n, ex );
    vec3 d = p - vec3( s * ${f(-FACE.eye.x)}, ${f(FACE.eye.y)}, ${f(EYE_Z())} );
    vec2 qs = vec2( dot( d, ex ), dot( d, ey ) ) / vec2( ${f(FACE.eye.a)}, ${f(FACE.eye.b)} ); // as seen: +x is her left
    vec2 q = vec2( s * qs.x, qs.y );                                                          // +x is the outer corner
    float w = length( fwidth( q ) ) * 0.8;
    float near = step( -0.04, dot( d, n ) );

    // the eye: inside its outline, under the upper lid, above the lower one as it shuts
    float top = lidLine( q.x );
    float r = length( q );
    float dOut = max( r - 1.0, q.y - top );
    float dEye = max( dOut, mix( -2.0, shutLine( q.x ), uLid ) - q.y );
    float inEye = cover( dEye, w ) * near;

    // the iris: dark under the lid, glowing warm at the bottom, a darker rim; the pupil; the white
    vec2 ic = vec2( s * uLook.x, uLook.y - 0.08 );
    vec2 iq = ( q - ic ) / vec2( 0.76, 0.9 );
    float ir = length( iq );
    vec3 iris = mix( ${glc(COLORS.iris)}, ${glc(COLORS.irisDark)}, smoothstep( -0.05, 0.75, iq.y ) );
    iris = mix( iris, ${glc(COLORS.irisLight)}, smoothstep( -0.2, -0.85, iq.y ) * 0.9 );
    iris *= 0.93 + 0.09 * sin( atan( iq.y, iq.x ) * 16.0 ) * smoothstep( 0.35, 0.85, ir );
    iris = mix( iris, ${glc(COLORS.irisDark)}, smoothstep( 0.8, 1.0, ir ) * 0.75 );
    float pr = length( ( q - ic - vec2( 0.0, 0.05 ) ) / vec2( 0.34, 0.44 ) );
    iris = mix( iris, ${glc(COLORS.pupil)}, cover( pr - 1.0, w * 2.6 ) );
    vec3 white = ${glc(COLORS.sclera)} * ( 1.0 - 0.28 * smoothstep( top - 0.5, top, q.y ) );
    vec3 eye = mix( white, iris, cover( ir - 1.0, w * 1.2 ) );
    // sparkles, the same on both eyes, as if from a window up to the left
    vec2 hs = qs - vec2( uLook.x, uLook.y - 0.08 );
    float sp = cover( length( ( hs - vec2( -0.3, 0.3 ) ) / vec2( 0.25, 0.2 ) ) - 1.0, w * 4.5 );
    sp = max( sp, 0.9 * cover( length( hs - vec2( 0.3, -0.42 ) ) - 0.11, w ) );
    sp = max( sp, 0.75 * cover( length( hs - vec2( -0.08, -0.6 ) ) - 0.05, w ) );
    eye = mix( eye, vec3( 1.0 ), sp );
    col = mix( col, eye, inEye );
    faceEye = max( faceEye, inEye );
    faceGlint = max( faceGlint, sp * inEye );

    // the upper lash line round the top of the eye, thickest towards the outer corner
    // (only where the outline faces up: along the lid, or round the corner of the eye)
    float up = r - 1.0 > q.y - top ? q.y / max( r, 1e-4 ) : 1.0;
    float th = mix( 0.075, 0.17, smoothstep( -0.7, 0.85, q.x ) );
    float lash = cover( abs( dOut - th * 0.5 + 0.035 ) - th * 0.5, w ) * smoothstep( 0.3, 0.5, up ) * smoothstep( -1.02, -0.84, q.x );
    // a flick out at the corner, and two little lashes
    vec2 fb = mix( vec2( 0.8, 0.65 ), vec2( 0.94, shutLine( 0.94 ) + 0.06 ), uLid );
    lash = max( lash, cover( stroke( q, fb, fb + vec2( 0.5, 0.02 ), 0.06, 0.005 ), w ) );
    float few = 1.0 - uLid * uHappy;
    for ( int i = 0; i < 2; i++ ) {
        float u = i == 0 ? 0.5 : 0.74;
        vec2 b = vec2( u, min( lidLine( u ), sqrt( max( 0.0, 1.0 - u * u ) ) ) + 0.1 );
        lash = max( lash, few * cover( stroke( q, b, b + ( i == 0 ? vec2( 0.08, 0.2 ) : vec2( 0.15, 0.17 ) ), 0.04, 0.005 ), w ) );
    }
    // a faint line along the bottom, towards the outer corner
    float low = cover( abs( r - 1.02 ) - 0.016, w ) * smoothstep( -0.15, -0.45, q.y / max( r, 1e-4 ) ) * smoothstep( -0.1, 0.5, q.x ) * ( 1.0 - uLid );
    col = mix( col, ${glc(COLORS.brow)}, low * 0.6 * near );
    col = mix( col, ${glc(COLORS.lash)}, lash * near );

    // the brow: thin, lifting a little when she smiles
    float yb = 1.36 + 0.26 * cos( q.x * 1.3 ) - 0.06 * q.x + uHappy * 0.12;
    float tb = mix( 0.05, 0.02, smoothstep( -0.8, 0.95, q.x ) );
    float brow = cover( max( abs( q.y - yb ) - tb, max( -0.85 - q.x, q.x - 0.95 ) * 0.5 ), w );
    col = mix( col, ${glc(COLORS.brow)}, brow * 0.9 * near );
    return col;
}

vec3 paintMouth( vec3 col, vec3 p ) {
    float w = length( fwidth( p.xy ) ) * 0.8;
    float mw = ${f(FACE.mouth.w)} * ( 1.0 + 0.2 * uHappy );
    float m = clamp( p.x / mw, -1.0, 1.0 );
    float yc = ${f(FACE.mouth.y)} - 0.0026 + 0.0032 * m * m;           // a small smile, corners up
    float open = uHappy * 0.0092 * sqrt( 1.0 - m * m );
    float past = abs( p.x ) - mw;
    float inside = cover( max( max( p.y - yc, yc - open - p.y ), past ), w ) * smoothstep( 0.0, 0.002, open );
    vec3 mouth = mix( ${glc(COLORS.mouth)}, ${glc(COLORS.tongue)}, smoothstep( yc - open * 0.4, yc - open * 0.8, p.y ) );
    col = mix( col, mouth, inside );
    float th = 0.00085 * ( 1.0 - 0.5 * m * m ) + 0.0003;
    float dl = abs( p.y - yc ) - th;
    float line = cover( length( vec2( max( past, 0.0 ), max( dl, 0.0 ) ) ) + min( max( past, dl ), 0.0 ), w );
    line = max( line, cover( max( abs( p.y - yc + open ) - th * 0.8, past ), w ) * smoothstep( 0.0, 0.002, open ) );
    return mix( col, ${glc(COLORS.mouthLine)}, line );
}

vec3 paintFace( vec3 p, vec3 col ) {
    faceEye = 0.0;
    faceGlint = 0.0;
    float front = smoothstep( 0.02, 0.05, p.z );
    // blush, big and soft
    vec2 b = ( vec2( abs( p.x ), p.y ) - vec2( ${f(FACE.blush.x)}, ${f(FACE.blush.y)} ) ) / vec2( ${f(FACE.blush.rx)}, ${f(FACE.blush.ry)} );
    col = mix( col, ${glc(COLORS.blush)}, exp( -dot( b, b ) * 1.3 ) * ( 0.5 + 0.2 * uHappy ) * front );
    // the tip of the nose, a little pinker
    col *= mix( vec3( 1.0 ), vec3( 1.0, 0.9, 0.88 ), exp( -pow( p.x / 0.007, 2.0 ) - pow( ( p.y - ${f(FACE.nose.y)} ) / 0.006, 2.0 ) ) * 0.6 * front );
    // pink inside the ears
    col *= mix( vec3( 1.0 ), vec3( 1.0, 0.88, 0.86 ), smoothstep( 0.118, 0.132, abs( p.x ) ) * smoothstep( -0.07, -0.055, p.y ) * ( 1.0 - smoothstep( -0.025, -0.012, p.y ) ) );
    vec3 painted = paintMouth( col, p );
    painted = paintEye( painted, p, -1.0 );
    painted = paintEye( painted, p, 1.0 );
    return mix( col, painted, front );
}
`;

function EYE_Z() { return faceFront(FACE.eye.x, FACE.eye.y); }

/**
 * Skin like a soft vinyl toy: smooth, with light that wraps a little past the shadow line,
 * more in the red than the blue, and a velvety sheen at the edges. The face carries the
 * painted features on top, with a glossy coat over the eyes.
 */
function skinMaterial(o: { head?: { value: THREE.Matrix4 }; face?: FaceUniforms }) {
    const m = new THREE.MeshPhysicalMaterial({
        color: COLORS.skin, roughness: 0.55, specularIntensity: 0.35,
        sheen: 0.35, sheenColor: new THREE.Color('#ffd9cc'), sheenRoughness: 0.6,
        clearcoat: o.face ? 1 : 0, clearcoatRoughness: 0.06,
    });
    m.onBeforeCompile = (sh) => {
        let frag = sh.fragmentShader
            .replace('#include <opaque_fragment>', CLAMP_SKIN)
            .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
                'vec3 irradiance = dotNL * directLight.color;',
                `float wrapNL = dot( geometryNormal, directLight.direction );
            vec3 wrapW = vec3( 0.45, 0.2, 0.14 );
            vec3 irradiance = clamp( ( vec3( wrapNL ) + wrapW ) / ( 1.0 + wrapW ), 0.0, 1.0 ) * directLight.color;`));
        if (o.face) {
            Object.assign(sh.uniforms, o.face);
            sh.vertexShader = 'attribute float aHairAO;\nvarying vec3 vFaceP;\nvarying float vHairAO;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceP = position;\nvHairAO = aHairAO;');
            frag = frag
                .replace('#include <common>', '#include <common>\nvarying vec3 vFaceP;\nvarying float vHairAO;\n' + FACE_PAINT)
                .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = paintFace( vFaceP, diffuseColor.rgb );
// the soft, warm shadow the hair throws on the skin (the painted eyes stay clear)
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.8, 0.68, 0.68 ), vHairAO * vHairAO * ( 1.0 - faceEye ) );`)
                .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.2, faceEye );')
                .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3( faceGlint * 0.35 );')
                .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = faceEye;');
        }
        sh.fragmentShader = frag;
        if (o.head) {
            sh.uniforms.uHeadM = o.head;
            sh.vertexShader = 'attribute float aHead;\nuniform mat4 uHeadM;\n' + sh.vertexShader
                .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nobjectNormal = normalize( mix( objectNormal, mat3( uHeadM ) * objectNormal, aHead ) );')
                .replace('#include <skinning_vertex>', '#include <skinning_vertex>\ntransformed = mix( transformed, ( uHeadM * vec4( transformed, 1.0 ) ).xyz, aHead );');
        }
    };
    m.customProgramCacheKey = () => `toy-skin-${o.head ? 1 : 0}-${o.face ? 1 : 0}`;
    return m;
}

/**
 * Sculpted hair, shaded like a toy's: smooth and glossy, with the shine running across
 * the way the hair falls (Kajiya–Kay, from a tangent per vertex), so it makes a bright
 * ring round the crown, broken up into strands by a little noise across them.
 */
function hairMaterial(headM: { value: THREE.Matrix4 }) {
    const m = new THREE.MeshPhysicalMaterial({
        color: COLORS.hair, roughness: 0.5, specularIntensity: 0.35,
        sheen: 0.12, sheenColor: new THREE.Color(COLORS.hairLight), sheenRoughness: 0.6,
    });
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uHeadM = headM;
        sh.vertexShader = `attribute vec3 hairT;
attribute float hairS;
attribute float hairHang;
attribute float hairTip;
attribute float aHead;
uniform mat4 uHeadM;
varying vec3 vHairT;
varying float vHairS;
varying float vHairHang;
varying float vHairTip;
` + sh.vertexShader
            .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nobjectNormal = normalize( mix( objectNormal, mat3( uHeadM ) * objectNormal, aHead ) );')
            .replace('#include <skinning_vertex>', `#include <skinning_vertex>
transformed = mix( transformed, ( uHeadM * vec4( transformed, 1.0 ) ).xyz, aHead );
vHairT = normalize( ( modelViewMatrix * vec4( normalize( mix( hairT, mat3( uHeadM ) * hairT, aHead ) ), 0.0 ) ).xyz );
vHairS = hairS;
vHairHang = hairHang;
vHairTip = hairTip;`);
        sh.fragmentShader = `varying vec3 vHairT;
varying float vHairS;
varying float vHairHang;
varying float vHairTip;
float hairShift;
float hairStrand;
float hairH( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
float hairN( float x ) { float i = floor( x ), t = fract( x ); return mix( hairH( i ), hairH( i + 1.0 ), t * t * ( 3.0 - 2.0 * t ) ); }
` + sh.fragmentShader
            .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
void RE_Direct_Hair( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    float NL = dot( geometryNormal, directLight.direction );
    reflectedLight.directDiffuse += directLight.color * saturate( ( NL + 0.35 ) / 1.35 ) * BRDF_Lambert( material.diffuseColor );
    vec3 T = normalize( vHairT );
    vec3 Hv = normalize( directLight.direction + geometryViewDir );
    float d1 = dot( normalize( T + geometryNormal * ( hairShift - 0.04 ) ), Hv );
    float d2 = dot( normalize( T + geometryNormal * ( hairShift + 0.2 ) ), Hv );
    float ring = pow( sqrt( max( 0.0, 1.0 - d1 * d1 ) ), 70.0 );
    float soft = pow( sqrt( max( 0.0, 1.0 - d2 * d2 ) ), 14.0 );
    float vis = smoothstep( -0.2, 0.4, NL );
    // the ring belongs on the crown; down the locks it would break into patches
    float crown = 1.0 - 0.8 * vHairHang;
    vec3 shine = mix( vec3( 1.0 ), ${glc(COLORS.hairLight)}, 0.45 );
    reflectedLight.directSpecular += directLight.color * vis * ( smoothstep( 0.45, 0.95, ring ) * 0.26 * hairStrand * crown * shine + soft * 0.07 * material.diffuseColor );
    // a soft rim of light round the edges, like light through the ends of real hair
    float rim = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 4.0 );
    reflectedLight.directDiffuse += directLight.color * rim * smoothstep( -0.4, 0.3, NL ) * 0.12 * material.diffuseColor;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Hair`)
            .replace('#include <color_fragment>', `#include <color_fragment>
{
    // a little deeper at the roots
    diffuseColor.rgb *= mix( 0.84, 1.03, vHairTip );
    // broad locks and fine strands across the hair, faded out where they would be finer than a pixel
    float s1 = vHairS * 90.0, s2 = vHairS * 520.0 + 5.0;
    float n1 = mix( 0.5, hairN( s1 ), 1.0 - smoothstep( 0.3, 0.8, fwidth( s1 ) ) );
    float n2 = mix( 0.5, hairN( s2 ), 1.0 - smoothstep( 0.3, 0.8, fwidth( s2 ) ) );
    diffuseColor.rgb *= 0.96 + 0.06 * n1 + 0.03 * n2;
    hairStrand = 0.75 + 0.35 * n2 * ( 0.6 + 0.4 * n1 );
    hairShift = ( n1 - 0.5 ) * 0.04; // only a little, or the ring breaks up into blotches
}`)
            .replace('#include <opaque_fragment>', CLAMP);
    };
    m.customProgramCacheKey = () => 'toy-hair';
    return m;
}

// --- helpers ----------------------------------------------------------------------------------------------

function smooth(a: number, b: number, v: number) {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
}

function geometryOf(m: MeshData) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
    geo.setIndex(new THREE.BufferAttribute(m.index, 1));
    geo.computeBoundingSphere();
    return geo;
}

/** Vertex colours from the worker's paint channels: warm, fur, and the two misc ones. */
function paint(geo: THREE.BufferGeometry, m: MeshData, fn: (c: THREE.Color, warm: number, fur: number, a: number, b: number) => void) {
    const n = m.warm.length;
    const out = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
        fn(c, m.warm[i], m.fur[i], m.misc[i * 2], m.misc[i * 2 + 1]);
        out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

/**
 * The hair mesh, with which way the hair runs at each vertex: round from the parting on
 * the head (circles about the front-to-back axis), straight down below the ears. Also a
 * coordinate across the strands, for the shader's noise, and how much each vertex follows
 * the head as it turns.
 */
function hairGeometry(m: MeshData) {
    const geo = geometryOf(m);
    const n = m.position.length / 3;
    const tan = new Float32Array(n * 3), across = new Float32Array(n), hangs = new Float32Array(n), follow = new Float32Array(n), tips = new Float32Array(n);
    const t = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
        const x = m.position[i * 3], y = m.position[i * 3 + 1], z = m.position[i * 3 + 2];
        const hx = x - H.x, hy = y - H.y, hz = z - H.z;
        const hang = smooth(-0.03, -0.08, hy);
        const sg = hx < 0 ? -1 : 1;
        t.set(sg * hy, -sg * hx, 0).normalize().lerp(nn.set(0, -1, 0), hang);
        nn.set(m.normal[i * 3], m.normal[i * 3 + 1], m.normal[i * 3 + 2]);
        t.addScaledVector(nn, -t.dot(nn));
        if (t.lengthSq() < 1e-8) t.set(0, -1, 0);
        t.normalize();
        tan[i * 3] = t.x; tan[i * 3 + 1] = t.y; tan[i * 3 + 2] = t.z;
        across[i] = hz + (x + 0.6 * z - hz) * hang;
        hangs[i] = hang;
        tips[i] = smooth(H.y + 0.03, 0.2, y);
        // the locks that frame the face turn with it exactly as the face does, so they never cut into the cheek
        const framing = smooth(0.02, 0.045, hz) * smooth(-0.17, -0.14, hy);
        follow[i] = smooth(H.y - 0.2, H.y - 0.09, y) * (1 - framing) + smooth(-0.2, -0.1, hy) * framing;
    }
    geo.setAttribute('hairT', new THREE.BufferAttribute(tan, 3));
    geo.setAttribute('hairS', new THREE.BufferAttribute(across, 1));
    geo.setAttribute('hairHang', new THREE.BufferAttribute(hangs, 1));
    geo.setAttribute('hairTip', new THREE.BufferAttribute(tips, 1));
    geo.setAttribute('aHead', new THREE.BufferAttribute(follow, 1));
    return geo;
}

/** The field's gradient at p: the way out of the surface. */
function gradient(sdf: Fn, p: THREE.Vector3, e = 0.0005) {
    return new THREE.Vector3(
        sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z),
        sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z),
        sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e),
    ).normalize();
}

/** Walk a point onto a surface (plus `lift` outwards) along the field's gradient. */
function onSurface(sdf: Fn, p: THREE.Vector3, lift = 0) {
    const e = 0.0005;
    for (let i = 0; i < 32; i++) {
        const d = sdf(p.x, p.y, p.z) - lift;
        const gx = sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z);
        const gy = sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z);
        const gz = sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e);
        const gl = Math.hypot(gx, gy, gz) || 1;
        p.x -= (gx / gl) * d; p.y -= (gy / gl) * d; p.z -= (gz / gl) * d;
        if (Math.abs(d) < 1e-5) break;
    }
    return p;
}
