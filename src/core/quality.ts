// Picks how hard to push the GPU. `?quality=low|high` and `?shells=N` override.

export interface Quality {
    tier: 'low' | 'high';
    dpr: number;
    msaa: number;
    shells: number;
    detail: number;
    aoSamples: number;
    aoScale: number;
    shadowSize: number;
}

export function pickQuality(): Quality {
    const params = new URLSearchParams(location.search);
    const coarse = matchMedia('(pointer: coarse)').matches;
    const small = Math.min(screen.width, screen.height) < 700;
    const weak = (navigator.hardwareConcurrency ?? 8) <= 4;
    const forced = params.get('quality');
    const low = forced ? forced === 'low' : coarse || small || weak;
    const q: Quality = low
        ? { tier: 'low', dpr: Math.min(devicePixelRatio, 1.5), msaa: 2, shells: 12, detail: 0.8, aoSamples: 8, aoScale: 0.5, shadowSize: 1024 }
        : { tier: 'high', dpr: Math.min(devicePixelRatio, 1.75), msaa: 4, shells: 22, detail: 1, aoSamples: 16, aoScale: 1, shadowSize: 2048 };
    const shells = Number(params.get('shells'));
    if (shells >= 2) q.shells = Math.min(64, Math.round(shells));
    const dpr = Number(params.get('dpr'));
    if (dpr > 0) q.dpr = dpr;
    return q;
}
