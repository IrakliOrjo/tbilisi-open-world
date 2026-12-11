// Step S.4: the sound of the player's car. The car has no gears or revs of its
// own, so they are made up here from its speed and the pedal: revs rise in a
// gear and fall at each change up, sooner when the foot is light. The engine is
// two loops of the same engine (synth.engineLoop), one made at low revs and one
// at high, played faster or slower and blended, through a filter that opens
// with the pedal (an engine pulling is brighter than one coasting). Around it:
// the tyres on the road, their squeal in a slide, a flat one slapping, the
// doors, the starter, a worn engine missing, and the horn.
import { ENGINE_REVS } from './synth.ts';
import type { Loop, Sound } from './sound.ts';
import type { SoundName } from './sounds.ts';
import { WORN, type EngineKind, type Vehicle } from './vehicle.ts';

/** Idle and the most revs, by engine. */
const RANGE: Record<EngineKind, readonly [idle: number, top: number]> = {
  petrol4: [850, 6500], old4: [800, 5600], six: [750, 6800], v8: [650, 5800], hybrid: [1000, 5200],
  diesel4: [750, 3600], diesel6: [600, 2600],
};
/** How loud each engine is at the wheel (the V8 loudest, the hybrid's petrol engine quiet). */
const LOUD: Record<EngineKind, number> = { petrol4: 0.32, old4: 0.4, six: 0.32, v8: 0.45, hybrid: 0.22, diesel4: 0.4, diesel6: 0.5 };
/** Seconds a change of gear takes, the pedal off meanwhile. */
const SHIFT = 0.22;
/** The hybrid runs on its motor alone below this speed (m/s, about 25 km/h) with a light foot. */
const ELECTRIC = 7;

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * How an engine at `rpm` with the pedal at `load` (0–1) is played: the volume and speed of its low and high loops and
 * the filter's top. Also used by the listening page's engine tester.
 */
export function engineMix(kind: EngineKind, rpm: number, load: number): { low: number; high: number; lowRate: number; highRate: number; cutoff: number } {
  const [idle, top] = RANGE[kind], [lowRpm, highRpm] = ENGINE_REVS[kind];
  // Blend the two loops: the low one up to its own revs and a little over, the high one beyond.
  const x = clamp01((rpm - lowRpm * 1.1) / (highRpm * 0.85 - lowRpm * 1.1));
  const share = clamp01((rpm - idle) / (top - idle));
  const volume = LOUD[kind] * (0.6 + 0.2 * load + 0.25 * share);
  return { low: volume * Math.cos((x * Math.PI) / 2), high: volume * Math.sin((x * Math.PI) / 2), lowRate: rpm / lowRpm, highRate: rpm / highRpm, cutoff: 550 + 1400 * load + 900 * share };
}

/** Starts the two loops of an engine (silent until set). */
export function engineLoops(sound: Sound, kind: EngineKind): [Loop | null, Loop | null] {
  const k = kind === 'hybrid' ? 'petrol4' : kind;
  return [sound.loop(`engine-${k}-low` as SoundName, { volume: 0, cutoff: 900 }), sound.loop(`engine-${k}-high` as SoundName, { volume: 0, cutoff: 900 })];
}

export { RANGE as ENGINE_RANGE };

/** The engine of one car, while it runs: its loops and its made-up gearbox. */
export class Engine {
  readonly kind: EngineKind;
  rpm: number;
  gear = 1;
  /** The pedal as heard: eased, and lifted while the gear changes. */
  load = 0;
  private shifting = 0;
  /** Below 1 just after a miss (a worn engine), back to 1 quickly. */
  private dip = 1;
  /** Fades in as the engine catches, and out as the hybrid's engine stops. */
  private presence = 0;
  private readonly low: Loop | null;
  private readonly high: Loop | null;
  private readonly speeds: number[];

  constructor(sound: Sound, kind: EngineKind, topSpeed: number) {
    this.kind = kind;
    this.rpm = RANGE[kind][0];
    [this.low, this.high] = engineLoops(sound, kind);
    // The speed at the top of each gear: five gears, six in a fast car or a lorry; the first short, the top long, an easy cruise.
    const n = topSpeed > 40 || kind === 'diesel6' ? 6 : 5;
    this.speeds = Array.from({ length: n }, (_, i) => topSpeed * 1.6 * ((i + 1) / n) ** 1.1);
  }

  /** Revs per m/s in gear `g` (1-based): the top of the range at the top of the gear. */
  private ratio(g: number): number {
    return (RANGE[this.kind][1] * 0.95) / this.speeds[g - 1];
  }

  /** A miss: the sound drops for a moment. */
  miss(): void {
    this.dip = 0.15;
  }

  update(dt: number, car: Vehicle, wanted: number, at: { x: number; y: number; z: number }): void {
    const [idle, top] = RANGE[this.kind], speed = car.speed, fast = Math.abs(speed);
    const t = car.throttle;
    // Pulling: the pedal down the way the car is going (forward, or back in reverse); braking or coasting is no load.
    const pulling = (t > 0 && speed > -0.6) || (t < 0 && speed < 0.6) ? Math.abs(t) : 0;
    const reverse = speed < -0.3 || (t < 0 && speed < 0.6);
    const free = car.wheelsOnGround === 0 || (car.handbraking && fast < 1);
    let target: number;
    if (this.kind === 'hybrid') {
      // A hybrid's engine is not tied to the wheels: its revs follow the pedal, and the speed a little.
      target = idle + pulling * 1600 + fast * 20;
    } else if (free) {
      target = idle + pulling * (top - idle) * 0.5;
    } else if (reverse) {
      target = Math.max(idle + pulling * 700, fast * this.ratio(1) * 1.2);
    } else {
      // Up a gear early, as an ordinary driver does (a key is always the pedal to the floor, so the pedal only moves it a little); down when the revs fall low.
      const up = idle + (top - idle) * (0.3 + 0.15 * pulling), down = idle * 1.4;
      const now = fast * this.ratio(this.gear);
      if (this.shifting <= 0) {
        if (now > up && this.gear < this.speeds.length) { this.gear++; this.shifting = SHIFT; }
        else if (now < down && this.gear > 1) { this.gear--; this.shifting = SHIFT * 0.6; }
      }
      // Pulling away the clutch slips: the revs rise ahead of the wheels.
      target = Math.max(idle, fast * this.ratio(this.gear), this.gear === 1 ? idle + pulling * (top - idle) * 0.12 : 0);
    }
    if (reverse || this.kind === 'hybrid' || free) this.gear = 1;
    this.shifting = Math.max(0, this.shifting - dt);
    const heard = this.shifting > 0 ? 0 : pulling;
    this.load = lerp(this.load, heard, clamp01(dt * (heard > this.load ? 10 : 6)));
    // Revs climb at most so fast, and fall faster (a change of gear drops them at once).
    const rise = (top - idle) * (free ? 1.5 : 0.9) * dt;
    this.rpm = Math.min(top, target > this.rpm ? Math.min(target, this.rpm + rise) : lerp(this.rpm, target, clamp01(dt * 9)));
    this.dip = Math.min(1, this.dip + dt * 6);
    this.presence = lerp(this.presence, wanted, clamp01(dt * (wanted > this.presence ? 3 : 2)));
    const m = engineMix(this.kind, this.rpm, this.load), k = this.dip * this.presence;
    this.low?.set({ volume: m.low * k, rate: m.lowRate, cutoff: m.cutoff, at });
    this.high?.set({ volume: m.high * k, rate: m.highRate, cutoff: m.cutoff, at });
  }

  stop(seconds: number): void {
    this.low?.stop(seconds);
    this.high?.stop(seconds);
  }
}

/** The player's car: call `update` every frame. */
export class CarSound {
  private readonly sound: Sound;
  private car: Vehicle | null = null;
  private stage = 'foot';
  private engine: Engine | null = null;
  /** Seconds until the engine catches after the starter. */
  private starting = 0;
  /** Seconds before a dead engine is tried again. */
  private crankIn = 0;
  private coughIn = 1;
  private roll: Loop | null = null;
  private squeal: Loop | null = null;
  private flap: Loop | null = null;
  private whine: Loop | null = null;
  private horn: Loop | null = null;
  private squealing = 0;
  /** What the checks read: the made-up revs and gear, and how hard the tyres squeal (0–1). */
  readonly state = { rpm: 0, gear: 0, load: 0, squeal: 0, running: false };

  constructor(sound: Sound) {
    this.sound = sound;
  }

  /** `stage` and `car` as Driving has them; `honk` while the horn key is held. */
  update(dt: number, stage: string, car: Vehicle | null, honk: boolean): void {
    const s = this.sound;
    if (car !== this.car) { this.leave(0.3); this.car = car; }
    const was = this.stage;
    this.stage = stage;
    if (!car) { this.state.running = false; return; }
    const o = car.object.position, at = { x: o.x, y: o.y + 0.6, z: o.z };
    // The doors: open as the player reaches the car or starts to climb out, shut as they sit down or stand clear.
    if (stage !== was) {
      if (stage === 'in' || stage === 'out') s.play('door-open', { at });
      if ((stage === 'driving' && was === 'in') || (stage === 'foot' && was === 'out')) s.play('door-shut', { at });
      if (stage === 'driving') this.start(car, was === 'in');
      if (stage === 'out' || stage === 'foot') this.leave(0.5);
    }
    if (stage !== 'driving') return;
    const fast = Math.abs(car.speed), onGround = car.wheelsOnGround > 0;
    // A dead engine: the starter turns it, now and then, while the pedal is down; it does not catch.
    if (car.dead) {
      if (this.engine) { this.engine.stop(0.6); this.engine = null; }
      this.crankIn -= dt;
      if (car.throttle !== 0 && this.crankIn <= 0) { s.play('engine-crank', { at }); this.crankIn = 2.2; }
    } else if (!this.engine) {
      this.engine = new Engine(s, car.handling.engine, car.handling.topSpeed);
      this.starting = 0;
    }
    if (this.engine) {
      this.starting -= dt;
      const hybrid = this.engine.kind === 'hybrid';
      // The hybrid's petrol engine sleeps while it creeps along on its motor.
      const wanted = this.starting > 0 ? 0 : hybrid && fast < ELECTRIC && car.throttle < 0.7 ? 0 : 1;
      this.engine.update(dt, car, wanted, at);
      // Below WORN the engine misses now and then, more the nearer it is to dying.
      if (car.condition < WORN && this.starting <= 0 && (this.coughIn -= dt) <= 0) {
        s.play('engine-cough', { at });
        this.engine.miss();
        const worn = 1 - car.condition / WORN;
        this.coughIn = (0.4 + Math.random() * 2.5) * (1.4 - worn);
      }
      if (hybrid) {
        this.whine ??= s.loop('motor-whine', { volume: 0, at });
        this.whine?.set({ volume: (0.04 + 0.1 * Math.abs(car.throttle)) * Math.min(1, fast / 2), rate: 0.25 + fast / 25, at });
      }
      this.state.rpm = Math.round(this.engine.rpm);
      this.state.gear = this.engine.gear;
      this.state.load = Math.round(this.engine.load * 100) / 100;
    }
    this.state.running = !!this.engine && !car.dead;
    // The tyres on the road: louder and higher with speed.
    this.roll ??= s.loop('tyre-roll', { volume: 0, at });
    this.roll?.set({ volume: onGround ? 0.45 * Math.min(1, fast / 25) ** 1.3 : 0, rate: 0.7 + Math.min(fast, 40) / 45, at });
    // Squeal: sliding sideways, the handbrake at speed, or the wheels spun pulling away hard in a quick car.
    let squeal = Math.max(0, Math.abs(car.slide) - 1.3) / 3.5;
    if (car.handbraking && fast > 4) squeal = Math.max(squeal, 0.45);
    if (car.throttle > 0.9 && car.speed > 0 && car.speed < 5 && car.handling.drive >= 5.3) squeal = Math.max(squeal, 0.3 * (1 - car.speed / 5));
    if (!onGround || fast < 1.5) squeal = 0;
    this.squealing = lerp(this.squealing, Math.min(1, squeal), clamp01(dt * (squeal > this.squealing ? 14 : 6)));
    this.state.squeal = Math.round(this.squealing * 100) / 100;
    if (this.squealing > 0.02) this.squeal ??= s.loop('tyre-squeal', { volume: 0, at });
    this.squeal?.set({ volume: 0.55 * this.squealing, rate: 0.92 + 0.15 * this.squealing + Math.min(fast, 30) / 300, at });
    // A flat tyre slaps once a turn of the wheel (the loop is five slaps a second).
    const flats = car.flat.filter(Boolean).length;
    if (flats && fast > 0.4 && onGround) {
      this.flap ??= s.loop('tyre-flap', { volume: 0, at });
      const turns = fast / (2 * Math.PI * car.shape.wheel * 0.8);
      this.flap?.set({ volume: Math.min(1, 0.35 + 0.15 * flats) * Math.min(1, fast / 3), rate: Math.min(6, turns / 5), at });
    } else this.flap?.set({ volume: 0 });
    // The horn, as long as the key is held: a lorry's and a bus's lower.
    if (honk && !this.horn) this.horn = s.loop(car.handling.mass >= 3000 ? 'horn-low' : 'horn', { volume: 0.55, at });
    else if (!honk && this.horn) { this.horn.stop(0.06); this.horn = null; }
    this.horn?.set({ at });
  }

  /** The starter, and (getting in) a short wait for the engine to catch. A car still running when boarded at once just runs. */
  private start(car: Vehicle, starter: boolean): void {
    if (car.dead) { this.crankIn = 0.4; return; }
    if (starter) this.sound.play('engine-start', { at: car.object.position });
    this.engine?.stop(0.1);
    this.engine = new Engine(this.sound, car.handling.engine, car.handling.topSpeed);
    this.starting = starter ? 0.6 : 0;
  }

  /** Everything off: the engine dies away over `seconds`. */
  private leave(seconds: number): void {
    this.engine?.stop(seconds);
    this.engine = null;
    for (const l of [this.roll, this.squeal, this.flap, this.whine, this.horn]) l?.stop(0.1);
    this.roll = this.squeal = this.flap = this.whine = this.horn = null;
    this.squealing = 0;
  }
}
