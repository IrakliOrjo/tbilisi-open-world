// Step S.1: sounds made in code. Each is built sample by sample into a plain
// array (no browser needed, so they can be measured from the command line):
// tones made of a few partials with an attack and a decay, and bursts of
// filtered noise. The phone, the mission card, money and the menus use them.

import type { EngineKind } from './vehicle.ts';

export const RATE = 48000;

/** A partial of a tone: its frequency as a multiple of the note, its strength, and how much faster than the note it dies away (1 = the same). */
export type Partial = readonly [ratio: number, gain: number, decay?: number];

export interface ToneOptions {
  /** Seconds the note sounds before its release; with no decay it holds at full until then. */
  length: number;
  partials?: readonly Partial[];
  /** Seconds to rise to full. */
  attack?: number;
  /** Seconds for the note to fall to about a third (an exponential decay); Infinity holds it. */
  decay?: number;
  /** Seconds to fade out at the end. */
  release?: number;
  gain?: number;
  /** Two copies this many cents apart, for warmth. */
  detune?: number;
}

/** A deterministic random number generator, so every build of a sound is the same. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Track {
  readonly data: Float32Array;
  constructor(seconds: number) {
    this.data = new Float32Array(Math.ceil(seconds * RATE));
  }

  /** Adds a note of frequency `f` starting at `at` seconds. */
  tone(at: number, f: number, o: ToneOptions): this {
    const partials = o.partials ?? [[1, 1]];
    const attack = Math.max(0.001, o.attack ?? 0.004), decay = o.decay ?? Infinity, release = Math.max(0.002, o.release ?? 0.01);
    const gain = o.gain ?? 1, end = o.length + release;
    const copies = o.detune ? [-o.detune / 2, o.detune / 2] : [0];
    const start = Math.round(at * RATE), n = Math.min(this.data.length - start, Math.ceil(end * RATE));
    for (const cents of copies) {
      const fc = f * 2 ** (cents / 1200), share = gain / copies.length;
      for (const [ratio, g, faster = 1] of partials) {
        const w = 2 * Math.PI * fc * ratio;
        if (fc * ratio >= RATE / 2) continue;
        const tau = decay / faster;
        for (let i = 0; i < n; i++) {
          const t = i / RATE;
          let env = t < attack ? t / attack : Number.isFinite(tau) ? Math.exp(-(t - attack) / tau) : 1;
          if (t > o.length) env *= Math.max(0, 1 - (t - o.length) / release);
          this.data[start + i] += Math.sin(w * t) * g * env * share;
        }
      }
    }
    return this;
  }

  /** Adds a burst of noise passed through a band-pass filter round `centre` Hz (q: how narrow). */
  noise(at: number, o: { length: number; centre: number; q?: number; attack?: number; decay?: number; gain?: number; seed?: number; /** The centre glides to this by the end. */ to?: number }): this {
    const rnd = random(o.seed ?? 1);
    const attack = Math.max(0.0005, o.attack ?? 0.001), decay = o.decay ?? Infinity, gain = o.gain ?? 1;
    // A band-pass biquad (the usual cookbook one, peak gain 1), its centre gliding when `to` is given.
    let b0 = 0, b2 = 0, a1 = 0, a2 = 0;
    const tune = (centre: number): void => {
      const w0 = (2 * Math.PI * Math.min(centre, RATE * 0.45)) / RATE, alpha = Math.sin(w0) / (2 * (o.q ?? 1)), a0 = 1 + alpha;
      b0 = alpha / a0; b2 = -alpha / a0; a1 = (-2 * Math.cos(w0)) / a0; a2 = (1 - alpha) / a0;
    };
    tune(o.centre);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const start = Math.round(at * RATE), n = Math.min(this.data.length - start, Math.ceil((o.length + 0.005) * RATE));
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      if (o.to !== undefined && i % 32 === 0) tune(o.centre * (o.to / o.centre) ** Math.min(1, t / o.length));
      let env = t < attack ? t / attack : Number.isFinite(decay) ? Math.exp(-(t - attack) / decay) : 1;
      if (t > o.length) env *= Math.max(0, 1 - (t - o.length) / 0.005);
      const x = (rnd() * 2 - 1) * env;
      const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      this.data[start + i] += y * gain;
    }
    return this;
  }

  /** Scales the whole track so its loudest sample is at `db` below full scale. */
  level(db = -6): Float32Array {
    let peak = 0;
    for (const v of this.data) peak = Math.max(peak, Math.abs(v));
    if (peak > 0) {
      const k = 10 ** (db / 20) / peak;
      for (let i = 0; i < this.data.length; i++) this.data[i] *= k;
    }
    return this.data;
  }
}

// ---------------------------------------------------------------- the phone, the card, money and menus

/** A small bell: few partials, the upper ones gone quickly. */
const BELL: readonly Partial[] = [[1, 1], [2, 0.3, 1.6], [3, 0.12, 2.5]];
/** A marimba-like bar: the fundamental and its odd high partials, which die fast. */
const BAR: readonly Partial[] = [[1, 1], [3.93, 0.32, 3], [9.2, 0.07, 6]];
/** A small metal bell (inharmonic): a till, a coin. */
const METAL: readonly Partial[] = [[1, 1], [2.76, 0.5, 1.6], [5.4, 0.25, 2.4], [8.93, 0.12, 3.2]];
/** A hollow, reedy tone (odd partials only). */
const REED: readonly Partial[] = [[1, 1], [3, 0.33, 1.6], [5, 0.15, 2.2], [7, 0.07, 3]];

/** A text message: two quick rising notes. */
export function phoneMessage(): Float32Array {
  return new Track(0.85)
    .tone(0, 880, { length: 0.5, partials: BELL, decay: 0.2, release: 0.2 })
    .tone(0.13, 1318.5, { length: 0.5, partials: BELL, decay: 0.24, release: 0.2 })
    .level();
}

/** A call coming in: a little arpeggio on a wooden bar, then a rest (one ring lasts 1.8 s, as the call does). */
export function phoneRing(): Float32Array {
  const t = new Track(1.8);
  const notes = [659.3, 987.8, 830.6, 987.8, 1318.5, 987.8, 830.6, 987.8];
  notes.forEach((f, i) => t.tone(i * 0.15, f, { length: 0.3, partials: BAR, decay: 0.16, release: 0.1, gain: i === 4 ? 1 : 0.8 }));
  return t.level();
}

/** Calling out: the ringing tone heard in the earpiece (425 Hz, as on Georgian lines), one second of it. */
export function phoneCalling(): Float32Array {
  return new Track(1.8).tone(0.05, 425, { length: 1, attack: 0.015, release: 0.015 }).level();
}

/** The call ends: two short falling tones. */
export function phoneHangUp(): Float32Array {
  return new Track(0.3)
    .tone(0, 660, { length: 0.08, partials: [[1, 1], [2, 0.15]], attack: 0.004, release: 0.012 })
    .tone(0.11, 495, { length: 0.08, partials: [[1, 1], [2, 0.15]], attack: 0.004, release: 0.012 })
    .level();
}

/** Mission passed: a rising major arpeggio over a held chord. */
export function missionPassed(): Float32Array {
  const t = new Track(2.8);
  [523.25, 659.26, 783.99, 1046.5].forEach((f, i) => t.tone(i * 0.09, f, { length: 1.6, partials: [[1, 1], [2, 0.45, 1.5], [3, 0.2, 2], [4.2, 0.08, 3]], decay: 0.9, release: 0.5, detune: 6 }));
  for (const f of [261.63, 329.63, 392]) t.tone(0.27, f, { length: 1.6, partials: [[1, 1], [2, 0.3, 1.5], [3, 0.1, 2]], attack: 0.25, decay: 1.4, release: 0.6, gain: 0.35, detune: 10 });
  return t.level();
}

/** Mission failed: three falling low notes, hollow, and a soft thud under the first. */
export function missionFailed(): Float32Array {
  const t = new Track(2.4);
  t.tone(0, 70, { length: 0.4, decay: 0.18, release: 0.1, gain: 0.8 });
  [[0, 233.08], [0.32, 196], [0.64, 185]].forEach(([at, f], i) => t.tone(at, f, { length: i === 2 ? 1.4 : 0.5, partials: REED, decay: i === 2 ? 0.9 : 0.5, release: 0.3, detune: 8 }));
  return t.level();
}

/** Money in: the "ka" of a till drawer, two small bells and a few coins. */
export function moneyIn(): Float32Array {
  const t = new Track(0.95), rnd = random(7);
  t.noise(0, { length: 0.03, centre: 1800, q: 1.5, decay: 0.012, gain: 1.6, seed: 3 });
  t.tone(0.035, 2093, { length: 0.6, partials: METAL, decay: 0.32, release: 0.2 });
  t.tone(0.05, 2637, { length: 0.6, partials: METAL, decay: 0.28, release: 0.2, gain: 0.6 });
  for (let i = 0; i < 5; i++) t.tone(0.07 + rnd() * 0.2, 3000 + rnd() * 3000, { length: 0.1, partials: METAL, decay: 0.04, release: 0.05, gain: 0.15 });
  return t.level();
}

/** Money out: two coins on a counter. */
export function moneyOut(): Float32Array {
  return new Track(0.4)
    .tone(0, 3200, { length: 0.2, partials: METAL, decay: 0.07, release: 0.1 })
    .tone(0.075, 4100, { length: 0.2, partials: METAL, decay: 0.06, release: 0.1, gain: 0.7 })
    .level();
}

/** A menu click: a tick of noise and a tiny blip. */
export function click(): Float32Array {
  return new Track(0.07)
    .noise(0, { length: 0.008, centre: 3500, q: 2, decay: 0.004, gain: 2.5 })
    .tone(0, 1500, { length: 0.03, decay: 0.012, release: 0.01, gain: 0.4 })
    .level();
}

/** Phase S2: caught by a camera: a shutter, two quick clicks. */
export function shutter(): Float32Array {
  return new Track(0.16)
    .noise(0, { length: 0.012, centre: 4200, q: 1.5, decay: 0.006, gain: 2.5 })
    .noise(0.07, { length: 0.016, centre: 2600, q: 1.5, decay: 0.008, gain: 2 })
    .level();
}

/** Refused (not enough money, not allowed): two short low buzzes. */
export function refuse(): Float32Array {
  return new Track(0.25)
    .tone(0, 150, { length: 0.07, partials: REED, release: 0.008 })
    .tone(0.12, 150, { length: 0.07, partials: REED, release: 0.008 })
    .level();
}

/** Something new to do: a soft rising pair. */
export function objective(): Float32Array {
  return new Track(0.6)
    .tone(0, 784, { length: 0.3, partials: BELL, decay: 0.15, release: 0.15 })
    .tone(0.08, 1174.7, { length: 0.35, partials: BELL, decay: 0.18, release: 0.15 })
    .level();
}

// ---------------------------------------------------------------- fists, and the street round a sound

/** A fist through the air: a short rush of noise rising in pitch. */
export function punchSwing(seed = 1): Float32Array {
  return new Track(0.24).noise(0, { length: 0.17, centre: 500, to: 1800, q: 0.9, attack: 0.06, decay: 0.07, seed }).level();
}

/**
 * How a street between buildings answers a loud sound: a few early echoes off the fronts across the way (25 to
 * 190 ms), then a tail that dies away over about 1.3 s, darker as it goes. Two channels, a little different, so
 * the echo has width. Played through the mixer's echo (a convolver), which only some sounds feed.
 */
export function streetEcho(seed = 11): [Float32Array, Float32Array] {
  const len = Math.round(1.6 * RATE);
  return [0, 1].map((ch) => {
    const d = new Float32Array(len), rnd = random(seed + ch * 101);
    // Early echoes: the facades.
    for (let k = 0; k < 7; k++) {
      const at = Math.round((0.025 + rnd() * 0.165) * RATE), g = (0.55 - k * 0.05) * (rnd() < 0.5 ? -1 : 1);
      for (let i = 0; i < 48 && at + i < len; i++) d[at + i] += g * Math.exp(-i / 10) * (rnd() * 2 - 1);
    }
    // The tail: noise falling by 60 dB in 1.3 s, low-passed more and more as it goes.
    let lp = 0;
    for (let i = Math.round(0.04 * RATE); i < len; i++) {
      const t = i / RATE, env = 0.22 * Math.exp((-6.9 * t) / 1.3), k = Math.max(0.04, 0.5 * Math.exp(-t * 2.2));
      lp += k * ((rnd() * 2 - 1) - lp);
      d[i] += lp * env * 2;
    }
    // Fade the very end to nothing.
    for (let i = 0; i < 2400; i++) d[len - 1 - i] *= i / 2400;
    return d;
  }) as [Float32Array, Float32Array];
}

// ---------------------------------------------------------------- the pistol's handling (no recordings of it yet)

/** A small metal click: a tick of noise and two short inharmonic rings. */
function clack(t: Track, at: number, f: number, gain: number, seed: number, ring = 0.012): void {
  t.noise(at, { length: 0.003, centre: f * 1.4, q: 1.8, decay: 0.0015, gain: 2.2 * gain, seed });
  t.tone(at, f, { length: ring * 3, partials: [[1, 1], [1.73, 0.6, 1.5], [2.9, 0.3, 2.2]], attack: 0.0005, decay: ring, release: 0.005, gain: 0.5 * gain });
}

/** The hammer falling on an empty chamber. */
export function pistolEmpty(seed = 1): Float32Array {
  const t = new Track(0.12), r = random(seed);
  clack(t, 0, 3000 + r() * 400, 1, seed, 0.01);
  return t.level();
}

/** Changing the magazine, about 1.2 s: release, the old one out, the new one in, the slide back and forward. */
export function pistolReload(seed = 1): Float32Array {
  const t = new Track(1.4), r = random(seed);
  const j = () => (r() - 0.5) * 0.03;
  clack(t, 0.1 + j(), 2600, 0.45, seed + 1);
  t.noise(0.16 + j(), { length: 0.12, centre: 1400, to: 2600, q: 1.2, attack: 0.02, decay: 0.06, gain: 0.25, seed: seed + 2 });
  // The new magazine in: a dull knock, then its catch.
  t.tone(0.56 + j(), 170, { length: 0.06, partials: [[1, 1], [2.3, 0.4, 2]], attack: 0.001, decay: 0.03, release: 0.02, gain: 0.7 });
  t.noise(0.56, { length: 0.02, centre: 900, q: 1, decay: 0.01, gain: 0.8, seed: seed + 3 });
  clack(t, 0.62 + j(), 2900, 0.8, seed + 4);
  // The slide back, and forward.
  clack(t, 0.95 + j(), 2200, 0.6, seed + 5);
  t.noise(0.96, { length: 0.05, centre: 2600, q: 1.5, decay: 0.025, gain: 0.3, seed: seed + 6 });
  clack(t, 1.07 + j(), 1700, 1, seed + 7, 0.02);
  return t.level();
}

/** The pistol out of the waistband: a rustle and a small click. */
export function pistolDraw(seed = 1): Float32Array {
  const t = new Track(0.4);
  t.noise(0, { length: 0.2, centre: 1400, to: 3200, q: 0.7, attack: 0.06, decay: 0.1, gain: 0.5, seed });
  clack(t, 0.24, 2400, 0.5, seed + 1);
  return t.level();
}

/** The pistol put away: a rustle downward and a soft knock. */
export function pistolHolster(seed = 1): Float32Array {
  const t = new Track(0.4);
  t.noise(0, { length: 0.22, centre: 3000, to: 1200, q: 0.7, attack: 0.04, decay: 0.12, gain: 0.5, seed });
  t.tone(0.22, 220, { length: 0.04, attack: 0.001, decay: 0.025, release: 0.02, gain: 0.35 });
  return t.level();
}

// ---------------------------------------------------------------- the car (step S.4)

/** A band-pass biquad, the cookbook one with a peak gain of 1, as a function of one sample. */
function bandpass(centre: number, q: number): (x: number) => number {
  const w0 = (2 * Math.PI * Math.min(centre, RATE * 0.45)) / RATE, alpha = Math.sin(w0) / (2 * q), a0 = 1 + alpha;
  const b0 = alpha / a0, b2 = -alpha / a0, a1 = (-2 * Math.cos(w0)) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

/** Takes the steady offset out (a gentle high-pass at about 25 Hz), going round twice so a loop's start is settled too. */
function settle(d: Float32Array): void {
  const k = Math.exp((-2 * Math.PI * 25) / RATE);
  let x1 = 0, y1 = 0;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < d.length; i++) {
    const y = k * (y1 + d[i] - x1);
    x1 = d[i]; y1 = y;
    if (pass === 1) d[i] = y;
  }
}

/** Scales to a loudest sample of `db`. */
function peakTo(d: Float32Array, db = -6): Float32Array {
  let p = 0;
  for (const v of d) p = Math.max(p, Math.abs(v));
  if (p > 0) for (let i = 0; i < d.length; i++) d[i] *= 10 ** (db / 20) / p;
  return d;
}

/** Makes a loop of `n` samples from `d` (longer by `fade`): the end over the start, blended at equal power. */
function loopify(d: Float32Array, n: number): Float32Array {
  const fade = d.length - n, out = d.slice(0, n);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    out[i] = d[i] * Math.sin((k * Math.PI) / 2) + d[n + i] * Math.cos((k * Math.PI) / 2);
  }
  return out;
}

/**
 * What an engine is made of: each firing is a knock in the exhaust (`body`, a ringing at that many Hz), a ring in the
 * pipe above it, a burst of combustion noise (`bang`) and, in a diesel, a hard tick (`clatter`). `slots` are where in
 * one engine cycle (two turns) each cylinder fires, its strength and how its bank's pipe is tuned; uneven ones are
 * what makes a V8 burble. `rough`: how much one firing differs from the next; `jitter`: how late or early it comes.
 */
interface EngineVoice {
  slots: readonly (readonly [at: number, gain: number, tune: number])[];
  body: number; decay: number;
  pipe: number; pipeGain: number;
  bang: number; bangGain: number;
  clatter?: number; clatterGain?: number;
  rough: number; jitter: number;
  /** The muffler: everything above this many Hz is taken down (two gentle low-pass passes). */
  muffler: number;
}
const even = (n: number, lumps: readonly number[] = []): EngineVoice['slots'] => Array.from({ length: n }, (_, i) => [i / n, 1 + (lumps[i] ?? 0), 1] as const);
// A cross-plane V8, firing order 1-8-4-3-6-5-7-2 with cylinders 1, 3, 5, 7 on the left bank: L R R L R L L R. The two banks' pipes differ a little.
const V8 = 'LRRLRLLR'.split('').map((b, i) => [i / 8, b === 'L' ? 1 : 0.72, b === 'L' ? 1 : 1.13] as const);

const ENGINES: Record<Exclude<EngineKind, 'hybrid'>, EngineVoice> = {
  petrol4: { slots: even(4, [0, 0.02, -0.02, 0.01]), body: 120, decay: 0.024, pipe: 480, pipeGain: 0.1, bang: 1200, bangGain: 0.02, rough: 0.04, jitter: 0.004, muffler: 900 },
  old4: { slots: even(4, [0.06, -0.08, 0.03, -0.03]), body: 105, decay: 0.022, pipe: 400, pipeGain: 0.15, bang: 1100, bangGain: 0.05, rough: 0.12, jitter: 0.012, muffler: 850 },
  six: { slots: even(6, [0, 0.02, -0.01, 0.01, -0.02, 0.01]), body: 140, decay: 0.02, pipe: 560, pipeGain: 0.08, bang: 1400, bangGain: 0.02, rough: 0.03, jitter: 0.003, muffler: 1000 },
  v8: { slots: V8, body: 85, decay: 0.022, pipe: 340, pipeGain: 0.12, bang: 1000, bangGain: 0.04, rough: 0.05, jitter: 0.006, muffler: 800 },
  diesel4: { slots: even(4, [0, 0.03, -0.03, 0.02]), body: 110, decay: 0.024, pipe: 520, pipeGain: 0.1, bang: 1200, bangGain: 0.05, clatter: 2600, clatterGain: 0.18, rough: 0.05, jitter: 0.005, muffler: 1400 },
  diesel6: { slots: even(6, [0, 0.02, -0.02, 0.02, -0.02, 0.01]), body: 72, decay: 0.026, pipe: 280, pipeGain: 0.15, bang: 900, bangGain: 0.05, clatter: 2300, clatterGain: 0.2, rough: 0.05, jitter: 0.005, muffler: 1200 },
};
/** The revs each kind's two loops are made at (their cycle a whole number of samples): one for low revs, one for high. */
export const ENGINE_REVS: Record<EngineKind, readonly [low: number, high: number]> = {
  petrol4: [1500, 4000], old4: [1500, 4000], six: [1500, 4000], v8: [1500, 4000], hybrid: [1500, 4000],
  diesel4: [1200, 2500], diesel6: [1200, 2500],
};

/** About 1.6 s of an engine turning at `rpm`, made to go round without a seam. */
export function engineLoop(kind: EngineKind, rpm: number, seed = 1): Float32Array {
  const e = ENGINES[kind === 'hybrid' ? 'petrol4' : kind], r = random(seed);
  const cycle = Math.round((RATE * 120) / rpm), cycles = Math.max(4, Math.round((1.6 * RATE) / cycle)), n = cycle * cycles;
  const d = new Float32Array(n);
  // Higher revs: each knock is shorter (the gases move faster), so the firings do not smear into one hum.
  const quick = Math.min(1, 1500 / rpm) ** 0.5;
  const decay = e.decay * quick, pulse = Math.min(Math.round(decay * 6 * RATE), cycle);
  const noiseAt = (centre: number, q: number) => bandpass(centre, q);
  for (let c = 0; c < cycles; c++) {
    for (const [at, gain, tune] of e.slots) {
      const start = Math.round(c * cycle + at * cycle + (r() - 0.5) * 2 * e.jitter * (cycle / e.slots.length));
      const a = gain * (1 + (r() - 0.5) * 2 * e.rough);
      const bang = noiseAt(e.bang * (0.9 + r() * 0.2), 1.2), click = e.clatter ? noiseAt(e.clatter, 2) : null;
      const wb = (2 * Math.PI * e.body * tune) / RATE, wp = (2 * Math.PI * e.pipe * tune) / RATE;
      for (let j = 0; j < pulse; j++) {
        const t = j / RATE, rise = Math.sin(Math.min(1, t / 0.003) * Math.PI / 2);
        let v = Math.sin(wb * j) * Math.exp(-t / decay) * rise;
        v += e.pipeGain * Math.sin(wp * j) * Math.exp(-t / (decay * 0.6)) * rise;
        v += e.bangGain * 3 * bang((r() * 2 - 1) * Math.exp(-t / 0.0025));
        if (click) v += (e.clatterGain ?? 0) * 3 * click((r() * 2 - 1) * Math.exp(-t / 0.0012));
        d[(((start + j) % n) + n) % n] += a * v;
      }
    }
  }
  muffle(d, e.muffler);
  settle(d);
  return peakTo(d);
}

/** Two passes of a one-pole low-pass at `hz`, going round the loop so its start is filtered as its end is. */
function muffle(d: Float32Array, hz: number): void {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  for (let pass = 0; pass < 2; pass++) {
    let y = 0;
    for (let round = 0; round < 2; round++) for (let i = 0; i < d.length; i++) { y += k * (d[i] - y); if (round === 1) d[i] = y; }
  }
}

/** The hybrid taxi's electric motor: a thin whine, made at 1 kHz (played faster or slower with the speed). */
export function motorWhine(): Float32Array {
  const d = new Float32Array(RATE);
  for (let i = 0; i < d.length; i++) {
    const t = i / RATE;
    d[i] = Math.sin(2 * Math.PI * 1000 * t) + 0.35 * Math.sin(2 * Math.PI * 2000 * t) + 0.12 * Math.sin(2 * Math.PI * 3000 * t) + 0.2 * Math.sin(2 * Math.PI * 250 * t);
  }
  return peakTo(d);
}

/** Tyres sliding: a screech of narrow noise round 1 kHz and its overtones, its pitch wandering. 1.5 s, looped. */
export function tyreSqueal(seed = 1): Float32Array {
  const n = Math.round(1.5 * RATE), fade = Math.round(0.25 * RATE), d = new Float32Array(n + fade), r = random(seed);
  const bands = [[950, 1], [1900, 0.45], [2850, 0.15]] as const;
  for (const [f, g] of bands) {
    // The pitch wanders a few per cent, a few times a second.
    const filter = retune(() => 0, f);
    for (let i = 0; i < d.length; i++) {
      if (i % 64 === 0) filter.tune!(f * (1 + 0.04 * Math.sin((2 * Math.PI * 5.3 * i) / RATE + f) + 0.02 * Math.sin((2 * Math.PI * 1.7 * i) / RATE)));
      d[i] += g * filter(r() * 2 - 1);
    }
  }
  // The level flutters as the rubber grips and lets go.
  for (let i = 0; i < d.length; i++) d[i] *= 0.75 + 0.25 * Math.sin((2 * Math.PI * 11 * i) / RATE + Math.sin((2 * Math.PI * 0.9 * i) / RATE) * 3);
  return peakTo(loopify(d, n));
}

/** A band-pass whose centre can be moved while it runs (keeping its memory). */
type Tunable = ((x: number) => number) & { tune?: (f: number) => void };
function retune(f: Tunable, centre: number): Tunable {
  if (f.tune) { f.tune(centre); return f; }
  let b0 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const g: Tunable = (x) => { const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
  g.tune = (c) => { const w0 = (2 * Math.PI * c) / RATE, alpha = Math.sin(w0) / 60, a0 = 1 + alpha; b0 = alpha / a0; b2 = -alpha / a0; a1 = (-2 * Math.cos(w0)) / a0; a2 = (1 - alpha) / a0; };
  g.tune(centre);
  return g;
}

/** The tyres on the road: a low rumble with a little hiss, 2 s, looped. Louder with speed. */
export function tyreRoll(seed = 1): Float32Array {
  const n = 2 * RATE, fade = Math.round(0.3 * RATE), d = new Float32Array(n + fade), r = random(seed);
  const low = bandpass(150, 0.6), mid = bandpass(500, 0.8), hiss = (x: number) => x * 0;
  for (let i = 0; i < d.length; i++) { const x = r() * 2 - 1; d[i] = low(x) * 1 + mid(x) * 0.12 + hiss(x) * 0; }
  settle(d);
  return peakTo(loopify(d, n));
}

/** Step S4.3: rain falling on the street, three seconds going round: a wide hiss with a little body under it. */
export function rain(seed = 7): Float32Array {
  const n = 3 * RATE, fade = Math.round(0.4 * RATE), d = new Float32Array(n + fade), r = random(seed);
  const body = bandpass(700, 0.5), hiss = bandpass(2600, 0.5), air = bandpass(6500, 0.6);
  for (let i = 0; i < d.length; i++) { const x = r() * 2 - 1; d[i] = body(x) * 0.3 + hiss(x) * 0.7 + air(x) * 0.5; }
  settle(d);
  return peakTo(loopify(d, n));
}

/** A flat tyre slapping the road, five times a second (played faster or slower with the wheel). */
export function tyreFlap(seed = 1): Float32Array {
  const t = new Track(1), r = random(seed);
  for (let k = 0; k < 5; k++) {
    const at = k * 0.2;
    t.noise(at, { length: 0.04, centre: 320, q: 0.9, decay: 0.012, gain: 1 + (r() - 0.5) * 0.3, seed: seed + k });
    t.tone(at, 85, { length: 0.05, attack: 0.001, decay: 0.018, release: 0.01, gain: 0.6 });
  }
  return t.level();
}

/** A car door opened: the handle and latch. */
export function doorOpen(seed = 1): Float32Array {
  const t = new Track(0.35);
  clack(t, 0, 1900, 0.5, seed);
  clack(t, 0.07, 1500, 0.7, seed + 1, 0.02);
  t.tone(0.07, 160, { length: 0.05, attack: 0.002, decay: 0.03, release: 0.03, gain: 0.25 });
  return t.level();
}

/** A car door shut: a deep thump and the latch catching. */
export function doorShut(seed = 1): Float32Array {
  const t = new Track(0.45), r = random(seed);
  t.tone(0, 68 + r() * 8, { length: 0.12, partials: [[1, 1], [2.1, 0.5, 1.8], [3.3, 0.2, 2.5]], attack: 0.002, decay: 0.05, release: 0.05, gain: 1 });
  t.noise(0, { length: 0.05, centre: 420, q: 0.8, decay: 0.018, gain: 1.2, seed });
  clack(t, 0.012, 2300, 0.45, seed + 2);
  return t.level();
}

/**
 * A horn held down: two notes a third apart (a car's pair of horns), each a buzz made bright by its trumpet.
 * 1 s, looped; the notes divide 48000 so the loop has no seam. `low` for a lorry or a bus.
 */
export function horn(low = false): Float32Array {
  const d = new Float32Array(RATE), notes = low ? [320, 384] : [400, 500];
  for (const f of notes) {
    for (let k = 1; k * f < 9000; k++) {
      // The buzz (all harmonics, falling), lifted round 2.5 kHz by the trumpet.
      const g = (1 / k) * (1 + 1.5 * Math.exp(-(((k * f - 2500) / 900) ** 2)));
      const w = (2 * Math.PI * k * f) / RATE, ph = k * 0.7;
      for (let i = 0; i < d.length; i++) d[i] += g * Math.sin(w * i + ph);
    }
  }
  return peakTo(d);
}

/** The starter turning the engine over, and (unless `fails`) the engine catching. */
export function engineStart(fails = false, seed = 1): Float32Array {
  const crank = fails ? 0.9 : 0.55, t = new Track(crank + 0.6), r = random(seed);
  // The starter's whirr, and the engine's compressions slowing it about eight times a second.
  for (let k = 0; k * 0.12 < crank; k++) {
    t.noise(k * 0.12, { length: 0.1, centre: 700, q: 1.4, attack: 0.03, decay: 0.05, gain: 0.5, seed: seed + k });
    t.tone(k * 0.12, 150 + r() * 10, { length: 0.08, partials: [[1, 1], [2, 0.5], [3, 0.3]], attack: 0.02, decay: 0.05, release: 0.03, gain: 0.35 });
  }
  if (!fails) {
    // It catches: a few quick firings, then a short rise in revs.
    for (let k = 0; k < 9; k++) {
      const at = crank + k * (0.05 - k * 0.003);
      t.tone(at, 110, { length: 0.03, attack: 0.001, decay: 0.012, release: 0.01, gain: 0.9 });
      t.noise(at, { length: 0.02, centre: 1500, q: 1, decay: 0.004, gain: 0.5, seed: seed + 20 + k });
    }
  }
  return t.level();
}

/** A worn engine missing: a dull pop from the exhaust. */
export function engineCough(seed = 1): Float32Array {
  const t = new Track(0.3), r = random(seed);
  t.tone(0, 70 + r() * 15, { length: 0.08, partials: [[1, 1], [2.3, 0.4, 2]], attack: 0.001, decay: 0.035, release: 0.04, gain: 1 });
  t.noise(0, { length: 0.08, centre: 600, q: 0.7, decay: 0.02, gain: 1.4, seed });
  t.noise(0.1 + r() * 0.04, { length: 0.05, centre: 900, q: 0.8, decay: 0.012, gain: 0.5, seed: seed + 1 });
  return t.level();
}

/**
 * Step S1.7: a car bumping into something: the dull thud of a bumper and a body panel taking it, a short crunch of
 * plastic, and a piece of trim rattling after. Low and soft-edged: nothing of a click in it.
 */
export function bump(seed = 1): Float32Array {
  const t = new Track(0.55), r = random(seed);
  // The weight of the car: a low thump, with enough above it to be heard on small speakers.
  t.tone(0, 82 + r() * 16, { length: 0.16, partials: [[1, 1], [1.62, 0.7, 1.5], [2.45, 0.5, 2], [3.4, 0.3, 2.6], [4.7, 0.15, 3.2]], attack: 0.004, decay: 0.06, release: 0.08, gain: 0.7 });
  // The panel: a hollow knock in the low middle.
  t.noise(0, { length: 0.12, centre: 300 + r() * 80, q: 1, attack: 0.002, decay: 0.04, gain: 4.5, seed });
  // Plastic giving: a short crunch that falls in pitch.
  t.noise(0.004, { length: 0.08, centre: 1100 + r() * 250, to: 480, q: 0.7, attack: 0.002, decay: 0.025, gain: 2.2, seed: seed + 1 });
  // Something loose inside settles.
  t.noise(0.07 + r() * 0.02, { length: 0.03, centre: 1300 + r() * 300, q: 1.4, attack: 0.002, decay: 0.01, gain: 0.5, seed: seed + 2 });
  t.noise(0.13 + r() * 0.03, { length: 0.03, centre: 1000 + r() * 300, q: 1.4, attack: 0.002, decay: 0.01, gain: 0.3, seed: seed + 3 });
  return t.level();
}

/** A tyre bursting: a sharp bang and the rush of air. */
export function tyreBurst(seed = 1): Float32Array {
  const t = new Track(0.5);
  t.noise(0, { length: 0.02, centre: 1800, q: 0.4, decay: 0.006, gain: 2, seed });
  t.tone(0, 60, { length: 0.06, attack: 0.001, decay: 0.03, release: 0.03, gain: 0.8 });
  t.noise(0.005, { length: 0.4, centre: 3500, to: 2000, q: 0.6, attack: 0.005, decay: 0.12, gain: 0.5, seed: seed + 1 });
  return t.level();
}
