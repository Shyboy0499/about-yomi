import * as THREE from 'three';
import { yomi } from './yomi.js';

// ---------------------------------------------------------------------------
// Photo settings
// ---------------------------------------------------------------------------
const IMAGE_COUNT = 41;               // photos named images/01.jpg … images/41.jpg
const IMAGE_DIR = 'images/';
const OWNER_IMAGE = 'owner';          // images/owner.jpg
const EXTENSIONS = ['jpg', 'png'];    // tried in this order
// ---------------------------------------------------------------------------

const ACCENT = 0x008f8c;
const ACCENT_BRIGHT = 0x1fd1cb;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const smallScreen = window.matchMedia('(max-width: 700px)').matches;
const $ = (id) => document.getElementById(id);

buildPageContent();

const lightbox = $('lightbox');
$('walk-again').addEventListener('click', () => window.scrollTo({ top: 0 }));
$('lightbox-close').addEventListener('click', closeLightbox);
lightbox.addEventListener('click', (e) => { if (e.target === lightbox) closeLightbox(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLightbox(); });

let renderer;
try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
} catch (err) {
    document.body.classList.add('no-webgl');
    console.warn('WebGL is unavailable:', err);
}
if (renderer) start();

// ---------------------------------------------------------------------------
// Page text, filled in from yomi.js
// ---------------------------------------------------------------------------
function buildPageContent() {
    const isBlank = (v) => typeof v === 'string' && /^\[.*\]$/.test(v.trim());
    $('profile-name').textContent = yomi.name;
    $('profile-list').innerHTML = yomi.profile.map(([label, value]) =>
        `<dt>${escapeHtml(label)}</dt><dd class="${isBlank(value) ? 'todo' : ''}">${escapeHtml(isBlank(value) ? value.slice(1, -1) + ' — add in yomi.js' : value)}</dd>`
    ).join('');
    $('stats').innerHTML = yomi.stats.map(([label, value]) => {
        const v = Math.max(0, Math.min(10, Number(value) || 0));
        return `<div class="stat"><span class="stat-label">${escapeHtml(label)}</span><span class="bar"><span style="--w:${v * 10}%"></span></span><span class="stat-value">${v}/10</span></div>`;
    }).join('');
    $('day').innerHTML = yomi.day.map((d, i) => `
        <section id="day-${escapeHtml(d.id)}" class="tall" data-scene="day" data-day="${i}">
            <div class="sticky">
                <div class="content-block ${i % 2 ? 'left' : 'right'} card">
                    <div class="hud-text">A day in ${escapeHtml(yomi.name)}'s life · ${i + 1}/${yomi.day.length}</div>
                    <div class="day-time">${escapeHtml(d.time)}</div>
                    <h2>${escapeHtml(d.title)}</h2>
                    <p style="margin:0">${escapeHtml(d.text)}</p>
                </div>
            </div>
        </section>`).join('');
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function closeLightbox() {
    if (!lightbox.hidden) lightbox.hidden = true;
}

// ---------------------------------------------------------------------------
// The 3D world
// ---------------------------------------------------------------------------
function start() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    $('canvas-container').appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.FogExp2(0x000000, 0.035);

    const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 300);
    camera.position.set(0, 1.4, 6);

    // --- Lighting -------------------------------------------------------------
    const hemi = new THREE.HemisphereLight(0xcff7f5, 0x141414, 0.7);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff1df, 1.8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -4;
    key.shadow.camera.right = key.shadow.camera.top = 4;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 30;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    scene.add(key, key.target);
    const moonLight = new THREE.DirectionalLight(0x9fb6ff, 0);
    moonLight.position.set(-14, 12, -60);
    scene.add(moonLight);

    // --- Floor, grid, and the trail Yomi walks -------------------------------------
    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(400, 400),
        new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.7, metalness: 0.2 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -50;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(400, 200, ACCENT_BRIGHT, ACCENT_BRIGHT);
    grid.position.set(0, 0.004, -50);
    grid.material.transparent = true;
    grid.material.opacity = 0.13;
    scene.add(grid);

    const S = {
        stage: new THREE.Vector3(0, 0, 0),
        morning: new THREE.Vector3(7, 0, -12),
        noon: new THREE.Vector3(-6, 0, -24),
        afternoon: new THREE.Vector3(5, 0, -36),
        night: new THREE.Vector3(-4, 0, -48),
        gallery: new THREE.Vector3(0, 0, -66),
        owner: new THREE.Vector3(-1.2, 0, -84),
        end: new THREE.Vector3(0, 0, -95.5),
    };
    const trail = new THREE.CatmullRomCurve3([
        S.stage, new THREE.Vector3(3.5, 0, -6), S.morning, new THREE.Vector3(1.5, 0, -18), S.noon,
        new THREE.Vector3(0, 0, -30), S.afternoon, new THREE.Vector3(1, 0, -42), S.night,
        new THREE.Vector3(-2.5, 0, -57), S.gallery, new THREE.Vector3(1.2, 0, -75), S.owner,
        new THREE.Vector3(0.4, 0, -90), S.end,
    ], false, 'catmullrom', 0.5);
    const trailMesh = new THREE.Mesh(
        new THREE.TubeGeometry(trail, 700, 0.03, 6, false),
        new THREE.MeshBasicMaterial({ color: ACCENT_BRIGHT, transparent: true, opacity: 0.55 })
    );
    trailMesh.position.y = 0.02;
    scene.add(trailMesh);

    // Where along the trail each station sits.
    const stationU = {};
    const samples = 3000;
    for (const [name, pos] of Object.entries(S)) {
        let best = 0, bestD = Infinity;
        for (let i = 0; i <= samples; i++) {
            const d = trail.getPointAt(i / samples).distanceToSquared(pos);
            if (d < bestD) { bestD = d; best = i / samples; }
        }
        stationU[name] = best;
    }

    // --- Dust in the air ---------------------------------------------------------------
    const dustCount = smallScreen ? 700 : 1500;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
        const p = trail.getPointAt(Math.random());
        dustPos.set([p.x + (Math.random() - 0.5) * 30, Math.random() * 12, p.z + (Math.random() - 0.5) * 14], i * 3);
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xbfeeed, size: 0.05, transparent: true, opacity: 0.6, depthWrite: false }));
    scene.add(dust);

    // --- Props for each scene --------------------------------------------------------------
    const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
    const shadowy = (obj) => { obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return obj; };

    function makePedestal(pos) {
        const g = new THREE.Group();
        const top = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 0.3, 48), std(0x161616, { roughness: 0.35, metalness: 0.6 }));
        top.position.y = 0.15;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.025, 8, 96), new THREE.MeshBasicMaterial({ color: ACCENT_BRIGHT }));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.3;
        g.add(shadowy(top), ring);
        g.position.copy(pos);
        scene.add(g);
        const spot = new THREE.SpotLight(0xe8fffd, 70, 16, 0.42, 0.7, 2);
        spot.position.set(pos.x, 7.5, pos.z + 2);
        spot.target.position.set(pos.x, 0.3, pos.z);
        scene.add(spot, spot.target);
    }
    makePedestal(S.stage);
    makePedestal(S.gallery);
    const PEDESTALS = [S.stage, S.gallery];

    // Morning: a food bowl with kibble.
    const bowl = new THREE.Group();
    const bowlBody = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.26, 0.16, 32, 1, true), std(ACCENT, { side: THREE.DoubleSide, metalness: 0.3 }));
    bowlBody.position.y = 0.08;
    const bowlBase = new THREE.Mesh(new THREE.CircleGeometry(0.26, 32), std(0x0b5654));
    bowlBase.rotation.x = -Math.PI / 2;
    bowlBase.position.y = 0.01;
    bowl.add(bowlBody, bowlBase);
    for (let i = 0; i < 18; i++) {
        const k = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), std(0x8a5a2b));
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.22;
        k.position.set(Math.cos(a) * r, 0.06 + Math.random() * 0.05, Math.sin(a) * r);
        bowl.add(k);
    }
    bowl.position.set(S.morning.x + 0.78, 0, S.morning.z);
    scene.add(shadowy(bowl));
    const morningLight = new THREE.PointLight(0xffe2b0, 14, 8, 2);
    morningLight.position.set(S.morning.x + 1.5, 2.5, S.morning.z + 1.5);
    scene.add(morningLight);

    // Noon: a cushion in a sunbeam from a floating window.
    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.85, 0.16, 36), std(0x2f6f73, { roughness: 0.9 }));
    cushion.position.set(S.noon.x, 0.08, S.noon.z);
    scene.add(shadowy(cushion));
    const windowFrame = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.6), new THREE.MeshBasicMaterial({ color: 0xffe6b0, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
    windowFrame.add(glass);
    [[0, 0, 2.3, 0.08], [0, 1.3, 2.3, 0.08], [0, -1.3, 2.3, 0.08], [0, 0, 0.08, 2.7], [-1.1, 0, 0.08, 2.7], [1.1, 0, 0.08, 2.7]].forEach(([x, y, w, h]) => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), std(0xdddddd));
        bar.position.set(x, y, 0);
        windowFrame.add(bar);
    });
    windowFrame.position.set(S.noon.x - 2.2, 4.2, S.noon.z - 2.6);
    windowFrame.lookAt(S.noon.x, 0, S.noon.z);
    scene.add(windowFrame);
    const sunbeam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 1.4, 1, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    const beamFrom = windowFrame.position.clone(), beamTo = new THREE.Vector3(S.noon.x, 0.1, S.noon.z);
    sunbeam.scale.y = beamFrom.distanceTo(beamTo);
    sunbeam.position.copy(beamFrom).lerp(beamTo, 0.5);
    sunbeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beamFrom.clone().sub(beamTo).normalize());
    scene.add(sunbeam);
    const sunSpot = new THREE.SpotLight(0xffd59a, 90, 16, 0.32, 0.6, 2);
    sunSpot.position.copy(beamFrom);
    sunSpot.target.position.copy(beamTo);
    scene.add(sunSpot, sunSpot.target);

    // Afternoon: a yarn ball that rolls around.
    const yarn = new THREE.Group();
    const yarnBall = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), std(0xd2425a, { roughness: 0.95 }));
    yarn.add(yarnBall);
    for (let i = 0; i < 4; i++) {
        const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.182, 0.012, 6, 32), std(0xf06a80, { roughness: 0.95 }));
        wrap.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
        yarn.add(wrap);
    }
    const yarnHome = new THREE.Vector3(S.afternoon.x - 0.95, 0.18, S.afternoon.z + 0.1);
    yarn.position.copy(yarnHome);
    scene.add(shadowy(yarn));
    const afternoonLight = new THREE.PointLight(0xffc6d0, 12, 8, 2);
    afternoonLight.position.set(S.afternoon.x, 2.6, S.afternoon.z + 1.5);
    scene.add(afternoonLight);

    // Night: a round bed under a big moon, and drifting Zs.
    const bed = new THREE.Group();
    const bedRim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.2, 12, 36), std(0x3a2f6b, { roughness: 0.95 }));
    bedRim.rotation.x = Math.PI / 2;
    bedRim.position.y = 0.2;
    const bedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.12, 32), std(0x4c3f86, { roughness: 0.95 }));
    bedBase.position.y = 0.06;
    bed.add(bedRim, bedBase);
    bed.position.copy(S.night);
    scene.add(shadowy(bed));
    const moon = new THREE.Mesh(new THREE.SphereGeometry(3, 32, 24), new THREE.MeshBasicMaterial({ color: 0xe3ebff }));
    moon.position.set(-16, 11, -70);
    scene.add(moon);
    const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(190,210,255,0.6)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    moonGlow.scale.setScalar(16);
    moonGlow.position.copy(moon.position);
    scene.add(moonGlow);
    const zTexture = textTexture('z', 'rgba(220,230,255,0.95)');
    const zs = [0, 1, 2].map((i) => {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: zTexture, transparent: true, depthWrite: false, opacity: 0 }));
        s.userData.offset = i / 3;
        scene.add(s);
        return s;
    });

    // The end: a glowing portal.
    const portal = new THREE.Group();
    portal.add(new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.07, 16, 120), new THREE.MeshBasicMaterial({ color: ACCENT_BRIGHT })));
    portal.add(new THREE.Mesh(new THREE.CircleGeometry(2.25, 64), new THREE.MeshBasicMaterial({ map: radialTexture('rgba(160,255,250,0.9)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    portal.add(new THREE.PointLight(ACCENT_BRIGHT, 30, 20, 2));
    portal.position.set(S.end.x, 2.4, S.end.z - 2.6);
    scene.add(portal);

    // --- Photos: a spiral around Yomi's second pedestal, plus the Keeper's portrait -----------
    const FRAME_W = 2.6, FRAME_H = 3.12;
    const photoGeo = new THREE.PlaneGeometry(FRAME_W, FRAME_H);
    const borderGeo = new THREE.BoxGeometry(FRAME_W + 0.22, FRAME_H + 0.22, 0.12);
    const loader = new THREE.TextureLoader();
    const palettes = [['#0d3b3a', '#008f8c'], ['#1c1530', '#5d4a9e'], ['#2a1a12', '#b0673a'], ['#10222f', '#3b7fa8'], ['#2b1220', '#a14772'], ['#142616', '#4f8f52']];

    function makeFrame({ name, label, sublabel, palette, scale }) {
        const group = new THREE.Group();
        const border = new THREE.Mesh(borderGeo, std(0x2a2a2a, { roughness: 0.4, metalness: 0.7, emissive: ACCENT_BRIGHT, emissiveIntensity: 0 }));
        const canvas = placeholderCanvas(label, sublabel, palette);
        const placeholder = new THREE.CanvasTexture(canvas);
        placeholder.colorSpace = THREE.SRGBColorSpace;
        const photo = new THREE.Mesh(photoGeo, new THREE.MeshBasicMaterial({ map: placeholder, toneMapped: false }));
        photo.position.z = 0.065;
        const back = new THREE.Mesh(photoGeo, photo.material); // same photo on the back
        back.rotation.y = Math.PI;
        back.position.z = -0.065;
        group.add(border, photo, back);
        group.scale.setScalar(scale);
        scene.add(group);
        const frame = { group, border, photo, canvas, label, sublabel, palette, url: null, phase: Math.random() * Math.PI * 2, baseY: 0 };
        photo.userData.frame = frame;
        loadPhoto(name, frame);
        return frame;
    }

    function loadPhoto(name, frame) {
        const tryNext = (i) => {
            if (i >= EXTENSIONS.length) return;
            const url = `${IMAGE_DIR}${name}.${EXTENSIONS[i]}`;
            loader.load(url, (texture) => {
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
                coverFit(texture, FRAME_W / FRAME_H);
                frame.photo.material.map = texture;
                frame.photo.material.needsUpdate = true;
                frame.url = url;
            }, undefined, () => tryNext(i + 1));
        };
        tryNext(0);
    }

    const HELIX = { radius: 6.5, perTurn: 10, rise: 0.27, base: 2.75 };
    const helixAngle = (i) => i * (Math.PI * 2 / HELIX.perTurn);
    const frames = [];
    for (let i = 0; i < IMAGE_COUNT; i++) {
        const num = String(i + 1).padStart(2, '0');
        const f = makeFrame({ name: num, label: num, sublabel: 'photo coming soon', palette: palettes[(i + 1) % palettes.length], scale: 0.8 });
        const a = helixAngle(i);
        f.group.position.set(S.gallery.x + Math.sin(a) * HELIX.radius, HELIX.base + i * HELIX.rise, S.gallery.z + Math.cos(a) * HELIX.radius);
        f.group.lookAt(S.gallery.x + Math.sin(a) * 30, f.group.position.y, S.gallery.z + Math.cos(a) * 30);
        f.baseY = f.group.position.y;
        f.caption = `${num} / ${IMAGE_COUNT}`;
        frames.push(f);
    }

    const owner = makeFrame({ name: OWNER_IMAGE, label: 'The Keeper', sublabel: `add ${IMAGE_DIR}${OWNER_IMAGE}.jpg`, palette: ['#06201f', '#008f8c'], scale: 0.95 });
    owner.group.position.set(S.owner.x - 2.5, 2.1, S.owner.z - 1.2);
    owner.group.lookAt(S.owner.x + 2.5, 2.1, S.owner.z + 6);
    owner.baseY = owner.group.position.y;
    owner.caption = 'The Keeper';
    const allFrames = [...frames, owner];

    // --- Yomi ------------------------------------------------------------------------
    const cat = buildCat(yomi.look);
    scene.add(cat.root);
    const catMeshes = [];
    cat.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; catMeshes.push(o); } });

    // Hearts that float up when Yomi is petted.
    const heartTexture = textTexture('♥', '#ff6b8a');
    const hearts = [];

    // --- Scenes: each page section tells the camera and Yomi what to do ---------------------
    const dayOrder = ['morning', 'noon', 'afternoon', 'night'];
    const stationOfScene = (el) => {
        const s = el.dataset.scene;
        if (s === 'day') return dayOrder[Number(el.dataset.day)] || 'morning';
        return { hero: 'stage', profile: 'stage', gallery: 'gallery', owner: 'owner', ending: 'end' }[s];
    };
    const sections = [...document.querySelectorAll('[data-scene]')];
    const scenes = sections.map((el, i) => ({
        el,
        kind: el.dataset.scene,
        station: stationOfScene(el),
        from: i === 0 ? 'stage' : stationOfScene(sections[i - 1]),
    }));

    const POSES = {
        stand:  { bodyY: 0.42, pitch: 0, roll: 0, headPitch: 0, headYaw: 0, headRoll: 0, frontL: 0, frontR: 0, backL: 0, backR: 0, eyes: 1, tailUp: 0.3, tailWrap: 0, tuck: 0 },
        sit:    { bodyY: 0.27, pitch: -0.6, roll: 0, headPitch: 0.5, headYaw: 0, headRoll: 0, frontL: 0.6, frontR: 0.6, backL: -0.75, backR: -0.75, eyes: 1, tailUp: 0.02, tailWrap: 0.9, tuck: 0 },
        loaf:   { bodyY: 0.22, pitch: 0, roll: 0, headPitch: 0.12, headYaw: 0, headRoll: 0, frontL: -1.45, frontR: -1.45, backL: 1.45, backR: 1.45, eyes: 0.12, tailUp: -0.15, tailWrap: 1.2, tuck: 1 },
        eat:    { bodyY: 0.42, pitch: 0.08, roll: 0, headPitch: 0.9, headYaw: 0, headRoll: 0, frontL: -0.08, frontR: -0.08, backL: -0.08, backR: -0.08, eyes: 0.6, tailUp: 0.45, tailWrap: 0, tuck: 0 },
        play:   { bodyY: 0.3, pitch: 0.12, roll: 0, headPitch: -0.05, headYaw: 0, headRoll: 0, frontL: -0.55, frontR: -1.1, backL: 0.35, backR: 0.35, eyes: 1, tailUp: 0.2, tailWrap: 0, tuck: 0 },
        sleep:  { bodyY: 0.3, pitch: 0, roll: 0, headPitch: 0.35, headYaw: 1.0, headRoll: 0.2, frontL: -1.45, frontR: -1.45, backL: 1.45, backR: 1.45, eyes: 0.08, tailUp: -0.2, tailWrap: 1.6, tuck: 1 },
        happy:  { bodyY: 0.27, pitch: -0.6, roll: 0, headPitch: 0.55, headYaw: 0, headRoll: 0.28, frontL: 0.6, frontR: 0.6, backL: -0.75, backR: -0.75, eyes: 0.12, tailUp: 0.35, tailWrap: 0.3, tuck: 0 },
        gaze:   { bodyY: 0.27, pitch: -0.6, roll: 0, headPitch: -0.05, headYaw: 0, headRoll: 0.12, frontL: 0.6, frontR: 0.6, backL: -0.75, backR: -0.75, eyes: 1, tailUp: 0.25, tailWrap: 0.7, tuck: 0 },
        wave:   { bodyY: 0.27, pitch: -0.6, roll: 0, headPitch: 0.5, headYaw: 0, headRoll: 0.15, frontL: 0.6, frontR: -1.7, backL: -0.75, backR: -0.75, eyes: 1, tailUp: 0.3, tailWrap: 0.5, tuck: 0 },
    };
    const poseAtStation = { stage: 'sit', morning: 'eat', noon: 'loaf', afternoon: 'play', night: 'sleep', gallery: 'sit', owner: 'sit', end: 'wave' };
    // Noon's loaf naps with closed eyes; the cushion lifts Yomi a little.
    const stationLift = { noon: 0.16, night: 0.12 };

    // Camera framings: where to stand relative to Yomi, and how far to shift the view
    // sideways so she sits beside the text card (positive = Yomi appears on the left).
    const FRAMING = {
        hero:      { offset: [0, 1.15, 4.4], look: [0, 0.75, 0], shift: -1.0 },
        profile:   { offset: [-2.4, 1.35, 3.4], look: [0, 0.7, 0], shift: 1.05 },
        morning:   { offset: [2.6, 1.3, 2.3], look: [0.35, 0.35, 0], shift: 0.9 },
        noon:      { offset: [2.6, 1.6, 2.4], look: [0, 0.4, 0], shift: -0.9 },
        afternoon: { offset: [1.8, 1.3, 2.8], look: [-0.4, 0.35, 0], shift: 0.9 },
        night:     { offset: [2.4, 1.7, 2.5], look: [0, 0.35, 0], shift: -0.85 },
        owner:     { offset: [3.1, 1.5, 4.4], look: [-1.1, 1.1, -0.4], shift: 1.1 },
        end:       { offset: [0, 1.5, 4.6], look: [0, 1.0, -1.5], shift: 0 },
    };

    // --- State -------------------------------------------------------------------------
    let scrollTarget = window.scrollY;
    let scrollSmooth = scrollTarget;
    window.addEventListener('scroll', () => { scrollTarget = window.scrollY; }, { passive: true });

    const camPos = camera.position.clone();
    const camLook = new THREE.Vector3(0, 0.8, 0);
    const pose = { ...POSES.sit };
    let catYaw = 0, dragYaw = 0, walkPhase = 0, walking = 0;
    let petUntil = 0, nightLevel = 0;
    let lastCatPos = new THREE.Vector3();

    // --- Pointer: pet Yomi, drag to spin her, open photos --------------------------------
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(10, 10);
    let pointerBlocked = true, drag = null, hovered = null, activeScene = scenes[0];

    const overContent = (t) => t.closest && t.closest('.content-block, #popup-overlay.visible, #lightbox, button, a');
    window.addEventListener('pointermove', (e) => {
        pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
        pointerBlocked = Boolean(overContent(e.target));
        if (drag) {
            const dx = e.clientX - drag.x;
            if (Math.abs(dx) > 4) drag.moved = true;
            dragYaw = drag.yaw + dx * 0.012;
        }
    });
    window.addEventListener('pointerdown', (e) => {
        if (overContent(e.target) || !lightbox.hidden) return;
        if (activeScene.kind === 'hero' || activeScene.kind === 'profile') drag = { x: e.clientX, yaw: dragYaw, moved: false };
    });
    window.addEventListener('pointerup', (e) => {
        const wasDrag = drag && drag.moved;
        drag = null;
        if (wasDrag || overContent(e.target) || !lightbox.hidden) return;
        pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects([...catMeshes, ...allFrames.map((f) => f.photo)], false);
        if (!hits.length) return;
        const frame = hits[0].object.userData.frame;
        if (frame) openLightbox(frame);
        else petYomi();
    });

    function openLightbox(frame) {
        $('lightbox-img').src = frame.url || frame.canvas.toDataURL('image/png');
        $('lightbox-img').alt = frame.url ? `Photo ${frame.caption}` : `Placeholder for photo ${frame.caption}`;
        $('lightbox-caption').textContent = frame.url ? frame.caption : `${frame.caption} · this spot is waiting for its photo`;
        lightbox.hidden = false;
        $('lightbox-close').focus();
    }

    let pets = 0;
    try { pets = Number(localStorage.getItem('yomi-pets')) || 0; } catch { /* storage unavailable */ }
    let bubbleTimer;
    function petYomi() {
        pets += 1;
        try { localStorage.setItem('yomi-pets', String(pets)); } catch { /* storage unavailable */ }
        petUntil = clock.elapsedTime + 2.2;
        const line = yomi.petLines[Math.floor(Math.random() * yomi.petLines.length)];
        const bubble = $('bubble');
        bubble.innerHTML = `${escapeHtml(line)}<span id="pet-count" class="tip">· pets: ${pets}</span>`;
        bubble.classList.add('visible');
        clearTimeout(bubbleTimer);
        bubbleTimer = setTimeout(() => bubble.classList.remove('visible'), 1800);
        const headPos = new THREE.Vector3();
        cat.head.getWorldPosition(headPos);
        for (let i = 0; i < 7; i++) {
            const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTexture, transparent: true, depthWrite: false }));
            h.position.copy(headPos).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.1, (Math.random() - 0.5) * 0.5));
            h.scale.setScalar(0.18 + Math.random() * 0.12);
            h.userData = { born: clock.elapsedTime, vy: 0.6 + Math.random() * 0.5, vx: (Math.random() - 0.5) * 0.3 };
            scene.add(h);
            hearts.push(h);
        }
    }

    // --- Helpers -----------------------------------------------------------------------
    const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
    const groundHeight = (p) => Math.max(...PEDESTALS.map((c) => 0.3 * (1 - smooth(1.35, 1.75, Math.hypot(p.x - c.x, p.z - c.z)))));
    const headingOf = (dir) => Math.atan2(dir.x, dir.z);
    const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
    const portrait = () => camera.aspect < 0.85;

    function sceneAt(y) {
        const mid = y + window.innerHeight / 2;
        let found = scenes[0];
        for (const s of scenes) if (mid >= s.el.offsetTop) found = s;
        const t = THREE.MathUtils.clamp((mid - found.el.offsetTop) / found.el.offsetHeight, 0, 1);
        return { s: found, t };
    }

    function framedCamera(framingKey, focus, yaw) {
        const f = FRAMING[framingKey];
        const rot = new THREE.Matrix4().makeRotationY(yaw);
        const offset = new THREE.Vector3(...f.offset).applyMatrix4(rot);
        const look = new THREE.Vector3(...f.look).applyMatrix4(rot).add(focus);
        if (portrait()) {
            offset.multiplyScalar(1.45);
            look.y += framingKey === 'hero' ? 0.3 : -0.95;
        } else {
            const right = new THREE.Vector3().subVectors(look, focus.clone().add(offset)).cross(new THREE.Vector3(0, 1, 0)).normalize();
            look.addScaledVector(right, f.shift);
        }
        return { pos: focus.clone().add(offset), look };
    }

    // --- The frame loop ---------------------------------------------------------------------
    const clock = new THREE.Clock();
    const tmp = new THREE.Vector3();

    renderer.setAnimationLoop(() => {
        const dt = Math.min(clock.getDelta(), 0.05);
        const time = clock.elapsedTime;
        scrollSmooth = reduceMotion ? scrollTarget : scrollSmooth + (scrollTarget - scrollSmooth) * (1 - Math.pow(0.003, dt));
        const { s, t } = sceneAt(scrollSmooth);
        activeScene = s;

        // Where is Yomi, and what is she doing?
        const walkSpan = s.kind === 'hero' || s.kind === 'profile' ? 0 : s.kind === 'gallery' ? 0.12 : s.kind === 'ending' ? 0.3 : 0.45;
        const uFrom = stationU[s.from], uTo = stationU[s.station];
        const w = walkSpan > 0 ? smooth(0.02, walkSpan, t) : 1;
        const u = THREE.MathUtils.lerp(uFrom, uTo, w);
        const catPos = trail.getPointAt(u);
        const isWalking = walkSpan > 0 && t < walkSpan && uFrom !== uTo;
        catPos.y = groundHeight(catPos) + (isWalking ? 0 : (stationLift[s.station] || 0) * smooth(0, 1, (t - walkSpan) / 0.08));

        const moved = catPos.distanceTo(lastCatPos);
        lastCatPos.copy(catPos);
        walking += ((isWalking && moved > 0.0005 ? 1 : 0) - walking) * Math.min(1, dt * 8);
        walkPhase += moved * 9;

        // Facing: along the trail while walking; otherwise toward the camera's side of the scene.
        const stationYaw = { stage: 0, morning: Math.PI / 2, noon: 0.6, afternoon: -Math.PI / 2, night: 0.4, gallery: 0, owner: 0.35, end: 0 }[s.station];
        let wantYaw = isWalking ? headingOf(trail.getTangentAt(u).multiplyScalar(uTo >= uFrom ? 1 : -1)) : stationYaw;
        if (s.kind === 'gallery' && !isWalking) wantYaw = headingOf(tmp.subVectors(camera.position, catPos));
        if (s.kind === 'hero' || s.kind === 'profile') wantYaw += dragYaw;
        catYaw = reduceMotion ? wantYaw : lerpAngle(catYaw, wantYaw, 1 - Math.pow(0.002, dt));
        cat.root.position.copy(catPos);
        cat.root.rotation.y = catYaw;

        const lookingUp = s.kind === 'gallery' && t > 0.88;
        const poseName = time < petUntil ? 'happy' : isWalking ? 'stand' : lookingUp ? 'gaze' : poseAtStation[s.station];
        const target = POSES[poseName];
        const k = reduceMotion ? 1 : 1 - Math.pow(0.0008, dt);
        for (const key in target) pose[key] += (target[key] - pose[key]) * k;
        cat.apply(pose, { time, walking, walkPhase, poseName, still: reduceMotion });

        // Camera.
        let want;
        if (s.kind === 'gallery' && t > 0.1) {
            // Yomi's photo tower: open on her beneath it, circle up past every photo,
            // then finish above the tower looking straight down at her.
            const g = smooth(0.1, 0.97, t);
            const C = S.gallery;
            const top = HELIX.base + (IMAGE_COUNT - 1) * HELIX.rise;
            const idx = THREE.MathUtils.clamp((g - 0.1) / 0.75, 0, 1) * (IMAGE_COUNT - 1);
            const a = helixAngle(idx) + Math.PI / HELIX.perTurn;
            const r = portrait() ? 15 : 12.5;
            const y = HELIX.base + idx * HELIX.rise;
            const pos = new THREE.Vector3(C.x + Math.sin(a) * r, y + 0.6, C.z + Math.cos(a) * r);
            const look = new THREE.Vector3(C.x, y, C.z);
            const opening = 1 - smooth(0, 0.12, g);
            const a0 = Math.PI / HELIX.perTurn;
            pos.lerp(new THREE.Vector3(C.x + Math.sin(a0) * (r - 2), 1.3, C.z + Math.cos(a0) * (r - 2)), opening);
            look.lerp(new THREE.Vector3(C.x, 1.0, C.z), opening);
            const finale = smooth(0.86, 1, g);
            pos.lerp(new THREE.Vector3(C.x + 0.9, top * 0.45, C.z + 1.6), finale);
            look.lerp(new THREE.Vector3(C.x, 0.55, C.z), finale);
            want = { pos, look };
            $('hud-label').textContent = 'Show off 😎';
            $('hud-value').textContent = `${String(Math.round(idx) + 1).padStart(2, '0')} / ${IMAGE_COUNT}`;
        } else if (isWalking) {
            const dir = trail.getTangentAt(u).multiplyScalar(uTo >= uFrom ? 1 : -1);
            const side = new THREE.Vector3(-dir.z, 0, dir.x);
            want = {
                pos: catPos.clone().addScaledVector(dir, -3.6).addScaledVector(side, 1.3).add(new THREE.Vector3(0, 2.0, 0)),
                look: catPos.clone().addScaledVector(dir, 1.6).add(new THREE.Vector3(0, 0.5, 0)),
            };
        } else {
            const framingKey = s.kind === 'hero' || s.kind === 'profile' ? s.kind : s.station;
            const baseYaw = s.kind === 'hero' || s.kind === 'profile' ? 0 : stationYaw - (s.station === 'morning' ? Math.PI / 2 : s.station === 'afternoon' ? -Math.PI / 2 : 0);
            want = framedCamera(framingKey, catPos.clone().setY(s.station === 'stage' ? 0.3 : 0), baseYaw);
            if (s.kind === 'hero' && !reduceMotion) want.pos.z -= t * 0.4;
        }
        const ck = reduceMotion ? 1 : 1 - Math.pow(0.03, dt);
        camPos.lerp(want.pos, ck);
        camLook.lerp(want.look, ck);
        camera.position.copy(camPos);
        camera.lookAt(camLook);

        // Key light and its shadow follow Yomi.
        key.position.copy(catPos).add(new THREE.Vector3(3, 7, 4));
        key.target.position.copy(catPos);

        // Night falls during the night scene.
        const wantNight = s.station === 'night' && !isWalking ? 1 : 0;
        nightLevel += (wantNight - nightLevel) * Math.min(1, dt * 2);
        hemi.intensity = THREE.MathUtils.lerp(0.7, 0.12, nightLevel);
        key.intensity = THREE.MathUtils.lerp(1.8, 0.15, nightLevel);
        moonLight.intensity = THREE.MathUtils.lerp(0, 1.2, nightLevel);
        zs.forEach((z) => {
            const p = (time * 0.35 + z.userData.offset) % 1;
            z.position.set(catPos.x + 0.25 + p * 0.5, catPos.y + 0.7 + p * 1.1, catPos.z + 0.2);
            z.scale.setScalar(0.18 + p * 0.25);
            z.material.opacity = nightLevel * Math.sin(p * Math.PI);
        });

        // Scene-specific motion.
        if (!reduceMotion) {
            const playing = s.station === 'afternoon' && !isWalking;
            yarn.position.set(yarnHome.x + (playing ? Math.sin(time * 2.2) * 0.25 : 0), yarnHome.y, yarnHome.z + (playing ? Math.cos(time * 1.7) * 0.35 : 0));
            yarnBall.rotation.x += playing ? dt * 4 : 0;
            yarn.rotation.z = playing ? Math.sin(time * 2.2) * 1.2 : yarn.rotation.z;
            allFrames.forEach((f) => { f.group.position.y = f.baseY + Math.sin(time * 0.8 + f.phase) * 0.06; });
            dust.position.y = Math.sin(time * 0.15) * 0.4;
            portal.rotation.z = time * 0.15;
        }

        // Hearts.
        for (let i = hearts.length - 1; i >= 0; i--) {
            const h = hearts[i], age = time - h.userData.born;
            h.position.y += h.userData.vy * dt;
            h.position.x += h.userData.vx * dt;
            h.material.opacity = 1 - age / 1.6;
            if (age > 1.6) { scene.remove(h); h.material.dispose(); hearts.splice(i, 1); }
        }

        // Photo hover.
        let next = null;
        if (!pointerBlocked && lightbox.hidden && !drag) {
            raycaster.setFromCamera(pointer, camera);
            raycaster.far = 25;
            const hit = raycaster.intersectObjects([...allFrames.map((f) => f.photo), ...catMeshes], false)[0];
            next = hit ? (hit.object.userData.frame || 'cat') : null;
        }
        if (next !== hovered) {
            if (hovered && hovered !== 'cat') hovered.border.material.emissiveIntensity = 0;
            if (next && next !== 'cat') next.border.material.emissiveIntensity = 1.2;
            hovered = next;
            document.body.style.cursor = hovered ? 'pointer' : (activeScene.kind === 'hero' || activeScene.kind === 'profile' ? 'grab' : '');
        }

        // HUD, profile bars, and the ending.
        const docMax = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        $('progress').style.width = `${(scrollSmooth / docMax * 100).toFixed(2)}%`;
        const showHud = (s.kind === 'day' && t < 0.6) || (s.kind === 'gallery' && t > 0.15 && t < 0.88);
        $('hud').classList.toggle('visible', showHud);
        if (s.kind === 'day') {
            const d = yomi.day[Number(s.el.dataset.day)];
            $('hud-label').textContent = `A day with ${yomi.name}`;
            $('hud-value').textContent = d ? d.time : '';
        }
        if (s.kind === 'profile' && t > 0.02) $('profile-card').classList.add('shown');
        $('popup-overlay').classList.toggle('visible', s.kind === 'ending' && t > 0.58);

        renderer.render(scene, camera);
    });

    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Placeholders redraw once the web fonts arrive, so their numbers use the right typeface.
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => allFrames.forEach((f) => {
            if (f.url) return;
            f.canvas.getContext('2d').drawImage(placeholderCanvas(f.label, f.sublabel, f.palette), 0, 0);
            f.photo.material.map.needsUpdate = true;
        }));
    }
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------
function placeholderCanvas(label, sublabel, palette) {
    const canvas = document.createElement('canvas');
    canvas.width = 500;
    canvas.height = 600;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 500, 600);
    gradient.addColorStop(0, palette[0]);
    gradient.addColorStop(1, palette[1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 500, 600);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.beginPath();
    ctx.ellipse(250, 290, 72, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    [[168, 200, -0.4], [222, 168, -0.15], [278, 168, 0.15], [332, 200, 0.4]].forEach(([x, y, r]) => {
        ctx.beginPath();
        ctx.ellipse(x, y, 26, 36, r, 0, Math.PI * 2);
        ctx.fill();
    });
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.font = '600 64px "Space Grotesk", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 250, 470);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.font = '300 24px Inter, system-ui, sans-serif';
    ctx.fillText(sublabel, 250, 515);
    return canvas;
}

// Crop a photo to fill its frame, like CSS object-fit: cover.
function coverFit(texture, frameAspect) {
    const imageAspect = texture.image.width / texture.image.height;
    texture.repeat.set(1, 1);
    texture.offset.set(0, 0);
    if (imageAspect > frameAspect) {
        texture.repeat.x = frameAspect / imageAspect;
        texture.offset.x = (1 - texture.repeat.x) / 2;
    } else {
        texture.repeat.y = imageAspect / frameAspect;
        texture.offset.y = (1 - texture.repeat.y) / 2;
    }
}

function radialTexture(inner) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(128, 128, 8, 128, 128, 128);
    r.addColorStop(0, inner);
    r.addColorStop(0.45, inner.replace(/[\d.]+\)$/, '0.25)'));
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
}

function textTexture(text, color) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = color;
    g.font = '700 100px "Space Grotesk", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 64, 70);
    return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------------------
// Yomi: a stylized cat built from simple shapes, with posable joints. Faces +z.
// ---------------------------------------------------------------------------
function buildCat(look) {
    const fur = new THREE.MeshStandardMaterial({ color: look.fur, roughness: 0.8, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: look.markings, roughness: 0.8, flatShading: true });
    const eyeMat = new THREE.MeshBasicMaterial({ color: look.eyes });
    const pink = new THREE.MeshStandardMaterial({ color: 0xe39aa5, roughness: 0.6 });
    const collarMat = new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.4, metalness: 0.3, emissive: ACCENT, emissiveIntensity: 0.5 });

    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), fur);
    torso.scale.set(1, 0.8, 1.7);
    body.add(torso);

    const head = new THREE.Group();
    head.position.set(0, 0.2, 0.52);
    body.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), fur);
    skull.scale.set(1.1, 0.95, 1);
    head.add(skull);
    const eyes = [];
    [-1, 1].forEach((s) => {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.17, 4), dark);
        ear.position.set(s * 0.12, 0.21, -0.02);
        ear.rotation.z = -s * 0.25;
        head.add(ear);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), eyeMat);
        eye.position.set(s * 0.085, 0.04, 0.19);
        head.add(eye);
        eyes.push(eye);
        for (let w = 0; w < 2; w++) { // whiskers
            const whisker = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.22, 3), new THREE.MeshBasicMaterial({ color: 0xdddddd }));
            whisker.position.set(s * 0.13, -0.04 - w * 0.025, 0.17);
            whisker.rotation.z = Math.PI / 2 + s * (0.12 - w * 0.2);
            head.add(whisker);
        }
    });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), pink);
    nose.position.set(0, -0.03, 0.22);
    head.add(nose);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 6, 20), collarMat);
    collar.position.set(0, 0.07, 0.4);
    collar.rotation.x = Math.PI / 2.4;
    body.add(collar);

    const hips = {};
    [['frontL', -0.15, 0.32], ['frontR', 0.15, 0.32], ['backL', -0.15, -0.3], ['backR', 0.15, -0.3]].forEach(([name, x, z]) => {
        const hip = new THREE.Group();
        hip.position.set(x, -0.1, z);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.32, 6), fur);
        leg.position.y = -0.16;
        const paw = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), dark);
        paw.position.y = -0.32;
        paw.scale.set(1, 0.6, 1.3);
        hip.add(leg, paw);
        body.add(hip);
        hips[name] = hip;
    });
    const gait = { frontL: 0, backR: 0, frontR: Math.PI, backL: Math.PI };

    const tailRoot = new THREE.Group();
    tailRoot.position.set(0, 0.08, -0.48);
    body.add(tailRoot);
    const tail = [];
    let parent = tailRoot;
    for (let i = 0; i < 7; i++) {
        const seg = new THREE.Group();
        seg.position.z = i === 0 ? 0 : -0.09;
        const piece = new THREE.Mesh(new THREE.SphereGeometry(0.05 - i * 0.004, 6, 4), i > 4 ? dark : fur);
        piece.scale.set(1, 1, 1.5);
        seg.add(piece);
        parent.add(seg);
        tail.push(seg);
        parent = seg;
    }

    function apply(p, { time, walking, walkPhase, poseName, still }) {
        body.position.y = p.bodyY + Math.abs(Math.sin(walkPhase)) * 0.03 * walking;
        body.rotation.x = p.pitch;
        body.rotation.z = p.roll + (poseName === 'play' && !still ? Math.sin(time * 9) * 0.06 : 0);

        for (const name of ['frontL', 'frontR', 'backL', 'backR']) {
            hips[name].rotation.x = p[name] + Math.sin(walkPhase + gait[name]) * 0.6 * walking;
            hips[name].scale.setScalar(1 - 0.75 * p.tuck); // loafing cats hide their legs
        }
        if (!still && poseName === 'play') hips.frontR.rotation.x += Math.sin(time * 8) * 0.45;
        if (!still && poseName === 'wave') hips.frontR.rotation.x += Math.sin(time * 6) * 0.3;
        if (!still && poseName === 'eat') head.rotation.x = p.headPitch + Math.abs(Math.sin(time * 3)) * 0.12;
        else head.rotation.x = p.headPitch + (still ? 0 : Math.sin(time * 1.1) * 0.04);
        head.rotation.y = p.headYaw + (still || walking > 0.5 ? 0 : Math.sin(time * 0.6) * 0.12);
        head.rotation.z = p.headRoll;

        const blink = still || time % 4.2 > 0.14 ? 1 : 0.1;
        eyes.forEach((e) => { e.scale.y = Math.max(0.08, p.eyes * blink); });

        const lash = poseName === 'play' ? 2.5 : 1;
        tail.forEach((seg, i) => {
            seg.rotation.x = p.tailUp + i * 0.03;
            seg.rotation.y = (i / tail.length) * p.tailWrap * 0.5 + (still ? 0 : Math.sin(time * 2 * lash + i * 0.5) * 0.1 * (1 + walking));
        });
        torso.scale.y = 0.8 + (still ? 0 : Math.sin(time * 2.2) * 0.012);
    }

    return { root, head, apply };
}
