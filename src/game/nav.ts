// Phase 7: the lanes cars follow and the walkways people follow, as written
// by pipeline/lib/nav.ts. This file only reads them and answers questions
// about them ("where is the point 12 m along lane 40?"). It draws nothing and
// knows nothing of the rest of the game, so the simulations built on it can be
// run on their own for testing.

/** The shape of nav.json. */
export interface NavFile {
  lanePoints: number;
  walkPoints: number;
  lanes: { first: number[]; speed: number[]; rank: number[]; weight: number[]; junction: number[]; turn: number[]; tight: number[]; bus?: number[]; exit?: number[]; next: number[][]; conflicts: number[][]; conflictEnd: number[][] };
  crossings: { marked: number[]; lanes: number[][]; reach?: number[][] };
  paths: { first: number[]; a: number[]; b: number[]; kind: number[]; room: number[]; weight: number[]; crossing: number[] };
  walkNodes: number;
  routes?: RouteFile[];
  signals?: SignalFile;
  stops: number[];
}

/** One direction of a bus line as the map file gives it (see NavRoute in pipeline/lib/nav.ts). */
/** Traffic lights as the map file holds them (pipeline/lib/signals.ts writes it and explains it). */
export interface SignalFile { cycle: number[]; offset: number[]; phases: number[][]; lanes: number[]; crossing: number[]; walk: number[]; stop: number[]; heads: number[] }
/** How long a light shows amber after its green, s. */
export const AMBER = 3;
export const LIGHT_RED = 0, LIGHT_AMBER = 1, LIGHT_GREEN = 2;
export interface RouteFile { ref: string; to: string; mini: number; headway: number; lanes: number[]; stops: number[] }

/** A bus line through the area: the lanes it drives and where it stops along them. */
export interface Route {
  ref: string;
  to: string;
  mini: boolean;
  /** Seconds between one bus and the next at the busiest hour. */
  headway: number;
  lanes: number[];
  /** Distance from the start of the route to the start of each of its lanes, with the whole length last. */
  start: Float32Array;
  length: number;
  /** Where it stops: which lane (its place in `lanes`), how far along it, and how far that is from the start of the route. */
  stops: { index: number; s: number; at: number }[];
}

/** A point on a line and the way the line runs there. `y` is map north; `z` is height. */
export interface Spot { x: number; y: number; z: number; dx: number; dy: number }

export const PATH_SIDEWALK = 0, PATH_FOOT = 1, PATH_STEPS = 2, PATH_YARD = 3, PATH_CROSSING = 4, PATH_LINK = 5;
export const TURN_STRAIGHT = 0, TURN_LEFT = 1, TURN_RIGHT = 2;

const CELL = 64;
/** Comfortable sideways pull in a bend, and braking into one, m/s². */
const BEND = 2.2, EASE = 1.6;

/** A set of lines sharing one array of points: the lanes, or the walkways. */
export class Lines {
  readonly count: number;
  /** Three numbers per point: x, map y, height. */
  readonly pts: Float32Array;
  /** Index of each line's first point; one more entry than there are lines. */
  readonly first: Int32Array;
  /** Distance along its line of every point. */
  readonly arc: Float32Array;
  readonly length: Float32Array;

  constructor(pts: Float32Array, first: number[]) {
    this.pts = pts;
    this.count = first.length - 1;
    this.first = Int32Array.from(first);
    this.arc = new Float32Array(pts.length / 3);
    this.length = new Float32Array(this.count);
    for (let l = 0; l < this.count; l++) {
      let d = 0;
      for (let i = first[l] + 1; i < first[l + 1]; i++) {
        d += Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2]);
        this.arc[i] = d;
      }
      this.length[l] = d;
    }
  }

  /** The point `s` metres along a line (clamped to its ends). */
  at(line: number, s: number, out: Spot): Spot {
    const a = this.first[line], b = this.first[line + 1] - 1, arc = this.arc, pts = this.pts;
    // Lines have a few dozen points at most; halving finds the stretch quickly.
    let lo = a, hi = b;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arc[mid] <= s) lo = mid; else hi = mid;
    }
    const len = arc[hi] - arc[lo], t = len > 1e-6 ? Math.min(1, Math.max(0, (s - arc[lo]) / len)) : 0;
    const i = lo * 3, j = hi * 3;
    out.x = pts[i] + (pts[j] - pts[i]) * t;
    out.y = pts[i + 1] + (pts[j + 1] - pts[i + 1]) * t;
    out.z = pts[i + 2] + (pts[j + 2] - pts[i + 2]) * t;
    const l = Math.hypot(pts[j] - pts[i], pts[j + 1] - pts[i + 1]) || 1;
    out.dx = (pts[j] - pts[i]) / l;
    out.dy = (pts[j + 1] - pts[i + 1]) / l;
    return out;
  }
}

export class Nav {
  readonly lanes: Lines;
  readonly paths: Lines;
  // ---- lanes
  /** Speed limit, m/s. */
  readonly laneSpeed: Float32Array;
  readonly laneRank: Float32Array;
  readonly laneWeight: Float32Array;
  /** The junction a curve belongs to; -1 for a lane along a street. */
  readonly laneJunction: Int32Array;
  readonly laneTurn: Uint8Array;
  readonly laneTight: Uint8Array;
  /** 1 for a lane only buses use. */
  readonly laneBus: Uint8Array;
  /** 1 for a lane that runs off the edge of the map: what drives off the end of it is gone. */
  readonly laneExit: Uint8Array;
  readonly routes: Route[];
  readonly laneNext: number[][];
  readonly lanePrev: number[][];
  readonly laneConflicts: number[][];
  /** For each conflict of a curve: how far along the OTHER curve a car on it must be for this one to be clear of it, m. */
  readonly conflictClear: number[][];
  /** For each conflict of a curve: how far along THIS curve the two stop being in each other's way, m. */
  readonly conflictEnd: number[][];
  /** The fastest a car should be going at each lane point, so that bends are taken gently. */
  readonly bendSpeed: Float32Array;
  /** Places where people cross each lane: distance along it and which crossing, nearest first. */
  readonly laneCrossings: { s: number; crossing: number }[][];
  // ---- walkways
  readonly pathA: Int32Array;
  readonly pathB: Int32Array;
  readonly pathKind: Uint8Array;
  /** How far a walker may stray to either side, m. */
  readonly pathRoom: Float32Array;
  readonly pathWeight: Float32Array;
  /** Index into the crossings; -1 when the walkway crosses no traffic. */
  readonly pathCrossing: Int32Array;
  /** The walkways that meet at each corner. */
  readonly nodePaths: number[][];
  readonly crossingMarked: Uint8Array;
  /** Per crossing: pairs of lane and distance along it. */
  readonly crossingLanes: number[][];
  /** For each of those lanes: how many metres along it the crossing is in a car's way (0 straight over; more at a slant). */
  readonly crossingReach: number[][];
  /** Four numbers per bus stop: x, map y, height, heading. */
  readonly stops: number[];
  /** Traffic lights. For each junction curve the controller that holds it (-1 none) and its phase; the same for each crossing, with the phases people walk in. */
  readonly signals: SignalFile;
  /** What runs beside each street lane, for going round something that stands in it: on the left 0 nothing, 1 a lane the same way, 2 a lane coming the other way; on the right 0 or 1. */
  readonly laneLeft: Uint8Array;
  readonly laneRight: Uint8Array;
  /** The lane on the left, whichever way it runs (-1 none). */
  readonly laneLeftId: Int32Array;
  readonly laneSignal: Int16Array;
  readonly lanePhase: Int8Array;
  readonly crossingSignal: Int16Array;
  /** Places to put a new car or walker: which line and how far along, by 64 m square of the map. */
  private readonly laneCells = new Map<string, { line: number; s: number; weight: number }[]>();
  private readonly pathCells = new Map<string, { line: number; s: number; weight: number }[]>();
  private readonly crossingCells = new Map<string, { line: number; s: number; weight: number }[]>();
  /** A point every metre along every lane, by 4 m square: made the first time `fromLanes` is asked. */
  private laneMarks: Map<string, number[]> | null = null;
  private limitMarks: Map<string, number[]> | null = null;

  constructor(file: NavFile, points: Float32Array) {
    const L = file.lanes, P = file.paths;
    this.lanes = new Lines(points.subarray(0, file.lanePoints * 3), L.first);
    this.paths = new Lines(points.subarray(file.lanePoints * 3, (file.lanePoints + file.walkPoints) * 3), P.first);
    this.laneSpeed = Float32Array.from(L.speed, (v) => v / 10);
    this.laneRank = Float32Array.from(L.rank);
    this.laneWeight = Float32Array.from(L.weight, (v) => v / 100);
    this.laneJunction = Int32Array.from(L.junction);
    this.laneTurn = Uint8Array.from(L.turn);
    this.laneTight = Uint8Array.from(L.tight);
    this.laneBus = Uint8Array.from(L.bus ?? L.tight.map(() => 0));
    this.laneExit = new Uint8Array(L.tight.length);
    for (const i of L.exit ?? []) this.laneExit[i] = 1;
    this.laneNext = L.next;
    this.laneConflicts = L.conflicts;
    this.conflictEnd = L.conflicts.map((list, a) => list.map((_, k) => (L.conflictEnd[a]?.[k] ?? 1e4) / 10));
    this.conflictClear = L.conflicts.map((list, a) => list.map((b) => (L.conflictEnd[b]?.[L.conflicts[b].indexOf(a)] ?? 1e4) / 10));
    this.lanePrev = L.next.map(() => []);
    L.next.forEach((list, i) => { for (const n of list) this.lanePrev[n].push(i); });
    this.pathA = Int32Array.from(P.a);
    this.pathB = Int32Array.from(P.b);
    this.pathKind = Uint8Array.from(P.kind);
    this.pathRoom = Float32Array.from(P.room, (v) => v / 10);
    this.pathWeight = Float32Array.from(P.weight, (v) => v / 100);
    this.pathCrossing = Int32Array.from(P.crossing);
    this.nodePaths = Array.from({ length: file.walkNodes }, () => []);
    for (let i = 0; i < this.paths.count; i++) {
      this.nodePaths[P.a[i]].push(i);
      if (P.b[i] !== P.a[i]) this.nodePaths[P.b[i]].push(i);
    }
    this.crossingMarked = Uint8Array.from(file.crossings.marked);
    this.crossingLanes = file.crossings.lanes.map((list) => list.map((v, i) => (i % 2 ? v / 10 : v)));
    this.crossingReach = file.crossings.lanes.map((list, k) => Array.from({ length: list.length / 2 }, (_, i) => (file.crossings.reach?.[k]?.[i] ?? 0) / 10));
    this.laneCrossings = L.next.map(() => []);
    this.crossingLanes.forEach((list, crossing) => {
      for (let i = 0; i + 1 < list.length; i += 2) this.laneCrossings[list[i]].push({ s: list[i + 1], crossing });
    });
    for (const list of this.laneCrossings) list.sort((a, b) => a.s - b.s);
    this.stops = file.stops;
    const S = (this.signals = file.signals ?? { cycle: [], offset: [], phases: [], lanes: [], crossing: [], walk: [], stop: [], heads: [] });
    this.laneSignal = new Int16Array(L.tight.length).fill(-1);
    this.lanePhase = new Int8Array(L.tight.length);
    for (let i = 0; i + 2 < S.lanes.length; i += 3) { this.laneSignal[S.lanes[i]] = S.lanes[i + 1]; this.lanePhase[S.lanes[i]] = S.lanes[i + 2]; }
    this.crossingSignal = new Int16Array(file.crossings.marked.length).fill(-1);
    S.crossing.forEach((c, i) => { this.crossingSignal[i] = c; });
    this.routes = (file.routes ?? []).map((r) => {
      const start = new Float32Array(r.lanes.length + 1);
      r.lanes.forEach((l, i) => { start[i + 1] = start[i] + this.lanes.length[l]; });
      const stops: Route['stops'] = [];
      for (let k = 0; k + 1 < r.stops.length; k += 2) stops.push({ index: r.stops[k], s: r.stops[k + 1] / 10, at: start[r.stops[k]] + r.stops[k + 1] / 10 });
      return { ref: r.ref, to: r.to, mini: r.mini === 1, headway: r.headway, lanes: r.lanes, start, length: start[r.lanes.length], stops };
    });
    this.laneLeft = new Uint8Array(L.tight.length);
    this.laneRight = new Uint8Array(L.tight.length);
    this.laneLeftId = new Int32Array(L.tight.length).fill(-1);
    this.beside();
    this.bendSpeed = this.bends();
    this.index(this.lanes, this.laneCells, 14, (i) => (this.laneJunction[i] < 0 && this.lanes.length[i] > 12 ? this.laneWeight[i] : 0));
    this.index(this.paths, this.pathCells, 10, (i) => (this.pathKind[i] === PATH_CROSSING || this.pathKind[i] === PATH_LINK ? 0 : this.pathWeight[i]));
    this.index(this.paths, this.crossingCells, 8, (i) => (this.pathKind[i] === PATH_CROSSING ? 1 : 0));
  }

  /** Finds, for every street lane, the lane beside it on either hand. */
  private beside(): void {
    const L = this.lanes, CELL_ = 10, cells = new Map<string, number[]>(), spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
    const marks: number[] = [];
    for (let i = 0; i < L.count; i++) {
      if (this.laneJunction[i] >= 0) continue;
      for (let s = 0; s <= L.length[i]; s += 4) {
        const p = L.at(i, s, spot), key = `${Math.floor(p.x / CELL_)},${Math.floor(p.y / CELL_)}`;
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(marks.length / 5);
        marks.push(i, p.x, p.y, p.dx, p.dy);
      }
    }
    for (let i = 0; i < L.count; i++) {
      if (this.laneJunction[i] >= 0 || L.length[i] < 14) continue;
      let left = 0, leftWay = 0, right = 0, looked = 0, leftId = -1;
      for (const f of [0.25, 0.5, 0.75]) {
        const p = { ...L.at(i, L.length[i] * f, spot) }, cx = Math.floor(p.x / CELL_), cy = Math.floor(p.y / CELL_);
        let onLeft = 0, onRight = false;
        for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) for (const m of cells.get(`${a},${b}`) ?? []) {
          const j = marks[m * 5];
          if (j === i) continue;
          const ox = marks[m * 5 + 1] - p.x, oy = marks[m * 5 + 2] - p.y, along = ox * p.dx + oy * p.dy, across = -ox * p.dy + oy * p.dx;
          const same = marks[m * 5 + 3] * p.dx + marks[m * 5 + 4] * p.dy;
          if (Math.abs(along) > 2.5 || Math.abs(same) < 0.9 || Math.abs(across) < 2.2 || Math.abs(across) > 4.6) continue;
          if (across > 0) { onLeft = Math.max(onLeft, same > 0 ? 2 : 1); if (f === 0.5 || leftId < 0) leftId = j; } else if (same > 0) onRight = true;
        }
        looked++;
        if (onLeft) { left++; leftWay += onLeft === 2 ? 1 : 0; }
        if (onRight) right++;
      }
      if (left === looked) { this.laneLeft[i] = leftWay === looked ? 1 : 2; this.laneLeftId[i] = leftId; }
      if (right === looked) this.laneRight[i] = 1;
    }
  }

  /** What a light shows at time `t` (seconds on the traffic's clock): LIGHT_RED, LIGHT_AMBER or LIGHT_GREEN. */
  light(controller: number, phase: number, t: number): number {
    const S = this.signals, cycle = S.cycle[controller], at = (((t + S.offset[controller]) % cycle) + cycle) % cycle;
    const start = S.phases[controller][phase * 2], green = S.phases[controller][phase * 2 + 1];
    return at < start ? LIGHT_RED : at < start + green ? LIGHT_GREEN : at < start + green + AMBER ? LIGHT_AMBER : LIGHT_RED;
  }

  /** May a car start this junction curve now, as far as the lights go? */
  laneGreen(lane: number, t: number): boolean {
    const c = this.laneSignal[lane];
    return c < 0 || this.light(c, this.lanePhase[lane], t) === LIGHT_GREEN;
  }

  /** At a crossing run by a light: how many seconds of walking time are left; 0 while people must wait. */
  walkLeft(crossing: number, t: number): number {
    const c = this.crossingSignal[crossing];
    if (c < 0) return Infinity;
    const S = this.signals, cycle = S.cycle[c], at = (((t + S.offset[c]) % cycle) + cycle) % cycle, mask = S.walk[crossing];
    let left = 0;
    for (let k = 0; k * 2 < S.phases[c].length; k++) {
      if (!(mask & (1 << k))) continue;
      const start = S.phases[c][k * 2], green = S.phases[c][k * 2 + 1];
      if (at >= start && at < start + green) left = Math.max(left, start + green - at);
    }
    return left;
  }

  /** At a signalled crossing away from a junction: must the cars stop at it now? */
  crossingRed(crossing: number, t: number): boolean {
    const c = this.crossingSignal[crossing];
    return c >= 0 && this.signals.stop[crossing] === 1 && this.light(c, 0, t) !== LIGHT_GREEN;
  }

  static async load(base: string, entry: { file: string; points: string }): Promise<Nav> {
    const [file, points] = await Promise.all([
      fetch(`${base}/${entry.file}`).then((r) => r.json() as Promise<NavFile>),
      fetch(`${base}/${entry.points}`).then((r) => r.arrayBuffer()),
    ]);
    return new Nav(file, new Float32Array(points));
  }

  /** How fast each bend can be taken, and so how early a car must slow for it. */
  private bends(): Float32Array {
    const { pts, first, arc, count } = this.lanes;
    const out = new Float32Array(pts.length / 3);
    for (let l = 0; l < count; l++) {
      const a = first[l], b = first[l + 1] - 1, top = this.laneSpeed[l];
      for (let i = a; i <= b; i++) {
        out[i] = top;
        if (i === a || i === b) continue;
        const ax = pts[i * 3] - pts[i * 3 - 3], ay = pts[i * 3 + 1] - pts[i * 3 - 2], bx = pts[i * 3 + 3] - pts[i * 3], by = pts[i * 3 + 4] - pts[i * 3 + 1];
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la < 0.05 || lb < 0.05) continue;
        const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
        if (turn < 0.01) continue;
        // The bend at this point is spread over the two stretches that meet here.
        const radius = Math.max(la, lb, 3) / turn;
        out[i] = Math.min(top, Math.max(2.5, Math.sqrt(BEND * radius)));
      }
      // A curve inside a junction is taken at one speed: the slowest it needs.
      if (this.laneJunction[l] >= 0) {
        let slow = top;
        for (let i = a; i <= b; i++) slow = Math.min(slow, out[i]);
        for (let i = a; i <= b; i++) out[i] = slow;
        continue;
      }
      for (let i = b - 1; i >= a; i--) out[i] = Math.min(out[i], Math.sqrt(out[i + 1] * out[i + 1] + 2 * EASE * (arc[i + 1] - arc[i])));
    }
    return out;
  }

  /** The speed for a bend-aware car `s` metres along a lane. */
  bendSpeedAt(lane: number, s: number): number {
    const { first, arc } = this.lanes, a = first[lane], b = first[lane + 1] - 1;
    let lo = a, hi = b;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arc[mid] <= s) lo = mid; else hi = mid;
    }
    // Slowing toward the next point: the limit there, eased back to here.
    const ahead = this.bendSpeed[hi], d = Math.max(0, arc[hi] - s);
    return Math.min(this.laneSpeed[lane], Math.sqrt(ahead * ahead + 2 * EASE * d));
  }

  /** The speed a lane is entered at. */
  entrySpeed(lane: number): number {
    return this.bendSpeed[this.lanes.first[lane]];
  }

  private index(lines: Lines, cells: Map<string, { line: number; s: number; weight: number }[]>, step: number, weight: (line: number) => number): void {
    const spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
    for (let i = 0; i < lines.count; i++) {
      const w = weight(i), len = lines.length[i];
      if (w <= 0) continue;
      const n = Math.max(1, Math.round(len / step));
      for (let k = 0; k < n; k++) {
        const s = ((k + 0.5) * len) / n;
        lines.at(i, s, spot);
        const key = `${Math.floor(spot.x / CELL)},${Math.floor(spot.y / CELL)}`;
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push({ line: i, s, weight: (w * len) / n });
      }
    }
  }

  /** The walkway nearest a point, within `reach` metres (no more than a few tens): which one and how far along; null when none is that near. `out` gets the spot. */
  nearestPath(x: number, y: number, reach: number, out: Spot): { line: number; s: number; d: number } | null {
    return this.nearestIn(this.pathCells, x, y, reach, out);
  }

  /** The nearest point of a crossing for people within `reach` metres, among those `accept` allows. */
  nearestCrossing(x: number, y: number, reach: number, out: Spot, accept: (x: number, y: number) => boolean): { line: number; s: number; d: number } | null {
    return this.nearestIn(this.crossingCells, x, y, reach, out, accept);
  }

  private nearestIn(cells: Map<string, { line: number; s: number; weight: number }[]>, x: number, y: number, reach: number, out: Spot, accept?: (x: number, y: number) => boolean): { line: number; s: number; d: number } | null {
    let best: { line: number; s: number; d: number } | null = null;
    const span = Math.ceil((reach + 8) / CELL), cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = cx - span; i <= cx + span; i++) {
      for (let j = cy - span; j <= cy + span; j++) {
        for (const c of cells.get(`${i},${j}`) ?? []) {
          // The marks on the grid are some metres apart: look a little either side of each.
          for (let k = -5; k <= 5; k++) {
            const s = Math.max(0, Math.min(this.paths.length[c.line], c.s + k));
            const p = this.paths.at(c.line, s, out), d = Math.hypot(p.x - x, p.y - y);
            if (d <= reach && (!best || d < best.d) && (!accept || accept(p.x, p.y))) best = { line: c.line, s, d };
          }
        }
      }
    }
    if (best) this.paths.at(best.line, best.s, out);
    return best;
  }

  /**
   * A place to put something new: a random spot on a lane (or walkway) between
   * `near` and `far` metres from a point, busier lines more often, and nearer
   * ones more often than an even spread would give. Null when the try lands
   * nowhere; the caller tries again next time.
   */
  /** Step T1.4: the speed limit (m/s) of the street lane nearest a point on its level, within `within` metres; 0 when there is none (in a yard, or in the middle of a junction). */
  limitAt(x: number, y: number, z: number, within = 8): number {
    let marks = this.limitMarks;
    if (!marks) {
      marks = this.limitMarks = new Map();
      const L = this.lanes, at: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
      for (let l = 0; l < L.count; l++) {
        if (this.laneJunction[l] >= 0) continue;
        for (let s = 0; s <= L.length[l]; s += 2) {
          const p = L.at(l, s, at), key = `${Math.floor(p.x / 8)},${Math.floor(p.y / 8)}`;
          let list = marks.get(key);
          if (!list) marks.set(key, (list = []));
          list.push(p.x, p.y, p.z, this.laneSpeed[l]);
        }
      }
    }
    let best = within, limit = 0;
    const reach = Math.ceil(within / 8);
    for (let a = Math.floor(x / 8) - reach; a <= Math.floor(x / 8) + reach; a++) for (let b = Math.floor(y / 8) - reach; b <= Math.floor(y / 8) + reach; b++) {
      const list = marks.get(`${a},${b}`);
      if (list) for (let i = 0; i < list.length; i += 4) if (Math.abs(list[i + 2] - z) < 3) {
        const d = Math.hypot(list[i] - x, list[i + 1] - y);
        if (d < best) { best = d; limit = list[i + 3]; }
      }
    }
    return limit;
  }

  /** How far a point (map metres) is from the middle of the nearest lane on its level, up to `within` (returned when none is nearer). */
  fromLanes(x: number, y: number, z: number, within: number): number {
    let marks = this.laneMarks;
    if (!marks) {
      marks = this.laneMarks = new Map();
      const L = this.lanes, at: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
      for (let l = 0; l < L.count; l++) for (let s = 0; s <= L.length[l]; s += 1) {
        const p = L.at(l, s, at), key = `${Math.floor(p.x / 4)},${Math.floor(p.y / 4)}`;
        let list = marks.get(key);
        if (!list) marks.set(key, (list = []));
        list.push(p.x, p.y, p.z);
      }
    }
    let best = within;
    const reach = Math.ceil(within / 4);
    for (let a = Math.floor(x / 4) - reach; a <= Math.floor(x / 4) + reach; a++) for (let b = Math.floor(y / 4) - reach; b <= Math.floor(y / 4) + reach; b++) {
      const list = marks.get(`${a},${b}`);
      if (list) for (let i = 0; i < list.length; i += 3) if (Math.abs(list[i + 2] - z) < 3) best = Math.min(best, Math.hypot(list[i] - x, list[i + 1] - y));
    }
    return best;
  }

  randomSpot(lanes: boolean, x: number, y: number, near: number, far: number, random: () => number, out: Spot): { line: number; s: number } | null {
    const cells = lanes ? this.laneCells : this.pathCells, lines = lanes ? this.lanes : this.paths;
    const angle = random() * Math.PI * 2, r = near + random() * (far - near);
    const list = cells.get(`${Math.floor((x + Math.sin(angle) * r) / CELL)},${Math.floor((y + Math.cos(angle) * r) / CELL)}`);
    if (!list) return null;
    let total = 0;
    for (const c of list) total += c.weight;
    // A square of quiet back streets gets fewer than a square with an avenue through it.
    if (random() * (lanes ? 200 : 150) > total) return null;
    let pick = random() * total;
    for (const c of list) {
      pick -= c.weight;
      if (pick > 0) continue;
      lines.at(c.line, c.s, out);
      const d = Math.hypot(out.x - x, out.y - y);
      return d >= near && d <= far ? { line: c.line, s: c.s } : null;
    }
    return null;
  }
}
