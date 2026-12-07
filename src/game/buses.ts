// Step 7.4: the bus timetable.
//
// Every bus line that crosses the map (nav.routes: its lanes and its stops,
// from the real routes on OpenStreetMap) sends a bus down it every few
// minutes. Most of those buses are nowhere near the player, so most of the
// time a bus is only a number: how far along its line it has got. When that
// brings it close to the player, and to a spot nobody is looking at, it
// becomes a real bus in the traffic (trafficSim.ts), which from then on
// decides where it is. Left far behind, it goes back to being a number.
//
// So the buses a player meets keep their order and their spacing: wait at a
// stop and the lines that serve it turn up one after another, and a bus that
// has gone by does not come round again until the next one is due.
import type { Nav, Route, Spot } from './nav.ts';
import { TrafficSim } from './trafficSim.ts';
import type { Car } from './trafficSim.ts';

/** Paint numbers of the liveries (see PAINTS in cars.ts): the city's blue and green buses, the blue minibuses, and the yellow of the old marshrutkas (step 11.3). */
export const BUS_PAINTS = { blue: 9, green: 10, mini: 11, yellow: 13 };
/** The part of the minibuses that are still the old yellow marshrutkas. */
const YELLOW_MINIBUSES = 0.3;
/** A bus becomes real this near the player, and a number again this far away, metres. */
const NEAR = 250, FAR = 300;
/** Average speed of a bus that is only a number, stops included, m/s. */
const PACE = 5.6;
/** No more real buses than this at once. */
const MOST = 12;

interface Run {
  line: Route;
  /** Metres from the start of the line. */
  at: number;
  /** The bus in the traffic, while it is a real one. */
  car: Car | null;
  paint: number;
}

/** How much of the full service runs at an hour of the day: none in the small hours, everything from morning to evening. */
export function busService(hours: number): number {
  const ramp = (from: number, to: number): number => Math.min(1, Math.max(0, (hours - from) / (to - from)));
  return ramp(5.8, 7.5) * (1 - ramp(21, 24.2)) * 0.85 + ramp(5.8, 6.3) * (1 - ramp(23.6, 24.2)) * 0.15;
}

export class BusService {
  /** One number per line and destination, for the sign on the front of the bus (see the route sheet in cars.ts). */
  readonly signs: { ref: string; to: string }[] = [];
  private readonly nav: Nav;
  private readonly traffic: TrafficSim;
  private readonly random: () => number;
  private readonly runs: Run[] = [];
  /** Per line: seconds until its next bus sets off, and which sign its buses show. */
  private readonly due: number[];
  private readonly sign: number[];
  private readonly spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  private level = -1;

  constructor(nav: Nav, traffic: TrafficSim, random: () => number) {
    this.nav = nav;
    this.traffic = traffic;
    this.random = random;
    const known = new Map<string, number>();
    this.sign = nav.routes.map((r) => {
      const key = `${r.ref}|${r.to}`;
      let n = known.get(key);
      if (n === undefined) { known.set(key, (n = this.signs.length)); this.signs.push({ ref: r.ref, to: r.to }); }
      return n;
    });
    this.due = nav.routes.map((r) => random() * r.headway);
  }

  /** Buses on the lines right now, real or not. */
  get running(): number {
    return this.runs.length;
  }

  private start(line: Route, at: number): void {
    // The city runs blue and green buses side by side; most minibuses are blue, the rest the old yellow marshrutkas.
    const paint = line.mini ? (this.random() < YELLOW_MINIBUSES ? BUS_PAINTS.yellow : BUS_PAINTS.mini) : this.random() < 0.7 ? BUS_PAINTS.blue : BUS_PAINTS.green;
    this.runs.push({ line, at, car: null, paint });
  }

  /**
   * Moves the timetable on by `dt` seconds. `x, y` is the player (map metres),
   * `hours` the time of day, and `hidden` says whether a spot is out of the
   * player's sight, so that no bus appears or disappears in view.
   */
  update(dt: number, x: number, y: number, hours: number, hidden: (x: number, y: number) => boolean): void {
    const { nav, traffic } = this, level = busService(hours);
    // The first time, the lines are filled as if the service had been running all along.
    if (this.level < 0) {
      nav.routes.forEach((line, i) => {
        if (level <= 0.02) return;
        const gap = (line.headway / level) * PACE;
        for (let at = (this.due[i] / line.headway) * gap; at < line.length; at += gap) this.start(line, at);
      });
    }
    this.level = level;
    if (level > 0.02) {
      nav.routes.forEach((line, i) => {
        this.due[i] -= dt * level;
        if (this.due[i] > 0) return;
        this.due[i] += line.headway;
        this.start(line, 0);
      });
    }

    let real = 0;
    for (const run of this.runs) if (run.car) real++;
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const run = this.runs[i], line = run.line;
      if (run.car) {
        const car = run.car;
        // Taken out of the traffic (stuck, or driven off the map), or past the end of its line: the run is over.
        if (!car.alive || car.line !== line) {
          if (car.alive || run.at > line.length - 60) { this.runs.splice(i, 1); real--; continue; }
          run.car = null;
          real--;
          continue;
        }
        run.at = car.lineAt;
        if (Math.hypot(car.x - x, car.y - y) > FAR && hidden(car.x, car.y)) {
          traffic.remove(car);
          run.car = null;
          real--;
        }
        continue;
      }
      run.at += PACE * dt;
      if (run.at >= line.length) { this.runs.splice(i, 1); continue; }
      if (real >= MOST) continue;
      // Near enough to matter? Found from the lane the bus would be on.
      let pos = 0, lo = 0, hi = line.lanes.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (line.start[mid] <= run.at) { pos = mid; lo = mid + 1; } else hi = mid - 1;
      }
      const p = nav.lanes.at(line.lanes[pos], run.at - line.start[pos], this.spot);
      if (Math.hypot(p.x - x, p.y - y) > NEAR || !hidden(p.x, p.y)) continue;
      const car = traffic.spawnBus(line, run.at, run.paint, this.sign[nav.routes.indexOf(line)]);
      if (car) { run.car = car; real++; }
    }
  }
}
