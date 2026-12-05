// ---------------------------------------------------------------------------
// Yomi TV: a little retro set built from code, whose screen is a
// THREE.VideoTexture fed by a real <video> element, seen through a CRT
// shader. Clicking it changes channel (with static, of course).
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import gsap from 'gsap';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import vert from '../shaders/crt.vert.glsl?raw';
import frag from '../shaders/crt.frag.glsl?raw';

export interface TV {
    group: THREE.Group;
    screen: THREE.Mesh;
    hitTargets: THREE.Object3D[];
    /** the photo segment of the video on screen right now */
    channel: number;
    onChannel: (n: number) => void;
    setActive(on: boolean): void;
    /** Pause the picture while the scene is paused. */
    hold(on: boolean): void;
    next(): void;
    update(time: number): void;
}

export function buildTV(src: string, channels: { title: string; start: number }[], font: string): TV {
    const group = new THREE.Group();
    const W = 1.62, H = 1.2, D = 1.12, legH = 0.42;

    const plastic = new THREE.MeshStandardMaterial({ color: '#d9cbb2', roughness: 0.5 });
    const dark = new THREE.MeshStandardMaterial({ color: '#25211d', roughness: 0.6 });
    const metal = new THREE.MeshStandardMaterial({ color: '#b9b3a9', roughness: 0.3, metalness: 0.9 });

    const cabinet = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 6, 0.15), plastic);
    cabinet.position.y = legH + H / 2;
    cabinet.castShadow = cabinet.receiveShadow = true;
    group.add(cabinet);

    // bezel around the tube
    const sw = 1.06, sh = 0.8, sx = -0.17;
    const outer = roundedRect(sw + 0.16, sh + 0.16, 0.1);
    outer.holes.push(roundedRect(sw, sh, 0.07));
    const bezel = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3 }), dark);
    bezel.position.set(sx, legH + H / 2, D / 2 - 0.01);
    group.add(bezel);

    // the screen itself: a gently curved plane
    const sg = new THREE.PlaneGeometry(sw, sh, 32, 24);
    const sp = sg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
        const x = sp.getX(i) / (sw / 2), y = sp.getY(i) / (sh / 2);
        sp.setZ(i, 0.045 * (1 - 0.5 * x * x - 0.5 * y * y));
    }
    sg.computeVertexNormals();

    const video = document.createElement('video');
    video.src = src;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.setAttribute('aria-hidden', 'true');
    const videoTexture = new THREE.VideoTexture(video);
    videoTexture.colorSpace = THREE.SRGBColorSpace;

    const osdCanvas = document.createElement('canvas');
    osdCanvas.width = 512; osdCanvas.height = 384;
    const osdTexture = new THREE.CanvasTexture(osdCanvas);
    osdTexture.colorSpace = THREE.SRGBColorSpace;

    const uniforms = {
        uVideo: { value: videoTexture as THREE.Texture },
        uOsd: { value: osdTexture },
        uOsdAlpha: { value: 0 },
        uStatic: { value: 0 },
        uPower: { value: 0 },
        uTime: { value: 0 },
        uReady: { value: 0 },
        uRes: { value: new THREE.Vector2(320, 240) },
    };
    const screen = new THREE.Mesh(sg, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms }));
    screen.position.set(sx, legH + H / 2, D / 2 + 0.005);
    group.add(screen);

    // a glow the screen throws into the room
    const glow = new THREE.PointLight('#bcd3ff', 0, 5, 1.8);
    glow.position.set(sx, legH + H / 2, D / 2 + 0.6);
    group.add(glow);

    // control panel: two knobs and a speaker grille
    const px = W / 2 - 0.2;
    for (const [i, ky] of [0.2, -0.05].entries()) {
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.07, 32), dark);
        knob.rotation.x = Math.PI / 2;
        knob.position.set(px, legH + H / 2 + ky + 0.12, D / 2 + 0.03);
        knob.rotation.y = 0.4 + i * 1.3; // spins the knob about its own axis
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.05), metal);
        tick.position.set(0, 0.037, -0.03);
        knob.add(tick);
        group.add(knob);
    }
    for (let i = 0; i < 6; i++) {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.014, 0.01), dark);
        slot.position.set(px, legH + H / 2 - 0.2 - i * 0.04, D / 2 + 0.002);
        group.add(slot);
    }

    // rabbit-ear antenna
    for (const s of [-1, 1]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 1.05, 8), metal);
        rod.position.set(s * 0.27, legH + H + 0.47, -0.1);
        rod.rotation.z = -s * 0.5;
        rod.castShadow = true;
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 16, 12), metal);
        tip.position.y = 0.53;
        rod.add(tip);
        group.add(rod);
    }
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.07, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), dark);
    hub.position.set(0, legH + H - 0.005, -0.1);
    group.add(hub);

    // splayed legs
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.02, legH + 0.08, 12), new THREE.MeshStandardMaterial({ color: '#8a6342', roughness: 0.55 }));
        leg.position.set(lx * (W / 2 - 0.2), legH / 2, lz * (D / 2 - 0.2));
        leg.rotation.set(lz * 0.12, 0, -lx * 0.12);
        leg.castShadow = true;
        group.add(leg);
    }

    const drawOsd = (n: number) => {
        const g = osdCanvas.getContext('2d')!;
        g.clearRect(0, 0, osdCanvas.width, osdCanvas.height);
        g.font = `600 44px ${font}`;
        g.fillStyle = '#8dff9a';
        g.shadowColor = '#3dff5a';
        g.shadowBlur = 12;
        g.fillText(`CH ${String(n + 1).padStart(2, '0')}`, 34, 70);
        g.font = `500 26px ${font}`;
        g.fillText(channels[n].title.toUpperCase(), 34, 352);
        osdTexture.needsUpdate = true;
    };

    let active = false;
    let held = false;
    const tv: TV = {
        group, screen,
        hitTargets: [screen, cabinet, bezel],
        channel: 0,
        onChannel: () => {},
        setActive(on) {
            if (on === active) return;
            active = on;
            if (on) {
                if (!held) video.play().then(() => {
                    gsap.to(uniforms.uReady, { value: 1, duration: 0.4 });
                }).catch(() => { /* will try again on click */ });
                gsap.to(uniforms.uPower, { value: 1, duration: 0.9, ease: 'power2.out' });
                gsap.to(glow, { intensity: 2.2, duration: 0.9 });
                drawOsd(tv.channel);
                gsap.fromTo(uniforms.uOsdAlpha, { value: 1 }, { value: 0, delay: 2.2, duration: 0.6 });
            } else {
                video.pause();
                gsap.to(uniforms.uPower, { value: 0, duration: 0.4, ease: 'power2.in' });
                gsap.to(glow, { intensity: 0, duration: 0.4 });
            }
        },
        hold(on) {
            held = on;
            if (on) video.pause();
            else if (active) video.play().catch(() => {});
        },
        next() {
            if (video.paused && !held) video.play().then(() => gsap.to(uniforms.uReady, { value: 1, duration: 0.4 })).catch(() => {});
            const n = (tv.channel + 1) % channels.length;
            drawOsd(n);
            gsap.timeline()
                .to(uniforms.uStatic, { value: 1, duration: 0.08 })
                .add(() => { if (video.readyState >= 1) video.currentTime = channels[n].start + 0.05; })
                .to(uniforms.uStatic, { value: 0, duration: 0.45, delay: 0.18, ease: 'power2.out' })
                .fromTo(uniforms.uOsdAlpha, { value: 1 }, { value: 0, delay: 1.8, duration: 0.6 }, 0);
        },
        update(t) {
            uniforms.uTime.value = t;
            if (!active) return;
            glow.intensity = 2.0;
            // follow the video: each photo has its own stretch of it
            let n = 0;
            for (let i = 0; i < channels.length; i++) if (video.currentTime >= channels[i].start) n = i;
            if (n !== tv.channel) {
                tv.channel = n;
                tv.onChannel(n);
            }
        },
    };
    return tv;
}

function roundedRect(w: number, h: number, r: number) {
    const s = new THREE.Shape();
    const x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
}
