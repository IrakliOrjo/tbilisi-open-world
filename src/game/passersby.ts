// People of the street with bodies of their own (made in Meshy, public/characters/<id>), beside the stand-in
// mannequin in the crowd's colours. Which one a walker is rides in its packed look number (see crowd.ts):
// 1048576 × kind, kind 0 being the mannequin. Officers are always the mannequin, in uniform.

export interface Passerby {
  /** The character's folder in public/characters. */
  id: string;
  /** An older person walks more slowly. */
  old?: boolean;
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
];

/** The place of the kind in the look number. */
export const PASSERBY = 1048576;
/** The share of the street that is still the mannequin, in its many colours. */
export const MANNEQUIN_SHARE = 0.25;
const OFFICER = 524288;

/** Which body a look wears: 0 the mannequin, else 1 + its place in PASSERSBY. */
export function kindOf(look: number): number {
  if (Math.floor(look / OFFICER) % 2) return 0;
  const k = Math.floor(look / PASSERBY) % 16;
  return k <= PASSERSBY.length ? k : 0;
}

/** The passer-by a look wears, if any. */
export function passerbyOf(look: number): Passerby | null {
  const k = kindOf(look);
  return k ? PASSERSBY[k - 1] : null;
}

/** A body for someone new on the street, from a random number in [0, 1): the share added to their look. */
export function pickKind(r: number): number {
  if (r < MANNEQUIN_SHARE) return 0;
  return (1 + Math.min(PASSERSBY.length - 1, Math.floor(((r - MANNEQUIN_SHARE) / (1 - MANNEQUIN_SHARE)) * PASSERSBY.length))) * PASSERBY;
}
