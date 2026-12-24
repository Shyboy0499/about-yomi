// ---------------------------------------------------------------------------
// Shader 专场: five framed photos of Yomi on the back wall. One fragment
// shader, five looks (liquid, rug-dot halftone, seal-point duotone, mosaic,
// blue-eyes-only). The frames keep cycling through all the photos with a
// noise dissolve, and each one comes alive when you hover it.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import gsap from 'gsap';
import vert from '../shaders/photo.vert.glsl?raw';
import frag from '../shaders/photo.frag.glsl?raw';
import { WALL_Z } from './room';

export const EFFECTS = ['Liquid', 'Rug dots', 'Seal point', 'Mosaic', 'Blue eyes'];

export interface PhotoFrame {
    mesh: THREE.Mesh;
    material: THREE.ShaderMaterial;
    photo: number;
    mode: number;
    /** hangs from a nail, so it can swing */
    hang: THREE.Group;
    swing: { angle: number };
    tilt: number;
}

export interface Wall {
    group: THREE.Group;
    frames: PhotoFrame[];
    centre: THREE.Vector3;
    width: number;
    setHover(frame: PhotoFrame | null, uv?: THREE.Vector2): void;
    /** set every frame swinging on its nail, as if someone walked past */
    nudge(): void;
    update(time: number): void;
    /** 0 … frames: how many frames have moved on to the second set of photos. */
    setStep(step: number): void;
}

const PHOTO_W = 1.0, PHOTO_H = 1.333;

export function buildWall(textures: THREE.Texture[], labelFont: string): Wall {
    const group = new THREE.Group();
    const frames: PhotoFrame[] = [];
    const xs = [-3.2, -1.6, 0, 1.6, 3.2];
    const y = 3.05;
    const palette = {
        uGreen: { value: new THREE.Color('#4d5843') },
        uDot: { value: new THREE.Color('#d8d5c4') },
        uSeal: { value: new THREE.Color('#2f2019') },
        uFawn: { value: new THREE.Color('#b8987a') },
        uCream: { value: new THREE.Color('#f3ebdf') },
    };
    const time = { value: 0 };
    const woods = [
        new THREE.MeshStandardMaterial({ color: '#1c1916', roughness: 0.55 }),
        new THREE.MeshStandardMaterial({ color: '#a77b50', roughness: 0.6 }),
    ];
    const matMaterial = new THREE.MeshStandardMaterial({ color: '#f5f0e7', roughness: 0.95 });
    const nailMaterial = new THREE.MeshStandardMaterial({ color: '#3b342d', roughness: 0.4, metalness: 0.6 });
    const stringMaterial = new THREE.MeshStandardMaterial({ color: '#5a4f45', roughness: 0.8 });
    const drop = PHOTO_H / 2 + 0.42; // nail height above the photo's centre
    const frameTop = PHOTO_H / 2 + 0.205;

    xs.forEach((x, i) => {
        const tex = textures[i % textures.length];
        const material = new THREE.ShaderMaterial({
            vertexShader: vert,
            fragmentShader: frag,
            uniforms: {
                uTexA: { value: tex },
                uTexB: { value: tex },
                uSizeA: { value: sizeOf(tex) },
                uSizeB: { value: sizeOf(tex) },
                uPlane: { value: new THREE.Vector2(PHOTO_W, PHOTO_H) },
                uMix: { value: 0 },
                uHover: { value: 0 },
                uMouse: { value: new THREE.Vector2(0.5, 0.5) },
                uTime: time,
                uMode: { value: i },
                uLight: { value: 0.96 },
                ...palette,
            },
        });
        // everything that swings hangs from a nail above the frame
        const hang = new THREE.Group();
        hang.position.set(x, y + drop, WALL_Z);
        const photo = new THREE.Mesh(new THREE.PlaneGeometry(PHOTO_W, PHOTO_H, 24, 32), material);
        photo.position.set(0, -drop, 0.075);

        // mount (passe-partout) and moulded frame
        const mount = new THREE.Mesh(new THREE.BoxGeometry(PHOTO_W + 0.26, PHOTO_H + 0.26, 0.02), matMaterial);
        mount.position.set(0, -drop, 0.055);
        mount.receiveShadow = true;
        const frame = new THREE.Mesh(frameGeometry(PHOTO_W + 0.26, PHOTO_H + 0.26, 0.075, 0.07), woods[i % 2]);
        frame.position.set(0, -drop, 0.02);
        frame.castShadow = true;
        frame.receiveShadow = true;

        // the nail and a V of picture wire
        const nail = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), nailMaterial);
        nail.position.z = 0.03;
        hang.add(photo, mount, frame, nail);
        for (const side of [-1, 1]) {
            const a = new THREE.Vector3(0, 0, 0.03), b = new THREE.Vector3(side * 0.34, -(drop - frameTop), 0.05);
            const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, a.distanceTo(b), 5), stringMaterial);
            wire.position.copy(a).add(b).multiplyScalar(0.5);
            wire.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
            wire.castShadow = true;
            hang.add(wire);
        }

        // a little museum label underneath
        const label = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.28), new THREE.MeshStandardMaterial({ map: labelTexture(i, labelFont), roughness: 0.9 }));
        label.position.set(x, y - PHOTO_H / 2 - 0.44, WALL_Z + 0.012);

        group.add(hang, label);
        frames.push({ mesh: photo, material, photo: i % textures.length, mode: i, hang, swing: { angle: 0 }, tilt: 0 });
    });

    // the photos change with the scroll: at step s the first s frames show the second set
    let step = 0;
    const show = (f: PhotoFrame, photo: number) => {
        if (f.photo === photo) return;
        const u = f.material.uniforms;
        gsap.killTweensOf(u.uMix);
        if (u.uMix.value > 0.5) { u.uTexA.value = u.uTexB.value; u.uSizeA.value = u.uSizeB.value; }
        u.uMix.value = 0;
        const tex = textures[photo];
        u.uTexB.value = tex;
        u.uSizeB.value = sizeOf(tex);
        f.photo = photo;
        gsap.to(u.uMix, {
            value: 1, duration: 0.9, ease: 'power2.inOut',
            onComplete: () => {
                u.uTexA.value = u.uTexB.value;
                u.uSizeA.value = u.uSizeB.value;
                u.uMix.value = 0;
            },
        });
    };

    let hovered: PhotoFrame | null = null;
    return {
        group, frames,
        centre: new THREE.Vector3(0, y, WALL_Z),
        width: xs[xs.length - 1] - xs[0] + PHOTO_W + 0.5,
        setHover(frame, uv) {
            if (frame !== hovered) {
                if (hovered) gsap.to(hovered.material.uniforms.uHover, { value: 0, duration: 0.6, ease: 'power2.out', overwrite: true });
                if (frame) gsap.to(frame.material.uniforms.uHover, { value: 1, duration: 0.8, ease: 'power2.out', overwrite: true });
                hovered = frame;
            }
            if (frame && uv) {
                const m = frame.material.uniforms.uMouse.value as THREE.Vector2;
                m.lerp(uv, 0.35);
            }
            for (const f of frames) f.tilt = f === frame && uv ? (0.5 - uv.x) * 0.07 : 0;
        },
        nudge() {
            frames.forEach((f, i) => {
                const kick = (i % 2 ? -1 : 1) * (0.12 + Math.random() * 0.08);
                gsap.fromTo(f.swing, { angle: kick }, { angle: 0, duration: 2.6, delay: i * 0.09, ease: 'elastic.out(1, 0.28)', overwrite: true });
            });
        },
        update(t) {
            const dt = t - time.value;
            time.value = t;
            for (const f of frames) {
                const target = f.swing.angle + f.tilt;
                f.hang.rotation.z += (target - f.hang.rotation.z) * Math.min(1, dt * 14);
            }
        },
        setStep(s) {
            s = Math.max(0, Math.min(frames.length, Math.round(s)));
            if (s === step) return;
            step = s;
            frames.forEach((f, i) => show(f, (i + (i < s ? frames.length : 0)) % textures.length));
        },
    };
}

function sizeOf(tex: THREE.Texture) {
    const img = tex.image as { width: number; height: number } | undefined;
    return new THREE.Vector2(img?.width ?? 3, img?.height ?? 4);
}

function frameGeometry(w: number, h: number, border: number, depth: number) {
    const outer = new THREE.Shape();
    const W = w / 2 + border, H = h / 2 + border;
    outer.moveTo(-W, -H); outer.lineTo(W, -H); outer.lineTo(W, H); outer.lineTo(-W, H); outer.lineTo(-W, -H);
    const hole = new THREE.Path();
    hole.moveTo(-w / 2, -h / 2); hole.lineTo(-w / 2, h / 2); hole.lineTo(w / 2, h / 2); hole.lineTo(w / 2, -h / 2); hole.lineTo(-w / 2, -h / 2);
    outer.holes.push(hole);
    return new THREE.ExtrudeGeometry(outer, { depth, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
}

function labelTexture(i: number, font: string) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f7f3ec';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#2a211c';
    g.textBaseline = 'middle';
    // on phones the label is small, so the title gets all of it
    const hover = matchMedia('(hover: hover)').matches;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    g.font = `italic ${small ? 92 : 74}px "Instrument Serif", Georgia, serif`;
    if (small) g.textAlign = 'center';
    g.fillText(EFFECTS[i], small ? 256 : 28, 66);
    if (!small) {
        g.font = `500 22px ${font}`;
        g.fillStyle = '#6c6158';
        g.textAlign = 'right';
        g.fillText(hover ? 'Hover me' : `Nº ${i + 1}`, 484, 68);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
}
