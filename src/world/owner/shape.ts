// ---------------------------------------------------------------------------
// Beibei, Yomi's human, as a little chibi figure: written as signed distance
// functions, the same way Yomi is, and as soft and round as a vinyl toy.
//
// Units are "toy metres": she kneels on the cushion (seiza), about 0.66 from
// the cushion to the top of her hair, and nearly half of that is head. The
// scene scales the whole figure up to the room's units.
//
// The face has hardly any shape of its own: a round head with full cheeks, a
// button nose and two small ears. Eyes, brows, mouth and blush are painted on
// in the shader (owner.ts), the way a toy's face is printed, so they stay crisp
// up close and can still blink and smile.
// The face group is written around the head's own origin (the middle of the
// head) so the head can turn; everything else is in model space.
// ---------------------------------------------------------------------------

import { ellipsoid, mix, roundCone, smax, smin, smoothstep, sphere, type Attributes, type Fn, type Group, type V3 } from '../cat/sdf';

/** Proportions, joints and landmarks. */
export const OWNER = {
    /** the head's origin in model space: the middle of the head */
    head: [0, 0.475, 0] as V3,
    /** the head turns about this point (head space), low in the neck */
    headPivot: [0, -0.15, -0.015] as V3,
    /** the upper body leans about this point */
    hips: [0, 0.11, -0.03] as V3,
    /** shoulder joints, model space */
    shoulders: [[-0.07, 0.286, -0.012], [0.07, 0.286, -0.012]] as V3[],
    upperArm: 0.114,
    forearm: 0.106,
    /** the middle of the palm, hand space */
    palm: [0, -0.006, 0.03] as V3,
};

/** Where the painted face goes, head space. Mirrored for the left (+x) side. */
export const FACE = {
    /** the right eye's centre (her right is -x), and its half width and half height */
    eye: { x: -0.05, y: -0.028, a: 0.03, b: 0.037 },
    nose: { y: -0.054 },
    mouth: { y: -0.087, w: 0.0135 },
    blush: { x: 0.08, y: -0.07, rx: 0.034, ry: 0.019 },
};

export const SCALE = 4.4; // room units per toy metre

interface Piece { d: Fn; k: number }

const blend = (pieces: Piece[]): Fn => (x, y, z) => {
    let d = pieces[0].d(x, y, z);
    for (let i = 1; i < pieces.length; i++) d = smin(d, pieces[i].d(x, y, z), pieces[i].k);
    return d;
};

/** An ellipsoid turned about y by `ay` (radians), then about z by `az`. */
function turned(c: V3, r: V3, ay: number, az = 0): Fn {
    const e = ellipsoid(0, 0, 0, r[0], r[1], r[2]);
    const cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
    return (x, y, z) => {
        const px = x - c[0], py = y - c[1], pz = z - c[2];
        const qx = px * cz + py * sz, qy = -px * sz + py * cz;
        return e(qx * cy - pz * sy, qy, qx * sy + pz * cy);
    };
}

/** A round cone squashed along z about its own middle: flat, like a lock of hair or a strap. */
function flatCone(a: V3, b: V3, r1: number, r2: number, squash: number): Fn {
    const zm = (a[2] + b[2]) / 2;
    const f = roundCone([a[0], a[1], zm + (a[2] - zm) * squash], [b[0], b[1], zm + (b[2] - zm) * squash], r1, r2).d;
    return (x, y, z) => f(x, y, zm + (z - zm) * squash) / squash;
}

/** A round cone flattened along the unit direction `n` about its own middle: a lock that lies against a surface. */
function flatAlong(a: V3, b: V3, r1: number, r2: number, n: V3, squash: number): Fn {
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const press = (p: V3, k: number): V3 => {
        const t = ((p[0] - m[0]) * n[0] + (p[1] - m[1]) * n[1] + (p[2] - m[2]) * n[2]) * (k - 1);
        return [p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t];
    };
    const f = roundCone(press(a, squash), press(b, squash), r1, r2).d; // the ends, in the stretched space
    return (x, y, z) => {
        const t = ((x - m[0]) * n[0] + (y - m[1]) * n[1] + (z - m[2]) * n[2]) * (squash - 1);
        return f(x + n[0] * t, y + n[1] * t, z + n[2] * t) / squash;
    };
}

/** The way out of a field at p. */
function outward(sdf: Fn, p: V3): V3 {
    const e = 0.0005;
    const g: V3 = [
        sdf(p[0] + e, p[1], p[2]) - sdf(p[0] - e, p[1], p[2]),
        sdf(p[0], p[1] + e, p[2]) - sdf(p[0], p[1] - e, p[2]),
        sdf(p[0], p[1], p[2] + e) - sdf(p[0], p[1], p[2] - e),
    ];
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
}

/** Move p along the field's gradient until it sits `gap` outside the surface. */
function standOff(sdf: Fn, p: V3, gap: number): V3 {
    const q: V3 = [p[0], p[1], p[2]];
    for (let i = 0; i < 24; i++) {
        const d = sdf(q[0], q[1], q[2]) - gap;
        if (Math.abs(d) < 1e-5) break;
        const g = outward(sdf, q);
        q[0] -= g[0] * d; q[1] -= g[1] * d; q[2] -= g[2] * d;
    }
    return q;
}

/** A chain of segments blended into one lock. */
function lockOf(segs: Fn[], k: number): Fn {
    return (x, y, z) => {
        let d = segs[0](x, y, z);
        for (let i = 1; i < segs.length; i++) d = smin(d, segs[i](x, y, z), k);
        return d;
    };
}

function finish(name: string, sdf: Fn, min: V3, max: V3, cell: number, partCount: number,
    paint?: (x: number, y: number, z: number, out: Attributes) => void): Group {
    return {
        name,
        parts: Array.from({ length: partCount }, (_, i) => ({ name: `${name}-${i}`, d: sdf, k: 0, warm: 0, fur: 0 })),
        min, max, cell, sdf,
        attributes: (x, y, z, out) => {
            out.warm = 0; out.fur = 0; out.nose = 0; out.inner = 0;
            paint?.(x, y, z, out);
        },
    };
}

/** March in from the front to the surface: its depth (z) at (x, y), or `miss`. */
function frontOf(sdf: Fn, x: number, y: number, from = 0.4, miss = 0) {
    let z = from;
    for (let i = 0; i < 160 && z > -from; i++) {
        const d = sdf(x, y, z);
        if (d < 1e-5) return z;
        z -= Math.max(d * 0.9, 1e-5);
    }
    return miss;
}

// --- the head: round, full in the cheeks, a button nose and small ears -------------------

const H = OWNER.head;
/** A head-space field, moved into model space. */
const inModel = (f: Fn): Fn => (x, y, z) => f(x - H[0], y - H[1], z - H[2]);

function earsField(): Fn {
    const l = turned([-0.13, -0.04, -0.004], [0.013, 0.024, 0.018], 0.35);
    const r = turned([0.13, -0.04, -0.004], [0.013, 0.024, 0.018], -0.35);
    return (x, y, z) => (x < 0 ? l(x, y, z) : r(x, y, z));
}

export function faceParts() {
    const pieces: Piece[] = [
        { d: ellipsoid(0, 0.012, -0.008, 0.136, 0.128, 0.13), k: 0 },              // cranium
        { d: ellipsoid(0, -0.04, 0.028, 0.112, 0.082, 0.1), k: 0.05 },              // the lower face
        { d: ellipsoid(-0.056, -0.056, 0.058, 0.056, 0.048, 0.058), k: 0.035 },     // cheeks
        { d: ellipsoid(0.056, -0.056, 0.058, 0.056, 0.048, 0.058), k: 0.035 },
        { d: ellipsoid(0, -0.088, 0.055, 0.04, 0.03, 0.042), k: 0.03 },             // chin
        { d: roundCone([0, -0.08, -0.022], [0, -0.21, -0.016], 0.029, 0.031).d, k: 0.03 }, // neck
    ];
    const base = blend(pieces);
    const nz = frontOf(base, 0, FACE.nose.y);
    const nose = ellipsoid(0, FACE.nose.y, nz - 0.002, 0.0062, 0.0046, 0.0042);
    const ears = earsField();
    const sdf: Fn = (x, y, z) => {
        let d = base(x, y, z);
        d = smin(d, nose(x, y, z), 0.006);
        if (Math.abs(x) > 0.09) d = smin(d, ears(x, y, z), 0.01);
        return d;
    };
    return { sdf, ears, partCount: pieces.length + 3 };
}

/** How far forward the face's surface is at (x, y), head space. */
export function faceFront(x: number, y: number) {
    return frontOf(faceParts().sdf, x, y);
}

function faceGroup(cell: number): Group {
    const { sdf, partCount } = faceParts();
    const hair = hairField();
    return finish('face', sdf, [-0.16, -0.215, -0.15], [0.16, 0.155, 0.15], cell, partCount, (x, y, z, out) => {
        // how close the hair comes: the face takes no shadow maps, so the soft shadow under the
        // fringe and the sidelocks is painted in from this
        out.fur = 1 - smoothstep(0.0, 0.032, hair(x + H[0], y + H[1], z + H[2]));
    });
}

// --- the body: a small torso and shoulders, kneeling legs ------------------------------------

function torsoPieces(): Piece[] {
    return [
        { d: ellipsoid(0, 0.232, -0.012, 0.068, 0.09, 0.055), k: 0 },                 // torso
        { d: ellipsoid(0, 0.262, 0.004, 0.062, 0.042, 0.05), k: 0.03 },               // chest
        { d: ellipsoid(0, 0.155, -0.02, 0.074, 0.06, 0.064), k: 0.04 },               // tummy and hips
    ];
}

function shoulderPieces(): Piece[] {
    return [
        { d: roundCone([0, 0.27, -0.016], [0, 0.345, -0.018], 0.0305, 0.0285).d, k: 0.025 }, // the bottom of the neck
        { d: ellipsoid(-0.062, 0.288, -0.012, 0.03, 0.02, 0.028), k: 0.03 },          // shoulders
        { d: ellipsoid(0.062, 0.288, -0.012, 0.03, 0.02, 0.028), k: 0.03 },
    ];
}

/** Sitting back on her heels: knees forward on the cushion, shins folded under. */
function legPieces(): Piece[] {
    const pieces: Piece[] = [{ d: ellipsoid(0, 0.095, -0.06, 0.085, 0.06, 0.07), k: 0 }]; // sitting on the heels
    for (const s of [-1, 1]) {
        pieces.push(
            { d: roundCone([s * 0.046, 0.1, -0.045], [s * 0.054, 0.062, 0.098], 0.048, 0.036).d, k: 0.03 }, // thigh
            { d: sphere(s * 0.055, 0.045, 0.108, 0.034), k: 0.02 },                                          // knee
            { d: roundCone([s * 0.055, 0.034, 0.105], [s * 0.047, 0.03, -0.075], 0.032, 0.024).d, k: 0.02 }, // shin
            { d: ellipsoid(s * 0.044, 0.04, -0.105, 0.024, 0.024, 0.04), k: 0.015 },                         // foot
        );
    }
    return pieces;
}

/** Neck, shoulders and torso: the part that leans. */
export function torsoField(): Fn {
    const b = blend([...torsoPieces(), ...shoulderPieces()]);
    return (x, y, z) => smax(b(x, y, z), 0.09 - y, 0.004);
}

/** The folded legs, which stay put on the cushion. */
export function legsField(): Fn {
    const b = blend(legPieces());
    return (x, y, z) => smax(b(x, y, z), -y + 0.002, 0.004);
}

function torsoGroup(cell: number): Group {
    return finish('torso', torsoField(), [-0.11, 0.085, -0.09], [0.11, 0.36, 0.07], cell, 6);
}

function legsGroup(cell: number): Group {
    return finish('legs', legsField(), [-0.12, -0.005, -0.16], [0.12, 0.16, 0.155], cell, 9);
}

// --- a pale blue mini dress: sweetheart bodice, ruffled straps, a ruffle at the hem --------------

/** The top edge of the bodice: two soft curves over the chest in front, straight behind. */
export function necklineY(x: number, z: number) {
    const ax = Math.abs(x);
    const sweet = 0.255 + 0.013 * Math.exp(-(((ax - 0.03) / 0.019) ** 2)) - 0.004 * Math.exp(-((x / 0.008) ** 2));
    return mix(0.272, sweet, smoothstep(-0.015, 0.02, z));
}

/** The straps: over each shoulder, from the front of the bodice to the back, ruffled. */
function strapField(): { d: Fn; ruffle: Fn } {
    const strap = (s: number) => {
        const a = roundCone([s * 0.04, 0.266, 0.046], [s * 0.052, 0.312, -0.008], 0.0048, 0.0048);
        const b = roundCone([s * 0.052, 0.312, -0.008], [s * 0.045, 0.27, -0.064], 0.0048, 0.0048);
        return (x: number, y: number, z: number) => {
            const da = a.d(x, y, z), db = b.d(x, y, z);
            const along = da < db ? a.t(x, y, z) * 0.071 : 0.071 + b.t(x, y, z) * 0.072;
            return Math.min(da, db) - 0.0018 * (0.5 + 0.5 * Math.sin(along * 600));
        };
    };
    // a frilled cap sleeve on each shoulder, tipped down at the outside
    const cap = (s: number) => {
        const c: V3 = [s * 0.071, 0.299, -0.01];
        const e = ellipsoid(0, 0, 0, 0.03, 0.0085, 0.031);
        const t = s * 0.5, ct = Math.cos(t), st = Math.sin(t);
        return (x: number, y: number, z: number) => {
            const px = x - c[0], py = y - c[1], pz = z - c[2];
            const qx = px * ct - py * st, qy = px * st + py * ct;
            const r = Math.hypot(qx / 0.03, pz / 0.031);
            return e(qx, qy, pz) + 0.0024 * Math.sin(Math.atan2(pz, qx) * 11) * smoothstep(0.45, 1, r);
        };
    };
    const parts = [strap(-1), strap(1)], caps = [cap(-1), cap(1)];
    return {
        d: (x, y, z) => (x < 0 ? parts[0](x, y, z) : parts[1](x, y, z)),
        ruffle: (x, y, z) => (x < 0 ? caps[0](x, y, z) : caps[1](x, y, z)),
    };
}

/** The bodice, close over the torso, with its straps; it runs on down inside the skirt. */
export function bodiceField(): Fn {
    const torso = blend(torsoPieces());
    const straps = strapField();
    return (x, y, z) => {
        let d = torso(x, y, z) - 0.0045;
        d = smax(d, y - necklineY(x, z), 0.003);
        if (y > 0.24) d = Math.min(d, straps.d(x, y, z), straps.ruffle(x, y, z));
        return smax(d, 0.12 - y, 0.004);
    };
}

/** How far out towards the hem, as a fraction (0 = the middle, 1 = the hem). */
const hemAt = (x: number, z: number) => Math.hypot(x / 0.175, (z + 0.015) / (z > -0.015 ? 0.19 : 0.178));

/** The skirt, over the folded legs and out over the cushion. */
export function skirtField(): Fn {
    const legs = blend(legPieces());
    const waist = ellipsoid(0, 0.162, -0.018, 0.083, 0.046, 0.073);
    const flare = ellipsoid(0, 0.035, -0.012, 0.17, 0.05, 0.185);
    return (x, y, z) => {
        let d = smin(legs(x, y, z) - 0.013, waist(x, y, z), 0.04);
        d = smin(d, flare(x, y, z), 0.06);
        const a = Math.atan2(x, z + 0.015);
        const hem = hemAt(x, z) - 1;
        const band = smoothstep(-0.2, -0.04, hem);
        d -= 0.0035 * band;                                                     // the ruffle stands out a little
        d += 0.0016 * Math.sin(a * 15) * smoothstep(0.17, 0.07, y) * (1 - band); // soft folds
        d += 0.0018 * Math.sin(a * 46) * band;                                    // the frill
        d = smax(d, hem * 0.13, 0.006);
        return smax(d, -y + 0.001, 0.003);
    };
}

function bodiceGroup(cell: number): Group {
    const straps = strapField();
    return finish('bodice', bodiceField(), [-0.115, 0.11, -0.09], [0.115, 0.325, 0.07], cell, 7, (x, y, z, out) => {
        // white: the straps and the cap sleeves
        out.fur = y > 0.24 ? 1 - smoothstep(0.0005, 0.002, Math.min(straps.d(x, y, z), straps.ruffle(x, y, z))) : 0;
    });
}

function skirtGroup(cell: number): Group {
    return finish('skirt', skirtField(), [-0.2, -0.005, -0.21], [0.2, 0.215, 0.2], cell, 12, (x, _y, z, out) => {
        // white: the ruffle at the hem
        out.fur = smoothstep(-0.088, -0.07, hemAt(x, z) - 1);
    });
}

// --- hair: long, straight and parted in the middle ---------------------------------------------

/**
 * The hairline, head space, by the angle round from the front (0) to the side (pi/2):
 * high at the parting, down over the temples to just above the ear, then straight down
 * behind it, where the hair is tucked.
 */
const HAIRLINE: [number, number][] = [[0, 0.08], [0.45, 0.068], [0.8, 0.036], [1.05, 0.012], [1.3, 0.001], [1.6, -0.003]];
const BEHIND_EAR = 1.8;
function hairlineY(a: number) {
    for (let i = 1; i < HAIRLINE.length; i++) {
        const [a1, h1] = HAIRLINE[i];
        if (a <= a1) {
            const [a0, h0] = HAIRLINE[i - 1];
            const t = (a - a0) / (a1 - a0);
            return h0 + (h1 - h0) * t * t * (3 - 2 * t);
        }
    }
    return HAIRLINE[HAIRLINE.length - 1][1];
}

/**
 * The locks that frame her face, head space: from under the cap at the temple they hang
 * almost straight down beside each cheek, in front of the ear, to just below the jaw,
 * where they turn in a little. Flat and broad, like a toy's sculpted sidelocks; pushed
 * out wherever they would sink into the cheek.
 */
function faceLockPath(face: Fn, s: number) {
    // a smooth arc that clears the cheek at its widest
    const guide: V3[] = [[0.09, 0.07, 0.088], [0.119, 0.023, 0.075], [0.133, -0.035, 0.06], [0.13, -0.09, 0.05], [0.12, -0.138, 0.05]];
    const r = [0.02, 0.022, 0.021, 0.017, 0.009];
    const p = guide.map((g, i): V3 => {
        const q: V3 = [s * g[0], g[1], g[2]];
        // the first point is tucked down against the skull, so the lock grows out from under the cap
        if (i === 0) return standOff(face, q, 0.004);
        const gap = r[i] * 0.42;
        return face(q[0], q[1], q[2]) < gap ? standOff(face, q, gap) : q;
    });
    return { p, r };
}

function faceLocks(face: Fn): Fn[] {
    return [-1, 1].map((s) => {
        const { p, r } = faceLockPath(face, s);
        // one way across for the whole lock, so it stays one smooth ribbon: out of the cheek beside it
        const n = outward(face, [s * 0.112, -0.05, 0.05]);
        const flat = Math.hypot(n[0], n[2]) || 1;
        const across: V3 = [n[0] / flat, 0, n[2] / flat];
        return lockOf([0, 1, 2, 3].map((i) => flatAlong(p[i], p[i + 1], r[i], r[i + 1], across, 1.7)), 0.008);
    });
}

/**
 * The long hair that comes forward over each shoulder, model space: two strands side by
 * side, the outer one a little shorter, both tapering to a point that turns in.
 */
function shoulderLocks(): Fn[] {
    return [-1, 1].map((s) => {
        const strand = (dx: number, scale: number, len: number) => {
            const p: V3[] = [[0.108, 0.455, -0.045], [0.103, 0.375, -0.012], [0.09, 0.305, 0.026], [0.079, 0.235, 0.044], [0.071, 0.19, 0.05], [0.064, 0.165, 0.053]]
                .map(([x, y, z], i) => [s * (x + dx * (0.4 + 0.6 * Math.min(1, i / 2)) - (i >= 4 ? 0.004 * (i - 3) : 0)), y + (1 - len) * Math.max(0, i - 2) * 0.05, z]);
            const r = [0.022, 0.022, 0.021, 0.018, 0.012, 0.005].map((v) => v * scale);
            return [0, 1, 2, 3, 4].map((i) => flatCone(p[i], p[i + 1], r[i], r[i + 1], 1.55));
        };
        const inner = lockOf(strand(-0.012, 1, 1), 0.012), outer = lockOf(strand(0.014, 0.94, 0.72), 0.012);
        return (x: number, y: number, z: number) => smin(inner(x, y, z), outer(x, y, z), 0.005);
    });
}

export function hairField(): Fn {
    // the cap and the hair down the back, head space: fuller on top and behind, close at the sides
    const capL = ellipsoid(-0.004, 0.027, -0.009, 0.152, 0.151, 0.154);
    const capR = ellipsoid(0.004, 0.027, -0.009, 0.152, 0.151, 0.154);
    const back = flatCone([0, -0.03, -0.068], [0, -0.27, -0.08], 0.132, 0.104, 1.5);
    const faceHead = faceParts().sdf;
    const framing = faceLocks(faceHead);
    const locks = shoulderLocks();
    const face = inModel(faceHead);
    const ears = earsField();
    const torso = torsoField(), bodice = bodiceField(), skirt = skirtField();
    const hull = [ellipsoid(0, 0.47, -0.01, 0.2, 0.22, 0.2), roundCone([0, 0.4, -0.06], [0, 0.18, -0.06], 0.17, 0.15).d];

    return (x, y, z) => {
        const bound = Math.min(hull[0](x, y, z), hull[1](x, y, z));
        if (bound > 0.012) return bound;
        const hx = x - H[0], hy = y - H[1], hz = z - H[2];
        // the cap and the back, cut open in front for the face and the ears
        let cap = smin(smin(capL(hx, hy, hz), capR(hx, hy, hz), 0.02), back(hx, hy, hz), 0.03);
        const round = Math.atan2(Math.abs(hx), hz);
        const open = Math.max(hy - hairlineY(round), Math.hypot(hx, hz) * (round - BEHIND_EAR));
        cap = smax(cap, -open, 0.02); // a thick, rounded edge, like a toy's sculpted hair
        // the parting: a soft groove down the middle, from the hairline back to the crown
        cap += 0.0032 * Math.exp(-((hx / 0.0055) ** 2)) * smoothstep(-0.045, -0.005, hz) * smoothstep(0.05, 0.085, hy);
        // the locks that frame the face grow out from under the cap at the temples
        const fl = framing[hx < 0 ? 0 : 1](hx, hy, hz);
        if (fl < 0.03) cap = smin(cap, fl, 0.01);
        if (Math.abs(hx) > 0.09) cap = smax(cap, -(ears(hx, hy, hz) - 0.004), 0.006);
        // the long locks over the shoulders, kept off the face and neck
        let lk = locks[x < 0 ? 0 : 1](x, y, z);
        if (lk < 0.02) lk = smax(lk, -(face(x, y, z) - 0.004), 0.008);
        // a full blend where the long locks leave the head; lower down they stay apart from the sidelocks
        let d = smin(cap, lk, 0.008 + 0.014 * smoothstep(-0.12, -0.04, hy));
        // lying on the shoulders and back, not through them
        if (y < 0.42 && d < 0.02) d = smax(d, -(Math.min(torso(x, y, z), bodice(x, y, z), skirt(x, y, z)) - 0.004), 0.008);
        return d;
    };
}

function hairGroup(cell: number): Group {
    return finish('hair', hairField(), [-0.19, 0.09, -0.2], [0.19, 0.655, 0.185], cell, 14);
}

// --- a hand: small and soft, fingers together ------------------------------------------------
// Hand space: the wrist at the origin, fingers along +z, the back of the hand up (+y),
// palm down. This is a left hand (its thumb, on -x, points in towards the body);
// mirror it for the right.

export function handParts() {
    const flatY = (f: Fn, s: number): Fn => (x, y, z) => f(x, y * s, z) / s;
    const pieces: Piece[] = [
        { d: flatY(roundCone([0, 0, -0.03], [0, -0.001, 0.01], 0.0165, 0.018).d, 1.2), k: 0 },  // wrist
        { d: ellipsoid(0, -0.003, 0.03, 0.0225, 0.012, 0.026), k: 0.013 },                      // palm
    ];
    // a toy's fingers: short, plump and close together, only just parted at the tips
    const xs = [-0.0138, -0.0046, 0.0046, 0.0138], lens = [0.017, 0.02, 0.019, 0.015];
    xs.forEach((fx, i) => {
        const a: V3 = [fx * 0.95, -0.002, 0.043];
        const b: V3 = [fx * 1.04, -0.006, 0.043 + lens[i]];
        pieces.push({ d: roundCone(a, b, 0.0066, 0.006).d, k: 0.006 });
    });
    pieces.push({ d: roundCone([-0.017, -0.004, 0.018], [-0.025, -0.007, 0.038], 0.0076, 0.0062).d, k: 0.011 }); // thumb, tucked in along the side
    return { sdf: blend(pieces), partCount: pieces.length };
}

function handGroup(cell: number): Group {
    const { sdf, partCount } = handParts();
    return finish('hand', sdf, [-0.045, -0.03, -0.035], [0.035, 0.022, 0.08], cell, partCount);
}

export function buildOwnerGroups(): Group[] {
    return [faceGroup(0.0032), torsoGroup(0.004), legsGroup(0.0055), bodiceGroup(0.0032), skirtGroup(0.0042), hairGroup(0.0035), handGroup(0.0019)];
}

/** Sphere-trace straight down onto a field: the height of its surface at (x, z), or null. */
export function surfaceBelow(sdf: Fn, x: number, z: number, from = 0.7): number | null {
    let y = from;
    for (let i = 0; i < 160 && y > -0.2; i++) {
        const d = sdf(x, y, z);
        if (d < 0.0003) return y;
        y -= Math.max(d * 0.8, 0.0004);
    }
    return null;
}
