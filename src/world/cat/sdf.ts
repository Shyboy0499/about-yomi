// ---------------------------------------------------------------------------
// Yomi, written as signed distance functions.
//
// Every part of the cat is a small analytic shape (ellipsoids, round cones,
// a cupped ear) and the parts are melted together with a smooth minimum.
// The same description also says how warm each spot is (Siamese colouring
// follows body temperature), how long the fur is, and where the nose leather
// and inner ears are. The mesher in the worker samples all of this.
//
// Units: Yomi sits on y = 0, faces +z and is about 1.8 units to the ear tips.
// This file has no imports so it runs unchanged inside the Web Worker.
// ---------------------------------------------------------------------------

export type Fn = (x: number, y: number, z: number) => number;

export interface Part {
    name: string;
    d: Fn;
    /** blend radius used when this part is melted into the ones before it */
    k: number;
    /** 1 = warm core (cream), 0 = cold extremity (seal brown) */
    warm: number | Fn;
    /** fur length multiplier */
    fur: number | Fn;
}

export interface Attributes {
    warm: number;
    fur: number;
    nose: number;
    inner: number;
}

export interface Group {
    name: string;
    parts: Part[];
    min: [number, number, number];
    max: [number, number, number];
    /** grid spacing at detail = 1 */
    cell: number;
    sdf: Fn;
    attributes: (x: number, y: number, z: number, out: Attributes) => void;
}

// --- small maths ------------------------------------------------------------

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, v: number) => {
    const t = clamp01((v - a) / (b - a));
    return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function smin(a: number, b: number, k: number) {
    if (k <= 0) return a < b ? a : b;
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return (a < b ? a : b) - h * h * k * 0.25;
}
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

export function ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Fn {
    const ix = 1 / rx, iy = 1 / ry, iz = 1 / rz;
    const ix2 = ix * ix, iy2 = iy * iy, iz2 = iz * iz;
    const rmin = Math.min(rx, ry, rz);
    return (x, y, z) => {
        const px = x - cx, py = y - cy, pz = z - cz;
        const k0 = Math.sqrt(px * px * ix2 + py * py * iy2 + pz * pz * iz2);
        const k1 = Math.sqrt(px * px * ix2 * ix2 + py * py * iy2 * iy2 + pz * pz * iz2 * iz2);
        return k1 < 1e-9 ? -rmin : (k0 * (k0 - 1)) / k1;
    };
}

export function sphere(cx: number, cy: number, cz: number, r: number): Fn {
    return (x, y, z) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r;
}

export type V3 = [number, number, number];

/** Inigo Quilez's exact round cone, plus `t` = 0..1 along its axis. */
export function roundCone(a: V3, b: V3, r1: number, r2: number) {
    const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
    const l2 = bax * bax + bay * bay + baz * baz;
    const rr = r1 - r2;
    const a2 = l2 - rr * rr;
    const il2 = 1 / l2;
    const d: Fn = (x, y, z) => {
        const pax = x - a[0], pay = y - a[1], paz = z - a[2];
        const yy = pax * bax + pay * bay + paz * baz;
        const zz = yy - l2;
        const xvx = pax * l2 - bax * yy, xvy = pay * l2 - bay * yy, xvz = paz * l2 - baz * yy;
        const x2 = xvx * xvx + xvy * xvy + xvz * xvz;
        const y2 = yy * yy * l2;
        const z2 = zz * zz * l2;
        const k = Math.sign(rr) * rr * rr * x2;
        if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
        if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
        return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
    };
    const t: Fn = (x, y, z) => clamp01(((x - a[0]) * bax + (y - a[1]) * bay + (z - a[2]) * baz) * il2);
    return { d, t };
}

// --- the ears ----------------------------------------------------------------
// A flattened round cone with a hollow scooped out of the front. Built in a
// local frame (up = +y, opening = +z), then splayed, turned and tipped back.
// Kitten ears: short, wide at the base and soft at the tip.

const EAR = { base: [0.215, 1.325, 0.08] as V3, height: 0.31, r1: 0.152, r2: 0.044, flat: 1.8 };

function earFrame(side: number) {
    const roll = side * -0.44; // lean outwards
    const yaw = side * 0.36;   // opening turns slightly to the side
    const pitch = -0.12;       // tip leans back
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // R = Ry(yaw) * Rz(roll) * Rx(pitch); we need R^T to go world -> local.
    const Rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
    const Rx = [1, 0, 0, 0, cp, -sp, 0, sp, cp];
    const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
    const mul = (A: number[], B: number[]) => {
        const o = new Array(9).fill(0);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
        return o;
    };
    const R = mul(Ry, mul(Rz, Rx));
    const bx = side * EAR.base[0], by = EAR.base[1], bz = EAR.base[2];
    return (x: number, y: number, z: number, out: V3) => {
        const px = x - bx, py = y - by, pz = z - bz;
        out[0] = R[0] * px + R[3] * py + R[6] * pz;
        out[1] = R[1] * px + R[4] * py + R[7] * pz;
        out[2] = R[2] * px + R[5] * py + R[8] * pz;
    };
}

const earShell = roundCone([0, 0, 0], [0, EAR.height, 0], EAR.r1, EAR.r2);
const earHollow = roundCone([0, 0.06, 0.08], [0, EAR.height * 0.86, 0.03], EAR.r1 * 0.72, 0.024);

function ear(side: number) {
    const toLocal = earFrame(side);
    const q: V3 = [0, 0, 0];
    const parts = (x: number, y: number, z: number) => {
        toLocal(x, y, z, q);
        const zs = q[2] * EAR.flat;
        const shell = earShell.d(q[0], q[1], zs);
        const hollow = earHollow.d(q[0], q[1], zs);
        return { shell, hollow };
    };
    const d: Fn = (x, y, z) => {
        const { shell, hollow } = parts(x, y, z);
        return smax(shell, -hollow, 0.03) / EAR.flat;
    };
    /** 1 on the inside of the ear, 0 elsewhere */
    const inner: Fn = (x, y, z) => {
        const { shell, hollow } = parts(x, y, z);
        return shell < -0.004 ? 1 - smoothstep(0.0, 0.035, Math.abs(hollow)) : 0;
    };
    return { d, inner };
}

// --- landmarks shared with the renderer ---------------------------------------

export const LANDMARKS = {
    /** head turns around this point */
    neck: [0, 0.82, 0.04] as V3,
    /** eyeball centres and radius: big, round and wide apart */
    eyes: [[-0.16, 1.055, 0.345], [0.16, 1.055, 0.345]] as V3[],
    eyeRadius: 0.118,
    nose: [0, 0.962, 0.468] as V3,
    /** the waving front leg turns around this point */
    shoulder: [0.125, 0.5, 0.15] as V3,
    /** tail turns around this point */
    tailRoot: [-0.1, 0.14, -0.4] as V3,
};

// --- body: sitting up, round and compact ---------------------------------------

function bodyGroup(): Group {
    const leg = roundCone([-0.125, 0.52, 0.17], [-0.115, 0.075, 0.27], 0.09, 0.07);
    const back = (_x: number, y: number, z: number) => 0.93 - 0.2 * smoothstep(-0.02, -0.34, z) * smoothstep(0.25, 0.75, y);
    const parts: Part[] = [
        { name: 'base', d: ellipsoid(0, 0.3, -0.06, 0.44, 0.3, 0.41), k: 0, warm: back, fur: 1 },
        { name: 'torso', d: ellipsoid(0, 0.48, -0.04, 0.34, 0.33, 0.33), k: 0.18, warm: back, fur: 1 },
        { name: 'chest', d: ellipsoid(0, 0.57, 0.12, 0.26, 0.25, 0.22), k: 0.15, warm: 1, fur: 1.25 },
        { name: 'neck', d: ellipsoid(0, 0.78, 0.06, 0.22, 0.15, 0.2), k: 0.14, warm: 0.97, fur: 1.15 },
        { name: 'haunch-l', d: ellipsoid(-0.25, 0.26, -0.1, 0.2, 0.24, 0.3), k: 0.12, warm: 0.8, fur: 1 },
        { name: 'haunch-r', d: ellipsoid(0.25, 0.26, -0.1, 0.2, 0.24, 0.3), k: 0.12, warm: 0.8, fur: 1 },
        { name: 'hind-foot-l', d: ellipsoid(-0.28, 0.055, 0.17, 0.085, 0.055, 0.13), k: 0.07, warm: 0.14, fur: 0.5 },
        { name: 'hind-foot-r', d: ellipsoid(0.28, 0.055, 0.17, 0.085, 0.055, 0.13), k: 0.07, warm: 0.14, fur: 0.5 },
        { name: 'foreleg', d: leg.d, k: 0.07, warm: (x, y, z) => mix(0.78, 0.18, leg.t(x, y, z)), fur: (x, y, z) => mix(0.9, 0.55, leg.t(x, y, z)) },
        { name: 'paw', d: ellipsoid(-0.115, 0.05, 0.31, 0.08, 0.052, 0.095), k: 0.05, warm: 0.12, fur: 0.45 },
    ];
    return finishGroup('body', parts, [-0.52, -0.03, -0.52], [0.52, 0.98, 0.46], 0.016, { floor: true });
}

// --- the other front leg, separate so Yomi can wave it ---------------------------

function pawGroup(): Group {
    const leg = roundCone([0.125, 0.52, 0.17], [0.115, 0.075, 0.27], 0.09, 0.07);
    const parts: Part[] = [
        { name: 'wave-leg', d: leg.d, k: 0, warm: (x, y, z) => mix(0.78, 0.18, leg.t(x, y, z)), fur: (x, y, z) => mix(0.9, 0.55, leg.t(x, y, z)) },
        { name: 'wave-paw', d: ellipsoid(0.115, 0.05, 0.31, 0.08, 0.052, 0.095), k: 0.05, warm: 0.12, fur: 0.45 },
    ];
    // toe beans on the sole: one big pad and four little ones
    const beans: [number, number, number, number][] = [
        [0.115, 0.292, 0.034, 0.027],
        [0.072, 0.338, 0.015, 0.016], [0.101, 0.352, 0.015, 0.016], [0.129, 0.352, 0.015, 0.016], [0.158, 0.338, 0.015, 0.016],
    ];
    return finishGroup('paw', parts, [-0.0, -0.03, 0.04], [0.25, 0.64, 0.44], 0.011, {
        floor: true,
        extra: (x, y, z, out) => {
            if (y > 0.02) return;
            let b = 0;
            for (const [cx, cz, rx, rz] of beans) b = Math.max(b, 1 - smoothstep(0.75, 1.05, Math.hypot((x - cx) / rx, (z - cz) / rz)));
            out.inner = b * (1 - smoothstep(0.004, 0.02, y));
            out.fur *= 1 - out.inner;
        },
    });
}

// --- head: big, round and chubby-cheeked --------------------------------------

function headGroup(): Group {
    const earL = ear(-1), earR = ear(1);
    const [eyeL, eyeR] = LANDMARKS.eyes;
    const noseC = LANDMARKS.nose;
    const parts: Part[] = [
        { name: 'cranium', d: ellipsoid(0, 1.1, 0.1, 0.4, 0.355, 0.36), k: 0, warm: 0.8, fur: 0.68 },
        { name: 'cheek-l', d: ellipsoid(-0.19, 0.97, 0.25, 0.235, 0.185, 0.2), k: 0.12, warm: 0.9, fur: 0.85 },
        { name: 'cheek-r', d: ellipsoid(0.19, 0.97, 0.25, 0.235, 0.185, 0.2), k: 0.12, warm: 0.9, fur: 0.85 },
        { name: 'muzzle', d: ellipsoid(0, 0.925, 0.4, 0.115, 0.07, 0.08), k: 0.07, warm: 0.5, fur: 0.3 },
        { name: 'pad-l', d: ellipsoid(-0.052, 0.918, 0.43, 0.064, 0.05, 0.05), k: 0.03, warm: 0.5, fur: 0.3 },
        { name: 'pad-r', d: ellipsoid(0.052, 0.918, 0.43, 0.064, 0.05, 0.05), k: 0.03, warm: 0.5, fur: 0.3 },
        { name: 'chin', d: ellipsoid(0, 0.86, 0.39, 0.06, 0.04, 0.05), k: 0.05, warm: 0.55, fur: 0.35 },
        { name: 'nose', d: ellipsoid(noseC[0], noseC[1], noseC[2], 0.036, 0.024, 0.028), k: 0.03, warm: 0.3, fur: 0 },
        { name: 'neck-plug', d: ellipsoid(0, 0.82, 0.04, 0.24, 0.2, 0.22), k: 0.12, warm: 0.94, fur: 1.1 },
        { name: 'ear-l', d: earL.d, k: 0.06, warm: 0, fur: 0.45 },
        { name: 'ear-r', d: earR.d, k: 0.06, warm: 0, fur: 0.45 },
    ];
    const sockL = sphere(eyeL[0], eyeL[1], eyeL[2] + 0.004, LANDMARKS.eyeRadius + 0.006);
    const sockR = sphere(eyeR[0], eyeR[1], eyeR[2] + 0.004, LANDMARKS.eyeRadius + 0.006);

    // A kitten's mask: soft, centred on the nose, fading out round the eyes.
    const maskC = [0, 0.96, 0.47], maskR = [0.17, 0.135, 0.24];
    const mask = (x: number, y: number, z: number) => {
        const u = (x - maskC[0]) / maskR[0], v = (y - maskC[1]) / maskR[1], w = (z - maskC[2]) / maskR[2];
        return 1 - smoothstep(0.45, 1.2, Math.sqrt(u * u + v * v + w * w));
    };
    return finishGroup('head', parts, [-0.47, 0.58, -0.3], [0.47, 1.7, 0.56], 0.0115, {
        carve: (x, y, z, d) => smax(smax(d, -sockL(x, y, z), 0.025), -sockR(x, y, z), 0.025),
        extra: (x, y, z, out) => {
            const m = mask(x, y, z);
            out.warm = Math.min(out.warm, mix(out.warm, 0.18, m));
            const de = Math.min(
                Math.hypot(x - eyeL[0], y - eyeL[1], z - eyeL[2]),
                Math.hypot(x - eyeR[0], y - eyeR[1], z - eyeR[2]),
            );
            out.fur *= mix(0.12, 1, smoothstep(0.1, 0.16, de));
            // nose leather: the front of the little nose ellipsoid
            const dn = Math.hypot((x - noseC[0]) / 0.036, (y - noseC[1]) / 0.024, (z - noseC[2]) / 0.028);
            out.nose = (1 - smoothstep(1.15, 1.5, dn)) * smoothstep(noseC[2] - 0.012, noseC[2] + 0.02, z);
            out.fur *= 1 - out.nose;
            out.inner = Math.max(earL.inner(x, y, z), earR.inner(x, y, z));
            if (out.inner > 0) out.fur = mix(out.fur, 0.75, out.inner);
        },
    });
}

// --- tail: wrapped round the front paws ---------------------------------------

function tailGroup(): Group {
    const pts: V3[] = [
        LANDMARKS.tailRoot,
        [-0.33, 0.1, -0.38],
        [-0.47, 0.085, -0.15],
        [-0.45, 0.08, 0.1],
        [-0.33, 0.075, 0.3],
        [-0.15, 0.072, 0.41],
    ];
    const radii = [0.085, 0.08, 0.077, 0.074, 0.07, 0.062];
    const parts: Part[] = [];
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
        const seg = roundCone(pts[i], pts[i + 1], radii[i], radii[i + 1]);
        const s0 = i / n, s1 = (i + 1) / n;
        parts.push({
            name: `tail-${i}`,
            d: seg.d,
            k: 0.05,
            warm: (x, y, z) => mix(0.45, 0.0, Math.pow(mix(s0, s1, seg.t(x, y, z)), 0.8)),
            fur: 1.15,
        });
    }
    return finishGroup('tail', parts, [-0.6, -0.03, -0.52], [0.0, 0.26, 0.52], 0.015, { floor: true });
}

// --- assembling ----------------------------------------------------------------

interface Options {
    floor?: boolean;
    carve?: (x: number, y: number, z: number, d: number) => number;
    extra?: (x: number, y: number, z: number, out: Attributes) => void;
}

function finishGroup(name: Group['name'], parts: Part[], min: Group['min'], max: Group['max'], cell: number, opts: Options): Group {
    const n = parts.length;
    const ds = new Float64Array(n);
    const value = (v: number | Fn, x: number, y: number, z: number) => (typeof v === 'number' ? v : v(x, y, z));

    const sdf: Fn = (x, y, z) => {
        let d = parts[0].d(x, y, z);
        for (let i = 1; i < n; i++) d = smin(d, parts[i].d(x, y, z), parts[i].k);
        if (opts.carve) d = opts.carve(x, y, z, d);
        if (opts.floor) d = smax(d, -y, 0.035);
        return d;
    };

    // Attributes blend between nearby parts with soft weights, so the colour
    // flows across a joint the same way the surface does.
    const attributes = (x: number, y: number, z: number, out: Attributes) => {
        let dmin = Infinity;
        for (let i = 0; i < n; i++) {
            ds[i] = parts[i].d(x, y, z);
            if (ds[i] < dmin) dmin = ds[i];
        }
        let wsum = 0, warm = 0, fur = 0;
        for (let i = 0; i < n; i++) {
            const w = Math.exp(-Math.max(ds[i] - dmin, 0) / 0.035);
            wsum += w;
            warm += w * value(parts[i].warm, x, y, z);
            fur += w * value(parts[i].fur, x, y, z);
        }
        out.warm = warm / wsum;
        out.fur = fur / wsum;
        out.nose = 0;
        out.inner = 0;
        opts.extra?.(x, y, z, out);
    };

    return { name, parts, min, max, cell, sdf, attributes };
}

export function buildGroups(): Group[] {
    return [bodyGroup(), headGroup(), tailGroup(), pawGroup()];
}
