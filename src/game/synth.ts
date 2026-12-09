// Step S.1: sounds made in code. Each is built sample by sample into a plain
// array (no browser needed, so they can be measured from the command line):
// tones made of a few partials with an attack and a decay, and bursts of
// filtered noise. The phone, the mission card, money and the menus use them.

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
