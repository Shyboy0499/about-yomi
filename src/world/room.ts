// ---------------------------------------------------------------------------
// Yomi's corner of the flat, rebuilt from the photos in code: the green
// spotted rug with its black scallops, the mustard cushion, the black turned
// floor lamp, a sheer curtain, the floor and walls. No model files.
// ---------------------------------------------------------------------------

import * as THREE from 'three';

export const WALL_Z = -4.4;

export interface Room {
    group: THREE.Group;
    sun: THREE.DirectionalLight;
    hemi: THREE.HemisphereLight;
    lamp: THREE.PointLight;
    /** the lamp's stand and shade, for the pointer */
    lampTargets: THREE.Object3D[];
    rugTop: number;
    /** the floor cushion: the middle of its top, and which way its long side faces */
    cushion: { top: THREE.Vector3; yaw: number };
    /** 0 = bright afternoon … 1 = dusk with the lamp on; then `night` 0 … 1 goes on into the night; `off` 0 … 1 switches the lamp off */
    setEvening(v: number, night?: number, off?: number): void;
    update(time: number): void;
}

export function buildRoom(quality: { shadowSize: number }): Room {
    const group = new THREE.Group();

    // floor and walls
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: '#bdb6ad', roughness: 0.82 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: '#ece6dd', roughness: 0.95 });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 16), wallMat);
    wall.position.set(0, 8, WALL_Z);
    wall.receiveShadow = true;
    group.add(wall);
    const side = new THREE.Mesh(new THREE.PlaneGeometry(40, 16), wallMat);
    side.position.set(-8.5, 8, WALL_Z + 20);
    side.rotation.y = Math.PI / 2;
    side.receiveShadow = true;
    group.add(side);
    const skirting = new THREE.Mesh(new THREE.BoxGeometry(40, 0.22, 0.05), new THREE.MeshStandardMaterial({ color: '#e3dcd2', roughness: 0.7 }));
    skirting.position.set(0, 0.11, WALL_Z + 0.025);
    skirting.receiveShadow = true;
    group.add(skirting);

    const rug = buildRug();
    group.add(rug.mesh);

    const cushion = buildCushion();
    cushion.position.set(-1.2, 0, -2.7);
    cushion.rotation.y = 0.45;
    group.add(cushion);

    const lamp = buildLamp();
    lamp.group.position.set(5.2, 0, -3.35);
    group.add(lamp.group);

    const curtain = buildCurtain();
    curtain.mesh.position.set(-5.6, 0, WALL_Z + 0.35);
    group.add(curtain.mesh);

    // light: daylight from the window on the left, sky and floor bounce
    const hemi = new THREE.HemisphereLight('#fff6ec', '#8c8175', 1.15);
    group.add(hemi);
    const sun = new THREE.DirectionalLight('#fff3e3', 2.6);
    sun.position.set(-5.5, 8.5, 4.5);
    sun.target.position.set(0, 0, -0.5);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.camera.left = -7.5;
    sun.shadow.camera.right = 7.5;
    sun.shadow.camera.top = 7.5;
    sun.shadow.camera.bottom = -7.5;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 25;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 5;
    group.add(sun, sun.target);

    // dusk: the window light warms and fades, the lamp takes over
    const day = { sun: sun.color.clone(), sunI: sun.intensity, sky: hemi.color.clone(), ground: hemi.groundColor.clone(), hemiI: hemi.intensity };
    const dusk = { sun: new THREE.Color('#ffa772'), sunI: 1.1, sky: new THREE.Color('#ddd0c6'), ground: new THREE.Color('#77665c'), hemiI: 0.86 };
    const dark = { sun: new THREE.Color('#8fa2d4'), sunI: 0.55, sky: new THREE.Color('#6e7b93'), ground: new THREE.Color('#3d342e'), hemiI: 0.5 };
    const shadeMat = lamp.shade.material as THREE.MeshStandardMaterial;
    const lerp = THREE.MathUtils.lerp;

    return {
        group, sun, hemi, lamp: lamp.bulb, lampTargets: [lamp.stand, lamp.shade], rugTop: rug.top,
        cushion: { top: new THREE.Vector3(cushion.position.x, 0.3, cushion.position.z), yaw: cushion.rotation.y },
        setEvening(v, n = 0, off = 0) {
            sun.color.copy(day.sun).lerp(dusk.sun, v).lerp(dark.sun, n);
            sun.intensity = lerp(lerp(day.sunI, dusk.sunI, v), dark.sunI, n) * (1 - 0.4 * off); // no lamp: only the last of the window light
            hemi.color.copy(day.sky).lerp(dusk.sky, v).lerp(dark.sky, n);
            hemi.groundColor.copy(day.ground).lerp(dusk.ground, v).lerp(dark.ground, n);
            hemi.intensity = lerp(lerp(day.hemiI, dusk.hemiI, v), dark.hemiI, n) * (1 - 0.25 * off);
            lamp.bulb.intensity = lerp(6, 16, v) * (1 - 0.94 * off);
            shadeMat.emissiveIntensity = lerp(0.55, 1.7, v) * (1 - 0.93 * off); // a switched-off shade is just paper
        },
        update(time) {
            curtain.update(time);
        },
    };
}

// --- rug ------------------------------------------------------------------------

const RUG_R = 2.55;
const rugRadius = (th: number) => RUG_R * (1 + 0.07 * Math.sin(2 * th + 0.6) + 0.04 * Math.sin(3 * th + 2.1) + 0.025 * Math.sin(5 * th + 0.3));
/** whether a floor point (x, z) is on the rug, with a little margin from its edge */
export const onRug = (x: number, z: number) => Math.hypot(x, z) < rugRadius(Math.atan2(-z, x)) - 0.08;

function buildRug() {
    const shape = new THREE.Shape();
    const n = 280;
    for (let i = 0; i <= n; i++) {
        const th = (i / n) * Math.PI * 2;
        const r = rugRadius(th);
        if (i === 0) shape.moveTo(Math.cos(th) * r, Math.sin(th) * r);
        else shape.lineTo(Math.cos(th) * r, Math.sin(th) * r);
    }
    const depth = 0.03;
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.02, bevelSegments: 3, curveSegments: 1 });
    geo.setAttribute('aRug', geo.attributes.uv.clone());
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0.012, 0);

    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.97 });
    const uniforms = {
        uR: { value: RUG_R },
        uGreen: { value: new THREE.Color('#4d5843') },
        uDot: { value: new THREE.Color('#d8d5c4') },
        uBlack: { value: new THREE.Color('#1a1816') },
        uCreamRug: { value: new THREE.Color('#e6dfcf') },
    };
    mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec2 aRug;\nvarying vec2 vRug;\nvarying float vTop;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRug = aRug;\nvTop = normal.y;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec2 vRug;
varying float vTop;
uniform float uR;
uniform vec3 uGreen, uDot, uBlack, uCreamRug;
float rh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 rugPattern(vec2 p) {
    float th = atan(p.y, p.x);
    float R = uR * (1.0 + 0.07 * sin(2.0 * th + 0.6) + 0.04 * sin(3.0 * th + 2.1) + 0.025 * sin(5.0 * th + 0.3));
    float rn = length(p) / R;
    float aa = fwidth(rn) * 1.5;
    // woven texture underneath everything
    float weave = rh(floor(p * 160.0)) * 0.5 + 0.5 * abs(sin(p.x * 320.0) * sin(p.y * 320.0));
    // the spotted green field (staggered rows of cream dots)
    vec2 g = p / 0.085;
    g.x += mod(floor(g.y), 2.0) * 0.5;
    vec2 cell = floor(g);
    vec2 f = fract(g) - 0.5 + (vec2(rh(cell), rh(cell + 9.1)) - 0.5) * 0.22;
    float r = 0.19 + 0.08 * rh(cell + 3.7);
    float dots = 1.0 - smoothstep(r - 0.06, r + 0.06, length(f * vec2(1.0, 1.25)));
    vec3 col = mix(uGreen * (0.82 + 0.3 * weave), uDot * (0.9 + 0.12 * weave), dots);
    // black band with scallops reaching into the cream ring
    float nS = 64.0;
    float s = fract(th / 6.2831853 * nS) - 0.5;
    float bump = 0.032 * sqrt(max(0.0, 1.0 - 4.0 * s * s));
    float band = smoothstep(0.758 - aa, 0.758 + aa, rn) * (1.0 - smoothstep(0.776 + bump - aa, 0.776 + bump + aa, rn));
    // cream herringbone ring
    float ring = smoothstep(0.776 + bump - aa, 0.776 + bump + aa, rn);
    float herring = abs(fract(th * R * 7.0 + abs(fract(rn * 22.0) - 0.5) * 1.6) - 0.5);
    vec3 cream = uCreamRug * (0.9 + 0.08 * smoothstep(0.1, 0.4, herring) + 0.05 * weave);
    col = mix(col, uBlack * (0.8 + 0.4 * weave), band);
    col = mix(col, cream, ring);
    col *= 1.0 - 0.18 * smoothstep(0.97, 1.0, rn);
    // the bound edge of the rug is plain cream
    return mix(uCreamRug * 0.86, col, smoothstep(0.6, 0.9, vTop));
}`)
            .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= rugPattern(vRug);');
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return { mesh, top: depth + 0.012 + 0.012 };
}

// --- cushion --------------------------------------------------------------------

function boucleNormalMap(size = 256) {
    // a field of tiny loops, turned into a normal map
    const h = new Float32Array(size * size);
    const rand = mulberry(11);
    for (let n = 0; n < 1400; n++) {
        const cx = rand() * size, cy = rand() * size, r = 2 + rand() * 4;
        for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
            const d = Math.hypot(x, y);
            const ring = Math.exp(-((d - r) ** 2) * 0.9);
            const px = (Math.floor(cx + x) + size) % size, py = (Math.floor(cy + y) + size) % size;
            h[py * size + px] += ring;
        }
    }
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const hx = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)];
        const hy = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
        const nx = -hx * 0.6, ny = -hy * 0.6, nz = 1;
        const l = Math.hypot(nx, ny, nz);
        const i = (y * size + x) * 4;
        data[i] = (nx / l * 0.5 + 0.5) * 255;
        data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
        data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
        data[i + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, size, size);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 5);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

function buildCushion() {
    const w = 2.1, d = 2.35, h = 0.42; // big enough to kneel on
    const geo = new THREE.BoxGeometry(1, 1, 1, 48, 6, 36);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) * 2, y = p.getY(i) * 2, z = p.getZ(i) * 2;
        const fx = Math.pow(1 - Math.pow(Math.abs(x), 5), 0.55);
        const fz = Math.pow(1 - Math.pow(Math.abs(z), 5), 0.55);
        const puff = fx * fz;
        const top = y > 0;
        const lift = top ? puff * (1 + 0.06 * Math.sin(x * 2.3 + 0.4) * Math.cos(z * 1.7)) : Math.pow(puff, 0.25) * 0.45;
        const yy = y * (h / 2) * lift;
        // edges pull in a touch, like a stuffed cover
        const pinch = 1 - 0.035 * (1 - Math.abs(y));
        p.setXYZ(i, x * (w / 2) * pinch, yy, z * (d / 2) * pinch);
    }
    geo.computeVertexNormals();
    geo.translate(0, (h / 2) * 0.45, 0);

    const mat = new THREE.MeshPhysicalMaterial({
        color: '#b7832f', roughness: 1, sheen: 1, sheenColor: new THREE.Color('#ffcf85'), sheenRoughness: 0.7,
        normalMap: boucleNormalMap(), normalScale: new THREE.Vector2(0.9, 0.9),
    });
    const group = new THREE.Group();
    const body = new THREE.Mesh(geo, mat);
    body.castShadow = body.receiveShadow = true;
    group.add(body);

    // the flange seam around the edge
    const path = new THREE.CurvePath<THREE.Vector3>();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 120; i++) {
        const t = (i / 120) * Math.PI * 2;
        const c = Math.cos(t), s = Math.sin(t);
        const x = Math.sign(c) * Math.pow(Math.abs(c), 0.3) * (w / 2) * 0.985;
        const z = Math.sign(s) * Math.pow(Math.abs(s), 0.3) * (d / 2) * 0.985;
        pts.push(new THREE.Vector3(x, (h / 2) * 0.45 * 0.97, z));
    }
    path.add(new THREE.CatmullRomCurve3(pts, true));
    const seam = new THREE.Mesh(new THREE.TubeGeometry(path.curves[0] as THREE.CatmullRomCurve3, 240, 0.028, 8, true), mat);
    seam.scale.set(1, 0.6, 1);
    seam.castShadow = true;
    group.add(seam);
    return group;
}

// --- lamp -------------------------------------------------------------------------

function buildLamp() {
    // a turned spindle: the profile is a row of beads, rotated on a lathe
    const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0), new THREE.Vector2(0.58, 0), new THREE.Vector2(0.6, 0.035), new THREE.Vector2(0.57, 0.075), new THREE.Vector2(0.4, 0.1), new THREE.Vector2(0.12, 0.12)];
    const y0 = 0.12, y1 = 3.6;
    for (let i = 0; i <= 260; i++) {
        const y = y0 + (i / 260) * (y1 - y0);
        const u = (y - y0) / (y1 - y0);
        const bigBulb = Math.exp(-(((u - 0.06) / 0.05) ** 2)) * 0.16;
        const period = 0.21 + 0.06 * Math.sin(u * 5.0);
        const bead = Math.pow(Math.abs(Math.sin((Math.PI * (y - y0)) / period)), 0.55);
        const r = 0.055 + 0.07 * bead * (0.75 + 0.25 * Math.sin(u * 13.0)) + bigBulb;
        pts.push(new THREE.Vector2(r, y));
    }
    pts.push(new THREE.Vector2(0.05, y1 + 0.02), new THREE.Vector2(0, y1 + 0.02));
    const mat = new THREE.MeshPhysicalMaterial({ color: '#0e0d0c', roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.25 });
    const stand = new THREE.Mesh(new THREE.LatheGeometry(pts, 64), mat);
    stand.castShadow = stand.receiveShadow = true;

    const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.78, 0.85, 64, 1, true),
        new THREE.MeshStandardMaterial({ color: '#f3ebdd', roughness: 1, side: THREE.DoubleSide, emissive: '#ffd9a0', emissiveIntensity: 0.55 }),
    );
    shade.position.y = y1 + 0.25;
    const bulb = new THREE.PointLight('#ffd49a', 6, 9, 1.6);
    bulb.position.y = y1 + 0.1;
    const group = new THREE.Group();
    group.add(stand, shade, bulb);
    return { group, stand, shade, bulb };
}

// --- curtain ----------------------------------------------------------------------

function buildCurtain() {
    const w = 3.4, h = 9;
    const geo = new THREE.PlaneGeometry(w, h, 90, 8);
    geo.translate(0, h / 2, 0);
    const base = (geo.attributes.position as THREE.BufferAttribute).array.slice() as Float32Array;
    const mat = new THREE.MeshStandardMaterial({ color: '#f7f4ee', roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.86 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.y = 0.18;
    mesh.receiveShadow = true;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const fold = (x: number, y: number, t: number) => 0.11 * Math.sin(x * 8.5) + 0.05 * Math.sin(x * 3.1 + 1.2) + 0.03 * Math.sin(x * 5 + t * 0.7) * (1 - y / h);
    const update = (t: number) => {
        for (let i = 0; i < pos.count; i++) {
            const x = base[i * 3], y = base[i * 3 + 1];
            pos.setZ(i, fold(x, y, t));
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
    };
    update(0);
    let last = -1;
    return {
        mesh,
        update(t: number) {
            if (t - last > 1 / 20) { update(t); last = t; }
        },
    };
}

export function mulberry(seed: number) {
    return () => {
        seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
