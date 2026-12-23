// Step 10.4: the way to a marker along the streets. At the wheel it follows
// the lanes the traffic drives, one-way streets included, preferring the
// quicker ones; on foot it follows the walkways (sidewalks, crossings, yard
// and park paths). Knows nothing of drawing: it hands back a line of points.
import { Filed } from './filed.ts';
import type { Lines, Nav } from './nav.ts';

/** What turning the car round costs, seconds, when weighing a way that starts against the way it points. */
const TURN_ROUND = 15;
/** Size of the squares the points of the lines are filed under, for finding the nearest. Metres. */
const GRID = 32;

class PointIndex {
  /** The numbers of the points in each square. */
  private readonly cells: Filed;
  /** Which line each point belongs to. */
  readonly lineOf: Int32Array;

  readonly lines: Lines;

  constructor(lines: Lines, use: (line: number) => boolean) {
    this.lines = lines;
    const n = lines.pts.length / 3;
    this.lineOf = new Int32Array(n);
    for (let l = 0; l < lines.count; l++) for (let i = lines.first[l]; i < lines.first[l + 1]; i++) this.lineOf[i] = l;
    this.cells = new Filed(1, (put) => {
      for (let i = 0; i < n; i++) if (use(this.lineOf[i])) put(Math.floor(lines.pts[i * 3] / GRID), Math.floor(lines.pts[i * 3 + 1] / GRID), i);
    });
  }

  /** For every line with a point within `reach` metres of (x, y): its nearest such point (distance along, and how far off). */
  eachLine(x: number, y: number, reach: number): Map<number, { s: number; d: number }> {
    const P = this.lines.pts, span = Math.ceil(reach / GRID), cx = Math.floor(x / GRID), cy = Math.floor(y / GRID);
    const out = new Map<number, { s: number; d: number }>();
    for (let i = cx - span; i <= cx + span; i++) {
      for (let j = cy - span; j <= cy + span; j++) {
        this.cells.find(i, j);
        for (let n = this.cells.from; n < this.cells.to; n++) {
          const p = this.cells.rows[n];
          const d = Math.hypot(P[p * 3] - x, P[p * 3 + 1] - y);
          if (d > reach) continue;
          const l = this.lineOf[p], had = out.get(l);
          if (!had || d < had.d) out.set(l, { s: this.lines.arc[p], d });
        }
      }
    }
    return out;
  }

  /**
   * The nearest point of a line to (x, y), looking up to `reach` metres away, as the line and the distance along it.
   * `score` may add to the distance to prefer some (e.g. lanes running the way the car points).
   */
  nearest(x: number, y: number, reach: number, score?: (point: number) => number): { line: number; s: number; d: number } | null {
    const P = this.lines.pts, span = Math.ceil(reach / GRID), cx = Math.floor(x / GRID), cy = Math.floor(y / GRID);
    let best = -1, bestScore = Infinity, bestD = 0;
    for (let i = cx - span; i <= cx + span; i++) {
      for (let j = cy - span; j <= cy + span; j++) {
        this.cells.find(i, j);
        for (let n = this.cells.from; n < this.cells.to; n++) {
          const p = this.cells.rows[n];
          const d = Math.hypot(P[p * 3] - x, P[p * 3 + 1] - y);
          if (d > reach) continue;
          const sc = d + (score?.(p) ?? 0);
          if (sc < bestScore) { bestScore = sc; best = p; bestD = d; }
        }
      }
    }
    return best < 0 ? null : { line: this.lineOf[best], s: this.lines.arc[best], d: bestD };
  }
}

/** A tiny binary heap of [cost, node]. */
class Heap {
  private readonly cost: number[] = [];
  private readonly node: number[] = [];
  get size(): number { return this.cost.length; }
  push(c: number, n: number): void {
    const { cost, node } = this;
    let i = cost.length;
    cost.push(c); node.push(n);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (cost[p] <= c) break;
      cost[i] = cost[p]; node[i] = node[p]; i = p;
    }
    cost[i] = c; node[i] = n;
  }
  pop(): [number, number] {
    const { cost, node } = this;
    const top: [number, number] = [cost[0], node[0]];
    const c = cost.pop()!, n = node.pop()!;
    if (cost.length) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i, mc = c;
        if (l < cost.length && cost[l] < mc) { m = l; mc = cost[l]; }
        if (r < cost.length && cost[r] < mc) { m = r; mc = cost[r]; }
        if (m === i) break;
        cost[i] = cost[m]; node[i] = node[m]; i = m;
      }
      cost[i] = c; node[i] = n;
    }
    return top;
  }
}

export interface Way {
  /** Flat [x, map y, height, …] from where the search began to the target. */
  pts: number[];
  /** Metres along the streets, the last straight bit to the target included. */
  length: number;
  /** Whether it was found along lanes (driving) or walkways. */
  driving: boolean;
}

export class Router {
  private readonly lanes: PointIndex;
  private readonly paths: PointIndex;
  private readonly nav: Nav;
  /** Searches made, and the time the last took (ms): for the checks. */
  searches = 0;
  lastMs = 0;

  constructor(nav: Nav) {
    this.nav = nav;
    // Lanes a car may take: everything but bus-only lanes.
    this.lanes = new PointIndex(nav.lanes, (l) => !nav.laneBus[l]);
    this.paths = new PointIndex(nav.paths, () => true);
  }

  /** The point of the traffic lane nearest (x, y), map metres, and the way it runs there (radians clockwise from north); null when none is within `reach`. */
  lane(x: number, y: number, reach = 60): { x: number; y: number; heading: number } | null {
    const n = this.lanes.nearest(x, y, reach);
    if (!n) return null;
    const p = this.nav.lanes.at(n.line, n.s, { x: 0, y: 0, z: 0, dx: 0, dy: 0 });
    return { x: p.x, y: p.y, heading: Math.atan2(p.dx, p.dy) };
  }

  /**
   * The way from (x, y) to (tx, ty), map metres. `heading` (radians clockwise from north) is the way the car points:
   * lanes running that way are preferred at the start. Null when no street is near either end or they do not join.
   */
  find(x: number, y: number, tx: number, ty: number, driving: boolean, heading = 0): Way | null {
    const t0 = performance.now();
    const way = driving ? this.byLane(x, y, tx, ty, heading) : this.byFoot(x, y, tx, ty);
    this.searches++;
    this.lastMs = performance.now() - t0;
    return way;
  }

  private byLane(x: number, y: number, tx: number, ty: number, heading: number): Way | null {
    const L = this.nav.lanes, nav = this.nav;
    const hx = Math.sin(heading), hy = Math.cos(heading);
    const first = this.lanes.nearest(x, y, 120);
    const near = this.lanes.nearest(tx, ty, 200);
    if (!first || !near) return null;
    // Cost is time: length over the lane's speed (with a floor so slow lanes are not shunned too much).
    const time = (l: number, len: number): number => len / Math.max(6, nav.laneSpeed[l] || 8);
    const n = L.count, best = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), startS = new Float64Array(n);
    const heap = new Heap();
    // Start from any lane within a few metres of the nearest: one running against the car costs the time to turn
    // round, so a U-turn is shown when it saves more than that (rather than a loop of kilometres).
    const spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
    for (const [l, e] of this.lanes.eachLine(x, y, first.d + 12)) {
      L.at(l, e.s, spot);
      const c = spot.dx * hx + spot.dy * hy < 0 ? TURN_ROUND : 0;
      if (c < best[l]) { best[l] = c; startS[l] = e.s; heap.push(c, l); }
    }
    // Every lane passing within 160 m of the target may end the way: the nearest can be one no other lane leads
    // into (a one-way street out of a dead end, as at the top of Tabidze Street). Ending further off costs a little.
    const ends = this.lanes.eachLine(tx, ty, Math.max(160, near.d + 40));
    const OFF = 0.35; // seconds a metre between the lane and the target
    let end = -1, endS = 0, endCost = Infinity;
    while (heap.size) {
      const [c, l] = heap.pop();
      if (c > best[l]) continue;
      if (c >= endCost) break;
      const s0 = startS[l];
      const e = ends.get(l);
      if (e && e.s >= s0) {
        const total = c + time(l, e.s - s0) + e.d * OFF;
        if (total < endCost) { endCost = total; end = l; endS = e.s; }
      }
      const out = c + time(l, L.length[l] - s0);
      for (const m of nav.laneNext[l]) {
        if (nav.laneBus[m] || out >= best[m]) continue;
        best[m] = out;
        prev[m] = l;
        startS[m] = 0;
        heap.push(out, m);
      }
    }
    if (end < 0) return null;
    const chain: number[] = [end];
    for (let l = prev[end]; l >= 0; l = prev[l]) {
      chain.push(l);
      if (chain.length > n) return null;
    }
    chain.reverse();
    const way = this.wayOnLanes(chain, startS[chain[0]], endS);
    // The last bit off the lanes (into a yard, say) goes along the walkways, not through the houses.
    const p = way, k = p.length;
    if (Math.hypot(p[k - 3] - tx, p[k - 2] - ty) > 12) {
      const foot = this.byFoot(p[k - 3], p[k - 2], tx, ty);
      if (foot) return this.finish(p.concat(foot.pts), tx, ty, true);
    }
    return this.finish(way, tx, ty, true);
  }

  /** The points of a chain of lanes, from `s0` along the first to `s1` along the last. */
  private wayOnLanes(chain: number[], s0: number, s1: number): number[] {
    const L = this.nav.lanes, P = L.pts, pts: number[] = [];
    const spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
    chain.forEach((l, k) => {
      const a = k === 0 ? s0 : 0, b = k === chain.length - 1 ? s1 : L.length[l];
      L.at(l, a, spot);
      pts.push(spot.x, spot.y, spot.z);
      for (let i = L.first[l]; i < L.first[l + 1]; i++) if (L.arc[i] > a && L.arc[i] < b) pts.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      L.at(l, b, spot);
      pts.push(spot.x, spot.y, spot.z);
    });
    return pts;
  }

  private byFoot(x: number, y: number, tx: number, ty: number): Way | null {
    const nav = this.nav, W = nav.paths;
    const from = this.paths.nearest(x, y, 80), to = this.paths.nearest(tx, ty, 150);
    if (!from || !to) return null;
    const pts: number[] = [];
    const spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
    /** Points of a walkway from s0 to s1, either way along it. */
    const walk = (line: number, s0: number, s1: number): void => {
      W.at(line, s0, spot);
      pts.push(spot.x, spot.y, spot.z);
      const a = W.first[line], b = W.first[line + 1];
      if (s1 >= s0) { for (let i = a; i < b; i++) if (W.arc[i] > s0 && W.arc[i] < s1) pts.push(W.pts[i * 3], W.pts[i * 3 + 1], W.pts[i * 3 + 2]); }
      else for (let i = b - 1; i >= a; i--) if (W.arc[i] < s0 && W.arc[i] > s1) pts.push(W.pts[i * 3], W.pts[i * 3 + 1], W.pts[i * 3 + 2]);
      W.at(line, s1, spot);
      pts.push(spot.x, spot.y, spot.z);
    };
    if (from.line === to.line) { walk(from.line, from.s, to.s); return this.finish(pts, tx, ty, false); }
    // Walk nodes: each walkway joins node pathA to node pathB.
    const nodes = nav.nodePaths.length, best = new Float64Array(nodes).fill(Infinity), via = new Int32Array(nodes).fill(-1);
    const heap = new Heap();
    const fa = nav.pathA[from.line], fb = nav.pathB[from.line];
    best[fa] = from.s; heap.push(from.s, fa);
    const back = W.length[from.line] - from.s;
    if (back < best[fb]) { best[fb] = back; heap.push(back, fb); }
    const ta = nav.pathA[to.line], tb = nav.pathB[to.line];
    let end = -1, endCost = Infinity;
    while (heap.size) {
      const [c, node] = heap.pop();
      if (c > best[node]) continue;
      if (c >= endCost) break;
      // Reaching an end of the target walkway, the rest is along it.
      if (node === ta && c + to.s < endCost) { endCost = c + to.s; end = node; }
      if (node === tb && c + W.length[to.line] - to.s < endCost) { endCost = c + W.length[to.line] - to.s; end = node; }
      for (const p of nav.nodePaths[node]) {
        if (p === to.line || p === from.line) continue;
        const other = nav.pathA[p] === node ? nav.pathB[p] : nav.pathA[p];
        const cc = c + W.length[p];
        if (cc < best[other]) { best[other] = cc; via[other] = p; heap.push(cc, other); }
      }
    }
    if (end < 0) return null;
    // Back from the end node to a node of the start walkway, then forwards.
    const steps: number[] = [];
    for (let node = end; node !== fa && node !== fb; ) {
      const p = via[node];
      if (p < 0) return null;
      steps.push(p);
      node = nav.pathA[p] === node ? nav.pathB[p] : nav.pathA[p];
    }
    steps.reverse();
    let node = steps.length ? (nav.pathA[steps[0]] === fa || nav.pathB[steps[0]] === fa ? fa : fb) : end;
    walk(from.line, from.s, node === fa ? 0 : W.length[from.line]);
    for (const p of steps) {
      const forward = nav.pathA[p] === node;
      walk(p, forward ? 0 : W.length[p], forward ? W.length[p] : 0);
      node = forward ? nav.pathB[p] : nav.pathA[p];
    }
    walk(to.line, node === ta ? 0 : W.length[to.line], to.s);
    return this.finish(pts, tx, ty, false);
  }

  /** Adds the last straight bit to the target and measures the whole. */
  private finish(pts: number[], tx: number, ty: number, driving: boolean): Way {
    const n = pts.length;
    if (n >= 3 && Math.hypot(pts[n - 3] - tx, pts[n - 2] - ty) > 1) pts.push(tx, ty, pts[n - 1]);
    let length = 0;
    for (let k = 3; k < pts.length; k += 3) length += Math.hypot(pts[k] - pts[k - 3], pts[k + 1] - pts[k - 2]);
    return { pts, length, driving };
  }
}
