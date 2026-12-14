// Step T3: what the taxi app shows. A small mark under the money says whether the driver is online (O switches);
// T opens the app's screen: the sums of all rides (what passengers paid, what the app kept, what is left), how
// many requests were taken, and the last rides one by one.
import { clock } from './day.ts';
import { hhmm } from './demand.ts';
import type { Career } from './career.ts';
import type { Day } from './day.ts';
import { lari } from './money.ts';
import { PERKS } from './career.ts';
import { ACCEPT, STANDING } from './rides.ts';
import type { Rides } from './rides.ts';

/** The app has no name yet (the user will choose one). */
export const APP_NAME = 'Taxi app';

export class TaxiApp {
  /** Step S1.1: the working day, for the time left in the shift. */
  day: Day | null = null;
  /** Step S3.4: the driver's level. */
  career: Career | null = null;
  private readonly rides: Rides;
  private readonly mark: HTMLElement;
  private readonly screen: HTMLElement;
  private shown = -1;
  private markShown = '';

  constructor(rides: Rides) {
    this.rides = rides;
    this.mark = Object.assign(document.createElement('div'), { id: 'app-mark', className: 'panel', hidden: true });
    this.screen = Object.assign(document.createElement('div'), { id: 'app', className: 'panel', hidden: true });
    document.body.append(this.mark, this.screen);
  }

  get open(): boolean {
    return !this.screen.hidden;
  }

  /** T opens and shuts the screen. True when the key was that. */
  key(e: KeyboardEvent): boolean {
    // Step S1.6: with the screen open and the money there, B buys the car.
    if (e.code === 'KeyB' && !e.repeat && this.open && this.day?.goal.can) { this.day.buy(); this.shown = -1; return true; }
    // Step S3.5: with the screen open and a point to spend, the number keys choose a perk.
    const n = /^Digit([1-9])$/.exec(e.code), choice = n && this.open && !e.repeat ? this.career?.choices[Number(n[1]) - 1] : undefined;
    if (choice) { this.career!.choose(choice.id); this.shown = -1; return true; }
    if (e.code !== 'KeyT' || e.repeat) return false;
    this.screen.hidden = !this.screen.hidden;
    this.shown = -1;
    return true;
  }

  /** Call every frame. `visible`: in play, with the screen's panels showing. */
  update(visible: boolean): void {
    const R = this.rides, D = this.day, now = D && !D.over ? D.demand : null;
    // Step S4.1: the day of the week and the hour on the town's clock (the shift ends at one at night), and what the app multiplies fares by at a busy hour.
    const shift = !D ? '' : D.over ? `Day ${D.number} · shift over` : `Day ${D.number} · ${D.weekdayName.slice(0, 3)} ${hhmm(D.hour)}`;
    const busy = `${D && !D.over && D.raining ? 'Rain ' : ''}${now && now.surge > 1 ? `×${now.surge.toFixed(1)}` : ''}`;
    const paused = R.paused > 0 && !R.closed && R.online ? clock(R.paused) : '';
    const mark = !visible ? '' : `${R.online && !R.closed && !paused ? 'on' : 'off'} ${R.rating.toFixed(1)} ${shift} ${busy} ${R.blocked ? 'b' : ''}${paused}`;
    if (mark !== this.markShown) {
      this.markShown = mark;
      this.mark.hidden = !mark;
      this.mark.className = `panel ${mark.split(' ')[0]}`;
      this.mark.replaceChildren(Object.assign(document.createElement('span'), { className: 'dot' }), R.blocked ? 'Blocked ' : R.closed ? 'Closed ' : !R.online ? 'Offline ' : paused ? `Paused ${paused} ` : 'Online ', Object.assign(document.createElement('span'), { className: 'rating', textContent: `★ ${R.rating.toFixed(1)} ` }), ...(shift ? [Object.assign(document.createElement('span'), { className: 'shift', textContent: `· ${shift} ` })] : []), ...(busy ? [Object.assign(document.createElement('span'), { className: 'busy', textContent: `${busy} ` })] : []), Object.assign(document.createElement('kbd'), { textContent: 'O' }));
    }
    // A request needs the room.
    if (!visible || R.stage === 'request') { if (!this.screen.hidden) this.screen.hidden = true; return; }
    // (The time left is part of what the screen shows: it is written again each second.)
    const G = D?.goal ?? null;
    const stamp = R.changed * 1000 + (D ? Math.ceil(D.left) : 0) + Math.ceil(R.paused) * 7919 + (G ? Math.floor(G.have) * 1e7 + (G.owned ? 5e6 : 0) : 0);
    if (this.screen.hidden || this.shown === stamp) return;
    this.shown = stamp;
    const el = (tag: string, cls: string, text = ''): HTMLElement => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    const line = (label: string, value: string): HTMLElement => { const d = el('div', 'line', label); d.append(el('span', 'side', value)); return d; };
    const T = R.totals, share = R.acceptance, standing = R.standing;
    const stands = { top: 'Top driver: Comfort requests, bigger tips', good: R.ratings.length < STANDING.topAfter ? `Good · top driver from ★ ${STANDING.top.toFixed(1)}, after ${STANDING.topAfter} ratings` : share !== null && share < ACCEPT.warn ? `Good · top driver takes ${Math.round(ACCEPT.warn * 100)}% of requests` : `Good · top driver from ★ ${STANDING.top.toFixed(1)}`, warned: `Warning · blocked under ★ ${STANDING.block.toFixed(1)}`, blocked: 'Blocked until tomorrow' }[standing];
    const list = el('div', 'list');
    for (const t of R.history.slice(0, 8)) {
      const what = t.end === 'paid' ? `+${lari(t.net + (t.tip ?? 0))}` : t.end === 'no-show' ? `no-show +${lari(t.net)}` : t.end === 'cancelled' ? 'cancelled' : 'left unpaid';
      const row = el('div', `trip ${t.end}`, t.name);
      row.append(el('span', 'side', what), el('div', 'way', `${t.from} → ${t.to}${t.metres ? ` · ${(t.metres / 1000).toFixed(1)} km` : ''}`));
      if (t.stars) row.append(el('div', `stars${t.stars < 4 ? ' low' : ''}`, `${'★'.repeat(t.stars)}${'☆'.repeat(5 - t.stars)}${t.review ? ` “${t.review}”` : ''}`));
      list.append(row);
    }
    if (!R.history.length) list.append(el('div', 'empty', 'No rides yet.'));
    // Step S1.6: the goal: the car's price, how far the money has got, and the key that buys it.
    const goal: HTMLElement[] = [];
    if (G) {
      const box = el('div', 'goal');
      if (G.owned) box.append(el('div', 'line', 'The car is yours. No lease.'));
      else {
        box.append(line('Your own car', `${lari(Math.floor(G.have))} of ${lari(G.price)}`));
        const bar = el('div', 'bar');
        bar.append(Object.assign(el('div', ''), { style: `width: ${Math.round((G.have / G.price) * 100)}%` }));
        box.append(bar);
        const how = el('div', 'how', G.can ? ' buy the car: the lease ends' : G.have >= G.price ? 'Pay what you owe first.' : 'Save the price and the car is yours: no more lease.');
        if (G.can) how.prepend(el('kbd', '', 'B'));
        box.append(how);
      }
      goal.push(box);
    }
    // Step S4.4: the day's goal: how far today's earnings have got, and the bonus for reaching it.
    const today: HTMLElement[] = [];
    if (D && !D.over) {
      const t = D.target, box = el('div', 'goal today'), bar = el('div', 'bar');
      bar.append(Object.assign(el('div', ''), { style: `width: ${Math.round((t.have / t.of) * 100)}%` }));
      box.append(line("Today's goal", `${lari(Math.floor(t.have))} of ${lari(t.of)}`), bar, el('div', 'how', t.done ? `Reached: the app paid a bonus of ${lari(t.bonus)}.` : `Earn it today and the app pays a bonus of ${lari(t.bonus)}.`));
      today.push(box);
    }
    // Step S3.4: the level, and how far it is to the next.
    const level: HTMLElement[] = [];
    const C = this.career;
    if (C) {
      const P = C.progress, box = el('div', 'level'), bar = el('div', 'bar');
      bar.append(Object.assign(el('div', ''), { style: `width: ${Math.round((P.have / P.of) * 100)}%` }));
      box.append(line(`Level ${C.level}`, `${P.have} of ${P.of} XP`), bar);
      // Step S3.5: the perks taken, and those to choose from while there is a point to spend.
      const have = PERKS.filter((p) => C.perks[p.id] > 0);
      if (have.length) box.append(el('div', 'perks', `Perks: ${have.map((p) => p.what(C.perks[p.id])).join('; ')}.`));
      const choices = C.choices;
      if (choices.length) {
        box.append(el('div', 'choose', `Choose a perk (${C.points} to choose)`));
        choices.forEach((p, i) => {
          const row = el('div', 'perk', ` ${p.name}`);
          row.prepend(el('kbd', '', String(i + 1)));
          row.append(el('div', 'what', p.what(C.perks[p.id] + 1)));
          box.append(row);
        });
      }
      level.push(box);
    }
    // Step S4.1: what the hour is like, and what comes next.
    const hour: HTMLElement[] = [];
    if (D && now) {
      const next = D.coming, box = el('div', `hour${now.busy ? ' busy' : now.quiet ? ' quiet' : ''}`);
      box.append(line(now.label, now.busy ? `fares ×${now.surge.toFixed(1)}` : now.quiet ? 'few requests' : 'ordinary fares'));
      if (next) box.append(el('div', 'next', `From about ${hhmm(next.at)}: ${next.label.toLowerCase()}${next.surge > 1 ? `, fares ×${next.surge.toFixed(1)}` : ''}`));
      // Step S4.3: the rain, while it falls and before it does.
      if (D.raining) box.append(el('div', 'next rain', `Rain until about ${hhmm(D.rain!.to)}: more requests, slippery road`));
      else if (D.rain && D.clock < D.rain.from) box.append(el('div', 'next rain', `Rain expected from about ${hhmm(D.rain.from)}`));
      hour.push(box);
    }
    this.screen.replaceChildren(
      el('div', 'head', APP_NAME),
      ...(D ? [line(`Day ${D.number} · ${D.weekdayName}${D.over ? '' : ` ${hhmm(D.hour)}`}`, D.over ? 'shift over' : `${clock(D.left)} left`)] : []),
      ...hour,
      line('Your rating', R.ratings.length ? `★ ${R.rating.toFixed(2)} · ${R.ratings.length} rating${R.ratings.length > 1 ? 's' : ''}` : '★ 5.00 · no ratings yet'),
      Object.assign(el('div', `standing ${standing}`, stands)),
      ...level,
      line('Rides finished', String(T.rides)),
      line('Passengers paid', lari(T.gross)),
      line(`The app kept (now ${Math.round(R.terms.commission * 100)}%)`, lari(T.commission)),
      line('Tips', lari(T.tips ?? 0)),
      line('You earned', lari(T.net)),
      ...today,
      ...goal,
      line('Requests taken', R.answers.length ? `${Math.round((R.answers.filter(Boolean).length / R.answers.length) * 100)}% of the last ${R.answers.length}` : 'none yet'),
      ...(R.paused > 0 ? [line('Requests paused', clock(R.paused))] : []),
      line('Cancelled by you', String(R.cancelled)),
      el('div', 'sub', 'Last rides'),
      list,
    );
  }
}
