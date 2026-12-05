// ---------------------------------------------------------------------------
// Long, straight hair, grown strand by strand.
//
// Roots are scattered over the scalp inside the hairline, with a parting down
// the middle. Each strand is combed away from the parting, follows the curve
// of the skull, then falls: gravity pulls it down, the head, shoulders and
// chest push it out, and strands from higher on the head lie on top of the
// ones below. Neighbouring strands are drawn together towards the ends, the
// way real hair clumps. Every strand becomes a narrow ribbon ("card"); the
// shader draws several fine hairs across each ribbon.
//
// The brows are made the same way, from short strands that lie on the skin.
// ---------------------------------------------------------------------------

import { ellipsoid, roundCone, smin, smoothstep, type Fn, type V3 } from '../cat/sdf';
import { bodyField, browAt, hairlineAt, OWNER } from './shape';

export interface CardData {
    position: Float32Array;
    normal: Float32Array;
    tangent: Float32Array;
    uv: Float32Array;
    aux: Float32Array;   // x = a random number per strand, y = how deep the strand lies
    index: Uint32Array;
    strands: number;
}

function mulberry32(seed: number) {
    return () => {
        seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** What the hair rests on, in model space: the head with its cheeks and ears, the neck, shoulders and chest. */
export function hairField(): Fn {
    const [hx, hy, hz] = OWNER.head, sc = OWNER.scalp;
    const at = (f: Fn): Fn => (x, y, z) => f(x - hx, y - hy, z - hz);
    const head = [
        ellipsoid(sc.c[0], sc.c[1], sc.c[2], sc.r[0], sc.r[1], sc.r[2]),
        ellipsoid(0, -0.018, 0.032, 0.058, 0.051, 0.058),
        ellipsoid(-0.047, -0.007, 0.05, 0.022, 0.016, 0.029), ellipsoid(0.047, -0.007, 0.05, 0.022, 0.016, 0.029),
        ellipsoid(-0.034, -0.03, 0.062, 0.028, 0.025, 0.027), ellipsoid(0.034, -0.03, 0.062, 0.028, 0.025, 0.027),
        roundCone([-0.046, -0.053, -0.014], [-0.016, -0.083, 0.062], 0.015, 0.012).d, roundCone([0.046, -0.053, -0.014], [0.016, -0.083, 0.062], 0.015, 0.012).d,
        ellipsoid(-0.074, -0.015, -0.01, 0.013, 0.033, 0.021), ellipsoid(0.074, -0.015, -0.01, 0.013, 0.033, 0.021),
        // keep strands out of the eyes: they pass outside the outer corners
        ellipsoid(-0.036, 0.006, 0.058, 0.03, 0.024, 0.024), ellipsoid(0.036, 0.006, 0.058, 0.03, 0.024, 0.024),
    ].map(at);
    const forehead = at(ellipsoid(0, 0.042, 0.028, 0.06, 0.058, 0.058));
    const neck = roundCone([0, hy - 0.06, hz - 0.03], [0, 0.6, -0.03], 0.05, 0.053).d;
    const body = bodyField();
    return (x, y, z) => {
        let d = smin(head[0](x, y, z), forehead(x, y, z), 0.03);
        if (y < hy + 0.04) for (let i = 1; i < head.length; i++) d = smin(d, head[i](x, y, z), 0.012);
        d = smin(d, neck(x, y, z), 0.02);
        if (y < hy - 0.05) d = smin(d, body(x, y, z) - 0.0045, 0.02);
        return d;
    };
}

function gradient(f: Fn, x: number, y: number, z: number, out: number[], e = 0.0008) {
    const gx = f(x + e, y, z) - f(x - e, y, z);
    const gy = f(x, y + e, z) - f(x, y - e, z);
    const gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    out[0] = gx / l; out[1] = gy / l; out[2] = gz / l;
    return out;
}

interface Strand { pts: number[]; root: V3; front: boolean; side: number; layer: number; rnd: number; width: number }

export function buildHair(count: number, seed = 11): CardData {
    const field = hairField();
    const rand = mulberry32(seed);
    const H = OWNER.head, sc = OWNER.scalp;
    const N = 24;
    const g = [0, 0, 0];

    // 1. roots: an even spread over the scalp, inside the hairline, off the parting
    const candidates: { p: V3; n: V3; layer: number; side: number; front: boolean }[] = [];
    const tries = Math.ceil(count * 2.1 * 1.35);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < tries; i++) {
        const dy = 1 - (2 * (i + 0.5)) / tries;
        const rad = Math.sqrt(1 - dy * dy);
        const th = i * golden;
        const dx = Math.cos(th) * rad, dz = Math.sin(th) * rad;
        const lx = sc.c[0] + dx * sc.r[0], ly = sc.c[1] + dy * sc.r[1], lz = sc.c[2] + dz * sc.r[2];
        const hl = hairlineAt(lx, lz);
        if (ly < hl) continue;
        if (Math.abs(lx) < 0.0018 && lz > -0.05 && ly > 0.04) continue; // the parting
        const nl = Math.hypot(dx / sc.r[0], dy / sc.r[1], dz / sc.r[2]);
        const n: V3 = [dx / sc.r[0] / nl, dy / sc.r[1] / nl, dz / sc.r[2] / nl];
        const layer = Math.max(0, Math.min(1, (ly - hl) / (0.122 - hl)));
        const side = lx > 0.0008 ? 1 : lx < -0.0008 ? -1 : (rand() < 0.5 ? -1 : 1);
        const phi = Math.abs(Math.atan2(lx - sc.c[0], lz - sc.c[2]));
        const front = phi < 0.72 || (phi < 1.0 && rand() < 0.3);
        // onto the real surface: the scalp swells a little where the forehead blends in
        const p: V3 = [lx + H[0], ly + H[1], lz + H[2]];
        for (let it = 0; it < 3; it++) {
            const f = field(p[0], p[1], p[2]);
            p[0] -= n[0] * f; p[1] -= n[1] * f; p[2] -= n[2] * f;
        }
        candidates.push({ p, n, layer, side, front });
    }
    for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const roots = candidates.slice(0, count);

    // 2. grow each strand
    const grow = (r: (typeof roots)[number], L: number, lift: number, steps: number) => {
        const ly = r.p[1] - H[1], lz = r.p[2] - H[2];
        const phi = Math.abs(Math.atan2(r.p[0] - H[0] - sc.c[0], lz - sc.c[2]));
        // combed away from the parting; low at the temples, swept back towards the ears
        const a = 0.22 + 1.1 * smoothstep(0.03, 0.115, ly) * smoothstep(-0.075, 0.0, lz);
        const temple = smoothstep(0.55, 0.85, phi) * (1 - smoothstep(1.45, 1.75, phi)) * (1 - smoothstep(0.04, 0.075, ly));
        const b = -0.12 - 0.5 * smoothstep(0.03, 0.075, lz) * (1 - smoothstep(0.085, 0.115, ly)) - 0.9 * temple;
        let dx = r.side * (a + 0.55 * temple), dy = -1, dz = b;
        const dn = dx * r.n[0] + dy * r.n[1] + dz * r.n[2];
        dx -= r.n[0] * dn; dy -= r.n[1] * dn; dz -= r.n[2] * dn;
        let dl = Math.hypot(dx, dy, dz);
        dx /= dl; dy /= dl; dz /= dl;
        const seg = L / steps;
        const wob = [(rand() - 0.5) * 0.02, (rand() - 0.5) * 0.02];
        let px = r.p[0] - r.n[0] * 0.0008, py = r.p[1] - r.n[1] * 0.0008, pz = r.p[2] - r.n[2] * 0.0008;
        const pts = [px, py, pz];
        for (let i = 1; i <= steps; i++) {
            const arc = i * seg;
            const off = Math.min(lift, 0.0006 + arc * 0.35);
            // gravity, weaker near the root where the hair is stiffer
            dy -= 0.1 + 0.32 * smoothstep(0.0, 0.09, arc);
            // in front of the shoulder or behind it
            // the front locks part around the neck and settle over the collarbones; the rest go behind
            if (py < H[1] - 0.09 && py > 0.45 && Math.abs(px) < 0.22) {
                if (!r.front) dz -= 0.07;
                else { dz += 0.025; if (Math.abs(px) < 0.1) dx += r.side * 0.035; }
            }
            dx += wob[0]; dz += wob[1];
            dl = Math.hypot(dx, dy, dz);
            dx /= dl; dy /= dl; dz /= dl;
            let qx = px + dx * seg, qy = py + dy * seg, qz = pz + dz * seg;
            let touching = false;
            for (let it = 0; it < 4; it++) {
                const f = field(qx, qy, qz);
                // push out of the body; near it, also pull in, so the hair lies on the skull and
                // shoulders. Below the eyes, at the front, it falls free past the cheeks and jaw
                const near = f < off + 0.035;
                const onSkull = qy > H[1] + 0.005 || qz < H[2] - 0.035;
                const hug = qy > H[1] - 0.075 && arc < 0.2 && onSkull ? 0.7 : near && qy < H[1] - 0.12 ? 0.3 : 0;
                if (f >= off && !(hug > 0 && f > off + 0.0005)) break;
                if (f < off) touching = true;
                gradient(field, qx, qy, qz, g);
                const k = f < off ? off - f : (off - f) * hug;
                qx += g[0] * k; qy += g[1] * k; qz += g[2] * k;
            }
            dx = qx - px; dy = qy - py; dz = qz - pz;
            dl = Math.hypot(dx, dy, dz);
            dx /= dl; dy /= dl; dz /= dl;
            // on top of a shoulder, hair slides off to the front or the back, never out sideways
            if (touching && qy < H[1] - 0.17 && Math.abs(qx) > 0.07) {
                dx *= 0.6; dz += r.front ? 0.22 : -0.22;
                dl = Math.hypot(dx, dy, dz);
                dx /= dl; dy /= dl; dz /= dl;
            }
            px += dx * seg; py += dy * seg; pz += dz * seg;
            pts.push(px, py, pz);
        }
        return pts;
    };
    const strands: Strand[] = [];
    for (const r of roots) {
        // longer from the crown than from the hairline, and never all cut at one line
        const L = (r.front ? 0.3 + 0.13 * rand() : 0.43 + 0.15 * rand()) + 0.05 * r.layer;
        const lift = 0.0012 + 0.0115 * r.layer + 0.002 * rand();
        strands.push({ pts: grow(r, L, lift, N), root: r.p, front: r.front, side: r.side, layer: r.layer, rnd: rand(), width: 0.0074 * (0.75 + 0.5 * rand()) });
    }
    // a short, dense layer close to the scalp, so the crown and parting read as hair, not skin
    const cap: Strand[] = [];
    for (const r of candidates.slice(count, count + Math.round(count * 0.35))) {
        if (r.p[1] - H[1] < 0.03) continue;
        const pts = grow(r, 0.07 + 0.05 * rand(), 0.0009 + 0.0035 * r.layer, 8);
        // stretch the 8 steps onto N + 1 points so every card has the same layout
        const full: number[] = [];
        for (let i = 0; i <= N; i++) {
            const t = (i / N) * 8, i0 = Math.min(7, Math.floor(t)), f = t - i0;
            for (let k = 0; k < 3; k++) full.push(pts[i0 * 3 + k] + (pts[(i0 + 1) * 3 + k] - pts[i0 * 3 + k]) * f);
        }
        cap.push({ pts: full, root: r.p, front: r.front, side: r.side, layer: 0.15, rnd: rand(), width: 0.009 });
    }

    // 3. clump: draw each strand's end towards a nearby guide strand
    const guides = strands.filter((_, i) => i % 9 === 0);
    for (const s of strands) {
        let best: Strand | null = null, bd = Infinity;
        for (const gd of guides) {
            if (gd === s || gd.front !== s.front || gd.side !== s.side) continue;
            const d = (gd.root[0] - s.root[0]) ** 2 + (gd.root[1] - s.root[1]) ** 2 + (gd.root[2] - s.root[2]) ** 2;
            if (d < bd) { bd = d; best = gd; }
        }
        if (!best) continue;
        const ox = s.pts[0] - best.pts[0], oy = s.pts[1] - best.pts[1], oz = s.pts[2] - best.pts[2];
        const pull = 0.45 + 0.3 * s.rnd;
        for (let i = 1; i <= N; i++) {
            const v = i / N;
            const c = pull * smoothstep(0.25, 1.0, v);
            const keep = 1 - 0.85 * v * v;
            for (let k = 0; k < 3; k++) {
                const target = best.pts[i * 3 + k] + [ox, oy, oz][k] * keep;
                s.pts[i * 3 + k] += (target - s.pts[i * 3 + k]) * c;
            }
            // and never through the body
            const f = field(s.pts[i * 3], s.pts[i * 3 + 1], s.pts[i * 3 + 2]);
            if (f < 0.001) {
                gradient(field, s.pts[i * 3], s.pts[i * 3 + 1], s.pts[i * 3 + 2], g);
                for (let k = 0; k < 3; k++) s.pts[i * 3 + k] += g[k] * (0.001 - f);
            }
        }
    }

    return cards([...cap, ...strands], N, field, (s, v) => s.width * (1 - 0.72 * Math.pow(v, 1.5)), (s) => [s.rnd, 1 - s.layer]);
}

/** Turn strands into ribbons that lie flat against `field`. */
function cards(strands: { pts: number[]; rnd: number }[], N: number, field: Fn | ((x: number, y: number, z: number, out: number[]) => number[]),
    width: (s: any, v: number) => number, aux: (s: any) => [number, number], normalOf?: (x: number, y: number, z: number, out: number[]) => number[]): CardData {
    const per = (N + 1) * 2;
    const total = strands.length * per;
    const position = new Float32Array(total * 3);
    const normal = new Float32Array(total * 3);
    const tangent = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    const ax = new Float32Array(total * 2);
    const index = new Uint32Array(strands.length * N * 6);
    const n = [0, 0, 0];
    let v0 = 0, ii = 0;
    for (const s of strands) {
        const p = s.pts;
        const [a0, a1] = aux(s);
        let bx = 1, by = 0, bz = 0;
        for (let i = 0; i <= N; i++) {
            const i0 = Math.max(0, i - 1), i1 = Math.min(N, i + 1);
            let tx = p[i1 * 3] - p[i0 * 3], ty = p[i1 * 3 + 1] - p[i0 * 3 + 1], tz = p[i1 * 3 + 2] - p[i0 * 3 + 2];
            const tl = Math.hypot(tx, ty, tz) || 1;
            tx /= tl; ty /= tl; tz /= tl;
            const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
            if (normalOf) normalOf(x, y, z, n); else gradient(field as Fn, x, y, z, n, 0.002);
            // across the ribbon: perpendicular to the strand, in the surface
            let cx = ty * n[2] - tz * n[1], cy = tz * n[0] - tx * n[2], cz = tx * n[1] - ty * n[0];
            const cl = Math.hypot(cx, cy, cz);
            if (cl > 1e-4) { bx = cx / cl; by = cy / cl; bz = cz / cl; }
            const v = i / N;
            const w = width(s, v) / 2;
            for (let side = 0; side < 2; side++) {
                const sg = side === 0 ? -1 : 1;
                const o = v0 + i * 2 + side;
                position[o * 3] = x + bx * w * sg;
                position[o * 3 + 1] = y + by * w * sg;
                position[o * 3 + 2] = z + bz * w * sg;
                normal[o * 3] = n[0]; normal[o * 3 + 1] = n[1]; normal[o * 3 + 2] = n[2];
                tangent[o * 3] = tx; tangent[o * 3 + 1] = ty; tangent[o * 3 + 2] = tz;
                uv[o * 2] = side; uv[o * 2 + 1] = v;
                ax[o * 2] = a0; ax[o * 2 + 1] = a1;
            }
            if (i < N) {
                const a = v0 + i * 2;
                index[ii++] = a; index[ii++] = a + 1; index[ii++] = a + 2;
                index[ii++] = a + 1; index[ii++] = a + 3; index[ii++] = a + 2;
            }
        }
        v0 += per;
    }
    return { position, normal, tangent, uv, aux: ax, index, strands: strands.length };
}

/** Brows: short strands lying on the skin, in head space. `face` is the face's distance field. */
export function buildBrows(face: Fn, perBrow: number, seed = 5): CardData {
    const rand = mulberry32(seed);
    const N = 4;
    const strands: { pts: number[]; rnd: number; width: number }[] = [];
    const g = [0, 0, 0];
    const onSkin = (x: number, y: number, lift: number) => {
        // march in from the front to the skin
        let z = 0.14;
        for (let i = 0; i < 80; i++) {
            const d = face(x, y, z);
            if (d < 1e-5) break;
            z -= Math.max(d * 0.9, 2e-5);
        }
        gradient(face, x, y, z, g, 0.0004);
        return [x + g[0] * lift, y + g[1] * lift, z + g[2] * lift];
    };
    for (const side of [-1, 1]) {
        for (let k = 0; k < perBrow; k++) {
            const s = Math.pow(rand(), 0.85);
            const b = browAt(s);
            const y0 = b.y + (rand() * 2 - 1) * b.half * 0.85;
            // the inner hairs stand up; the rest run out along the brow and turn down at the tail
            const th = 1.2 * (1 - smoothstep(0.0, 0.3, s)) + 0.2 - (s > 0.62 ? 0.7 * (s - 0.62) : 0) + (rand() - 0.5) * 0.14;
            const len = 0.0042 + 0.0028 * rand() * (1 - 0.4 * s);
            const pts: number[] = [];
            for (let i = 0; i <= N; i++) {
                const t = (i / N) * len;
                const curve = th - (i / N) * 0.25;
                const q = onSkin(side * (b.x + Math.cos(curve) * t), y0 + Math.sin(curve) * t, 0.00035 + 0.0003 * (i / N));
                pts.push(q[0], q[1], q[2]);
            }
            strands.push({ pts, rnd: rand(), width: 0.00085 });
        }
    }
    return cards(strands, N, face, (s, v) => s.width * (1 - 0.6 * v), (s) => [s.rnd, 0], (x, y, z, out) => gradient(face, x, y, z, out, 0.0004));
}
