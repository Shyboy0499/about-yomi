import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/jetbrains-mono';
import './style.css';

import * as THREE from 'three';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import noiseGlsl from './shaders/noise.glsl?raw';
import YomiWorker from './world/cat/yomi.worker?worker';
import type { BuildResult } from './world/cat/yomi.worker';
import { pickQuality } from './core/quality';
import { createStage, type AOMode } from './core/stage';
import { buildRoom, onRug, WALL_Z } from './world/room';
import { buildPawTrail } from './world/paws';
import { buildShelter, placeShelter } from './world/shelter';
import { buildWall, type PhotoFrame } from './world/frames';
import { buildTV } from './world/tv';
import { Yomi } from './world/cat/yomi';
import { photos, TV_SEGMENT, MUSIC } from './content';
import { createMusic } from './audio/music';
import { buildAlbum } from './ui/album';

gsap.registerPlugin(ScrollTrigger, SplitText);
(THREE.ShaderChunk as unknown as Record<string, string>).yomi_noise = noiseGlsl;

const BASE = import.meta.env.BASE_URL;
const params = new URLSearchParams(location.search);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => Array.from(document.querySelectorAll(sel)) as T[];

const lightbox = buildAlbum(photos, BASE);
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
    document.documentElement.style.setProperty('--hero-photo', `url("${BASE}photos/yomi-01.jpg")`);
    loader.hide();
} else {
    boot().catch((err) => {
        console.error(err);
        document.documentElement.classList.add('no-webgl');
        document.documentElement.style.setProperty('--hero-photo', `url("${BASE}photos/yomi-01.jpg")`);
        loader.hide();
    });
}

async function boot() {
    const quality = pickQuality();
    const canvas = $<HTMLCanvasElement>('#gl');
    const stage = createStage(canvas, quality);
    stage.renderer.localClippingEnabled = true; // the scanner's wireframe is clipped to its band
    const { scene, camera } = stage;

    // 1. build Yomi in a worker while textures and fonts load
    loader.set(0.05, 'Sampling Yomi’s shapes…');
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

    loader.set(0.6, 'Stitching the surface…');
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
    fillStats(data, quality.shells, shelter.stats);

    // paw prints that lead from one chapter's subject to the next
    const trail = buildPawTrail([
        [[0.35, 0.8], [-0.4, 1.4], [-1.35, 1.25], [-1.95, 0.55]],          // hero → model: round to Yomi's side
        [],                                                                // model → colour: a close-up, no floor
        [[0.55, -0.55], [0.65, -1.6], [0.15, -2.7], [-0.25, -3.75]],       // colour → wall
        [[1.1, -3.7], [2.3, -2.6], [3.0, -1.2], [3.25, -0.1]],             // wall → TV
        [[3.1, 1.75], [2.2, 2.15], [1.2, 1.7], [0.55, 0.85]],              // TV → back to Yomi for the evening
    ], (x, z) => (onRug(x, z) ? room.rugTop + 0.004 : 0.004));
    scene.add(trail.group);

    loader.set(0.85, 'Compiling shaders…');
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

    // chapter headings write themselves in, word by word
    if (!reduceMotion) {
        for (const h of $$('.chapter h2, #album h2')) {
            const split = SplitText.create(h, { type: 'words', mask: 'words', wordsClass: 'w' });
            gsap.from(split.words, {
                yPercent: 110, rotate: 4, duration: 0.9, stagger: 0.06, ease: 'power3.out',
                scrollTrigger: { trigger: h, start: 'top 86%', toggleActions: 'play none none reverse' },
            });
        }
    }

    let covered = false;
    ScrollTrigger.create({ trigger: '#album', start: 'top top', end: 'max', onToggle: (s) => { covered = s.isActive; } });

    // section reveals
    for (const card of reduceMotion ? [] : $$('.card')) {
        gsap.from(card, { y: 50, autoAlpha: 0, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: card, start: 'top 88%', toggleActions: 'play none none reverse' } });
    }
    const navLinks = $$('[data-nav]');

    const stops = buildStops();
    let forced = params.has('stop') ? Number(params.get('stop')) : null;
    if (forced !== null) {
        Object.assign(window, { yomiStop: (n: number) => { forced = n; }, yomi }); // debug hooks for screenshots
        gsap.ticker.lagSmoothing(0); // keep animations in real time even in a slow software renderer
    }
    let T = forced ?? 0;
    const intro = { k: reduceMotion || params.has('nointro') ? 0 : 1 };

    // 4. pointer: gaze, hover and clicks
    const pointer = new THREE.Vector2(0, 0);
    const parallax = new THREE.Vector2(0, 0);
    let pointerInside = false;
    let pointerDirty = false;
    const raycaster = new THREE.Raycaster();
    const headWorld = new THREE.Vector3();
    const gazePlane = new THREE.Plane();
    const gazePoint = new THREE.Vector3();
    const frameMeshes = wall.frames.map((f) => f.mesh);
    const pickables: THREE.Object3D[] = [...yomi.hitTargets, ...frameMeshes, ...tv.hitTargets, ...shelter.hitTargets];

    type Hit = { kind: 'cat' | 'frame' | 'tv' | 'house' | 'toy'; frame?: PhotoFrame; uv?: THREE.Vector2; point: THREE.Vector3 } | null;
    const pick = (ndc: THREE.Vector2): Hit => {
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(pickables, false);
        const h = hits[0];
        if (!h) return null;
        if (yomi.hitTargets.includes(h.object as THREE.Mesh)) return { kind: 'cat', point: h.point };
        const fi = frameMeshes.indexOf(h.object as THREE.Mesh);
        if (fi >= 0) return { kind: 'frame', frame: wall.frames[fi], uv: h.uv, point: h.point };
        if (h.object === shelter.toy) return { kind: 'toy', point: h.point };
        if (shelter.hitTargets.includes(h.object)) return { kind: 'house', point: h.point };
        return { kind: 'tv', point: h.point };
    };
    const toNdc = (e: PointerEvent | MouseEvent, out: THREE.Vector2) => out.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);

    canvas.addEventListener('pointermove', (e) => { toNdc(e, pointer); pointerInside = true; pointerDirty = true; });
    canvas.addEventListener('pointerleave', () => { pointerInside = false; wall.setHover(null); canvas.classList.remove('pointer'); });
    canvas.addEventListener('click', (e) => {
        const ndc = toNdc(e, new THREE.Vector2());
        const hit = pick(ndc);
        if (!hit) return;
        if (hit.kind === 'cat') {
            pet(e.clientX, e.clientY, ndc.x);
        } else if (hit.kind === 'frame' && hit.frame) {
            lightbox.open(hit.frame.photo, null);
        } else if (hit.kind === 'tv') {
            nextChannel();
        } else if (hit.kind === 'toy') {
            batToy(ndc.x < 0 ? 1 : -1);
        } else if (hit.kind === 'house') {
            toggleLights();
        }
    });

    let pets = 0;
    const words = ['prrr', 'mrrp!', 'prrrrrr…', '♥', 'more, please', 'mrow?', 'prrt', '♥ ♥'];
    const petCount = $('#pet-count');
    const purrs = $('#purrs');
    function pet(x: number, y: number, side: number) {
        pets++;
        petCount.textContent = String(pets);
        yomi.pet(side > 0 ? 1 : -1);
        wakeUntil = Math.max(wakeUntil, elapsed + 2.5);
        const blep = pets % 3 === 0;
        if (blep) yomi.blep();
        if (pets % 5 === 0) yomi.wave();
        bubble(pets === 1 ? 'oh! hello' : blep ? 'blep' : words[(pets * 5) % words.length], x, y);
    }
    function bubble(text: string, x: number, y: number) {
        const el = document.createElement('span');
        el.className = 'purr';
        el.textContent = text;
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        purrs.append(el);
        gsap.fromTo(el, { y: 0, autoAlpha: 0, scale: 0.8 }, { y: -90, autoAlpha: 1, scale: 1, duration: 0.6, ease: 'back.out(2)' });
        gsap.to(el, { autoAlpha: 0, y: -130, delay: 0.9, duration: 0.6, onComplete: () => el.remove() });
    }

    // the house: fairy lights and the pom-pom
    const lightsButton = $<HTMLButtonElement>('#lights');
    const showLights = () => lightsButton.setAttribute('aria-pressed', String(shelter.lightsOn));
    const toggleLights = () => { shelter.setLights(!shelter.lightsOn); showLights(); };
    lightsButton.addEventListener('click', toggleLights);
    const batToy = (side = Math.random() < 0.5 ? -1 : 1) => {
        const push = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(side * 2.6);
        shelter.bat(push.add(new THREE.Vector3(0, 0.5, 0)));
    };
    $('#bat').addEventListener('click', () => batToy());

    const nowShowing = $('#now-showing');
    tv.onChannel = (n) => { nowShowing.textContent = photos[n].title; };
    const nextChannel = () => { tv.next(); gsap.delayedCall(0.5, () => yomi.tilt()); };

    // 5. controls in the cards
    const fur = $<HTMLInputElement>('#fur');
    const meshToggle = $<HTMLButtonElement>('#mesh-toggle');
    fur.addEventListener('input', () => {
        if (meshToggle.getAttribute('aria-pressed') === 'true') { meshToggle.setAttribute('aria-pressed', 'false'); yomi.showMesh(false); }
        yomi.setFur(Number(fur.value) / 100);
    });
    meshToggle.addEventListener('click', () => {
        const on = meshToggle.getAttribute('aria-pressed') !== 'true';
        meshToggle.setAttribute('aria-pressed', String(on));
        meshToggle.textContent = on ? 'Grow the fur back' : 'Show the mesh';
        yomi.showMesh(on);
        if (!on) yomi.setFur(Number(fur.value) / 100);
    });
    const cold = $<HTMLInputElement>('#cold');
    cold.addEventListener('input', () => {
        const v = Number(cold.value) / 100;
        cold.setAttribute('aria-valuetext', v < 0.33 ? 'Warm' : v > 0.66 ? 'Cold' : 'Mild');
        yomi.setCold(v);
    });
    yomi.setCold(0.5);
    $('#channel').addEventListener('click', nextChannel);
    const aoButtons = $$<HTMLButtonElement>('[data-ao]');
    for (const b of aoButtons) {
        b.addEventListener('click', () => {
            stage.setAO(b.dataset.ao as AOMode);
            for (const o of aoButtons) o.setAttribute('aria-pressed', String(o === b));
        });
    }

    // 6. intro
    loader.hide();
    const title = $$('.hero-title span');
    if (!reduceMotion) {
        gsap.from(title, { yPercent: 70, autoAlpha: 0, rotate: 6, duration: 1.2, stagger: 0.07, ease: 'power3.out', delay: 0.35 });
        gsap.from('.hero .lead, .hero .stack, .top', { y: 20, autoAlpha: 0, duration: 1, stagger: 0.08, ease: 'power2.out', delay: 0.7 });
        gsap.to(intro, { k: 0, duration: 2.8, ease: 'power3.inOut' });
        yomi.growFur(3.2);
        gsap.delayedCall(2.6, () => yomi.wave());
    } else {
        yomi.uniforms.uGrow.value = 1;
    }

    // 7. the loop
    const camPos = new THREE.Vector3(), camTarget = new THREE.Vector3();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), ta = new THREE.Vector3(), tb = new THREE.Vector3();
    const right = new THREE.Vector3(), up = new THREE.Vector3();
    const clock = new THREE.Clock();
    let elapsed = 0;
    let lastPick = 0;
    const wallIndex = ids.indexOf('wall'), tvIndex = ids.indexOf('tv');
    const modelIndex = ids.indexOf('model'), colourIndex = ids.indexOf('colour'), lightIndex = ids.indexOf('light');
    const ss = THREE.MathUtils.smoothstep;
    const tvScreen = new THREE.Vector3(), headScreen = new THREE.Vector3();
    let lastActive = 0;
    let evening = -1, darkness = -1, nightLights = false;
    let nextZ = 0;

    // 06: the hops from the rug to the house and back
    const homeIndex = ids.indexOf('home');
    const rugSpot = new THREE.Vector3(0, room.rugTop, 0);
    const floorAt = (x: number, z: number) => new THREE.Vector3(x, onRug(x, z) ? room.rugTop : 0, z);
    const heading = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, b.z - a.z);
    const spots = [rugSpot, floorAt(-1.15, -0.2), floorAt(-2.3, -0.35), shelter.mat, shelter.seat];
    const route = (pts: THREE.Vector3[], finalYaw: number) => pts.slice(1).map((to, i) => ({ to, yaw: i === pts.length - 2 ? finalYaw : heading(pts[i], to) }));
    const pathIn = route(spots, shelter.seatYaw);
    const pathOut = route([...spots].reverse(), 0.35);
    let yomiHome = false;
    let firstFrame = true;
    let hopping: gsap.core.Timeline | null = null;
    let nap = 0, alert = 0, wakeUntil = -1, nextSwipe = 0;
    const lampA = new THREE.Vector3(), lampB = new THREE.Vector3();
    const lampColA = new THREE.Color(), lampColB = new THREE.Color();
    const porchGlow = new THREE.Vector3(Math.sin(shelter.seatYaw), 0.3, Math.cos(shelter.seatYaw)).multiplyScalar(0.9);
    const toyScreen = new THREE.Vector3(), lastPointer = new THREE.Vector2();
    let hadPointer = false;

    const frame = () => {
        requestAnimationFrame(frame);
        const dt = Math.min(clock.getDelta(), forced !== null ? 1 / 4 : 1 / 20); // screenshots run in a slow software renderer
        elapsed += dt;
        if (covered) return;

        // where along the tour we are
        const target = forced ?? progress.reduce((s, p, i) => (i === 0 ? s : s + p), 0);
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
        const fov = THREE.MathUtils.lerp(list[i0].fov, list[i1].fov, e);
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
            camPos.addScaledVector(right, parallax.x * 0.18 + Math.sin(elapsed * 0.3) * 0.05);
            camPos.addScaledVector(up, parallax.y * 0.1 + Math.sin(elapsed * 0.23) * 0.03);
        }
        camera.position.copy(camPos);
        camera.lookAt(camTarget);
        if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
        stage.setShift(shiftX, shiftY);

        // which chapter is in charge
        const active = Math.round(T);
        navLinks.forEach((l) => l.classList.toggle('active', Number(l.dataset.nav) === active && active > 0));
        tv.setActive(Math.abs(T - tvIndex) < 0.75);

        // pointer: gaze always, hover checks at ~30 Hz
        if (pointerInside) {
            raycaster.setFromCamera(pointer, camera);
            yomi.root.localToWorld(headWorld.set(0, 1.05, 0.35));
            gazePlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(gazePoint).negate(), headWorld);
            if (raycaster.ray.intersectPlane(gazePlane, gazePoint)) yomi.lookAt(gazePoint);
            if (pointerDirty && elapsed - lastPick > 1 / 30) {
                pointerDirty = false;
                lastPick = elapsed;
                const hit = pick(pointer);
                canvas.classList.toggle('pointer', !!hit);
                wall.setHover(hit?.kind === 'frame' ? hit.frame! : null, hit?.uv);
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
        // 01: a scanner band passes up through Yomi while you read
        const scan = THREE.MathUtils.clamp((reading[modelIndex] - 0.2) / 0.6, 0, 1);
        yomi.setScan(Math.abs(T - modelIndex) < 0.45 && scan > 0 && scan < 1 ? -0.1 + scan * 1.85 : null);
        // 02: arrive in thermal view, then the real colours develop as you read on
        yomi.setThermal(ss(T, colourIndex - 0.7, colourIndex - 0.15) * (1 - ss(reading[colourIndex], 0.32, 0.62)));
        // 03 and 04: Yomi watches the wall, then the telly
        if (Math.abs(T - wallIndex) < 0.6) yomi.focus(wall.centre);
        else if (Math.abs(T - tvIndex) < 0.6) yomi.focus(tv.screen.getWorldPosition(tvScreen));
        else if (yomiHome && alert > 0.3) yomi.focus(shelter.toyPosition); // that pom-pom
        else yomi.focus(camera.position); // otherwise: big eyes, straight at you
        // 05: the afternoon turns to evening, the lamp comes on, Yomi gets sleepy
        // 06: then night falls, the fairy lights come on and Yomi hops home
        const dusk = ss(T, lightIndex - 0.7, lightIndex) * THREE.MathUtils.lerp(0.35, 1, ss(reading[lightIndex], 0.24, 0.7));
        const night = ss(T, homeIndex - 0.75, homeIndex - 0.1);
        if (Math.abs(dusk - evening) > 0.003 || Math.abs(night - darkness) > 0.003) {
            evening = dusk;
            darkness = night;
            room.setEvening(dusk, night);
            scene.environmentIntensity = THREE.MathUtils.lerp(0.38, 0.14, night);
            shelter.setNight(night);
            yomi.matchLights(room.sun, room.hemi, 1.15);
        }
        if (night > 0.5 !== nightLights) {
            nightLights = night > 0.5;
            shelter.setLights(nightLights);
            showLights();
        }

        const wantHome = T > homeIndex - 0.45;
        if (wantHome !== yomiHome && !hopping) {
            yomiHome = wantHome;
            if (firstFrame || reduceMotion) {
                yomi.root.position.copy(wantHome ? shelter.seat : rugSpot);
                yomi.root.rotation.y = wantHome ? shelter.seatYaw : 0.35;
            } else {
                const path = wantHome ? pathIn : pathOut;
                hopping = yomi.hop(path, (i) => {
                    if (wantHome && i === path.length - 1) shelter.bat(new THREE.Vector3(0.5, 0.8, 0)); // the landing shakes the toy
                });
                hopping.eventCallback('onComplete', () => { hopping = null; });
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
        yomi.setSleepy(Math.max(dusk, nap * 1.62) * (1 - alert * 0.9));
        if ((dusk > 0.6 || nap > 0.5) && alert < 0.3 && elapsed > nextZ && !reduceMotion) spawnZ();

        // the fur's one warm light: the floor lamp, then the porch lantern once Yomi is home
        const homeK = 1 - ss(yomi.root.position.distanceTo(shelter.seat), 0.4, 2.2);
        room.lamp.getWorldPosition(lampA);
        lampColA.copy(room.lamp.color).multiplyScalar(Math.max(0, room.lamp.intensity - 6) * 0.12);
        shelter.lantern.getWorldPosition(lampB).add(porchGlow); // the lantern, and the fairy lights' spill in front of the door
        lampColB.copy(shelter.lantern.color).multiplyScalar(shelter.lantern.intensity * 0.5);
        yomi.setLamp(lampA.lerp(lampB, homeK), lampColA.lerp(lampColB, homeK));
        trail.update(T);

        yomi.update(dt, elapsed);
        room.update(elapsed);
        wall.update(elapsed, Math.abs(T - wallIndex) < 1.6);
        tv.update(elapsed);
        shelter.update(dt, elapsed, camera, stage.size.height * quality.dpr);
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

    window.addEventListener('resize', () => stage.resize());
    frame();
}

interface Stop { pos: THREE.Vector3; target: THREE.Vector3; fov: number; shift: [number, number] }

function buildStops() {
    const desk: Record<string, { pos: [number, number, number]; target: [number, number, number]; shift: [number, number]; mobile?: number; phone?: [number, number, number] }> = {
        hero: { pos: [3.1, 2.0, 5.4], target: [0.15, 0.82, 0.1], shift: [0.17, 0.02] },
        model: { pos: [-2.7, 1.75, 3.5], target: [0, 0.8, 0], shift: [-0.17, 0], phone: [-2.2, 2.0, 4.0] },
        colour: { pos: [1.05, 1.32, 2.75], target: [0.1, 1.02, 0.25], shift: [0.18, 0] },
        wall: { pos: [0, 3.0, 3.0], target: [0, 3.0, WALL_Z], shift: [0, 0.06], mobile: 0.25 },
        tv: { pos: [-3.0, 2.4, 7.0], target: [1.1, 0.9, 0.45], shift: [0.12, 0] },
        light: { pos: [-5.4, 4.7, 7.4], target: [0.5, 0.45, -0.6], shift: [-0.16, 0] },
        home: { pos: [3.9, 3.03, 2.59], target: [-4.68, 1.65, -1.36], shift: [0.15, 0], mobile: 0.85, phone: [1.22, 2.75, 1.36] },
    };
    const order = ['hero', 'model', 'colour', 'wall', 'tv', 'light', 'home'];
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

function fillStats(data: BuildResult, shells: number, house: { shingles: number; bulbs: number }) {
    const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
    const values: Record<string, string> = {
        parts: String(data.stats.parts),
        samples: fmt(data.stats.samples),
        triangles: fmt(data.stats.triangles),
        shells: String(shells),
        shingles: String(house.shingles),
        bulbs: String(house.bulbs),
        ms: data.stats.ms >= 1000 ? `${(data.stats.ms / 1000).toFixed(1)} s` : `${data.stats.ms} ms`,
    };
    for (const el of document.querySelectorAll<HTMLElement>('[data-stat]')) {
        el.textContent = values[el.dataset.stat!] ?? el.textContent;
    }
}
