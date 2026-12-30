// ---------------------------------------------------------------------------
// Yomi's house: a little cottage in the corner by the curtain, built in code.
// Board walls with an arched door and a heart window, a roof of scalloped
// shingles (one InstancedMesh, one draw call), two black cat ears on the
// ridge, fairy lights strung on sagging curves, a porch lantern, a bowl of
// kibble, a doormat, and a pom-pom on a string that runs on verlet physics.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import gsap from 'gsap';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mulberry } from './room';
import { pawTexture } from './paws';

// house coordinates: the ground is y = 0 and the door faces +z
const PLINTH = 0.14;              // the house floor
const HW = 1.2, HD = 1.0;         // half width (x) and half depth (z) of the walls, outside
const WALL = 0.1;                 // wall thickness
const EAVE = 1.95, RIDGE = 3.05;  // tops of the side walls and of the gables
const DOOR = 0.68;                // half width of the door
const SPRING = PLINTH + 1.15;     // where the door's arch starts
const PORCH = 1.7;                // front edge of the porch
const SLOPE = Math.atan2(RIDGE - EAVE, HW);
const ROOF_LEN = Math.hypot(HW, RIDGE - EAVE) + 0.28; // ridge to eave, with the overhang
const ROOF_Z = 1.3;               // half length of the roof along the ridge
const ROOF_T = 0.07;              // roof board thickness

export interface Shelter {
    group: THREE.Group;
    /** where Yomi sits in the doorway (world), facing `seatYaw` */
    seat: THREE.Vector3;
    seatYaw: number;
    /** a spot on the doormat, the last landing before the porch (world) */
    mat: THREE.Vector3;
    lantern: THREE.PointLight;
    /** the house itself and the pom-pom, for clicks and hover */
    hitTargets: THREE.Object3D[];
    toy: THREE.Mesh;
    /** the pom-pom (world) and how fast it is swinging (units per second) */
    toyPosition: THREE.Vector3;
    toySpeed: number;
    /** a point on the string of fairy lights (world), for the switch that sits on it */
    lightsAt: THREE.Vector3;
    lightsOn: boolean;
    stats: { shingles: number; bulbs: number };
    /** 0 = day … 1 = night: the windows and lantern glow */
    setNight(v: number): void;
    /** the fairy lights come on (or go off) one bulb after another */
    setLights(on: boolean): void;
    /** give the pom-pom a push (world velocity, units per second) */
    bat(velocity: THREE.Vector3): void;
    update(dt: number, time: number, camera: THREE.PerspectiveCamera, pixelHeight: number): void;
}

export function buildShelter(): Shelter {
    const group = new THREE.Group();
    const hitTargets: THREE.Object3D[] = [];
    const rand = mulberry(11);

    const boards = boardTexture();
    const wallMat = new THREE.MeshStandardMaterial({ color: '#a9bfd1', map: boards, bumpMap: boards, bumpScale: 1.4, roughness: 0.85 });
    const black = new THREE.MeshPhysicalMaterial({ color: '#0e0d0c', roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.25 });
    const wood = new THREE.MeshStandardMaterial({ color: '#a2744c', roughness: 0.72 });
    const glass = new THREE.MeshStandardMaterial({ color: '#33414b', roughness: 0.15, emissive: '#ffb868', emissiveIntensity: 0.1 });
    const add = (mesh: THREE.Mesh, hit = false) => {
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
        if (hit) hitTargets.push(mesh);
        return mesh;
    };

    // --- floor and porch ---------------------------------------------------------
    const plinth = add(new THREE.Mesh(new RoundedBoxGeometry(HW * 2 + 0.16, PLINTH, PORCH + HD + 0.12, 2, 0.03), wood), true);
    plinth.position.set(0, PLINTH / 2, (PORCH - HD - 0.12) / 2);

    // --- walls ---------------------------------------------------------------------
    // the front gable, with the door's arch cut into its outline and a heart window
    const front = new THREE.Shape();
    front.moveTo(-HW, PLINTH);
    front.lineTo(-DOOR, PLINTH);
    front.lineTo(-DOOR, SPRING);
    front.absarc(0, SPRING, DOOR, Math.PI, 0, true);
    front.lineTo(DOOR, PLINTH);
    front.lineTo(HW, PLINTH);
    front.lineTo(HW, EAVE);
    front.lineTo(0, RIDGE);
    front.lineTo(-HW, EAVE);
    front.closePath();
    const heartY = RIDGE - 0.5;
    front.holes.push(heart(0, heartY, 0.3));
    const frontWall = add(new THREE.Mesh(new THREE.ExtrudeGeometry(front, { depth: WALL, bevelEnabled: false, curveSegments: 40 }), wallMat), true);
    frontWall.position.z = HD - WALL;

    const back = new THREE.Shape([
        new THREE.Vector2(-HW, PLINTH), new THREE.Vector2(HW, PLINTH), new THREE.Vector2(HW, EAVE),
        new THREE.Vector2(0, RIDGE), new THREE.Vector2(-HW, EAVE),
    ]);
    const backWall = add(new THREE.Mesh(new THREE.ExtrudeGeometry(back, { depth: WALL, bevelEnabled: false }), wallMat), true);
    backWall.position.z = -HD;

    // the side walls each have a round window
    const winY = PLINTH + 0.98, winR = 0.26;
    const sideShape = new THREE.Shape();
    sideShape.moveTo(-(HD - WALL), PLINTH);
    sideShape.lineTo(HD - WALL, PLINTH);
    sideShape.lineTo(HD - WALL, EAVE);
    sideShape.lineTo(-(HD - WALL), EAVE);
    sideShape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, winY, winR, 0, Math.PI * 2, false);
    sideShape.holes.push(hole);
    const sideGeo = new THREE.ExtrudeGeometry(sideShape, { depth: WALL, bevelEnabled: false, curveSegments: 32 });
    sideGeo.rotateY(Math.PI / 2);
    for (const s of [-1, 1]) {
        const w = add(new THREE.Mesh(sideGeo, wallMat), true);
        w.position.x = s > 0 ? HW - WALL : -HW;
        // window: a black ring, a cross and glass that glows at night
        const ring = add(new THREE.Mesh(new THREE.TorusGeometry(winR + 0.01, 0.035, 12, 48), black));
        ring.rotation.y = Math.PI / 2;
        ring.position.set(s * (HW + 0.005), winY, 0);
        const pane = add(new THREE.Mesh(new THREE.CircleGeometry(winR, 40), glass));
        pane.rotation.y = s * Math.PI / 2;
        pane.position.set(s * (HW - WALL / 2), winY, 0);
        for (const r of [0, Math.PI / 2]) {
            const bar = add(new THREE.Mesh(new THREE.BoxGeometry(0.025, winR * 2, 0.025), black));
            bar.rotation.x = r;
            bar.position.set(s * (HW - 0.02), winY, 0);
        }
    }

    // the inside: seen through the door, warm when the lights are on
    const insideMat = new THREE.MeshStandardMaterial({ color: '#7d5b45', roughness: 1, side: THREE.BackSide, emissive: '#ff9f55', emissiveIntensity: 0 });
    const inside = add(new THREE.Mesh(new THREE.BoxGeometry(HW * 2 - WALL * 2 - 0.02, EAVE - PLINTH - 0.01, HD * 2 - WALL * 2 - 0.02), insideMat));
    inside.position.y = (EAVE + PLINTH) / 2;
    inside.castShadow = false;
    const bed = add(new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.2, 0.9, 3, 0.09), new THREE.MeshStandardMaterial({ color: '#b7832f', roughness: 1 })));
    bed.position.set(0, PLINTH + 0.1, -0.4);

    // the door frame, the heart's glass and a name plate
    const frame = new THREE.Shape();
    const F = 0.085;
    frame.moveTo(-DOOR - F, PLINTH);
    frame.lineTo(-DOOR - F, SPRING);
    frame.absarc(0, SPRING, DOOR + F, Math.PI, 0, true);
    frame.lineTo(DOOR + F, PLINTH);
    frame.lineTo(DOOR, PLINTH);
    frame.lineTo(DOOR, SPRING);
    frame.absarc(0, SPRING, DOOR, 0, Math.PI, false);
    frame.lineTo(-DOOR, PLINTH);
    frame.closePath();
    const doorFrame = add(new THREE.Mesh(new THREE.ExtrudeGeometry(frame, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 40 }), black));
    doorFrame.position.z = HD;
    const heartGlass = add(new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(heart(0, heartY, 0.3).getPoints(24))), glass));
    heartGlass.position.z = HD - WALL / 2;
    const heartRim = add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(heart(0, heartY, 0.3).getPoints(24).slice(0, -1).map((p) => new THREE.Vector3(p.x, p.y, 0)), true), 64, 0.018, 6, true), black));
    heartRim.position.z = HD + 0.005;

    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.2), new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5, alphaTest: 0.5 }));
    plate.position.set(0, SPRING + DOOR + 0.23, HD + 0.008);
    plate.receiveShadow = true;
    group.add(plate);

    // --- roof ------------------------------------------------------------------------
    const roofMat = new THREE.MeshStandardMaterial({ color: '#2f3826', roughness: 0.9 });
    const ridgePoint = new THREE.Vector3(0, RIDGE, 0);
    const down = (s: number) => new THREE.Vector3(s * Math.cos(SLOPE), -Math.sin(SLOPE), 0);   // down the roof
    const out = (s: number) => new THREE.Vector3(s * Math.sin(SLOPE), Math.cos(SLOPE), 0);    // out of the roof
    for (const s of [-1, 1]) {
        const board = add(new THREE.Mesh(new THREE.BoxGeometry(ROOF_LEN + 0.04, ROOF_T, ROOF_Z * 2), roofMat), true);
        board.position.copy(ridgePoint).addScaledVector(down(s), ROOF_LEN / 2 - 0.02).addScaledVector(out(s), ROOF_T / 2);
        board.rotation.z = -s * SLOPE;
        // black barge boards along the gable edges, front and back
        for (const z of [-1, 1]) {
            const barge = add(new THREE.Mesh(new THREE.BoxGeometry(ROOF_LEN + 0.06, 0.14, 0.05), black));
            barge.position.copy(ridgePoint).addScaledVector(down(s), ROOF_LEN / 2 - 0.03).addScaledVector(out(s), 0.02);
            barge.position.z = z * (ROOF_Z + 0.025);
            barge.rotation.z = -s * SLOPE;
        }
    }

    // scalloped shingles: one shape, hundreds of copies, one draw call
    const SW = 0.2, SL = 0.22, STEP = 0.12, TH = 0.012, BEVEL = 0.003;
    const scale = new THREE.Shape();
    scale.moveTo(-SW / 2, SL - SW / 2);
    scale.lineTo(-SW / 2, 0);
    scale.absarc(0, 0, SW / 2, Math.PI, Math.PI * 2, false);
    scale.lineTo(SW / 2, SL - SW / 2);
    scale.closePath();
    const shingleGeo = new THREE.ExtrudeGeometry(scale, { depth: TH, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 1, curveSegments: 10 });
    shingleGeo.translate(0, -(SL - SW / 2), BEVEL); // pivot on the top edge, sitting on the roof
    const tilt = Math.atan((TH + BEVEL * 2) / STEP); // each row rests on the one below
    const placements: THREE.Matrix4[] = [];
    const colours: THREE.Color[] = [];
    const greens = ['#6f7d5a', '#66744f', '#77845f', '#5e6b4a'].map((c) => new THREE.Color(c));
    const basis = new THREE.Matrix4(), lean = new THREE.Matrix4().makeRotationX(-tilt), m = new THREE.Matrix4();
    for (const s of [-1, 1]) {
        const y = down(s).negate(), z = out(s), x = new THREE.Vector3().crossVectors(y, z);
        basis.makeBasis(x, y, z);
        let row = 0;
        for (let tip = ROOF_LEN - 0.02; tip - SL > -0.06; tip -= STEP, row++) {
            const top = tip - SL;
            for (let v = -ROOF_Z + 0.1 + (row % 2) * SW * 0.47; v <= ROOF_Z - 0.09; v += SW * 0.94) {
                const p = ridgePoint.clone().addScaledVector(down(s), Math.max(top, -0.02)).addScaledVector(out(s), ROOF_T);
                p.z = v;
                m.copy(basis).multiply(lean).setPosition(p);
                placements.push(m.clone());
                const c = greens[Math.floor(rand() * greens.length)].clone().multiplyScalar(0.92 + rand() * 0.16);
                colours.push(c);
            }
        }
    }
    const shingles = new THREE.InstancedMesh(shingleGeo, new THREE.MeshStandardMaterial({ roughness: 0.78 }), placements.length);
    placements.forEach((p, i) => { shingles.setMatrixAt(i, p); shingles.setColorAt(i, colours[i]); });
    shingles.castShadow = shingles.receiveShadow = true;
    group.add(shingles);

    // the ridge, and two black cat ears on top of it
    const ridge = add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, ROOF_Z * 2 + 0.08, 20), black));
    ridge.rotation.x = Math.PI / 2;
    ridge.position.set(0, RIDGE + ROOF_T + 0.04, 0);
    const earGeo = new THREE.ConeGeometry(0.15, 0.34, 4, 1);
    earGeo.rotateY(Math.PI / 4);
    earGeo.scale(1, 1, 0.45);
    for (const s of [-1, 1]) {
        const ear = add(new THREE.Mesh(earGeo, black));
        ear.position.set(s * 0.17, RIDGE + ROOF_T + 0.17, ROOF_Z - 0.32);
        ear.rotation.z = -s * 0.32;
    }

    // --- porch lantern -----------------------------------------------------------------
    const lantern = new THREE.PointLight('#ffc27a', 0, 5, 1.6);
    const lamp = new THREE.Group();
    lamp.position.set(DOOR + 0.3, SPRING + 0.18, HD);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.14), black);
    arm.position.set(0, 0.12, 0.07);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.07, 6), black);
    cap.position.set(0, 0.06, 0.14);
    const bulbGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.11, 6), new THREE.MeshStandardMaterial({ color: '#f1e4c8', emissive: '#ffcc80', emissiveIntensity: 0.2, roughness: 0.3 }));
    bulbGlass.position.set(0, -0.03, 0.14);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.025, 6), black);
    base.position.set(0, -0.095, 0.14);
    lantern.position.set(0, -0.03, 0.2);
    lamp.add(arm, cap, bulbGlass, base, lantern);
    for (const o of [arm, cap, base]) o.castShadow = true;
    group.add(lamp);

    // --- fairy lights ------------------------------------------------------------------
    // the string hangs from the barge boards and sags between its hooks
    const string: THREE.Vector3[] = [];
    const hook = (s: number, u: number) => {
        const p = ridgePoint.clone().addScaledVector(down(s), u * (ROOF_LEN - 0.1)).addScaledVector(out(s), -0.06);
        p.z = ROOF_Z + 0.07;
        return p;
    };
    const hooks = [hook(-1, 1), hook(-1, 2 / 3), hook(-1, 1 / 3), hook(1, 0), hook(1, 1 / 3), hook(1, 2 / 3), hook(1, 1)];
    for (let h = 0; h < hooks.length - 1; h++) {
        const a = hooks[h], b = hooks[h + 1];
        for (let k = 0; k < 16; k++) {
            const t = k / 16;
            const p = a.clone().lerp(b, t);
            p.y -= 4 * t * (1 - t) * 0.075; // the sag
            string.push(p);
        }
    }
    string.push(hooks[hooks.length - 1].clone());
    const wire = add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(string), 200, 0.005, 5), black));
    wire.userData.noAO = true;
    const stringCurve = new THREE.CatmullRomCurve3(string);
    const BULBS = 26;
    const bulbColours = ['#ffd9a0', '#ff9fb2', '#9fd3ff', '#ffbd5c'].map((c) => new THREE.Color(c));
    const bulbGeo = new THREE.SphereGeometry(0.03, 12, 8).scale(1, 1.35, 1).translate(0, -0.035, 0);
    const bulbs = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial(), BULBS);
    bulbs.userData.noAO = true;
    const bulbPos: THREE.Vector3[] = [];
    for (let i = 0; i < BULBS; i++) {
        const p = stringCurve.getPointAt((i + 0.5) / BULBS);
        bulbPos.push(p.clone().add(new THREE.Vector3(0, -0.035, 0)));
        bulbs.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
        bulbs.setColorAt(i, bulbColours[i % 4]);
    }
    group.add(bulbs);
    const glow = new Float32Array(BULBS); // 0 = off … 1 = on, animated bulb by bulb
    const haloGeo = new THREE.BufferGeometry().setFromPoints(bulbPos);
    const haloColour = new Float32Array(BULBS * 3);
    bulbPos.forEach((_, i) => bulbColours[i % 4].toArray(haloColour, i * 3));
    haloGeo.setAttribute('aColor', new THREE.BufferAttribute(haloColour, 3));
    const haloGlow = new THREE.BufferAttribute(new Float32Array(BULBS), 1);
    haloGlow.setUsage(THREE.DynamicDrawUsage);
    haloGeo.setAttribute('aGlow', haloGlow);
    const haloMat = new THREE.ShaderMaterial({
        uniforms: { uSize: { value: 100 } },
        vertexShader: /* glsl */ `
            uniform float uSize;
            attribute vec3 aColor;
            attribute float aGlow;
            varying vec3 vColor;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = uSize / -mv.z;
                vColor = aColor * aGlow;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                if (r > 1.0) discard;
                float a = exp(-r * r * 6.0) * (1.0 - r) + exp(-r * r * 60.0) * 0.6;
                gl_FragColor = vec4(vColor * a, 1.0);
            }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const halos = new THREE.Points(haloGeo, haloMat);
    halos.userData.noAO = true;
    halos.frustumCulled = false;
    group.add(halos);

    // --- the pom-pom on a string: verlet integration ------------------------------------
    const N = 10, SEG = 0.075, BALL = 0.1;
    const anchor = new THREE.Vector3(HW + 0.14, EAVE - (0.14 * Math.tan(SLOPE)) - 0.02, HD + 0.12);
    const pts = Array.from({ length: N }, (_, i) => anchor.clone().add(new THREE.Vector3(0, -i * SEG, 0)));
    const prev = pts.map((p) => p.clone());
    const rope = new RopeMesh(N, 0.0055, black);
    rope.mesh.userData.noAO = true;
    group.add(rope.mesh);
    const toy = new THREE.Mesh(pomPom(BALL), new THREE.MeshStandardMaterial({ color: '#e98d9b', roughness: 1 }));
    toy.castShadow = true;
    group.add(toy);
    const H = 1 / 120;
    let acc = 0;
    let speed = 0;
    const gravity = -9.8;
    const step = (time: number) => {
        const breeze = Math.sin(time * 0.7) * 0.02 + Math.sin(time * 1.9) * 0.01;
        for (let i = 1; i < N; i++) {
            const p = pts[i], q = prev[i];
            const vx = (p.x - q.x) * 0.993, vy = (p.y - q.y) * 0.993, vz = (p.z - q.z) * 0.993;
            q.copy(p);
            p.x += vx + breeze * H * H * 4;
            p.y += vy + gravity * H * H;
            p.z += vz;
        }
        for (let it = 0; it < 8; it++) {
            pts[0].copy(anchor);
            for (let i = 0; i < N - 1; i++) {
                const a = pts[i], b = pts[i + 1];
                const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
                const d = Math.hypot(dx, dy, dz) || 1e-6;
                const diff = (d - SEG) / d;
                if (i === 0) {
                    b.x -= dx * diff; b.y -= dy * diff; b.z -= dz * diff;
                } else {
                    a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; a.z += dz * diff * 0.5;
                    b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5; b.z -= dz * diff * 0.5;
                }
            }
            // keep the ball and the string out of the wall and the porch
            for (let i = 1; i < N; i++) {
                const r = i === N - 1 ? BALL : 0.01;
                const p = pts[i];
                if (p.x < HW + r && p.y < EAVE + r && Math.abs(p.z) < HD + r) p.x = HW + r;
                if (p.y < PLINTH + r && p.x < HW + 0.08 + r) p.y = PLINTH + r;
                if (p.y < r) p.y = r;
            }
        }
        const last = N - 1;
        speed = pts[last].distanceTo(prev[last]) / H;
    };
    const local = new THREE.Vector3();
    const toyWorld = new THREE.Vector3();
    const lightsWorld = new THREE.Vector3();
    const inv = new THREE.Quaternion();

    let lightsOn = false;
    const c = new THREE.Color(), off = new THREE.Color('#d9d1c4');
    let night = 0;
    let lightTween: gsap.core.Tween | null = null;

    const shelter: Shelter = {
        group,
        seat: new THREE.Vector3(0, PLINTH, HD + 0.14),
        seatYaw: 0,
        mat: new THREE.Vector3(0, 0.012, PORCH + 0.38),
        lantern,
        hitTargets: [...hitTargets, toy],
        toy,
        toyPosition: toyWorld,
        toySpeed: 0,
        lightsAt: lightsWorld,
        get lightsOn() { return lightsOn; },
        set lightsOn(v) { shelter.setLights(v); },
        stats: { shingles: placements.length, bulbs: BULBS },
        setNight(v) {
            night = v;
            lantern.intensity = v * 3.4;
            (bulbGlass.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + v * 2.4;
            glass.emissiveIntensity = 0.1 + v * 1.4;
            insideMat.emissiveIntensity = v * 0.32;
        },
        setLights(on) {
            if (on === lightsOn) return;
            lightsOn = on;
            lightTween?.kill();
            const from = Array.from(glow);
            const o = { t: 0 };
            // one bulb after another, from the left eave over the top to the right
            lightTween = gsap.to(o, {
                t: 1, duration: on ? 1.6 : 0.6, ease: 'none',
                onUpdate: () => {
                    for (let i = 0; i < BULBS; i++) {
                        const k = THREE.MathUtils.clamp((o.t * (BULBS + 6) - i) / 6, 0, 1);
                        glow[i] = THREE.MathUtils.lerp(from[i], on ? 1 : 0, k);
                    }
                },
            });
        },
        bat(velocity) {
            inv.copy(group.quaternion).invert();
            local.copy(velocity).applyQuaternion(inv);
            for (let i = 1; i < N; i++) {
                const w = (i / (N - 1)) ** 1.5;
                prev[i].addScaledVector(local, -w * H);
            }
        },
        update(dt, time, camera, pixelHeight) {
            // the pom-pom
            acc = Math.min(acc + dt, 0.1);
            while (acc >= H) { step(time); acc -= H; }
            rope.update(pts);
            toy.position.copy(pts[N - 1]);
            const d = pts[N - 1].clone().sub(pts[N - 2]);
            toy.rotation.z = Math.atan2(d.x, -d.y);
            toy.rotation.x = -Math.atan2(d.z, -d.y);
            shelter.toySpeed = speed;
            group.localToWorld(toyWorld.copy(toy.position));
            group.localToWorld(stringCurve.getPoint(0.2, lightsWorld));

            // the fairy lights glow steadily
            const g = haloGlow.array as Float32Array;
            for (let i = 0; i < BULBS; i++) {
                const on = glow[i];
                c.copy(off).multiplyScalar(0.55).lerp(bulbColours[i % 4], Math.min(1, on)).multiplyScalar(1 + on * 2.2);
                bulbs.setColorAt(i, c);
                g[i] = on * THREE.MathUtils.lerp(0.35, 1, night);
            }
            bulbs.instanceColor!.needsUpdate = true;
            haloGlow.needsUpdate = true;
            halos.visible = glow.some((v) => v > 0.01);
            haloMat.uniforms.uSize.value = (0.38 * pixelHeight) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
        },
    };
    shelter.setNight(0);

    // --- outside: a doormat and a bowl of kibble ----------------------------------------
    const mat = add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.012, 0.56), new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 1 })));
    mat.position.set(0, 0.006, PORCH + 0.38);
    mat.castShadow = false;

    const bowlProfile = [[0, 0], [0.15, 0], [0.17, 0.012], [0.21, 0.1], [0.215, 0.118], [0.2, 0.122], [0.17, 0.045], [0.0, 0.04]].map(([x, y]) => new THREE.Vector2(x, y));
    const bowl = add(new THREE.Mesh(new THREE.LatheGeometry(bowlProfile, 48), new THREE.MeshPhysicalMaterial({ color: '#a7c3da', roughness: 0.25, clearcoat: 1 })));
    bowl.position.set(-0.85, 0, PORCH + 0.42);
    const kibble = new THREE.InstancedMesh(new THREE.SphereGeometry(0.026, 8, 6).scale(1, 0.7, 1), new THREE.MeshStandardMaterial({ color: '#8a5a35', roughness: 0.8 }), 18);
    for (let i = 0; i < 18; i++) {
        const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.14;
        kibble.setMatrixAt(i, m.compose(
            new THREE.Vector3(bowl.position.x + Math.cos(a) * r, 0.06 + rand() * 0.025 - r * 0.1, bowl.position.z + Math.sin(a) * r),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, 0)),
            new THREE.Vector3(1, 1, 1),
        ));
    }
    kibble.castShadow = true;
    group.add(kibble);

    return shelter;
}

/** call after the group is placed: turn the house-space spots into world space */
export function placeShelter(s: Shelter, x: number, z: number, yaw: number) {
    s.group.position.set(x, 0, z);
    s.group.rotation.y = yaw;
    s.group.updateMatrixWorld(true);
    s.group.localToWorld(s.seat);
    s.group.localToWorld(s.mat);
    s.seatYaw = yaw;
}

// --- helpers ---------------------------------------------------------------------------

function heart(cx: number, cy: number, size: number) {
    const p = new THREE.Path();
    const s = size;
    p.moveTo(cx, cy - s * 0.5);
    p.bezierCurveTo(cx + s * 0.62, cy - s * 0.08, cx + s * 0.5, cy + s * 0.5, cx, cy + s * 0.24);
    p.bezierCurveTo(cx - s * 0.5, cy + s * 0.5, cx - s * 0.62, cy - s * 0.08, cx, cy - s * 0.5);
    return p;
}

/** painted boards: six to a texture, one texture per unit of wall */
function boardTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const rand = mulberry(3);
    const h = 256 / 6;
    for (let b = 0; b < 6; b++) {
        const y = b * h;
        const grad = g.createLinearGradient(0, y, 0, y + h);
        grad.addColorStop(0, '#f4f2ee');
        grad.addColorStop(0.85, '#e2ded8');
        grad.addColorStop(1, '#9d9890');
        g.fillStyle = grad;
        g.fillRect(0, y, 256, h);
        for (let k = 0; k < 18; k++) {
            g.fillStyle = `rgba(120,110,100,${0.03 + rand() * 0.04})`;
            g.fillRect(rand() * 256, y + 2 + rand() * (h - 6), 20 + rand() * 90, 1);
        }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

function plateTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 136;
    const g = c.getContext('2d')!;
    const r = 30;
    g.fillStyle = '#16120f';
    g.beginPath();
    g.roundRect(4, 4, 504, 128, r);
    g.fill();
    g.strokeStyle = 'rgba(243,234,217,0.55)';
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(16, 16, 480, 104, r - 12);
    g.stroke();
    g.fillStyle = '#f3ead9';
    g.font = 'italic 84px "Instrument Serif", Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('Yomi', 256, 74);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

function matTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#7a8763';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#efe6d6';
    g.lineWidth = 5;
    g.setLineDash([10, 7]);
    g.strokeRect(12, 12, 232, 104);
    const paw = pawTexture().image as HTMLCanvasElement;
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = 128;
    const tg = tmp.getContext('2d')!;
    tg.drawImage(paw, 0, 0);
    tg.globalCompositeOperation = 'source-in';
    tg.fillStyle = '#efe6d6';
    tg.fillRect(0, 0, 128, 128);
    g.drawImage(tmp, 128 - 40, 64 - 40, 80, 80);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

/** a ball of yarn fluff: a sphere with every vertex pushed in or out a little */
function pomPom(r: number) {
    const geo = new THREE.SphereGeometry(r, 48, 32);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        // the same position always gets the same push, so the seam stays closed
        const h = Math.abs(Math.sin(v.x * 412.7 + v.y * 289.3 + v.z * 157.9) * 43758.5453) % 1;
        v.multiplyScalar(0.9 + h * 0.22);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
}

/** a thin tube that follows a moving polyline, rebuilt in place every frame */
class RopeMesh {
    readonly mesh: THREE.Mesh;
    private readonly pos: THREE.BufferAttribute;
    private readonly nor: THREE.BufferAttribute;
    private readonly t = new THREE.Vector3();
    private readonly n = new THREE.Vector3();
    private readonly b = new THREE.Vector3();
    constructor(private readonly count: number, private readonly radius: number, material: THREE.Material, private readonly sides = 5) {
        const geo = new THREE.BufferGeometry();
        this.pos = new THREE.BufferAttribute(new Float32Array(count * sides * 3), 3);
        this.nor = new THREE.BufferAttribute(new Float32Array(count * sides * 3), 3);
        this.pos.setUsage(THREE.DynamicDrawUsage);
        this.nor.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', this.pos);
        geo.setAttribute('normal', this.nor);
        const index: number[] = [];
        for (let i = 0; i < count - 1; i++) {
            for (let k = 0; k < sides; k++) {
                const a = i * sides + k, b = i * sides + ((k + 1) % sides), c = a + sides, d = b + sides;
                index.push(a, c, b, b, c, d);
            }
        }
        geo.setIndex(index);
        this.mesh = new THREE.Mesh(geo, material);
        this.mesh.frustumCulled = false;
        this.mesh.castShadow = true;
    }
    update(points: THREE.Vector3[]) {
        const { t, n, b, sides, radius } = this;
        for (let i = 0; i < this.count; i++) {
            const a = points[Math.max(0, i - 1)], c = points[Math.min(this.count - 1, i + 1)];
            t.subVectors(c, a).normalize();
            n.set(1, 0, 0).cross(t);
            if (n.lengthSq() < 1e-6) n.set(0, 0, 1).cross(t);
            n.normalize();
            b.crossVectors(t, n);
            for (let k = 0; k < sides; k++) {
                const ang = (k / sides) * Math.PI * 2;
                const cx = Math.cos(ang), sx = Math.sin(ang);
                const nx = n.x * cx + b.x * sx, ny = n.y * cx + b.y * sx, nz = n.z * cx + b.z * sx;
                const j = i * sides + k;
                this.pos.setXYZ(j, points[i].x + nx * radius, points[i].y + ny * radius, points[i].z + nz * radius);
                this.nor.setXYZ(j, nx, ny, nz);
            }
        }
        this.pos.needsUpdate = true;
        this.nor.needsUpdate = true;
    }
}
