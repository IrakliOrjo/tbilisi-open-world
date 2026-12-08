// Step 13.1: police heat. Five levels. Heat rises only when somebody sees what
// the player does: an ordinary person needs a few seconds to phone it in (and
// cannot if knocked down or gone before then); a patrol that sees it counts at
// once. This file is the bookkeeping only, with no drawing and no physics, so
// the checks can run it without the game; who can see a spot is asked of the
// game through `onlookers`.

export type Crime =
  | 'punch' | 'pistol' | 'theft' | 'flee'
  | 'carjack' | 'shot' | 'rundown'
  | 'wound' | 'kill' | 'officer'
  | 'officerDown';

/**
 * What each thing brings the heat to at least, and how it reads on screen. Done again while the heat is already
 * that high, it adds a third of a level, up to one level above its own: punches alone never bring more than level 2.
 */
export const CRIMES: Record<Crime, { level: number; words: string }> = {
  punch: { level: 1, words: 'a punch' },
  pistol: { level: 1, words: 'a pistol in the open' },
  theft: { level: 1, words: 'a car taken' },
  flee: { level: 2, words: 'running from the police' },
  carjack: { level: 2, words: 'a driver thrown out' },
  shot: { level: 2, words: 'shots fired' },
  rundown: { level: 2, words: 'a person run down' },
  wound: { level: 3, words: 'a person shot' },
  kill: { level: 3, words: 'a person killed' },
  officer: { level: 3, words: 'an officer attacked' },
  officerDown: { level: 4, words: 'an officer down' },
};

export const LEVELS = 5;
/** Seconds an ordinary person needs to phone in what they saw. */
export const CALL = 4;
/** What a crime adds when the heat is already at its level. */
export const STEP = 0.34;

/** Somebody who can see a spot. `key` is whatever the game knows them by (a walker, an officer). */
export interface Onlooker {
  key: object;
  /** An officer or a patrol car: what they see counts at once. */
  patrol: boolean;
  /** Knocked down, dead, or no longer there: they will not report anything. */
  gone: () => boolean;
  /** Reeling from a blow: the call waits. */
  dazed?: () => boolean;
}

/** A person on the phone. */
export interface Call { who: Onlooker; left: number; acts: Map<number, Crime> }

export class Heat {
  /** 0 to 5, with fractions; the level is the whole part. */
  value = 0;
  /** Set by the game: who can see the spot (map metres). `loud` things (a shot) are noticed by people facing away too. */
  onlookers: (x: number, y: number, loud: boolean) => Onlooker[] = () => [];
  /** Called when the level changes: the new level, the old one, and what did it (null when it only ebbed or was cleared). */
  onLevel: ((level: number, was: number, crime: Crime | null) => void) | null = null;
  /** Called when somebody starts to phone, and when a call is given up. */
  onCall: ((who: Onlooker, crime: Crime) => void) | null = null;
  /** People phoning now. */
  readonly calls: Call[] = [];
  /** For the checks: crimes done, crimes that anybody saw, calls made and calls that never got through. */
  done = 0;
  seen = 0;
  reported = 0;
  dropped = 0;
  /** The last thing that raised the heat. */
  last: Crime | null = null;
  /** The heat goes no higher than this level (step 15.9: the story keeps it to 2 in its first act). */
  cap = LEVELS;
  /** Off (?police=0): nothing is counted. */
  on = true;
  private nextAct = 1;
  /** Acts already counted, so that three people phoning about one punch count once. */
  private readonly counted = new Set<number>();
  /** Acts met at all, for `done`. */
  private readonly known = new Set<number>();

  get level(): number {
    return Math.min(LEVELS, Math.floor(this.value + 1e-6));
  }

  /** A number for something that goes on for a while (a pistol held in the open), to give to `commit` each time it is looked at. */
  act(): number {
    return this.nextAct++;
  }

  /**
   * The player has done this at (x, y), map metres. The answer is how many people saw it.
   * `act` ties together several looks at one thing; left out, this is a thing of its own.
   */
  commit(crime: Crime, x: number, y: number, loud = false, act = this.nextAct++): number {
    if (!this.on) return 0;
    if (!this.known.has(act)) { this.known.add(act); this.done++; if (this.known.size > 4000) this.known.clear(); }
    const who = this.onlookers(x, y, loud).filter((o) => !o.gone());
    if (!who.length) return 0;
    if (!this.counted.has(act) && !this.calls.some((c) => c.acts.has(act))) this.seen++;
    if (who.some((o) => o.patrol)) { this.raise(crime, act); return who.length; }
    for (const o of who) {
      let call = this.calls.find((c) => c.who.key === o.key);
      if (!call) {
        this.calls.push((call = { who: o, left: CALL, acts: new Map() }));
        this.onCall?.(o, crime);
      }
      const had = call.acts.get(act);
      if (!had || CRIMES[had].level < CRIMES[crime].level) call.acts.set(act, crime);
    }
    return who.length;
  }

  /** Counts a crime: straight away (a patrol saw it), or when a call gets through. */
  raise(crime: Crime, act = this.nextAct++): void {
    if (!this.on || this.counted.has(act)) return;
    this.counted.add(act);
    if (this.counted.size > 4000) this.counted.clear();
    const { level } = CRIMES[crime], was = this.level, cap = this.cap;
    if (this.value >= cap) return;
    if (this.value < level) this.value = Math.min(cap, level);
    else if (this.value < level + 1) this.value = Math.min(cap, level + 1, this.value + STEP);
    else return;
    this.last = crime;
    if (this.level !== was) this.onLevel?.(this.level, was, crime);
  }

  /** Sets the heat (losing it, a respray, an arrest). */
  set(value: number): void {
    const was = this.level;
    this.value = Math.min(this.cap, Math.max(0, value));
    if (this.value === 0) { this.calls.length = 0; this.last = null; }
    if (this.level !== was) this.onLevel?.(this.level, was, null);
  }

  update(dt: number): void {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const c = this.calls[i];
      if (c.who.gone()) { this.calls.splice(i, 1); this.dropped++; continue; }
      if (c.who.dazed?.()) continue;
      if ((c.left -= dt) > 0) continue;
      this.calls.splice(i, 1);
      this.reported++;
      // The worst first, so that a punch seen with a shooting does not count for more than it should.
      for (const [act, crime] of [...c.acts].sort((a, b) => CRIMES[b[1]].level - CRIMES[a[1]].level)) this.raise(crime, act);
    }
  }
}
