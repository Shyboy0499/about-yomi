// ---------------------------------------------------------------------------
// Yomi, written as signed distance functions.
//
// Every part of the cat is a small analytic shape (ellipsoids, round cones,
// a cupped ear) and the parts are melted together with a smooth minimum.
// The same description also says how warm each spot is (Siamese colouring
// follows body temperature), how long the fur is, and where the nose leather
// and inner ears are. The mesher in the worker samples all of this.
//
// Units: Yomi lies on y = 0, faces +z and is about 2.4 units nose to rump.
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
    name: 'body' | 'head' | 'tail';
    parts: Part[];
    min: [number, number, number];
    max: [number, number, number];
    /** grid spacing at detail = 1 */
    cell: number;
    sdf: Fn;
    attributes: (x: number, y: number, z: number, out: Attributes) => void;
}

// --- small maths ------------------------------------------------------------

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, v: number) => {
    const t = clamp01((v - a) / (b - a));
    return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function smin(a: number, b: number, k: number) {
    if (k <= 0) return a < b ? a : b;
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return (a < b ? a : b) - h * h * k * 0.25;
}
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

function ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Fn {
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

function sphere(cx: number, cy: number, cz: number, r: number): Fn {
    return (x, y, z) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r;
}

type V3 = [number, number, number];

/** Inigo Quilez's exact round cone, plus `t` = 0..1 along its axis. */
function roundCone(a: V3, b: V3, r1: number, r2: number) {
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

const EAR = { base: [0.19, 1.165, 0.42] as V3, height: 0.37, r1: 0.155, r2: 0.024, flat: 2.0 };

function earFrame(side: number) {
    const roll = side * -0.43; // lean outwards
    const yaw = side * 0.42;   // opening turns slightly to the side
    const pitch = -0.14;       // tip leans back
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
const earHollow = roundCone([0, 0.07, 0.085], [0, EAR.height * 0.9, 0.03], EAR.r1 * 0.74, 0.012);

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
    neck: [0, 0.72, 0.36] as V3,
    /** eyeball centres and radius */
    eyes: [[-0.128, 1.0, 0.69], [0.128, 1.0, 0.69]] as V3[],
    eyeRadius: 0.071,
    nose: [0, 0.878, 0.8] as V3,
    /** tail turns around this point */
    tailRoot: [0.1, 0.2, -1.02] as V3,
};

// --- body --------------------------------------------------------------------

function bodyGroup(): Group {
    const legL = roundCone([-0.19, 0.3, 0.32], [-0.212, 0.085, 0.9], 0.125, 0.083);
    const legR = roundCone([0.19, 0.3, 0.32], [0.232, 0.085, 0.86], 0.125, 0.083);
    const parts: Part[] = [
        { name: 'torso', d: ellipsoid(0, 0.36, -0.32, 0.47, 0.4, 0.8), k: 0, warm: (_x, y) => 0.95 - 0.24 * smoothstep(0.36, 0.74, y), fur: 1 },
        { name: 'chest', d: ellipsoid(0, 0.42, 0.26, 0.39, 0.4, 0.36), k: 0.2, warm: 1, fur: 1.15 },
        { name: 'neck', d: ellipsoid(0, 0.62, 0.36, 0.27, 0.25, 0.24), k: 0.16, warm: 0.97, fur: 1.15 },
        { name: 'haunch-l', d: ellipsoid(-0.31, 0.3, -0.8, 0.25, 0.3, 0.38), k: 0.13, warm: 0.74, fur: 1 },
        { name: 'haunch-r', d: ellipsoid(0.31, 0.3, -0.8, 0.25, 0.3, 0.38), k: 0.13, warm: 0.74, fur: 1 },
        { name: 'hind-paw-l', d: ellipsoid(-0.4, 0.07, -0.46, 0.1, 0.07, 0.17), k: 0.08, warm: 0.1, fur: 0.5 },
        { name: 'hind-paw-r', d: ellipsoid(0.41, 0.07, -0.5, 0.1, 0.07, 0.17), k: 0.08, warm: 0.1, fur: 0.5 },
        { name: 'foreleg-l', d: legL.d, k: 0.08, warm: (x, y, z) => mix(0.72, 0.14, legL.t(x, y, z)), fur: (x, y, z) => mix(0.9, 0.55, legL.t(x, y, z)) },
        { name: 'foreleg-r', d: legR.d, k: 0.08, warm: (x, y, z) => mix(0.72, 0.14, legR.t(x, y, z)), fur: (x, y, z) => mix(0.9, 0.55, legR.t(x, y, z)) },
        { name: 'paw-l', d: ellipsoid(-0.215, 0.07, 0.99, 0.1, 0.072, 0.13), k: 0.05, warm: 0.07, fur: 0.45 },
        { name: 'paw-r', d: ellipsoid(0.236, 0.07, 0.95, 0.1, 0.072, 0.13), k: 0.05, warm: 0.07, fur: 0.45 },
    ];
    return finishGroup('body', parts, [-0.64, -0.03, -1.22], [0.64, 0.96, 1.16], 0.02, { floor: true });
}

// --- head --------------------------------------------------------------------

function headGroup(): Group {
    const earL = ear(-1), earR = ear(1);
    const [eyeL, eyeR] = LANDMARKS.eyes;
    const parts: Part[] = [
        { name: 'cranium', d: ellipsoid(0, 1.0, 0.46, 0.33, 0.29, 0.31), k: 0, warm: 0.74, fur: 0.72 },
        { name: 'cheek-l', d: ellipsoid(-0.155, 0.87, 0.575, 0.19, 0.155, 0.17), k: 0.1, warm: 0.86, fur: 0.85 },
        { name: 'cheek-r', d: ellipsoid(0.155, 0.87, 0.575, 0.19, 0.155, 0.17), k: 0.1, warm: 0.86, fur: 0.85 },
        { name: 'bridge', d: ellipsoid(0, 0.96, 0.71, 0.075, 0.07, 0.09), k: 0.08, warm: 0.5, fur: 0.4 },
        { name: 'muzzle', d: ellipsoid(0, 0.835, 0.725, 0.125, 0.088, 0.1), k: 0.07, warm: 0.4, fur: 0.35 },
        { name: 'pad-l', d: ellipsoid(-0.058, 0.828, 0.762, 0.07, 0.058, 0.06), k: 0.03, warm: 0.4, fur: 0.35 },
        { name: 'pad-r', d: ellipsoid(0.058, 0.828, 0.762, 0.07, 0.058, 0.06), k: 0.03, warm: 0.4, fur: 0.35 },
        { name: 'chin', d: ellipsoid(0, 0.765, 0.69, 0.075, 0.05, 0.07), k: 0.05, warm: 0.45, fur: 0.4 },
        { name: 'nose', d: ellipsoid(LANDMARKS.nose[0], LANDMARKS.nose[1], LANDMARKS.nose[2], 0.046, 0.032, 0.04), k: 0.04, warm: 0.2, fur: 0 },
        { name: 'neck-plug', d: ellipsoid(0, 0.72, 0.38, 0.23, 0.23, 0.21), k: 0.12, warm: 0.92, fur: 1.1 },
        { name: 'ear-l', d: earL.d, k: 0.06, warm: 0, fur: 0.45 },
        { name: 'ear-r', d: earR.d, k: 0.06, warm: 0, fur: 0.45 },
    ];
    const sockL = sphere(eyeL[0], eyeL[1], eyeL[2] + 0.004, LANDMARKS.eyeRadius + 0.006);
    const sockR = sphere(eyeR[0], eyeR[1], eyeR[2] + 0.004, LANDMARKS.eyeRadius + 0.006);

    // The Siamese mask: dark over the muzzle and round the eyes.
    const maskC = [0, 0.9, 0.78], maskR = [0.225, 0.215, 0.3];
    const mask = (x: number, y: number, z: number) => {
        const u = (x - maskC[0]) / maskR[0], v = (y - maskC[1]) / maskR[1], w = (z - maskC[2]) / maskR[2];
        return 1 - smoothstep(0.7, 1.22, Math.sqrt(u * u + v * v + w * w));
    };
    const noseC = LANDMARKS.nose;
    const group = finishGroup('head', parts, [-0.46, 0.45, 0.1], [0.46, 1.62, 0.92], 0.0115, {
        carve: (x, y, z, d) => smax(smax(d, -sockL(x, y, z), 0.025), -sockR(x, y, z), 0.025),
        extra: (x, y, z, out) => {
            const m = mask(x, y, z);
            out.warm = Math.min(out.warm, mix(out.warm, 0.03, m));
            const de = Math.min(
                Math.hypot(x - eyeL[0], y - eyeL[1], z - eyeL[2]),
                Math.hypot(x - eyeR[0], y - eyeR[1], z - eyeR[2]),
            );
            out.fur *= mix(0.12, 1, smoothstep(0.08, 0.14, de));
            // nose leather: the front of the little nose ellipsoid
            const dn = Math.hypot((x - noseC[0]) / 0.046, (y - noseC[1]) / 0.032, (z - noseC[2]) / 0.04);
            out.nose = (1 - smoothstep(1.12, 1.45, dn)) * smoothstep(noseC[2] - 0.01, noseC[2] + 0.025, z);
            out.fur *= 1 - out.nose;
            out.inner = Math.max(earL.inner(x, y, z), earR.inner(x, y, z));
            if (out.inner > 0) out.fur = mix(out.fur, 0.75, out.inner);
        },
    });
    return group;
}

// --- tail --------------------------------------------------------------------

function tailGroup(): Group {
    const pts: V3[] = [
        LANDMARKS.tailRoot,
        [0.3, 0.115, -1.22],
        [0.58, 0.078, -1.14],
        [0.77, 0.072, -0.8],
        [0.83, 0.07, -0.4],
        [0.78, 0.068, -0.06],
    ];
    const radii = [0.088, 0.083, 0.078, 0.074, 0.07, 0.063];
    const parts: Part[] = [];
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
        const seg = roundCone(pts[i], pts[i + 1], radii[i], radii[i + 1]);
        const s0 = i / n, s1 = (i + 1) / n;
        parts.push({
            name: `tail-${i}`,
            d: seg.d,
            k: 0.05,
            warm: (x, y, z) => mix(0.4, 0.0, Math.pow(mix(s0, s1, seg.t(x, y, z)), 0.8)),
            fur: 0.95,
        });
    }
    return finishGroup('tail', parts, [-0.02, -0.03, -1.36], [0.97, 0.33, 0.06], 0.016, { floor: true });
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
    return [bodyGroup(), headGroup(), tailGroup()];
}
