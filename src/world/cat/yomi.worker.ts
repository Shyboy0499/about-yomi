// Builds Yomi's meshes off the main thread so the loading screen stays smooth.
import { buildGroups } from './sdf';
import { surfaceNets, type MeshData } from './mesher';

export interface BuildRequest { detail: number }
export interface BuildResult {
    meshes: MeshData[];
    stats: { parts: number; samples: number; vertices: number; triangles: number; ms: number };
}

self.onmessage = (event: MessageEvent<BuildRequest>) => {
    const start = performance.now();
    const groups = buildGroups();
    const meshes = groups.map((g) => surfaceNets(g, event.data.detail));
    const result: BuildResult = {
        meshes,
        stats: {
            parts: groups.reduce((n, g) => n + g.parts.length, 0) + 2, // + two eye sockets
            samples: meshes.reduce((n, m) => n + m.samples, 0),
            vertices: meshes.reduce((n, m) => n + m.position.length / 3, 0),
            triangles: meshes.reduce((n, m) => n + m.index.length / 3, 0),
            ms: Math.round(performance.now() - start),
        },
    };
    const transfer = meshes.flatMap((m) => [m.position.buffer, m.normal.buffer, m.warm.buffer, m.fur.buffer, m.misc.buffer, m.index.buffer]);
    self.postMessage(result, { transfer });
};
