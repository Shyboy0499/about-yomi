// ---------------------------------------------------------------------------
// Yomi in three.js: the worker's meshes, dressed in shell fur, with big eyes,
// lids, whiskers and a little mouth, and a lot of life: gaze, blinks,
// breathing, a waving paw, a blep, purring, shivering and getting sleepy.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import gsap from 'gsap';
import furVert from '../../shaders/fur.vert.glsl?raw';
import furFrag from '../../shaders/fur.frag.glsl?raw';
import eyeVert from '../../shaders/eye.vert.glsl?raw';
import eyeFrag from '../../shaders/eye.frag.glsl?raw';
import { LANDMARKS, buildGroups } from './sdf';
import type { BuildResult } from './yomi.worker';

const LID_OPEN = -1.2;
const LID_SHUT = 1.42;
const EYE_Y = LANDMARKS.eyes[0][1];
const EYE_Z = LANDMARKS.eyes[0][2];

export class Yomi {
    readonly root = new THREE.Group();
    readonly hitTargets: THREE.Mesh[] = [];
    readonly uniforms = {
        uShells: { value: 16 },
        uFurLength: { value: 0.04 },
        uGrow: { value: 0 },
        uPuff: { value: 0 },
        uTime: { value: 0 },
        uPurr: { value: 0 },
        uWind: { value: 1 },
        uThreshold: { value: 0.5 },
        uDensity: { value: 185 },
        uCream: { value: new THREE.Color('#f3eadf') },
        uFawn: { value: new THREE.Color('#cdb194') },
        uSeal: { value: new THREE.Color('#45301f') },
        uNoseColor: { value: new THREE.Color('#3a2a26') },
        uInnerEar: { value: new THREE.Color('#d39e9a') },
        uLightDir: { value: new THREE.Vector3(0, 1, 0) },
        uLightColor: { value: new THREE.Color('#ffffff') },
        uSky: { value: new THREE.Color('#ffffff') },
        uGround: { value: new THREE.Color('#888888') },
        uTint: { value: new THREE.Color('#2e6f95') },
        uTintAmount: { value: 0 },
        uThermal: { value: 0 },
        uLens: { value: new THREE.Vector3(0, 0, 0) },
        uLensOn: { value: 0 },
        uScanY: { value: -10 },
        uScanHalf: { value: 0.16 },
        uScanOn: { value: 0 },
        uLampPos: { value: new THREE.Vector3(5.2, 3.7, -3.35) },
        uLampColor: { value: new THREE.Color('#000000') },
    };
    readonly eyeUniforms = {
        uPupil: { value: 0.62 },
        uPupilTall: { value: 0.66 },
        uIrisSize: { value: 1.05 },
        uSclera: { value: new THREE.Color(0.28, 0.25, 0.22) }, // the little there is
        uIrisInner: { value: new THREE.Color('#d3ebf8') },
        uIrisOuter: { value: new THREE.Color('#5c93c9') },
        uLimbus: { value: new THREE.Color('#1f3b5a') },
        uLightDir: this.uniforms.uLightDir,
        uLightColor: this.uniforms.uLightColor,
    };

    private readonly body = new THREE.Group();
    private readonly head = new THREE.Group();
    private readonly tail = new THREE.Group();
    private readonly arm = new THREE.Group();
    private readonly balls: THREE.Mesh[] = [];
    private readonly lids: THREE.Mesh[] = [];
    private readonly sleepLine = new THREE.MeshBasicMaterial({ color: '#2b1e18', transparent: true, opacity: 0, depthWrite: false });
    private readonly wires: THREE.LineSegments[] = [];
    private readonly scanPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 10), new THREE.Plane(new THREE.Vector3(0, -1, 0), 10)];
    private readonly wireMaterial = new THREE.LineBasicMaterial({ color: '#a8e6ff', transparent: true, opacity: 0, depthWrite: false, clippingPlanes: this.scanPlanes });
    private tongue!: THREE.Mesh;

    private gaze: THREE.Vector3 | null = null;
    private focusPoint: THREE.Vector3 | null = null;
    private lastGaze = -10;
    private yaw = 0;
    private pitch = 0;
    private readonly pose = { roll: 0, nod: 0, lift: 0, wave: 0, blep: 0 };
    private blink = { v: 0 };
    private nextBlink = 2;
    private sleepy = 0;
    private shiver = 0;
    // pupils: narrow in daylight, wide and round in the dark or when there is something to hunt
    private dark = 0;
    private excite = 0;
    private pupil = 0.6;
    private readonly squint = { v: 0 };
    private tailFlick = 0;
    private meshMode = false;
    private scanTarget: number | null = null;
    private scanLocal = -10;
    private busy = { wave: false, blep: false };
    private time = 0;
    private readonly tmp = new THREE.Vector3();
    private readonly neckAt = new THREE.Vector3();

    constructor(data: BuildResult, shells: number) {
        this.uniforms.uShells.value = shells;
        const neck = new THREE.Vector3(...LANDMARKS.neck);
        const tailRoot = new THREE.Vector3(...LANDMARKS.tailRoot);
        const shoulder = new THREE.Vector3(...LANDMARKS.shoulder);

        this.neckAt.copy(neck);
        this.head.position.copy(neck);
        this.head.rotation.order = 'YXZ';
        this.tail.position.copy(tailRoot);
        this.arm.position.copy(shoulder);
        this.arm.rotation.order = 'ZXY';
        this.body.add(this.arm);
        this.root.add(this.body, this.head, this.tail);

        const base = new THREE.ShaderMaterial({ vertexShader: furVert, fragmentShader: furFrag, uniforms: this.uniforms });
        const shell = new THREE.ShaderMaterial({ vertexShader: furVert, fragmentShader: furFrag, uniforms: this.uniforms, defines: { SHELLS: '' } });

        for (const m of data.meshes) {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
            geo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
            geo.setAttribute('aWarm', new THREE.BufferAttribute(m.warm, 1));
            geo.setAttribute('aFur', new THREE.BufferAttribute(m.fur, 1));
            geo.setAttribute('aMisc', new THREE.BufferAttribute(m.misc, 2));
            geo.setIndex(new THREE.BufferAttribute(m.index, 1));
            geo.computeBoundingSphere();
            geo.boundingSphere!.radius += 0.12;

            const skin = new THREE.Mesh(geo, base);
            skin.castShadow = true;
            skin.name = `yomi-${m.name}`;

            const coatGeo = new THREE.InstancedBufferGeometry();
            coatGeo.index = geo.index;
            for (const [key, attr] of Object.entries(geo.attributes)) coatGeo.setAttribute(key, attr);
            coatGeo.boundingSphere = geo.boundingSphere!.clone();
            coatGeo.instanceCount = shells - 1;
            const coat = new THREE.Mesh(coatGeo, shell);
            coat.userData.noAO = true; // AO is taken from the skin underneath

            const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), this.wireMaterial);
            wire.visible = false;
            wire.userData.noAO = true;
            this.wires.push(wire);

            const [parent, offset] =
                m.name === 'head' ? [this.head, neck] :
                m.name === 'tail' ? [this.tail, tailRoot] :
                m.name === 'paw' ? [this.arm, shoulder] :
                [this.body, new THREE.Vector3()];
            for (const o of [skin, coat, wire]) {
                o.position.copy(offset).negate();
                parent.add(o);
            }
            this.hitTargets.push(skin);
        }

        this.buildEyes(neck);
        this.buildWhiskers(neck);
        this.buildMouth(neck);
    }

    private buildEyes(neck: THREE.Vector3) {
        const r = LANDMARKS.eyeRadius;
        const eyeMat = new THREE.ShaderMaterial({ vertexShader: eyeVert, fragmentShader: eyeFrag, uniforms: this.eyeUniforms });
        const lidMat = new THREE.MeshStandardMaterial({ color: '#c4a98c', roughness: 0.95 });
        // closed eyes are drawn the cartoon way: a soft "‿" across each lid
        const arc: THREE.Vector3[] = [];
        for (let i = 0; i <= 12; i++) {
            const t = i / 6 - 1;
            const x = t * r * 0.74, y = -r * 0.1 - (1 - t * t) * r * 0.2;
            arc.push(new THREE.Vector3(x, y, Math.sqrt(Math.max(0, (r * 1.075) ** 2 - x * x - y * y))));
        }
        const arcGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 24, 0.0055, 6);
        const ballGeo = new THREE.SphereGeometry(r, 48, 32);
        const lidGeo = new THREE.SphereGeometry(r * 1.05, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2);
        LANDMARKS.eyes.forEach((e, i) => {
            const side = i === 0 ? -1 : 1;
            const socket = new THREE.Group();
            socket.position.set(e[0], e[1], e[2]).sub(neck);
            socket.rotation.set(-0.04, side * 0.15, 0);
            const ball = new THREE.Mesh(ballGeo, eyeMat);
            const lid = new THREE.Mesh(lidGeo, lidMat);
            lid.rotation.x = LID_OPEN;
            lid.userData.noAO = true;
            const line = new THREE.Mesh(arcGeo, this.sleepLine);
            line.userData.noAO = true;
            socket.add(ball, lid, line);
            this.head.add(socket);
            this.balls.push(ball);
            this.lids.push(lid);
        });
    }

    private buildWhiskers(neck: THREE.Vector3) {
        const mat = new THREE.MeshStandardMaterial({ color: '#fbf7f0', roughness: 0.35, transparent: true, opacity: 0.62 });
        const group = new THREE.Group();
        group.position.copy(neck).negate();
        const rand = mulberry(7);
        const [nx, ny] = LANDMARKS.nose;
        for (const side of [-1, 1]) {
            for (let i = 0; i < 3; i++) {
                const root = new THREE.Vector3(nx + side * (0.075 + 0.012 * i), ny - 0.03 - 0.014 * i, 0.466 - 0.008 * i);
                const len = 0.24 + rand() * 0.06;
                const tip = new THREE.Vector3(side * (0.08 + len), ny + 0.03 - i * 0.055, 0.43 - len * 0.32);
                const mid = root.clone().lerp(tip, 0.45).add(new THREE.Vector3(0, 0.025, 0.035));
                const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([root, mid, tip]), 12, 0.0013, 4), mat);
                m.userData.noAO = true;
                group.add(m);
            }
            // one brow whisker above each eye
            const root = new THREE.Vector3(side * 0.19, EYE_Y + 0.13, 0.4);
            const tip = root.clone().add(new THREE.Vector3(side * 0.11, 0.1, -0.03));
            const mid = root.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.015, 0.02));
            const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([root, mid, tip]), 8, 0.0012, 4), mat);
            m.userData.noAO = true;
            group.add(m);
        }
        this.head.add(group);
    }

    /** a little "ω" mouth drawn on the muzzle, and a tongue tucked behind it */
    private buildMouth(neck: THREE.Vector3) {
        const headSdf = buildGroups().find((g) => g.name === 'head')!.sdf;
        const onSurface = (x: number, y: number, lift: number) => {
            let z = 0.62;
            for (let i = 0; i < 60; i++) {
                const d = headSdf(x, y, z);
                if (d < 0.0005) break;
                z -= Math.max(d, 0.001);
            }
            return new THREE.Vector3(x, y, z + lift);
        };
        const [, ny] = LANDMARKS.nose;
        const top = ny - 0.026, joint = ny - 0.046, r = 0.022;
        const pts = [onSurface(0, top, 0.004), onSurface(0, joint, 0.004)];
        const mat = new THREE.MeshStandardMaterial({ color: '#2b1e18', roughness: 0.7 });
        const group = new THREE.Group();
        group.position.copy(neck).negate();
        group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 4, 0.0038, 6), mat));
        for (const side of [-1, 1]) {
            const arc: THREE.Vector3[] = [];
            for (let i = 0; i <= 10; i++) {
                const a = Math.PI + (i / 10) * (Math.PI + 0.45); // half circle below, then a small upturn
                arc.push(onSurface(side * (r + Math.cos(a) * r), joint + Math.sin(a) * r * 0.8, 0.004));
            }
            group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 20, 0.0034, 6), mat));
        }
        for (const o of group.children) o.userData.noAO = true;

        const tongue = new THREE.Mesh(
            new THREE.SphereGeometry(1, 24, 16),
            new THREE.MeshStandardMaterial({ color: '#e58c93', roughness: 0.45 }),
        );
        const mouth = onSurface(0, joint - 0.012, -0.012);
        tongue.position.copy(mouth);
        tongue.scale.set(0.022, 0.0001, 0.026);
        tongue.rotation.x = 0.5;
        tongue.userData.noAO = true;
        tongue.userData.rest = mouth.clone();
        group.add(tongue);
        this.tongue = tongue;
        this.head.add(group);
    }

    /** Light the fur the same way the room is lit. */
    matchLights(sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, ambientBoost = 1) {
        this.uniforms.uLightDir.value.copy(sun.position).sub(sun.target.position).normalize();
        this.uniforms.uLightColor.value.copy(sun.color).multiplyScalar(sun.intensity * 0.42);
        this.uniforms.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity * ambientBoost);
        this.uniforms.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity * ambientBoost);
    }

    /** One warm point light for the fur: the floor lamp, or the porch lantern once Yomi is home. */
    setLamp(position: THREE.Vector3, color: THREE.Color) {
        this.uniforms.uLampPos.value.copy(position);
        this.uniforms.uLampColor.value.copy(color);
    }

    /**
     * Hop from spot to spot (world positions on the floor), turning to face
     * `yaw` by each landing: crouch, leap, stretch in the air, squash on landing.
     */
    hop(steps: { to: THREE.Vector3; yaw: number }[], onLand?: (step: number) => void) {
        const r = this.root;
        const tl = gsap.timeline();
        const from = new THREE.Vector3();
        steps.forEach((s, i) => {
            const jump = { t: 0 };
            let yaw0 = 0, yaw1 = 0, height = 0;
            const dist = i === 0 ? r.position.distanceTo(s.to) : steps[i - 1].to.distanceTo(s.to);
            const air = 0.34 + dist * 0.06;
            tl.to(r.scale, { x: 1.07, y: 0.86, z: 1.07, duration: 0.15, ease: 'power2.out' }, i === 0 ? 0 : '-=0.28')
              .to(jump, {
                  t: 1, duration: air, ease: 'none',
                  onStart: () => {
                      from.copy(r.position);
                      yaw0 = r.rotation.y;
                      yaw1 = yaw0 + (((s.yaw - yaw0 + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
                      height = 0.22 + Math.abs(s.to.y - from.y) + dist * 0.16;
                  },
                  onUpdate: () => {
                      const t = jump.t;
                      r.position.lerpVectors(from, s.to, t);
                      r.position.y += 4 * height * t * (1 - t);
                      r.rotation.y = yaw0 + (yaw1 - yaw0) * (t * t * (3 - 2 * t));
                  },
              })
              .to(r.scale, { x: 0.93, y: 1.12, z: 0.93, duration: 0.13, ease: 'power2.out' }, '<')
              .to(r.scale, { x: 1, y: 1, z: 1, duration: air - 0.18, ease: 'sine.inOut' }, '<0.13')
              .to(r.scale, { x: 1.1, y: 0.84, z: 1.1, duration: 0.07, ease: 'power2.in', onStart: () => onLand?.(i) })
              .to(r.scale, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'elastic.out(1, 0.45)' });
        });
        return tl;
    }

    /** Where the pointer is (world space). It wins over everything for a few seconds. */
    lookAt(point: THREE.Vector3 | null) {
        if (point) {
            this.gaze = (this.gaze ?? new THREE.Vector3()).copy(point);
            this.lastGaze = this.time;
        } else {
            this.gaze = null;
        }
    }

    /** Something worth watching in this chapter (world space), or null to let the mind wander. */
    focus(point: THREE.Vector3 | null) {
        if (point) this.focusPoint = (this.focusPoint ?? new THREE.Vector3()).copy(point);
        else this.focusPoint = null;
    }

    growFur(duration = 2.6) {
        return gsap.fromTo(this.uniforms.uGrow, { value: 0 }, { value: 1, duration, ease: 'power2.out' });
    }

    setFur(v: number) {
        gsap.to(this.uniforms.uGrow, { value: v, duration: 0.5, ease: 'power2.out', overwrite: true });
    }

    /** 0 = the warmest room (pale points) … 1 = a cold winter (dark points, fluffed up, shivering). */
    setCold(v: number) {
        gsap.to(this.uniforms.uThreshold, { value: THREE.MathUtils.lerp(0.98, 0.14, v), duration: 0.6, ease: 'power2.out', overwrite: true });
        gsap.to(this.uniforms.uPuff, { value: THREE.MathUtils.smoothstep(v, 0.55, 1) * 0.6, duration: 1.2, ease: 'power2.out', overwrite: true });
        this.shiver = THREE.MathUtils.smoothstep(v, 0.8, 1);
    }

    /** 0..1: show the fur as a thermal camera would see it. */
    setThermal(v: number) {
        this.uniforms.uThermal.value = v;
    }

    /** The heat camera: inside a circle on screen (drawing-buffer pixels, y up) the fur shows its heat map. */
    setLens(x: number, y: number, r: number, on: number) {
        this.uniforms.uLens.value.set(x, y, r);
        this.uniforms.uLensOn.value = on;
    }

    /** Height (in Yomi's own units, 0 = paws) of the scanner band, or null to switch it off. */
    setScan(y: number | null) {
        this.scanTarget = y;
    }

    /** 0 = wide awake … 1 = can barely keep those eyes open … 1.6 = fast asleep. */
    setSleepy(v: number) {
        this.sleepy = v;
    }

    /** How dark it looks to Yomi (0 = bright afternoon … 1 = lights out), and how keen (0 … 1) Yomi is on something. */
    setEyes(dark: number, excite = 0) {
        this.dark = THREE.MathUtils.clamp(dark, 0, 1);
        this.excite = THREE.MathUtils.clamp(excite, 0, 1);
    }

    /** Woken from a doze: the eyes snap open, a quick double blink, and the head comes up. */
    wake() {
        this.blink.v = 0.7;
        gsap.timeline()
            .to(this.blink, { v: 0, duration: 0.12, ease: 'power2.out' })
            .to(this.blink, { v: 1, duration: 0.06, ease: 'power2.in' }, 0.32)
            .to(this.blink, { v: 0, duration: 0.1, ease: 'power2.out' });
        gsap.fromTo(this.pose, { nod: -0.09 }, { nod: 0, duration: 0.55, ease: 'back.out(2)' });
        this.nextBlink = this.time + 3;
    }

    /** A light came on: a quick squint against it, and the pupils snap narrow (they do that by themselves). */
    dazzle() {
        gsap.timeline()
            .to(this.blink, { v: 0.72, duration: 0.12, ease: 'power2.out' }, 0)
            .to(this.blink, { v: 0, duration: 0.6, ease: 'power2.inOut' }, 0.35)
            .to(this.pose, { nod: -0.05, duration: 0.2, ease: 'power2.out' }, 0)
            .to(this.pose, { nod: 0, duration: 0.7, ease: 'power2.inOut' }, 0.35);
        this.nextBlink = this.time + 3;
    }

    showMesh(on: boolean) {
        this.meshMode = on;
    }

    /** A point in Yomi's model space on the head, in world space as the head is posed right now. */
    headPoint(x: number, y: number, z: number, out = new THREE.Vector3()) {
        this.head.updateWorldMatrix(true, false);
        return this.head.localToWorld(out.set(x, y, z).sub(this.neckAt));
    }

    /** Hello! The near front paw goes up, waves, and comes back down. */
    wave() {
        if (this.busy.wave) return;
        this.busy.wave = true;
        const p = this.pose;
        gsap.timeline({ onComplete: () => { this.busy.wave = false; } })
            .to(p, { lift: 1, duration: 0.55, ease: 'back.out(1.6)' })
            .to(p, { roll: -0.12, duration: 0.5, ease: 'power2.out' }, 0)
            .to(p, { wave: 1, duration: 0.2, ease: 'sine.inOut', repeat: 5, yoyo: true }, 0.4)
            .to(p, { wave: 0, duration: 0.15 })
            .to(p, { lift: 0, duration: 0.6, ease: 'power2.inOut' })
            .to(p, { roll: 0, duration: 0.6, ease: 'power2.inOut' }, '<');
    }

    /** The tongue, briefly. */
    blep() {
        if (this.busy.blep) return;
        this.busy.blep = true;
        gsap.timeline({ onComplete: () => { this.busy.blep = false; } })
            .to(this.pose, { blep: 1, duration: 0.25, ease: 'back.out(2)' })
            .to(this.pose, { blep: 0, duration: 0.3, ease: 'power2.in' }, 1.6);
    }

    /** The slow blink, which is how cats say they trust you: eyes closing slowly, a beat, open again. */
    slowBlink() {
        gsap.timeline()
            .to(this.blink, { v: 0.9, duration: 0.6, ease: 'sine.inOut' }, 0)
            .to(this.blink, { v: 0, duration: 0.85, ease: 'sine.inOut' }, 1.0)
            .to(this.pose, { nod: -0.035, duration: 0.65, ease: 'sine.inOut' }, 0)
            .to(this.pose, { nod: 0, duration: 0.95, ease: 'sine.inOut' }, 1.0);
        this.nextBlink = this.time + 4.5;
    }

    /** A curious head tilt, e.g. when the TV changes channel. */
    tilt() {
        const side = Math.random() < 0.5 ? -1 : 1;
        gsap.timeline()
            .to(this.pose, { roll: side * 0.26, duration: 0.35, ease: 'back.out(2)' })
            .to(this.pose, { roll: 0, duration: 0.8, ease: 'power2.inOut' }, 1.1);
    }

    pet(side = 0) {
        const tl = gsap.timeline();
        tl.to(this.uniforms.uPurr, { value: 1, duration: 0.25 }, 0)
          .to(this.uniforms.uPurr, { value: 0, duration: 1.4, ease: 'power1.in' }, 1.2)
          .to(this.blink, { v: 0.86, duration: 0.45, ease: 'power2.out' }, 0)
          .to(this.blink, { v: 0, duration: 0.7, ease: 'power2.inOut' }, 1.1)
          .to(this.pose, { roll: side * 0.18, nod: -0.06, duration: 0.6, ease: 'power2.out' }, 0)
          .to(this.pose, { roll: 0, nod: 0, duration: 1.2, ease: 'power2.inOut' }, 1.0)
          .to(this.squint, { v: 1, duration: 0.5 }, 0)
          .to(this.squint, { v: 0, duration: 1.2 }, 1.2);
        this.nextBlink = this.time + 4;
        return tl;
    }

    update(dt: number, time: number) {
        this.time = time;
        const u = this.uniforms;
        u.uTime.value = time;
        const k = (rate: number) => 1 - Math.exp(-dt * rate);

        // gaze: the pointer first, then whatever this chapter is about, otherwise look around
        let tYaw: number, tPitch: number;
        const target = this.gaze && time - this.lastGaze < 4 ? this.gaze : this.focusPoint;
        if (target) {
            this.tmp.copy(target);
            this.root.worldToLocal(this.tmp);
            const dx = this.tmp.x, dy = this.tmp.y - EYE_Y, dz = this.tmp.z - EYE_Z;
            tYaw = Math.atan2(dx, Math.max(dz, 0.25));
            tPitch = Math.atan2(dy, Math.hypot(dx, dz));
        } else {
            tYaw = Math.sin(time * 0.23) * 0.35 + Math.sin(time * 0.61) * 0.12;
            tPitch = Math.sin(time * 0.17 + 1.3) * 0.1;
        }
        tYaw = THREE.MathUtils.clamp(tYaw, -0.8, 0.8);
        tPitch = THREE.MathUtils.clamp(tPitch, -0.35, 0.45);
        this.yaw += (tYaw - this.yaw) * k(3.2);
        this.pitch += (tPitch - this.pitch) * k(3.2);
        const headYaw = this.yaw * 0.75, headPitch = this.pitch * 0.6;
        const p = this.pose;
        const shiver = this.shiver * Math.sin(time * 47) * 0.012;
        const droop = Math.min(this.sleepy, 1.4) * 0.22;
        this.head.rotation.set(-headPitch + droop - p.nod, headYaw, p.roll + shiver);
        for (const ball of this.balls) {
            ball.rotation.y = THREE.MathUtils.clamp(this.yaw - headYaw, -0.3, 0.3);
            ball.rotation.x = -THREE.MathUtils.clamp(this.pitch - headPitch, -0.2, 0.2);
        }

        // blinking (slower and heavier when sleepy)
        if (time > this.nextBlink) {
            const double = Math.random() < 0.18;
            const slow = 1 + this.sleepy * 3;
            const tl = gsap.timeline();
            tl.to(this.blink, { v: 1, duration: 0.07 * slow, ease: 'power2.in' }).to(this.blink, { v: 0, duration: 0.12 * slow, ease: 'power2.out' });
            if (double && this.sleepy < 0.5) tl.to(this.blink, { v: 1, duration: 0.07 }).to(this.blink, { v: 0, duration: 0.12 });
            this.nextBlink = time + 2.6 + Math.random() * 4;
        }
        const lidBase = Math.min(1, this.sleepy * 0.62);
        const lid = Math.max(lidBase, this.blink.v);
        const lidAngle = THREE.MathUtils.lerp(LID_OPEN, LID_SHUT, lid);
        for (const l of this.lids) l.rotation.x = lidAngle;
        this.sleepLine.opacity = THREE.MathUtils.smoothstep(lid, 0.86, 0.98);
        this.sleepLine.visible = this.sleepLine.opacity > 0.01;

        // pupils: open slowly in the dark, close fast in the light, as real ones do
        const wantPupil = THREE.MathUtils.lerp(0.6, 1.02, this.dark) + 0.24 * this.excite * (1 - this.dark * 0.5) - 0.17 * this.squint.v;
        this.pupil += (wantPupil - this.pupil) * k(wantPupil > this.pupil ? 1.4 : 7);
        this.eyeUniforms.uPupil.value = this.pupil;
        this.eyeUniforms.uPupilTall.value = 0.66 + 0.08 * THREE.MathUtils.smoothstep(this.pupil, 0.7, 1.05); // and rounder, wide open

        // the waving paw: up and forward, then side to side
        this.arm.rotation.x = -2.45 * p.lift;
        this.arm.rotation.z = -p.lift * (0.5 + (p.wave - 0.5) * 0.55);

        // the blep
        const rest = this.tongue.userData.rest as THREE.Vector3;
        this.tongue.visible = p.blep > 0.001;
        this.tongue.scale.y = 0.0001 + 0.009 * p.blep;
        this.tongue.position.set(rest.x, rest.y - 0.004 * p.blep, rest.z + 0.016 * p.blep);

        // scanner band and the full mesh view share one mechanism
        const want = this.meshMode ? 0.85 : this.scanTarget;
        u.uScanOn.value += ((want === null ? 0 : 1) - u.uScanOn.value) * k(6);
        if (want !== null) {
            u.uScanHalf.value += ((this.meshMode ? 1.4 : 0.17) - u.uScanHalf.value) * k(5);
            this.scanLocal = this.scanLocal < -5 ? want : this.scanLocal + (want - this.scanLocal) * k(8);
        }
        const wiresOn = u.uScanOn.value > 0.01;
        this.wireMaterial.opacity = u.uScanOn.value * 0.85;
        u.uTintAmount.value = u.uScanOn.value * 0.12;
        const worldY = this.root.position.y + this.scanLocal;
        u.uScanY.value = worldY;
        this.scanPlanes[0].constant = -(worldY - u.uScanHalf.value);
        this.scanPlanes[1].constant = worldY + u.uScanHalf.value;
        for (const w of this.wires) w.visible = wiresOn;

        // breathing (slower when sleepy) and a lazy tail
        const breath = Math.sin(time * (1.55 - this.sleepy * 0.6));
        this.body.scale.set(1 + breath * 0.006, 1 + breath * 0.012, 1);
        this.head.position.y = LANDMARKS.neck[1] + breath * 0.007 - Math.min(this.sleepy, 1.4) * 0.02;
        // and a tip that twitches while there is something to hunt, in little bursts
        this.tailFlick += (this.excite - this.tailFlick) * k(3);
        const flick = this.tailFlick * Math.sin(time * 9.5) * (0.6 + 0.4 * Math.sin(time * 1.9)) * 0.05;
        this.tail.rotation.y = Math.sin(time * 0.8) * 0.03 + Math.sin(time * 2.1) * 0.012 + flick;
    }
}

function mulberry(seed: number) {
    return () => {
        seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
