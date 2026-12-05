// ---------------------------------------------------------------------------
// Surface nets: turns a signed distance function into a triangle mesh.
//
// A close cousin of marching cubes. The field is sampled on a grid; every
// cell the surface passes through gets one vertex (the average of the edge
// crossings, then pulled onto the surface with Newton steps), and every grid
// edge that crosses the surface becomes a quad joining its four cells.
// The result is smooth, evenly spaced and shares all its vertices, which is
// exactly what the fur shells want.
// ---------------------------------------------------------------------------

import type { Attributes, Group } from './sdf';

export interface MeshData {
    name: string;
    position: Float32Array;
    normal: Float32Array;
    warm: Float32Array;
    fur: Float32Array;
    misc: Float32Array; // x = nose leather, y = inner ear
    index: Uint32Array;
    samples: number;
}

// The 12 edges of a cell, as pairs of corner ids (corner bit 0 = x, 1 = y, 2 = z).
const EDGES = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
];

export function surfaceNets(group: Group, detail = 1, accel = false): MeshData {
    const h = group.cell / detail;
    const [x0, y0, z0] = group.min;
    const nx = Math.ceil((group.max[0] - x0) / h) + 1;
    const ny = Math.ceil((group.max[1] - y0) / h) + 1;
    const nz = Math.ceil((group.max[2] - z0) / h) + 1;
    const sdf = group.sdf;

    // 1. sample the field
    const field = new Float32Array(nx * ny * nz);
    if (accel) sampleCoarseFirst(sdf, field, nx, ny, nz, x0, y0, z0, h);
    else {
        let p = 0;
        for (let k = 0; k < nz; k++) {
            const z = z0 + k * h;
            for (let j = 0; j < ny; j++) {
                const y = y0 + j * h;
                for (let i = 0; i < nx; i++) field[p++] = sdf(x0 + i * h, y, z);
            }
        }
    }
    const at = (i: number, j: number, k: number) => field[i + nx * (j + ny * k)];

    // 2. one vertex per cell that straddles the surface
    const cx = nx - 1, cy = ny - 1, cz = nz - 1;
    const cellVert = new Int32Array(cx * cy * cz).fill(-1);
    const pos: number[] = [];
    const v = new Float64Array(8);
    for (let k = 0; k < cz; k++) {
        for (let j = 0; j < cy; j++) {
            for (let i = 0; i < cx; i++) {
                let neg = 0;
                for (let c = 0; c < 8; c++) {
                    v[c] = at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
                    if (v[c] < 0) neg++;
                }
                if (neg === 0 || neg === 8) continue;
                let sx = 0, sy = 0, sz = 0, cnt = 0;
                for (const [a, b] of EDGES) {
                    const va = v[a], vb = v[b];
                    if ((va < 0) === (vb < 0)) continue;
                    const t = va / (va - vb);
                    sx += (a & 1) + (((b & 1) - (a & 1)) * t);
                    sy += ((a >> 1) & 1) + ((((b >> 1) & 1) - ((a >> 1) & 1)) * t);
                    sz += ((a >> 2) & 1) + ((((b >> 2) & 1) - ((a >> 2) & 1)) * t);
                    cnt++;
                }
                cellVert[i + cx * (j + cy * k)] = pos.length / 3;
                pos.push(x0 + (i + sx / cnt) * h, y0 + (j + sy / cnt) * h, z0 + (k + sz / cnt) * h);
            }
        }
    }

    // 3. quads around every surface-crossing grid edge
    const idx: number[] = [];
    const cell = (i: number, j: number, k: number) => cellVert[i + cx * (j + cy * k)];
    const quad = (a: number, b: number, c: number, d: number, axis: number, outward: number) => {
        if (a < 0 || b < 0 || c < 0 || d < 0) return;
        // orient so the face normal points out of the solid along this axis
        const ax = pos[c * 3] - pos[a * 3], ay = pos[c * 3 + 1] - pos[a * 3 + 1], az = pos[c * 3 + 2] - pos[a * 3 + 2];
        const bx = pos[d * 3] - pos[b * 3], by = pos[d * 3 + 1] - pos[b * 3 + 1], bz = pos[d * 3 + 2] - pos[b * 3 + 2];
        const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx][axis];
        if (n * outward < 0) [b, d] = [d, b];
        // split along the shorter diagonal
        const d02 = ax * ax + ay * ay + az * az, d13 = bx * bx + by * by + bz * bz;
        if (d02 < d13) idx.push(a, b, c, a, c, d);
        else idx.push(a, b, d, b, c, d);
    };
    for (let k = 0; k < nz; k++) {
        for (let j = 0; j < ny; j++) {
            for (let i = 0; i < nx; i++) {
                const f0 = at(i, j, k);
                if (i < cx && j > 0 && j < cy && k > 0 && k < cz) {
                    const f1 = at(i + 1, j, k);
                    if ((f0 < 0) !== (f1 < 0))
                        quad(cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k), 0, f0 < 0 ? 1 : -1);
                }
                if (j < cy && i > 0 && k > 0 && i < cx && k < cz) {
                    const f1 = at(i, j + 1, k);
                    if ((f0 < 0) !== (f1 < 0))
                        quad(cell(i - 1, j, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i - 1, j, k), 1, f0 < 0 ? 1 : -1);
                }
                if (k < cz && i > 0 && j > 0 && i < cx && j < cy) {
                    const f1 = at(i, j, k + 1);
                    if ((f0 < 0) !== (f1 < 0))
                        quad(cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k), 2, f0 < 0 ? 1 : -1);
                }
            }
        }
    }

    // 4. pull vertices onto the surface, take normals from the gradient,
    //    and ask the model how warm / furry each spot is
    const count = pos.length / 3;
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    const warm = new Float32Array(count);
    const fur = new Float32Array(count);
    const misc = new Float32Array(count * 2);
    const e = h * 0.25;
    const attr: Attributes = { warm: 0, fur: 0, nose: 0, inner: 0 };
    const g = [0, 0, 0];
    const grad = (x: number, y: number, z: number) => {
        g[0] = sdf(x + e, y, z) - sdf(x - e, y, z);
        g[1] = sdf(x, y + e, z) - sdf(x, y - e, z);
        g[2] = sdf(x, y, z + e) - sdf(x, y, z - e);
        const l = Math.hypot(g[0], g[1], g[2]) || 1;
        g[0] /= l; g[1] /= l; g[2] /= l;
    };
    for (let i = 0; i < count; i++) {
        let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        const ox = x, oy = y, oz = z;
        for (let it = 0; it < 3; it++) {
            const d = sdf(x, y, z);
            grad(x, y, z);
            x -= d * g[0]; y -= d * g[1]; z -= d * g[2];
        }
        // never wander further than a cell from where the net put us
        const mx = x - ox, my = y - oy, mz = z - oz;
        const m = Math.hypot(mx, my, mz);
        if (m > h) { x = ox + (mx / m) * h; y = oy + (my / m) * h; z = oz + (mz / m) * h; }
        grad(x, y, z);
        position[i * 3] = x; position[i * 3 + 1] = y; position[i * 3 + 2] = z;
        normal[i * 3] = g[0]; normal[i * 3 + 1] = g[1]; normal[i * 3 + 2] = g[2];
        group.attributes(x, y, z, attr);
        warm[i] = attr.warm;
        fur[i] = attr.fur;
        misc[i * 2] = attr.nose;
        misc[i * 2 + 1] = attr.inner;
    }

    return {
        name: group.name,
        position, normal, warm, fur, misc,
        index: new Uint32Array(idx),
        samples: nx * ny * nz,
    };
}

/**
 * Sample on a grid four times coarser first. Where a coarse cell is far from the
 * surface at all eight corners, every point inside it is too (a distance field
 * changes no faster than distance), so its fine samples are interpolated instead
 * of evaluated. Only the cells near the surface pay for the full field.
 */
function sampleCoarseFirst(sdf: Group['sdf'], field: Float32Array, nx: number, ny: number, nz: number,
    x0: number, y0: number, z0: number, h: number) {
    const B = 4;
    const cnx = Math.ceil((nx - 1) / B) + 1, cny = Math.ceil((ny - 1) / B) + 1, cnz = Math.ceil((nz - 1) / B) + 1;
    const coarse = new Float32Array(cnx * cny * cnz);
    let p = 0;
    for (let k = 0; k < cnz; k++)
        for (let j = 0; j < cny; j++)
            for (let i = 0; i < cnx; i++) coarse[p++] = sdf(x0 + i * B * h, y0 + j * B * h, z0 + k * B * h);
    const C = (i: number, j: number, k: number) => coarse[i + cnx * (j + cny * k)];
    const far = (B / 2 + 2) * h * Math.sqrt(3);
    const ccx = cnx - 1, ccy = cny - 1;
    const skip = new Uint8Array(ccx * ccy * (cnz - 1));
    for (let k = 0; k < cnz - 1; k++)
        for (let j = 0; j < ccy; j++)
            for (let i = 0; i < ccx; i++) {
                let pos = 0, neg = 0;
                for (let c = 0; c < 8; c++) {
                    const v = C(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
                    if (v > far) pos++; else if (v < -far) neg++;
                }
                skip[i + ccx * (j + ccy * k)] = pos === 8 || neg === 8 ? 1 : 0;
            }
    p = 0;
    for (let k = 0; k < nz; k++) {
        const ck = Math.min(Math.floor(k / B), cnz - 2), fz = k / B - ck;
        const z = z0 + k * h;
        for (let j = 0; j < ny; j++) {
            const cj = Math.min(Math.floor(j / B), cny - 2), fy = j / B - cj;
            const y = y0 + j * h;
            for (let i = 0; i < nx; i++, p++) {
                const ci = Math.min(Math.floor(i / B), cnx - 2);
                if (!skip[ci + ccx * (cj + ccy * ck)]) { field[p] = sdf(x0 + i * h, y, z); continue; }
                const fx = i / B - ci;
                const c00 = C(ci, cj, ck) * (1 - fx) + C(ci + 1, cj, ck) * fx;
                const c10 = C(ci, cj + 1, ck) * (1 - fx) + C(ci + 1, cj + 1, ck) * fx;
                const c01 = C(ci, cj, ck + 1) * (1 - fx) + C(ci + 1, cj, ck + 1) * fx;
                const c11 = C(ci, cj + 1, ck + 1) * (1 - fx) + C(ci + 1, cj + 1, ck + 1) * fx;
                field[p] = (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz;
            }
        }
    }
}
