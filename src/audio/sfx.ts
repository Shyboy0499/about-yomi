// ---------------------------------------------------------------------------
// The room's little sounds, made on the spot with the Web Audio API like the
// music: a purr for each scratch, the click of a switch, a hiss of static as
// the telly changes channel, and the thermostat's tick. They only play while
// the sound is on.
// ---------------------------------------------------------------------------

import type { Music } from './music';

export interface Sfx {
    /** a breath or two of purring; quick scratches keep it going rather than piling up */
    purr(): void;
    /** a light switch: a little higher going on than going off */
    click(on: boolean): void;
    /** the telly between channels */
    hiss(): void;
    /** one notch of the thermostat */
    tick(): void;
    /** the little bell inside the pom-pom, 0 … 1 for how hard it was hit */
    jingle(strength?: number): void;
}

export function createSfx(music: Music): Sfx {
    let noise: AudioBuffer | null = null;
    const noiseOf = (ctx: AudioContext) => {
        if (noise && noise.sampleRate === ctx.sampleRate) return noise;
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return noise;
    };
    const source = (ctx: AudioContext) => {
        const n = ctx.createBufferSource();
        n.buffer = noiseOf(ctx);
        n.loop = true;
        n.loopStart = Math.random(); // a different stretch of noise each time
        return n;
    };
    // a pulse shape for the purr: mostly quiet, with a soft thump 25 times a second
    let pulse: Float32Array | null = null;
    const pulseCurve = () => {
        if (pulse) return pulse;
        pulse = new Float32Array(256);
        for (let i = 0; i < 256; i++) pulse[i] = Math.pow((i / 255), 3);
        return pulse;
    };

    let purrEnd = 0; // when the purr already queued runs out, in context time
    let lastJingle = -1;

    /** one breath of purr: a long exhale, then a softer, slightly faster inhale */
    function breath(ctx: AudioContext, out: AudioNode, t0: number) {
        const EX = 0.95, GAP = 0.07, IN = 0.75, end = t0 + EX + GAP + IN;
        const n = source(ctx);
        const band = ctx.createBiquadFilter();
        band.type = 'lowpass';
        band.frequency.value = 520;
        band.Q.value = 0.7;
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = 130;
        body.gain.value = 9;
        // amplitude: the 25 Hz thump times the breath
        const thump = ctx.createGain();
        thump.gain.value = 0;
        const rate = ctx.createOscillator();
        rate.frequency.setValueAtTime(24.5, t0);
        rate.frequency.setValueAtTime(27, t0 + EX + GAP);
        const shape = ctx.createWaveShaper();
        shape.curve = pulseCurve() as Float32Array<ArrayBuffer>;
        rate.connect(shape).connect(thump.gain);
        const env = ctx.createGain();
        const g = env.gain;
        g.setValueAtTime(0, t0);
        g.linearRampToValueAtTime(0.75, t0 + 0.12);
        g.setValueAtTime(0.75, t0 + EX - 0.15);
        g.linearRampToValueAtTime(0.0, t0 + EX);
        g.linearRampToValueAtTime(0.42, t0 + EX + GAP + 0.12);
        g.setValueAtTime(0.42, t0 + EX + GAP + IN - 0.15);
        g.linearRampToValueAtTime(0, end);
        n.connect(band).connect(body).connect(thump).connect(env).connect(out);
        n.start(t0);
        rate.start(t0);
        n.stop(end + 0.05);
        rate.stop(end + 0.05);
        return end;
    }

    return {
        purr() {
            const fx = music.effects;
            if (!fx) return;
            const now = fx.ctx.currentTime;
            if (purrEnd - now > 1.2) return; // there is still a breath to come
            purrEnd = breath(fx.ctx, fx.out, Math.max(now + 0.02, purrEnd - 0.04));
        },
        click(on) {
            const fx = music.effects;
            if (!fx) return;
            const { ctx, out } = fx;
            const t = ctx.currentTime + 0.005;
            // the snap: a few milliseconds of bright noise
            const n = source(ctx);
            const hp = ctx.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.value = 2400;
            const snap = ctx.createGain();
            snap.gain.setValueAtTime(0.3, t);
            snap.gain.exponentialRampToValueAtTime(0.001, t + 0.018);
            n.connect(hp).connect(snap).connect(out);
            n.start(t);
            n.stop(t + 0.03);
            // and the little plastic body it rings in
            const o = ctx.createOscillator();
            o.type = 'triangle';
            o.frequency.value = on ? 1900 : 1500;
            const ring = ctx.createGain();
            ring.gain.setValueAtTime(0.14, t);
            ring.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
            o.connect(ring).connect(out);
            o.start(t);
            o.stop(t + 0.06);
        },
        hiss() {
            const fx = music.effects;
            if (!fx) return;
            const { ctx, out } = fx;
            const t = ctx.currentTime + 0.01;
            // the same shape as the static on screen: up fast, a moment, then away
            const n = source(ctx);
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = 3200;
            bp.Q.value = 0.45;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(0.16, t + 0.08);
            g.gain.setValueAtTime(0.16, t + 0.26);
            g.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
            n.connect(bp).connect(g).connect(out);
            n.start(t);
            n.stop(t + 0.75);
        },
        jingle(strength = 1) {
            const fx = music.effects;
            if (!fx || strength < 0.05) return;
            const { ctx, out } = fx;
            const now = ctx.currentTime;
            if (now - lastJingle < 0.12) return; // one shake at a time
            lastJingle = now;
            // a few rattles of the ball inside the bell, each one a bright ping with inharmonic overtones
            const hits = 2 + Math.round(strength * 3);
            let t = now + 0.005;
            for (let h = 0; h < hits; h++) {
                const f0 = 2700 + Math.random() * 700;
                const loud = (0.05 + 0.05 * strength) * (1 - h / (hits + 1));
                for (const [ratio, part, decay] of [[1, 1, 0.16], [1.47, 0.55, 0.11], [2.09, 0.35, 0.08], [2.76, 0.2, 0.05]]) {
                    const o = ctx.createOscillator();
                    o.frequency.value = f0 * ratio;
                    const g = ctx.createGain();
                    g.gain.setValueAtTime(loud * part, t);
                    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
                    o.connect(g).connect(out);
                    o.start(t);
                    o.stop(t + decay + 0.01);
                }
                t += 0.03 + Math.random() * 0.045;
            }
        },
        tick() {
            const fx = music.effects;
            if (!fx) return;
            const { ctx, out } = fx;
            const t = ctx.currentTime + 0.003;
            const o = ctx.createOscillator();
            o.type = 'sine';
            o.frequency.setValueAtTime(3200, t);
            o.frequency.exponentialRampToValueAtTime(1800, t + 0.012);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.06, t);
            g.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
            o.connect(g).connect(out);
            o.start(t);
            o.stop(t + 0.03);
        },
    };
}
