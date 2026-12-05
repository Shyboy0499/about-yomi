// ---------------------------------------------------------------------------
// Yomi's human, written as signed distance functions, the same way Yomi is.
//
// Everything here is in metres, at real human proportions: a young woman
// kneeling on a cushion (seiza), about 0.98 m from the cushion to the crown.
// The scene scales the whole figure up to the room's units.
//
// The face is the careful part. A skull, a cheekbone and a jaw on each side,
// a nose from five shapes, lips swept along the curve of the teeth, and
// eyelids that are a thin shell around each eyeball with an almond cut out.
// The face group is written around the head's own origin (between the eyes,
// on the eye line) so the head can turn; the rest is in model space.
// ---------------------------------------------------------------------------

import { ellipsoid, roundCone, smax, smin, smoothstep, sphere, type Attributes, type Fn, type Group, type V3 } from '../cat/sdf';

/** Proportions, joints and landmarks, in metres. */
export const OWNER = {
    /** the head's origin in model space: between the eyes, on the eye line */
    head: [0, 0.858, 0.012] as V3,
    /** the head turns about this point (head space), low in the neck */
    headPivot: [0, -0.115, -0.03] as V3,
    /** the upper body leans about this point */
    hips: [0, 0.3, -0.04] as V3,
    /** shoulder joints, model space */
    shoulders: [[-0.162, 0.636, -0.048], [0.162, 0.636, -0.048]] as V3[],
    upperArm: 0.285,
    forearm: 0.235,
    /** eyes, head space */
    eyes: [[-0.032, 0, 0.0652], [0.032, 0, 0.0652]] as V3[],
    eyeRadius: 0.0122,
    /** each eye's frame: turned out a little, outer corner a little higher */
    eyeYaw: 0.1,
    eyeTilt: 0.07,
    /** the lid edges, as elevation angles in the eye's frame */
    lidUp: 0.45,
    lidDown: -0.55,
    /** the scalp, head space */
    scalp: { c: [0, 0.032, -0.012] as V3, r: [0.0725, 0.09, 0.098] as V3 },
    /** the middle of the palm, hand space */
    palm: [0, -0.013, 0.05] as V3,
};

export const SCALE = 3.8; // room units per metre

interface Piece { d: Fn; k: number }

const blend = (pieces: Piece[]): Fn => (x, y, z) => {
    let d = pieces[0].d(x, y, z);
    for (let i = 1; i < pieces.length; i++) d = smin(d, pieces[i].d(x, y, z), pieces[i].k);
    return d;
};

/** An ellipsoid turned about x by `ax` (radians), then about y by `ay`. */
function turned(c: V3, r: V3, ax: number, ay = 0): Fn {
    const e = ellipsoid(0, 0, 0, r[0], r[1], r[2]);
    const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay);
    return (x, y, z) => {
        let px = x - c[0], py = y - c[1], pz = z - c[2];
        const qx = px * cy - pz * sy, qz = px * sy + pz * cy;
        px = qx; pz = qz;
        const ry = py * cx + pz * sx, rz = -py * sx + pz * cx;
        return e(px, ry, rz);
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

// --- the eye frames ---------------------------------------------------------------

/** Rotate a head-space offset from eye `i`'s centre into that eye's frame. */
export function toEye(i: number, px: number, py: number, pz: number, out: number[]) {
    const s = i === 0 ? -1 : 1;
    const yaw = s * OWNER.eyeYaw, roll = s * OWNER.eyeTilt;
    // inverse of R = Ry(yaw) * Rz(roll)
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const x1 = px * cy - pz * sy, z1 = px * sy + pz * cy;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    out[0] = x1 * cr + py * sr;
    out[1] = -x1 * sr + py * cr;
    out[2] = z1;
    return out;
}

// --- the lips: swept along the curve of the teeth ----------------------------------------

const MOUTH_W = 0.021;
const mouthZ = (x: number) => 0.0962 - 22 * x * x;
const mouthY = (x: number) => -0.0525 + 0.0014 * (x / MOUTH_W) ** 2;

function lip(upper: boolean): Fn {
    return (x, y, z) => {
        const X = Math.max(-MOUTH_W, Math.min(MOUTH_W, x));
        const t = X / MOUTH_W, ax = Math.abs(X);
        const taper = Math.sqrt(Math.max(0, 1 - t * t));
        let h: number, b: number, zc: number;
        if (upper) {
            // a cupid's bow: two soft peaks either side of a small dip
            h = 0.006 * Math.pow(Math.max(0, 1 - t * t), 0.6)
                + 0.0008 * Math.exp(-(((ax - 0.0052) / 0.0028) ** 2))
                - 0.0006 * Math.exp(-((X / 0.002) ** 2));
            b = 0.0022 * taper + 0.0006;
            zc = mouthZ(X) - b * 0.55;
        } else {
            h = 0.0082 * Math.pow(Math.max(0, 1 - t * t), 0.75);
            b = 0.0027 * taper + 0.0006;
            zc = mouthZ(X) - 0.0018 - b * 0.5;
        }
        const a = h / 2 + 0.0004;
        const yc = upper ? mouthY(X) + h / 2 : mouthY(X) - h / 2;
        const e = Math.hypot((y - yc) / a, (z - zc) / b);
        const d = (e - 1) * Math.min(a, b);
        return smax(d, Math.abs(x) - MOUTH_W, 0.0012);
    };
}

// --- the neck, shared by the face (which turns) and the shoulders (which do not) ---------

/** The neck and the two muscles that run from behind the ears to the collarbones, in head space. */
function neckPieces(shrink: number): Piece[] {
    return [
        { d: roundCone([0, -0.055, -0.028], [0, -0.215, -0.032], 0.046 - shrink, 0.05 - shrink).d, k: 0.018 },
        { d: roundCone([-0.047, -0.05, -0.03], [-0.014, -0.212, 0.028], 0.0078 - shrink, 0.007 - shrink).d, k: 0.022 },
        { d: roundCone([0.047, -0.05, -0.03], [0.014, -0.212, 0.028], 0.0078 - shrink, 0.007 - shrink).d, k: 0.022 },
        { d: ellipsoid(0, -0.15, 0.017, 0.015, 0.03, 0.0115), k: 0.015 },              // throat
    ];
}
/** The same, moved into model space. */
const inModel = (p: Piece): Piece => {
    const [hx, hy, hz] = OWNER.head;
    return { d: (x, y, z) => p.d(x - hx, y - hy, z - hz), k: p.k };
};

// --- the face: skull, cheeks, jaw, nose, lips, lids, ears and neck -----------------------

export function faceParts() {
    const [eL, eR] = OWNER.eyes;
    const r = OWNER.eyeRadius;
    const pieces: Piece[] = [
        { d: ellipsoid(0, 0.032, -0.012, 0.0725, 0.09, 0.098), k: 0 },               // cranium
        { d: ellipsoid(0, 0.042, 0.028, 0.06, 0.058, 0.058), k: 0.03 },               // forehead
        { d: ellipsoid(0, -0.018, 0.032, 0.057, 0.05, 0.057), k: 0.03 },              // midface
        { d: ellipsoid(0, -0.05, 0.054, 0.032, 0.03, 0.0425), k: 0.022 },             // the curve of the teeth
        { d: ellipsoid(-0.047, -0.007, 0.05, 0.02, 0.014, 0.027), k: 0.02 },          // cheekbones
        { d: ellipsoid(0.047, -0.007, 0.05, 0.02, 0.014, 0.027), k: 0.02 },
        { d: ellipsoid(-0.033, -0.022, 0.062, 0.021, 0.019, 0.024), k: 0.02 },        // soft cheeks
        { d: ellipsoid(0.033, -0.022, 0.062, 0.021, 0.019, 0.024), k: 0.02 },
        // the jaw, from the angle under the ear to the chin
        { d: roundCone([-0.046, -0.053, -0.014], [-0.015, -0.079, 0.063], 0.0135, 0.011).d, k: 0.032 },
        { d: roundCone([0.046, -0.053, -0.014], [0.015, -0.079, 0.063], 0.0135, 0.011).d, k: 0.032 },
        { d: ellipsoid(0, -0.0775, 0.079, 0.0165, 0.0125, 0.0135), k: 0.015 },         // chin
        { d: ellipsoid(-0.036, -0.043, 0.046, 0.019, 0.022, 0.026), k: 0.026 },       // lower cheeks
        { d: ellipsoid(0.036, -0.043, 0.046, 0.019, 0.022, 0.026), k: 0.026 },
        { d: ellipsoid(-0.027, 0.019, 0.0745, 0.024, 0.009, 0.0095), k: 0.022 },       // brow bone, soft
        { d: ellipsoid(0.027, 0.019, 0.0745, 0.024, 0.009, 0.0095), k: 0.022 },
        // nose: bridge, tip, two wings and the columella
        { d: roundCone([0, 0.012, 0.0806], [0, -0.0195, 0.0995], 0.0046, 0.0058).d, k: 0.008 },
        { d: ellipsoid(0, -0.0238, 0.0996, 0.0076, 0.0068, 0.007), k: 0.005 },
        { d: ellipsoid(-0.0091, -0.0304, 0.0902, 0.0054, 0.0052, 0.0062), k: 0.0055 },
        { d: ellipsoid(0.0091, -0.0304, 0.0902, 0.0054, 0.0052, 0.0062), k: 0.0055 },
        { d: roundCone([0, -0.027, 0.101], [0, -0.0362, 0.0945], 0.0027, 0.0031).d, k: 0.004 },
        // philtrum ridges
        { d: roundCone([-0.0038, -0.0392, 0.0948], [-0.0052, -0.0468, 0.0962], 0.0013, 0.0015).d, k: 0.004 },
        { d: roundCone([0.0038, -0.0392, 0.0948], [0.0052, -0.0468, 0.0962], 0.0013, 0.0015).d, k: 0.004 },
        // ears, under the hair
        { d: turned([-0.0735, -0.016, -0.01], [0.0072, 0.029, 0.0165], 0.25, 0.25), k: 0.006 },
        { d: turned([0.0735, -0.016, -0.01], [0.0072, 0.029, 0.0165], 0.25, -0.25), k: 0.006 },
        ...neckPieces(0),
    ];
    const lidShells = [sphere(eL[0], eL[1], eL[2], r + 0.0017), sphere(eR[0], eR[1], eR[2], r + 0.0017)];
    const sockets = [
        ellipsoid(eL[0], 0.002, 0.079, 0.019, 0.0135, 0.016),
        ellipsoid(eR[0], 0.002, 0.079, 0.019, 0.0135, 0.016),
    ];
    // the soft roll of skin just under each lower lid
    const rolls = [0, 1].map((i) => {
        const e = OWNER.eyes[i], q = [0, 0, 0];
        return (x: number, y: number, z: number) => {
            toEye(i, x - e[0], y - e[1], z - e[2], q);
            const a = OWNER.lidDown - 0.2, R = r + 0.0029;
            return Math.hypot(q[0] / 0.0108, (q[1] - Math.sin(a) * R) / 0.0024, (q[2] - Math.cos(a) * R) / 0.003) * 0.0024 - 0.0024;
        };
    });
    const upperLip = lip(true), lowerLip = lip(false);
    const nostrils = [ellipsoid(-0.0051, -0.0342, 0.0963, 0.0026, 0.0015, 0.004), ellipsoid(0.0051, -0.0342, 0.0963, 0.0026, 0.0015, 0.004)];
    const sulcus = ellipsoid(0, -0.0668, 0.0935, 0.012, 0.003, 0.004);
    const conchas = [ellipsoid(-0.079, -0.019, -0.006, 0.0055, 0.0125, 0.0085), ellipsoid(0.079, -0.019, -0.006, 0.0055, 0.0125, 0.0085)];
    const base = blend(pieces);

    // the almond between the lids: a wedge between two planes through the eye's centre
    const nu = [0, Math.cos(OWNER.lidUp), -Math.sin(OWNER.lidUp)];
    const nl = [0, Math.cos(OWNER.lidDown), -Math.sin(OWNER.lidDown)];
    const q = [0, 0, 0];
    const opening = (i: number, x: number, y: number, z: number) => {
        const e = OWNER.eyes[i];
        toEye(i, x - e[0], y - e[1], z - e[2], q);
        const ball = Math.hypot(q[0], q[1], q[2]) - (r + 0.0042);
        const below = q[1] * nu[1] + q[2] * nu[2];
        const above = -(q[1] * nl[1] + q[2] * nl[2]);
        return Math.max(Math.max(ball, below), Math.max(above, -q[2] - 0.002));
    };

    // a cheap outer bound, so the far field is skipped
    const hull = [ellipsoid(0, 0.025, -0.005, 0.095, 0.12, 0.125), ellipsoid(0, -0.06, 0.04, 0.07, 0.068, 0.082), roundCone([0, -0.05, -0.03], [0, -0.22, -0.03], 0.07, 0.07).d];
    const sdf: Fn = (x, y, z) => {
        const h = Math.min(hull[0](x, y, z), hull[1](x, y, z), hull[2](x, y, z));
        if (h > 0.007) return h;
        let d = base(x, y, z);
        d = smax(d, -sockets[0](x, y, z), 0.01);
        d = smax(d, -sockets[1](x, y, z), 0.01);
        d = smin(d, lidShells[0](x, y, z), 0.0035);
        d = smin(d, lidShells[1](x, y, z), 0.0035);
        if (y < 0 && y > -0.03 && z > 0.05) d = smin(d, rolls[x < 0 ? 0 : 1](x, y, z), 0.0028);
        if (x < 0.03 && x > -0.03 && y < -0.034 && y > -0.075) {
            d = smin(d, upperLip(x, y, z), 0.0016);
            d = smin(d, lowerLip(x, y, z), 0.0016);
            d = smax(d, -sulcus(x, y, z), 0.005);
        }
        if (y < -0.027 && y > -0.043 && z > 0.086) {
            d = smax(d, -nostrils[0](x, y, z), 0.0016);
            d = smax(d, -nostrils[1](x, y, z), 0.0016);
        }
        if (Math.abs(x) > 0.065) d = smax(d, -conchas[x < 0 ? 0 : 1](x, y, z), 0.003);
        if (y > -0.02 && y < 0.02 && z > 0.05) d = smax(d, -opening(x < 0 ? 0 : 1, x, y, z), 0.0011);
        return d;
    };
    return { sdf, upperLip, lowerLip, partCount: pieces.length + 14 };
}

/** The hairline, as a height on the eye line's scale, around the head (0 = the front). */
const HAIRLINE: [number, number][] = [
    [0, 0.074], [0.35, 0.07], [0.7, 0.056], [1.0, 0.031], [1.2, 0.006], [1.32, -0.004],
    [1.42, 0.016], [1.72, 0.02], [1.95, -0.004], [2.2, -0.045], [2.6, -0.07], [Math.PI, -0.076],
];
export function hairlineAt(x: number, z: number) {
    const s = OWNER.scalp.c;
    const a = Math.abs(Math.atan2(x - s[0], z - s[2]));
    for (let i = 1; i < HAIRLINE.length; i++) {
        const [a1, h1] = HAIRLINE[i];
        if (a <= a1) {
            const [a0, h0] = HAIRLINE[i - 1];
            const t = (a - a0) / (a1 - a0);
            return h0 + (h1 - h0) * (t * t * (3 - 2 * t));
        }
    }
    return HAIRLINE[HAIRLINE.length - 1][1];
}

/** Brow centre line and half-thickness at s (0 = the inner end, 1 = the tail). */
export function browAt(s: number) {
    const y = 0.0175 + 0.009 * Math.sin(Math.min(s / 0.6, 1) * Math.PI / 2) - (s > 0.6 ? 0.0078 * Math.pow((s - 0.6) / 0.4, 1.3) : 0);
    const half = 0.003 * Math.pow(Math.max(0, 1 - s), 0.5) + 0.001;
    return { x: 0.0135 + s * 0.049, y, half };
}

function faceGroup(cell: number): Group {
    const { sdf, upperLip, lowerLip, partCount } = faceParts();
    const crease = [0, 0, 0];
    return finish('face', sdf, [-0.1, -0.172, -0.125], [0.1, 0.135, 0.125], cell, partCount, (x, y, z, out) => {
        // a little warmth: cheeks, the tip of the nose, the ears, the lids
        const cheek = (cx: number) => 1 - smoothstep(0.004, 0.024, Math.hypot(x - cx, (y + 0.022) * 1.25, (z - 0.075) * 0.6));
        const noseTip = 1 - smoothstep(0.002, 0.014, Math.hypot(x, y + 0.03, z - 0.105));
        const ear = smoothstep(0.066, 0.076, Math.abs(x)) * smoothstep(-0.06, -0.03, y);
        out.warm = Math.min(1, Math.max(cheek(-0.036), cheek(0.036)) * 0.85 + noseTip * 0.45 + ear * 0.5);
        // lips
        const dl = Math.min(upperLip(x, y, z), lowerLip(x, y, z));
        out.nose = (1 - smoothstep(0.0002, 0.0012, dl)) * (1 - 0.4 * smoothstep(0.35, 1, Math.abs(x) / MOUTH_W));
        // the line where the lips meet, deepest at the corners
        const ax0 = Math.abs(x) / MOUTH_W, xm = Math.min(Math.abs(x), MOUTH_W);
        const line = ax0 < 1.02 && z > mouthZ(xm) - 0.008
            ? (1 - smoothstep(0.0002, 0.0009 + 0.0004 * ax0, Math.abs(y - mouthY(xm)))) * (1 - smoothstep(0.82, 1.02, ax0)) * (0.45 + 0.35 * ax0 * ax0)
            : 0;
        // hair colour on the scalp, so no gap between strands ever shows skin
        const hl = hairlineAt(x, z);
        const scalp = smoothstep(hl - 0.002, hl + 0.006, y) * smoothstep(-0.1, -0.09, y);
        // brows, painted soft; strands are drawn on top
        let brow = 0;
        const ax = Math.abs(x);
        if (z > 0.06 && ax > 0.01 && ax < 0.066 && y > 0.008 && y < 0.035) {
            const s = (ax - 0.0135) / 0.049;
            const b = browAt(Math.max(0, Math.min(1, s)));
            brow = (1 - smoothstep(b.half * 0.7, b.half + 0.0012, Math.abs(y - b.y))) * smoothstep(-0.12, 0.05, s) * (1 - smoothstep(0.95, 1.08, s)) * 0.85;
        }
        out.fur = Math.max(scalp, brow);
        // a small mole under the left eye
        out.inner = 1 - smoothstep(0.0007, 0.0013, Math.hypot(x - 0.041, y + 0.0245, (z - 0.08) * 0.3));
        // the mouth line and the eyelid creases share the channel, as negative numbers: none of them overlap
        if (line > 0.001) out.inner = -line;
        if (y > -0.005 && y < 0.02 && z > 0.06 && ax > 0.012 && ax < 0.052) {
            const i = x < 0 ? 0 : 1, e = OWNER.eyes[i];
            toEye(i, x - e[0], y - e[1], z - e[2], crease);
            const el = Math.atan2(crease[1], crease[2]), az = Math.atan2(crease[0], crease[2]);
            const c = (1 - smoothstep(0.012, 0.05, Math.abs(el - (OWNER.lidUp + 0.2 + 0.08 * az * az)))) * (1 - smoothstep(0.55, 0.95, Math.abs(az + (i === 0 ? 0.08 : -0.08))));
            if (c > 0.001) out.inner = -0.4 * c;
        }
    });
}

// --- shoulders, collarbones and the upper chest -----------------------------------------

function torsoPieces(): Piece[] {
    return [
        { d: ellipsoid(0, 0.52, -0.035, 0.13, 0.15, 0.1), k: 0 },                                           // ribcage
        { d: ellipsoid(0, 0.585, -0.008, 0.118, 0.06, 0.075), k: 0.03 },                                    // upper chest
        { d: ellipsoid(-0.05, 0.5, 0.045, 0.05, 0.045, 0.04), k: 0.03 },                                    // bust
        { d: ellipsoid(0.05, 0.5, 0.045, 0.05, 0.045, 0.04), k: 0.03 },
        { d: ellipsoid(0, 0.38, -0.035, 0.112, 0.09, 0.088), k: 0.05 },                                     // waist
    ];
}

function shoulderPieces(): Piece[] {
    return [
        ...neckPieces(0.0007).map(inModel),
        { d: roundCone([0, 0.6, -0.03], [0, 0.66, -0.03], 0.054, 0.052).d, k: 0.03 },                       // where the neck meets the chest
        { d: roundCone([-0.035, 0.7, -0.05], [-0.15, 0.664, -0.05], 0.03, 0.025).d, k: 0.03 },              // trapezius
        { d: roundCone([0.035, 0.7, -0.05], [0.15, 0.664, -0.05], 0.03, 0.025).d, k: 0.03 },
        { d: ellipsoid(-0.163, 0.642, -0.046, 0.038, 0.034, 0.043), k: 0.026 },                              // shoulder caps
        { d: ellipsoid(0.163, 0.642, -0.046, 0.038, 0.034, 0.043), k: 0.026 },
        { d: roundCone([-0.012, 0.646, 0.036], [-0.148, 0.668, -0.03], 0.0062, 0.0072).d, k: 0.011 },       // collarbones
        { d: roundCone([0.012, 0.646, 0.036], [0.148, 0.668, -0.03], 0.0062, 0.0072).d, k: 0.011 },
    ];
}

export function bodyField(): Fn {
    const b = blend([...torsoPieces(), ...shoulderPieces()]);
    const notch = ellipsoid(0, 0.652, 0.044, 0.011, 0.009, 0.008);
    return (x, y, z) => smax(b(x, y, z), -notch(x, y, z), 0.01);
}

function bodyGroup(cell: number): Group {
    return finish('body', bodyField(), [-0.215, 0.53, -0.16], [0.215, 0.722, 0.12], cell, 16);
}

// --- a pale blue satin camisole ---------------------------------------------------------

export const NECKLINE = 0.566;
export function topField(): Fn {
    const torso = blend(torsoPieces());
    // satin falls from the bust instead of clinging under it
    const drape = roundCone([0, 0.5, 0.0], [0, 0.33, -0.02], 0.1, 0.1).d;
    const flat = (x: number, y: number, z: number) => drape(x * 0.78, y, z * 1.05);
    return (x, y, z) => {
        let d = smin(torso(x, y, z), flat(x, y, z), 0.05) - 0.0042;
        // soft folds gathered under the bust
        d += 0.0012 * Math.sin(Math.atan2(x, z) * 9 + y * 24) * smoothstep(0.47, 0.36, y);
        d = smax(d, y - NECKLINE, 0.004);
        return smax(d, 0.3 - y, 0.004);
    };
}

function topGroup(cell: number): Group {
    return finish('top', topField(), [-0.16, 0.29, -0.15], [0.16, 0.585, 0.13], cell, 5);
}

// --- a pleated skirt over folded legs ----------------------------------------------------

export function skirtField(): Fn {
    const legs = blend([
        { d: ellipsoid(0, 0.33, -0.035, 0.122, 0.035, 0.098), k: 0 },                                    // waistband
        { d: ellipsoid(0, 0.24, -0.05, 0.168, 0.1, 0.125), k: 0.05 },                                    // hips
        { d: roundCone([-0.085, 0.2, -0.06], [-0.1, 0.13, 0.33], 0.085, 0.058).d, k: 0.05 },             // thighs
        { d: roundCone([0.085, 0.2, -0.06], [0.1, 0.13, 0.33], 0.085, 0.058).d, k: 0.05 },
        { d: ellipsoid(-0.1, 0.1, 0.345, 0.06, 0.06, 0.05), k: 0.03 },                                    // knees
        { d: ellipsoid(0.1, 0.1, 0.345, 0.06, 0.06, 0.05), k: 0.03 },
        { d: roundCone([-0.1, 0.06, 0.33], [-0.085, 0.06, -0.12], 0.055, 0.045).d, k: 0.04 },            // calves, folded under
        { d: roundCone([0.1, 0.06, 0.33], [0.085, 0.06, -0.12], 0.055, 0.045).d, k: 0.04 },
    ]);
    const spread = ellipsoid(0, 0.012, 0.12, 0.23, 0.028, 0.28);
    return (x, y, z) => {
        let d = smin(legs(x, y, z) - 0.007, spread(x, y, z), 0.05);
        // pleats, opening out towards the hem
        const a = Math.atan2(x, z + 0.04) * 26;
        d += 0.0026 * (Math.sin(a) - 0.3 * Math.sin(2 * a)) * smoothstep(0.33, 0.18, y);
        return smax(d, -y, 0.004);
    };
}

function skirtGroup(cell: number): Group {
    return finish('skirt', skirtField(), [-0.3, -0.01, -0.22], [0.3, 0.37, 0.48], cell, 9);
}

// --- a hand, relaxed, fingers a little curled ---------------------------------------------
// Hand space: the wrist at the origin, fingers along +z, the back of the hand up (+y),
// palm down. This is a left hand (its thumb, on -x, points in towards the body);
// mirror it for the right.

const FINGERS = [
    { k: [-0.0235, 0.002, 0.082], len: [0.04, 0.023, 0.019], r: 0.0079, curl: [0.2, 0.32, 0.16], spread: -0.07 },
    { k: [-0.0075, 0.003, 0.087], len: [0.044, 0.027, 0.02], r: 0.0082, curl: [0.24, 0.38, 0.18], spread: 0 },
    { k: [0.0088, 0.002, 0.083], len: [0.041, 0.026, 0.02], r: 0.0077, curl: [0.29, 0.44, 0.2], spread: 0.06 },
    { k: [0.0235, -0.001, 0.074], len: [0.032, 0.019, 0.017], r: 0.0068, curl: [0.34, 0.5, 0.22], spread: 0.13 },
];

function fingerChain(start: V3, lens: number[], curls: number[], spread: number, pitch0 = 0) {
    const pts: V3[] = [start];
    let pitch = pitch0;
    for (let j = 0; j < lens.length; j++) {
        pitch -= curls[j];
        const p = pts[j];
        const c = Math.cos(pitch);
        pts.push([p[0] + Math.sin(spread) * c * lens[j], p[1] + Math.sin(pitch) * lens[j], p[2] + Math.cos(spread) * c * lens[j]]);
    }
    return pts;
}

export function handParts() {
    const flatY = (f: Fn, s: number): Fn => (x, y, z) => f(x, y * s, z) / s;
    const pieces: Piece[] = [
        { d: flatY(roundCone([0, 0, -0.04], [0, -0.002, 0.012], 0.021, 0.022).d, 1.35), k: 0 },               // wrist
        { d: ellipsoid(0.002, -0.006, 0.05, 0.033, 0.0115, 0.04), k: 0.014 },                                // palm pad
        { d: ellipsoid(-0.023, -0.008, 0.03, 0.016, 0.012, 0.026), k: 0.012 },                               // thumb pad
        { d: ellipsoid(0.025, -0.005, 0.04, 0.012, 0.01, 0.03), k: 0.012 },                                  // heel under the little finger
    ];
    const tips: { a: V3; b: V3; r: number }[] = [];
    for (const f of FINGERS) {
        const k = f.k as V3;
        // metacarpal, flattened so the back of the hand is smooth
        pieces.push({ d: flatY(roundCone([k[0] * 0.55, 0, 0.012], k, 0.0115, 0.0098).d, 1.25), k: 0.013 });
        pieces.push({ d: sphere(k[0], k[1] + 0.003, k[2] - 0.002, 0.0082), k: 0.006 });                     // knuckle
        const pts = fingerChain(k, f.len, f.curl, f.spread);
        const rs = [f.r, f.r * 0.92, f.r * 0.84, f.r * 0.76];
        for (let j = 0; j < 3; j++) pieces.push({ d: roundCone(pts[j], pts[j + 1], rs[j], rs[j + 1]).d, k: 0.004 });
        tips.push({ a: pts[2], b: pts[3], r: rs[3] });
    }
    // the thumb, swung out and turned so its nail faces sideways
    const t0: V3 = [-0.02, -0.004, 0.012];
    const dirs: V3[] = [[-0.55, -0.25, 0.8], [-0.2, -0.45, 0.87], [0.05, -0.55, 0.83]];
    const tl = [0.038, 0.03, 0.026];
    const tr = [0.0128, 0.0104, 0.0095, 0.0085];
    const tpts: V3[] = [t0];
    for (let j = 0; j < 3; j++) {
        const d = dirs[j], l = Math.hypot(d[0], d[1], d[2]);
        const p = tpts[j];
        tpts.push([p[0] + (d[0] / l) * tl[j], p[1] + (d[1] / l) * tl[j], p[2] + (d[2] / l) * tl[j]]);
        pieces.push({ d: roundCone(p, tpts[j + 1], tr[j], tr[j + 1]).d, k: j === 0 ? 0.012 : 0.004 });
    }
    tips.push({ a: tpts[2], b: tpts[3], r: tr[3] });
    return { sdf: blend(pieces), tips, partCount: pieces.length };
}

function handGroup(cell: number): Group {
    const { sdf, tips, partCount } = handParts();
    // which way each nail faces: up off the last segment, or sideways for the thumb
    const faces = tips.map((t, i) => {
        const ax = t.b[0] - t.a[0], ay = t.b[1] - t.a[1], az = t.b[2] - t.a[2];
        const l = Math.hypot(ax, ay, az);
        let ux = 0, uy = 1, uz = 0;
        if (i === 4) { ux = -0.72; uy = 0.62; uz = 0.3; }
        const dot = (ux * ax + uy * ay + uz * az) / l;
        ux -= (ax / l) * dot; uy -= (ay / l) * dot; uz -= (az / l) * dot;
        const ul = Math.hypot(ux, uy, uz);
        return [ux / ul, uy / ul, uz / ul];
    });
    return finish('hand', sdf, [-0.065, -0.062, -0.045], [0.05, 0.03, 0.175], cell, partCount, (x, y, z, out) => {
        // nails: the far half of each last segment, on the back
        let nail = 0, warm = 0;
        tips.forEach((t, i) => {
            const ax = t.b[0] - t.a[0], ay = t.b[1] - t.a[1], az = t.b[2] - t.a[2];
            const l2 = ax * ax + ay * ay + az * az;
            const u = ((x - t.a[0]) * ax + (y - t.a[1]) * ay + (z - t.a[2]) * az) / l2;
            const ox = x - (t.a[0] + ax * u), oy = y - (t.a[1] + ay * u), oz = z - (t.a[2] + az * u);
            const ol = Math.hypot(ox, oy, oz) || 1;
            const f = faces[i];
            const up = (ox * f[0] + oy * f[1] + oz * f[2]) / ol;
            nail = Math.max(nail, smoothstep(0.4, 0.5, u) * (1 - smoothstep(1.06, 1.16, u)) * smoothstep(0.6, 0.74, up));
            warm = Math.max(warm, 1 - smoothstep(0.003, 0.013, Math.hypot(x - t.b[0], y - t.b[1], z - t.b[2])));
        });
        out.nose = nail;
        out.warm = warm * 0.6;
    });
}

export function buildOwnerGroups(): Group[] {
    return [faceGroup(0.0017), bodyGroup(0.0045), topGroup(0.005), skirtGroup(0.0075), handGroup(0.002)];
}

/** Sphere-trace straight down onto a field: the height of its surface at (x, z), or null. */
export function surfaceBelow(sdf: Fn, x: number, z: number, from = 1.2): number | null {
    let y = from;
    for (let i = 0; i < 128 && y > -0.2; i++) {
        const d = sdf(x, y, z);
        if (d < 0.0004) return y;
        y -= Math.max(d * 0.8, 0.0005);
    }
    return null;
}
