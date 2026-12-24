// Step T2: one full taxi ride. While the player sits free at the wheel of the taxi, a request comes in: a card
// with who is asking (name, rating), where they wait and where they want to go, and what it should pay. Y takes
// it, X turns it down, and it goes away by itself after a few seconds (step T3.2). Taken, they wait at a kerb
// not far off, marked on the map with the way there. Stop beside them and
// they walk over and get into the back; the way then leads to where they want to go. Stop there and they get out,
// pay the fare (so much to start, so much a kilometre, so much a minute) and walk off. Leave the car with them in
// it and they wait half a minute, then get out and pay nothing.
import type * as THREE from 'three/webgpu';
import { Actor, HURRY } from './actor.ts';
import type { Seat, Streets } from './actor.ts';
import type { Driving } from './driving.ts';
import type { Marker, Markers } from './markers.ts';
import { lari } from './money.ts';
import type { Money } from './money.ts';
import type { Nav, Spot } from './nav.ts';
import { PASSERSBY } from './passersby.ts';
import type { Physics } from './physics.ts';
import type { Router } from './route.ts';
import type { Vehicle } from './vehicle.ts';
import type { Words } from './words.ts';
import type { World } from './world.ts';

/**
 * Nobody; a request is on the screen; somebody waits at a kerb; they are getting in; they are being driven; they have
 * got out for a moment and the taxi waits for them (step S5.3); they are getting out.
 */
export type RideStage = 'free' | 'request' | 'pickup' | 'boarding' | 'riding' | 'errand' | 'alighting';

/**
 * The fare, lari: to start, a kilometre, a minute; and the least a ride costs. Tbilisi's prices, with the start raised
 * by 2.50 ₾ on the user's word (2026-12-14): the usual ride of 1.6 km now pays about 7 ₾.
 */
export const FARE = { base: 4.5, perKm: 0.8, perMinute: 0.2, least: 6.5 };
/** Seconds free at the wheel before the next passenger turns up (between the two). */
const NEXT = [8, 20];
/** How far off a passenger waits, metres in a straight line (within the streets that are loaded, so the parked cars there are known); how long a ride is along the streets, metres. */
const PICKUP = [100, 260], TRIP = [450, 2600];
/** Stopping for them: within `reach` metres of them or `mark` of the marker in the lane, slower than `speed` (m/s). At the end: within `drop` of the marker. */
const STOP = { reach: 12, mark: 8, speed: 1, drop: 14 };
/** A passenger left alone in the car waits this long (s); one waiting at the kerb gives up after this long. */
const PATIENCE = 30, KERB_PATIENCE = 300;
/** Who has got out is seen walking off for this long, or until this far from the player. */
const GONE = { seconds: 45, metres: 90 };
/**
 * Step S5.3: a passenger who has got out for a moment: how far along the pavement they go (m, between the two) before
 * they are out of sight, how long they may take to get there and to come back (s), and how far the taxi may move from
 * where it stopped before it has driven off without them (m).
 */
const AWAY = { walk: [18, 40], reach: 20, back: 40, left: 45 };

/** Step S5.3: a passenger gets out for a moment: whether they then get back in or pay at the window, how long they are gone (s), whether they come back at all, and what the meter says meanwhile. */
export interface Errand { then: 'board' | 'pay'; seconds: number; returns: boolean; label: string }
/** Step S5.3: a fare a passenger has promised to send later: who, how much, and how long the ride was. */
export interface Debt { q: Request; fare: number; metres: number }

/** Step T3.4: the share of each fare the app keeps. */
export const COMMISSION = 0.2;
/**
 * Step T3.3: passengers who are not at the kerb when the taxi arrives: the share who come out late, the share who
 * never come; how long the driver is asked to wait (s, counted while the taxi stands within `near` metres of the
 * mark); what the app pays for a wait that ends with nobody (lari, no commission); and when a late one comes out (s).
 */
const LATE = { comes: 0.1, never: 0.05, wait: 20, near: 40, fee: 2, after: [4, 12] };
/** Cancelling a ride already taken: X twice within this many seconds. */
const CONFIRM = 3;
const KEPT = 'taxi.app';

/** A ride as the app's history keeps it. */
export interface Trip {
  name: string;
  from: string;
  to: string;
  metres: number;
  /** What the passenger paid, what the app kept, and what the driver got, lari. */
  fare: number;
  commission: number;
  net: number;
  /** A tip on top, lari. */
  tip?: number;
  /** What the passenger gave the driver, 1 to 5 stars, and what they wrote, if anything. */
  stars?: number;
  review?: string;
  /** Step S3.4: the experience it gave. */
  xp?: number;
  /** How it ended: paid in full; the passenger never came (the app's fee); the driver cancelled; the passenger gave up or was left. */
  end: 'paid' | 'no-show' | 'cancelled' | 'lost';
  /** Step S1.2: the working day it was on. */
  day?: number;
  /** Step S5.4: a fare taken on the street for a price agreed, in cash: the app had no part in it (no share, no rating). */
  hail?: boolean;
}

/** The driver's rating is the mean of this many ratings, the newest. */
const RATED = 40;
/** Step S3.2: what the comfort bar calls each thing a passenger marks a ride down for (talk.ts). */
const FAULTS: Record<string, string> = { knock: 'a knock', red: 'red light', fast: 'speeding', brake: 'hard braking', slow: 'slow ride', late: 'late pickup' };
/**
 * Step S3.3: the rating matters. With `topAfter` ratings or more and a mean of `top` or better the driver is a top
 * driver: some requests are Comfort ones (longer and dearer) and tips are bigger. With `after` ratings or more: under
 * `warn` the app warns, and under `block` it blocks the account for the rest of the day; the next day begins on
 * probation, with the record replaced by `probationOf` ratings of `probation`. (The numbers are a first guess.)
 */
export const STANDING = { top: 4.8, topAfter: 10, warn: 4.5, block: 4.0, after: 5, probation: 4.2, probationOf: 10 };
/** A top driver's Comfort requests: the share of requests that are, what the fare is multiplied by, the least such a ride is long (m), and what tips are multiplied by. */
export const COMFORT = { share: 0.4, rate: 1.3, least: 1000, tips: 1.5 };
/**
 * Declining counts: of the last `of` requests (once there are `after`), a request turned down, left unanswered or
 * cancelled after taking is one not taken. Under `warn` taken the app warns and the driver is no top driver; under
 * `pause` each further one not taken stops the requests for `seconds`.
 */
export const ACCEPT = { of: 20, after: 8, warn: 0.7, pause: 0.5, seconds: 300 };
export type Standing = 'top' | 'good' | 'warned' | 'blocked';
/** A request stays on the screen this long, s. */
const ANSWER = 15;
/** What the fare is guessed from before the ride: the speed a ride through town averages, m/s. */
export const TOWN_SPEED = 6;

/** First names for each of the people of the street (passersby.ts), as the app writes them and as the talk does (talk.ts); and the letters a surname is cut to. */
export const NAMES: Record<string, [string, string][]> = {
  'woman-trench': [['Nino', 'ნინო'], ['Tamar', 'თამარი'], ['Mariam', 'მარიამი'], ['Ana', 'ანა']],
  'man-leather': [['Giorgi', 'გიორგი'], ['Levan', 'ლევანი'], ['Dato', 'დათო'], ['Irakli', 'ირაკლი'], ['Jaba', 'ჯაბა']],
  grandma: [['Eteri', 'ეთერი'], ['Manana', 'მანანა'], ['Nana', 'ნანა'], ['Tsiala', 'ციალა'], ['Lamara', 'ლამარა']],
  student: [['Luka', 'ლუკა'], ['Saba', 'საბა'], ['Sandro', 'სანდრო'], ['Nika', 'ნიკა']],
  'woman-blazer': [['Salome', 'სალომე'], ['Ketevan', 'ქეთევანი'], ['Natia', 'ნათია'], ['Sopo', 'სოფო']],
  grandpa: [['Givi', 'გივი'], ['Tengiz', 'თენგიზი'], ['Otar', 'ოთარი'], ['Vakhtang', 'ვახტანგი']],
  'girl-puffer': [['Elene', 'ელენე'], ['Lizi', 'ლიზი'], ['Anano', 'ანანო'], ['Barbare', 'ბარბარე']],
  'man-tracksuit': [['Zura', 'ზურა'], ['Gela', 'გელა'], ['Beka', 'ბექა'], ['Tornike', 'თორნიკე']],
};
const SURNAMES = 'BGDKLMNSTKhChJTs'.match(/[A-Z][a-z]?/g)!;

/** A request for a ride, as the card shows it. */
export interface Request {
  /** Which of the people of the street it is, and what they are called. */
  id: string;
  name: string;
  /** Their first name in Georgian, for what they say. */
  ka: string;
  /** Somebody who has ridden with this driver before and asked for them (talk.ts); or (step S5.1) somebody such a passenger sent: `note` says so on the card. */
  known?: boolean;
  note?: string;
  /** Their rating as a passenger, 1 to 5, and how many rides they have taken. */
  rating: number;
  rides: number;
  pickup: Kerb;
  destination: Kerb;
  /** Metres by road to them, and from there to where they are going; what the ride should pay, lari. */
  away: number;
  trip: number;
  estimate: number;
  /** Seconds left to answer. */
  left: number;
  /** Step S3.3: a Comfort request (a top driver's): the fare is multiplied by `rate`. */
  comfort?: boolean;
  /** What the fare is multiplied by in all: Comfort's share and the hour's (step S4.1: `surge`, when many are asking). */
  rate?: number;
  surge?: number;
  /** Step S5.4: somebody who waved the taxi down in the street, and the price agreed with them, lari: that is the fare, whatever the meter would say. */
  hail?: boolean;
  agreed?: number;
}

/** What a ride of so many metres by road should cost on the meter, lari. */
export function fairFare(metres: number): number {
  return Math.max(FARE.least, FARE.base + (metres / 1000) * FARE.perKm + (metres / TOWN_SPEED / 60) * FARE.perMinute);
}

export interface Place { x: number; y: number; street: string }
export interface Kerb extends Place { laneX: number; laneY: number; heading: number; /** The street's name in Georgian, where it has one. */ ka?: string }

export class Rides {
  stage: RideStage = 'free';
  /** The request on the screen, and who asked (kept through the ride). */
  request: Request | null = null;
  /** Requests taken, turned down, and left unanswered: for the checks. */
  taken = 0;
  declined = 0;
  missed = 0;
  /** Told of what should be heard: a request coming in, and its answer. */
  heard: ((what: 'request' | 'taken' | 'declined' | 'switch') => void) | null = null;
  /** Who is waiting or riding, where they wait and where they want to go. */
  passenger: Actor | null = null;
  /** Step S5.3: somebody who rides with them (a couple): in the car and out of it they go together. */
  companion: Actor | null = null;
  /** Step S5.3: no requests come while this is set (the driver has something else to see to: a phone to take back). */
  held = false;
  /** Step S5.3: lari added to the fare of the ride under way (a wait the passenger asked for). */
  extra = 0;
  /**
   * Step S5.3: asked once when the taxi has stopped where the passenger wanted to go. Answering true, the asker takes
   * the end of the ride over (the taxi stands meanwhile) and must call `settle`, `step` or `later`.
   */
  arriving: (() => boolean) | null = null;
  /** Step S5.3: a fare paid late has just come in: the talk has nothing to say to it (it clears this). */
  quiet = false;
  pickup: Kerb | null = null;
  destination: Place | null = null;
  /** How far and how long the ride has gone, and what it costs so far. */
  metres = 0;
  seconds = 0;
  /** Rides finished and paid, and rides lost (they gave up at the kerb, or were left in the car): for the checks. */
  paid = 0;
  lost = 0;
  /** Seconds until somebody turns up (counted while free at the wheel). */
  wait = NEXT[0];
  /** Step T3.1: online, requests come in; offline, none do (a ride under way still goes on). O switches. */
  online = true;
  /** Step S1.1: the shift is over (day.ts): no requests come, whatever the switch says. A ride under way still goes on. */
  closed = false;
  /** Which working day it is (set by day.ts), written on each ride. */
  day = 1;
  /** Rides the driver cancelled after taking them. */
  cancelled = 0;
  /** Step T3.4: the last rides, newest first, and the sums of all of them, lari and metres. */
  history: Trip[] = [];
  totals: { rides: number; gross: number; commission: number; net: number; metres: number; tips?: number } = { rides: 0, gross: 0, commission: 0, net: 0, metres: 0 };
  /** Goes up whenever anything the app shows has changed. */
  changed = 0;
  /** With a request taken: seconds the driver is still asked to wait for somebody who is not at the kerb (0: nobody is waited for). */
  waitLeft = 0;

  private marker: Marker | null = null;
  private readonly actors = new Map<string, Promise<Actor | null>>();
  /** Those who have got out and are walking off: how long ago. */
  private readonly leaving = new Map<Actor, number>();
  private looking = false;
  /** Step T3.3: whoever asked is not at the kerb: who it is, whether they will come at all, in how many seconds, and whether the taxi has got there. */
  private guest: Actor | null = null;
  private comes = false;
  private comesIn = 0;
  private arrived = false;
  /** They have come out and are walking up to the kerb. */
  private coming = false;
  /** Seconds left to press X again. */
  private confirm = 0;
  private alone = 0;
  private waited = 0;
  private readonly last = { x: 0, z: 0, set: false };
  private readonly meter: HTMLElement;
  private readonly card: HTMLElement;
  private cardShown = '';
  private shown = '';
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly kerb: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };

  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly physics: Physics;
  private readonly nav: Nav;
  private readonly router: Router;
  private readonly streets: Streets;
  private readonly markers: Markers;
  private readonly words: Words;
  private readonly money: Money;
  private readonly driving: Driving;
  private readonly taxi: () => Vehicle | null;

  constructor(scene: THREE.Scene, world: World, physics: Physics, nav: Nav, router: Router, streets: Streets, markers: Markers, words: Words, money: Money, driving: Driving, taxi: () => Vehicle | null) {
    this.scene = scene;
    this.world = world;
    this.physics = physics;
    this.nav = nav;
    this.router = router;
    this.streets = streets;
    this.markers = markers;
    this.words = words;
    this.money = money;
    this.driving = driving;
    this.taxi = taxi;
    this.meter = Object.assign(document.createElement('div'), { id: 'fare', className: 'panel mono', hidden: true });
    this.card = Object.assign(document.createElement('div'), { id: 'request', className: 'panel', hidden: true });
    document.body.append(this.meter, this.card);
    this.restore();
  }

  /** What the ride costs so far, lari. */
  get fare(): number {
    if (this.request?.agreed !== undefined) return this.request.agreed;
    return Math.round((Math.max(FARE.least, FARE.base + (this.metres / 1000) * FARE.perKm + (this.seconds / 60) * FARE.perMinute) * (this.request?.rate ?? 1) + this.extra) * 10) / 10;
  }

  /** Call every frame, before the cars are moved. */
  update(dt: number): void {
    const taxi = this.taxi();
    for (const [a, t] of this.leaving) {
      a.update(dt);
      const p = this.streets.player(), far = Math.hypot(a.x - p.x, a.y - p.y);
      if (t + dt > GONE.seconds || far > GONE.metres) { this.leaving.delete(a); this.letGo(a); } else this.leaving.set(a, t + dt);
    }
    if (this.paused > 0 && (this.paused -= dt) <= 0) { this.paused = 0; this.words.message('Taxi', 'Requests are coming in again.'); }
    if (!taxi) return;
    const atWheel = this.driving.stage === 'driving' && this.driving.car === taxi, who = this.passenger, also = this.companion;
    who?.update(dt);
    also?.update(dt);
    for (const a of this.others) a.update(dt);
    this.driving.hold = false;
    const o = taxi.object.position;
    if (this.stage === 'free') {
      // (Step S4.1: the more people ask at this hour, the sooner the next one does.)
      if (this.online && !this.closed && !this.held && this.paused <= 0 && atWheel && !this.looking && (this.wait -= dt * (this.demand?.().rate ?? 1)) <= 0) this.offer(o.x, -o.z, taxi.heading);
    } else if (this.stage === 'request' && this.request && this.closed) {
      // The shift ended with the card up: it is nobody's fault.
      if (!this.looking) this.dismiss();
    } else if (this.stage === 'request' && this.request) {
      // Unanswered, or the driver has got out: it goes to somebody else.
      if ((this.request.left -= dt) <= 0 || !atWheel) { this.missed++; this.dismiss(); this.answered(false); }
    } else if (this.stage === 'pickup' && this.pickup) {
      const P = this.pickup, stopped = atWheel && Math.abs(taxi.speed) < STOP.speed, fromMark = Math.hypot(P.laneX - o.x, P.laneY + o.z);
      if (this.confirm > 0) this.confirm -= dt;
      if (who && !this.coming) {
        this.waited += dt;
        // Stopped beside them, or at the mark in the lane they stand by.
        if (stopped && (Math.hypot(who.x - o.x, who.y + o.z) < STOP.reach || fromMark < STOP.mark)) {
          // Into the back, by the door on their side of the car.
          const side = taxi.object.worldToLocal(who.object.position.clone()).x > 0 ? 3 : 2;
          who.face(null);
          who.board(taxi, side as Seat);
          // (Step S5.3: whoever is with them takes the seat in front on that side, or the other one in the back.)
          also?.face(null);
          also?.board(taxi, side === 3 ? 1 : 3);
          this.clearMarker();
          this.words.objective(null);
          this.waitLeft = this.confirm = 0;
          this.stage = 'boarding';
        } else if (this.waited > KERB_PATIENCE) this.lose(`${this.first} stopped waiting and went another way.`);
      } else if (who) {
        // Coming out late: once at the kerb they are an ordinary passenger.
        if (!who.walking) { this.coming = false; this.waitLeft = 0; who.face(() => this.streets.player()); }
      } else if (!this.arrived) {
        // Nobody at the kerb: it shows once the taxi is there.
        if (stopped && fromMark < STOP.mark + 6) {
          this.arrived = true;
          this.waitLeft = LATE.wait;
          this.words.message('Taxi', `${this.first} is not at the pickup. Wait a little: if nobody comes, the app pays ${lari(LATE.fee)}.`);
        }
      } else if (fromMark < LATE.near) {
        this.waitLeft -= dt;
        const guest = this.guest;
        if (this.comes && guest && (this.comesIn -= dt) <= 0) {
          // From some way along the same pavement, hurrying to the kerb.
          let from = { x: P.x, y: P.y };
          const on = this.nav.nearestPath(P.x, P.y, 6, this.kerb);
          if (on) {
            const length = this.nav.paths.length[on.line], s = on.s + 24 <= length ? on.s + 24 : Math.max(0, on.s - 24);
            this.nav.paths.at(on.line, s, this.kerb);
            from = { x: this.kerb.x, y: this.kerb.y };
          }
          guest.place(from.x, from.y, Math.atan2(P.x - from.x, P.y - from.y));
          this.passenger = guest;
          this.guest = null;
          // (Should the pavements lead them a long way round, they are simply there.)
          this.coming = guest.walkTo(P.x, P.y, HURRY) && guest.toGo < 60;
          if (!this.coming) guest.place(P.x, P.y, Math.atan2(P.laneX - P.x, P.laneY - P.y));
          this.words.message('Taxi', `${this.first} is coming out now.`);
        } else if (this.waitLeft <= 0) {
          // Nobody came: the app pays for the wait.
          this.money.pay(LATE.fee, 'No-show fee');
          this.record('no-show', 0, LATE.fee, 0);
          this.words.message('Taxi', `${this.first} did not show up. The app paid you ${lari(LATE.fee)} for the wait.`);
          this.release();
        }
      }
    } else if (this.stage === 'boarding' && who) {
      // The car stands while they get in.
      this.driving.hold = true;
      if (who.riding?.stage === 'seated' && (!also || also.riding?.stage === 'seated')) this.begin(o.x, o.z);
      else {
        if (!who.riding && !who.boarding) who.board(taxi, 3, true);
        if (also && !also.riding && !also.boarding) also.board(taxi, 1, true);
      }
    } else if (this.stage === 'riding' && who && this.destination) {
      // (A jump is no driving: being put somewhere else by a key adds nothing to the meter.)
      const step = this.last.set ? Math.hypot(o.x - this.last.x, o.z - this.last.z) : 0;
      if (step < 5) this.metres += step;
      this.last.x = o.x; this.last.z = o.z; this.last.set = true;
      this.seconds += dt;
      const d = this.destination;
      if (!atWheel) {
        // Left alone in the car, they do not wait long.
        if ((this.alone += dt) >= PATIENCE) this.out(false);
      } else {
        this.alone = 0;
        // (Step S5.3: somebody may have something to say before they get out: the taxi stands until that is settled.)
        if (this.parked) this.driving.hold = true;
        else if (Math.abs(taxi.speed) < STOP.speed && Math.hypot(d.x - o.x, d.y + o.z) < STOP.drop) {
          const ask = !this.asked;
          this.asked = true;
          if (ask && this.arriving?.()) this.parked = true;
          else this.settle();
        }
      }
    } else if (this.stage === 'errand' && who && this.errand) this.await(dt, taxi, who, atWheel);
    else if (this.stage === 'alighting' && who) {
      this.driving.hold = atWheel;
      if (!who.riding && !also?.riding) {
        if (this.owing && this.onOut) {
          // (Step S5.4: off on their own, and no longer the rides' to look after.)
          const then = this.onOut;
          this.owing = false;
          this.onOut = null;
          this.others.add(who);
          this.passenger = null;
          this.release();
          then(who);
        } else if (this.owing) { this.owing = false; this.finish(who); }
        else if (this.paying) this.collect(who);
        else this.lose(this.leftWhy ?? `${this.first} got tired of waiting and left without paying.`);
        this.leftWhy = null;
      }
    }
    this.show();
  }

  /** The passenger pays the fare of the ride under way (the app keeps its share), and goes. */
  private collect(who: Actor): void {
    if (this.waive) {
      // Step S5.3: the driver has let them off the fare: a ride like any other, for nothing.
      this.waive = false;
      this.paid++;
      this.record('paid', 0, 0, 0);
      this.words.message('Taxi', `You let ${this.first} ride for nothing.`);
      this.finish(who);
      return;
    }
    if (this.request?.hail) {
      // Step S5.4: a street fare: the price agreed, in cash, and all of it the driver's.
      const cash = this.fare;
      this.money.pay(cash, 'Fare');
      this.paid++;
      this.record('paid', cash, cash, 0);
      this.words.message('Street', `${this.first} paid the ${lari(cash)} you agreed, in cash.`);
      this.finish(who);
      return;
    }
    const fare = this.fare, commission = Math.round(fare * this.terms.commission * 10) / 10, net = Math.round((fare - commission) * 10) / 10;
    this.money.pay(net, 'Fare');
    this.paid++;
    this.record('paid', fare, net, commission);
    const q = this.request, how = [q?.comfort ? 'Comfort' : '', q?.surge ? `busy hour ×${q.surge.toFixed(1)}` : '', this.extra ? `${lari(this.extra)} for the wait` : ''].filter(Boolean).join(', ');
    this.words.message('Taxi', `${this.first} paid ${lari(fare)}${how ? ` (${how})` : ''} for ${(this.metres / 1000).toFixed(1)} km. The app keeps ${lari(commission)}; you get ${lari(net)}.`);
    this.finish(who);
  }

  /** Whoever is in the car gets out: to pay, or not. */
  private out(paying: boolean): void {
    this.passenger?.alight();
    this.companion?.alight();
    this.stage = 'alighting';
    this.paying = paying;
    this.parked = false;
    if (paying) this.clearMarker();
  }

  /** Step S5.3: the end of a ride as it usually goes: they get out and pay; with `free`, the driver has let them off the fare. */
  settle(free = false): void {
    if (this.stage !== 'riding') return;
    this.waive = free;
    this.out(true);
  }

  /** Step S5.3: the passenger gets out and will send the fare later (or will not): the ride is written down only then (`paidLate`, `unpaid`). */
  later(): Debt | null {
    const q = this.request;
    if (this.stage !== 'riding' || !q) return null;
    const debt = { q, fare: this.fare, metres: this.metres };
    this.owing = true;
    this.out(false);
    this.clearMarker();
    return debt;
  }

  /** Step S5.3: a fare promised has come: it is paid and written down as any other. */
  paidLate(d: Debt): void {
    const commission = Math.round(d.fare * this.terms.commission * 10) / 10, net = Math.round((d.fare - commission) * 10) / 10;
    this.money.pay(net, 'Fare');
    this.paid++;
    this.quiet = true;
    this.record('paid', d.fare, net, commission, d.q, d.metres);
    this.words.message('Taxi', `${d.q.name} sent the fare they owed: ${lari(d.fare)}. The app keeps ${lari(commission)}; you get ${lari(net)}.`);
  }

  /** Step S5.3: a fare promised never came. (Step S5.4: or somebody got away without paying: `why` says so.) */
  unpaid(d: Debt, why?: string): void {
    this.lost++;
    this.record('lost', 0, 0, 0, d.q, 0);
    this.words.message(why ? 'Street' : 'Taxi', why ?? `${d.q.name} never sent the ${lari(d.fare)} they owed.`);
  }

  /**
   * Step S5.4: somebody who waved the taxi down gets in for the price agreed (`q.agreed`): they stand at `q.pickup`,
   * beside the taxi, having been put there by `summon`. False when the taxi is not free.
   */
  hailed(q: Request, who: Actor): boolean {
    if ((this.stage !== 'free' && this.stage !== 'request') || this.looking || !this.others.delete(who)) return false;
    this.request = q;
    this.passenger = who;
    this.guest = null;
    this.pickup = q.pickup;
    this.destination = { x: q.destination.laneX, y: q.destination.laneY, street: q.destination.street };
    this.arrived = this.coming = false;
    this.waitLeft = this.confirm = this.waited = 0;
    this.stage = 'pickup';
    this.changed++;
    return true;
  }

  /**
   * Step S5.4: the passenger gets out and runs for it without paying. Once they are out of the car they are handed to
   * `then`, the taxi is free, and what they owe is the caller's to collect (`paidCash`) or to give up (`unpaid`).
   */
  bolt(then: (who: Actor) => void): Debt | null {
    const debt = this.later();
    if (debt) this.onOut = then;
    return debt;
  }

  /** Step S5.4: caught, they pay what they owe, in cash. */
  paidCash(d: Debt): void {
    this.money.pay(d.fare, 'Fare');
    this.paid++;
    this.quiet = true;
    this.record('paid', d.fare, d.fare, 0, d.q, d.metres);
  }

  private onOut: ((who: Actor) => void) | null = null;

  /**
   * Step S5.3: the passenger gets out for a moment and the taxi waits: they walk off along the pavement, are gone a
   * while, and come back to get in again or to pay at the window. False when nobody is riding (or two are).
   */
  step(e: Errand): boolean {
    const who = this.passenger, taxi = this.taxi();
    if (this.stage !== 'riding' || !who || !taxi || this.companion) return false;
    who.alight();
    const o = taxi.object.position;
    this.errand = { ...e, phase: 'out', left: 0, waited: 0, at: { x: o.x, y: -o.z }, x: 0, y: 0 };
    this.parked = false;
    this.stage = 'errand';
    if (e.then === 'pay') this.clearMarker();
    return true;
  }

  /** For the checks: where the passenger who got out for a moment is ('out' of the car, 'going', 'gone' from sight, coming 'back', getting 'in'), or null. */
  get away(): string | null {
    return this.errand?.phase ?? null;
  }

  /** The taxi waits for somebody who has got out for a moment. */
  private await(dt: number, taxi: Vehicle, who: Actor, atWheel: boolean): void {
    const E = this.errand!, o = taxi.object.position;
    if (E.then === 'board') this.seconds += dt;
    E.waited += dt;
    E.left -= dt;
    if (E.phase === 'out') {
      this.driving.hold = atWheel;
      if (!who.riding) {
        // Off along the pavement and out of sight: into a shop, a doorway.
        let going = false;
        for (let tries = 0; tries < 8 && !going; tries++) going = !!this.nav.randomSpot(false, who.x, who.y, AWAY.walk[0], AWAY.walk[1], Math.random, this.kerb) && who.walkTo(this.kerb.x, this.kerb.y, 2);
        // (With no pavement to follow, straight away from the taxi, as into the nearest doorway.)
        if (!going) { const dx = who.x - o.x, dy = who.y + o.z, n = Math.hypot(dx, dy) || 1; who.walkTo(who.x + (dx / n) * 7, who.y + (dy / n) * 7, 2); }
        E.phase = 'going';
        E.left = AWAY.reach;
      }
    } else if (E.phase === 'going') {
      if (!who.walking || E.left <= 0) {
        who.halt();
        who.object.visible = false;
        E.x = who.x; E.y = who.y;
        E.phase = 'gone';
        E.left = E.seconds;
      }
    } else if (E.phase === 'gone') {
      if (E.left <= 0) {
        if (!E.returns) { this.errand = null; this.lose(`${this.first} did not come back. The fare is lost.`); return; }
        who.place(E.x, E.y, Math.atan2(o.x - E.x, -o.z - E.y));
        who.walkTo(o.x, -o.z, HURRY);
        E.phase = 'back';
        E.left = AWAY.back;
      }
    } else if (E.phase === 'back') {
      // To the taxi, wherever it stands now.
      const far = Math.hypot(who.x - o.x, who.y + o.z);
      if (far < (E.then === 'board' ? 9 : 4.5) || !who.walking || E.left <= 0) {
        if (E.then === 'board') { who.board(taxi, 3); E.phase = 'in'; }
        else { who.halt(); this.errand = null; this.returned?.(); this.collect(who); return; }
      }
    } else {
      this.driving.hold = true;
      if (who.riding?.stage === 'seated') { this.errand = null; this.stage = 'riding'; this.last.set = false; this.returned?.(); return; }
      if (!who.riding && !who.boarding) who.board(taxi, 3, true);
    }
    // Driven off without them.
    if (E.phase !== 'in' && Math.hypot(E.at.x - o.x, E.at.y + o.z) > AWAY.left) {
      this.errand = null;
      if (E.then === 'board') this.lose(`You drove off without ${this.first}. The fare is lost.`, 1);
      else this.lose(`You did not wait for ${this.first}. The fare is lost.`);
    }
  }

  /** Step S5.3: told when a passenger who got out for a moment is back (in the car again, or at the window to pay). */
  returned: (() => void) | null = null;
  private errand: (Errand & { phase: 'out' | 'going' | 'gone' | 'back' | 'in'; left: number; waited: number; at: { x: number; y: number }; x: number; y: number }) | null = null;
  /** The taxi stands at the end of the ride while something is settled; whether that has been asked for this ride. */
  private parked = false;
  private asked = false;
  /** Whoever is getting out pays nothing (the driver's present), or will pay later. */
  private waive = false;
  private owing = false;
  /** Step S5.3: people standing about for some other reason than a ride (somebody come back for their phone). */
  private readonly others = new Set<Actor>();

  /** Step S5.3: the passenger of the ride under way wants to go somewhere else: the way leads there now (`way`: metres by road from here). */
  redirect(to: Kerb, way: number): void {
    const q = this.request;
    if (this.stage !== 'riding' || !q) return;
    q.destination = to;
    q.trip = Math.round(this.metres + way);
    this.destination = { x: to.laneX, y: to.laneY, street: to.street };
    this.clearMarker();
    this.marker = this.markers.add({ x: to.laneX, y: to.laneY, colour: '#58d68d', letter: 'D' });
    this.markers.lead(this.marker);
    this.words.objective(`Take ${this.first} to ${to.street}`);
    this.words.message('Taxi', `${this.first} changed the destination: now to ${to.street}.`);
    this.changed++;
  }

  /** Step S5.3: somebody rides with the passenger who waits at the kerb: they stand beside them. False when they cannot. */
  async join(id: string): Promise<boolean> {
    const who = this.passenger, P = this.pickup, q = this.request;
    if (this.stage !== 'pickup' || !who || !P || this.companion || this.walkingOff(id)) return false;
    const c = await this.actor(id);
    if (!c || c === who || this.stage !== 'pickup' || this.request !== q || this.passenger !== who || this.companion) return false;
    c.place(P.x + Math.sin(P.heading) * 0.9, P.y + Math.cos(P.heading) * 0.9, Math.atan2(P.laneX - P.x, P.laneY - P.y));
    c.face(() => { const p = this.streets.player(); return Math.hypot(p.x - c.x, p.y - c.y) < 40 ? p : null; });
    this.companion = c;
    return true;
  }

  /** Whether one of the people of the street is still seen walking off from an earlier ride. */
  walkingOff(id: string): boolean {
    return [...this.leaving.keys()].some((a) => a.id === id);
  }

  /** Step S5.3: one of the people of the street stands at a kerb, watching for the taxi (somebody come back for what they left in it). */
  async summon(id: string, at: Kerb): Promise<Actor | null> {
    const who = await this.actor(id);
    if (!who || who === this.passenger || who === this.companion) return null;
    this.leaving.delete(who);
    who.place(at.x, at.y, Math.atan2(at.laneX - at.x, at.laneY - at.y));
    who.face(() => this.streets.player());
    this.others.add(who);
    return who;
  }

  /** Step S5.3: and goes their way again. */
  sendOff(who: Actor): void {
    if (this.others.delete(who)) this.walkOff(who);
  }

  /** Step S5.3: the passenger of the last ride changes what they gave the driver (a phone brought back, or not). */
  amend(stars: number, review: string): void {
    const last = this.history[0];
    if (last?.end !== 'paid' || last.stars === undefined) return;
    const was = this.standing, same = last.stars === stars;
    last.stars = stars;
    last.review = review;
    this.ratings[0] = stars;
    this.words.message('Taxi', `${last.name} ${same ? 'wrote a new review' : `changed their rating to ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`}: “${review}”`);
    this.moved(was);
    this.keep();
  }

  private paying = false;
  /** Why whoever is getting out pays nothing, when it is not for being left alone. */
  private leftWhy: string | null = null;

  /**
   * Step S1.4: the taxi can go no further (its battery is empty). Whoever is riding gets out and pays nothing; a
   * ride only taken is lost too. Returns true when there was a ride to lose.
   */
  stranded(): boolean {
    const who = this.passenger;
    if (this.stage === 'riding' && who) {
      this.leftWhy = `The battery is empty. ${this.first} got out and paid nothing.`;
      this.out(false);
      this.clearMarker();
      return true;
    }
    if (this.stage === 'pickup') {
      this.record('lost', 0, 0, 0);
      this.lost++;
      this.words.message('Taxi', `The battery is empty. ${this.first} took another car.`);
      this.release();
      return true;
    }
    return false;
  }

  /** The first name of whoever asked for the ride under way. */
  private get first(): string {
    return this.request?.name.split(' ')[0] ?? 'The passenger';
  }

  /** A request: a spot at a kerb near (x, y), a place to go from there, and one of the people of the street asking. */
  private offer(x: number, y: number, heading: number): void {
    const R = this.router;
    let pickup: Kerb | null = null, destination: Kerb | null = null, toThem = 0, trip = 0;
    // A few tries a frame: most random spots are no good (a junction, no pavement beside it, no way there).
    for (let tries = 0; tries < 6 && !pickup; tries++) {
      const at = this.kerbside(x, y, PICKUP[0], PICKUP[1]);
      const way = at && R.find(x, y, at.laneX, at.laneY, true, heading);
      if (at && way) { pickup = at; toThem = way.length; }
    }
    if (!pickup) return;
    // Step S3.3: a top driver's request may be a Comfort one, which is a longer ride (the first tries look for one that long).
    const wanted = this.forceComfort ?? (this.standing === 'top' && Math.random() < COMFORT.share);
    for (let tries = 0; tries < 16 && !destination; tries++) {
      // (Step S3.5: and the Longer rides perk raises the least for everybody's.)
      const least = tries < 10 ? Math.max(wanted ? COMFORT.least : 0, TRIP[0] + this.terms.longer) : TRIP[0];
      const at = this.kerbside(pickup.x, pickup.y, least * 0.7, TRIP[1] * 0.8);
      if (!at || at.street === pickup.street) continue;
      const way = R.find(pickup.laneX, pickup.laneY, at.laneX, at.laneY, true, pickup.heading);
      if (way && way.length >= least && way.length <= TRIP[1]) { destination = at; trip = way.length; }
    }
    if (!destination) return;
    // Step S4.1: at a busy hour the app raises the fare: the request says by how much, and it holds for the whole ride.
    const busy = this.demand?.().surge ?? 1, surge = busy > 1 ? busy : undefined;
    const comfort = wanted && trip >= COMFORT.least, rate = (comfort ? COMFORT.rate : 1) * busy;
    const ids = PASSERSBY.filter((p) => !p.officer).map((p) => p.id).filter((id) => !this.walkingOff(id));
    const id = this.forceId && NAMES[this.forceId] ? this.forceId : ids[Math.floor(Math.random() * ids.length)] ?? PASSERSBY[0].id;
    const names = NAMES[id] ?? [['Nika', 'ნიკა'] as [string, string]], pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
    const called = this.forceName ?? pick(names);
    // A regular asking for this driver again comes as who they were the first time.
    const known = this.forceId ? null : this.regular?.() ?? null;
    // Most passengers are rated well; a few are not.
    const rating = Math.round((5 - 0.9 * Math.random() ** 2.2) * 10) / 10;
    this.request = {
      id, name: `${called[0]} ${pick(SURNAMES)}.`, ka: called[1], rating, rides: 3 + Math.floor(Math.random() ** 2 * 600),
      ...(known ? { ...known, known: true } : {}),
      pickup, destination, away: toThem, trip,
      estimate: Math.round(Math.max(FARE.least, FARE.base + (trip / 1000) * FARE.perKm + (trip / TOWN_SPEED / 60) * FARE.perMinute) * rate * 2) / 2,
      left: ANSWER,
      ...(rate !== 1 ? { rate } : {}),
      ...(comfort ? { comfort } : {}),
      ...(surge ? { surge } : {}),
    };
    this.stage = 'request';
    this.heard?.('request');
    // They are fetched from the files while the card is up, so that they stand there at once when taken.
    void this.actor(this.request.id);
    this.tidy();
  }

  /** Step O3.3: somebody who has walked off is let go of, model and all: if they ask again they are fetched again. */
  private letGo(a: Actor): void {
    this.actors.delete(a.id);
    a.dispose();
  }

  /** Lets go of those who were fetched for a request that was not taken, or for a ride that is over. */
  private tidy(): void {
    for (const [id, loading] of this.actors) void loading.then((a) => {
      if (id === this.request?.id || this.looking) return;
      if (!a) { this.actors.delete(id); return; }
      if (a.object.visible || a === this.passenger || a === this.companion || a === this.guest || this.others.has(a) || this.leaving.has(a) || this.actors.get(id) !== loading) return;
      this.letGo(a);
    });
  }

  private actor(id: string): Promise<Actor | null> {
    let loading = this.actors.get(id);
    if (!loading) this.actors.set(id, (loading = Actor.load(id, this.scene, this.world, this.physics, this.streets).catch((e: unknown) => { console.warn(`The passenger "${id}" could not be loaded.`, e); return null; })));
    return loading;
  }

  /** Takes the request on the screen: they wait at their kerb, and the way leads there. */
  async accept(): Promise<void> {
    const q = this.request;
    if (this.stage !== 'request' || !q || this.looking) return;
    this.looking = true;
    this.heard?.('taken');
    const who = await this.actor(q.id);
    this.looking = false;
    if (this.stage !== 'request' || this.request !== q) return;
    if (!who) { this.dismiss(); return; }
    const pickup = q.pickup, first = q.name.split(' ')[0];
    this.taken++;
    this.answered(true);
    // Most stand at the kerb at once; some are not there when the taxi arrives, and of those some never come (step T3.3).
    const late = this.forceLate ?? (Math.random() < LATE.comes + LATE.never ? (Math.random() < LATE.comes / (LATE.comes + LATE.never) ? 'comes' : 'never') : 'no');
    this.arrived = this.coming = false;
    this.waitLeft = this.confirm = 0;
    if (late === 'no') {
      who.place(pickup.x, pickup.y, Math.atan2(pickup.laneX - pickup.x, pickup.laneY - pickup.y));
      // They watch for the taxi once it is near.
      who.face(() => { const p = this.streets.player(); return Math.hypot(p.x - who.x, p.y - who.y) < 40 ? p : null; });
      this.passenger = who;
      this.guest = null;
    } else {
      who.object.visible = false;
      this.passenger = null;
      this.guest = who;
      this.comes = late === 'comes';
      this.comesIn = LATE.after[0] + Math.random() * (LATE.after[1] - LATE.after[0]);
    }
    this.keep();
    this.pickup = pickup;
    this.destination = { x: q.destination.laneX, y: q.destination.laneY, street: q.destination.street };
    this.waited = 0;
    this.stage = 'pickup';
    this.marker = this.markers.add({ x: pickup.laneX, y: pickup.laneY, colour: '#ffd84d', letter: 'P' });
    this.markers.lead(this.marker);
    this.words.objective(`Pick up ${first} on ${pickup.street}`);
  }

  /** For the checks: who the next request comes from (a folder of public/characters). */
  forceId: string | null = null;
  /** The first name a story asked for by ?story= wants its teller to have ([as the app writes it, Georgian]). */
  forceName: [string, string] | null = null;
  /** Set by the talk: the regular passenger who would ask for this driver now, if there is one (and the dice say so). */
  regular: (() => { id: string; name: string; ka: string; rating: number; rides: number; note?: string } | null) | null = null;

  /** Step S3.2: set by the talk: what the ride under way stands at, the stars it would get now and what it is marked down for. */
  comfort: (() => { stars: number; why: string[]; tag?: string } | null) | null = null;

  /** The stars passengers have given, newest first (the last RATED of them), and the driver's rating: their mean (5 before anybody has rated). */
  ratings: number[] = [];
  get rating(): number {
    return this.ratings.length ? this.ratings.reduce((a, b) => a + b, 0) / this.ratings.length : 5;
  }

  /** Step S3.4: set by the career: told of a paid ride once it is rated, it answers with the experience the ride gave. */
  earned: ((trip: Trip) => number) | null = null;
  /**
   * Step S3.5: the terms the driver has earned with their level (career.ts): whether a request shows where it goes,
   * the share of a fare the app keeps, how much longer the shortest ride is (m), and what tips are multiplied by.
   */
  terms = { sees: false, commission: COMMISSION, longer: 0, tips: 1 };
  /** Step S4.1: set by the day: how many ask for a taxi at this hour (requests come this much quicker), and what the app multiplies fares by. */
  demand: (() => { rate: number; surge: number }) | null = null;
  /** For the checks: the next requests are Comfort ones (true), or none is (false). */
  forceComfort: boolean | null = null;
  /** Step S3.3: whether each of the last requests was taken, newest first; the share taken (null while there are too few to judge). */
  answers: boolean[] = [];
  get acceptance(): number | null {
    return this.answers.length >= ACCEPT.after ? this.answers.filter(Boolean).length / this.answers.length : null;
  }
  /** The app has blocked the account until the next day (day.ts ends the shift, and opens the account again in the morning). */
  blocked = false;
  onBlocked: (() => void) | null = null;
  /** Seconds for which no requests come, for having turned too many down. */
  paused = 0;

  /** Step S3.3: where the driver stands with the app. */
  get standing(): Standing {
    const n = this.ratings.length, r = this.rating, a = this.acceptance;
    if (this.blocked) return 'blocked';
    if (n >= STANDING.after && r < STANDING.warn) return 'warned';
    return n >= STANDING.topAfter && r >= STANDING.top && (a === null || a >= ACCEPT.warn) ? 'top' : 'good';
  }

  /** What a tip is multiplied by. */
  get tipRate(): number {
    return (this.standing === 'top' ? COMFORT.tips : 1) * this.terms.tips;
  }

  /** The standing was `was` before something changed: the app says what is different now. */
  private moved(was: Standing): void {
    const now = this.standing, r = `★ ${this.rating.toFixed(2)}`, plus = Math.round((COMFORT.rate - 1) * 100);
    if (now === was) return;
    if (now === 'top') this.words.message('Taxi', `Your rating is ${r}: you are a top driver. Comfort requests come to you now (longer rides, ${plus}% dearer), and tips are bigger.`);
    else if (was === 'top') this.words.message('Taxi', `You are no longer a top driver: no Comfort requests for now. It takes ★ ${STANDING.top.toFixed(1)} and ${Math.round(ACCEPT.warn * 100)}% of requests taken.`);
    if (now === 'warned') this.words.message('Taxi', `Warning: your rating is ${r}. Under ★ ${STANDING.block.toFixed(1)} the app blocks your account for the rest of the day.`);
  }

  /** A request was taken, or not (turned down, left unanswered, or cancelled after taking). */
  private answered(took: boolean): void {
    const was = this.standing, before = this.acceptance;
    this.answers.unshift(took);
    this.answers.length = Math.min(this.answers.length, ACCEPT.of);
    const a = this.acceptance;
    if (a !== null && !took) {
      const share = `${Math.round(a * 100)}% of your last ${this.answers.length} requests`;
      if (a < ACCEPT.pause) {
        this.paused = ACCEPT.seconds;
        this.words.message('Taxi', `You have taken only ${share}. The app has paused your requests for ${Math.round(ACCEPT.seconds / 60)} minutes.`);
      } else if (a < ACCEPT.warn && (before === null || before >= ACCEPT.warn)) this.words.message('Taxi', `You have taken only ${share}. Under ${Math.round(ACCEPT.pause * 100)}% the app pauses your requests.`);
    }
    this.moved(was);
    this.keep();
  }

  /** The passenger of the last ride rates the driver (talk.ts decides what for). */
  rate(stars: number, review: string): void {
    const last = this.history[0];
    if (last?.end !== 'paid') return;
    // (Step S5.4: a street fare is nothing to the app: no stars, only the experience.)
    if (last.hail) { if (this.earned) last.xp = this.earned(last); this.keep(); return; }
    const was = this.standing;
    last.stars = stars;
    if (review) last.review = review;
    this.ratings.unshift(stars);
    this.ratings.length = Math.min(this.ratings.length, RATED);
    const xp = this.earned ? (last.xp = this.earned(last)) : 0;
    this.words.message('Taxi', `${last.name} rated you ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}${review ? `: “${review}”` : '.'}${xp ? ` +${xp} XP` : ''}`);
    // Step S3.3: too low a rating, and the account is blocked until tomorrow.
    if (!this.blocked && this.ratings.length >= STANDING.after && this.rating < STANDING.block) {
      this.blocked = true;
      this.paused = 0;
      this.words.message('Taxi', `Your rating has fallen to ★ ${this.rating.toFixed(2)}. The app has blocked your account for the rest of the day.`);
      this.onBlocked?.();
    } else this.moved(was);
    this.keep();
  }

  /** The next day: a blocked account is open again, on probation. */
  reinstate(): void {
    if (!this.blocked) return;
    this.blocked = false;
    this.ratings = new Array<number>(STANDING.probationOf).fill(STANDING.probation);
    this.words.message('Taxi', `Your account is open again, on probation: your rating starts from ★ ${STANDING.probation.toFixed(1)}.`);
    this.keep();
  }

  /** Step T8.2: a tip on top of the last ride's fare (the app takes nothing of it). */
  tip(amount: number, why: string): void {
    this.money.pay(amount, 'Tip');
    const last = this.history[0];
    if (last?.end === 'paid') last.tip = (last.tip ?? 0) + amount;
    this.totals.net += amount;
    this.totals.tips = (this.totals.tips ?? 0) + amount;
    this.words.message('Taxi', why);
    this.keep();
  }

  /** For the checks: the next request taken has its passenger standing at the kerb ('no'), coming out late, or never coming. */
  forceLate: 'no' | 'comes' | 'never' | null = null;

  /** Turns the request on the screen down. */
  decline(): void {
    if (this.stage !== 'request' || this.looking) return;
    this.declined++;
    this.heard?.('declined');
    this.dismiss();
    this.answered(false);
  }

  /** Step T3.1: goes online or offline. Offline, a request on the screen goes to somebody else. */
  setOnline(online: boolean): void {
    if (online === this.online) return;
    this.online = online;
    if (!online && this.stage === 'request' && !this.looking) this.dismiss();
    if (online) this.wait = Math.min(this.wait, NEXT[0]);
    this.heard?.('switch');
    this.keep();
  }

  /** Step T3.3: the driver gives up a ride they took, before the passenger is in. */
  cancel(): void {
    if (this.stage !== 'pickup') return;
    this.cancelled++;
    this.record('cancelled', 0, 0, 0);
    this.words.message('Taxi', `You cancelled ${this.first}'s ride.`);
    this.release();
    // (It counts as a request not taken after all.)
    if (this.answers[0]) this.answers.shift();
    this.answered(false);
  }

  /** The ride is over before it began: whoever stands at the kerb goes their way, and the taxi is free. */
  private release(): void {
    this.guest = null;
    this.waitLeft = this.confirm = 0;
    this.arrived = this.coming = false;
    if (this.passenger) { this.finish(this.passenger); return; }
    this.clearMarker();
    this.words.objective(null);
    this.pickup = this.destination = this.request = null;
    this.stage = 'free';
    this.wait = NEXT[0] + Math.random() * (NEXT[1] - NEXT[0]);
  }

  /** Writes a ride into the history and the sums, and keeps them. */
  private record(end: Trip['end'], fare: number, net: number, commission: number, q: Request | null = this.request, metres = this.metres): void {
    this.history.unshift({ name: q?.name ?? '?', from: q?.pickup.street ?? '', to: q?.destination.street ?? '', metres: end === 'paid' ? Math.round(metres) : 0, fare, commission, net, end, day: this.day, ...(q?.hail ? { hail: true } : {}) });
    this.history.length = Math.min(this.history.length, 30);
    const T = this.totals;
    if (end === 'paid') { T.rides++; T.metres += metres; }
    T.gross += fare; T.commission += commission; T.net += net;
    this.keep();
  }

  /** What the app remembers between visits (the browser keeps it beside the save). */
  private keep(): void {
    this.changed++;
    try {
      localStorage.setItem(KEPT, JSON.stringify({ online: this.online, history: this.history, totals: this.totals, ratings: this.ratings, answers: this.answers, blocked: this.blocked, taken: this.taken, declined: this.declined, missed: this.missed, cancelled: this.cancelled, paid: this.paid, lost: this.lost }));
    } catch { /* private browsing: it lasts for this visit */ }
  }

  private restore(): void {
    try {
      const k = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Partial<Pick<Rides, 'online' | 'history' | 'totals' | 'ratings' | 'answers' | 'blocked' | 'taken' | 'declined' | 'missed' | 'cancelled' | 'paid' | 'lost'>> | null;
      if (!k || !Array.isArray(k.history) || !k.totals) return;
      this.online = k.online !== false;
      this.history = k.history;
      if (Array.isArray(k.ratings)) this.ratings = k.ratings;
      if (Array.isArray(k.answers)) this.answers = k.answers;
      this.blocked = !!k.blocked;
      this.totals = { ...this.totals, ...k.totals };
      this.taken = k.taken ?? 0; this.declined = k.declined ?? 0; this.missed = k.missed ?? 0; this.cancelled = k.cancelled ?? 0; this.paid = k.paid ?? 0; this.lost = k.lost ?? 0;
    } catch { /* nothing kept, or it cannot be read */ }
  }

  /** A new game: the app starts empty and online. */
  reset(): void {
    this.online = true;
    this.history = [];
    this.ratings = [];
    this.answers = [];
    this.blocked = false;
    this.paused = 0;
    this.totals = { rides: 0, gross: 0, commission: 0, net: 0, metres: 0 };
    this.taken = this.declined = this.missed = this.cancelled = this.paid = this.lost = 0;
    this.keep();
  }

  /** The request is gone, taken by nobody here; the next comes in a while. */
  private dismiss(): void {
    this.request = null;
    this.stage = 'free';
    this.wait = NEXT[0] + Math.random() * (NEXT[1] - NEXT[0]);
  }

  /** The app's keys: O goes online or offline; with a request up Y takes it and X turns it down; with a ride taken, X twice cancels it. True when the key was one of them. */
  key(e: KeyboardEvent): boolean {
    if (e.repeat) return false;
    if (e.code === 'KeyO') { this.setOnline(!this.online); return true; }
    if (this.stage === 'request') {
      if (e.code === 'KeyY') { void this.accept(); return true; }
      if (e.code === 'KeyX') { this.decline(); return true; }
    } else if (this.stage === 'pickup' && e.code === 'KeyX') {
      if (this.confirm > 0) this.cancel(); else this.confirm = CONFIRM;
      return true;
    }
    return false;
  }

  /**
   * A place to stand on the pavement beside a street, between `near` and `far` metres from (x, y): where it is, the
   * street's name, and the spot in the lane beside it. Null when this try found none.
   */
  kerbside(x: number, y: number, near: number, far: number): Kerb | null {
    const N = this.nav, s = this.spot, k = this.kerb;
    const hit = N.randomSpot(true, x, y, near, far, Math.random, s);
    if (!hit || N.laneJunction[hit.line] >= 0) return null;
    const laneX = s.x, laneY = s.y, laneZ = s.z, n = Math.hypot(s.dx, s.dy) || 1, heading = Math.atan2(s.dx, s.dy);
    // The lanes run on past the streets built in detail, into the distant view round the edge: nobody waits out there.
    if (!this.world.detailedAt(laneX, laneY)) return null;
    // The pavement on the right of the way the lane runs (the traffic keeps right), close by: the lane along the kerb, not one in the middle of an avenue.
    const rx = s.dy / n, ry = -s.dx / n;
    const path = N.nearestPath(laneX + rx * 4, laneY + ry * 4, 3.5, k);
    if (!path) return null;
    // Not in the road, and on the lane's own side of it.
    if (N.fromLanes(k.x, k.y, laneZ, 3) < 2.4 || (k.x - laneX) * rx + (k.y - laneY) * ry < 1.5) return null;
    // Not where a parked car stands between them and the road (known only where the street is loaded, which near by it is).
    if (this.world.life.cars.nearest(k.x, -k.y, 3.2)) return null;
    const street = this.world.streets.nearest(laneX, laneY, 30);
    const name = street?.nameEn || street?.name;
    if (!name) return null;
    return { x: k.x, y: k.y, street: name, laneX, laneY, heading, ...(street?.name && street.name !== name ? { ka: street.name } : {}) };
  }

  /** They are in: the meter starts and the way leads to where they are going. */
  private begin(x: number, z: number): void {
    const d = this.destination!;
    this.stage = 'riding';
    this.metres = this.seconds = this.alone = this.extra = 0;
    this.parked = this.asked = this.waive = this.owing = false;
    this.errand = null;
    this.last.x = x; this.last.z = z; this.last.set = true;
    this.marker = this.markers.add({ x: d.x, y: d.y, colour: '#58d68d', letter: 'D' });
    this.markers.lead(this.marker);
    this.words.objective(`Take ${this.first} to ${d.street}`);
  }

  /** The ride is lost: nothing is paid, and whoever it was goes their own way. */
  private lose(why: string, stars?: number): void {
    this.lost++;
    this.record('lost', 0, 0, 0);
    if (stars) {
      // (Step S5.3: left behind, they rate the driver all the same.)
      const was = this.standing;
      this.history[0].stars = stars;
      this.ratings.unshift(stars);
      this.ratings.length = Math.min(this.ratings.length, RATED);
      this.words.message('Taxi', `${why} ${this.first} rated you ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}.`);
      this.moved(was);
      this.keep();
    } else this.words.message('Taxi', why);
    if (this.passenger) this.finish(this.passenger);
  }

  /** Whoever it was walks off along the pavement, and the taxi is free again. */
  private finish(who: Actor): void {
    this.clearMarker();
    this.words.objective(null);
    this.walkOff(who);
    if (this.companion) this.walkOff(this.companion);
    this.errand = null;
    this.passenger = this.companion = this.pickup = this.destination = this.request = null;
    this.stage = 'free';
    this.wait = NEXT[0] + Math.random() * (NEXT[1] - NEXT[0]);
    this.last.set = false;
  }

  /** Somebody walks off along the pavement, and is seen for a while yet. */
  private walkOff(who: Actor): void {
    who.face(null);
    for (let tries = 0; tries < 8; tries++) {
      const to = this.nav.randomSpot(false, who.x, who.y, 35, 90, Math.random, this.kerb);
      if (to && who.walkTo(this.kerb.x, this.kerb.y, tries > 4 ? HURRY : undefined)) break;
    }
    this.leaving.set(who, 0);
  }

  private clearMarker(): void {
    if (!this.marker) return;
    if (this.markers.leading === this.marker) this.markers.lead(null);
    this.markers.remove(this.marker);
    this.marker = null;
  }

  /** The meter: what the ride costs so far, or how long the passenger will still wait alone. */
  private show(): void {
    let text = '';
    if (this.stage === 'pickup' && this.confirm > 0) text = 'Press X again to cancel this ride';
    else if (this.stage === 'pickup' && this.waitLeft > 0) text = `Waiting for ${this.first}: 0:${String(Math.ceil(this.waitLeft)).padStart(2, '0')}`;
    else if (this.stage === 'errand' && this.errand) { const w = Math.floor(this.errand.waited); text = `${this.errand.then === 'board' ? `${lari(this.fare)} · ` : ''}${this.errand.label} · ${Math.floor(w / 60)}:${String(w % 60).padStart(2, '0')}`; }
    else if (this.stage === 'riding') text = this.alone > 0 ? `Passenger waiting: ${Math.max(0, Math.ceil(PATIENCE - this.alone))} s` : `${lari(this.fare)}${this.request?.hail ? ' agreed' : ''} · ${(this.metres / 1000).toFixed(1)} km · ${Math.floor(this.seconds / 60)}:${String(Math.floor(this.seconds % 60)).padStart(2, '0')}`;
    const q = this.stage === 'request' ? this.request : null, left = q ? Math.ceil(q.left) : 0, key = q ? `${q.name}|${left}` : '';
    if (key !== this.cardShown) {
      this.cardShown = key;
      this.card.hidden = !q;
      if (q) {
        const far = (m: number): string => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
        const row = (cls: string, ...parts: (string | HTMLElement)[]): HTMLElement => { const d = Object.assign(document.createElement('div'), { className: cls }); d.append(...parts); return d; };
        const kbd = (k: string): HTMLElement => Object.assign(document.createElement('kbd'), { textContent: k });
        const side = (text: string): HTMLElement => Object.assign(document.createElement('span'), { className: 'side', textContent: text });
        const plus = [q.comfort ? `Comfort +${Math.round((COMFORT.rate - 1) * 100)}%` : '', q.surge ? `Busy ×${q.surge.toFixed(1)}` : ''].filter(Boolean).join(' · ');
        this.card.className = `panel${q.comfort ? ' comfort' : ''}${q.surge ? ' surge' : ''}`;
        this.card.replaceChildren(
          row('head', q.comfort ? 'Comfort request' : 'Ride request', side(`${left} s`)),
          row('who', q.name, side(`★ ${q.rating.toFixed(1)} · ${q.known && !q.note ? 'rode with you before' : `${q.rides} rides`}`)),
          ...(q.note ? [row('to hidden', q.note)] : []),
          row('from', `From ${q.pickup.street}`, side(far(q.away))),
          // Step S3.5: where the ride goes and what it pays show only to a driver who has that perk.
          ...(this.terms.sees
            ? [row('to', `To ${q.destination.street}`, side(far(q.trip))), row('pay', `About ${lari(q.estimate)}`, ...(plus ? [side(plus)] : []))]
            : [row('to hidden', 'Destination shown at pickup'), ...(plus ? [row('pay', plus)] : [])]),
          row('keys', kbd('Y'), ' accept ', kbd('X'), ' decline'),
        );
      }
    }
    // Step S3.2: beside the meter, the comfort of the ride: five marks for the stars it stands at, and what took any away.
    const comfort = this.stage === 'riding' && this.alone <= 0 ? this.comfort?.() ?? null : null;
    const stamp = comfort ? `${text}|${comfort.stars}|${comfort.why.join()}|${comfort.tag ?? ''}` : text;
    if (stamp === this.shown) return;
    this.shown = stamp;
    this.meter.hidden = !text;
    this.meter.textContent = text;
    if (comfort) {
      const bar = Object.assign(document.createElement('span'), { className: `comfort s${comfort.stars}`, title: 'Comfort' });
      for (let i = 0; i < 5; i++) bar.append(Object.assign(document.createElement('i'), { className: i < comfort.stars ? '' : 'off' }));
      this.meter.append(bar);
      const why = comfort.why.slice(0, 2).map((w) => FAULTS[w] ?? w).join(', ');
      if (why) this.meter.append(Object.assign(document.createElement('span'), { className: 'why', textContent: why }));
      // Step S4.2: under them, what kind of passenger this is (in a hurry, and how long is left; wants to sleep; …).
      if (comfort.tag) this.meter.append(Object.assign(document.createElement('div'), { className: 'kind', textContent: comfort.tag }));
    }
  }
}
