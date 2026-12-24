// The floors of the gorges, for the world build and for the game alike: the height map is far too coarse to hold them.
import { pointInRing } from './geom.ts';
import type { Pt } from './geom.ts';

export interface GorgeShape {
  /** What it covers, map metres. */
  rings: { outer: Pt[]; holes: Pt[][] }[];
  /** Points along its length with the height of the floor there [x, y, metres above the sea]. */
  floor: [number, number, number][];
  /** Lines where the floor runs out level on to the land: over the last `blend` metres it comes to the land's height. */
  exits?: [Pt, Pt][];
  blend?: number;
}

const nearestOn = (line: ArrayLike<number>[], x: number, y: number): { d: number; i: number; t: number } => {
  let best = { d: Infinity, i: 0, t: 0 };
  for (let i = 1; i < line.length; i++) {
    const ax = line[i - 1][0], ay = line[i - 1][1], ex = line[i][0] - ax, ey = line[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    const d = Math.hypot(x - ax - ex * t, y - ay - ey * t);
    if (d < best.d) best = { d, i: i - 1, t };
  }
  return best;
};

export class GorgeFloors {
  readonly shapes: GorgeShape[];
  readonly boxes: [number, number, number, number][];
  /** The land with no gorge in it. */
  private readonly land: (x: number, y: number) => number;

  constructor(shapes: GorgeShape[], land: (x: number, y: number) => number) {
    this.shapes = shapes;
    this.land = land;
    this.boxes = shapes.map((g) => {
      const all = g.rings.flatMap((r) => r.outer), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    });
  }

  /** The gorge a point lies in: a later one is cut into those before it. -1 for the land. */
  at(x: number, y: number): number {
    for (let i = this.shapes.length - 1; i >= 0; i--) {
      const b = this.boxes[i];
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (this.shapes[i].rings.some((r) => pointInRing([x, y], r.outer) && !r.holes.some((h) => pointInRing([x, y], h)))) return i;
    }
    return -1;
  }

  floor(i: number, x: number, y: number): number {
    if (i < 0) return this.land(x, y);
    const g = this.shapes[i], f = g.floor, n = nearestOn(f, x, y);
    let h = f.length > 1 ? f[n.i][2] + (f[n.i + 1][2] - f[n.i][2]) * n.t : f[0][2];
    for (const e of g.exits ?? []) {
      const u = Math.min(1, nearestOn(e, x, y).d / (g.blend ?? 8));
      if (u < 1) h += (1 - u * u * (3 - 2 * u)) * (this.land(x, y) - h);
    }
    return h;
  }

  height(x: number, y: number): number { return this.floor(this.at(x, y), x, y); }
}
