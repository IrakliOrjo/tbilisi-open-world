// People of the street with bodies of their own (made in Meshy, public/characters/<id>). Which one a walker is rides
// in its packed look number (see crowd.ts): 1048576 × kind, kind 0 being the stand-in mannequin in the crowd's
// colours, which nobody on the street wears any more (the user, 2026-12-11: no faceless people). An officer's look
// has no kind of its own: the officer bit picks one of the officers' bodies.

import { personThere } from './kinds.ts';

export interface Passerby {
  /** The character's folder in public/characters. */
  id: string;
  /** An older person walks more slowly. */
  old?: boolean;
  /** A police officer on patrol (step 13.2): worn only by those whose look has the officer bit. */
  officer?: boolean;
}

export const PASSERSBY: readonly Passerby[] = [
  { id: 'woman-trench' },
  { id: 'man-leather' },
  { id: 'grandma', old: true },
  { id: 'student' },
  { id: 'woman-blazer' },
  { id: 'grandpa', old: true },
  { id: 'girl-puffer' },
  { id: 'man-tracksuit' },
  { id: 'officer-man', officer: true },
  { id: 'officer-woman', officer: true },
];
/** Kinds (1 + place in PASSERSBY) of the people of the street, and of the officers. */
const CIVILIANS = PASSERSBY.flatMap((p, i) => (p.officer ? [] : [i + 1]));
const OFFICERS = PASSERSBY.flatMap((p, i) => (p.officer ? [i + 1] : []));

/** The place of the kind in the look number. */
export const PASSERBY = 1048576;
/** The share of the street that is still the mannequin, in its many colours: none. */
export const MANNEQUIN_SHARE = 0;
const OFFICER = 524288;

/** Which body a look wears: 0 the mannequin, else 1 + its place in PASSERSBY. */
export function kindOf(look: number): number {
  // An officer: one of the officers' bodies, chosen by skin and build (police.ts gives officers no more than that).
  if (Math.floor(look / OFFICER) % 2) return OFFICERS.length ? OFFICERS[(Math.floor(look / 256) % 4 + Math.floor(look / 8192) % 8) % OFFICERS.length] : 0;
  const k = Math.floor(look / PASSERBY) % 16;
  return k <= PASSERSBY.length && !PASSERSBY[k - 1]?.officer ? k : 0;
}

/** The passer-by a look wears, if any. */
export function passerbyOf(look: number): Passerby | null {
  const k = kindOf(look);
  return k ? PASSERSBY[k - 1] : null;
}

/** Those of them seen in the street on this visit: at the lowest quality level, fewer kinds (kinds.ts). */
let about: number[] | null = null;

/** A body for someone new on the street, from a random number in [0, 1): the share added to their look. */
export function pickKind(r: number): number {
  if (r < MANNEQUIN_SHARE) return 0;
  about ??= CIVILIANS.filter((k) => personThere(PASSERSBY[k - 1].id));
  return about[Math.min(about.length - 1, Math.floor(((r - MANNEQUIN_SHARE) / (1 - MANNEQUIN_SHARE)) * about.length))] * PASSERBY;
}
