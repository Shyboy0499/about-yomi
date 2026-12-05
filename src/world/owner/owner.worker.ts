// Builds the human's meshes off the main thread, after Yomi is already on screen.
import { buildOwnerGroups } from './shape';
import { surfaceNets, type MeshData } from '../cat/mesher';

export interface OwnerRequest { detail: number }
export interface OwnerResult {
    meshes: MeshData[];
    stats: { parts: number; triangles: number; ms: number };
}

self.onmessage = (event: MessageEvent<OwnerRequest>) => {
    const start = performance.now();
    const groups = buildOwnerGroups();
    const meshes = groups.map((g) => surfaceNets(g, event.data.detail, true));
    const result: OwnerResult = {
        meshes,
        stats: {
            parts: groups.reduce((n, g) => n + g.parts.length, 0),
            triangles: meshes.reduce((n, m) => n + m.index.length / 3, 0),
            ms: Math.round(performance.now() - start),
        },
    };
    const transfer = meshes.flatMap((m) => [m.position.buffer, m.normal.buffer, m.warm.buffer, m.fur.buffer, m.misc.buffer, m.index.buffer]);
    self.postMessage(result, { transfer });
};
