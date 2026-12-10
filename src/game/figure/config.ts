// Step 5.1: the small file that describes a character.
//
// public/characters/<id>/character.json sits beside the model. Only "model"
// is required; everything else is worked out from the file and can be
// written down here when the guess is wrong.
import { words } from './humanoid.ts';
import type { BoneKey } from './humanoid.ts';
import type { StateName } from './animator.ts';

export interface CharacterConfig {
  /** Shown while checking the character. */
  name?: string;
  /** The model file, beside this one: .glb, .gltf or .fbx. */
  model: string;
  /** Standing height in metres. The model is scaled to it. */
  height?: number;
  /** The upright pill shape the game collides with, metres. Left out: fitted to the height. */
  capsule?: { radius?: number; height?: number };
  /** More files to take animations from, beside this one. */
  animationFiles?: string[];
  /**
   * Which clip plays for which state: a clip's name, or the name with the ground speed (m/s) it is drawn for.
   * `sway` under 1 takes that share of the swing of the hips and the back out of it (0.4 leaves 40 %): a walk
   * from a library made plainer.
   */
  animations?: Partial<Record<StateName, string | { clip: string; speed?: number; sway?: number }>>;
  /** The character whose animations fill the states this one has no clip for. Left out: the stand-in. false: none. */
  borrow?: string | false;
  /** Bones the automatic matching got wrong: body part → the bone's name in the file. */
  bones?: Partial<Record<BoneKey, string>>;
  /** Who made it and under what licence. */
  credit?: string;
}

/** Words in a clip's name that say nothing about what it is. */
const FILLER = new Set(['loop', 'fwd', 'forward', 'anim', 'animation', 'inplace', 'in', 'place', 'armature', 'mixamo', 'com', 'take', 'layer', 'clip', 'standard', 'basic', 'normal', 'default', 'a', 'the']);

interface Rule { any: string[]; also?: string[]; not?: string[] }
const MOVING = ['back', 'backward', 'backwards', 'left', 'right', 'strafe', 'turn', 'crouch', 'crouching', 'sneak', 'injured', 'carry', 'carrying', 'drunk', 'swim', 'swimming'];
const ARMED = ['sword', 'pistol', 'rifle', 'gun', 'torch', 'spell', 'fight', 'fighting', 'combat', 'aim', 'aiming', 'punch', 'talk', 'talking'];
const GUN = ['pistol', 'gun', 'handgun'];
const RULES: Record<StateName, Rule> = {
  idle: { any: ['idle', 'breathing', 'stand', 'standing'], not: [...MOVING, ...ARMED, 'sit', 'sitting', 'fall', 'falling', 'jump', 'walk', 'run', 'drive', 'driving', 'up', 'to'] },
  walk: { any: ['walk', 'walking'], not: [...MOVING, ...ARMED, 'jump', 'stop', 'start'] },
  run: { any: ['run', 'running', 'jog', 'jogging'], not: [...MOVING, ...ARMED, 'jump', 'stop', 'start', 'fast', 'sprint'] },
  sprint: { any: ['sprint', 'sprinting', 'fast'], not: [...MOVING, ...ARMED, 'jump', 'walk'] },
  jump: { any: ['jump', 'jumping'], not: ['land', 'landing', 'loop', 'idle', 'fall', 'falling', 'walk', 'run', 'running', 'over', 'attack', 'kick', 'down'] },
  fall: { any: ['fall', 'falling', 'air', 'airborne', 'jump'], also: ['fall', 'falling', 'air', 'airborne', 'loop', 'idle'], not: ['land', 'landing', 'death', 'dying', 'back', 'flat', 'start', 'to'] },
  land: { any: ['land', 'landing'], not: ['roll'] },
  enterCar: { any: ['enter', 'entering'], also: ['car', 'vehicle', 'sit', 'sitting', 'seat'] },
  exitCar: { any: ['exit', 'exiting'], also: ['car', 'vehicle', 'sit', 'sitting', 'seat'] },
  drive: { any: ['drive', 'driving'] },
  pistolIdle: { any: GUN, also: ['idle', 'hold', 'holding', 'ready'], not: ['aim', 'aiming', 'shoot', 'shooting', 'fire', 'reload', 'walk', 'run'] },
  aim: { any: ['aim', 'aiming'], also: GUN, not: ['up', 'down', 'walk', 'run', 'shoot', 'shooting', 'fire'] },
  aimUp: { any: ['aim', 'aiming'], also: ['up'] },
  aimDown: { any: ['aim', 'aiming'], also: ['down'] },
  shoot: { any: ['shoot', 'shooting', 'fire', 'firing'], also: GUN, not: ['walk', 'run'] },
  reload: { any: ['reload', 'reloading'], not: ['rifle', 'shotgun'] },
  guard: { any: ['punch', 'boxing', 'fight', 'fighting'], also: ['enter', 'idle', 'guard', 'stance', 'ready'] },
  jab: { any: ['jab'] },
  cross: { any: ['cross', 'hook'], not: ['walk', 'arms'] },
  hitChest: { any: ['hit', 'hurt', 'damage', 'impact'], also: ['chest', 'body', 'torso', 'stomach'] },
  hitHead: { any: ['hit', 'hurt', 'damage', 'impact'], also: ['head', 'face'] },
  die: { any: ['death', 'die', 'dying', 'dead'] },
  crouch: { any: ['crouch', 'crouching', 'cower'], also: ['idle', 'cower'], not: ['walk', 'fwd', 'forward'] },
};

/** Guesses which clip is meant for which state from the clips' names. */
export function guessStates(clipNames: string[]): Partial<Record<StateName, string>> {
  const out: Partial<Record<StateName, string>> = {};
  for (const state of Object.keys(RULES) as StateName[]) {
    const rule = RULES[state];
    let best: string | undefined, bestExtra = Infinity;
    for (const name of clipNames) {
      const all = words(name);
      if (!all.some((x) => rule.any.includes(x))) continue;
      if (rule.also && !all.some((x) => rule.also!.includes(x))) continue;
      if (rule.not && all.some((x) => rule.not!.includes(x))) continue;
      const w = all.filter((x) => !FILLER.has(x) && !/^\d+$/.test(x));
      // The plainest name wins: "Walk" over "Walk Formal".
      const extra = w.filter((x) => !rule.any.includes(x) && !(rule.also ?? []).includes(x)).length + (state === 'run' && w.some((x) => x.startsWith('jog')) ? 0.5 : 0);
      if (extra < bestExtra || (extra === bestExtra && best !== undefined && name.length < best.length)) { best = name; bestExtra = extra; }
    }
    if (best !== undefined) out[state] = best;
  }
  // "Jump" on its own is the jump, not the fall.
  if (out.fall !== undefined && out.fall === out.jump) delete out.fall;
  if (out.run === undefined && out.sprint !== undefined) { out.run = out.sprint; delete out.sprint; }
  return out;
}
