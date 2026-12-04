// ---------------------------------------------------------------------------
// Yomi in three.js: the worker's meshes, dressed in shell fur, with eyes,
// lids and whiskers, and a little life (gaze, blinks, breathing, tail, purr).
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import gsap from 'gsap';
import furVert from '../../shaders/fur.vert.glsl?raw';
import furFrag from '../../shaders/fur.frag.glsl?raw';
import eyeVert from '../../shaders/eye.vert.glsl?raw';
import eyeFrag from '../../shaders/eye.frag.glsl?raw';
import { LANDMARKS } from './sdf';
import type { BuildResult } from './yomi.worker';

const LID_OPEN = -0.9;
const LID_SHUT = 1.42;

export class Yomi {
    readonly root = new THREE.Group();
    readonly hitTargets: THREE.Mesh[] = [];
    readonly uniforms = {
        uShells: { value: 16 },
        uFurLength: { value: 0.05 },
        uGrow: { value: 0 },
        uTime: { value: 0 },
        uPurr: { value: 0 },
        uWind: { value: 1 },
        uThreshold: { value: 0.5 },
        uDensity: { value: 150 },
        uCream: { value: new THREE.Color('#f0e6d8') },
        uFawn: { value: new THREE.Color('#c8ab8c') },
        uSeal: { value: new THREE.Color('#3a271d') },
        uNoseColor: { value: new THREE.Color('#2a201c') },
        uInnerEar: { value: new THREE.Color('#8f716a') },
        uLightDir: { value: new THREE.Vector3(0, 1, 0) },
        uLightColor: { value: new THREE.Color('#ffffff') },
        uSky: { value: new THREE.Color('#ffffff') },
        uGround: { value: new THREE.Color('#888888') },
        uTint: { value: new THREE.Color('#2e6f95') },
        uTintAmount: { value: 0 },
    };
    readonly eyeUniforms = {
        uPupil: { value: 0.5 },
        uIrisInner: { value: new THREE.Color('#c2dced') },
        uIrisOuter: { value: new THREE.Color('#6d96bf') },
        uLimbus: { value: new THREE.Color('#2b4763') },
        uLightDir: this.uniforms.uLightDir,
        uLightColor: this.uniforms.uLightColor,
    };

    private readonly body = new THREE.Group();
    private readonly head = new THREE.Group();
    private readonly tail = new THREE.Group();
    private readonly balls: THREE.Mesh[] = [];
    private readonly lids: THREE.Mesh[] = [];
    private readonly wires: THREE.LineSegments[] = [];
    private readonly wireMaterial = new THREE.LineBasicMaterial({ color: '#2e6f95', transparent: true, opacity: 0, depthWrite: false });

    private gaze: THREE.Vector3 | null = null;
    private lastGaze = -10;
    private yaw = 0;
    private pitch = 0;
    private roll = 0;
    private blink = { v: 0 };
    private nextBlink = 2;
    private time = 0;
    private readonly tmp = new THREE.Vector3();

    constructor(data: BuildResult, shells: number) {
        this.uniforms.uShells.value = shells;
        const neck = new THREE.Vector3(...LANDMARKS.neck);
        const tailRoot = new THREE.Vector3(...LANDMARKS.tailRoot);

        this.head.position.copy(neck);
        this.head.rotation.order = 'YXZ';
        this.tail.position.copy(tailRoot);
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
            this.wires.push(wire);

            const parent = m.name === 'head' ? this.head : m.name === 'tail' ? this.tail : this.body;
            const offset = m.name === 'head' ? neck : m.name === 'tail' ? tailRoot : new THREE.Vector3();
            for (const o of [skin, coat, wire]) {
                o.position.copy(offset).negate();
                parent.add(o);
            }
            this.hitTargets.push(skin);
        }

        this.buildEyes(neck);
        this.buildWhiskers(neck);
    }

    private buildEyes(neck: THREE.Vector3) {
        const r = LANDMARKS.eyeRadius;
        const eyeMat = new THREE.ShaderMaterial({ vertexShader: eyeVert, fragmentShader: eyeFrag, uniforms: this.eyeUniforms });
        const lidMat = new THREE.MeshStandardMaterial({ color: '#33231b', roughness: 0.9 });
        const ballGeo = new THREE.SphereGeometry(r, 48, 32);
        const lidGeo = new THREE.SphereGeometry(r * 1.07, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2);
        LANDMARKS.eyes.forEach((e, i) => {
            const side = i === 0 ? -1 : 1;
            const socket = new THREE.Group();
            socket.position.set(e[0], e[1], e[2]).sub(neck);
            socket.rotation.set(-0.06, side * 0.2, 0);
            const ball = new THREE.Mesh(ballGeo, eyeMat);
            const lid = new THREE.Mesh(lidGeo, lidMat);
            lid.rotation.x = LID_OPEN;
            lid.userData.noAO = true;
            socket.add(ball, lid);
            this.head.add(socket);
            this.balls.push(ball);
            this.lids.push(lid);
        });
    }

    private buildWhiskers(neck: THREE.Vector3) {
        const mat = new THREE.MeshStandardMaterial({ color: '#fbf7f0', roughness: 0.35, transparent: true, opacity: 0.75 });
        const group = new THREE.Group();
        group.position.copy(neck).negate();
        const rand = mulberry(7);
        for (const side of [-1, 1]) {
            for (let i = 0; i < 6; i++) {
                const root = new THREE.Vector3(side * (0.055 + 0.012 * i), 0.852 - 0.012 * i, 0.792 - 0.006 * i);
                const spread = (i - 2.5) * 0.06;
                const len = 0.42 + rand() * 0.12;
                const tip = new THREE.Vector3(side * (0.06 + len), 0.86 - spread * 1.4 - 0.08, 0.72 - len * 0.35);
                const mid = root.clone().lerp(tip, 0.45).add(new THREE.Vector3(0, 0.035, 0.05));
                const curve = new THREE.CatmullRomCurve3([root, mid, tip]);
                const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.0017, 4), mat);
                m.userData.noAO = true;
                group.add(m);
            }
            // brow whiskers above the eyes
            for (let i = 0; i < 2; i++) {
                const root = new THREE.Vector3(side * (0.11 + i * 0.05), 1.1 - i * 0.01, 0.73 - i * 0.03);
                const tip = root.clone().add(new THREE.Vector3(side * (0.16 + i * 0.05), 0.12, -0.02));
                const mid = root.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.02, 0.03));
                const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([root, mid, tip]), 10, 0.0015, 4), mat);
                m.userData.noAO = true;
                group.add(m);
            }
        }
        this.head.add(group);
    }

    /** Light the fur the same way the room is lit. */
    matchLights(sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, ambientBoost = 1) {
        this.uniforms.uLightDir.value.copy(sun.position).sub(sun.target.position).normalize();
        this.uniforms.uLightColor.value.copy(sun.color).multiplyScalar(sun.intensity * 0.42);
        this.uniforms.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity * ambientBoost);
        this.uniforms.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity * ambientBoost);
    }

    /** Where Yomi should look (world space), or null to let Yomi's mind wander. */
    lookAt(point: THREE.Vector3 | null) {
        if (point) {
            this.gaze = (this.gaze ?? new THREE.Vector3()).copy(point);
            this.lastGaze = this.time;
        } else {
            this.gaze = null;
        }
    }

    growFur(duration = 2.6) {
        return gsap.fromTo(this.uniforms.uGrow, { value: 0 }, { value: 1, duration, ease: 'power2.out' });
    }

    setFur(v: number) {
        gsap.to(this.uniforms.uGrow, { value: v, duration: 0.5, ease: 'power2.out', overwrite: true });
    }

    /** 0 = the warmest room (pale points) … 1 = a cold winter (dark points). */
    setCold(v: number) {
        gsap.to(this.uniforms.uThreshold, { value: THREE.MathUtils.lerp(0.98, 0.14, v), duration: 0.6, ease: 'power2.out', overwrite: true });
    }

    showMesh(on: boolean) {
        for (const w of this.wires) w.visible = true;
        gsap.to(this.wireMaterial, {
            opacity: on ? 0.5 : 0, duration: 0.6, ease: 'power2.out', overwrite: true,
            onComplete: () => { if (!on) for (const w of this.wires) w.visible = false; },
        });
        gsap.to(this.uniforms.uGrow, { value: on ? 0 : 1, duration: on ? 0.6 : 1.4, ease: 'power2.inOut', overwrite: true });
        gsap.to(this.uniforms.uTintAmount, { value: on ? 0.12 : 0, duration: 0.6, overwrite: true });
    }

    pet(side = 0) {
        const tl = gsap.timeline();
        tl.to(this.uniforms.uPurr, { value: 1, duration: 0.25 }, 0)
          .to(this.uniforms.uPurr, { value: 0, duration: 1.4, ease: 'power1.in' }, 1.2)
          .to(this.blink, { v: 0.82, duration: 0.45, ease: 'power2.out' }, 0)
          .to(this.blink, { v: 0, duration: 0.7, ease: 'power2.inOut' }, 1.1)
          .to(this, { roll: side * 0.16, duration: 0.6, ease: 'power2.out' }, 0)
          .to(this, { roll: 0, duration: 1.2, ease: 'power2.inOut' }, 1.0)
          .to(this.eyeUniforms.uPupil, { value: 0.3, duration: 0.5 }, 0)
          .to(this.eyeUniforms.uPupil, { value: 0.5, duration: 1.2 }, 1.2);
        this.nextBlink = this.time + 4;
        return tl;
    }

    update(dt: number, time: number) {
        this.time = time;
        this.uniforms.uTime.value = time;

        // gaze: follow the pointer, otherwise look around slowly
        let tYaw: number, tPitch: number;
        if (this.gaze && time - this.lastGaze < 4) {
            this.tmp.copy(this.gaze);
            this.root.worldToLocal(this.tmp);
            const dx = this.tmp.x, dy = this.tmp.y - 1.0, dz = this.tmp.z - 0.5;
            tYaw = Math.atan2(dx, Math.max(dz, 0.25));
            tPitch = Math.atan2(dy, Math.hypot(dx, dz));
        } else {
            tYaw = Math.sin(time * 0.23) * 0.35 + Math.sin(time * 0.61) * 0.12;
            tPitch = Math.sin(time * 0.17 + 1.3) * 0.1;
        }
        tYaw = THREE.MathUtils.clamp(tYaw, -0.75, 0.75);
        tPitch = THREE.MathUtils.clamp(tPitch, -0.35, 0.45);
        const k = 1 - Math.exp(-dt * 3.2);
        this.yaw += (tYaw - this.yaw) * k;
        this.pitch += (tPitch - this.pitch) * k;
        const headYaw = this.yaw * 0.72, headPitch = this.pitch * 0.6;
        this.head.rotation.set(-headPitch, headYaw, this.roll);
        for (const ball of this.balls) {
            ball.rotation.y = THREE.MathUtils.clamp(this.yaw - headYaw, -0.3, 0.3);
            ball.rotation.x = -THREE.MathUtils.clamp(this.pitch - headPitch, -0.2, 0.2);
        }

        // blinking
        if (time > this.nextBlink) {
            const double = Math.random() < 0.18;
            const tl = gsap.timeline();
            tl.to(this.blink, { v: 1, duration: 0.07, ease: 'power2.in' }).to(this.blink, { v: 0, duration: 0.12, ease: 'power2.out' });
            if (double) tl.to(this.blink, { v: 1, duration: 0.07 }).to(this.blink, { v: 0, duration: 0.12 });
            this.nextBlink = time + 2.6 + Math.random() * 4;
        }
        const lidAngle = THREE.MathUtils.lerp(LID_OPEN, LID_SHUT, this.blink.v);
        for (const lid of this.lids) lid.rotation.x = lidAngle;

        // breathing and a lazy tail
        const breath = Math.sin(time * 1.55);
        this.body.scale.set(1 + breath * 0.005, 1 + breath * 0.011, 1);
        this.head.position.y = LANDMARKS.neck[1] + breath * 0.006;
        this.tail.rotation.y = Math.sin(time * 0.8) * 0.05 + Math.sin(time * 2.1) * 0.018;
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
