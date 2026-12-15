// Phase S1: the working day. A day is one shift of so many minutes of play. The app shows the time left; when it
// runs out no new requests come, a ride under way is finished, and then the day's screen comes up. Enter begins
// the next day.
//
// Step S1.2: the day's screen is its summary: what passengers paid, what the app kept, tips, each cost of the day,
// what is left of it, the rides, how the rating moved, and the best and the worst review.
//
// Step S1.3: the taxi is leased. Each day's fee is taken at the summary, after any debt from earlier is paid off as
// far as the money goes. What cannot be paid is debt, and a day that ends in debt is an unpaid day: after two in a
// row the owner takes the car back and the driver starts again from day 1.
//
// Step S4.1: the shift runs on the town's clock, from seven in the morning until one at night, and the days are the
// days of a week: the hour and the day say how many ask for a taxi (demand.ts).
//
// Step S4.3: on some days it rains for a few hours (decided in the morning, and said then): more people ask, and
// the road is slippery.
//
// Step S4.4: each day has an earnings goal: what the rides bring (after the app's share, with tips) reaching it, the
// app pays a small bonus at once.
import type { Career } from './career.ts';
import { SHIFT, WEEKDAYS, demandAt, hhmm, nextChange, weekdayOf } from './demand.ts';
import type { Demand } from './demand.ts';
import { lari } from './money.ts';
import type { Money } from './money.ts';
import { STANDING } from './rides.ts';
import type { Rides, Trip } from './rides.ts';
import type { Words } from './words.ts';

/**
 * A working day: how long the shift lasts, s of play, and when the driver is told it is nearly over. Two hours, so
 * that a day earns the 100 to 150 ₾ the user asked for at real fares (it was 15 minutes): about ten rides an hour at
 * some 5.60 ₾ each after the app's share. The time left is saved, so a day can be played over several sittings.
 */
export const DAY = { seconds: 120 * 60, warn: 300 };
/** After the last ride ends the screen waits this long, s, so that the fare and the rating are seen first. */
const PAUSE = 3;
/**
 * Step S1.3: the lease, lari a day, and how many days in a row may end in debt before the car is taken back.
 * (Measured on 2026-12-14: a request is on average 510 m away and 1.6 km long, two or three rides in 15 minutes; a
 * two hour day at about 7 ₾ a ride is some 110 ₾ after the app's share. The fee is about a third of that.)
 */
export const LEASE = { fee: 40, unpaidDays: 2 };
/**
 * Step S1.6: the first big goal: what it costs to buy the car from its owner, lari. A careful day leaves about
 * 60 ₾ after the lease and the charging, so this is some twenty days. A guess: the user has not set it.
 */
export const CAR_PRICE = 1200;
/**
 * Step S4.4: the day's goal: what the driver must earn in the day, lari (the fares after the app's share, tips, and
 * what the app pays for a wait), and the bonus the app pays when it is reached. A day is meant to earn 100 to 150 ₾,
 * so the goal is a good day, not an ordinary one. (A first guess.)
 */
export const GOAL = { earn: 120, bonus: 15 };
/**
 * Step S4.3: the weather: the share of days on which it rains, from which day on (the first is dry), how many hours
 * of the town's clock the rain lasts (between the two), and the hours between which it may begin. (A first guess.)
 */
export const WEATHER = { chance: 0.35, firstDay: 2, hours: [2, 5], begins: [7.5, 21] };

/** What the save keeps of the day. */
export interface DayState {
  /** Which day it is, from 1. */
  number: number;
  /** Seconds of the shift left. */
  left: number;
  /** Step S1.2: the app's sums and the rating as they stood when the day began; and what was spent since, by what on. */
  from?: Start;
  costs?: Record<string, number>;
  /** Step S2.4: how many times each of them was paid (two fines for red lights are one line, "×2"). */
  times?: Record<string, number>;
  /** Step S1.3: days in a row that ended in debt; the day's fee has been taken (the summary is up); the car is the driver's own (no lease). */
  unpaid?: number;
  settled?: boolean;
  owned?: boolean;
  /** Step S4.3: the hours of the town's clock between which it rains today (after midnight counted on from 24); none on a dry day. */
  rain?: { from: number; to: number } | null;
  /** Step S4.4: the bonus paid today for reaching the day's goal, lari (none yet: 0). */
  bonus?: number;
}

interface Start { rides: number; gross: number; commission: number; net: number; tips: number; rating: number; xp?: number }

/** 754 → "12:34". */
export const clock = (seconds: number): string => {
  const s = Math.floor(Math.max(0, seconds)), two = (n: number): string => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

export class Day {
  number = 1;
  left = DAY.seconds;
  /** The day's screen is up: the game waits for Enter. */
  showing = false;
  /** Days in a row that ended with something owed. */
  unpaid = 0;
  /** The car is the driver's own: no lease is taken. */
  owned = false;
  /** The owner has taken the car back (the screen says so): Enter starts again from day 1. */
  taken = false;
  /** Called when the car has been taken back and the driver starts again: the game puts the money and the taxi back to the beginning. */
  onRestart: (() => void) | null = null;
  /** Called when the day's number or its screen changes, e.g. to save. */
  onChange: (() => void) | null = null;

  /** What the day has cost so far, lari, by what it was spent on (the words the payment was noted with). */
  costs: Record<string, number> = {};
  /** Step S2.4: how many payments each of the costs is made of. */
  times: Record<string, number> = {};
  private from: Start;
  private readonly rides: Rides;
  private readonly words: Words;
  private readonly money: Money;
  private readonly career: Career | null;
  private readonly screen: HTMLElement;
  private pause = PAUSE;
  private warned = false;
  /** What the app last called the hour (demand.ts), so that it says when that changes. */
  private called = '';
  /** Step S4.3: when it rains today (hours of the town's clock, on from 24 after midnight), if it does; and whether it was raining a moment ago. */
  rain: { from: number; to: number } | null = null;
  private wet = false;
  /** Step S4.4: the bonus paid today for reaching the day's goal, lari (0: not reached yet). */
  bonus = 0;

  constructor(rides: Rides, words: Words, money: Money, career: Career | null = null) {
    this.career = career;
    this.rides = rides;
    this.words = words;
    this.money = money;
    this.from = this.now();
    rides.onBlocked = () => this.block();
    this.screen = Object.assign(document.createElement('div'), { id: 'day', className: 'panel', hidden: true });
    document.body.append(this.screen);
  }

  /** The shift's time is up (a ride may still be under way). */
  get over(): boolean {
    return this.left <= 0;
  }

  /** Step S4.1: the hour on the town's clock, 0 to 24: the shift begins at SHIFT.from and its time runs through SHIFT.hours of the town's. */
  get hour(): number {
    return this.clock % 24;
  }

  /** The same, counted on past midnight (01:00 is 25), as the day's rain is written. */
  get clock(): number {
    return SHIFT.from + (1 - this.left / DAY.seconds) * SHIFT.hours;
  }

  /** Step S4.3: it is raining now. */
  get raining(): boolean {
    const r = this.rain, h = this.clock;
    return !!r && h >= r.from && h < r.to;
  }

  /** The day's weather, decided in the morning. */
  private forecast(): void {
    const W = WEATHER;
    this.rain = null;
    if (this.number < W.firstDay || Math.random() >= W.chance) return;
    const from = Math.round((W.begins[0] + Math.random() * (W.begins[1] - W.begins[0])) * 4) / 4;
    this.rain = { from, to: Math.min(SHIFT.from + SHIFT.hours, from + W.hours[0] + Math.random() * (W.hours[1] - W.hours[0])) };
  }

  /** The day of the week, 0 for Monday (day 1 is a Monday), and its name. */
  get weekday(): number {
    return weekdayOf(this.number);
  }
  get weekdayName(): string {
    return WEEKDAYS[this.weekday];
  }

  /** How many ask for a taxi now, and what the app makes of it. */
  get demand(): Demand {
    return demandAt(this.weekday, this.hour, this.raining);
  }

  /** What changes next today, and when: for the app's screen. */
  get coming(): { at: number; label: string; surge: number } | null {
    return nextChange(this.weekday, this.hour, this.raining);
  }

  /** The app says what the hour has become: a rush (and what it does to the fares, and until when), or the quiet after one. */
  private announce(): void {
    // Step S4.3: the rain beginning, and stopping.
    const wet = this.raining;
    if (wet !== this.wet) {
      this.wet = wet;
      if (!this.over) this.words.message('Taxi', wet ? 'It has started to rain: more people want a taxi, and the road is slippery. Brake early.' : 'The rain has stopped.');
      // (What the hour is called may change with it: that is not said twice.)
      this.called = this.demand.label;
      return;
    }
    const d = this.demand, was = this.called;
    if (d.label === was) return;
    this.called = d.label;
    // (Nothing is said of the hour the game is opened at, nor of an ordinary hour after a quiet one.)
    if (!was || this.over) return;
    const next = this.coming, until = next ? ` until about ${hhmm(next.at)}` : '';
    if (d.busy) this.words.message('Taxi', `${d.label}: many requests and higher fares${until}.`);
    else if (d.quiet) this.words.message('Taxi', `It has gone quiet: few requests${until}.`);
    else if (was !== 'Quiet') this.words.message('Taxi', 'The rush is over: fares are ordinary again.');
  }

  get state(): DayState {
    return { number: this.number, left: Math.ceil(this.left), from: this.from, costs: this.costs, times: this.times, unpaid: this.unpaid, settled: this.showing, owned: this.owned, rain: this.rain, bonus: this.bonus };
  }

  /** The app's sums and the rating at this moment. */
  private now(): Start {
    const T = this.rides.totals;
    return { rides: T.rides, gross: T.gross, commission: T.commission, net: T.net, tips: T.tips ?? 0, rating: this.rides.rating, xp: this.career?.xp ?? 0 };
  }

  /** Told of every payment the player makes: it is one of the day's costs. */
  spent(why: string, amount: number): void {
    this.costs[why] = Math.round(((this.costs[why] ?? 0) + amount) * 100) / 100;
    this.times[why] = (this.times[why] ?? 0) + 1;
    this.onChange?.();
  }

  /**
   * The day's sums so far, lari: what passengers paid, the app's share, tips, anything else the app paid (a fee for
   * a passenger who never came), what the driver earned in all, the costs in all, and what is left.
   */
  get sums(): { rides: number; gross: number; commission: number; tips: number; fees: number; earned: number; bonus: number; costs: number; left: number } {
    const a = this.from, b = this.now(), r = (n: number): number => Math.round(n * 100) / 100;
    const gross = r(b.gross - a.gross), commission = r(b.commission - a.commission), tips = r(b.tips - a.tips), earned = r(b.net - a.net);
    const costs = r(Object.values(this.costs).reduce((s, c) => s + c, 0));
    return { rides: b.rides - a.rides, gross, commission, tips, fees: r(earned - (gross - commission) - tips), earned, bonus: this.bonus, costs, left: r(earned + this.bonus - costs) };
  }

  /** Step S4.4: the day's goal: what has been earned towards it, what it is, the bonus, and whether it has been reached. */
  get target(): { have: number; of: number; bonus: number; done: boolean } {
    return { have: Math.min(GOAL.earn, Math.max(0, this.sums.earned)), of: GOAL.earn, bonus: GOAL.bonus, done: this.bonus > 0 };
  }

  /** The goal reached: the app pays the bonus, once a day. */
  private reward(): void {
    if (this.bonus > 0 || this.sums.earned < GOAL.earn) return;
    this.bonus = GOAL.bonus;
    this.money.pay(GOAL.bonus, 'Daily goal bonus');
    this.words.message('Taxi', `Daily goal reached: you have earned ${lari(GOAL.earn)} today. The app pays you a bonus of ${lari(GOAL.bonus)}.`);
    this.rides.changed++;
    this.onChange?.();
  }

  /** Step S1.6: the savings goal: what the driver has towards the car's price, and whether it can be bought now (not while something is owed). */
  get goal(): { have: number; price: number; can: boolean; owned: boolean } {
    return { have: Math.min(this.money.value, CAR_PRICE), price: CAR_PRICE, can: !this.owned && this.money.debt <= 0 && this.money.value >= CAR_PRICE, owned: this.owned };
  }

  /** Buys the car: the lease ends. False when it cannot be bought. */
  buy(): boolean {
    if (!this.goal.can || !this.money.spend(CAR_PRICE, 'Your own car')) return false;
    this.owned = true;
    this.unpaid = 0;
    this.words.message('Taxi', 'The car is yours. No more lease: what you earn from now on, you keep.');
    this.onChange?.();
    return true;
  }

  /** The day's rated rides: the best and the worst of them (the worst only when it is another ride and no better). */
  get reviews(): { best: Trip | null; worst: Trip | null } {
    const rated = this.rides.history.filter((t) => t.day === this.number && t.stars);
    if (!rated.length) return { best: null, worst: null };
    // Of equal stars, the one with words; then the newer.
    const score = (t: Trip): number => t.stars! * 2 + (t.review ? 1 : 0);
    const best = rated.reduce((a, t) => (score(t) > score(a) ? t : a)), worst = rated.reduce((a, t) => (t.stars! * 2 - (t.review ? 1 : 0) < a.stars! * 2 - (a.review ? 1 : 0) ? t : a));
    return { best, worst: worst !== best && worst.stars! < 5 ? worst : null };
  }

  /** Puts the day back as it was saved; with nothing saved, the first day begins. */
  restore(s: DayState | undefined): void {
    this.number = Math.max(1, Math.floor(s?.number ?? 1));
    this.left = Math.min(DAY.seconds, Math.max(0, s?.left ?? DAY.seconds));
    this.warned = this.left <= DAY.warn;
    this.called = '';
    this.rain = s?.rain && typeof s.rain.from === 'number' && typeof s.rain.to === 'number' ? { from: s.rain.from, to: s.rain.to } : null;
    this.wet = this.raining;
    this.bonus = Math.max(0, s?.bonus ?? 0);
    this.pause = PAUSE;
    this.showing = false;
    this.screen.hidden = true;
    this.rides.closed = this.left <= 0;
    this.rides.day = this.number;
    this.from = s?.from ?? this.now();
    this.costs = { ...(s?.costs ?? {}) };
    this.times = { ...(s?.times ?? {}) };
    this.unpaid = s?.unpaid ?? 0;
    this.owned = !!s?.owned;
    this.taken = false;
    // Saved with the summary up: it comes up again, and the fee is not taken twice.
    if (s?.settled && this.left <= 0) { this.taken = this.unpaid >= LEASE.unpaidDays; this.showing = true; this.fill(); this.screen.hidden = false; }
  }

  /** Call every frame of play. */
  update(dt: number): void {
    if (this.showing) return;
    this.reward();
    const R = this.rides, busy = (R.stage !== 'free' && R.stage !== 'request') || R.held;
    if (this.left > 0) {
      this.left = Math.max(0, this.left - dt);
      this.announce();
      if (!this.warned && this.left <= DAY.warn) {
        this.warned = true;
        this.words.message('Taxi', `${Math.round(DAY.warn / 60)} minutes of your shift are left.`);
      }
      if (this.left > 0) return;
      // Time is up: nobody new asks, and whoever is in the car or waiting for it is still served.
      R.closed = true;
      if (busy) this.words.message('Taxi', 'Your shift is over. Finish this ride: no new requests will come.');
      return;
    }
    if (busy) { this.pause = PAUSE; return; }
    if ((this.pause -= dt) <= 0) this.end();
  }

  /** Step S3.3: the app has blocked the account for the rest of the day: the shift is over now (the day's screen follows as after any shift). */
  block(): void {
    if (this.showing || this.left <= 0) return;
    this.left = 0;
    this.rides.closed = true;
  }

  /** Ends the day now and shows its screen (also for the checks). */
  end(): void {
    if (this.showing) return;
    this.left = 0;
    this.rides.closed = true;
    this.showing = true;
    this.reward();
    // Old debt first, then today's fee; what the money does not cover is owed.
    this.money.settle('Debt paid');
    if (!this.owned) this.money.charge(LEASE.fee, 'Lease');
    this.unpaid = this.money.debt > 0 ? this.unpaid + 1 : 0;
    this.taken = this.unpaid >= LEASE.unpaidDays;
    this.fill();
    this.screen.hidden = false;
    this.onChange?.();
  }

  /** The next day begins. */
  next(): void {
    if (!this.showing) return;
    if (this.taken) {
      // Back to the beginning: the game sets the money and the car, and day 1 begins.
      this.onRestart?.();
      // (The rides of the days before are no longer "today's".)
      for (const t of this.rides.history) delete t.day;
      this.rides.reinstate();
      this.restore(undefined);
      this.words.message('Taxi', `A new lease, a new start. Day 1, Monday, ${hhmm(SHIFT.from)}: your shift has begun.`);
      this.onChange?.();
      return;
    }
    this.number++;
    this.left = DAY.seconds;
    this.warned = false;
    this.pause = PAUSE;
    this.showing = false;
    this.screen.hidden = true;
    this.rides.closed = false;
    this.rides.day = this.number;
    // (Step S3.3: an account blocked yesterday is open again, and the day's rating is counted from there.)
    this.rides.reinstate();
    this.from = this.now();
    this.costs = {};
    this.times = {};
    this.bonus = 0;
    this.called = '';
    this.forecast();
    this.wet = this.raining;
    this.words.message('Taxi', `Day ${this.number}, ${this.weekdayName}, ${hhmm(SHIFT.from)}. Your shift has begun.${this.rain ? ` Rain is expected from about ${hhmm(this.rain.from)}.` : ''}`);
    this.onChange?.();
  }

  /** While the day's screen is up it takes every key; Enter begins the next day. */
  key(e: KeyboardEvent): boolean {
    if (!this.showing) return false;
    if (e.code === 'Enter' && !e.repeat) this.next();
    return true;
  }

  /** What the day's screen says. */
  protected fill(): void {
    const el = (cls: string, text: string, tag = 'div'): HTMLElement => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    const line = (label: string, value: string, cls = 'line'): HTMLElement => { const d = el(cls, label); d.append(el('side', value, 'span')); return d; };
    const S = this.sums, R = this.rides, rows: HTMLElement[] = [el('head', `Day ${this.number}, ${this.weekdayName}, is over`)];
    rows.push(line('Rides finished', String(S.rides)), line('Passengers paid', lari(S.gross)), line(`The app kept (${S.gross > 0 ? Math.round((S.commission / S.gross) * 100) : Math.round(R.terms.commission * 100)}%)`, `−${lari(S.commission)}`));
    if (S.tips) rows.push(line('Tips', `+${lari(S.tips)}`));
    if (S.fees > 0.005) rows.push(line('Paid by the app for waiting', `+${lari(S.fees)}`));
    rows.push(line('You earned', lari(S.earned)));
    // Step S4.4: the day's goal: the bonus, or how far off it was.
    rows.push(S.bonus ? line(`Daily goal of ${lari(GOAL.earn)} reached: bonus`, `+${lari(S.bonus)}`) : line(`Daily goal of ${lari(GOAL.earn)}`, `${lari(Math.max(0, Math.round((GOAL.earn - S.earned) * 100) / 100))} short`, 'line cost'));
    const costs = Object.entries(this.costs);
    rows.push(el('sub', 'Costs'));
    // (Step S2.4: the fines are costs like the others, each kind on its line with how many there were.)
    for (const [why, sum] of costs) rows.push(line((this.times[why] ?? 1) > 1 ? `${why} ×${this.times[why]}` : why, `−${lari(sum)}`, 'line cost'));
    if (!costs.length) rows.push(line('Nothing spent', '', 'line cost'));
    const total = line('Left of the day', `${S.left < 0 ? '−' : '+'}${lari(Math.abs(S.left))}`, 'total');
    total.lastElementChild!.classList.add(S.left < 0 ? 'minus' : 'plus');
    rows.push(total, line('In hand', lari(this.money.value)));
    if (this.money.debt > 0) {
      rows.push(line('You owe', lari(this.money.debt), 'line cost'));
      rows.push(el('warn', this.taken
        ? `${LEASE.unpaidDays} days in a row ended in debt. The owner has taken the car back. You start again from day 1 with a new lease.`
        : 'The day ended in debt. One more day like this and the owner takes the car back.'));
    }
    const G = this.goal;
    rows.push(G.owned ? line('The car', 'yours: no lease') : line('Towards your own car', `${lari(Math.floor(G.have))} of ${lari(G.price)}`));
    // The rating: where it stood in the morning and where it stands now.
    const was = this.from.rating, is = R.rating, moved = Math.round((is - was) * 100) / 100;
    rows.push(el('sub', 'Rating'), line('Your rating', `★ ${was.toFixed(2)} → ★ ${is.toFixed(2)}${moved ? ` (${moved > 0 ? '+' : '−'}${Math.abs(moved).toFixed(2)})` : ''}`));
    const review = (label: string, t: Trip): HTMLElement => {
      const d = el(`review${t.stars! < 4 ? ' low' : ''}`, '');
      d.append(el('label', `${label} · ${t.name}`), el('stars', `${'★'.repeat(t.stars!)}${'☆'.repeat(5 - t.stars!)}${t.review ? ` “${t.review}”` : ''}`));
      return d;
    };
    // Step S3.4: the level, and the experience the day brought.
    if (this.career) rows.push(line(`Level ${this.career.level}`, `+${this.career.xp - (this.from.xp ?? this.career.xp)} XP today`));
    if (R.blocked) rows.push(el('warn', `The app blocked your account for the rest of the day: your rating fell under ★ ${STANDING.block.toFixed(1)}. Tomorrow you drive on probation, from ★ ${STANDING.probation.toFixed(1)}.`));
    const { best, worst } = this.reviews;
    if (best) rows.push(review(worst ? 'Best review' : 'Review of the day', best));
    if (worst) rows.push(review('Worst review', worst));
    if (!best) rows.push(el('review', 'Nobody rated you today.'));
    const keys = el('keys', this.taken ? ' start again' : ' begin the next day');
    keys.prepend(el('', 'Enter', 'kbd'));
    rows.push(keys);
    this.screen.replaceChildren(...rows);
  }
}
