// Step S5.3: things that happen on a ride. Most rides go as asked; on some, one thing does not: the passenger
// changes where they are going, asks the driver to stop and wait two minutes, finds at the end that their wallet is
// at home, leaves a phone on the back seat, or rides with somebody they argue with all the way. What is said is in
// stories/events.ts; the rides (rides.ts) and the talk (talk.ts) do the rest.
import type { Actor } from './actor.ts';
import type { Marker, Markers } from './markers.ts';
import { lari } from './money.ts';
import type { Nav, Spot } from './nav.ts';
import { NAMES } from './rides.ts';
import type { Debt, Kerb, Request, RideStage, Rides } from './rides.ts';
import type { Router } from './route.ts';
import { COUPLES, PARTNERS, PHONE, REDIRECT, WAIT, WALLET } from './stories/events.ts';
import { MANNER } from './stories/index.ts';
import type { Manner } from './stories/index.ts';
import type { Talk } from './talk.ts';
import type { Vehicle } from './vehicle.ts';
import type { Words } from './words.ts';

export type EventKind = 'couple' | 'redirect' | 'wait' | 'wallet' | 'phone';

/**
 * How often each thing happens (the share of rides; one thing a ride at the most), and its numbers. (All of them a
 * first guess.)
 * - A changed destination: asked this far into the ride (a share of its length, between the two), with at least
 *   `left` metres still to go; the new place is this far off by road.
 * - "Wait here": the taxi counts as pulled over when it has stood for `still` seconds within `kerb` metres of a
 *   pavement; they are gone `gone` seconds (one time in `slow` much longer: `long`); the wait adds `pay` lari to the fare.
 * - The wallet: fetching it takes `gone` seconds and `returns` of them come back with it; of those who promise to
 *   send the fare, `honest` do, after `sends` seconds; the others are given up on after `never`.
 * - The phone: found `after` seconds after they got out; `answer` seconds to say yes or no; `back` seconds to bring
 *   it; brought back, they give `tip` lari and five stars; kept, their rating of the ride falls by `stars`.
 */
export const EVENTS = {
  share: { couple: 0.06, redirect: 0.08, wait: 0.08, wallet: 0.05, phone: 0.05 } as Record<EventKind, number>,
  redirect: { at: [0.3, 0.5], left: 250, way: [400, 1800] },
  wait: { at: [0.25, 0.45], left: 250, still: 1.2, kerb: 8, gone: [14, 24], slow: 0.25, long: 45, pay: 1.5 },
  wallet: { gone: [14, 24], returns: 0.8, honest: 0.65, sends: [35, 80], never: 100 },
  phone: { after: [12, 18], answer: 20, back: 240, tip: 5, stars: 2, reach: 12, mark: 8 },
};

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const between = (r: number[]): number => r[0] + Math.random() * (r[1] - r[0]);

export class Events {
  /** For the checks (?event=<kind>): what happens on the next ride. */
  force: EventKind | null = null;
  /** What is to happen on the ride under way, if anything. */
  plan: EventKind | null = null;
  /** How often each thing has happened: for the checks. */
  readonly happened: Record<EventKind, number> = { couple: 0, redirect: 0, wait: 0, wallet: 0, phone: 0 };
  /** Fares promised for later: for the checks. */
  readonly debts: { d: Debt; left: number; pays: boolean }[] = [];
  /** The phone left behind: where things stand with it ('quiet': not yet found; 'card': the driver is asked; 'return': on the way back with it). */
  phone: { q: Request; phase: 'quiet' | 'card' | 'loading' | 'return'; left: number; who: Actor | null; marker: Marker | null } | null = null;

  private stage: RideStage = 'free';
  private run = 0;
  private q: Request | null = null;
  private forced = false;
  /** How far into the ride the passenger speaks up, metres; and whether they have. */
  private at = 0;
  private spoken = false;
  /** The driver has agreed to pull over: seconds the taxi has stood at a kerb so far. */
  private pull: { still: number } | null = null;
  /** What the passenger says on coming back to the car. */
  private back = '';
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly card: HTMLElement;
  private cardShown = '';

  private readonly rides: Rides;
  private readonly talk: Talk;
  private readonly words: Words;
  private readonly markers: Markers;
  private readonly nav: Nav;
  private readonly router: Router;
  private readonly taxi: () => Vehicle | null;

  constructor(rides: Rides, talk: Talk, words: Words, markers: Markers, nav: Nav, router: Router, taxi: () => Vehicle | null) {
    this.rides = rides;
    this.talk = talk;
    this.words = words;
    this.markers = markers;
    this.nav = nav;
    this.router = router;
    this.taxi = taxi;
    this.card = Object.assign(document.createElement('div'), { id: 'errand', className: 'panel', hidden: true });
    document.body.append(this.card);
    rides.arriving = () => {
      if (this.plan !== 'wallet') return false;
      void this.wallet();
      return true;
    };
    rides.returned = () => {
      if (this.back) void this.talk.speak(this.back);
      if (this.plan === 'wait') {
        this.talk.mood++;
        const d = this.rides.destination;
        if (d) this.words.objective(`Take ${this.first} to ${d.street}`);
      }
      this.back = '';
    };
  }

  private get first(): string {
    return this.q?.name.split(' ')[0] ?? 'The passenger';
  }

  private get manner(): Manner {
    return MANNER[this.q?.id ?? ''] ?? 'adult';
  }

  /** True while the ride that began as run `my` is still being driven. */
  private alive(my: number): boolean {
    return my === this.run && this.rides.stage === 'riding';
  }

  /** Call every frame, after the rides and the talk. */
  update(dt: number): void {
    const R = this.rides;
    if (R.stage !== this.stage) {
      const from = this.stage;
      this.stage = R.stage;
      if (R.stage === 'pickup') this.taken();
      else if (R.stage === 'riding' && from === 'boarding') this.began();
      else if (R.stage === 'free' || R.stage === 'request') this.ended();
    }
    if (R.stage === 'riding') this.riding(dt);
    for (const debt of this.debts) {
      if ((debt.left -= dt) > 0) continue;
      if (debt.pays) { R.paidLate(debt.d); R.rate(5, WALLET.reviews.later); } else R.unpaid(debt.d);
    }
    if (this.debts.some((d) => d.left <= 0)) this.debts.splice(0, this.debts.length, ...this.debts.filter((d) => d.left > 0));
    this.lost(dt);
  }

  /** A request has been taken: what, if anything, is to happen on this ride. */
  private taken(): void {
    const R = this.rides, q = R.request;
    this.run++;
    this.q = q;
    this.spoken = false;
    this.pull = null;
    this.back = '';
    this.forced = this.force !== null;
    let plan = this.force;
    this.force = null;
    // (Step S5.4: not on a street fare: those have their own turn of events.)
    if (!plan && q && !q.known && !q.hail && !this.phone) {
      let roll = Math.random();
      for (const [kind, share] of Object.entries(EVENTS.share) as [EventKind, number][]) if ((roll -= share) < 0) { plan = kind; break; }
    }
    this.plan = q?.hail ? null : plan;
    if (!q || !this.plan) return;
    if (plan === 'couple') {
      // Somebody stands with them at the kerb, and the two of them have their argument ready.
      const partner = PARTNERS[q.id];
      if (!partner || !R.passenger) { this.plan = null; return; }
      void R.join(partner).then((ok) => {
        if (this.q !== q) return;
        if (!ok) { this.plan = null; return; }
        this.talk.script = pick(COUPLES[this.manner]);
        this.talk.other = pick(NAMES[partner] ?? [['', '']])[1];
      });
    } else if (this.forced && plan !== 'phone') this.talk.noStory = true;
  }

  /** They are in and the meter runs. */
  private began(): void {
    const q = this.q, plan = this.plan, K = this.talk;
    if (!q || !plan) return;
    if (plan === 'couple') { this.happened.couple++; return; }
    if (plan !== 'redirect' && plan !== 'wait') return;
    // Not from somebody who is telling a story, asleep, drunk or in a hurry.
    if (!this.forced && (K.story || (K.kind !== 'plain' && K.kind !== 'generous'))) { this.plan = null; return; }
    this.at = q.trip * between(EVENTS[plan].at);
  }

  private riding(dt: number): void {
    const R = this.rides, taxi = this.taxi(), plan = this.plan, d = R.destination;
    if (!taxi || !d) return;
    const o = taxi.object.position;
    if ((plan === 'redirect' || plan === 'wait') && !this.spoken && R.metres > this.at) {
      this.spoken = true;
      // (Too near the end by now, it is not worth the asking.)
      if (Math.hypot(d.x - o.x, d.y + o.z) < EVENTS[plan].left) this.plan = null;
      else void (plan === 'redirect' ? this.redirect() : this.wait());
    }
    const P = this.pull;
    if (P) {
      // Pulled over: standing beside a pavement.
      P.still = Math.abs(taxi.speed) < 1 && this.nav.nearestPath(o.x, -o.z, EVENTS.wait.kerb, this.spot) ? P.still + dt : 0;
      if (P.still >= EVENTS.wait.still) {
        this.pull = null;
        const long = Math.random() < EVENTS.wait.slow;
        if (R.step({ then: 'board', seconds: long ? EVENTS.wait.long : between(EVENTS.wait.gone), returns: true, label: `Waiting for ${this.first}` })) {
          R.extra = EVENTS.wait.pay;
          this.back = WAIT.back[long ? 1 : 0];
          this.happened.wait++;
          this.words.objective(`Wait for ${this.first}`);
        }
      }
    }
  }

  /** The ride is over, however it ended. */
  private ended(): void {
    const R = this.rides, q = this.q, last = R.history[0];
    this.run++;
    this.pull = null;
    this.talk.script = null;
    this.talk.noStory = false;
    // Paid and gone: a little later the driver finds what they left on the back seat.
    if (this.plan === 'phone' && q && !this.phone && last?.end === 'paid' && last.name === q.name && last.stars !== undefined) {
      this.phone = { q, phase: 'quiet', left: between(EVENTS.phone.after), who: null, marker: null };
      R.held = true;
    }
    this.plan = null;
    this.q = null;
  }

  // ---------------------------------------------------------------- a changed destination

  private async redirect(): Promise<void> {
    const my = this.run, R = this.rides, q = this.q, manner = this.manner;
    if (!q) return;
    // Somewhere else to go, found first: with none, nothing is said.
    const find = (): { to: Kerb; way: number } | null => {
      const taxi = this.taxi();
      if (!taxi) return null;
      const o = taxi.object.position, W = EVENTS.redirect.way;
      for (let tries = 0; tries < 80; tries++) {
        const to = R.kerbside(o.x, -o.z, W[0] * 0.7, W[1] * 0.7);
        if (!to || to.street === q.destination.street || to.street === q.pickup.street) continue;
        const way = this.router.find(o.x, -o.z, to.laneX, to.laneY, true, taxi.heading);
        if (way && way.length >= W[0] && way.length <= W[1]) return { to, way: way.length };
      }
      return null;
    };
    const first = find();
    if (!first) { this.plan = null; return; }
    const n = await this.talk.question(REDIRECT.ask[manner], REDIRECT.replies);
    if (!this.alive(my)) return;
    // (From where the taxi is by now.)
    const taxi = this.taxi()!, o = taxi.object.position;
    const way = this.router.find(o.x, -o.z, first.to.laneX, first.to.laneY, true, taxi.heading)?.length ?? first.way;
    R.redirect(first.to, way);
    this.talk.rerouted(way);
    this.happened.redirect++;
    if (n >= 0) void this.talk.speak(REDIRECT.after[manner][n]);
  }

  // ---------------------------------------------------------------- "wait here two minutes"

  private async wait(): Promise<void> {
    const my = this.run;
    const n = await this.talk.question(WAIT.ask[this.manner], WAIT.replies);
    if (!this.alive(my)) return;
    if (n !== 0) {
      // (No answer is no, and not a polite one.)
      if (n < 0) this.talk.mood--;
      void this.talk.speak(WAIT.no);
      this.plan = null;
      return;
    }
    void this.talk.speak(WAIT.yes);
    this.pull = { still: 0 };
    this.words.objective(`Pull over at the kerb for ${this.first}`);
  }

  // ---------------------------------------------------------------- the wallet left at home

  private async wallet(): Promise<void> {
    const my = this.run, R = this.rides, K = this.talk, manner = this.manner, W = EVENTS.wallet;
    this.happened.wallet++;
    const n = await K.question(`${WALLET.say[manner]} ${WALLET.ask}`, WALLET.replies);
    if (!this.alive(my)) return;
    if (n === 2) {
      // The driver's present: nothing is paid, and it is not forgotten.
      K.broke = true;
      K.praise = WALLET.reviews.gift;
      await K.speak(WALLET.gift[manner]);
      if (this.alive(my)) R.settle(true);
    } else if (n === 1) {
      await K.speak(WALLET.later);
      if (!this.alive(my)) return;
      const d = R.later(), pays = Math.random() < W.honest;
      if (d) this.debts.push({ d, pays, left: pays ? between(W.sends) : W.never });
    } else {
      // Up for the money, the taxi waiting below. (No answer is taken for this one.)
      await K.speak(WALLET.fetch);
      if (!this.alive(my)) return;
      const returns = Math.random() < W.returns;
      if (R.step({ then: 'pay', seconds: between(W.gone), returns, label: `${this.first} went for the money` })) { this.back = WALLET.back; K.mood++; }
      else R.settle();
    }
  }

  // ---------------------------------------------------------------- the phone left on the back seat

  /** The app's keys while the driver is asked about the phone: Y takes it back, X does not. */
  key(e: KeyboardEvent): boolean {
    if (e.repeat || this.phone?.phase !== 'card') return false;
    if (e.code === 'KeyY') { void this.bring(); return true; }
    if (e.code === 'KeyX') { this.keep(); return true; }
    return false;
  }

  /** For the checks: says yes (or no) to bringing the phone back. */
  answer(yes: boolean): void {
    if (this.phone?.phase !== 'card') return;
    if (yes) void this.bring(); else this.keep();
  }

  private lost(dt: number): void {
    const P = this.phone, R = this.rides;
    if (P) {
      P.left -= dt;
      if (P.phase === 'quiet' && P.left <= 0) {
        P.phase = 'card';
        P.left = EVENTS.phone.answer;
        R.heard?.('request');
      } else if (P.phase === 'card' && P.left <= 0) this.keep();
      else if (P.phase === 'return' && P.who) {
        const taxi = this.taxi(), o = taxi?.object.position, at = P.q.destination;
        if (taxi && o && Math.abs(taxi.speed) < 1 && (Math.hypot(P.who.x - o.x, P.who.y + o.z) < EVENTS.phone.reach || Math.hypot(at.laneX - o.x, at.laneY + o.z) < EVENTS.phone.mark)) this.handed();
        else if (P.left <= 0) this.keep();
      }
    }
    // The card.
    const Q = this.phone?.phase === 'card' ? this.phone : null, stamp = Q ? `${Q.q.name}|${Math.ceil(Q.left)}` : '';
    if (stamp === this.cardShown) return;
    this.cardShown = stamp;
    this.card.hidden = !Q;
    if (!Q) return;
    const row = (cls: string, ...parts: (string | HTMLElement)[]): HTMLElement => { const d = Object.assign(document.createElement('div'), { className: cls }); d.append(...parts); return d; };
    const kbd = (k: string): HTMLElement => Object.assign(document.createElement('kbd'), { textContent: k });
    const side = (text: string): HTMLElement => Object.assign(document.createElement('span'), { className: 'side', textContent: text });
    this.card.replaceChildren(
      row('head', 'Left in your taxi', side(`${Math.ceil(Q.left)} s`)),
      row('who', `${Q.q.name.split(' ')[0]}'s phone`),
      row('from', `It is on the back seat. They are waiting where you dropped them, on ${Q.q.destination.street}.`),
      row('keys', kbd('Y'), ' bring it back ', kbd('X'), ' no time'),
    );
  }

  /** Yes: they wait at the kerb where they got out, and the way leads back there. */
  private async bring(): Promise<void> {
    const P = this.phone, R = this.rides;
    if (!P || P.phase !== 'card') return;
    P.phase = 'loading';
    R.heard?.('taken');
    const at = P.q.destination, who = await R.summon(P.q.id, at);
    if (this.phone !== P) return;
    if (!who) { this.done(); return; }
    P.who = who;
    P.marker = this.markers.add({ x: at.laneX, y: at.laneY, colour: '#c77dff', letter: 'L' });
    this.markers.lead(P.marker);
    this.words.objective(`Bring ${P.q.name.split(' ')[0]}'s phone back to ${at.street}`);
    P.phase = 'return';
    P.left = EVENTS.phone.back;
  }

  /** Brought back: thanks, a tip, and five stars. */
  private handed(): void {
    const P = this.phone!, R = this.rides, last = R.history[0], first = P.q.name.split(' ')[0];
    this.talk.log.push(`${P.q.ka}: ${PHONE.thanks[MANNER[P.q.id] ?? 'adult']}`);
    void this.words.say(P.q.ka, PHONE.thanks[MANNER[P.q.id] ?? 'adult']);
    this.happened.phone++;
    if (last?.name === P.q.name) {
      R.tip(EVENTS.phone.tip, `${first} thanked you with ${lari(EVENTS.phone.tip)} for bringing the phone back.`);
      R.amend(5, PHONE.reviews.back);
    }
    this.done();
  }

  /** No, or too late: they have to come for it themselves, and say so on the app. */
  private keep(): void {
    const P = this.phone, R = this.rides, last = R.history[0];
    if (!P) return;
    if (P.phase === 'card') R.heard?.('declined');
    this.happened.phone++;
    if (last?.name === P.q.name && last.stars !== undefined) R.amend(Math.max(1, last.stars - EVENTS.phone.stars), PHONE.reviews.kept);
    this.done();
  }

  private done(): void {
    const P = this.phone, R = this.rides;
    if (!P) return;
    if (P.marker) { if (this.markers.leading === P.marker) this.markers.lead(null); this.markers.remove(P.marker); this.words.objective(null); }
    if (P.who) R.sendOff(P.who);
    this.phone = null;
    R.held = false;
  }
}
