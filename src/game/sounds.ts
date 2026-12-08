// Phase S: every sound in the game, by name. The game asks for a sound by its
// name only; what it is made of (code here, or recordings in public/sounds once
// step S.2 brings them) is said here, so a recording can take the place of a
// stand-in without touching anything else.
import * as synth from './synth.ts';

/** The volume groups: each has its own slider. */
export type Bus = 'effects' | 'background' | 'cars' | 'phone';
export const BUSES: readonly Bus[] = ['effects', 'background', 'cars', 'phone'];

export interface SoundDef {
  bus: Bus;
  /** The takes, made in code; one is picked at random each time. Recordings (public/sounds/sounds.json) take their place when there are any; with neither the sound is silent. */
  make?: () => Float32Array[];
  /** 0–1 before the group's own volume. */
  volume?: number;
  /** Each play is pitched up or down at random by up to this share (0.05 = 5 %). */
  pitch?: number;
  /** Placed in the world: full loudness within this many metres, falling off beyond. */
  near?: number;
  /** Not started beyond this many metres. */
  reach?: number;
  /** When too many sounds are playing, the lower ones give way. */
  priority?: number;
}

const one = (f: () => Float32Array) => () => [f()];

export const SOUNDS = {
  'phone-message': { bus: 'phone', make: one(synth.phoneMessage), volume: 0.6, priority: 9 },
  'phone-ring': { bus: 'phone', make: one(synth.phoneRing), volume: 0.55, priority: 9 },
  'phone-calling': { bus: 'phone', make: one(synth.phoneCalling), volume: 0.2, priority: 9 },
  'phone-hang-up': { bus: 'phone', make: one(synth.phoneHangUp), volume: 0.3, priority: 9 },
  'mission-passed': { bus: 'phone', make: one(synth.missionPassed), volume: 0.7, priority: 10 },
  'mission-failed': { bus: 'phone', make: one(synth.missionFailed), volume: 0.75, priority: 10 },
  'money-in': { bus: 'phone', make: one(synth.moneyIn), volume: 0.45, priority: 8 },
  'money-out': { bus: 'phone', make: one(synth.moneyOut), volume: 0.35, priority: 8 },
  'click': { bus: 'phone', make: one(synth.click), volume: 0.3, pitch: 0.04, priority: 8 },
  'refuse': { bus: 'phone', make: one(synth.refuse), volume: 0.25, priority: 8 },
  'objective': { bus: 'phone', make: one(synth.objective), volume: 0.3, priority: 7 },
} satisfies Record<string, SoundDef>;

export type SoundName = keyof typeof SOUNDS;
