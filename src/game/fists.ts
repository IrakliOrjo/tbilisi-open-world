// Step 8.6: fists. With the pistol put away the left button throws a punch, a
// jab and a cross in turn, at whoever stands in front within arm's reach.
// What it does to them is in peopleSim.ts.
import type { Character } from './character.ts';
import { Figure } from './figure/load.ts';
import type { StateName } from './figure/animator.ts';
import { DOWN, FLOORED } from './peopleSim.ts';
import type { PeopleSim, Walker } from './peopleSim.ts';

/** Seconds from the start of a punch to the moment it lands, and until the next may start. */
const LANDS = 0.16, BETWEEN = 0.42;
/** How far a punch reaches, metres, and how wide (radians either side of straight ahead). */
const REACH = 1.25, WIDE = 0.9;

export class Fists {
  /** Punches thrown and landed since the game began. */
  thrown = 0;
  landed = 0;
  private readonly character: Character;
  private readonly figure: Figure | null;
  private readonly people: () => PeopleSim | null;
  private left = 0;
  private toLand = -1;
  private release = -1;
  private next: StateName = 'jab';

  constructor(character: Character, people: () => PeopleSim | null) {
    this.character = character;
    this.figure = character.visual instanceof Figure ? character.visual : null;
    this.people = people;
  }

  /** Whoever a punch would land on: the nearest person in front, standing. */
  private target(reach: number, wide: number): Walker | null {
    const people = this.people(), p = this.character.position, f = this.character.facing;
    if (!people) return null;
    let best: Walker | null = null, bd = reach;
    for (const w of people.walkers) {
      if (w.state === DOWN || w.state === FLOORED) continue;
      const ox = w.x - p.x, oy = w.y + p.z, d = Math.hypot(ox, oy);
      if (d >= bd || Math.abs(w.z + w.lift - p.y) > 1.2) continue;
      const off = Math.atan2(ox, oy) - f;
      if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > wide) continue;
      best = w; bd = d;
    }
    return best;
  }

  /** The button is pressed. */
  punch(): void {
    if (this.left > 0) return;
    this.left = BETWEEN;
    this.toLand = LANDS;
    this.thrown++;
    // Turns to face whoever is close in front, so the punch goes at them.
    const at = this.target(REACH + 0.6, 1.3), p = this.character.position;
    if (at) this.character.facing = Math.atan2(at.x - p.x, at.y + p.z);
    const animator = this.figure?.animator, name = animator?.has(this.next) ? this.next : animator?.has('jab') ? 'jab' : null;
    if (animator && name) {
      animator.hold(name, 0.06);
      this.release = Math.min(BETWEEN, Math.max(0.25, animator.length(name) * 0.85));
    }
    this.next = this.next === 'jab' ? 'cross' : 'jab';
  }

  /** Each frame. `onFoot` is false in a car or getting into one. */
  update(dt: number, onFoot: boolean): void {
    this.left = Math.max(0, this.left - dt);
    if (this.release >= 0 && (this.release -= dt) < 0) {
      this.release = -1;
      if (onFoot) this.figure?.animator.hold(null, 0.15);
    }
    if (this.toLand >= 0 && (this.toLand -= dt) < 0) {
      this.toLand = -1;
      const at = onFoot ? this.target(REACH, WIDE) : null, p = this.character.position;
      if (at) { this.people()?.punch(at, p.x, -p.z); this.landed++; }
    }
  }
}
