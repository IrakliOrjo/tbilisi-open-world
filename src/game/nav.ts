// Phase 7: the lanes cars follow and the walkways people follow, as written
// by pipeline/lib/nav.ts. This file only reads them and answers questions
// about them ("where is the point 12 m along lane 40?"). It draws nothing and
// knows nothing of the rest of the game, so the simulations built on it can be
// run on their own for testing.

/** The shape of nav.json. */
export interface NavFile {
  lanePoints: number;
  walkPoints: number;
  lanes: { first: number[]; speed: number[]; rank: number[]; weight: number[]; junction: number[]; turn: number[]; tight: number[]; next: number[][]; conflicts: number[][]; conflictEnd: number[][] };
  crossings: { marked: number[]; lanes: number[][] };
  paths: { first: number[]; a: number[]; b: number[]; kind: number[]; room: number[]; weight: number[]; crossing: number[] };
  walkNodes: number;
  stops: number[];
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
  /** Four numbers per bus stop: x, map y, height, heading. */
  readonly stops: number[];
  /** Places to put a new car or walker: which line and how far along, by 64 m square of the map. */
  private readonly laneCells = new Map<string, { line: number; s: number; weight: number }[]>();
  private readonly pathCells = new Map<string, { line: number; s: number; weight: number }[]>();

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
    this.laneCrossings = L.next.map(() => []);
    this.crossingLanes.forEach((list, crossing) => {
      for (let i = 0; i + 1 < list.length; i += 2) this.laneCrossings[list[i]].push({ s: list[i + 1], crossing });
    });
    for (const list of this.laneCrossings) list.sort((a, b) => a.s - b.s);
    this.stops = file.stops;
    this.bendSpeed = this.bends();
    this.index(this.lanes, this.laneCells, 14, (i) => (this.laneJunction[i] < 0 && this.lanes.length[i] > 12 ? this.laneWeight[i] : 0));
    this.index(this.paths, this.pathCells, 10, (i) => (this.pathKind[i] === PATH_CROSSING || this.pathKind[i] === PATH_LINK ? 0 : this.pathWeight[i]));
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

  /**
   * A place to put something new: a random spot on a lane (or walkway) between
   * `near` and `far` metres from a point, busier lines more often, and nearer
   * ones more often than an even spread would give. Null when the try lands
   * nowhere; the caller tries again next time.
   */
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
