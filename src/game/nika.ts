// Nika: one man with a name, made with Meshy (public/characters/nika). For
// now he walks the length of Ilia Chavchavadze Avenue between two spots and
// back, along the sidewalks the people use, stopping a few seconds at each
// end before he turns round. He is not solid and nobody can hurt him yet.
import type * as THREE from 'three/webgpu';
import { loadFigure } from './figure/load.ts';
import type { Figure } from './figure/load.ts';
import type { CharacterState } from './character.ts';
import type { Router } from './route.ts';

/** The two ends of his walk, map metres (as the E key reports them). */
export const NIKA_FROM = { x: -2784, y: 1827 };
export const NIKA_TO = { x: -1986, y: 1799 };
/** Walking speed, m/s, and how long he stands at each end, s. */
const SPEED = 1.35, REST = 4;
/** He faces the point this far ahead along his way, m, so he turns round bends rather than at them. */
const AHEAD = 1.5;

export class Nika {
  readonly figure: Figure;
  readonly object: THREE.Object3D;
  /** Flat [x, map y, height, …] along the walkways, from one end to the other. */
  readonly way: number[];
  /** Metres from the start of the way to each point. */
  private readonly arc: number[];
  readonly length: number;
  /** Who made the model, for the credits line. */
  readonly credit: string;
  /** Metres along the way, and which way he is going (1 towards NIKA_TO). */
  s = 0;
  dir: 1 | -1 = 1;
  /** Seconds left standing at an end. */
  rest = 0;
  /** Radians clockwise from north. */
  facing = 0;
  private readonly state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };

  private constructor(figure: Figure, way: number[], credit: string) {
    this.figure = figure;
    this.object = figure.object;
    this.way = way;
    this.credit = credit;
    this.arc = [0];
    for (let k = 3; k < way.length; k += 3) this.arc.push(this.arc[this.arc.length - 1] + Math.hypot(way[k] - way[k - 3], way[k + 1] - way[k - 2]));
    this.length = this.arc[this.arc.length - 1];
    this.facing = this.headingAt(0, 1);
    this.place();
  }

  /** Loads the model and finds his way; null when the two ends are not joined by walkways. */
  static async load(router: Router): Promise<Nika | null> {
    const way = router.find(NIKA_FROM.x, NIKA_FROM.y, NIKA_TO.x, NIKA_TO.y, false);
    if (!way || way.pts.length < 6) {
      console.warn('Nika: no way along the walkways between his two spots.');
      return null;
    }
    const [figure, credit] = await Promise.all([
      loadFigure('nika'),
      fetch('/characters/nika/character.json').then((r) => r.json() as Promise<{ credit?: string }>).then((c) => c.credit ?? '', () => ''),
    ]);
    return new Nika(figure, way.pts, credit);
  }

  /** Where s metres along the way is: x, map y, height. */
  private at(s: number, out: number[] = [0, 0, 0]): number[] {
    const a = this.arc, w = this.way;
    s = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = a.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a[mid] <= s) lo = mid; else hi = mid;
    }
    const span = a[hi] - a[lo], t = span > 1e-6 ? (s - a[lo]) / span : 0;
    for (let i = 0; i < 3; i++) out[i] = w[lo * 3 + i] + (w[hi * 3 + i] - w[lo * 3 + i]) * t;
    return out;
  }

  /** The way he would face at s going in direction `dir`: towards a point a little ahead. */
  private headingAt(s: number, dir: 1 | -1): number {
    const here = this.at(s), ahead = this.at(s + dir * AHEAD);
    if (Math.hypot(ahead[0] - here[0], ahead[1] - here[1]) < 0.05) return this.facing;
    return Math.atan2(ahead[0] - here[0], ahead[1] - here[1]);
  }

  private place(): void {
    const p = this.at(this.s);
    this.object.position.set(p[0], p[2], -p[1]);
    this.object.rotation.y = -this.facing;
  }

  update(dt: number): void {
    let speed = 0;
    if (this.rest > 0) {
      this.rest -= dt;
      if (this.rest <= 0) this.dir = this.dir === 1 ? -1 : 1;
    } else {
      this.s += this.dir * SPEED * dt;
      speed = SPEED;
      if (this.s >= this.length || this.s <= 0) {
        this.s = Math.max(0, Math.min(this.length, this.s));
        this.rest = REST;
      }
    }
    // Turns smoothly: walking, towards the way ahead; standing at an end, round to face back the way he came.
    const want = this.headingAt(this.s, this.rest > 0 ? (this.dir === 1 ? -1 : 1) : this.dir);
    const turn = Math.atan2(Math.sin(want - this.facing), Math.cos(want - this.facing));
    this.facing += turn * Math.min(1, (this.rest > 0 ? 1.5 : 5) * dt);
    this.state.speed = speed;
    this.figure.update(dt, this.state);
    this.place();
  }
}
