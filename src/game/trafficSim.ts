// Step 7.2: cars that follow the lanes.
//
// Each car sits on a lane at some distance along it, and knows the next few
// lanes it means to take. Every frame it looks at what is ahead on that route
// (the car in front, a junction it may not enter yet, people on a crossing,
// the player) and picks a speed the way a calm driver would: up to the limit
// when the road is clear, easing off early for anything in the way.
//
// At a junction, the curves that cross each other are known from the map
// file. A car may start a curve only when no car holds a curve crossing it,
// nobody with right of way is about to, and there is room to leave the
// junction on the far side.
//
// Nothing here draws or touches the physics engine: traffic.ts does that.
import type { Nav, Route, Spot } from './nav.ts';
import { TURN_LEFT, TURN_STRAIGHT } from './nav.ts';

/** Something on the road that is not traffic: the player, or a car the player drives or has left. Map metres. */
export interface Obstacle { x: number; y: number; /** Its height, when known: a car on a bridge does not stop for what is on the road below. */ z?: number; r: number; vx: number; vy: number; /** Someone who will be gone in a moment (a driver running from a car): cars wait for them and do not set out to go round. */ brief?: boolean; /** The player on foot. A car brakes for them as hard as a car can, and no harder: step out right in front of one and it hits you (step 8.9). */ soft?: boolean }

/**
 * Half-length and half-width of the three car bodies, the bus and the minibus (see cars.ts), the kinds drawn in code
 * for Phase 11 (old saloon, German saloon, van, tow truck, tipper), then the cars made from model files.
 */
const SIZE: [number, number][] = [[2.25, 0.9], [2.0, 0.88], [2.3, 0.94], [6, 1.27], [3.45, 1.02], [2.05, 0.82], [2.38, 0.9], [2.95, 1.0], [3.25, 1.05], [4.0, 1.25]];
const WHEELBASE = [2.75, 2.5, 2.84, 5.9, 3.75, 2.42, 2.8, 3.66, 3.9, 4.6];
export const BODY_BUS = 3, BODY_MINIBUS = 4;
/** Phase 11's kinds drawn in code, until models of them come from Meshy: an old boxy saloon, an old German saloon, a panel van, a flatbed tow truck, a tipper. */
export const BODY_OLD = 5, BODY_GERMAN = 6, BODY_VAN = 7, BODY_TOW = 8, BODY_TIPPER = 9;
/** The body number of the first car made from a model file (public/vehicles, vehicles.ts); the next ones follow. */
export const BODY_MODEL = 10;
/** The paint number that makes a saloon (body 0) a patrol car (step 11.5); one saloon in POLICE_SHARE is one. */
export const POLICE_PAINT = 12, POLICE_SHARE = 80;
/** Paint numbers beyond the car colours (PAINTS in cars.ts): the yellow of tow trucks and old marshrutkas, a builder's orange. */
export const YELLOW_PAINT = 13, ORANGE_PAINT = 14;
export const isBus = (body: number): boolean => body === BODY_BUS || body === BODY_MINIBUS;
/** How hard each body pulls away, m/s². */
const PULL = [1.9, 1.9, 1.9, 1.15, 1.5, 1.6, 1.9, 1.5, 1.2, 0.95];
/** The part of all new cars in traffic, and of the parked cars, that each of Phase 11's kinds drawn in code is. */
export const CODE_KINDS: { body: number; share: number; parked: number }[] = [
  { body: BODY_OLD, share: 0.04, parked: 0.05 },
  // The Mercedes made from a model file (public/vehicles/mercedes) has taken the German saloon's place in the street.
  { body: BODY_GERMAN, share: 0, parked: 0 },
  { body: BODY_VAN, share: 0.03, parked: 0.025 },
  { body: BODY_TOW, share: 0.006, parked: 0.004 },
  { body: BODY_TIPPER, share: 0.012, parked: 0 },
];
/** The kinds that are not one of the three common cars, and the part of all new cars that is each of them: the kinds above, then the cars made from model files. */
const MODELS: { body: number; share: number }[] = CODE_KINDS.map(({ body, share }) => ({ body, share }));
/** The common cars' part of what the rarer kinds leave: saloons below the first number, hatchbacks below the second, four-by-fours above. */
const SALOONS = 0.38, HATCHBACKS = 0.6;

/** The paint a car of `body` gets from the car colour `paint` (0–8): vans are mostly white, tow trucks yellow, tippers orange. */
export function kindPaint(body: number, paint: number): number {
  if (body === BODY_VAN) return paint < 6 ? 0 : paint === 6 ? 1 : 2;
  if (body === BODY_TOW) return paint < 6 ? YELLOW_PAINT : 0;
  if (body === BODY_TIPPER) return paint < 4 ? ORANGE_PAINT : paint < 7 ? 0 : 4;
  return paint;
}

/** Makes a car from a model file part of the traffic: `share` of the cars that set out are this one. */
export function addModelBody(body: number, halfLength: number, halfWidth: number, wheelbase: number, share: number): void {
  SIZE[body] = [halfLength, halfWidth];
  WHEELBASE[body] = wheelbase;
  // A model that takes the place of a kind drawn in code (the marshrutka for the minibus) pulls away as that kind did.
  PULL[body] ??= PULL[0];
  if (share > 0 && !MODELS.some((m) => m.body === body)) MODELS.push({ body, share });
}
/** Seconds a bus stands at a stop: at least, and at most. */
const DWELL_MIN = 7, DWELL_MAX = 16;

/** A calm driver: pulling away, braking, the gap kept when standing and the seconds kept behind the car in front. */
const BRAKE = 2.6, STANDING_GAP = 2, HEADWAY = 1.15, HARD_BRAKE = 8;
/** Seconds a car waits for others at a junction before it stops being polite. */
const PATIENCE = 8;
/** A car that has waited this long at a junction is let in: the others hold back until it has gone, s. */
const LET_IN = 20;
/** Cars that have stood this long for people on a crossing get a turn of their own, this long, s. */
const CARS_WAIT = 9, CARS_TURN = 7;
/** How many points of the road ahead each car keeps, and how far apart. */
const AHEAD = 16, AHEAD_STEP = 1.5;
/** Going round something that stands in the lane: how fast, over how many metres the car comes back into its lane, how often it looks whether the way round is clear. */
const PASS_SPEED = 5.5, PASS_BACK = 12, PASS_LOOK = 0.4;
/** A car that leaves the map drives on this far past the end of its lane, at most, m. */
const RUN_OUT = 250;
/** Cars stop this much further back from a bus at its stop or a car left in the road than from a car in a queue: room to pull out. Seconds to swing the nose out when there is none. */
const PASS_ROOM = 4, PASS_SWING = 1.2;
/** A driver getting away from gunfire (step 8.7): how far over the limit, how much harder on the accelerator, and for how many seconds. */
const FLEE_SPEED = 1.4, FLEE_PULL = 1.8, FLEE_TIME = 12;
/** A car going back into the traffic (rejoin): no farther than this from the middle of a lane, m; pointing along it at least this much (the cosine of the angle); this much lane clear of other cars each way, m. */
const REJOIN = { aside: 1.6, along: 0.93, room: 6.5 };

export class Car {
  id = 0;
  lane = 0;
  /** Metres along the lane, measured at the middle of the car. */
  s = 0;
  v = 0;
  /** Lanes still to come, nearest first. */
  route: number[] = [];
  /** The lane just left: the back of the car may still be on it. */
  prev = -1;
  body = 0;
  paint = 0;
  plate = 0;
  halfLength = 2.2;
  halfWidth = 0.9;
  /** This driver's idea of the speed limit, as a share of it. */
  keen = 1;
  // Where the car is drawn: map x and y, height, heading (clockwise from north), nose-up tilt.
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  pitch = 0;
  braking = false;
  /** The junction curves this car has been let onto and has not yet cleared. */
  holds: number[] = [];
  /** Seconds spent standing at a junction, and seconds spent standing anywhere. */
  waited = 0;
  stuck = 0;
  /** Standing at a junction because the way out of it is full. */
  blocked = false;
  /** Standing at the line of a junction this frame. */
  atLine = false;
  /** What is holding the car back, for the debug view: 0 nothing, 1 a car in its lane, 2 a junction, 3 a car further on, 4 a car joining, 5 people crossing, 6 the player, 7 a bus stop. */
  why = 0;
  /** For the checks: the car that is holding this one back (its id), or that kept it out of a junction; 0 when none. */
  by = 0;
  /** For the checks: why it was kept out of a junction: 1 no room beyond, 2 a crossing way is taken, 3 another has the right, 4 a red light. */
  refused = 0;
  /**
   * Going round something that stands in the lane (step 7.6): the lane the
   * car is on while it does (-1 when it is not), and measured from the start
   * of that lane where the car starts to move over, where it is fully over,
   * where it starts back and where it is back in line (this may be past the
   * lane's end, on the way through the junction); how far over, metres, left
   * positive; the bus being passed, if it is one.
   */
  passLane = -1;
  passFrom = 0;
  passFull = 0;
  passBack = 0;
  passTo = 0;
  passSide = 0;
  passWhat: Car | null = null;
  passCheck = 0;
  /** Pulling out from right behind the thing: 1 when it starts, 0 once the nose has swung out. The car stands meanwhile. */
  passSwing = 0;
  /** Waiting at a junction for room in the street beyond it: for how long, and which lane it wants room in. */
  roomWait = 0;
  roomExit = -1;
  /** Standing at a red light, or in the queue behind one that is: waiting that is no fault of the traffic. `redFor` counts its seconds. */
  held = false;
  redFor = 0;
  /** Stopped by a red light this step (before anything else in its way). */
  red = false;
  alive = true;
  /** Metres driven, for the turning of the wheels; and how far the front wheels are turned, radians, positive to the right. */
  rolled = 0;
  steer = 0;
  /** Seconds left of getting away from a shot: faster than the limit, though still by the rules of the road. */
  flee = 0;
  // ---- buses only
  /** The line a bus is running, until it reaches the end of it. */
  line: Route | null = null;
  /** Which lane of the line the bus is on (its place in the line's list). */
  linePos = 0;
  /** The next stop of the line it has still to make. */
  stopNext = 0;
  /** Seconds left to stand at the stop it has pulled up at; 0 when not at one. */
  dwell = 0;
  /** Set for a frame when a bus comes to rest at a stop: the people waiting there get on. */
  arrived = false;

  /** How far along its line a bus is, metres. */
  get lineAt(): number {
    return this.line ? this.line.start[this.linePos] + this.s : 0;
  }
}

export class TrafficSim {
  readonly cars: Car[] = [];
  /** Set by the pedestrians: how many are on each crossing, and how many stand waiting at it. */
  readonly crossingBusy: Uint8Array;
  readonly crossingWaiting: Uint8Array;
  /**
   * Seconds left of the cars' turn at each crossing. Where cars have stood a while for people who keep coming,
   * nobody else steps out until the cars have had a go: see `carsTurn`.
   */
  readonly crossingTurn: Float32Array;
  /** Set by the game each frame. */
  obstacles: Obstacle[] = [];
  /** Set by the game each frame: people standing beside the lanes (on an island, off a bus) whom nobody drives round something over. */
  bystanders: Obstacle[] = [];
  /**
   * Set by the game each frame: people out in the road right now (walking over a crossing, or knocked down there).
   * A car brakes for one in its way whatever its lane was told about that crossing, and never sets out to go round one.
   */
  crossers: Obstacle[] = [];
  private readonly nav: Nav;
  private readonly random: () => number;
  private readonly on: Car[][];
  /** The cars that hold each junction curve. */
  private readonly holders: Car[][];
  /** For each car, the points of its route just ahead (x, y pairs from the nose on, `AHEAD_STEP` apart) and how many there are. */
  private path = new Float32Array(0);
  private readonly pathCount: number[] = [];
  private nextId = 1;
  private readonly front: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly rear: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private readonly probe: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  /** The car that last kept another out of a junction, for the checks. */
  private refusedBy = 0;
  /** The ways through junctions that cars who have waited long are being let into: lane to car, as of the last step and of this one. */
  private letIn = new Map<number, Car>();
  private letInNext = new Map<number, Car>();
  /** Room in a full street is taken in the order cars came for it: for each such lane, the car that has waited longest. */
  private roomFor = new Map<number, Car>();
  private roomForNext = new Map<number, Car>();
  private readonly byId = new Map<number, Car>();
  private readonly spare: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  /** Seconds since the traffic began: the clock the lights run on. */
  time = 0;
  /** For the checks: how many times a car has gone round a standing bus, and round something left in the road. */
  roundBus = 0;
  roundOther = 0;
  /** For the checks: why the last car asked was kept out (see Car.refused). */
  private refusedWhy = 0;

  constructor(nav: Nav, random: () => number) {
    this.nav = nav;
    this.random = random;
    this.on = Array.from({ length: nav.lanes.count }, () => []);
    this.holders = Array.from({ length: nav.lanes.count }, () => []);
    this.crossingBusy = new Uint8Array(nav.crossingMarked.length);
    this.crossingWaiting = new Uint8Array(nav.crossingMarked.length);
    this.crossingTurn = new Float32Array(nav.crossingMarked.length);
  }

  /**
   * Is this lane part of a crossing: a junction curve, or a short lane between
   * two junctions that other lanes cut across? Such a lane is taken before
   * driving onto it, and is no place to appear on or to queue.
   */
  private boxed(lane: number): boolean {
    return this.nav.laneJunction[lane] >= 0 || this.nav.laneConflicts[lane].length > 0;
  }

  /** Is there room for a new car or bus at a spot on a lane, `room` metres clear of everything else? */
  private free(lane: number, s: number, room: number): boolean {
    const nav = this.nav;
    for (const c of this.on[lane]) if (Math.abs(c.s - s) < room) return false;
    // Not just behind a car at the start of the next lane, nor just ahead of one finishing the lane before.
    const left = nav.lanes.length[lane] - s;
    if (left < room) for (const n of nav.laneNext[lane]) for (const c of this.on[n]) if (c.s + left < room) return false;
    if (s < room) for (const p of nav.lanePrev[lane]) for (const c of this.on[p]) if (nav.lanes.length[p] - c.s + s < room) return false;
    return true;
  }

  private add(car: Car, lane: number, s: number): Car {
    const nav = this.nav;
    car.id = this.nextId++;
    car.lane = lane;
    car.s = s;
    [car.halfLength, car.halfWidth] = SIZE[car.body];
    this.plan(car);
    car.v = Math.min(nav.bendSpeedAt(lane, s), nav.laneSpeed[lane] * car.keen) * 0.8;
    this.on[lane].push(car);
    this.cars.push(car);
    this.pose(car);
    return car;
  }

  /** Puts a new car on a lane. Null when another car is too close to that spot. */
  spawn(lane: number, s: number): Car | null {
    if (this.boxed(lane) || !this.free(lane, s, 16)) return null;
    const car = new Car();
    const r = this.random();
    // The common three share what the rarer kinds leave, in their own proportions.
    let rest = 1;
    for (const m of MODELS) rest -= m.share;
    rest = Math.max(rest, 0.1);
    car.body = r < SALOONS * rest ? 0 : r < HATCHBACKS * rest ? 1 : 2;
    // The rare cars take the top of the same draw, so the rest of the random sequence is as it was.
    let edge = 1;
    for (const m of MODELS) {
      edge -= m.share;
      if (r >= edge) { car.body = m.body; break; }
    }
    car.paint = kindPaint(car.body, Math.floor(this.random() * 9));
    // A patrol car now and then, out of the draw that made it a saloon (the random sequence is as it was).
    if (car.body === 0 && r < (SALOONS * rest) / POLICE_SHARE) car.paint = POLICE_PAINT;
    car.plate = Math.floor(this.random() * 16);
    car.keen = 0.82 + this.random() * 0.26;
    return this.add(car, lane, s);
  }

  /**
   * A car that was knocked out of the traffic and has come to rest (map x and y, height, heading) goes back into it,
   * standing: on the lane it stands in, if it is near the middle of one and points along it, and nothing is on top
   * of it. Null when it cannot.
   */
  rejoin(x: number, y: number, z: number, heading: number, body: number, paint: number, plate: number): Car | null {
    const nav = this.nav, L = nav.lanes;
    if (!this.marks) {
      this.marks = new Map();
      for (let l = 0; l < L.count; l++) {
        if (this.boxed(l)) continue;
        for (let s = 0; s <= L.length[l]; s += 1.5) {
          const p = L.at(l, s, this.spot), key = `${Math.floor(p.x / 8)},${Math.floor(p.y / 8)}`;
          let list = this.marks.get(key);
          if (!list) this.marks.set(key, (list = []));
          list.push(p.x, p.y, p.z, p.dx, p.dy, l, s);
        }
      }
    }
    const sin = Math.sin(heading), cos = Math.cos(heading);
    let best = REJOIN.aside, lane = -1, at = 0;
    for (let a = Math.floor(x / 8) - 1; a <= Math.floor(x / 8) + 1; a++) for (let b = Math.floor(y / 8) - 1; b <= Math.floor(y / 8) + 1; b++) {
      const list = this.marks.get(`${a},${b}`);
      if (list) for (let i = 0; i < list.length; i += 7) {
        const d = Math.hypot(list[i] - x, list[i + 1] - y);
        if (d < best && Math.abs(list[i + 2] - z) < 3 && list[i + 3] * sin + list[i + 4] * cos > REJOIN.along) { best = d; lane = list[i + 5]; at = list[i + 6]; }
      }
    }
    if (lane < 0 || !this.free(lane, at, REJOIN.room)) return null;
    const car = new Car();
    car.body = body;
    car.paint = paint;
    car.plate = plate;
    car.keen = 0.9;
    this.add(car, lane, at);
    car.v = 0;
    return car;
  }
  private marks: Map<string, number[]> | null = null;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };

  /**
   * Puts a bus on its line, `at` metres from the start of it. `paint` is its
   * livery and `plate` the number it shows. Null when there is no room there,
   * or the spot is inside a junction or too near one.
   */
  spawnBus(line: Route, at: number, paint: number, plate: number): Car | null {
    let pos = 0;
    while (pos < line.lanes.length - 1 && line.start[pos + 1] <= at) pos++;
    const lane = line.lanes[pos], s = at - line.start[pos];
    const body = line.mini ? BODY_MINIBUS : BODY_BUS, room = SIZE[body][0] + 1;
    // Only where the whole bus stands on the lane: one that appeared with its tail across a junction would lock it.
    if (this.boxed(lane) || s < room || this.nav.lanes.length[lane] - s < room || !this.free(lane, s, 24)) return null;
    const car = new Car();
    car.body = body;
    car.paint = paint;
    car.plate = plate;
    car.keen = 0.8 + this.random() * 0.12;
    car.line = line;
    car.linePos = pos;
    while (car.stopNext < line.stops.length && line.stops[car.stopNext].at < at + 12) car.stopNext++;
    return this.add(car, lane, s);
  }

  /**
   * Keeps about `target` cars around a point (map metres): cars left far
   * behind go, and new ones appear where `hidden` says nobody is looking.
   * Call every frame; `tries` is how hard to look for places this time.
   */
  populate(x: number, y: number, target: number, hidden: (x: number, y: number) => boolean, tries = 10): void {
    // Buses are not part of the count: they come on top of the cars asked for.
    let buses = 0;
    for (const car of this.cars) if (car.line) buses++;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i], d = Math.hypot(car.x - x, car.y - y);
      // A bus on its line comes and goes by the timetable (buses.ts); only one that is stuck is taken away here.
      if (car.line) {
        if (car.stuck > 60 && d > 40 && hidden(car.x, car.y)) this.remove(car);
        continue;
      }
      // Off the end of the map, and nobody looking.
      if (car.route.length === 0 && car.s > this.nav.lanes.length[car.lane] + car.halfLength && hidden(car.x, car.y)) { this.remove(car); continue; }
      // A car that has stood for most of a minute has probably met something this file did not foresee.
      if (d > 260 || ((car.stuck > 45 || car.redFor > 180) && d > 40 && hidden(car.x, car.y)) || (this.cars.length - buses > target + 4 && d > 120 && hidden(car.x, car.y))) this.remove(car);
    }
    target += buses;
    for (let k = 0; k < tries && this.cars.length < target; k++) {
      const at = this.nav.randomSpot(true, x, y, 45, 215, this.random, this.probe);
      if (!at || !hidden(this.probe.x, this.probe.y)) continue;
      const px = this.probe.x, py = this.probe.y;
      if (this.obstacles.some((o) => Math.hypot(o.x - px, o.y - py) < 14)) continue;
      // Not where it would arrive at speed upon people already walking over the street.
      if (this.peopleAhead(at.line, at.s - 4, at.s + 32)) continue;
      this.spawn(at.line, at.s);
    }
  }

  /** Is anybody on a crossing over this lane between `from` and `to` metres along it, or over the lanes it leads to? */
  private peopleAhead(lane: number, from: number, to: number): boolean {
    const nav = this.nav, len = nav.lanes.length[lane];
    for (const x of nav.laneCrossings[lane]) if (x.s >= from && x.s <= to && this.crossingBusy[x.crossing] > 0) return true;
    if (to > len) for (const next of nav.laneNext[lane]) if (this.peopleAhead(next, from - len, to - len)) return true;
    return false;
  }

  remove(car: Car): void {
    if (!car.alive) return;
    car.alive = false;
    this.release(car, true);
    const list = this.on[car.lane], i = list.indexOf(car);
    if (i >= 0) list.splice(i, 1);
    const k = this.cars.indexOf(car);
    if (k >= 0) this.cars.splice(k, 1);
  }

  /** Gives up the curves a car holds: all of them, or only those its tail has left. */
  private release(car: Car, all: boolean): void {
    for (let i = car.holds.length - 1; i >= 0; i--) {
      const h = car.holds[i];
      if (!all && (h === car.lane || car.route.includes(h) || (car.prev === h && car.s < car.halfLength + 0.5))) continue;
      const list = this.holders[h];
      list.splice(list.indexOf(car), 1);
      car.holds.splice(i, 1);
    }
  }

  /**
   * Keeps a car's route five lanes long. At each fork the busier street is the
   * likelier choice, and straight on likelier than a turn. Cars keep out of bus
   * lanes. A bus takes the lanes of its line, and after the last of them drives
   * on like any car, free to use every lane, until it is out of sight.
   */
  private plan(car: Car): void {
    const nav = this.nav, bus = isBus(car.body);
    while (car.route.length < 5) {
      if (car.line) {
        const k = car.linePos + car.route.length + 1;
        if (k < car.line.lanes.length) { car.route.push(car.line.lanes[k]); continue; }
      }
      const from = car.route.length ? car.route[car.route.length - 1] : car.lane;
      let options = nav.laneNext[from];
      if (options.length === 0) return;
      if (!bus) {
        const open = options.filter((o) => nav.laneBus[o] === 0);
        if (open.length) options = open;
      }
      let pick = options[0];
      if (options.length > 1) {
        let total = 0;
        const weights = options.map((o) => {
          const street = nav.laneJunction[o] >= 0 ? nav.laneNext[o][0] : o;
          const w = Math.max(0.04, nav.laneWeight[street]) * (nav.laneTurn[o] === TURN_STRAIGHT ? 3 : nav.laneTurn[o] === TURN_LEFT ? 0.7 : 1);
          total += w;
          return w;
        });
        let r = this.random() * total;
        for (let i = 0; i < options.length; i++) {
          r -= weights[i];
          if (r <= 0) { pick = options[i]; break; }
        }
      }
      car.route.push(pick);
    }
  }

  /** The point `offset` metres ahead of the middle of a car along its route (behind it, when negative). */
  private along(car: Car, offset: number, out: Spot): Spot {
    const L = this.nav.lanes;
    let lane = car.lane, t = car.s + offset;
    const from = t;
    if (t < 0) {
      if (car.prev >= 0) { lane = car.prev; t += L.length[lane]; }
    } else {
      for (let k = 0; t > L.length[lane] && k < car.route.length; k++) {
        t -= L.length[lane];
        lane = car.route[k];
      }
    }
    L.at(lane, t, out);
    // Past either end of the known road the line is carried straight on.
    const over = t < 0 ? t : Math.max(0, t - L.length[lane]);
    if (over !== 0) { out.x += out.dx * over; out.y += out.dy * over; }
    if (car.passLane >= 0) {
      const side = this.aside(car, from);
      out.x -= out.dy * side;
      out.y += out.dx * side;
    }
    return out;
  }

  /** How far to the side of its lane a car going round something is, at `t` metres along that lane: out in a smooth curve, along, and back in. */
  private aside(car: Car, t: number): number {
    let f: number;
    if (t <= car.passFrom || t >= car.passTo) return 0;
    if (t < car.passFull) f = (t - car.passFrom) / (car.passFull - car.passFrom);
    else if (t > car.passBack) f = (car.passTo - t) / (car.passTo - car.passBack);
    else f = 1;
    return car.passSide * f * f * (3 - 2 * f) * (1 - car.passSwing);
  }

  /** How far ahead of car `a`'s nose the line begins that car `b`, out of its lane going round something, has yet to drive; Infinity when `a` is not heading for it. */
  private roomToFinish(ia: number, a: Car, b: Car): number {
    const n = this.pathCount[ia], path = this.path, at = ia * AHEAD * 2, reach2 = (a.halfWidth + b.halfWidth + 0.4) ** 2, p = this.spare;
    let first = Infinity;
    for (let d = 0; d <= b.passTo - b.s + 2 && d < 40; d += 2) {
      this.along(b, d, p);
      for (let k = 0; k < n && k * AHEAD_STEP < first; k++) {
        const dx = path[at + k * 2] - p.x, dy = path[at + k * 2 + 1] - p.y;
        if (dx * dx + dy * dy < reach2) { first = k * AHEAD_STEP; break; }
      }
    }
    return first - 1.5;
  }

  /**
   * Is the way round clear? The line the car would drive, `side` metres
   * beside its lane from `from` to `to` along it, must be free of cars and of
   * anything left there (from before the car to where it is back in line). In a lane the same way nobody may be coming up fast
   * from behind; in the oncoming lane (`oncoming`, with the seconds the car
   * will be out there) nobody may arrive before the car is back.
   */
  private wayRound(car: Car, from: number, to: number, side: number, oncoming: boolean, time: number): boolean {
    const L = this.nav.lanes, p = this.probe, lane = car.lane, line: number[] = [];
    const end = Math.min(to, L.length[lane]);
    for (let t = Math.max(0, from); t <= end; t += 2) {
      L.at(lane, t, p);
      line.push(p.x - p.dy * side, p.y + p.dx * side);
    }
    // Where the car is, and where the lane (or the pass) ends: cars are placed ahead of one, behind the other.
    const a = { ...L.at(lane, car.s, p) }, e = { ...L.at(lane, end, p) };
    for (const c of this.cars) {
      // Those behind in the car's own lane stay behind it.
      if (c === car || c === car.passWhat || Math.abs(c.z - car.z) > 2.5 || (c.lane === lane && c.s < car.s && c.passLane < 0)) continue;
      const dx = c.x - a.x, dy = c.y - a.y;
      if (dx * dx + dy * dy > 220 * 220) continue;
      // Standing or driving on the line itself: the other car as discs along its length.
      const sin = Math.sin(c.heading), cos = Math.cos(c.heading), half = c.halfLength - c.halfWidth, m = Math.max(1, Math.round(half / 1.6));
      const reach = (c.halfWidth + car.halfWidth + 0.5) ** 2;
      for (let j = -m; j <= m; j++) {
        const x = c.x + (sin * half * j) / m, y = c.y + (cos * half * j) / m;
        for (let k = 0; k < line.length; k += 2) if ((line[k] - x) ** 2 + (line[k + 1] - y) ** 2 < reach) return false;
      }
      if (!oncoming) {
        // Coming up from behind in the lane beside.
        const along = dx * a.dx + dy * a.dy, across = -dx * a.dy + dy * a.dx;
        // The longer the wait, the smaller the gap that will do, and a slow queue is pushed into: the one behind
        // sees this car and lets it in.
        const gap = Math.max(1, 2.5 - car.stuck * 0.075);
        if (along < 0 && Math.abs(across - side) < 2 && sin * a.dx + cos * a.dy > 0.5 && -along < 5 + c.v * gap && !(car.stuck > 12 && c.v < 3 && -along > 6.5)) return false;
      }
    }
    for (const o of this.obstacles) for (let k = 0; k < line.length; k += 2) if (Math.hypot(o.x - line[k], o.y - line[k + 1]) < o.r + car.halfWidth + 0.3) return false;
    for (const o of this.bystanders) for (let k = 0; k < line.length; k += 2) if (Math.hypot(o.x - line[k], o.y - line[k + 1]) < o.r + car.halfWidth + 0.3) return false;
    if (oncoming) {
      // Nobody may be coming along the oncoming lane, or about to turn into it, who would get to where this car
      // is out of its lane before it is back: first, how far along that lane the far end of the way round is.
      const other = this.nav.laneLeftId[lane];
      if (other < 0) return false;
      let far = 0, near = 0, best = Infinity, bestNear = Infinity;
      for (let t = 0; t <= L.length[other]; t += 1.5) {
        const q = L.at(other, t, p), d = (q.x - e.x) ** 2 + (q.y - e.y) ** 2, dn = (q.x - a.x) ** 2 + (q.y - a.y) ** 2;
        if (d < best) { best = d; far = t; }
        if (dn < bestNear) { bestNear = dn; near = t; }
      }
      const soon = (c: Car, d: number): boolean => d < 14 || d / Math.max(c.v, 5) < time + 2.5;
      // On that lane: anyone beside the way round, and anyone still to reach it who would be there too soon.
      for (const c of this.on[other]) if (c !== car && c.s - c.halfLength < near + 3 && (c.s >= far || soon(c, far - c.s))) return false;
      for (const from of this.nav.lanePrev[other]) {
        for (const c of this.on[from]) if (soon(c, far + L.length[from] - c.s)) return false;
        for (const before of this.nav.lanePrev[from]) for (const c of this.on[before]) if (c.route[0] === from && soon(c, far + L.length[from] + L.length[before] - c.s)) return false;
      }
    }
    return true;
  }

  /**
   * Something stands in the lane ahead and is not about to move: a bus at its
   * stop, a car the player has left, the player. The car goes round it, by
   * the lane beside its own, or by the lane for oncoming traffic when nothing
   * is coming. `rear` and `front` are where the thing begins and ends along
   * the lane, `left` and `right` how far it reaches to either side of the
   * lane's middle (left positive).
   */
  private goRound(car: Car, rear: number, front: number, left: number, right: number, what: Car | null): boolean {
    const nav = this.nav, lane = car.lane, len = nav.lanes.length[lane];
    // Nothing left to go round.
    if (car.s > front) return false;
    // The car moves over from where its front wheels are, and is fully over as its nose comes level with the
    // thing. Too close for that (it stopped right behind, or the thing is beside it), it swings its nose out
    // where it stands.
    const axle = WHEELBASE[car.body] / 2, level = rear - car.halfLength - 0.8, close = level < car.s + axle + 3;
    const from = close ? car.s : car.s + axle, full = close ? car.s + 3 : level, back = Math.max(full + 1, front + car.halfLength + 1.5);
    // Back in line before the lane ends where that can be done, if in fewer metres; otherwise on the way through the junction.
    let to = back + PASS_BACK;
    if (to > len - 1) {
      if (len - 1 - back >= 5) to = len - 1;
      else {
        let road = len - car.s;
        for (const r of car.route) road += nav.lanes.length[r];
        if (car.s + road < to + 2) return false;
      }
    }
    // Not unless there is room to come back in beyond it.
    for (const c of this.on[lane]) if (c !== car && c !== what && c.s > rear && c.s - c.halfLength < to + 3 && c.v < 3) return false;
    const over = car.halfWidth + 0.8, goLeft = Math.max(0.3, left + over), goRight = Math.min(-0.3, right - over);
    car.passWhat = what;
    const time = (to - car.s) / (PASS_SPEED * 0.8);
    // A little to one side is no more than keeping clear of a car parked badly; further over takes a lane:
    // one going the same way, or the oncoming one when nothing is coming for as long as it takes.
    const tries: [number, boolean][] = [];
    if (nav.laneLeft[lane] === 1 || goLeft < 1.3) tries.push([goLeft, false]);
    if (nav.laneRight[lane] === 1 || goRight > -1.3) tries.push([goRight, false]);
    if (nav.laneLeft[lane] === 2 && goLeft >= 1.3) tries.push([goLeft, true]);
    tries.sort((a, b) => Math.abs(a[0]) + (a[1] ? 2 : 0) - Math.abs(b[0]) - (b[1] ? 2 : 0));
    for (const [side, oncoming] of tries) {
      if (Math.abs(side) > 4.4) continue;
      // Not over people standing beside the lane, anywhere along the way round.
      if (this.bystanders.length) {
        let over = false;
        for (let t = car.s; t <= Math.min(to, len) && !over; t += 1.5) {
          const p = nav.lanes.at(lane, t, this.probe), x = p.x - p.dy * side, y = p.y + p.dx * side;
          for (const o of this.bystanders) if (Math.hypot(o.x - x, o.y - y) < o.r + car.halfWidth + 0.4) { over = true; break; }
        }
        if (over) continue;
      }
      // Into a lane going the same way the car only needs room to move over: after that it follows what is ahead there.
      if (!this.wayRound(car, car.s - 3, oncoming ? to + 4 : full + car.halfLength + 2, side, oncoming, time)) continue;
      car.passLane = lane;
      car.passFrom = from;
      car.passFull = full;
      car.passSwing = close ? 1 : 0;
      car.passBack = back;
      car.passTo = to;
      car.passSide = side;
      if (what) this.roundBus++; else this.roundOther++;
      return true;
    }
    car.passWhat = null;
    return false;
  }

  private pose(car: Car): void {
    const half = WHEELBASE[car.body] / 2;
    const f = this.along(car, half, this.front), r = this.along(car, -half, this.rear);
    car.x = (f.x + r.x) / 2;
    car.y = (f.y + r.y) / 2;
    car.z = (f.z + r.z) / 2;
    const dx = f.x - r.x, dy = f.y - r.y;
    if (dx * dx + dy * dy > 0.01) car.heading = Math.atan2(dx, dy);
    car.pitch = Math.atan2(f.z - r.z, half * 2);
    // The front wheels point along the road where they are; the body points from the back axle to the front one.
    const off = Math.atan2(f.dx, f.dy) - car.heading;
    car.steer = Math.max(-0.6, Math.min(0.6, 2 * Math.atan2(Math.sin(off), Math.cos(off))));
  }

  /** A shot was fired at this spot: drivers near it who are on the move put their foot down. Those standing in a queue can only sit there. */
  alarm(x: number, y: number, range = 30): void {
    for (const car of this.cars) if (car.v > 2 && Math.hypot(car.x - x, car.y - y) < range) car.flee = Math.max(car.flee, FLEE_TIME * (0.6 + this.random() * 0.4));
  }

  /**
   * A bullet has struck this car. True: it is on the move and speeds away. False: it stands hemmed in, or is
   * crawling, and the driver would rather run for it; the game then takes the car out of the traffic (`remove`).
   * A bus only ever drives on.
   */
  struck(car: Car): boolean {
    if (car.v <= 2 && !car.line && !isBus(car.body)) return false;
    car.flee = FLEE_TIME;
    return true;
  }

  /**
   * May this car start the junction curve that is `k` lanes along its route
   * and `d` metres ahead of its nose? If so the curve is held for it until
   * its tail is clear.
   */
  private mayEnter(car: Car, k: number, d: number): boolean {
    const nav = this.nav, L = nav.lanes, curve = car.route[k];
    if (!this.clearFor(car, k, d)) return false;
    const exit = car.route[k + 1], beyond = car.route[k + 2];
    if (exit !== undefined && !car.holds.includes(exit)) {
      if (this.boxed(exit)) {
        // The way out is itself cut across by other lanes (junctions standing close together): it is taken in
        // the same go, and so on until there is a lane to stand on. Nobody waits in the middle.
        if (!this.mayEnter(car, k + 1, d + L.length[curve])) return false;
      } else if (beyond !== undefined && this.boxed(beyond) && !car.holds.includes(beyond) && L.length[exit] < car.halfLength * 2 + 2 && nav.laneConflicts[curve].length > 0) {
        // The way out is too short to stand on and leads straight into another junction (the two halves of a
        // divided avenue): both are taken in one go or not at all, or the tail would be left across the first.
        if (!this.mayEnter(car, k + 2, d + L.length[curve] + L.length[exit])) return false;
      }
    }
    car.holds.push(curve);
    this.holders[curve].push(car);
    return true;
  }

  /** The checks behind `mayEnter` for one curve. */
  private clearFor(car: Car, at: number, d: number): boolean {
    const nav = this.nav, L = nav.lanes, curve = car.route[at];
    if (!nav.laneGreen(curve, this.time)) { this.refusedBy = 0; this.refusedWhy = 4; car.red = true; return false; }
    // Room on the far side: a car that cannot leave the junction must not enter it.
    const exit = car.route[at + 1] ?? nav.laneNext[curve][0];
    if (exit !== undefined && nav.laneJunction[exit] < 0) {
      const need = L.length[curve] < 1 ? 0 : car.halfLength * 2 + 1.5;
      for (const c of this.on[exit]) if (c.s - c.halfLength < need && c.v < 1.5) { car.blocked = true; car.roomExit = exit; this.refusedBy = c.id; this.refusedWhy = 1; return false; }
      // A queue standing a little further on: those still rolling up to it will fill the space first.
      if (need > 0) {
        let tail = 30, by = 0;
        for (const c of this.on[exit]) if (c.v < 0.5 && c.s - c.halfLength < tail) { tail = c.s - c.halfLength; by = c.id; }
        if (tail < 30) {
          let room = tail;
          for (const c of this.on[exit]) if (c.v >= 0.5 && c.s < tail) room -= c.halfLength * 2 + STANDING_GAP;
          if (room < need) { car.blocked = true; car.roomExit = exit; this.refusedBy = by; this.refusedWhy = 1; return false; }
        }
      }
      // Room there is, but another has waited longer for it: first come, first in.
      const first = this.roomFor.get(exit);
      if (first && first !== car && first.alive && first.roomWait > car.roomWait + 4) { car.blocked = true; car.roomExit = exit; this.refusedBy = first.id; this.refusedWhy = 1; return false; }
    }
    this.refusedWhy = 2;
    const rank = nav.laneRank[curve], patient = car.waited < PATIENCE, conflicts = nav.laneConflicts[curve];
    // Seconds until this car could be on the curve: a standing car needs a moment to get going.
    const mine = car.v < 1 ? 1.5 + d / 3 : d / car.v;
    // Speed through the junction, for working out how long this car would be in others' way.
    const pace = (Math.max(car.v, 0.5) + nav.entrySpeed(curve)) / 2;
    for (let k = 0; k < conflicts.length; k++) {
      const x = conflicts[k], clear = nav.conflictClear[curve][k];
      // A car let onto a curve that crosses this one is in the way until its tail is past the place where they cross.
      for (const c of this.holders[x]) {
        if (c === car) continue;
        this.refusedBy = c.id;
        if (c.lane === x) { if (c.s - c.halfLength < clear + 0.5) return false; continue; }
        if (c.prev === x && !c.route.includes(x)) { if (L.length[x] + c.s - c.halfLength < clear + 0.5) return false; continue; }
        // Still on its way there: in the way unless this car would be through and gone before it arrives.
        // One that is behind this car on the same road cannot arrive before this car has moved.
        if (c.lane === car.lane && c.s < car.s) continue;
        let far = L.length[c.lane] - c.s - c.halfLength, behind = false;
        for (const r of c.route) { if (r === x) break; if (r === car.lane) behind = true; far += L.length[r]; }
        if (behind) continue;
        const through = (d + Math.min(nav.conflictEnd[curve][k], L.length[curve]) + car.halfLength * 2) / pace;
        if (far / Math.max(c.v, 2.5) < through + 1) return false;
      }
      // Someone who has stood at their line a long time for a way that crosses this one is let in first.
      const waiting = this.letIn.get(x);
      if (waiting && waiting !== car && waiting.alive && waiting.waited > car.waited + 4) { this.refusedBy = waiting.id; this.refusedWhy = 3; return false; }
      if (!patient || nav.laneRank[x] < rank) continue;
      // Someone about to take a curve that crosses this one, with as much right to or more.
      for (const from of nav.lanePrev[x]) {
        for (const c of this.on[from]) {
          if (c === car || c.route[0] !== x || c.blocked || c.holds.includes(x)) continue;
          const gap = L.length[from] - c.s - c.halfLength;
          if (gap > 60 || gap / Math.max(c.v, 3) > 4.5) continue;
          this.refusedBy = c.id;
          this.refusedWhy = 3;
          if (nav.laneRank[x] > rank) return false;
          // Equal standing. Whoever has waited much longer goes; otherwise whoever would be there first, so a
          // stream of moving cars is not broken up by every car that arrives at the side.
          if (c.waited > car.waited + 4) return false;
          if (car.waited > c.waited + 4) continue;
          const theirs = c.v < 1 ? 1.5 + gap / 3 : gap / c.v;
          if (theirs < mine - 0.2 || (Math.abs(theirs - mine) <= 0.2 && c.id < car.id)) return false;
        }
      }
    }
    return true;
  }

  /**
   * How far ahead of car `a`'s nose car `b` stands on the road `a` is about
   * to drive over; Infinity when it does not. This catches what the lanes
   * alone do not tell: two lanes that fork and run side by side for a few
   * metres, a car stopped half across another's curve.
   */
  private inWay(ia: number, a: Car, b: Car): number {
    // A car out of its lane, going round something, is given more room and takes more: it is still coming over, at an angle.
    const n = this.pathCount[ia], path = this.path, at = ia * AHEAD * 2, out = (a.passLane >= 0 && Math.abs(a.passSide) > 1.3) || (b.passLane >= 0 && Math.abs(b.passSide) > 1.3), reach = a.halfWidth + b.halfWidth + (out ? 0.45 : -0.15), reach2 = reach * reach;
    // The other car as discs along its length: three for a car, more for a bus.
    const sin = Math.sin(b.heading), cos = Math.cos(b.heading), half = b.halfLength - b.halfWidth, m = Math.max(1, Math.round(half / 1.6)), far = (b.halfLength + 2) ** 2;
    for (let k = 0; k < n; k++) {
      const px = path[at + k * 2] - b.x, py = path[at + k * 2 + 1] - b.y;
      if (px * px + py * py > far) continue;
      for (let j = -m; j <= m; j++) {
        const ox = px - (sin * half * j) / m, oy = py - (cos * half * j) / m;
        if (ox * ox + oy * oy < reach2) return k * AHEAD_STEP;
      }
    }
    return Infinity;
  }

  /** Is it the cars' turn at this crossing? People about to step onto it wait; those already on it walk on. */
  carsTurn(crossing: number): boolean {
    return this.crossingTurn[crossing] > 0;
  }

  /** Moves every car on by `dt` seconds. */
  update(dt: number): void {
    const nav = this.nav, L = nav.lanes, cars = this.cars, turn = this.crossingTurn;
    for (let i = 0; i < turn.length; i++) if (turn[i] > 0) turn[i] = Math.max(0, turn[i] - dt);
    [this.letIn, this.letInNext] = [this.letInNext, this.letIn];
    this.letInNext.clear();
    [this.roomFor, this.roomForNext] = [this.roomForNext, this.roomFor];
    this.roomForNext.clear();
    this.time += dt;
    this.byId.clear();
    for (const c of cars) this.byId.set(c.id, c);
    if (this.path.length < cars.length * AHEAD * 2) this.path = new Float32Array((cars.length + 16) * AHEAD * 2);
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      this.plan(car);
      const n = Math.min(AHEAD, Math.ceil((8 + car.v * 2.2) / AHEAD_STEP));
      for (let k = 0; k < n; k++) {
        const p = this.along(car, car.halfLength + k * AHEAD_STEP, this.probe);
        this.path[(i * AHEAD + k) * 2] = p.x;
        this.path[(i * AHEAD + k) * 2 + 1] = p.y;
      }
      this.pathCount[i] = n;
    }
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const len = L.length[car.lane], nose = car.halfLength;
      car.blocked = false;
      car.atLine = false;
      car.red = false;

      // ---- the speed wanted on an empty road: the limit, less for bends here and in the lanes ahead (a bus takes bends slower)
      const big = isBus(car.body), hurry = car.flee > 0, lean = (big ? 0.78 : 1) * (hurry ? 1.1 : 1), push = PULL[car.body] * (hurry ? FLEE_PULL : 1);
      if (hurry) car.flee = Math.max(0, car.flee - dt);
      // In a hurry the straights are taken well over the limit; the bends only a little faster than usual.
      const over = (lane: number, v: number): number => (hurry && v > nav.laneSpeed[lane] - 0.01 ? v * FLEE_SPEED : v * lean);
      let want = Math.min(over(car.lane, nav.bendSpeedAt(car.lane, car.s)), nav.laneSpeed[car.lane] * car.keen * (hurry ? FLEE_SPEED : 1));
      let ahead = len - car.s;
      for (let k = 0; k < 2 && k < car.route.length; k++) {
        const e = over(car.route[k], nav.entrySpeed(car.route[k]));
        want = Math.min(want, Math.sqrt(e * e + 2 * (hurry ? 2.6 : 1.6) * Math.max(0, ahead)));
        ahead += L.length[car.route[k]];
      }

      // ---- the nearest thing in the way: how far its near edge is from this car's nose, and how fast it moves away
      let gap = Infinity, lead = 0;
      let why = 0, by = 0;
      let soft = false;
      const see = (g: number, v: number, what: number, who = 0, yielding = false): void => { if (g < gap) { gap = g; lead = v; why = what; by = who; soft = yielding; } };
      const passing = car.passLane === car.lane;
      if (car.passLane >= 0 && (!passing || car.s >= car.passTo)) { car.passLane = -1; car.passWhat = null; }
      if (passing) {
        want = Math.min(want, car.s < car.passFull && car.passFull - car.passFrom < 5 ? 2.5 : PASS_SPEED);
        if (car.passSwing > 0) { car.passSwing = Math.max(0, car.passSwing - dt / PASS_SWING); want = 0; }
        // The bus has set off after all: it is a vehicle ahead again, to wait for or to follow.
        if (car.passWhat && car.passWhat.dwell === 0 && car.passWhat.v > 0.5) car.passWhat = null;
      }
      // Behind a bus standing at its stop a car leaves itself room to pull out.
      for (const c of this.on[car.lane]) if (c !== car && c !== car.passWhat && (c.s > car.s || (c.s === car.s && c.id < car.id))) see(c.s - car.s - c.halfLength - nose - (c.dwell > 0 && !car.line ? PASS_ROOM : 0), c.v, 1, c.id);
      const look = 14 + car.v * 3.6;
      let people = -1, redAt = Infinity;
      const crossings = (lane: number, from: number): void => {
        for (const x of nav.laneCrossings[lane]) {
          const g = from + x.s - nose;
          // Already on it, or too far to matter yet.
          if (g < 0.6 || g > look) continue;
          const stop = g - 1.6, hard = (car.v * car.v) / (2 * Math.max(stop, 0.1));
          // A signalled crossing away from a junction: the cars' own red, for those who can still stop.
          if (nav.crossingRed(x.crossing, this.time) && hard < 3.4) {
            // Up to the stop line, which is painted a little further back than where cars stop for people.
            const line = stop + STANDING_GAP - 1.4;
            if (line < gap) redAt = line;
            see(line, 0, 2);
            continue;
          }
          if ((this.crossingBusy[x.crossing] > 0 && hard < 7) || (nav.crossingMarked[x.crossing] === 1 && this.crossingWaiting[x.crossing] > 0 && hard < 2.8)) {
            if (stop + STANDING_GAP - 0.4 < gap) people = x.crossing;
            see(stop + STANDING_GAP - 0.4, 0, 5);
          }
        }
      };
      crossings(car.lane, -car.s);
      // A bus pulls up at the next stop of its line, stands while people get on and off, and goes.
      car.arrived = false;
      if (car.line) {
        const line = car.line, at = car.lineAt;
        while (car.stopNext < line.stops.length && line.stops[car.stopNext].at < at - 4) { car.stopNext++; car.dwell = 0; }
        const stop = line.stops[car.stopNext];
        if (stop && stop.at - at < look + 10) {
          const to = stop.at - at;
          if (car.dwell === 0 && to < 1.5 && car.v < 0.3) {
            car.dwell = DWELL_MIN + this.random() * (DWELL_MAX - DWELL_MIN);
            car.arrived = true;
          } else if (car.dwell > 0) {
            car.dwell -= dt;
            if (car.dwell <= 0) { car.dwell = 0; car.stopNext++; }
          }
          if (car.stopNext < line.stops.length && line.stops[car.stopNext] === stop) see(to + STANDING_GAP - 0.3, 0, 7);
        }
        // The end of a line that stops short of the edge of the map: the bus stands there until nobody is looking.
        if (car.linePos === line.lanes.length - 1 && nav.laneNext[car.lane].length === 0 && nav.laneExit[car.lane] === 0) see(len - car.s - nose + STANDING_GAP - 1.5, 0, 7);
      }
      let d = len - car.s, before = car.lane;
      for (let k = 0; k < car.route.length; k++) {
        const r = car.route[k];
        if (d - nose > look) break;
        if (this.boxed(r) && !car.holds.includes(r)) {
          // The line is decided on late enough to know who else is coming, early enough to stop gently.
          const decide = (car.v * car.v) / (2 * 2) + 9;
          if (d - nose > decide) break;
          // Not before the car in front has its own way through: first come, first through.
          let queued = false;
          for (const c of this.on[before]) if (c !== car && c !== car.passWhat && (before !== car.lane || c.s > car.s) && c.route.length > 0 && this.boxed(c.route[0]) && !c.holds.includes(c.route[0])) queued = true;
          if (queued) break;
          this.refusedBy = 0;
          if (!this.mayEnter(car, k, d - nose)) {
            car.atLine = true;
            // Kept out by a full street for a while: its turn for the next room there, even while something else holds it a moment longer.
            if (car.roomWait > 12 && car.roomExit >= 0 && !car.red) {
              const has = this.roomForNext.get(car.roomExit);
              if (!has || has.roomWait < car.roomWait) this.roomForNext.set(car.roomExit, car);
            }
            // Waited long, and not for want of room beyond: ask to be let in, all the way through.
            if (car.waited > LET_IN && !car.blocked && !car.red) {
              for (let j = k; j < car.route.length && (this.boxed(car.route[j]) || L.length[car.route[j]] < car.halfLength * 2 + 2); j++) this.letInNext.set(car.route[j], car);
            }
            see(d - nose - 0.6 + STANDING_GAP - 0.5, 0, 2, this.refusedBy);
            break;
          }
        }
        for (const c of this.on[r]) see(d + c.s - c.halfLength - nose, c.v, 3, c.id);
        // Another lane joining the same one: whoever is nearer to the join goes first.
        if (nav.lanePrev[r].length > 1) {
          for (const p of nav.lanePrev[r]) {
            if (p === before) continue;
            for (const c of this.on[p]) {
              if (c.route[0] !== r) continue;
              const theirs = L.length[p] - c.s;
              if (theirs < d || (theirs === d && c.id < car.id)) see(d - theirs - c.halfLength - nose, c.v, 4, c.id);
            }
          }
        }
        crossings(r, d);
        d += L.length[r];
        before = r;
      }
      // Any other car standing on the road ahead, whatever lane it belongs to.
      for (let j = 0; j < cars.length; j++) {
        const c = cars[j];
        if (c === car || c === car.passWhat || c.lane === car.lane) continue;
        const ox = c.x - car.x, oy = c.y - car.y;
        if (ox * ox + oy * oy > 900 || Math.abs(c.z - car.z) > 2.5) continue;
        // Cars on this one's own route are measured exactly above; one coming up behind measures this one.
        if (car.route.includes(c.lane) || c.route.includes(car.lane)) continue;
        const round = passing || c.passLane >= 0;
        let t = this.inWay(i, car, c);
        // One coming the other way, out in this car's lane to get round something: the whole way it still has to go is its own.
        if (c.passLane >= 0 && Math.cos(c.heading - car.heading) < -0.3) t = Math.min(t, this.roomToFinish(i, car, c));
        if (t === Infinity) continue;
        // Nose to nose, the one with less room stops and the other clears the way. Not with a car that is out of
        // its lane going round something: both stop for that.
        const back = this.inWay(j, c, car);
        // (Unless the other is standing there for people, the player or its bus stop: it will not be clearing the way.)
        const staying = c.v < 0.5 && (c.why === 5 || c.why === 6 || c.why === 7);
        if (!round && !staying && (back < t || (back === t && c.id < car.id))) continue;
        see(t - 0.3, Math.max(0, c.v * Math.cos(c.heading - car.heading)), 4, c.id);
      }
      // The player, and the cars the player has driven.
      for (const o of this.obstacles) {
        const far = Math.hypot(o.x - car.x, o.y - car.y);
        if (far > look + nose + o.r + 2 || (o.z !== undefined && Math.abs(o.z - car.z) > 4)) continue;
        const reach = car.halfWidth + o.r + 0.3;
        for (let t = 0; t <= look; t += 1.2) {
          const p = this.along(car, nose + t, this.probe);
          if (Math.hypot(p.x - o.x, p.y - o.y) > reach) continue;
          // Something standing there (a car left in the road): further back, with room to pull out and go round.
          see(t - o.r * 0.6 - (passing || Math.hypot(o.vx, o.vy) > 0.5 ? 0 : PASS_ROOM), Math.max(0, o.vx * p.dx + o.vy * p.dy), 6, 0, o.soft === true);
          break;
        }
      }
      // Anyone on foot in the road ahead, close enough to matter.
      for (const o of this.crossers) {
        if (Math.abs(o.x - car.x) > 26 || Math.abs(o.y - car.y) > 26 || (o.z !== undefined && Math.abs(o.z - car.z) > 4)) continue;
        const reach = car.halfWidth + o.r + 0.3, most = Math.min(look, 22);
        for (let t = 0; t <= most; t += 1) {
          const p = this.along(car, nose + t, this.probe);
          if (Math.hypot(p.x - o.x, p.y - o.y) > reach) continue;
          see(t - 1, 0, 5);
          break;
        }
      }

      // ---- going round what stands in the lane and will not move soon: a bus at its stop, a car left in the road, the player
      if (car.passLane < 0 && !car.line && gap < 24 && nav.laneJunction[car.lane] < 0 && (car.passCheck -= dt) <= 0) {
        car.passCheck = PASS_LOOK;
        const bus = why === 1 ? this.byId.get(by) : undefined;
        if (bus && bus.dwell > 2.5 && bus.lane === car.lane && bus.passLane < 0) {
          this.goRound(car, bus.s - bus.halfLength, bus.s + bus.halfLength, bus.halfWidth, -bus.halfWidth, bus);
        } else if (why === 6 && car.stuck > 2.5) {
          let rear = Infinity, front = -Infinity, left = -Infinity, right = Infinity;
          for (const o of this.obstacles) {
            if (o.brief || (o.z !== undefined && Math.abs(o.z - car.z) > 4) || Math.hypot(o.vx, o.vy) > 0.5 || Math.hypot(o.x - car.x, o.y - car.y) > 34) continue;
            // Where it stands along the lane, and to which side of the lane's middle.
            let best = Infinity, at = 0, lat = 0;
            for (let t = car.s; t <= Math.min(len, car.s + 32); t += 1) {
              const p = L.at(car.lane, t, this.probe), dx = o.x - p.x, dy = o.y - p.y, d = dx * dx + dy * dy;
              if (d < best) { best = d; at = t; lat = -dx * p.dy + dy * p.dx; }
            }
            if (at <= car.s || Math.abs(lat) > car.halfWidth + o.r + 1.3) continue;
            rear = Math.min(rear, at - o.r); front = Math.max(front, at + o.r);
            left = Math.max(left, lat + o.r); right = Math.min(right, lat - o.r);
          }
          if (rear < Infinity) this.goRound(car, rear, front, left, right, null);
        }
      }

      // ---- the pedals
      let a: number;
      if (want < 0.05) a = -BRAKE;
      else if (car.v <= want) a = push * (1 - (car.v / want) ** 4);
      else a = Math.max(-3, (want - car.v) * 2);
      if (gap < Infinity) {
        const closing = car.v - lead;
        const keep = STANDING_GAP + Math.max(0, car.v * HEADWAY + (car.v * closing) / (2 * Math.sqrt(push * BRAKE)));
        a -= push * (keep / Math.max(gap, 0.25)) ** 2;
      }
      a = Math.max(-HARD_BRAKE, Math.min(push, a));
      car.why = gap < 30 ? why : 0;
      car.by = gap < 30 ? by : 0;
      car.refused = why === 2 ? this.refusedWhy : 0;
      // Held by a light: stopped at one, or standing behind a car that is (the queue may reach back across the junction before).
      const leader = by ? this.byId.get(by) : undefined;
      car.held = gap < 30 && ((why === 2 && (car.red || gap === redAt)) || ((why === 1 || why === 3 || why === 4 || (why === 2 && car.blocked)) && leader !== undefined && leader.held && leader.v < 1));
      if (why === 2 && gap === redAt) car.refused = 4;
      car.braking = a < -0.7 || (car.v < 0.3 && gap < 6);
      car.v = Math.max(0, car.v + a * dt);
      // Whatever the pedals say, a car never drives into what is in front of it.
      // (Except the player on foot, whom it can only brake for.)
      let step = car.v * dt;
      if (gap < Infinity && !soft) {
        const room = Math.max(0, gap - 0.4);
        if (step > room) { step = room; car.v = Math.min(car.v, room / Math.max(dt, 1e-3)); }
      }
      // Stood long enough for people: once those on the crossing are over, the cars go before anyone else steps out.
      if (why === 5 && people >= 0 && car.stuck > CARS_WAIT) turn[people] = CARS_TURN;
      if (car.v < 0.25 && car.dwell === 0) {
        // Time at a red light is not time stuck, and earns no right to push in.
        if (car.atLine && car.blocked) car.roomWait += dt;
        if (car.held) { car.redFor += dt; car.stuck = 0; }
        else {
          car.stuck += dt;
          if (car.atLine && !car.red) car.waited += dt;
        }
      } else { car.stuck = 0; car.redFor = 0; }

      // ---- moving on, lane to lane
      car.s += step;
      car.rolled += step;
      while (car.s > L.length[car.lane] && car.route.length > 0) {
        const list = this.on[car.lane];
        list.splice(list.indexOf(car), 1);
        car.s -= L.length[car.lane];
        // Still going round something: its measures are from the start of the lane the car is on.
        if (car.passLane >= 0) { car.passFrom -= L.length[car.lane]; car.passFull -= L.length[car.lane]; car.passBack -= L.length[car.lane]; car.passTo -= L.length[car.lane]; }
        car.prev = car.lane;
        car.lane = car.route.shift()!;
        if (car.passLane >= 0) car.passLane = car.lane;
        if (car.line && ++car.linePos >= car.line.lanes.length) { car.line = null; car.dwell = 0; }
        this.on[car.lane].push(car);
        if (nav.laneJunction[car.lane] >= 0) { car.waited = 0; car.roomWait = 0; car.roomExit = -1; }
      }
      if (car.holds.length) this.release(car, false);
      this.pose(car);
    }
    // Cars that have driven off the end of the map carry straight on until nobody can see them go (`populate`
    // takes them away then), and no further than this.
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (car.route.length === 0 && car.s > L.length[car.lane] + RUN_OUT) this.remove(car);
    }
  }

  /**
   * Asked by someone about to walk over a crossing that takes `need` seconds:
   * is a car going to get there first? Cars that have stopped short of it do
   * not count.
   */
  unsafe(crossing: number, need: number): boolean {
    const list = this.nav.crossingLanes[crossing], reach = this.nav.crossingReach[crossing];
    for (let i = 0; i + 1 < list.length; i += 2) if (this.coming(list[i], list[i + 1], need, 0, -1, reach[i / 2])) return true;
    return false;
  }

  /** Is a car on this lane, or on the lanes feeding it, due at the point `s` along it within `need` seconds? */
  private coming(lane: number, s: number, need: number, depth: number, via = -1, reach = 0): boolean {
    const nav = this.nav;
    for (const c of this.on[lane]) {
      if (via >= 0 && c.route[0] !== via) continue;
      const g = s - c.s - c.halfLength;
      // Gone past.
      if (g < -(c.halfLength * 2 + 0.5 + reach)) continue;
      // Standing on it or rolling over it.
      if (g < 0.8) return true;
      if (c.v < 1) { if (g < 2 && c.v > 0.3) return true; continue; }
      if (g / c.v < need + 1.5) return true;
    }
    if (depth >= 3 || s > 70) return false;
    for (const p of nav.lanePrev[lane]) if (this.coming(p, s + nav.lanes.length[p], need, depth + 1, lane, reach)) return true;
    return false;
  }
}
