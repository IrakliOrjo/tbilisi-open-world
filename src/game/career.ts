// Step S3.4: experience and levels. Every paid ride gives experience: so much for the ride, so much a kilometre,
// and more for four or five stars. Enough of it makes the next level; the level and the way to the next show in
// the app (T) and on the day's screen. Kept in the browser beside the app's history; a new game starts it again,
// and it stays when the owner takes the car back.
import type { Rides, Trip } from './rides.ts';
import type { Words } from './words.ts';

/** Experience for a paid ride: for the ride itself, for each kilometre of it, and on top by the stars it got (index 1 to 5). */
export const XP = { ride: 10, perKm: 5, stars: [0, 0, 0, 0, 2, 5] };
/** The experience it takes in all to stand at a level: 0, 100, 300, 600, 1000, … (a day of twenty good rides is some 450). */
export const levelAt = (level: number): number => 50 * (level - 1) * level;
const KEPT = 'taxi.career';

export class Career {
  xp = 0;

  protected readonly rides: Rides;
  protected readonly words: Words;

  constructor(rides: Rides, words: Words) {
    this.rides = rides;
    this.words = words;
    this.restore();
    rides.earned = (trip) => this.ride(trip);
  }

  get level(): number {
    let level = 1;
    while (levelAt(level + 1) <= this.xp) level++;
    return level;
  }

  /** How far into the level the driver is, and how long the level is, in experience. */
  get progress(): { have: number; of: number } {
    const level = this.level, from = levelAt(level);
    return { have: this.xp - from, of: levelAt(level + 1) - from };
  }

  /** A paid ride has been rated: what it gives. */
  ride(trip: Trip): number {
    const gain = XP.ride + Math.round((trip.metres / 1000) * XP.perKm) + (XP.stars[trip.stars ?? 0] ?? 0);
    this.gain(gain);
    return gain;
  }

  /** Adds experience (also for the checks), and says so when it makes a level. */
  gain(xp: number): void {
    const was = this.level;
    this.xp += xp;
    const now = this.level;
    if (now > was) this.levelled(was, now);
    this.keep();
  }

  protected levelled(_was: number, now: number): void {
    this.words.message('Taxi', `Level ${now}.`);
  }

  /** A new game: level 1. */
  reset(): void {
    this.xp = 0;
    this.keep();
  }

  protected get kept(): Record<string, unknown> {
    return { xp: this.xp };
  }

  protected keep(): void {
    this.rides.changed++;
    try { localStorage.setItem(KEPT, JSON.stringify(this.kept)); } catch { /* private browsing: it lasts for this visit */ }
  }

  protected restore(): Record<string, unknown> | null {
    try {
      const k = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Record<string, unknown> | null;
      if (k && typeof k.xp === 'number' && k.xp >= 0) this.xp = k.xp;
      return k;
    } catch { return null; }
  }
}
