// Step 8.9: the player's own health. A bar on the screen; being hit by a car,
// a hard crash at the wheel and a long fall take from it. At nothing the
// player falls, the picture fades to black, and the game goes on from the
// nearest named place with the bar full again.

import type { Character } from './character.ts';
import type { Driving } from './driving.ts';
import { Figure } from './figure/load.ts';
import type { Vehicle } from './vehicle.ts';

export const FULL = 100;
/** Landing slower than this (m/s) costs nothing: a drop of about five metres. Each m/s over it costs this much. */
const FALL_SAFE = 12, FALL_COST = 9;
/** Losing less speed than this in one frame at the wheel (m/s) costs nothing. Each m/s over it costs this much. */
const CRASH_SAFE = 6, CRASH_COST = 3;
/** A car slower than this (m/s) only shoves. Each m/s over CAR_FREE costs this much. */
const CAR_SLOW = 3, CAR_FREE = 2, CAR_COST = 7;
/** After reaching nothing: when the picture starts to darken, when it is black and the game starts again, and how long it takes to clear. Seconds. */
const DARKEN = 1.3, AGAIN = 3.2, CLEAR = 1.2;

export interface Struck { speed: number; dx: number; dz: number }
export interface Place { name: string; x: number; y: number; heading: number }

export class Health {
  value = FULL;
  /** Seconds since the health ran out; -1 while the player is up. */
  down = -1;
  /** What last took health and how much, and how many times the game has started again: for the checks. */
  last = { cause: '', amount: 0 };
  /** While this says so, no car hurts or shoves the player (a staged scene walks them where it will). */
  staged: (() => boolean) | null = null;
  restarts = 0;
  /** Set by the game: is a moving car upon this spot (game space)? */
  car: ((x: number, z: number) => Struck | null) | null = null;
  /** Set by the game: puts the player on foot at a named place. */
  restart: ((place: Place) => void) | null = null;
  /** Called after a hard crash at the wheel, with what it took from the player (step 12.3: whoever rides along takes as much). */
  crashed: ((amount: number) => void) | null = null;
  /** Called when the game starts again after the player went down (not after an arrest). */
  onKilled: (() => void) | null = null;
  /** Called when the game starts again after an arrest. */
  onArrested: (() => void) | null = null;
  /** Arrested (step 13.3): where the player is let go; null when not under arrest. And how many times, for the checks. */
  private seized: Place | null = null;
  arrests = 0;
  private readonly figure: Figure | null;
  private fallSpeed = 0;
  private wasGrounded = true;
  private spared = 0;
  private clearing = 0;
  private stagger = -1;
  private driven: Vehicle | null = null;
  private readonly was = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private shown = -1;
  private dark = -1;

  private readonly character: Character;
  private readonly driving: Driving;
  private readonly places: readonly Place[];
  private readonly fill: HTMLElement;
  private readonly fade: HTMLElement;

  constructor(character: Character, driving: Driving, places: readonly Place[], fill: HTMLElement, fade: HTMLElement) {
    this.character = character;
    this.driving = driving;
    this.places = places;
    this.fill = fill;
    this.fade = fade;
    this.figure = character.visual instanceof Figure ? character.visual : null;
  }

  /** True while the player lies there and the picture is dark: nothing they press does anything. */
  get out(): boolean {
    return this.down >= 0;
  }

  /** Health back (step 12.4: food, the bench), up to full. Not while down. */
  heal(amount: number): void {
    if (this.down >= 0) return;
    this.value = Math.min(FULL, this.value + amount);
  }

  take(amount: number, cause: string): void {
    if (this.down >= 0 || amount <= 0) return;
    this.value = Math.max(0, this.value - amount);
    this.last = { cause, amount };
    if (this.value > 0) return;
    this.down = 0;
    if (this.driving.stage === 'foot') this.figure?.animator.hold('die', 0.12);
  }

  /** The police have the player (step 13.3): the picture goes dark as when down, and they start again at `place`. */
  arrest(place: Place): void {
    if (this.down >= 0) return;
    this.seized = place;
    this.down = 0;
    this.arrests++;
  }

  /**
   * A blow (step 12.1, a punch): takes `amount` and makes the player reel with `motion` for a moment.
   * `dx`, `dz` (game space) is the way the blow pushes them.
   */
  struck(amount: number, cause: string, motion: 'hitHead' | 'hitChest', dx = 0, dz = 0): void {
    if (this.down >= 0) return;
    this.take(amount, cause);
    if (this.driving.stage !== 'foot') return;
    this.character.push(dx, dz);
    if (this.down < 0 && this.figure?.animator.has(motion)) { this.figure.animator.hold(motion, 0.07); this.stagger = 0.42; }
  }

  /** Each frame, after the character and the cars have moved. */
  update(dt: number): void {
    const c = this.character, p = c.position, stage = this.driving.stage;
    this.spared = Math.max(0, this.spared - dt);
    if (this.stagger >= 0 && (this.stagger -= dt) < 0 && this.down < 0 && stage === 'foot') this.figure?.animator.hold(null, 0.2);

    if (this.down >= 0) {
      this.down += dt;
      if (this.down >= AGAIN) this.again();
    } else if (stage === 'foot') {
      // ---- a long fall
      const s = c.state;
      if (!s.grounded) this.fallSpeed = Math.max(this.fallSpeed, -s.verticalSpeed);
      else {
        if (!this.wasGrounded && this.fallSpeed > FALL_SAFE) this.take((this.fallSpeed - FALL_SAFE) * FALL_COST, 'fall');
        this.fallSpeed = 0;
      }
      this.wasGrounded = s.grounded;
      // ---- a car
      const hit = this.spared > 0 || this.staged?.() ? null : this.car?.(p.x, p.z);
      if (hit) {
        this.spared = 1;
        const shove = Math.min(8, hit.speed + 1.5);
        c.push(hit.dx * shove, hit.dz * shove);
        if (hit.speed >= CAR_SLOW) {
          this.take((hit.speed - CAR_FREE) * CAR_COST, 'car');
          if (this.down < 0 && this.figure?.animator.has('hitChest')) { this.figure.animator.hold('hitChest', 0.08); this.stagger = 0.5; }
        }
      }
      this.driven = null;
    } else {
      this.fallSpeed = 0;
      this.wasGrounded = true;
      // ---- a hard crash: the car loses a great deal of speed between one frame and the next
      const car = stage === 'driving' ? this.driving.car : null, w = this.was;
      if (car) {
        const o = car.object.position, v = car.body.linvel();
        // (Not when the car has just been taken, or put somewhere else with the number keys.)
        if (this.driven === car && Math.hypot(o.x - w.x, o.y - w.y, o.z - w.z) < 4) {
          const lost = Math.hypot(v.x - w.vx, v.y - w.vy, v.z - w.vz);
          if (lost > CRASH_SAFE) { this.take((lost - CRASH_SAFE) * CRASH_COST, 'crash'); this.crashed?.((lost - CRASH_SAFE) * CRASH_COST); }
        }
        w.x = o.x; w.y = o.y; w.z = o.z; w.vx = v.x; w.vy = v.y; w.vz = v.z;
      }
      this.driven = car;
    }

    // ---- what shows
    if (this.clearing > 0) this.clearing = Math.max(0, this.clearing - dt);
    const dark = this.down >= 0 ? Math.min(1, Math.max(0, (this.down - DARKEN) / (AGAIN - DARKEN - 0.3))) : this.clearing / CLEAR;
    if (dark !== this.dark) { this.dark = dark; this.fade.style.opacity = dark.toFixed(3); }
    const shown = Math.ceil(this.value);
    if (shown !== this.shown) {
      this.shown = shown;
      this.fill.style.width = `${(100 * shown) / FULL}%`;
      this.fill.classList.toggle('low', shown <= 30);
    }
  }

  /** On from the nearest named place, on foot, unhurt. */
  private again(): void {
    const p = this.character.position;
    let best = this.places[0], near = Infinity;
    for (const place of this.places) {
      const d = Math.hypot(place.x - p.x, place.y + p.z);
      if (d < near) { near = d; best = place; }
    }
    const seized = this.seized;
    this.seized = null;
    if (seized) best = seized;
    this.driving.bail();
    this.figure?.animator.hold(null, 0);
    if (best) this.restart?.(best);
    if (seized) this.onArrested?.(); else this.onKilled?.();
    // (Let go by the police, the player is as they were, or a little better if badly hurt.)
    this.value = seized ? Math.max(this.value, 40) : FULL;
    this.down = -1;
    this.stagger = -1;
    this.fallSpeed = 0;
    this.wasGrounded = true;
    this.spared = 2;
    this.clearing = CLEAR;
    this.restarts++;
  }
}
