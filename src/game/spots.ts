// Places of the game and the things the player can do at them with E: buy
// from a list, stroke a dog. Spots are in map
// metres (x east, y north) like the views in the manifest.

export interface Place { id: string; name: string; x: number; y: number; heading: number }

/** The garage is the yard behind Abashidze reached by the lane from the east (picked on 7 Dec 2026 from the map). */
export const PLACES: Place[] = [
  { id: 'garage', name: 'Garage', x: -2728, y: 1640, heading: 270 },
];

/**
 * Step 14.5: Bombora, the courtyard's dog, sleeps in the parking space beside the cars on the west side of the yard
 * (picked on 8 Dec 2026 from above) and follows the player anywhere within YARD metres of it (the bench is 23 m off).
 * Big (the largest size), sandy (fur shade 1), with a tag in one ear: the looks number of pack.ts.
 */
export const BOMBORA = { x: -2981, y: 1636, heading: 80, yard: 28, looks: 7 + 8 * 1 + 64 };

export function placeNamed(id: string): Place {
  const p = PLACES.find((s) => s.id === id);
  if (!p) throw new Error(`No place "${id}"`);
  return p;
}

/** Something to do at a spot: E does it while the player stands within `reach` metres. */
export interface Action {
  x: number;
  y: number;
  reach: number;
  /** The words beside the key, e.g. "rest and save". */
  label: string;
  /** On foot only (the default), or at the wheel too. */
  inCar?: boolean;
  /** Can it be done now? Leave out for always. */
  when?: () => boolean;
  act: () => void;
}

export class Actions {
  readonly list: Action[] = [];

  add(a: Action): Action {
    this.list.push(a);
    return a;
  }

  remove(a: Action): void {
    const i = this.list.indexOf(a);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** The nearest action within reach of a point (map metres), or null. */
  at(x: number, y: number, inCar: boolean): Action | null {
    let best: Action | null = null, near = Infinity;
    for (const a of this.list) {
      if (inCar && !a.inCar) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d <= a.reach && d < near && (a.when?.() ?? true)) { near = d; best = a; }
    }
    return best;
  }
}
