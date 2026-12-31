// ---------------------------------------------------------------------------
// Background music, generated live with the Web Audio API. Nothing is
// downloaded: a slow lo-fi loop with Rhodes-style chords (FM synthesis), a
// round bass, soft boom-bap drums, a kalimba melody that never repeats
// exactly, tape wobble and vinyl crackle. Set MUSIC in content.ts to play
// your own track instead.
// ---------------------------------------------------------------------------

export interface Music {
    readonly playing: boolean;
    /** where the room's little sounds go: a bus beside the music, so they don't duck with its fades */
    readonly effects: { ctx: AudioContext; out: AudioNode } | null;
    start(): Promise<void>;
    stop(): void;
    toggle(): Promise<boolean>;
}

const BPM = 72;
const STEP = 60 / BPM / 4; // one sixteenth note, in seconds
const SWING = 0.3; // every second sixteenth comes this fraction of a step late
const VOLUME = 0.5;
const FADE_IN = 2.5;
const FADE_OUT = 0.6;

/** eight bars, one chord each, as MIDI notes */
const CHORDS = [
    { root: 41, notes: [57, 60, 64, 67] }, // Fmaj9
    { root: 40, notes: [59, 62, 64, 67] }, // Em7
    { root: 38, notes: [53, 57, 60, 64] }, // Dm9
    { root: 36, notes: [55, 59, 62, 64] }, // Cmaj9
    { root: 41, notes: [57, 60, 64, 67] }, // Fmaj9
    { root: 40, notes: [59, 62, 64, 67] }, // Em7
    { root: 45, notes: [55, 59, 60, 64] }, // Am9
    { root: 43, notes: [53, 57, 60, 62] }, // G9sus4
];
const MELODY = [72, 74, 76, 79, 81, 84]; // C major pentatonic

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const jitter = (amount: number) => (Math.random() - 0.5) * amount;

/**
 * The band: every instrument, the mix and the arrangement. It only needs a
 * context and an output, so it can also render into an OfflineAudioContext.
 */
export class Band {
    private readonly noise: AudioBuffer;
    private readonly keysBus: GainNode;
    private readonly bassBus: GainNode;
    private readonly drumBus: GainNode;
    private readonly bellBus: GainNode;
    private readonly reverbSend: GainNode;
    private lastBell = 0;

    constructor(private readonly ctx: BaseAudioContext, out: AudioNode) {
        this.noise = this.makeNoise(2);

        // master: a high-pass to keep out rumble (1:1 FM makes a little DC), a
        // gentle lo-fi low-pass, then a compressor to glue it together
        const tone = ctx.createBiquadFilter();
        tone.type = 'highpass';
        tone.frequency.value = 38;
        const warmth = ctx.createBiquadFilter();
        warmth.type = 'lowpass';
        warmth.frequency.value = 6800;
        warmth.Q.value = 0.4;
        const glue = ctx.createDynamicsCompressor();
        glue.threshold.value = -20;
        glue.knee.value = 12;
        glue.ratio.value = 3;
        glue.attack.value = 0.01;
        glue.release.value = 0.25;
        tone.connect(warmth).connect(glue).connect(out);

        // a small room, from a generated impulse response
        const reverb = ctx.createConvolver();
        reverb.buffer = this.makeImpulse(2.6);
        this.reverbSend = ctx.createGain();
        this.reverbSend.gain.value = 0.32;
        this.reverbSend.connect(reverb).connect(tone);

        // tape wobble on the keys: a short delay line whose length drifts
        const wobble = ctx.createDelay(0.05);
        wobble.delayTime.value = 0.006;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.55;
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = 0.0011;
        lfo.connect(lfoDepth).connect(wobble.delayTime);
        lfo.start();

        this.keysBus = this.bus(0.9, wobble, 0);
        const keysSend = ctx.createGain();
        keysSend.gain.value = 0.35;
        wobble.connect(tone);
        wobble.connect(keysSend).connect(this.reverbSend);
        this.bassBus = this.bus(0.75, tone, 0);
        this.drumBus = this.bus(0.7, tone, 0.08);
        this.bellBus = this.bus(0.6, tone, 0.6);

        this.vinyl(out);
    }

    /** schedule one sixteenth step of the song at time t */
    play(step: number, t0: number) {
        const bar = Math.floor(step / 16);
        const pos = step % 16;
        const t = t0 + (pos % 2 ? SWING * STEP : 0);
        const chord = CHORDS[bar % CHORDS.length];
        const next = CHORDS[(bar + 1) % CHORDS.length];
        const phrase = bar % 16;

        // keys: a soft strum on the one, sometimes a lighter push on the "and" of three
        if (pos === 0) {
            chord.notes.forEach((n, i) => this.keys(t + i * 0.018 + jitter(0.008), n, 0.55 + Math.random() * 0.12, STEP * 15.5));
        } else if (pos === 10 && Math.random() < 0.55) {
            chord.notes.slice(1).forEach((n, i) => this.keys(t + i * 0.014 + jitter(0.006), n, 0.32 + Math.random() * 0.08, STEP * 5.5));
        }

        // bass from bar three
        if (bar >= 2) {
            if (pos === 0) this.bass(t, chord.root, 0.9, STEP * 7);
            if (pos === 10) this.bass(t, chord.root + (Math.random() < 0.3 ? 7 : 0), 0.7, STEP * 4);
            if (pos === 14 && Math.random() < 0.35) this.bass(t, next.root + (next.root > chord.root ? -1 : 1), 0.5, STEP * 1.6);
        }

        // drums from bar five, with a breather at the end of every sixteen bars
        if (bar >= 4 && phrase !== 15) {
            if (pos === 0 || pos === 10) this.kick(t + jitter(0.006), pos === 0 ? 0.9 : 0.72);
            if (pos === 7 && Math.random() < 0.25) this.kick(t, 0.5);
            if (pos === 4 || pos === 12) this.snare(t + 0.008 + jitter(0.008), 0.8);
            if (pos % 2 === 0) this.hat(t + jitter(0.01), pos % 4 === 0 ? 0.75 : 0.5);
            else if (Math.random() < 0.15) this.hat(t, 0.28);
        }

        // a sparse melody from bar five, busier in the second half of each phrase
        if (bar >= 4 && pos % 2 === 0 && Math.random() < (phrase >= 8 ? 0.2 : 0.11)) {
            this.bell(t + jitter(0.01), this.pickNote(chord.notes), 0.5 + Math.random() * 0.3);
        }
    }

    // --- instruments --------------------------------------------------------

    /** Rhodes-style electric piano: FM with a 1:1 body and a 14:1 bell on the attack */
    private keys(t: number, midi: number, vel: number, dur: number) {
        const { ctx } = this;
        const f = mtof(midi);
        const carrier = this.osc('sine', f);
        const body = this.osc('sine', f);
        const bell = this.osc('sine', f * 14);
        const bodyDepth = ctx.createGain();
        bodyDepth.gain.setValueAtTime(f * 2.6 * vel, t);
        bodyDepth.gain.exponentialRampToValueAtTime(f * 0.22 + 0.01, t + 1.6);
        const bellDepth = ctx.createGain();
        bellDepth.gain.setValueAtTime(f * 1.5 * vel, t);
        bellDepth.gain.exponentialRampToValueAtTime(0.01, t + 0.3);
        body.connect(bodyDepth).connect(carrier.frequency);
        bell.connect(bellDepth).connect(carrier.frequency);

        const amp = ctx.createGain();
        const peak = vel * 0.12;
        amp.gain.setValueAtTime(0, t);
        amp.gain.linearRampToValueAtTime(peak, t + 0.006);
        amp.gain.setTargetAtTime(peak * 0.3, t + 0.006, 1.1);
        amp.gain.setTargetAtTime(0, t + dur, 0.18);
        carrier.connect(amp).connect(this.keysBus);
        this.run([carrier, body, bell], t, t + dur + 1.2);
    }

    private bass(t: number, midi: number, vel: number, dur: number) {
        const { ctx } = this;
        const f = mtof(midi);
        const tri = this.osc('triangle', f);
        const sub = this.osc('sine', f);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 720;
        lp.Q.value = 0.6;
        const amp = ctx.createGain();
        const peak = vel * 0.18;
        amp.gain.setValueAtTime(0, t);
        amp.gain.linearRampToValueAtTime(peak, t + 0.012);
        amp.gain.setTargetAtTime(peak * 0.6, t + 0.012, 0.35);
        amp.gain.setTargetAtTime(0, t + dur, 0.07);
        tri.connect(lp);
        sub.connect(lp);
        lp.connect(amp).connect(this.bassBus);
        this.run([tri, sub], t, t + dur + 0.6);
    }

    private kick(t: number, vel: number) {
        const { ctx } = this;
        const o = this.osc('sine', 115);
        o.frequency.setValueAtTime(115, t);
        o.frequency.exponentialRampToValueAtTime(52, t + 0.12);
        const amp = ctx.createGain();
        amp.gain.setValueAtTime(vel * 0.55, t);
        amp.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        o.connect(amp).connect(this.drumBus);
        this.run([o], t, t + 0.36);
    }

    private snare(t: number, vel: number) {
        const { ctx } = this;
        const n = this.noiseSource();
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1600;
        bp.Q.value = 0.7;
        const amp = ctx.createGain();
        amp.gain.setValueAtTime(vel * 0.24, t);
        amp.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        n.connect(bp).connect(amp).connect(this.drumBus);
        const tone = this.osc('sine', 185);
        const toneAmp = ctx.createGain();
        toneAmp.gain.setValueAtTime(vel * 0.1, t);
        toneAmp.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
        tone.connect(toneAmp).connect(this.drumBus);
        this.run([n, tone], t, t + 0.22);
    }

    private hat(t: number, vel: number) {
        const { ctx } = this;
        const n = this.noiseSource();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 7000;
        const amp = ctx.createGain();
        amp.gain.setValueAtTime(vel * 0.09, t);
        amp.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
        n.connect(hp).connect(amp).connect(this.drumBus);
        this.run([n], t, t + 0.06);
    }

    /** a kalimba-ish pluck: a sine with a quick, slightly sharp overtone */
    private bell(t: number, midi: number, vel: number) {
        const { ctx } = this;
        const f = mtof(midi);
        const fundamental = this.osc('sine', f);
        const overtone = this.osc('sine', f * 4.03);
        const amp = ctx.createGain();
        amp.gain.setValueAtTime(0, t);
        amp.gain.linearRampToValueAtTime(vel * 0.14, t + 0.004);
        amp.gain.exponentialRampToValueAtTime(0.0008, t + 1.6);
        const ping = ctx.createGain();
        ping.gain.setValueAtTime(vel * 0.07, t);
        ping.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
        fundamental.connect(amp).connect(this.bellBus);
        overtone.connect(ping).connect(this.bellBus);
        this.run([fundamental, overtone], t, t + 1.7);
    }

    /** constant hiss and the odd crackle, as if from an old record */
    private vinyl(out: AudioNode) {
        const { ctx } = this;
        const hiss = ctx.createBufferSource();
        hiss.buffer = this.noise;
        hiss.loop = true;
        const hissTone = ctx.createBiquadFilter();
        hissTone.type = 'bandpass';
        hissTone.frequency.value = 3200;
        hissTone.Q.value = 0.4;
        const hissAmp = ctx.createGain();
        hissAmp.gain.value = 0.006;
        hiss.connect(hissTone).connect(hissAmp).connect(out);
        hiss.start();

        const rate = ctx.sampleRate;
        const crackles = ctx.createBuffer(1, rate * 5, rate);
        const d = crackles.getChannelData(0);
        for (let i = 0; i < d.length; i++) {
            if (Math.random() < 0.00035) {
                const size = Math.random();
                const len = 2 + Math.floor(size * 30);
                for (let k = 0; k < len && i + k < d.length; k++) d[i + k] = (Math.random() * 2 - 1) * size * (1 - k / len);
            }
        }
        const crackle = ctx.createBufferSource();
        crackle.buffer = crackles;
        crackle.loop = true;
        const crackleTone = ctx.createBiquadFilter();
        crackleTone.type = 'lowpass';
        crackleTone.frequency.value = 4500;
        const crackleAmp = ctx.createGain();
        crackleAmp.gain.value = 0.09;
        crackle.connect(crackleTone).connect(crackleAmp).connect(out);
        crackle.start();
    }

    // --- helpers ------------------------------------------------------------

    private pickNote(chord: number[]) {
        const tones = new Set(chord.map((n) => n % 12));
        const weighted: number[] = [];
        for (const n of MELODY) {
            if (n === this.lastBell) continue;
            const w = tones.has(n % 12) ? 3 : 1;
            for (let i = 0; i < w; i++) weighted.push(n);
        }
        this.lastBell = weighted[Math.floor(Math.random() * weighted.length)];
        return this.lastBell;
    }

    private bus(level: number, to: AudioNode, send: number) {
        const g = this.ctx.createGain();
        g.gain.value = level;
        g.connect(to);
        if (send > 0) {
            const s = this.ctx.createGain();
            s.gain.value = send;
            g.connect(s).connect(this.reverbSend);
        }
        return g;
    }

    private osc(type: OscillatorType, freq: number) {
        const o = this.ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        return o;
    }

    private noiseSource() {
        const n = this.ctx.createBufferSource();
        n.buffer = this.noise;
        return n;
    }

    private run(sources: AudioScheduledSourceNode[], start: number, stop: number) {
        for (const s of sources) {
            if (s instanceof AudioBufferSourceNode) s.start(start, Math.random() * 1.5);
            else s.start(start);
            s.stop(stop);
        }
    }

    private makeNoise(seconds: number) {
        const rate = this.ctx.sampleRate;
        const b = this.ctx.createBuffer(1, Math.floor(rate * seconds), rate);
        const d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
    }

    private makeImpulse(seconds: number) {
        const rate = this.ctx.sampleRate;
        const len = Math.floor(rate * seconds);
        const b = this.ctx.createBuffer(2, len, rate);
        for (let c = 0; c < 2; c++) {
            const d = b.getChannelData(c);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
        }
        return b;
    }
}

/**
 * The player behind the sound button. Browsers only allow audio after a
 * click or key press, so start() must be called from one. With `file` set it
 * loops that track instead of the generated band.
 */
export function createMusic(file: string | null): Music {
    let ctx: AudioContext | null = null;
    let master: GainNode | null = null;
    let fx: GainNode | null = null;
    let band: Band | null = null;
    let track: HTMLAudioElement | null = null;
    let playing = false;
    let pausedByTab = false;
    let timer = 0;
    let step = 0;
    let nextTime = 0;
    let token = 0;

    const setup = () => {
        ctx = new AudioContext({ latencyHint: 'playback' });
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
        fx = ctx.createGain();
        fx.gain.value = 0.8;
        fx.connect(ctx.destination);
        if (file) {
            track = new Audio(file);
            track.loop = true;
            track.preload = 'auto';
            ctx.createMediaElementSource(track).connect(master);
        } else {
            band = new Band(ctx, master);
        }
    };

    const tick = () => {
        if (!ctx || !band) return;
        while (nextTime < ctx.currentTime + 0.3) {
            band.play(step, nextTime);
            nextTime += STEP;
            step++;
        }
    };

    const fade = (to: number, seconds: number) => {
        if (!ctx || !master) return;
        const g = master.gain;
        const now = ctx.currentTime;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(to, now + seconds);
    };

    const music: Music = {
        get playing() { return playing; },
        get effects() { return ctx && fx && playing ? { ctx, out: fx } : null; },
        async start() {
            if (playing) return;
            if (!ctx) setup();
            playing = true;
            token++;
            await ctx!.resume();
            if (track) {
                await track.play().catch(() => {});
            } else {
                nextTime = Math.max(nextTime, ctx!.currentTime + 0.06);
                clearInterval(timer);
                timer = window.setInterval(tick, 50);
                tick();
            }
            fade(file ? 0.9 : VOLUME, FADE_IN);
        },
        stop() {
            if (!playing || !ctx) return;
            playing = false;
            const mine = ++token;
            fade(0, FADE_OUT);
            window.setTimeout(() => {
                if (mine !== token) return; // started again during the fade
                clearInterval(timer);
                track?.pause();
                ctx?.suspend();
            }, FADE_OUT * 1000 + 80);
        },
        async toggle() {
            if (playing) music.stop();
            else await music.start();
            return playing;
        },
    };

    // pause with the tab, pick up again when it comes back
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && playing) {
            pausedByTab = true;
            music.stop();
        } else if (!document.hidden && pausedByTab) {
            pausedByTab = false;
            music.start();
        }
    });

    return music;
}
