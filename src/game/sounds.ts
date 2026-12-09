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
  /** How much of it goes into the street's echo (0–1): shots ring between the buildings. */
  echo?: number;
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

  // Step S.3: guns and fists. Recordings: the Free Firearm Sound Library and Kenney's Impact Sounds (both CC0).
  'pistol-shot': { bus: 'effects', volume: 1, pitch: 0.03, near: 8, reach: 500, priority: 8, echo: 0.55 },
  /** A shot from further than 40 m: the same pistol recorded from mid distance, less crack and more air. */
  'pistol-shot-far': { bus: 'effects', volume: 0.9, pitch: 0.03, near: 8, reach: 500, priority: 7, echo: 0.7 },
  'pistol-reload': { bus: 'effects', make: () => [synth.pistolReload(1), synth.pistolReload(2)], volume: 0.6, near: 1.5, reach: 25, priority: 6 },
  'pistol-empty': { bus: 'effects', make: () => [synth.pistolEmpty(1), synth.pistolEmpty(2)], volume: 0.6, near: 1.5, reach: 15, priority: 6 },
  'pistol-draw': { bus: 'effects', make: () => [synth.pistolDraw(1), synth.pistolDraw(2)], volume: 0.45, near: 1.5, reach: 12, priority: 5 },
  'pistol-holster': { bus: 'effects', make: () => [synth.pistolHolster(1), synth.pistolHolster(2)], volume: 0.4, near: 1.5, reach: 12, priority: 5 },
  'bullet-glass': { bus: 'effects', volume: 0.7, pitch: 0.08, near: 2, reach: 80, priority: 7, echo: 0.1 },
  'bullet-metal': { bus: 'effects', volume: 0.7, pitch: 0.08, near: 2, reach: 80, priority: 7, echo: 0.1 },
  'bullet-wall': { bus: 'effects', volume: 0.55, pitch: 0.1, near: 2, reach: 70, priority: 6, echo: 0.1 },
  'bullet-body': { bus: 'effects', volume: 0.6, pitch: 0.08, near: 2, reach: 40, priority: 6 },
  'punch-swing': { bus: 'effects', make: () => [synth.punchSwing(1), synth.punchSwing(2), synth.punchSwing(3)], volume: 0.35, pitch: 0.1, near: 1.5, reach: 15, priority: 5 },
  'punch-hit': { bus: 'effects', volume: 0.75, pitch: 0.08, near: 2, reach: 40, priority: 7 },
  /** Somebody hurt crying out: waits for recorded voices (yours, or friends'). */
  'cry': { bus: 'effects', volume: 0.7, pitch: 0.06, near: 3, reach: 60, priority: 6 },
} satisfies Record<string, SoundDef>;

export type SoundName = keyof typeof SOUNDS;
