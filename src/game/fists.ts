// Step 8.6: fists. With the pistol put away the left button throws a punch, a
// jab and a cross in turn, at whoever stands in front within arm's reach.
// What it does to them is in peopleSim.ts, or in fightSim.ts for someone who
// fights back (step 12.1).
import type { Character } from './character.ts';
import { Figure } from './figure/load.ts';
import type { StateName } from './figure/animator.ts';
import { PLAYER_PUNCH } from './fightSim.ts';
import type { Fighter } from './fightSim.ts';
import type { Fighters } from './fighters.ts';
import { DOWN, FLOORED } from './peopleSim.ts';
import type { PeopleSim, Walker } from './peopleSim.ts';

/** Seconds from the start of a punch to the moment it lands, and until the next may start. */
const LANDS = 0.16, BETWEEN = 0.42;
/** How far a punch reaches, metres, and how wide (radians either side of straight ahead). */
const REACH = 1.25, WIDE = 0.9;

type Target = { walker: Walker; fighter?: undefined } | { fighter: Fighter; walker?: undefined };

export class Fists {
  /** Punches thrown and landed since the game began. */
  thrown = 0;
  landed = 0;
  /**
   * Set by the game (step 12.1): a person off the street has just been punched. If they turn to fight, the answer is
   * the fighter they have become (the punch lands on that instead); null when they only stagger and run, as before.
   */
  fightsBack: ((w: Walker) => Fighter | null) | null = null;
  /** Set by the game (step 13.1): a punch has landed on this person off the street, or on this fighter. */
  onLanded: ((walker: Walker | null, fighter: Fighter | null) => void) | null = null;
  /** Phase S: a punch is thrown (its sound through the air). */
  onThrow: (() => void) | null = null;
  private readonly character: Character;
  private readonly figure: Figure | null;
  private readonly people: () => PeopleSim | null;
  private readonly fighters: () => Fighters | null;
  private left = 0;
  private toLand = -1;
  private release = -1;
  private next: StateName = 'jab';

  constructor(character: Character, people: () => PeopleSim | null, fighters: () => Fighters | null = () => null) {
    this.character = character;
    this.figure = character.visual instanceof Figure ? character.visual : null;
    this.people = people;
    this.fighters = fighters;
  }

  /** Whoever a punch would land on: the nearest person in front, standing, off the street or in a fight. */
  private target(reach: number, wide: number): Target | null {
    const people = this.people(), p = this.character.position, f = this.character.facing;
    let best: Target | null = null, bd = reach;
    const inFront = (x: number, y: number): number => {
      const ox = x - p.x, oy = y + p.z, d = Math.hypot(ox, oy);
      if (d >= bd) return Infinity;
      const off = Math.atan2(ox, oy) - f;
      return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > wide ? Infinity : d;
    };
    if (people) for (const w of people.walkers) {
      if (w.state === DOWN || w.state === FLOORED || Math.abs(w.z + w.lift - p.y) > 1.2) continue;
      const d = inFront(w.x, w.y);
      if (d < bd) { best = { walker: w }; bd = d; }
    }
    for (const o of this.fighters()?.near(p.x, -p.z, p.y, reach) ?? []) {
      const d = inFront(o.x, o.y);
      if (d < bd) { best = { fighter: o }; bd = d; }
    }
    return best;
  }

  /** The button is pressed. */
  punch(): void {
    if (this.left > 0) return;
    this.left = BETWEEN;
    this.onThrow?.();
    this.toLand = LANDS;
    this.thrown++;
    // Turns to face whoever is close in front, so the punch goes at them.
    const at = this.target(REACH + 0.6, 1.3), p = this.character.position;
    const who = at ? (at.walker ?? at.fighter) : null;
    if (who) this.character.facing = Math.atan2(who.x - p.x, who.y + p.z);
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
      if (!at) return;
      this.landed++;
      const fighter = at.fighter ?? this.fightsBack?.(at.walker) ?? null;
      this.onLanded?.(at.walker ?? null, at.fighter ?? null);
      if (fighter) this.fighters()?.sim.punch(fighter, p.x, -p.z, PLAYER_PUNCH);
      else this.people()?.punch(at.walker!, p.x, -p.z);
    }
  }
}
