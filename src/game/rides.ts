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

/** Nobody; a request is on the screen; somebody waits at a kerb; they are getting in; they are being driven; they are getting out. */
export type RideStage = 'free' | 'request' | 'pickup' | 'boarding' | 'riding' | 'alighting';

/** The fare, lari: to start, a kilometre, a minute; and the least a ride costs. A first guess at Tbilisi's prices. */
export const FARE = { base: 2, perKm: 0.8, perMinute: 0.2, least: 4 };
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

/** A request stays on the screen this long, s. */
const ANSWER = 15;
/** What the fare is guessed from before the ride: the speed a ride through town averages, m/s. */
const TOWN_SPEED = 6;

/** First names for each of the people of the street (passersby.ts), and the letters a surname is cut to. */
const NAMES: Record<string, string[]> = {
  'woman-trench': ['Nino', 'Tamar', 'Mariam', 'Ana'],
  'man-leather': ['Giorgi', 'Levan', 'Dato', 'Irakli'],
  grandma: ['Eteri', 'Manana', 'Nana', 'Tsiala'],
  student: ['Luka', 'Saba', 'Sandro', 'Nika'],
  'woman-blazer': ['Salome', 'Ketevan', 'Natia', 'Sopo'],
  grandpa: ['Givi', 'Tengiz', 'Otar', 'Vakhtang'],
  'girl-puffer': ['Elene', 'Lizi', 'Anano', 'Barbare'],
  'man-tracksuit': ['Zura', 'Gela', 'Beka', 'Tornike'],
};
const SURNAMES = 'BGDKLMNSTKhChJTs'.match(/[A-Z][a-z]?/g)!;

/** A request for a ride, as the card shows it. */
export interface Request {
  /** Which of the people of the street it is, and what they are called. */
  id: string;
  name: string;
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
}

interface Place { x: number; y: number; street: string }
interface Kerb extends Place { laneX: number; laneY: number; heading: number }

export class Rides {
  stage: RideStage = 'free';
  /** The request on the screen, and who asked (kept through the ride). */
  request: Request | null = null;
  /** Requests taken, turned down, and left unanswered: for the checks. */
  taken = 0;
  declined = 0;
  missed = 0;
  /** Told of what should be heard: a request coming in, and its answer. */
  heard: ((what: 'request' | 'taken' | 'declined') => void) | null = null;
  /** Who is waiting or riding, where they wait and where they want to go. */
  passenger: Actor | null = null;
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
  /** False: nobody new turns up (a ride under way still goes on). */
  on = true;

  private marker: Marker | null = null;
  private readonly actors = new Map<string, Promise<Actor | null>>();
  /** Those who have got out and are walking off: how long ago. */
  private readonly leaving = new Map<Actor, number>();
  private looking = false;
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
  }

  /** What the ride costs so far, lari. */
  get fare(): number {
    return Math.max(FARE.least, Math.round((FARE.base + (this.metres / 1000) * FARE.perKm + (this.seconds / 60) * FARE.perMinute) * 10) / 10);
  }

  /** Call every frame, before the cars are moved. */
  update(dt: number): void {
    const taxi = this.taxi();
    for (const [a, t] of this.leaving) {
      a.update(dt);
      const p = this.streets.player(), far = Math.hypot(a.x - p.x, a.y - p.y);
      if (t + dt > GONE.seconds || far > GONE.metres) { a.object.visible = false; this.leaving.delete(a); } else this.leaving.set(a, t + dt);
    }
    if (!taxi) return;
    const atWheel = this.driving.stage === 'driving' && this.driving.car === taxi, who = this.passenger;
    who?.update(dt);
    this.driving.hold = false;
    const o = taxi.object.position;
    if (this.stage === 'free') {
      if (this.on && atWheel && !this.looking && (this.wait -= dt) <= 0) this.offer(o.x, -o.z, taxi.heading);
    } else if (this.stage === 'request' && this.request) {
      // Unanswered, or the driver has got out: it goes to somebody else.
      if ((this.request.left -= dt) <= 0 || !atWheel) { this.missed++; this.dismiss(); }
    } else if (this.stage === 'pickup' && who && this.pickup) {
      this.waited += dt;
      // Stopped beside them, or at the mark in the lane they stand by.
      if (atWheel && Math.abs(taxi.speed) < STOP.speed && (Math.hypot(who.x - o.x, who.y + o.z) < STOP.reach || Math.hypot(this.pickup.laneX - o.x, this.pickup.laneY + o.z) < STOP.mark)) {
        // Into the back, by the door on their side of the car.
        const side = taxi.object.worldToLocal(who.object.position.clone()).x > 0 ? 3 : 2;
        who.face(null);
        who.board(taxi, side as Seat);
        this.clearMarker();
        this.words.objective(null);
        this.stage = 'boarding';
      } else if (this.waited > KERB_PATIENCE) this.lose(`${this.first} stopped waiting and went another way.`);
    } else if (this.stage === 'boarding' && who) {
      // The car stands while they get in.
      this.driving.hold = true;
      if (who.riding?.stage === 'seated') this.begin(o.x, o.z);
      else if (!who.riding && !who.boarding) who.board(taxi, 3, true);
    } else if (this.stage === 'riding' && who && this.destination) {
      // (A jump is no driving: being put somewhere else by a key adds nothing to the meter.)
      const step = this.last.set ? Math.hypot(o.x - this.last.x, o.z - this.last.z) : 0;
      if (step < 5) this.metres += step;
      this.last.x = o.x; this.last.z = o.z; this.last.set = true;
      this.seconds += dt;
      const d = this.destination;
      if (!atWheel) {
        // Left alone in the car, they do not wait long.
        if ((this.alone += dt) >= PATIENCE) { who.alight(); this.stage = 'alighting'; this.paying = false; }
      } else {
        this.alone = 0;
        if (Math.abs(taxi.speed) < STOP.speed && Math.hypot(d.x - o.x, d.y + o.z) < STOP.drop) { who.alight(); this.stage = 'alighting'; this.paying = true; this.clearMarker(); }
      }
    } else if (this.stage === 'alighting' && who) {
      this.driving.hold = atWheel;
      if (!who.riding) {
        if (this.paying) {
          const fare = this.fare;
          this.money.pay(fare, 'Fare');
          this.paid++;
          this.words.message('Taxi', `${this.first} paid ${lari(fare)} for ${(this.metres / 1000).toFixed(1)} km in ${Math.max(1, Math.round(this.seconds / 60))} min.`);
          this.finish(who);
        } else this.lose(`${this.first} got tired of waiting and left without paying.`);
      }
    }
    this.show();
  }

  private paying = false;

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
    for (let tries = 0; tries < 12 && !destination; tries++) {
      const at = this.kerbside(pickup.x, pickup.y, TRIP[0] * 0.7, TRIP[1] * 0.8);
      if (!at || at.street === pickup.street) continue;
      const way = R.find(pickup.laneX, pickup.laneY, at.laneX, at.laneY, true, pickup.heading);
      if (way && way.length >= TRIP[0] && way.length <= TRIP[1]) { destination = at; trip = way.length; }
    }
    if (!destination) return;
    const ids = PASSERSBY.filter((p) => !p.officer).map((p) => p.id).filter((id) => ![...this.leaving.keys()].some((a) => a.id === id));
    const id = ids[Math.floor(Math.random() * ids.length)] ?? PASSERSBY[0].id;
    const names = NAMES[id] ?? ['Nika'], pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
    // Most passengers are rated well; a few are not.
    const rating = Math.round((5 - 0.9 * Math.random() ** 2.2) * 10) / 10;
    this.request = {
      id, name: `${pick(names)} ${pick(SURNAMES)}.`, rating, rides: 3 + Math.floor(Math.random() ** 2 * 600),
      pickup, destination, away: toThem, trip,
      estimate: Math.max(FARE.least, Math.round((FARE.base + (trip / 1000) * FARE.perKm + (trip / TOWN_SPEED / 60) * FARE.perMinute) * 2) / 2),
      left: ANSWER,
    };
    this.stage = 'request';
    this.heard?.('request');
    // They are fetched from the files while the card is up, so that they stand there at once when taken.
    void this.actor(id);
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
    who.place(pickup.x, pickup.y, Math.atan2(pickup.laneX - pickup.x, pickup.laneY - pickup.y));
    // They watch for the taxi once it is near.
    who.face(() => { const p = this.streets.player(); return Math.hypot(p.x - who.x, p.y - who.y) < 40 ? p : null; });
    this.passenger = who;
    this.pickup = pickup;
    this.destination = { x: q.destination.laneX, y: q.destination.laneY, street: q.destination.street };
    this.waited = 0;
    this.stage = 'pickup';
    this.marker = this.markers.add({ x: pickup.laneX, y: pickup.laneY, colour: '#ffd84d', letter: 'P' });
    this.markers.lead(this.marker);
    this.words.objective(`Pick up ${first} on ${pickup.street}`);
  }

  /** Turns the request on the screen down. */
  decline(): void {
    if (this.stage !== 'request' || this.looking) return;
    this.declined++;
    this.heard?.('declined');
    this.dismiss();
  }

  /** The request is gone, taken by nobody here; the next comes in a while. */
  private dismiss(): void {
    this.request = null;
    this.stage = 'free';
    this.wait = NEXT[0] + Math.random() * (NEXT[1] - NEXT[0]);
  }

  /** The keys of a request: Y takes it, X turns it down. True when the key was one of them. */
  key(e: KeyboardEvent): boolean {
    if (this.stage !== 'request' || e.repeat) return false;
    if (e.code === 'KeyY') { void this.accept(); return true; }
    if (e.code === 'KeyX') { this.decline(); return true; }
    return false;
  }

  /**
   * A place to stand on the pavement beside a street, between `near` and `far` metres from (x, y): where it is, the
   * street's name, and the spot in the lane beside it. Null when this try found none.
   */
  private kerbside(x: number, y: number, near: number, far: number): Kerb | null {
    const N = this.nav, s = this.spot, k = this.kerb;
    const hit = N.randomSpot(true, x, y, near, far, Math.random, s);
    if (!hit || N.laneJunction[hit.line] >= 0) return null;
    const laneX = s.x, laneY = s.y, laneZ = s.z, n = Math.hypot(s.dx, s.dy) || 1, heading = Math.atan2(s.dx, s.dy);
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
    return { x: k.x, y: k.y, street: name, laneX, laneY, heading };
  }

  /** They are in: the meter starts and the way leads to where they are going. */
  private begin(x: number, z: number): void {
    const d = this.destination!;
    this.stage = 'riding';
    this.metres = this.seconds = this.alone = 0;
    this.last.x = x; this.last.z = z; this.last.set = true;
    this.marker = this.markers.add({ x: d.x, y: d.y, colour: '#58d68d', letter: 'D' });
    this.markers.lead(this.marker);
    this.words.objective(`Take ${this.first} to ${d.street}`);
  }

  /** The ride is lost: nothing is paid, and whoever it was goes their own way. */
  private lose(why: string): void {
    this.lost++;
    this.words.message('Taxi', why);
    if (this.passenger) this.finish(this.passenger);
  }

  /** Whoever it was walks off along the pavement, and the taxi is free again. */
  private finish(who: Actor): void {
    this.clearMarker();
    this.words.objective(null);
    who.face(null);
    for (let tries = 0; tries < 8; tries++) {
      const to = this.nav.randomSpot(false, who.x, who.y, 35, 90, Math.random, this.kerb);
      if (to && who.walkTo(this.kerb.x, this.kerb.y, tries > 4 ? HURRY : undefined)) break;
    }
    this.leaving.set(who, 0);
    this.passenger = this.pickup = this.destination = this.request = null;
    this.stage = 'free';
    this.wait = NEXT[0] + Math.random() * (NEXT[1] - NEXT[0]);
    this.last.set = false;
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
    if (this.stage === 'riding') text = this.alone > 0 ? `Passenger waiting: ${Math.max(0, Math.ceil(PATIENCE - this.alone))} s` : `${lari(this.fare)} · ${(this.metres / 1000).toFixed(1)} km · ${Math.floor(this.seconds / 60)}:${String(Math.floor(this.seconds % 60)).padStart(2, '0')}`;
    const q = this.stage === 'request' ? this.request : null, left = q ? Math.ceil(q.left) : 0, key = q ? `${q.name}|${left}` : '';
    if (key !== this.cardShown) {
      this.cardShown = key;
      this.card.hidden = !q;
      if (q) {
        const far = (m: number): string => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
        const row = (cls: string, ...parts: (string | HTMLElement)[]): HTMLElement => { const d = Object.assign(document.createElement('div'), { className: cls }); d.append(...parts); return d; };
        const kbd = (k: string): HTMLElement => Object.assign(document.createElement('kbd'), { textContent: k });
        const side = (text: string): HTMLElement => Object.assign(document.createElement('span'), { className: 'side', textContent: text });
        this.card.replaceChildren(
          row('head', 'Ride request', side(`${left} s`)),
          row('who', q.name, side(`★ ${q.rating.toFixed(1)} · ${q.rides} rides`)),
          row('from', `From ${q.pickup.street}`, side(far(q.away))),
          row('to', `To ${q.destination.street}`, side(far(q.trip))),
          row('pay', `About ${lari(q.estimate)}`),
          row('keys', kbd('Y'), ' accept ', kbd('X'), ' decline'),
        );
      }
    }
    if (text === this.shown) return;
    this.shown = text;
    this.meter.hidden = !text;
    this.meter.textContent = text;
  }
}
