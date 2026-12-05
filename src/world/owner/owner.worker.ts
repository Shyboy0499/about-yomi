// Builds the human's meshes and hair off the main thread, after Yomi is already on screen.
import { buildOwnerGroups, faceParts } from './shape';
import { buildBrows, buildHair, type CardData } from './hair';
import { surfaceNets, type MeshData } from '../cat/mesher';

export interface OwnerRequest { detail: number }
export interface OwnerResult {
    meshes: MeshData[];
    /** per face vertex: how it moves for a smile (head space, relative) */
    smile: Float32Array;
    hair: CardData;
    brows: CardData;
    stats: { parts: number; triangles: number; strands: number; ms: number };
}

/** Lift the corners of the mouth and the cheeks: a small, closed-mouth smile. */
function smileOf(face: MeshData) {
    const p = face.position;
    const out = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
        const x = p[i], y = p[i + 1], z = p[i + 2];
        if (z < 0.04) continue;
        const ax = Math.abs(x), s = Math.sign(x) || 1;
        const corner = Math.exp(-(((ax - 0.0235) / 0.0095) ** 2 + ((y + 0.0545) / 0.008) ** 2));
        const lip = Math.exp(-(((y + 0.055) / 0.006) ** 2)) * Math.max(0, 1 - ax / 0.03) * 0.35;
        const cheek = Math.exp(-(((ax - 0.034) / 0.016) ** 2 + ((y + 0.03) / 0.015) ** 2));
        out[i] = s * (corner * 0.0024 + lip * 0.0012 * (ax / 0.03));
        out[i + 1] = corner * 0.0028 + cheek * 0.0016 + lip * 0.0004;
        out[i + 2] = -corner * 0.0012 + cheek * 0.0009;
    }
    return out;
}

self.onmessage = (event: MessageEvent<OwnerRequest>) => {
    const start = performance.now();
    const detail = event.data.detail;
    const groups = buildOwnerGroups();
    const meshes = groups.map((g) => surfaceNets(g, detail, true));
    const smile = smileOf(meshes[0]);
    const hair = buildHair(Math.round(3400 * detail * detail));
    const brows = buildBrows(faceParts().sdf, 150);
    const result: OwnerResult = {
        meshes, smile, hair, brows,
        stats: {
            parts: groups.reduce((n, g) => n + g.parts.length, 0),
            triangles: meshes.reduce((n, m) => n + m.index.length / 3, 0) + hair.index.length / 3,
            strands: hair.strands,
            ms: Math.round(performance.now() - start),
        },
    };
    const cardBuffers = (c: CardData) => [c.position.buffer, c.normal.buffer, c.tangent.buffer, c.uv.buffer, c.aux.buffer, c.index.buffer];
    const transfer = [
        ...meshes.flatMap((m) => [m.position.buffer, m.normal.buffer, m.warm.buffer, m.fur.buffer, m.misc.buffer, m.index.buffer]),
        smile.buffer, ...cardBuffers(hair), ...cardBuffers(brows),
    ];
    self.postMessage(result, { transfer });
};
