// Step S3.4: experience and levels. Every paid ride gives experience: so much for the ride, so much a kilometre,
// and more for four or five stars. Enough of it makes the next level; the level and the way to the next show in
// the app (T) and on the day's screen. Kept in the browser beside the app's history; a new game starts it again,
// and it stays when the owner takes the car back.
//
// Step S3.5: each level gives a point, spent in the app on a perk: seeing where a ride goes before taking it, a
// lower commission, longer rides, bigger tips. Some can be taken more than once.
import { COMMISSION } from './rides.ts';
import type { Rides, Trip } from './rides.ts';
import type { Words } from './words.ts';

/** Experience for a paid ride: for the ride itself, for each kilometre of it, and on top by the stars it got (index 1 to 5). */
export const XP = { ride: 10, perKm: 5, stars: [0, 0, 0, 0, 2, 5] };
/** The experience it takes in all to stand at a level: 0, 100, 300, 600, 1000, … (a day of twenty good rides is some 450). */
export const levelAt = (level: number): number => 50 * (level - 1) * level;
const KEPT = 'taxi.career';

/** Step S3.5: the perks: what each is called, how many times it can be taken, and what it says of itself having been taken `n` times. */
export type PerkId = 'sees' | 'commission' | 'longer' | 'tips';
export const PERK = { commission: 0.02, longer: 300, tips: 0.25 };
export const PERKS: { id: PerkId; name: string; most: number; what: (n: number) => string }[] = [
  { id: 'sees', name: 'See the destination', most: 1, what: () => 'requests show where the ride goes and what it pays' },
  { id: 'commission', name: 'Lower commission', most: 3, what: (n) => `the app keeps ${Math.round((COMMISSION - PERK.commission * n) * 100)}% of a fare` },
  { id: 'longer', name: 'Longer rides', most: 2, what: (n) => `no ride shorter than ${((450 + PERK.longer * n) / 1000).toFixed(2).replace(/0$/, '')} km` },
  { id: 'tips', name: 'Bigger tips', most: 2, what: (n) => `tips are ${Math.round(PERK.tips * n * 100)}% bigger` },
];

export class Career {
  xp = 0;
  /** Step S3.5: how many times each perk has been taken. */
  perks: Record<PerkId, number> = { sees: 0, commission: 0, longer: 0, tips: 0 };

  protected readonly rides: Rides;
  protected readonly words: Words;

  constructor(rides: Rides, words: Words) {
    this.rides = rides;
    this.words = words;
    this.restore();
    this.apply();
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
    if (now > was) this.words.message('Taxi', `Level ${now}.${this.points > 0 ? ' Open the app (T) and choose a perk.' : ''}`);
    this.keep();
  }

  /** Step S3.5: points not yet spent: one for each level made, less the perks taken (none once every perk is taken in full). */
  get points(): number {
    const taken = PERKS.reduce((n, p) => n + this.perks[p.id], 0), open = PERKS.reduce((n, p) => n + p.most, 0) - taken;
    return Math.max(0, Math.min(open, this.level - 1 - taken));
  }

  /** The perks that can be taken now, in the order of their number keys. */
  get choices(): typeof PERKS {
    return this.points > 0 ? PERKS.filter((p) => this.perks[p.id] < p.most) : [];
  }

  /** Spends a point on a perk. False when there is no point, or the perk is taken in full. */
  choose(id: PerkId): boolean {
    const perk = this.choices.find((p) => p.id === id);
    if (!perk) return false;
    const n = ++this.perks[id];
    this.apply();
    this.words.message('Taxi', `${perk.name}: ${perk.what(n)}.`);
    this.keep();
    return true;
  }

  /** The perks become the terms the rides are driven on. */
  private apply(): void {
    const P = this.perks;
    this.rides.terms = { sees: P.sees > 0, commission: COMMISSION - PERK.commission * P.commission, longer: PERK.longer * P.longer, tips: 1 + PERK.tips * P.tips };
  }

  /** A new game: level 1. */
  reset(): void {
    this.xp = 0;
    this.perks = { sees: 0, commission: 0, longer: 0, tips: 0 };
    this.apply();
    this.keep();
  }

  protected get kept(): Record<string, unknown> {
    return { xp: this.xp, perks: this.perks };
  }

  protected keep(): void {
    this.rides.changed++;
    try { localStorage.setItem(KEPT, JSON.stringify(this.kept)); } catch { /* private browsing: it lasts for this visit */ }
  }

  protected restore(): Record<string, unknown> | null {
    try {
      const k = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Record<string, unknown> | null;
      if (k && typeof k.xp === 'number' && k.xp >= 0) this.xp = k.xp;
      const perks = (k?.perks ?? {}) as Partial<Record<PerkId, number>>;
      for (const p of PERKS) this.perks[p.id] = Math.max(0, Math.min(p.most, Math.floor(perks[p.id] ?? 0)));
      return k;
    } catch { return null; }
  }
}
