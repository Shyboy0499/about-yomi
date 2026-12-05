// Yomi's human in three.js. The worker's meshes (face and neck, shoulders, camisole,
// skirt, a hand) and strand hair, with eyes, lids, lashes, a necklace and two arms on top.
// Everything inside is in metres; the root scales the figure up to the room.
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
import type { CardData } from './hair';
import { bodyField, NECKLINE, OWNER, SCALE, skirtField, surfaceBelow } from './shape';
import eyeVert from '../../shaders/human-eye.vert.glsl?raw';
import eyeFrag from '../../shaders/human-eye.frag.glsl?raw';

/** Where the hand should be at one moment of a stroke, in world space. */
export interface Touch {
    point: THREE.Vector3;   // on Yomi's skin, under the fur
    normal: THREE.Vector3;  // out of the fur
    along: THREE.Vector3;   // the way the stroke goes
}

type Light = { uLightDir: { value: THREE.Vector3 }; uLightColor: { value: THREE.Color } };

const v3 = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
const H = v3(OWNER.head);
const PIVOT = v3(OWNER.headPivot);
const HIPS = v3(OWNER.hips);
const PALM = v3(OWNER.palm);
const UPPER = OWNER.upperArm, FORE = OWNER.forearm;
const R_EYE = OWNER.eyeRadius;
const LID_OPEN = OWNER.lidUp + 0.035;   // the moving upper lid rests just under the fixed one
const LID_SHUT = OWNER.lidDown + 0.03;
const LOW_REST = OWNER.lidDown - 0.035;
const EYE_WARMTH = new THREE.Color(1.12, 1.0, 0.8);
const CONTACT = 0.022;                  // from Yomi's skin to the middle of the palm: fur, then the palm itself

const COLORS = {
    skin: '#f0cab9', blush: '#e0968a', lips: '#c0606a', lid: '#e3b3a2', scalp: '#3a281f', brow: '#7a5a48', mole: '#5a3a2e',
    hairRoot: '#3b281e', hairTip: '#5a3f2f', browRoot: '#3e2c22', browTip: '#5e4637',
    nail: '#eab4ab',
};

interface Eye {
    ball: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    socket: THREE.Group;
    up: THREE.Group;
    down: THREE.Group;
}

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
    private readonly ambient = { value: new THREE.Color(0.32, 0.3, 0.29) };
    private readonly fadeU = { value: 0 };
    /** the eyes light themselves from one light: a warmer copy of it, closer to the lamp-lit skin around them */
    private readonly eyeLight = { value: new THREE.Color() };
    private readonly lightSrc: { value: THREE.Color };
    private readonly flags = new Map<THREE.Mesh, { shadow: boolean; noAO: boolean }>();
    private readonly eyes: Eye[] = [];
    private readonly face: THREE.Mesh;
    private readonly arms: Arm[] = [];

    private readonly state = { reach: 0, stroke: 0, happy: 0, lean: 0 };
    private readonly blink = { v: 0 };
    private nextBlink = 1.5;
    private nextGlance = 5;
    private glanceUntil = 0;
    private busy = false;
    private touch: ((u: number, out: Touch) => void) | null = null;
    private readonly side = -1; // the right hand pets
    private watching: THREE.Vector3 | null = null;
    private yaw = 0;
    private pitch = 0;
    private roll = 0;

    // scratch space
    private readonly t = { point: new THREE.Vector3(), normal: new THREE.Vector3(), along: new THREE.Vector3() };
    private readonly tmp = new THREE.Vector3();
    private readonly tmp2 = new THREE.Vector3();
    private readonly q = new THREE.Quaternion();
    private readonly qi = new THREE.Quaternion();
    private readonly qr = new THREE.Quaternion();
    private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
    private readonly m4 = new THREE.Matrix4();

    /** `coverage`: soften the hair's edges with alpha-to-coverage. Off by default: through the
     *  half-float MSAA target it can dither into a screen-door pattern, where a plain cut-out stays clean. */
    constructor(data: OwnerResult, light: Light, coverage = false) {
        this.stats = data.stats;
        this.lightSrc = light.uLightColor;
        const byName = Object.fromEntries(data.meshes.map((m) => [m.name, m]));

        // --- materials ---------------------------------------------------------------------
        const faceSkin = skinMaterial({ vertexColors: true, headSkin: this.headM, face: true });
        const skin = skinMaterial({ color: COLORS.skin });
        const armSkin = skinMaterial({ color: COLORS.skin, coord: true });
        const handSkin = skinMaterial({ vertexColors: true });
        const lidSkin = skinMaterial({ color: COLORS.lid });
        const satin = noFireflies(new THREE.MeshPhysicalMaterial({ color: '#b9d2e8', roughness: 0.38, sheen: 1, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.3, specularIntensity: 0.6 }));
        const pleats = noFireflies(new THREE.MeshPhysicalMaterial({ color: '#efe7dc', roughness: 0.82, sheen: 0.7, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.55 }));
        const hair = hairMaterial(COLORS.hairRoot, COLORS.hairTip, 4, this.hairM, 1, coverage);
        const brows = hairMaterial(COLORS.browRoot, COLORS.browTip, 1, null, 0.15, coverage);
        const lash = new THREE.MeshStandardMaterial({ color: '#1a120f', roughness: 0.55, side: THREE.DoubleSide });
        const silver = new THREE.MeshStandardMaterial({ color: '#eef0f3', metalness: 1, roughness: 0.2 });
        const socks = new THREE.MeshStandardMaterial({ color: '#f6f4f1', roughness: 0.92 });
        const caruncle = noFireflies(new THREE.MeshPhysicalMaterial({ color: '#dcaea2', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.35 }));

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
        // face and neck: skin painted with blush, lips, brows, the scalp under the hair, a mole
        const skinC = new THREE.Color(COLORS.skin), blush = new THREE.Color(COLORS.blush), lips = new THREE.Color(COLORS.lips);
        const scalp = new THREE.Color(COLORS.scalp), browC = new THREE.Color(COLORS.brow), moleC = new THREE.Color(COLORS.mole);
        const faceGeo = geometryOf(byName.face);
        paint(faceGeo, byName.face, (c, w, f, lip, mole) => {
            c.copy(skinC).lerp(blush, w * 0.5).lerp(lips, lip).lerp(f > 0.8 ? scalp : browC, f).lerp(moleC, Math.max(0, mole) * 0.85);
            if (mole < 0) c.multiplyScalar(1 + 0.5 * mole);   // the mouth line
        });
        const weights = new Float32Array(byName.face.position.length / 3);
        for (let i = 0; i < weights.length; i++) weights[i] = smooth(-0.175, -0.075, byName.face.position[i * 3 + 1]);
        faceGeo.setAttribute('aHead', new THREE.BufferAttribute(weights, 1));
        faceGeo.morphAttributes.position = [new THREE.BufferAttribute(data.smile, 3)];
        faceGeo.morphTargetsRelative = true;
        this.face = new THREE.Mesh(faceGeo, faceSkin);
        this.face.updateMorphTargets();
        this.face.morphTargetInfluences![0] = 0.15;
        this.headRest.add(this.face);

        this.content.add(new THREE.Mesh(geometryOf(byName.body), skin));
        this.content.add(new THREE.Mesh(geometryOf(byName.top), satinTop()));
        this.root.add(new THREE.Mesh(geometryOf(byName.skirt), pleats));

        // hair, which bends with the head down to the jaw and hangs from the shoulders below it
        const hairGeo = cardGeometry(data.hair);
        const hw = new Float32Array(data.hair.position.length / 3);
        for (let i = 0; i < hw.length; i++) hw[i] = smooth(H.y - 0.175, H.y - 0.075, data.hair.position[i * 3 + 1]);
        hairGeo.setAttribute('aHead', new THREE.BufferAttribute(hw, 1));
        const hairMesh = new THREE.Mesh(hairGeo, hair);
        hairMesh.frustumCulled = false;
        hairMesh.userData.noAO = true; // strands this fine only make the AO buffer noisy
        this.content.add(hairMesh);
        const browGeo = cardGeometry(data.brows);
        browGeo.setAttribute('aHead', new THREE.BufferAttribute(new Float32Array(data.brows.position.length / 3), 1));
        const browMesh = new THREE.Mesh(browGeo, brows);
        browMesh.userData.noAO = true;
        this.head.add(browMesh);

        // --- eyes ----------------------------------------------------------------------------------
        const ballGeo = new THREE.SphereGeometry(R_EYE, 48, 32).rotateX(Math.PI / 2); // poles front and back
        const upLidGeo = new THREE.SphereGeometry(R_EYE + 0.0011, 40, 10, 0, Math.PI * 2, 0, Math.PI / 2);
        const downLidGeo = new THREE.SphereGeometry(R_EYE + 0.0011, 40, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
        OWNER.eyes.forEach((e, i) => {
            const side = i === 0 ? -1 : 1;
            const socket = new THREE.Group();
            socket.position.copy(v3(e));
            socket.rotation.set(0, side * OWNER.eyeYaw, side * OWNER.eyeTilt, 'YZX');
            const mat = new THREE.ShaderMaterial({
                vertexShader: eyeVert, fragmentShader: FADE_HEAD + eyeFrag.replace('void main() {', FADE_MAIN),
                uniforms: {
                    uOwnerFade: this.fadeU,
                    uLightDir: light.uLightDir, uLightColor: this.eyeLight, uAmbient: this.ambient,
                    uIrisInner: { value: new THREE.Color('#8b5a34') },
                    uIrisOuter: { value: new THREE.Color('#3c2416') },
                    uLimbus: { value: new THREE.Color('#1c110b') },
                    uPupil: { value: 0.34 },
                    uToSocket: { value: new THREE.Matrix3() },
                    uLidUp: { value: OWNER.lidUp },
                    uLidDown: { value: OWNER.lidDown },
                },
            });
            const ball = new THREE.Mesh(ballGeo, mat);
            ball.rotation.order = 'YXZ';
            const up = new THREE.Group();
            const lashes = [new THREE.Mesh(lashGeometry(side, true), lash), lashLine(side, lash), new THREE.Mesh(lashGeometry(side, false), lash)];
            for (const l of lashes) l.userData.noAO = true;
            up.add(new THREE.Mesh(upLidGeo, lidSkin), lashes[0], lashes[1]);
            const down = new THREE.Group();
            down.add(new THREE.Mesh(downLidGeo, lidSkin), lashes[2]);
            const pink = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), caruncle);
            pink.scale.set(0.0008, 0.0011, 0.0011);
            pink.position.set(-side * R_EYE * 0.97, -0.0004, R_EYE * 0.2);
            socket.add(ball, up, down, pink);
            this.head.add(socket);
            this.eyes.push({ ball, mat, socket, up, down });
        });

        // --- straps, a little bow and a fine silver chain ---------------------------------------------
        const body = bodyField();
        const strap = (s: number) => [
            [s * 0.062, NECKLINE - 0.004, 0.09], [s * 0.078, 0.63, 0.05], [s * 0.098, 0.69, -0.02],
            [s * 0.1, 0.69, -0.08], [s * 0.085, 0.625, -0.125], [s * 0.07, NECKLINE - 0.004, -0.13],
        ].map((p) => onSurface(body, v3(p), 0.0034));
        for (const s of [-1, 1]) this.content.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strap(s)), 40, 0.0026, 6), satin));
        const bow = new THREE.Group();
        const lobe = new THREE.SphereGeometry(1, 12, 8);
        for (const s of [-1, 1]) {
            const l = new THREE.Mesh(lobe, satin);
            l.scale.set(0.0085, 0.0055, 0.0028);
            l.position.set(s * 0.0075, 0, 0);
            l.rotation.z = s * 0.3;
            bow.add(l);
        }
        const knot = new THREE.Mesh(lobe, satin);
        knot.scale.setScalar(0.0032);
        bow.add(knot);
        const top: Fn = (x, y, z) => body(x, y, z) - 0.0042;
        bow.position.copy(onSurface(top, new THREE.Vector3(0, NECKLINE - 0.006, 0.12), 0.003));
        this.content.add(bow);
        const chain: THREE.Vector3[] = [];
        for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2;
            const fr = Math.max(0, Math.cos(a));
            chain.push(onSurface(body, new THREE.Vector3(Math.sin(a) * 0.06, 0.69 - fr * fr * fr * 0.07, -0.03 + Math.cos(a) * 0.08), 0.0018));
        }
        this.content.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(chain, true), 160, 0.0007, 4, true), silver));
        const pendant = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 12, 10), silver);
        pendant.position.copy(onSurface(body, new THREE.Vector3(0, 0.612, 0.1), 0.0035));
        this.content.add(pendant);

        // --- socks, peeking out from under the skirt behind --------------------------------------------
        for (const s of [-1, 1]) {
            const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), socks);
            foot.scale.set(0.034, 0.027, 0.092);
            foot.position.set(s * 0.072, 0.03, -0.19);
            foot.rotation.set(0.15, s * 0.1, 0);
            this.root.add(foot);
        }

        // --- arms and hands -------------------------------------------------------------------------------
        const handGeo = geometryOf(byName.hand);
        const nailC = new THREE.Color(COLORS.nail);
        paint(handGeo, byName.hand, (c, w, _f, nail) => {
            c.copy(skinC).lerp(blush, w * 0.45).lerp(nailC, nail);
        });
        const skirt = skirtField();
        for (const s of [-1, 1]) {
            const arm = new Arm(s, v3(OWNER.shoulders[s < 0 ? 0 : 1]), handGeo, handSkin, armSkin);
            // resting on the lap: palm down, fingers forward and a little in
            // not quite a mirror image: the hands sit at different places, turned differently
            const x = s < 0 ? -0.082 : 0.092, z = s < 0 ? 0.2 : 0.174;
            const y = surfaceBelow(skirt, x, z) ?? 0.23;
            arm.restPoint.set(x, y + 0.014, z);
            arm.restNormal.set(s * (s < 0 ? 0.1 : 0.18), 1, 0).normalize();
            arm.restAlong.set(s < 0 ? 0.44 : -0.3, -0.08, 1).normalize();
            this.content.add(arm.tube, arm.hand);
            this.arms.push(arm);
        }

        this.root.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
        browMesh.castShadow = false;

        // everything dissolves in together; shadows and AO wait until there is a body to cast them
        const seen = new Set<THREE.Material>();
        this.root.traverse((c) => {
            const mesh = c as THREE.Mesh;
            if (!mesh.isMesh) return;
            this.flags.set(mesh, { shadow: mesh.castShadow, noAO: !!mesh.userData.noAO });
            const m = mesh.material as THREE.Material;
            if (seen.has(m)) return;
            seen.add(m);
            if (!(m as THREE.ShaderMaterial).isShaderMaterial) fadeable(m, this.fadeU);
        });

        // --- simple shapes for picking, so the pointer never tests a hundred thousand triangles -------
        const hidden = new THREE.MeshBasicMaterial({ visible: false });
        const headProxy = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 8), hidden);
        headProxy.position.set(0, 0.012, -0.012);
        this.head.add(headProxy);
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 4, 10), hidden);
        torso.position.set(0, 0.5, -0.03);
        this.content.add(torso);
        const lap = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), hidden);
        lap.scale.set(0.27, 0.19, 0.32);
        lap.position.set(0, 0.13, 0.12);
        this.root.add(lap);
        this.hitTargets.push(headProxy, torso, lap);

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

    /** The room's ambient light, for the eyes (which light themselves). */
    setAmbient(c: THREE.Color) {
        this.ambient.value.copy(c);
    }

    /** The middle of the face, in world space, for Yomi to look up at. */
    facePoint(out = new THREE.Vector3()) {
        this.head.updateWorldMatrix(true, false);
        return this.head.localToWorld(out.set(0, -0.01, 0.09));
    }

    /** Reach over and stroke. `touch(u, out)` says where the hand goes, u = 0…1 along the stroke. */
    pet(touch: (u: number, out: Touch) => void, strokes = 3) {
        if (this.busy) return null;
        this.busy = true;
        this.touch = touch;
        const st = this.state;
        const tl = gsap.timeline({ onComplete: () => { this.busy = false; this.touch = null; } });
        tl.to(st, { reach: 1, lean: 1, duration: 0.75, ease: 'power2.inOut' })
          .to(st, { happy: 1, duration: 0.5, ease: 'power2.out' }, 0.4)
          .fromTo(st, { stroke: 0 }, { stroke: strokes, duration: strokes * 0.85, ease: 'none' }, 0.75)
          .to(st, { happy: 0, duration: 0.6, ease: 'power2.inOut' }, '>-0.2')
          .to(st, { reach: 0, lean: 0, duration: 0.8, ease: 'power2.inOut' }, '<');
        return tl;
    }

    update(dt: number, time: number, camera: THREE.Camera | null) {
        if (!this.root.visible && camera) return;
        const st = this.state;
        const k = (rate: number) => 1 - Math.exp(-dt * rate);

        // breathing, and a lean towards Yomi while petting
        const breath = Math.sin(time * 1.3);
        this.upper.scale.set(1 + breath * 0.003, 1 + breath * 0.005, 1 + breath * 0.004);
        this.upper.rotation.set(0.015 + st.lean * 0.12, 0.035 * (1 - st.lean), 0.012 - this.side * st.lean * 0.1); // a slight twist at rest

        // gaze: Yomi, with a glance at whoever is watching now and then
        if (time > this.nextGlance && !this.busy) {
            this.glanceUntil = time + 1.8;
            this.nextGlance = time + 6 + Math.random() * 5;
        }
        const target = camera && time < this.glanceUntil && !this.busy ? camera.position : this.watching;
        let tYaw = 0, tPitch = 0.12;
        if (target) {
            this.headRest.updateWorldMatrix(true, false);
            const p = this.headRest.worldToLocal(this.tmp.copy(target));
            tYaw = THREE.MathUtils.clamp(Math.atan2(p.x, p.z), -1.1, 1.1);
            tPitch = THREE.MathUtils.clamp(Math.atan2(-p.y, Math.hypot(p.x, p.z)), -0.5, 0.85);
        }
        const settle = dt === 0 ? 1 : k(3.5);
        this.yaw += (tYaw * 0.4 - this.yaw) * settle;
        this.pitch += (tPitch * 0.6 - this.pitch) * settle; // the head bows most of the way, the eyes do the rest
        this.roll += (0.04 - this.side * st.happy * 0.12 - this.roll) * (dt === 0 ? 1 : k(4)); // a slight tilt at rest
        this.euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
        this.head.quaternion.setFromEuler(this.euler);
        this.head.position.copy(PIVOT).sub(this.tmp2.copy(PIVOT).applyQuaternion(this.head.quaternion));
        this.head.updateMatrix();
        this.headM.value.copy(this.head.matrix);
        this.hairM.value.makeTranslation(H.x, H.y, H.z).multiply(this.head.matrix).multiply(this.m4.makeTranslation(-H.x, -H.y, -H.z));

        // eyes: the rest of the way to the target
        const eyeYaw = THREE.MathUtils.clamp(tYaw - this.yaw, -0.5, 0.5);
        const eyePitch = THREE.MathUtils.clamp(tPitch - this.pitch, -0.35, 0.35);
        this.eyeLight.value.copy(this.lightSrc.value).multiply(EYE_WARMTH);
        const ek = dt === 0 ? 1 : k(16);
        for (const e of this.eyes) {
            const b = e.ball;
            b.rotation.y += (eyeYaw - e.socket.rotation.y - b.rotation.y) * ek;
            b.rotation.x += (eyePitch - b.rotation.x) * ek;
            b.updateMatrix();
            e.mat.uniforms.uToSocket.value.setFromMatrix4(b.matrix);
        }

        // blinking, and a happy squint with a smile
        if (time > this.nextBlink) {
            gsap.timeline().to(this.blink, { v: 1, duration: 0.075, ease: 'power2.in' }).to(this.blink, { v: 0, duration: 0.14, ease: 'power2.out' });
            this.nextBlink = time + 2.5 + Math.random() * 3.5;
        }
        // the lids follow the eyes: down for a look down, up a little for a look up
        const gaze = this.eyes[0].ball.rotation.x;
        const upAngle = THREE.MathUtils.lerp(LID_OPEN - st.happy * 0.14 + Math.max(0, -this.pitch) * 0.2 - Math.max(0, gaze) * 0.45 + Math.max(0, -gaze) * 0.3, LID_SHUT, this.blink.v);
        const downAngle = LOW_REST + st.happy * 0.3 - Math.max(0, gaze) * 0.2;
        for (const e of this.eyes) {
            e.up.rotation.x = -upAngle;
            e.down.rotation.x = -downAngle;
            e.mat.uniforms.uLidUp.value = Math.min(OWNER.lidUp, upAngle);
            e.mat.uniforms.uLidDown.value = Math.max(OWNER.lidDown, downAngle);
        }
        this.face.morphTargetInfluences![0] = 0.15 + st.happy * 0.85;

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
            } else {
                arm.blendTo(rest, restN, restA, rest, restN, restA, 0);
            }
            arm.solve();
        }
    }
}

// --- arms ------------------------------------------------------------------------------------------

const RINGS = 46, SEGS = 18, CAP = 6, CAP_LEN = 0.042;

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
        // where each vertex sits on an unrolled arm, so the skin's detail stays put as the arm moves
        const coord = new Float32Array(n * 3);
        for (let r = 0; r < RINGS; r++)
            for (let s = 0; s <= SEGS; s++) {
                const i = (r * (SEGS + 1) + s) * 3, a = (s / SEGS) * Math.PI * 2;
                coord[i] = Math.cos(a) * 0.03; coord[i + 1] = (r / (RINGS - 1)) * (UPPER + FORE); coord[i + 2] = Math.sin(a) * 0.03 + side;
            }
        this.geo.setAttribute('aSkinP', new THREE.BufferAttribute(coord, 3));
        this.geo.setIndex(idx);
        this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.4, 0.1), 0.8);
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
        this.palmAt.y += Math.sin(Math.PI * k) * 0.06; // lift off the lap, come down on Yomi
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
        const reach = UPPER + FORE - 0.002;
        if (len > reach) {
            // out of reach: bring the hand in rather than tear the arm
            this.hand.position.addScaledVector(dir, reach - len);
            wrist.copy(this.hand.position);
            len = reach;
        }
        len = Math.max(len, Math.abs(UPPER - FORE) + 0.01);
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
        const corner = 0.05;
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
            if (s < 0) rad = 0.043 * Math.sqrt(Math.max(0, 1 - (s / CAP_LEN) ** 2));
            else if (s < sElbow) {
                rad = lerpTable(s / sElbow, [[0, 0.043], [0.18, 0.041], [0.55, 0.0355], [0.85, 0.0315], [1, 0.0305]]);
            } else {
                const u = (s - sElbow) / (total - sElbow);
                // tapering to the hand's own wrist, so there is no step where they meet
                rad = lerpTable(u, [[0, 0.0305], [0.14, 0.0335], [0.35, 0.0322], [0.7, 0.0252], [1, 0.0196]]);
                const f = smooth(0.25, 1, u);
                ex = 1 + 0.12 * f; ey = 1 - 0.2 * f;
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

// --- lashes ---------------------------------------------------------------------------------------------

/** Lashes along a lid's edge, in the lid's frame (the edge is the circle y = 0). */
function lashGeometry(side: number, upper: boolean) {
    const R = R_EYE + 0.0013;
    const count = upper ? 34 : 14;
    const P = 5;
    const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
    const up = upper ? 1 : -1;
    let seed = upper ? 3 : 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let k = 0; k < count; k++) {
        const u = (k + 0.5 + (rnd() - 0.5) * 0.6) / count;        // 0 at the inner corner, 1 at the outer
        const phi = side * (upper ? -1.18 + 2.42 * u : -1.0 + 2.1 * u);
        const sx = Math.sin(phi), cz = Math.cos(phi);
        const ex = cz, ez = -sx; // along the edge
        const len = upper
            ? (0.0032 + 0.0046 * smooth(0.0, 0.7, u) * (1 - 0.3 * smooth(0.88, 1, u))) * (0.85 + 0.3 * rnd())
            : (0.0011 + 0.0012 * Math.sin(Math.PI * u)) * (0.8 + 0.4 * rnd());
        const out = 0.35 * u * side;
        const base = pos.length / 3;
        for (let i = 0; i < P; i++) {
            const t = i / (P - 1);
            const rad = len * 0.7 * t;
            const lift = len * (0.18 * t + (upper ? 0.62 : 0.45) * t * t);
            const along = len * out * t;
            const cx = sx * (R + rad) + ex * along, cy = up * lift, cz2 = cz * (R + rad) + ez * along;
            const w = 0.00042 * (1 - 0.85 * t) * (upper ? 1 : 0.55);
            for (const s of [-1, 1]) {
                pos.push(cx + ex * w * s, cy, cz2 + ez * w * s);
                nrm.push(sx, 0.3 * up, cz);
            }
            if (i < P - 1) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setIndex(idx);
    return g;
}

/** A thin dark line where the upper lashes grow, which is most of what makes an eye read. */
function lashLine(side: number, mat: THREE.Material) {
    const R = R_EYE + 0.0013;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
        const phi = side * (-1.2 + (2.5 * i) / 16);
        pts.push(new THREE.Vector3(Math.sin(phi) * R, 0.0001, Math.cos(phi) * R));
    }
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.00042, 5), mat);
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
/** Skin never needs to be brighter than this: lower, so a grazing glint cannot stand out as a speck. */
const CLAMP_SKIN = 'outgoingLight = min( outgoingLight, vec3( 1.2 ) );\n#include <opaque_fragment>';
/**
 * The camisole: satin with soft folds in the shading, gathered under the bust and rippling a
 * little where it is tucked in at the waist. The folds fade out when they would be under a pixel.
 */
function satinTop() {
    const m = new THREE.MeshPhysicalMaterial({ color: '#b9d2e8', roughness: 0.38, sheen: 1, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.3, specularIntensity: 0.6 });
    m.onBeforeCompile = (sh) => {
        sh.vertexShader = 'varying vec3 vFoldP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFoldP = position;');
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vFoldP;\n' + NOISE)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
    vec3 p = vFoldP;
    float fk = 1.0 - smoothstep( 0.3, 0.8, length( fwidth( p ) ) * 70.0 );
    float n = skinN( p * 16.0 ) + 0.5 * skinN( p * 37.0 + 2.0 );
    float ang = atan( p.x, p.z + 0.03 );
    float under = smoothstep( 0.5, 0.43, p.y ) * smoothstep( 0.3, 0.38, p.y );
    float h = sin( ang * 12.0 + n * 4.0 + p.y * 20.0 ) * under * 0.0016;
    h += sin( p.y * 230.0 + n * 7.0 + ang * 3.0 ) * smoothstep( 0.37, 0.31, p.y ) * 0.0005;
    normal = bumped( normal, h * fk * ${SCALE.toFixed(1)} );
}`)
            .replace('#include <opaque_fragment>', CLAMP);
    };
    m.customProgramCacheKey = () => 'satin-top';
    return m;
}

function noFireflies<M extends THREE.Material>(m: M) {
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', CLAMP); };
    m.customProgramCacheKey = () => 'no-fireflies';
    return m;
}

/**
 * Skin: a physical material whose light wraps a little past the shadow line, more in the
 * red than the blue, which is how light that scatters under skin looks from outside; more
 * so where the surface curves tightly (nose, ears, fingers). On top, all made up as it is
 * drawn: a soft blotchiness in the colour, pores that break up the highlights, and a
 * slightly shinier T-zone. The fine layers fade out once they are smaller than a pixel.
 */
const NOISE = `
float skinH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float skinN( vec3 x ) {
    vec3 i = floor( x ), f = fract( x );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( mix( skinH( i ), skinH( i + vec3( 1, 0, 0 ) ), f.x ), mix( skinH( i + vec3( 0, 1, 0 ) ), skinH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                mix( mix( skinH( i + vec3( 0, 0, 1 ) ), skinH( i + vec3( 1, 0, 1 ) ), f.x ), mix( skinH( i + vec3( 0, 1, 1 ) ), skinH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
/** Tilt a view-space normal by the slope of a height (in view units), from its screen derivatives. */
vec3 bumped( vec3 n, float h ) {
    vec3 dpdx = dFdx( -vViewPosition ), dpdy = dFdy( -vViewPosition );
    vec3 r1 = cross( dpdy, n ), r2 = cross( n, dpdx );
    float det = dot( dpdx, r1 );
    // the tilt, kept small: edge-on (det near 0) it would otherwise blow up into a stray bright pixel
    vec3 t = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 ) / max( abs( det ), 1e-12 );
    t *= min( 1.0, 0.5 / max( length( t ), 1e-6 ) );
    return normalize( n - t );
}
`;
const SKIN_NOISE = `
varying vec3 vSkinP;
float skinCurv;
` + NOISE + `
float skinSeen( float freq ) { return 1.0 - smoothstep( 0.3, 0.8, length( fwidth( vSkinP ) ) * freq ); }
`;
const SKIN_COLOUR = `#include <color_fragment>
{
    // blotches a few centimetres across, a little redder or paler, and a finer grain
    float blot = skinN( vSkinP * 42.0 ) * 0.55 + skinN( vSkinP * 105.0 + 7.1 ) * 0.45 * skinSeen( 105.0 );
    diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.035, 0.93, 0.92 ), clamp( ( blot - 0.42 ) * 1.5, 0.0, 1.0 ) * 0.7 );
    diffuseColor.rgb *= 0.975 + 0.05 * mix( 0.5, skinN( vSkinP * 260.0 + 3.3 ), skinSeen( 260.0 ) );
}`;
const SKIN_ROUGH = `#include <roughnessmap_fragment>
roughnessFactor *= 0.9 + 0.2 * mix( 0.5, skinN( vSkinP * 330.0 + 1.9 ), skinSeen( 330.0 ) );
#ifdef SKIN_FACE
{
    // forehead, nose and chin catch the light a little more
    float tz = exp( -pow( vSkinP.x / 0.014, 2.0 ) ) * step( 0.055, vSkinP.z ) * ( 1.0 - smoothstep( 0.06, 0.09, vSkinP.y ) );
    roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.74, tz );
}
#endif`;
const SKIN_PORES = `#include <normal_fragment_maps>
skinCurv = clamp( length( fwidth( vNormal ) ) / max( length( fwidth( vViewPosition ) ), 1e-5 ) * 0.035, 0.0, 1.0 );
{
    // pores: a bump from noise, turned into a normal from its screen derivatives
    // no branch here: screen derivatives are only defined when all four pixels of a quad run them
    vec3 q = vSkinP * 1500.0;
    normal = bumped( normal, ( skinN( q ) * 0.65 + skinN( q * 2.3 + 1.7 ) * 0.35 - 0.5 ) * skinSeen( 1500.0 ) * 0.0003 );
}`;

function skinMaterial(o: { color?: string; vertexColors?: boolean; headSkin?: { value: THREE.Matrix4 }; face?: boolean; coord?: boolean }) {
    const m = new THREE.MeshPhysicalMaterial({
        color: o.vertexColors ? '#ffffff' : o.color, vertexColors: !!o.vertexColors,
        roughness: 0.5, specularIntensity: 0.5, sheen: 0.22, sheenColor: new THREE.Color('#ffd9cc'), sheenRoughness: 0.68,
    });
    if (o.face) m.defines = { SKIN_FACE: '' };
    const head = o.headSkin;
    m.onBeforeCompile = (sh) => {
        sh.vertexShader = (o.coord ? 'attribute vec3 aSkinP;\n' : '') + 'varying vec3 vSkinP;\n' + sh.vertexShader
            .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSkinP = ${o.coord ? 'aSkinP' : 'position'};`);
        let rough = SKIN_ROUGH;
        if (o.vertexColors) rough += '\nfloat scalpK = smoothstep( 0.12, 0.04, dot( vColor.rgb, vec3( 0.333 ) ) );\nroughnessFactor = mix( roughnessFactor, 0.95, scalpK );';
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\n' + SKIN_NOISE)
            .replace('#include <color_fragment>', SKIN_COLOUR)
            .replace('#include <roughnessmap_fragment>', rough)
            .replace('#include <normal_fragment_maps>', SKIN_PORES)
            .replace('#include <opaque_fragment>', CLAMP_SKIN)
            .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
                'vec3 irradiance = dotNL * directLight.color;',
                `float wrapNL = dot( geometryNormal, directLight.direction );
            vec3 wrapW = vec3( 0.42, 0.18, 0.12 ) * ( 0.75 + 0.9 * skinCurv );
            vec3 irradiance = clamp( ( vec3( wrapNL ) + wrapW ) / ( 1.0 + wrapW ), 0.0, 1.0 ) * directLight.color;`));
        if (o.vertexColors) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>',
            '#include <lights_physical_fragment>\nmaterial.sheenColor *= 1.0 - scalpK;\nmaterial.specularColor *= 1.0 - 0.85 * scalpK;\nmaterial.specularColorBlended *= 1.0 - 0.85 * scalpK;');
        if (head) {
            sh.uniforms.uHeadM = head;
            sh.vertexShader = 'attribute float aHead;\nuniform mat4 uHeadM;\n' + sh.vertexShader
                .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nobjectNormal = normalize( mix( objectNormal, mat3( uHeadM ) * objectNormal, aHead ) );')
                .replace('#include <skinning_vertex>', '#include <skinning_vertex>\ntransformed = mix( transformed, ( uHeadM * vec4( transformed, 1.0 ) ).xyz, aHead );');
        }
    };
    m.customProgramCacheKey = () => `skin-${head ? 1 : 0}-${o.vertexColors ? 1 : 0}-${o.face ? 1 : 0}-${o.coord ? 1 : 0}`;
    return m;
}

/**
 * Hair cards: each ribbon is drawn as `strands` fine hairs with gaps between, ends at
 * different lengths, darker underneath, lit along the strand (Kajiya–Kay) with two
 * highlights: a white one, and a warmer one tinted by the hair.
 */
function hairMaterial(root: string, tip: string, strands: number, headM: { value: THREE.Matrix4 } | null, shine: number, coverage: boolean) {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: coverage });
    const uniforms = { uRoot: { value: new THREE.Color(root) }, uTip: { value: new THREE.Color(tip) }, uHeadM: headM ?? { value: new THREE.Matrix4() } };
    m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = `attribute vec3 hairTangent;
attribute vec2 hairUv;
attribute vec2 hairAux;
attribute float aHead;
uniform mat4 uHeadM;
varying vec3 vHairT;
varying vec2 vHairUv;
varying vec2 vHairAux;
` + sh.vertexShader
            .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nobjectNormal = normalize( mix( objectNormal, mat3( uHeadM ) * objectNormal, aHead ) );')
            .replace('#include <skinning_vertex>', `#include <skinning_vertex>
transformed = mix( transformed, ( uHeadM * vec4( transformed, 1.0 ) ).xyz, aHead );
vec3 hT = normalize( mix( hairTangent, mat3( uHeadM ) * hairTangent, aHead ) );
vHairT = normalize( ( modelViewMatrix * vec4( hT, 0.0 ) ).xyz );
vHairUv = hairUv;
vHairAux = hairAux;`);
        sh.fragmentShader = `uniform vec3 uRoot;
uniform vec3 uTip;
varying vec3 vHairT;
varying vec2 vHairUv;
varying vec2 vHairAux;
float hairShift;
float hairSpark;
float hh( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
` + sh.fragmentShader
            .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
void RE_Direct_Hair( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
    vec3 T = normalize( vHairT );
    vec3 L = directLight.direction;
    float NL = dot( geometryNormal, L );
    float TL = dot( T, L );
    float wrapD = saturate( ( NL + 0.4 ) / 1.4 );
    float kk = sqrt( max( 0.0, 1.0 - TL * TL ) );
    vec3 irradiance = directLight.color * mix( wrapD, kk * saturate( NL + 0.6 ), 0.3 );
    reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
    vec3 Hv = normalize( L + geometryViewDir );
    vec3 T1 = normalize( T + geometryNormal * ( hairShift - 0.1 ) );
    vec3 T2 = normalize( T + geometryNormal * ( hairShift + 0.14 ) );
    float d1 = dot( T1, Hv ), d2 = dot( T2, Hv );
    float s1 = pow( sqrt( max( 0.0, 1.0 - d1 * d1 ) ), 160.0 );
    float s2 = pow( sqrt( max( 0.0, 1.0 - d2 * d2 ) ), 40.0 );
    float vis = smoothstep( -0.3, 0.35, NL );
    reflectedLight.directSpecular += directLight.color * vis * ${shine.toFixed(2)} * ( s1 * 0.08 * hairSpark + s2 * 0.18 * hairSpark * material.diffuseColor * 1.6 );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Hair`)
            .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );')
            .replace('#include <color_fragment>', `#include <color_fragment>
{
    float sx = vHairUv.x * ${strands.toFixed(1)} + vHairAux.x * 37.0;
    float id = floor( sx );
    float fx = fract( sx ) - 0.5;
    float r1 = hh( id + vHairAux.x * 7.3 );
    float thick = mix( 0.5, 0.9, r1 );
    float endV = 0.8 + 0.2 * hh( id * 1.7 + vHairAux.x * 3.1 );
    float a = 1.0 - smoothstep( thick * 0.42, thick * 0.5, abs( fx ) );
    a *= 1.0 - smoothstep( endV - 0.08, endV, vHairUv.y );
    // far away the single hairs are thinner than a pixel and would only flicker: fill the card in
    float far = smoothstep( 0.35, 0.9, fwidth( sx ) );
    a = mix( a, ( 1.0 - smoothstep( 0.4, 0.5, abs( vHairUv.x - 0.5 ) ) ) * ( 1.0 - smoothstep( endV - 0.12, endV, vHairUv.y ) ), far );
    // near the roots, and in the lower layers, the hair fills in so nothing shows through
    float core = 1.0 - smoothstep( 0.32, 0.5, abs( vHairUv.x - 0.5 ) );
    a = max( a, core * max( 1.0 - smoothstep( 0.12, 0.32, vHairUv.y ), vHairAux.y * 0.85 * ( 1.0 - smoothstep( 0.55, 0.85, vHairUv.y ) ) ) );
    // sharpen to about a pixel: with alpha-to-coverage on, only the edges are part-covered
    diffuseColor.a = clamp( ( a - 0.5 ) / max( fwidth( a ), 1e-4 ) + 0.5, 0.0, 1.0 );
    vec3 hc = mix( uRoot, uTip, smoothstep( 0.05, 0.9, vHairUv.y ) );
    hc *= 0.8 + 0.4 * hh( id * 3.7 + vHairAux.x * 11.0 );
    hc *= 1.0 - vHairAux.y * 0.28;
    diffuseColor.rgb = hc;
    hairShift = ( hh( id * 5.1 + vHairAux.x * 2.0 ) - 0.5 ) * 0.16;
    hairSpark = 0.55 + 0.9 * hh( floor( vHairUv.y * 40.0 ) + id * 13.0 );
}`);
    };
    m.customProgramCacheKey = () => `hair-${strands}-${headM ? 1 : 0}-${shine}-${coverage ? 1 : 0}`;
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
function paint(geo: THREE.BufferGeometry, m: MeshData, f: (c: THREE.Color, warm: number, fur: number, a: number, b: number) => void) {
    const n = m.warm.length;
    const out = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
        f(c, m.warm[i], m.fur[i], m.misc[i * 2], m.misc[i * 2 + 1]);
        out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

function cardGeometry(c: CardData) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(c.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(c.normal, 3));
    geo.setAttribute('hairTangent', new THREE.BufferAttribute(c.tangent, 3));
    geo.setAttribute('hairUv', new THREE.BufferAttribute(c.uv, 2));
    geo.setAttribute('hairAux', new THREE.BufferAttribute(c.aux, 2));
    geo.setIndex(new THREE.BufferAttribute(c.index, 1));
    geo.computeBoundingSphere();
    return geo;
}

/** Walk a point onto a surface (plus `lift` outwards) along the field's gradient. */
function onSurface(sdf: Fn, p: THREE.Vector3, lift = 0) {
    const e = 0.0005;
    for (let i = 0; i < 32; i++) {
        const d = sdf(p.x, p.y, p.z) - lift;
        const gx = sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z);
        const gy = sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z);
        const gz = sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e);
        const g = Math.hypot(gx, gy, gz) || 1;
        p.x -= (gx / g) * d; p.y -= (gy / g) * d; p.z -= (gz / g) * d;
        if (Math.abs(d) < 1e-5) break;
    }
    return p;
}
