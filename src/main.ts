import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/jetbrains-mono';

import * as THREE from 'three';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ScrollToPlugin } from 'gsap/ScrollToPlugin';
import noiseGlsl from './shaders/noise.glsl?raw';
import YomiWorker from './world/cat/yomi.worker?worker';
import type { BuildResult } from './world/cat/yomi.worker';
import { pickQuality } from './core/quality';
import { createStage } from './core/stage';
import { buildRoom, onRug, WALL_Z } from './world/room';
import { buildPawTrail } from './world/paws';
import { buildShelter, placeShelter } from './world/shelter';
import OwnerWorker from './world/owner/owner.worker?worker';
import type { OwnerResult } from './world/owner/owner.worker';
import { Owner, type Touch } from './world/owner/owner';
import { buildGroups } from './world/cat/sdf';
import { buildWall, type PhotoFrame } from './world/frames';
import { buildTV } from './world/tv';
import { Yomi } from './world/cat/yomi';
import { photos, TV_SEGMENT, MUSIC } from './content';
import { createMusic } from './audio/music';
import { createSfx } from './audio/sfx';
import { buildAlbum, type Origin } from './ui/album';
import { buildNav, glideTo } from './ui/nav';
import { buildSpots, type Circle } from './ui/spots';
import { buildDial } from './ui/dial';

gsap.registerPlugin(ScrollTrigger, ScrollToPlugin);
(THREE.ShaderChunk as unknown as Record<string, string>).yomi_noise = noiseGlsl;

const BASE = import.meta.env.BASE_URL;
// absolute, because a relative url() in a custom property resolves against the stylesheet's folder
const HERO_PHOTO = new URL(`${BASE}photos/yomi-01.jpg`, document.baseURI).href;
const params = new URLSearchParams(location.search);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => Array.from(document.querySelectorAll(sel)) as T[];

const lightbox = buildAlbum(photos, BASE);
buildNav(reduceMotion);
const loader = {
    fill: $('#loader-fill'),
    step: $('#loader-step'),
    set(p: number, text: string) {
        this.fill.style.transform = `scaleX(${p.toFixed(3)})`;
        this.step.textContent = text;
    },
    hide() {
        const el = $('#loader');
        gsap.to(el, { autoAlpha: 0, duration: reduceMotion ? 0.01 : 0.8, ease: 'power2.inOut', onComplete: () => el.remove() });
    },
};

// background music: off until asked for, since browsers only allow sound after a click
const music = createMusic(MUSIC ? `${BASE}${MUSIC}` : null);
const sfx = createSfx(music); // the room's own little sounds, while the sound is on
const soundButton = $<HTMLButtonElement>('#sound');
const SOUND_KEY = 'yomi-sound';
const showSound = (on: boolean) => {
    soundButton.setAttribute('aria-pressed', String(on));
    soundButton.querySelector('.sound-label')!.textContent = on ? 'Sound on' : 'Sound off';
};
const rememberSound = (on: boolean) => {
    try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* storage blocked */ }
};
// visitors who left the music on last time get it back on their first click or key press
const resumeSound = (e: Event) => {
    if (e instanceof KeyboardEvent && e.key === 'Escape') return;
    if (e.target instanceof Element && e.target.closest('#sound')) return; // the button handles itself
    disarmResume();
    if (!music.playing) music.start().then(() => showSound(music.playing));
};
const disarmResume = () => {
    removeEventListener('click', resumeSound, true);
    removeEventListener('keydown', resumeSound, true);
};
try {
    if (localStorage.getItem(SOUND_KEY) === 'on') {
        addEventListener('click', resumeSound, true);
        addEventListener('keydown', resumeSound, true);
    }
} catch { /* storage blocked */ }
soundButton.addEventListener('click', async () => {
    disarmResume();
    const on = await music.toggle();
    showSound(on);
    rememberSound(on);
});

function hasWebGL2() {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
}

if (!hasWebGL2()) {
    document.documentElement.classList.add('no-webgl');
    document.documentElement.style.setProperty('--hero-photo', `url("${HERO_PHOTO}")`);
    loader.hide();
} else {
    boot().catch((err) => {
        console.error(err);
        document.documentElement.classList.add('no-webgl');
        document.documentElement.style.setProperty('--hero-photo', `url("${HERO_PHOTO}")`);
        loader.hide();
    });
}

async function boot() {
    const quality = pickQuality();
    const canvas = $<HTMLCanvasElement>('#gl');
    const stage = createStage(canvas, quality);
    const { scene, camera } = stage;

    // 1. build Yomi in a worker while textures and fonts load
    loader.set(0.05, 'Waking Yomi…');
    const built = new Promise<BuildResult>((resolve, reject) => {
        const worker = new YomiWorker();
        worker.onmessage = (e: MessageEvent<BuildResult>) => { resolve(e.data); worker.terminate(); };
        worker.onerror = (e) => reject(e);
        worker.postMessage({ detail: quality.detail });
    });

    const fonts = Promise.race([
        Promise.all([document.fonts.load('italic 46px "Instrument Serif"'), document.fonts.load('500 22px "JetBrains Mono Variable"')]),
        new Promise((r) => setTimeout(r, 2500)),
    ]);

    const texLoader = new THREE.TextureLoader();
    let loaded = 0;
    const textures = await Promise.all(photos.map(async (p) => {
        const t = await texLoader.loadAsync(`${BASE}photos/sm/${p.file}`);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = Math.min(8, stage.renderer.capabilities.getMaxAnisotropy());
        loaded++;
        loader.set(0.05 + 0.45 * (loaded / photos.length), `Hanging photos ${loaded}/${photos.length}…`);
        return t;
    }));
    await fonts;

    // 2. the room, the wall and the TV
    const mono = '"JetBrains Mono Variable", ui-monospace, monospace';
    const room = buildRoom(quality);
    scene.add(room.group);
    const wall = buildWall(textures, mono);
    scene.add(wall.group);
    const tv = buildTV(`${BASE}video/yomi-tv.mp4`, photos.map((p, i) => ({ title: p.title, start: i * TV_SEGMENT })), mono);
    tv.group.position.set(3.85, 0, 0.75);
    tv.group.rotation.y = -0.72;
    scene.add(tv.group);

    loader.set(0.6, 'Brushing the fur…');
    const data = await built;
    const yomi = new Yomi(data, quality.shells);
    yomi.root.position.y = room.rugTop;
    yomi.root.rotation.y = 0.35;
    scene.add(yomi.root);
    yomi.matchLights(room.sun, room.hemi, 1.15);

    // Yomi's house, in the corner by the curtain
    const shelter = buildShelter();
    placeShelter(shelter, -5.0, -1.6, 0.93);
    scene.add(shelter.group);

    // Yomi's human, kneeling on the cushion from chapter 06 on. Built in a second worker
    // once Yomi is on screen, so it never holds up the loading screen.
    const seat = ownerSeat(room.cushion);
    let owner: Owner | null = null;
    const ownerBuilt = new Promise<OwnerResult>((resolve, reject) => {
        const start = () => {
            const worker = new OwnerWorker();
            worker.onmessage = (e: MessageEvent<OwnerResult>) => { resolve(e.data); worker.terminate(); };
            worker.onerror = (e) => reject(e);
            worker.postMessage({ detail: quality.detail });
        };
        if (document.readyState === 'complete') setTimeout(start, 600); else addEventListener('load', () => setTimeout(start, 600), { once: true });
    });

    // paw prints that lead from one chapter's subject to the next
    const trail = buildPawTrail([
        [[0.35, 0.8], [-0.4, 1.4], [-1.35, 1.25], [-1.95, 0.55]],          // hero → model: round to Yomi's side
        [],                                                                // model → colour: a close-up, no floor
        [[0.55, -0.55], [0.65, -1.6], [0.15, -2.7], [-0.25, -3.75]],       // colour → wall
        [[1.1, -3.7], [2.3, -2.6], [3.0, -1.2], [3.25, -0.1]],             // wall → TV
        [[3.1, 1.75], [2.2, 2.15], [1.2, 1.7], [0.55, 0.85]],              // TV → back to Yomi for the evening
    ], (x, z) => (onRug(x, z) ? room.rugTop + 0.004 : 0.004));
    scene.add(trail.group);

    loader.set(0.85, 'Switching on the lamp…');
    stage.resize();
    camera.position.set(4, 3, 8);
    camera.lookAt(0, 0.8, 0);
    await stage.renderer.compileAsync(scene, camera);
    stage.render();
    loader.set(1, 'Here’s Yomi.');

    // 3. the camera tour, driven by ScrollTrigger
    const chapters = $$('.chapter');
    const ids = chapters.map((c) => c.dataset.stop!);
    const progress = new Array(chapters.length).fill(0);
    chapters.forEach((el, i) => {
        if (i === 0) return;
        ScrollTrigger.create({
            trigger: el, start: 'top 82%', end: 'top 18%',
            onUpdate: (s) => { progress[i] = s.progress; },
            onRefresh: (s) => { progress[i] = s.progress; },
        });
    });
    let wallPan = 0;
    ScrollTrigger.create({
        trigger: '#wall', start: 'top 18%', end: 'bottom 82%',
        onUpdate: (s) => { wallPan = s.progress; },
        onRefresh: (s) => { wallPan = s.progress; },
    });
    // how far through each chapter you have read: 0 when its top reaches the middle of the screen
    const reading = new Array(chapters.length).fill(0);
    chapters.forEach((el, i) => {
        ScrollTrigger.create({
            trigger: el, start: 'top center', end: 'bottom center',
            onUpdate: (s) => { reading[i] = s.progress; },
            onRefresh: (s) => { reading[i] = s.progress; },
        });
    });

    // the scene keeps moving on its own (breathing, the telly, the breeze): one button holds it still
    const stillButton = $<HTMLButtonElement>('#still');
    let still = reduceMotion;
    const showStill = () => {
        stillButton.setAttribute('aria-pressed', String(still));
        stillButton.setAttribute('aria-label', still ? 'Play the scene' : 'Pause the scene');
        tv.hold(still);
    };
    stillButton.addEventListener('click', () => { still = !still; showStill(); });
    showStill();

    let covered = false;
    ScrollTrigger.create({
        trigger: '#album', start: 'top top', end: 'max',
        onToggle: (s) => { covered = s.isActive; },
    });

    const stops = buildStops(seat);
    let forced = params.has('stop') ? Number(params.get('stop')) : null;
    let camOverride: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null; // close-ups for screenshots
    if (forced !== null) {
        Object.assign(window, { yomiStop: (n: number) => { forced = n; }, yomiCam: (p: number[] | null, t: number[], f = 30) => { camOverride = p ? { pos: new THREE.Vector3(...p), target: new THREE.Vector3(...t), fov: f } : null; }, yomi, camera, shelter, gsap, stage, ownerRef: () => owner }); // debug hooks for screenshots
        gsap.ticker.lagSmoothing(0); // keep animations in real time even in a slow software renderer
    }
    let T = forced ?? 0;
    const intro = { k: reduceMotion || params.has('nointro') ? 0 : 1 };

    // 4. pointer: gaze, hover and clicks
    const pointer = new THREE.Vector2(0, 0);
    let lensAt: { x: number; y: number } | null = null; // where the heat camera was last pointed (CSS px)
    const parallax = new THREE.Vector2(0, 0);
    let pointerInside = false;
    let pointerDirty = false;
    let pointerMoved = false; // moved since the last frame (not just the room scrolling under it)
    const herFace = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    const headWorld = new THREE.Vector3();
    const gazePlane = new THREE.Plane();
    const gazePoint = new THREE.Vector3();
    const frameMeshes = wall.frames.map((f) => f.mesh);
    const pickables: THREE.Object3D[] = [...yomi.hitTargets, ...frameMeshes, ...tv.hitTargets, ...shelter.hitTargets, ...room.lampTargets];
    let lampNear = 0; // how much the evening is about the lamp: 1 in its own chapter, 0 away from it

    type Hit = { kind: 'cat' | 'owner' | 'frame' | 'tv' | 'house' | 'toy' | 'lamp'; frame?: PhotoFrame; uv?: THREE.Vector2; point: THREE.Vector3 } | null;
    const pick = (ndc: THREE.Vector2): Hit => {
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(pickables, false);
        // until the human has faded in, their (invisible) pick shapes must not catch clicks
        // and the lamp is only a switch in the evening, where you can see what it does
        const h = hits.find((x) => !(owner && owner.fade < 0.5 && owner.hitTargets.includes(x.object as THREE.Mesh))
            && !(lampNear < 0.5 && room.lampTargets.includes(x.object)));
        if (!h) return null;
        if (yomi.hitTargets.includes(h.object as THREE.Mesh)) return { kind: 'cat', point: h.point };
        if (owner?.hitTargets.includes(h.object as THREE.Mesh)) return { kind: 'owner', point: h.point };
        const fi = frameMeshes.indexOf(h.object as THREE.Mesh);
        if (fi >= 0) return { kind: 'frame', frame: wall.frames[fi], uv: h.uv, point: h.point };
        if (h.object === shelter.toy) return { kind: 'toy', point: h.point };
        if (shelter.hitTargets.includes(h.object)) return { kind: 'house', point: h.point };
        if (room.lampTargets.includes(h.object)) return { kind: 'lamp', point: h.point };
        return { kind: 'tv', point: h.point };
    };
    // a frame on the wall as somewhere a photo can fly out of: its picture's corners, projected to the screen
    const corner = new THREE.Vector3();
    const frameOrigin = (f: PhotoFrame): Origin => ({
        rect: () => {
            const { width: w, height: h } = (f.mesh.geometry as THREE.PlaneGeometry).parameters;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) {
                f.mesh.localToWorld(corner.set(x, y, 0)).project(camera);
                if (corner.z > 1) return null; // behind the camera
                const sx = (corner.x * 0.5 + 0.5) * window.innerWidth, sy = (-corner.y * 0.5 + 0.5) * window.innerHeight;
                x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
            }
            return new DOMRect(x0, y0, x1 - x0, y1 - y0);
        },
        photo: () => f.photo,
        hide: (on) => { f.mesh.visible = !on; },
        radius: 2,
    });
    const toNdc = (e: PointerEvent | MouseEvent, out: THREE.Vector2) => out.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);

    // resting the mouse on Yomi, quite still, earns a slow blink back
    let restX = 0, restY = 0, restSince = 0, restBlinked = false, hoverKind: string | null = null;
    const restAgain = () => { restSince = elapsed; restBlinked = false; };
    canvas.addEventListener('pointermove', (e) => {
        if (Math.hypot(e.clientX - restX, e.clientY - restY) > 6) { restX = e.clientX; restY = e.clientY; restAgain(); pointerMoved = true; }
        toNdc(e, pointer);
        lensAt = { x: e.clientX, y: e.clientY };
        pointerInside = true;
        pointerDirty = true;
        if (e.pointerType === 'mouse') moveTip(e.clientX, e.clientY);
        if (stroke) strokeTo(e);
    });
    // stroking: hold and rub Yomi, and every bit of travel counts as a scratch
    const STROKE = 110;
    let stroke: { x: number; y: number; travel: number } | null = null;
    let stroked = false; // the click that ends a stroke is not another scratch
    canvas.addEventListener('pointerdown', (e) => {
        lensAt = { x: e.clientX, y: e.clientY };
        stroked = false;
        stroke = e.button === 0 && pick(toNdc(e, new THREE.Vector2()))?.kind === 'cat' ? { x: e.clientX, y: e.clientY, travel: 0 } : null;
    });
    const endStroke = () => { stroke = null; };
    addEventListener('pointerup', endStroke);
    addEventListener('pointercancel', endStroke);
    function strokeTo(e: PointerEvent) {
        if (!stroke) return;
        stroke.travel += Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y);
        stroke.x = e.clientX;
        stroke.y = e.clientY;
        if (stroke.travel < STROKE) return;
        stroke.travel = 0;
        const ndc = toNdc(e, new THREE.Vector2());
        if (pick(ndc)?.kind !== 'cat') return;
        stroked = true;
        pet(e.clientX, e.clientY, ndc.x);
    }
    // a small label by the mouse that says what a click will do
    const tip = $('#tip');
    let spotLabels: { labelShowing(kind: string): boolean } | null = null; // the touch points, once they are built
    const moveTip = (x: number, y: number) => {
        const flip = x > window.innerWidth - 180;
        tip.style.transform = `translate(${x + (flip ? -16 : 16)}px, ${y + 18}px)${flip ? ' translateX(-100%)' : ''}`;
    };
    const showTip = (hit: Hit) => {
        const said = hit && spotLabels?.labelShowing(hit.kind); // its touch point already says so, right there
        const text = !hit || said ? '' : { cat: 'Give Yomi a scratch', owner: 'Say hi to Beibei', frame: 'See the photo', tv: 'Change the channel', toy: 'Bat the pom-pom', house: shelter.lightsOn ? 'Lights off' : 'Lights on', lamp: lampOff ? 'Lamp on' : 'Lamp off' }[hit.kind];
        if (text) tip.textContent = text;
        tip.classList.toggle('on', !!text);
    };
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') lensAt = null; pointerInside = false; wall.setHover(null); showTip(null); canvas.classList.remove('pointer'); });
    canvas.addEventListener('click', (e) => {
        if (stroked) { stroked = false; return; }
        const ndc = toNdc(e, new THREE.Vector2());
        const hit = pick(ndc);
        if (!hit) return;
        if (hit.kind === 'cat') {
            pet(e.clientX, e.clientY, ndc.x);
        } else if (hit.kind === 'owner') {
            owner?.waveHello(); // Yomi is the one for scratches; Beibei waves back
        } else if (hit.kind === 'frame' && hit.frame) {
            lightbox.open(hit.frame.photo, null, frameOrigin(hit.frame));
        } else if (hit.kind === 'tv') {
            nextChannel();
        } else if (hit.kind === 'toy') {
            batToy(ndc.x < 0 ? 1 : -1);
        } else if (hit.kind === 'house') {
            toggleLights();
        } else if (hit.kind === 'lamp') {
            toggleLamp();
        }
    });

    let pets = 0;
    const words = ['prrr', 'mrrp!', 'prrrrrr…', '♥', 'more, please', 'mrow?', 'prrt', '♥ ♥'];
    const petCount = $('#pet-count'), petWord = $('#pet-word');
    const petLive = $('#pet-live');
    const announcePets = gsap.delayedCall(1, () => { petLive.textContent = `${pets} ${petWord.textContent}`; }).pause();
    const purrs = $('#purrs');
    function pet(x: number, y: number, side: number) {
        pets++;
        petCount.textContent = String(pets);
        if (!reduceMotion) pop(petCount);
        announcePets.restart(true); // stroking adds up fast, so read the total out once it settles
        petWord.textContent = pets === 1 ? 'scratch' : 'scratches';
        if (!humanPets()) yomi.pet(side > 0 ? 1 : -1);
        wakeUntil = Math.max(wakeUntil, elapsed + 2.5);
        const blep = pets % 3 === 0;
        if (blep) yomi.blep();
        if (pets % 5 === 0) yomi.wave();
        hearts(x, y);
        sfx.purr();
        navigator.vibrate?.(12);
        bubble(pets === 1 ? 'oh! hello' : blep ? 'blep' : words[(pets * 5) % words.length], x, y);
    }
    // the human strokes the cheek nearest to them, from the whiskers back towards the ear
    const cheekPaths = [-1, 1].map((sx) => cheekPath(sx));
    const ownerLocal = new THREE.Vector3(), cp = new THREE.Vector3(), cn = new THREE.Vector3(), c0 = new THREE.Vector3(), c1 = new THREE.Vector3();
    function humanPets(): boolean {
        if (!owner || owner.fade < 1 || at !== BESIDE || hopping || owner.petting) return false;
        yomi.root.worldToLocal(owner.facePoint(ownerLocal));
        const sx = ownerLocal.x > 0 ? 1 : -1;
        const path = cheekPaths[sx > 0 ? 1 : 0];
        const touch = (u: number, out: Touch) => {
            cp.lerpVectors(path.p0, path.p1, u);
            cn.lerpVectors(path.n0, path.n1, u).normalize();
            yomi.headPoint(cp.x, cp.y, cp.z, out.point);
            yomi.headPoint(cp.x + cn.x, cp.y + cn.y, cp.z + cn.z, out.normal).sub(out.point).normalize();
            yomi.headPoint(path.p1.x, path.p1.y, path.p1.z, c1);
            out.along.subVectors(c1, yomi.headPoint(path.p0.x, path.p0.y, path.p0.z, c0)).normalize();
        };
        if (!owner.pet(touch)) return false;
        // Yomi leans into the hand and purrs for as long as it lasts
        gsap.delayedCall(0.45, () => yomi.pet(-sx));
        gsap.delayedCall(2.1, () => yomi.pet(-sx));
        return true;
    }
    // a scratch from the card's button, or when Yomi comes out to say hello
    const scratchHere = () => {
        yomi.root.localToWorld(headScreen.set(0, 1.5, 0.3)).project(camera);
        pet((headScreen.x * 0.5 + 0.5) * window.innerWidth, (-headScreen.y * 0.5 + 0.5) * window.innerHeight, headScreen.x);
    };

    // the tally gives a little hop, so the corner answers the scratch too
    const petHeart = document.querySelector<HTMLElement>('.pet-heart');
    function pop(el: HTMLElement) {
        el.animate([{ transform: 'none' }, { transform: 'translateY(-3px) scale(1.22)', offset: 0.35 }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
        petHeart?.animate([{ transform: 'none' }, { transform: 'scale(1.35)', offset: 0.35 }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
    }

    // one word at a time: a quick new scratch sends the last bubble on its way instead of stacking on it
    let lastBubble: HTMLElement | null = null;
    function bubble(text: string, x: number, y: number) {
        if (lastBubble?.isConnected) {
            const old = lastBubble;
            gsap.killTweensOf(old);
            gsap.to(old, { autoAlpha: 0, y: '-=18', duration: 0.18, ease: 'power1.in', onComplete: () => old.remove() });
        }
        const el = document.createElement('span');
        lastBubble = el;
        el.className = 'purr';
        el.textContent = text;
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        purrs.append(el);
        gsap.fromTo(el, { y: 0, autoAlpha: 0, scale: 0.8 }, { y: -90, autoAlpha: 1, scale: 1, duration: 0.6, ease: 'power2.out' });
        gsap.to(el, { autoAlpha: 0, y: -130, delay: 0.9, duration: 0.6, onComplete: () => el.remove() });
    }

    // a few hearts that drift up and away from the hand
    function hearts(x: number, y: number) {
        if (reduceMotion) return;
        for (let i = 0; i < 4; i++) {
            const el = document.createElement('span');
            el.className = 'heart';
            el.textContent = '♥';
            el.style.left = `${x}px`;
            el.style.top = `${y}px`;
            purrs.append(el);
            const dx = (i - 1.5) * 30 + gsap.utils.random(-10, 10);
            gsap.fromTo(el, { xPercent: -50, yPercent: -50, scale: 0.3, autoAlpha: 1 }, { x: dx, y: gsap.utils.random(-110, -50), rotation: dx * 0.5, scale: gsap.utils.random(0.8, 1.3), duration: 0.9, ease: 'power2.out' });
            gsap.to(el, { autoAlpha: 0, delay: 0.55, duration: 0.35, onComplete: () => el.remove() });
        }
    }

    // the evening lamp: off, the room goes blue and Yomi's pupils open wide; on again, a squint against it
    let lampOff = false;
    const lampDim = { v: 0 };
    let lampGlance = -10; // when Yomi last looked round at the lamp
    const lampLook = new THREE.Vector3();
    const toggleLamp = () => {
        lampOff = !lampOff;
        sfx.click(!lampOff);
        gsap.to(lampDim, { v: lampOff ? 1 : 0, duration: reduceMotion ? 0 : lampOff ? 0.4 : 0.18, ease: lampOff ? 'power2.out' : 'power1.in', overwrite: true });
        lampGlance = elapsed;
        if (!lampOff) yomi.dazzle();
    };

    // the house: fairy lights and the pom-pom
    const toggleLights = () => { shelter.setLights(!shelter.lightsOn); sfx.click(shelter.lightsOn); };
    const batToy = (side = Math.random() < 0.5 ? -1 : 1) => {
        const push = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(side * 2.6);
        shelter.bat(push.add(new THREE.Vector3(0, 0.5, 0)));
        sfx.jingle(1);
    };

    const nowShowing = $('#now-showing');
    tv.onChannel = (n) => {
        if (nowShowing.textContent === photos[n].title) return;
        nowShowing.textContent = photos[n].title;
        if (!reduceMotion) nowShowing.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
    };
    const nextChannel = () => { tv.next(); sfx.hiss(); gsap.delayedCall(0.5, () => yomi.tilt()); };

    // 5. the thermostat in the colour chapter
    buildDial($('#cold'), (v) => yomi.setCold(v), 0.5, () => sfx.tick());
    yomi.setCold(0.5);

    // 6. intro
    loader.hide();
    const title = $$('.hero-title span');
    if (!reduceMotion) {
        gsap.from(title, { yPercent: 60, autoAlpha: 0, duration: 0.8, stagger: 0.05, ease: 'power3.out', delay: 0.1 });
        gsap.from('.hero .lead', { y: 12, autoAlpha: 0, duration: 0.6, ease: 'power2.out', delay: 0.35 });
        gsap.to(intro, { k: 0, duration: 1.1, ease: 'power3.out' });
        yomi.growFur(1.1);
        gsap.delayedCall(1.4, () => yomi.wave());
    } else {
        yomi.uniforms.uGrow.value = 1;
    }

    // 7. the loop
    const camPos = new THREE.Vector3(), camTarget = new THREE.Vector3();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), ta = new THREE.Vector3(), tb = new THREE.Vector3();
    const right = new THREE.Vector3(), up = new THREE.Vector3();
    const clock = new THREE.Clock();
    let elapsed = 0;
    let sceneTime = 0;
    let lastPick = 0;
    const wallIndex = ids.indexOf('wall'), tvIndex = ids.indexOf('tv');
    const colourIndex = ids.indexOf('colour'), lightIndex = ids.indexOf('light');
    const ownerIndex = ids.indexOf('owner');
    const ss = THREE.MathUtils.smoothstep;
    const tvScreen = new THREE.Vector3(), headScreen = new THREE.Vector3();
    let lastActive = 0;
    let evening = -1, darkness = -1, lampShown = -1, nightLights = false;
    let nextZ = 0;

    // 06: the hops from the rug to the house and back
    const homeIndex = ids.indexOf('home');
    const rugSpot = new THREE.Vector3(0, room.rugTop, 0);
    const floorAt = (x: number, z: number) => new THREE.Vector3(x, onRug(x, z) ? room.rugTop : 0, z);
    const heading = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, b.z - a.z);
    const spots = [rugSpot, floorAt(-1.15, -0.2), floorAt(-2.3, -0.35), shelter.mat, shelter.seat, seat.yomi];
    const yawAt = [0.35, 0, 0, shelter.seatYaw, shelter.seatYaw, seat.yomiYaw];
    const RUG = 0, SEAT = 4, BESIDE = 5;
    // the spots are a little tree: rug - - - doormat - house, and the doormat - beside the human
    const links = [[1], [0, 2], [1, 3], [2, 4, 5], [3], [3]];
    const pathBetween = (from: number, to: number) => {
        const prev = new Array<number>(spots.length).fill(-1);
        const queue = [from];
        prev[from] = from;
        while (queue.length) {
            const n = queue.shift()!;
            for (const m of links[n]) if (prev[m] < 0) { prev[m] = n; queue.push(m); }
        }
        const path = [to];
        while (path[0] !== from) path.unshift(prev[path[0]]);
        return path;
    };
    const route = (pts: THREE.Vector3[], finalYaw: number) => pts.slice(1).map((to, i) => ({ to, yaw: i === pts.length - 2 ? finalYaw : heading(pts[i], to) }));
    const routeBetween = (from: number, to: number) => route(pathBetween(from, to).map((i) => spots[i]), yawAt[to]);
    let at = RUG; // where Yomi is, or is hopping to
    let firstFrame = true;
    let hopping: gsap.core.Timeline | null = null;
    let nap = 0, alert = 0, wakeUntil = -1, nextSwipe = 0;

    // left alone for a while, Yomi nods off; any movement and the eyes snap open again
    let lastInput = 0, dozing = false;
    const stir = () => {
        lastInput = elapsed;
        if (!dozing) return;
        dozing = false;
        yomi.wake();
        yomi.headPoint(0, 1.5, 0.3, headScreen).project(camera);
        const x = (headScreen.x * 0.5 + 0.5) * window.innerWidth, y = (-headScreen.y * 0.5 + 0.5) * window.innerHeight;
        // only if Yomi is really there to be seen: not under the photos or the viewer
        const over = document.elementFromPoint(x, y);
        if (headScreen.z < 1 && x > 0 && x < window.innerWidth && y > 60 && y < window.innerHeight && over && !over.closest('.album, .footer, .lightbox, .card')) bubble('mrrp?', x, y);
    };
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) addEventListener(type, stir, { passive: true });

    // back after a while in another tab: a wave hello (unless Yomi is asleep), and a look up from Beibei
    let awayAt = 0;
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { awayAt = performance.now(); return; }
        if (performance.now() - awayAt < 20000 || still) return;
        gsap.delayedCall(0.6, () => {
            if (!hopping && nap < 0.5) yomi.wave();
            if (owner && owner.fade > 0.5) owner.waveHello();
        });
    });
    const lampA = new THREE.Vector3(), lampB = new THREE.Vector3();
    const lampColA = new THREE.Color(), lampColB = new THREE.Color();
    const porchGlow = new THREE.Vector3(Math.sin(shelter.seatYaw), 0.3, Math.cos(shelter.seatYaw)).multiplyScalar(0.9);
    const toyScreen = new THREE.Vector3(), lastPointer = new THREE.Vector2();
    const yomiFace = new THREE.Vector3(), ownerFace = new THREE.Vector3();
    ownerBuilt.then(async (od) => {
        const o = new Owner(od);
        o.place(seat.owner, seat.ownerYaw);
        // compile against the scene's lights before joining it, so she never flashes up behind Yomi
        o.setFade(1);
        await stage.renderer.compileAsync(o.root, camera, scene).catch(() => {});
        o.setFade(0);
        scene.add(o.root);
        pickables.push(...o.hitTargets);
        owner = o;
    }).catch((err) => console.warn('the human could not be built', err));
    let hadPointer = false;

    // touch points on the things you can play with, each a button, with a line back to its caption
    const section = (id: string) => document.getElementById(id)!;
    const touchPoints = buildSpots([
        { section: section('model'), index: ids.indexOf('model'), label: 'Give Yomi a scratch', line: true, kind: ['cat'],
            at: (out) => yomi.headPoint(0, 1.38, 0.18, out), act: scratchHere },
        { section: section('tv'), index: tvIndex, label: 'Change the channel', line: true, kind: ['tv'],
            at: (out) => tv.screen.getWorldPosition(out), act: nextChannel },
        { section: section('light'), index: lightIndex, label: () => (lampOff ? 'Lamp on' : 'Lamp off'), line: true, kind: ['lamp'],
            at: (out) => room.lamp.getWorldPosition(out), act: toggleLamp, pressed: () => !lampOff },
        { section: section('home'), index: homeIndex, label: () => (shelter.lightsOn ? 'Lights off' : 'Lights on'), line: true, kind: ['house'],
            at: (out) => out.copy(shelter.lightsAt), act: toggleLights, pressed: () => shelter.lightsOn },
        { section: section('home'), index: homeIndex, label: 'Bat the pom-pom', kind: ['toy'],
            at: (out) => out.copy(shelter.toyPosition), act: () => batToy() },
        { section: section('owner'), index: ownerIndex, label: 'A scratch, please', line: true, kind: ['cat'],
            at: (out) => yomi.headPoint(0, 1.38, 0.18, out), act: scratchHere,
            ready: () => !!owner && owner.fade > 0.9 && at === BESIDE && !hopping },
    ], document.getElementById('leaders') as unknown as SVGSVGElement, { reach: (chapter) => glideTo(chapter, reduceMotion) });
    spotLabels = touchPoints;

    // the patches of screen the caption lines keep off: Yomi's head and body, and Beibei once she is there
    const clearAt = new THREE.Vector3(), clearEdge = new THREE.Vector3();
    const clear: Circle[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, r: 0 }));
    const onScreen = (p: THREE.Vector3, radius: number, out: Circle) => {
        const dist = camera.position.distanceTo(p);
        clearEdge.copy(p).project(camera);
        out.x = (clearEdge.x * 0.5 + 0.5) * stage.size.width;
        out.y = (-clearEdge.y * 0.5 + 0.5) * stage.size.height;
        out.r = clearEdge.z > 1 ? 0 : (radius / dist / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * stage.size.height * 0.5;
    };
    function keepClear() {
        onScreen(yomi.headPoint(0, 1.0, 0.1, clearAt), 0.5, clear[0]);
        onScreen(yomi.root.localToWorld(clearAt.set(0, 0.5, 0)), 0.55, clear[1]);
        const her = !!owner && owner.fade > 0.5;
        if (her) onScreen(owner!.facePoint(clearAt), 0.7, clear[2]); else clear[2].r = 0;
        if (her) onScreen(owner!.root.localToWorld(clearAt.set(0, 0.24, 0)), 0.8, clear[3]); else clear[3].r = 0; // her toy units, scaled up
        return clear;
    }

    // the heat camera: a lens that rests on Yomi's face and follows the pointer (or a tap)
    const lensEl = $('#lens');
    const lens = { x: 0, y: 0, placed: false, shown: -1 };
    const lensRest = new THREE.Vector3();
    function updateLens(dt: number) {
        const near = THREE.MathUtils.clamp(1 - (Math.abs(T - colourIndex) - 0.1) / 0.3, 0, 1);
        const k = near * near * (3 - 2 * near);
        if (k < 0.01) {
            // put away: next time it comes out on Yomi's face, not wherever the last tap was
            if (lens.shown !== 0) { lens.shown = 0; lensEl.style.opacity = '0'; yomi.setLens(0, 0, 0, 0); lens.placed = false; lensAt = null; }
            return;
        }
        const W = stage.size.width, H = stage.size.height;
        yomi.headPoint(0, 1.0, 0.3, lensRest).project(camera);
        const tx = lensAt ? lensAt.x : (lensRest.x * 0.5 + 0.5) * W;
        const ty = lensAt ? lensAt.y : (-lensRest.y * 0.5 + 0.5) * H;
        if (!lens.placed) { lens.x = tx; lens.y = ty; lens.placed = true; }
        const f = reduceMotion ? 1 : 1 - Math.exp(-dt * 16);
        lens.x += (tx - lens.x) * f;
        lens.y += (ty - lens.y) * f;
        const R = Math.round(Math.min(W, H) * (W <= 760 ? 0.21 : 0.15));
        lensEl.style.setProperty('--r', `${R}px`);
        lensEl.style.transform = `translate3d(${(lens.x - R).toFixed(1)}px, ${(lens.y - R).toFixed(1)}px, 0)`;
        if (Math.abs(k - lens.shown) > 0.01) { lens.shown = k; lensEl.style.opacity = k.toFixed(3); }
        const sx = canvas.width / canvas.clientWidth, sy = canvas.height / canvas.clientHeight;
        yomi.setLens(lens.x * sx, canvas.height - lens.y * sy, R * sx, k);
    }

    // cards ease in with their chapter and are gone before they reach the header
    const cards = chapters.flatMap((chapter) => {
        const card = chapter.querySelector<HTMLElement>('.card');
        return card ? [{ chapter, card, low: chapter.id === 'wall', tall: false, k: -1 }] : [];
    });
    const measureCards = () => cards.forEach((c) => {
        c.tall = c.card.offsetHeight > window.innerHeight - 100;
        c.card.classList.toggle('tall', c.tall);
    });
    measureCards();
    ScrollTrigger.refresh();
    const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
    function fadeCards() {
        const H = window.innerHeight, phone = window.innerWidth <= 760 || window.innerWidth / H <= 0.9;
        const rects = cards.map((c) => c.chapter.getBoundingClientRect());
        const tops = cards.map((c) => c.card.getBoundingClientRect().top);
        cards.forEach((c, i) => {
            const top = rects[i].top / H, bottom = rects[i].bottom / H;
            const pinnedLow = phone || c.low;
            const enter = pinnedLow ? clamp01((0.9 - top) / 0.45) : clamp01((0.75 - top) / 0.4);
            const leave = pinnedLow ? clamp01((bottom - 0.55) / 0.35) : clamp01((bottom - 0.25) / 0.3);
            // a card taller than the screen stays readable all the way through
            const k = c.tall ? 1 : Math.min(enter, leave, clamp01((tops[i] - 44) / 30)); // never over the header
            if (Math.abs(k - c.k) < 0.002) return;
            c.k = k;
            c.card.style.opacity = k.toFixed(3);
            c.card.style.translate = enter < 1 && !c.tall ? `0 ${((1 - enter) * 28).toFixed(1)}px` : 'none';
            c.card.classList.toggle('away', k < 0.15);
        });
    }

    const frame = () => {
        requestAnimationFrame(frame);
        const dt = Math.min(clock.getDelta(), forced !== null ? 1 / 4 : 1 / 20); // screenshots run in a slow software renderer
        const sdt = still ? 0 : dt;
        elapsed += dt;
        sceneTime += sdt;
        if (covered) return;

        if (!reduceMotion) fadeCards();

        // where along the tour we are
        const target = forced ?? progress.reduce((s, p, i) => (i === 0 ? s : s + p), 0);
        if (Math.abs(target - T) > 0.002) { pointerDirty = true; restAgain(); } // the room moves under a still pointer
        T += (target - T) * (1 - Math.exp(-dt * (reduceMotion ? 12 : 3.6)));
        const aspect = stage.size.width / stage.size.height;
        const list = stops(aspect);
        const i0 = Math.max(0, Math.min(list.length - 1, Math.floor(T)));
        const i1 = Math.min(list.length - 1, i0 + 1);
        const f = THREE.MathUtils.clamp(T - i0, 0, 1);
        const e = f * f * f * (f * (f * 6 - 15) + 10);
        a.copy(list[i0].pos); b.copy(list[i1].pos);
        ta.copy(list[i0].target); tb.copy(list[i1].target);
        camPos.lerpVectors(a, b, e);
        camPos.y += Math.sin(Math.PI * e) * 0.35;
        camTarget.lerpVectors(ta, tb, e);
        let fov = THREE.MathUtils.lerp(list[i0].fov, list[i1].fov, e);
        const shiftX = THREE.MathUtils.lerp(list[i0].shift[0], list[i1].shift[0], e);
        const shiftY = THREE.MathUtils.lerp(list[i0].shift[1], list[i1].shift[1], e);

        // pan along the wall on narrow screens
        const wallWeight = Math.max(0, 1 - Math.abs(T - wallIndex));
        const halfH = Math.tan(THREE.MathUtils.degToRad(list[wallIndex].fov / 2)) * list[wallIndex].pos.distanceTo(list[wallIndex].target);
        const panRange = Math.max(0, (wall.width - halfH * 2 * aspect) / 2);
        const pan = (wallPan * 2 - 1) * panRange * wallWeight;
        camPos.x += pan;
        camTarget.x += pan;

        // intro dolly, gentle drift and pointer parallax
        camPos.sub(camTarget).multiplyScalar(1 + intro.k * 0.9).add(camTarget);
        camPos.y += intro.k * 1.2;
        if (!reduceMotion) {
            parallax.lerp(pointerInside ? pointer : new THREE.Vector2(), 1 - Math.exp(-dt * 2));
            camera.position.copy(camPos);
            camera.lookAt(camTarget);
            right.setFromMatrixColumn(camera.matrix, 0);
            up.setFromMatrixColumn(camera.matrix, 1);
            camPos.addScaledVector(right, parallax.x * 0.18 + Math.sin(sceneTime * 0.3) * 0.05);
            camPos.addScaledVector(up, parallax.y * 0.1 + Math.sin(sceneTime * 0.23) * 0.03);
        }
        if (camOverride) { camPos.copy(camOverride.pos); camTarget.copy(camOverride.target); fov = camOverride.fov; }
        camera.position.copy(camPos);
        camera.lookAt(camTarget);
        if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
        stage.setShift(shiftX, shiftY);

        // which chapter is in charge
        const active = Math.round(T);
        const yomiHome = at === SEAT;
        tv.setActive(Math.abs(T - tvIndex) < 0.75);

        // pointer: gaze always, hover checks at ~30 Hz
        if (pointerInside) {
            raycaster.setFromCamera(pointer, camera);
            yomi.root.localToWorld(headWorld.set(0, 1.05, 0.35));
            gazePlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(gazePoint).negate(), headWorld);
            if (raycaster.ray.intersectPlane(gazePlane, gazePoint)) yomi.lookAt(gazePoint);
            // Beibei's eyes follow the pointer too, while it moves, on a plane through her face
            if (pointerMoved && owner && owner.fade > 0.5) {
                owner.facePoint(herFace);
                gazePlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(gazePoint).negate(), herFace);
                if (raycaster.ray.intersectPlane(gazePlane, gazePoint)) owner.notice(gazePoint);
            }
            pointerMoved = false;
            if (pointerDirty && elapsed - lastPick > 1 / 30) {
                pointerDirty = false;
                lastPick = elapsed;
                const hit = pick(pointer);
                hoverKind = hit?.kind ?? null;
                canvas.classList.toggle('pointer', !!hit);
                if (matchMedia('(hover: hover)').matches) showTip(hit);
                wall.setHover(hit?.kind === 'frame' ? hit.frame! : null, hit?.uv);
            }
            if (hoverKind === 'cat' && !restBlinked && !stroke && elapsed - restSince > 1.6 && alert < 0.3 && matchMedia('(hover: hover)').matches) {
                restBlinked = true;
                yomi.slowBlink();
            }
        } else {
            yomi.lookAt(null);
        }

        // --- what each chapter does as you scroll through it ---------------
        if (active !== lastActive) {
            if (active === 0) yomi.wave();                       // hello again
            if (active === wallIndex) wall.nudge();              // the frames swing as you arrive
            lastActive = active;
        }
        wall.setStep(Math.floor(THREE.MathUtils.clamp(wallPan, 0, 1) * (wall.frames.length + 0.999)));
        // 02: the heat camera, a lens over Yomi that shows the heat map underneath the colour
        updateLens(dt);
        // 03 and 04: Yomi watches the wall, then the telly
        if (elapsed - lampGlance < 1.4 && lampNear > 0.5) yomi.focus(room.lamp.getWorldPosition(lampLook)); // what was that?
        else if (Math.abs(T - wallIndex) < 0.6) yomi.focus(wall.centre);
        else if (Math.abs(T - tvIndex) < 0.6) yomi.focus(tv.screen.getWorldPosition(tvScreen));
        else if (yomiHome && alert > 0.3) yomi.focus(shelter.toyPosition); // that pom-pom
        else yomi.focus(camera.position); // otherwise: big eyes, straight at you
        // 05: the afternoon turns to evening, the lamp comes on, Yomi gets sleepy
        // 06: then night falls, the fairy lights come on and Yomi hops home
        const dusk = ss(T, lightIndex - 0.7, lightIndex) * THREE.MathUtils.lerp(0.85, 1, ss(reading[lightIndex], 0.24, 0.6));
        const night = ss(T, homeIndex - 0.75, homeIndex - 0.1);
        // 07: the lamp is close by, so the two of them sit in evening light rather than deep night
        const beside = ss(T, homeIndex + 0.3, ownerIndex);
        // and the evening is already dim when you arrive, so the lamp has something to light
        const gloom = 0.3 * ss(T, lightIndex - 0.6, lightIndex) + 0.3 * ss(reading[lightIndex], 0.35, 0.7);
        const dim = Math.max(night, gloom) * (1 - 0.48 * beside);
        // the lamp switched off: it counts only in its own chapter, and comes back on as you scroll away
        lampNear = 1 - ss(Math.abs(T - lightIndex), 0.35, 0.8);
        const off = lampDim.v * lampNear;
        const dark = Math.max(dim, 0.9 * off);
        // the AO pass can't see her head tilt (that bend lives in the skin shader) and smudges her cheeks, so it bows out here
        stage.ao.blendIntensity = 1 - beside;
        stage.ao.enabled = beside < 0.999;
        if (Math.abs(dusk - evening) > 0.003 || Math.abs(dark - darkness) > 0.003 || Math.abs(off - lampShown) > 0.003) {
            evening = dusk;
            darkness = dark;
            lampShown = off;
            room.setEvening(dusk, dark, off);
            scene.environmentIntensity = THREE.MathUtils.lerp(0.38, 0.14, dark) * (1 - 0.3 * off);
            shelter.setNight(night);
            yomi.matchLights(room.sun, room.hemi, 1.15);
        }
        if (night > 0.5 !== nightLights) {
            nightLights = night > 0.5;
            document.documentElement.classList.toggle('is-night', nightLights);
            shelter.setLights(nightLights);
        }

        // 06 and 07: home to the house at night, then out to sit beside the human
        const want = T > ownerIndex - 0.45 ? BESIDE : T > homeIndex - 0.45 ? SEAT : RUG;
        if (want !== at && !hopping) {
            const from = at;
            at = want;
            if (firstFrame || reduceMotion) {
                yomi.root.position.copy(spots[want]);
                yomi.root.rotation.y = yawAt[want];
            } else {
                const path = routeBetween(from, want);
                hopping = yomi.hop(path, (i) => {
                    if (want === SEAT && i === path.length - 1) shelter.bat(new THREE.Vector3(0.5, 0.8, 0)); // the landing shakes the toy
                });
                hopping.eventCallback('onComplete', () => {
                    hopping = null;
                    if (want === BESIDE && Math.abs(T - ownerIndex) < 0.5) gsap.delayedCall(0.4, scratchHere);
                });
            }
        }
        if (Math.abs(T - ownerIndex) < 0.6) wakeUntil = Math.max(wakeUntil, elapsed + 0.5); // wide awake for the owner
        if (owner) {
            // the human dissolves in on the way from 06 to 07, before Yomi hops over, and out again going back
            const fade = ss(T, homeIndex + 0.2, ownerIndex - 0.5);
            if (fade !== owner.fade) owner.setFade(fade);
            if (owner.root.visible) {
                owner.watch(yomi.headPoint(0, 1.05, 0.3, yomiFace));
                if (at === BESIDE && !hopping) yomi.focus(owner.facePoint(ownerFace));
            }
        }
        firstFrame = false;

        // the pom-pom: bat it with the pointer, and it wakes Yomi up
        if (pointerInside && Math.abs(T - homeIndex) < 0.6) {
            toyScreen.copy(shelter.toyPosition).project(camera);
            const W = stage.size.width, H = stage.size.height;
            const depth = camera.position.distanceTo(shelter.toyPosition);
            const perPx = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth) / H;
            const near = Math.hypot((pointer.x - toyScreen.x) * 0.5 * W, (pointer.y - toyScreen.y) * 0.5 * H) < 0.1 / perPx + 22;
            const dx = (pointer.x - lastPointer.x) * 0.5 * W, dy = (pointer.y - lastPointer.y) * 0.5 * H;
            if (hadPointer && near && Math.hypot(dx, dy) > 0.5) {
                const push = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(dx)
                    .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), dy)
                    .multiplyScalar((perPx / Math.max(dt, 1 / 120)) * 0.7);
                if (push.length() > 5) push.setLength(5);
                shelter.bat(push);
                sfx.jingle(push.length() / 4); // the bell inside, as hard as it was hit
            }
            lastPointer.copy(pointer);
            hadPointer = true;
        } else {
            hadPointer = false;
        }
        const settled = yomiHome && !hopping;
        nap += ((settled ? 1 : 0) - nap) * (1 - Math.exp(-dt * (settled ? 0.7 : 4)));
        if (hopping) wakeUntil = Math.max(wakeUntil, elapsed + 0.6);
        if (settled && shelter.toySpeed > 0.5) {
            if (alert < 0.2 && elapsed > wakeUntil) {
                yomi.root.localToWorld(headScreen.set(0, 1.5, 0.3)).project(camera);
                bubble('!?', (headScreen.x * 0.5 + 0.5) * window.innerWidth, (-headScreen.y * 0.5 + 0.5) * window.innerHeight);
            }
            wakeUntil = elapsed + 3.5;
            if (shelter.toySpeed > 1.3 && alert > 0.6 && elapsed > nextSwipe) {
                yomi.wave(); // a swipe at it
                nextSwipe = elapsed + 2.4;
            }
        }
        const awake = elapsed < wakeUntil;
        alert += ((awake ? 1 : 0) - alert) * (1 - Math.exp(-dt * (awake ? 6 : 0.8)));
        // in the dark a cat wakes up: lamp off, the sleepy evening eyes open again
        const doze = still || hopping ? 0 : ss(elapsed - lastInput, 40, 52); // nobody about: a little nap
        if (doze > 0.5) dozing = true;
        yomi.setSleepy(Math.max(dusk * (1 - 0.8 * off), nap * 1.62, doze * 1.5) * (1 - alert * 0.9));
        // and the pupils follow the light: the lamp's warm glow takes the edge off the evening
        yomi.setEyes(Math.max(dim * (1 - 0.45 * dusk), off), alert);
        if (((dusk > 0.6 && off < 0.3) || nap > 0.5 || doze > 0.7) && alert < 0.3 && elapsed > nextZ && !reduceMotion && !still) spawnZ();

        // the fur's one warm light: the floor lamp, then the porch lantern once Yomi is home
        const homeK = 1 - ss(yomi.root.position.distanceTo(shelter.seat), 0.4, 2.2);
        room.lamp.getWorldPosition(lampA);
        lampColA.copy(room.lamp.color).multiplyScalar(Math.max(0, room.lamp.intensity - 6) * 0.12);
        shelter.lantern.getWorldPosition(lampB).add(porchGlow); // the lantern, and the fairy lights' spill in front of the door
        lampColB.copy(shelter.lantern.color).multiplyScalar(shelter.lantern.intensity * 0.5);
        lampColA.multiplyScalar(1 + 1.6 * beside);
        yomi.setLamp(lampA.lerp(lampB, homeK), lampColA.lerp(lampColB, homeK));
        trail.update(T);

        yomi.update(sdt, sceneTime);
        owner?.update(sdt, sceneTime, camera);
        room.update(sceneTime);
        wall.update(sceneTime);
        tv.update(sceneTime);
        shelter.update(dt, sceneTime, camera, stage.size.height * quality.dpr);
        camera.updateMatrixWorld();
        touchPoints.update(T, camera, stage.size.width, stage.size.height, keepClear());
        stage.render();
    };
    // a sleepy "z" drifting up from Yomi's head
    function spawnZ() {
        nextZ = elapsed + 1.5;
        yomi.root.localToWorld(headScreen.set(0.1, 1.45, 0.2)).project(camera);
        const z = document.createElement('span');
        z.className = 'zzz';
        z.textContent = 'z';
        z.style.left = `${(headScreen.x * 0.5 + 0.5) * window.innerWidth}px`;
        z.style.top = `${(-headScreen.y * 0.5 + 0.5) * window.innerHeight}px`;
        purrs.append(z);
        gsap.fromTo(z, { autoAlpha: 0, y: 0, x: 0, scale: 0.6 }, { autoAlpha: 1, y: -40, x: 14, scale: 1, duration: 1, ease: 'sine.out' });
        gsap.to(z, { autoAlpha: 0, y: -90, x: 30, delay: 1, duration: 1.2, ease: 'sine.in', onComplete: () => z.parentNode?.removeChild(z) });
    }

    window.addEventListener('resize', () => { stage.resize(); measureCards(); });
    frame();
}

interface Stop { pos: THREE.Vector3; target: THREE.Vector3; fov: number; shift: [number, number] }

function buildStops(seat: Seat) {
    const desk: Record<string, { pos: [number, number, number]; target: [number, number, number]; shift: [number, number]; mobile?: number; phone?: [number, number, number] }> = {
        hero: { pos: [3.1, 2.0, 5.4], target: [0.15, 0.82, 0.1], shift: [0.25, 0.0] },
        model: { pos: [-2.7, 1.75, 3.5], target: [0, 0.8, 0], shift: [-0.17, 0], phone: [-2.2, 2.0, 4.0] },
        colour: { pos: [1.05, 1.32, 2.75], target: [0.1, 1.02, 0.25], shift: [0.18, 0] },
        wall: { pos: [0, 3.0, 3.0], target: [0, 3.0, WALL_Z], shift: [0, 0.06], mobile: 0.25 },
        tv: { pos: [-3.0, 2.4, 7.0], target: [1.1, 0.9, 0.45], shift: [0.12, 0] },
        light: { pos: [-3.7, 3.1, 8.7], target: [2.0, 1.85, -1.4], shift: [-0.17, 0], mobile: 0.5 },
        home: { pos: [3.9, 3.03, 2.59], target: [-4.68, 1.65, -1.36], shift: [0.15, 0], mobile: 0.85, phone: [1.22, 2.75, 1.36] },
        owner: ownerStop(seat),
    };
    const order = ['hero', 'model', 'colour', 'wall', 'tv', 'light', 'home', 'owner'];
    let cacheAspect = -1;
    let cache: Stop[] = [];
    return (aspect: number): Stop[] => {
        if (Math.abs(aspect - cacheAspect) < 1e-3) return cache;
        cacheAspect = aspect;
        const narrow = THREE.MathUtils.clamp(1 - aspect, 0, 0.6); // 0 on landscape, up to 0.6 on phones
        const medium = THREE.MathUtils.clamp((1.5 - aspect) / 0.5, 0, 1); // squarer screens
        cache = order.map((id) => {
            const s = desk[id];
            const target = new THREE.Vector3(...s.target);
            const pos = new THREE.Vector3(...(aspect < 0.9 && s.phone ? s.phone : s.pos));
            const grow = 1 + narrow * (s.mobile ?? 1.15) + medium * 0.12;
            pos.sub(target).multiplyScalar(grow).add(target);
            const fov = 32 + narrow * 18;
            const shift: [number, number] = aspect < 0.9 ? [0, id === 'wall' ? 0.14 : 0.2] : [s.shift[0] * (1 - medium * 0.4), s.shift[1]];
            return { pos, target, fov, shift };
        });
        return cache;
    };
}

interface Seat { owner: THREE.Vector3; ownerYaw: number; yomi: THREE.Vector3; yomiYaw: number; facing: THREE.Vector3; right: THREE.Vector3 }

// Beibei kneels on the left half of the cushion, facing out into the room. Yomi sits up on
// the right half, a little in front and facing the room, so her right hand reaches the cheek.
function ownerSeat(cushion: { top: THREE.Vector3; yaw: number }): Seat {
    const facing = new THREE.Vector3(Math.sin(cushion.yaw), 0, Math.cos(cushion.yaw));
    const right = new THREE.Vector3(-facing.z, 0, facing.x);
    const owner = cushion.top.clone().addScaledVector(right, -0.32).addScaledVector(facing, -0.25);
    const yomi = cushion.top.clone().addScaledVector(right, 0.72).addScaledVector(facing, 0.5).setY(cushion.top.y - 0.03);
    const yomiFacing = facing.clone().addScaledVector(right, 0.08).normalize();
    return { owner, ownerYaw: cushion.yaw, yomi, yomiYaw: Math.atan2(yomiFacing.x, yomiFacing.z), facing, right };
}

// 07: in front of the two of them, a little to Yomi's side so both faces show
function ownerStop(seat: Seat) {
    const mid = seat.owner.clone().lerp(seat.yomi, 0.45).setY(1.75);
    const dir = seat.facing.clone().addScaledVector(seat.right, 0.42).normalize();
    const pos = mid.clone().addScaledVector(dir, 9.2).add(new THREE.Vector3(0, 1.1, 0));
    return {
        pos: pos.toArray() as [number, number, number],
        target: mid.toArray() as [number, number, number],
        shift: [-0.2, 0] as [number, number],
    };
}

/** Yomi's cheek, both sides, as two points (whisker pad → under the ear) with their normals. */
function cheekPath(side: number) {
    const head = buildGroups().find((g) => g.name === 'head')!.sdf;
    const hit = (y: number, z: number) => {
        let x = side * 0.9;
        for (let i = 0; i < 96; i++) {
            const d = head(x, y, z);
            if (d < 1e-4) break;
            x -= side * Math.max(d * 0.9, 1e-4);
        }
        const p = new THREE.Vector3(x, y, z), e = 0.002;
        const n = new THREE.Vector3(
            head(x + e, y, z) - head(x - e, y, z),
            head(x, y + e, z) - head(x, y - e, z),
            head(x, y, z + e) - head(x, y, z - e),
        ).normalize();
        return { p, n };
    };
    const a = hit(0.98, 0.22), b = hit(1.12, -0.02);
    return { p0: a.p, n0: a.n, p1: b.p, n1: b.n };
}
