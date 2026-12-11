// Places of the story (Phase 10 onward) and the things the player can do at
// them with E: sit on the bench and save, buy from a list. Spots are in map
// metres (x east, y north) like the views in the manifest.

export interface StoryPlace { id: string; name: string; x: number; y: number; heading: number }

/**
 * Picked on 7 Dec 2026 from the map, for the user to look over (number keys 7–9 jump there):
 * the courtyard is the treed yard off Abashidze with a row of iron garages on its west side; Tako's garage is
 * the yard behind Abashidze reached by the lane from the east; Vano parks at the end of Dariali Lane, where it meets
 * the park. (The road along the top of the park was the first choice, but no lane a car can take leads to it.)
 * On 12 Dec 2026 Vano's spot moved 6 m west, off the corner itself and into the dead end beside the park, to stand
 * behind the open boot of his car (vanoCar.ts), where no traffic passes.
 */
export const STORY_PLACES: StoryPlace[] = [
  { id: 'courtyard', name: 'Courtyard bench', x: -2960, y: 1646, heading: 270 },
  { id: 'tako', name: "Tako's garage", x: -2728, y: 1640, heading: 270 },
  { id: 'vano', name: "Vano's car boot", x: -4016.1, y: 1653.4, heading: 262 },
];

/**
 * Step 14.5: Bombora, the courtyard's dog, sleeps in the parking space beside the cars on the west side of the yard
 * (picked on 8 Dec 2026 from above) and follows the player anywhere within YARD metres of it (the bench is 23 m off).
 * Big (the largest size), sandy (fur shade 1), with a tag in one ear: the looks number of pack.ts.
 */
export const BOMBORA = { x: -2981, y: 1636, heading: 80, yard: 28, looks: 7 + 8 * 1 + 64 };

/**
 * Mission 1: the parking space in the yard that somebody keeps with a chair, beside the car that always stands there
 * (picked on 10 Dec 2026 from above). A car is to stand on the spot facing `heading`; the chair stands at its head.
 */
export const CHAIR_SPACE = { x: -2978.6, y: 1636, heading: 8, chairAhead: 3.1 };

export function storyPlace(id: string): StoryPlace {
  const p = STORY_PLACES.find((s) => s.id === id);
  if (!p) throw new Error(`No story place "${id}"`);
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
