// Step 7.5: traffic lights.
//
// The map marks where the signals stand, not how they run, so the running is
// worked out here. Junctions with a signal at them or just before them get a
// controller; junctions a few metres apart (the two sides of an avenue, the
// triangle at Vake Park) share one. The streets coming in are sorted into
// phases by the way they point: the two directions of one street go together,
// the street across them goes next. A crossing for people walks while the
// lanes coming in over it are held at red; a signalled crossing away from any
// junction gets a small controller of its own.
//
// Timings are a guess, the same everywhere: 40 s of green for an avenue, 20 s
// for a side street, 3 s of amber and 2 s with everything red.
import type { Pt } from '../../src/shared/geom.ts';

export interface SignalLane { pts: Pt[]; junction: number; from: number; next: number[]; rank: number; bus: boolean }
export interface SignalInput {
  lanes: SignalLane[];
  crossings: { marked: number; lanes: number[] }[];
  /** Where the map has a traffic signal for cars, and where it has a signalled crossing for people. */
  signalNodes: Pt[];
  crossingNodes: Pt[];
  H(x: number, y: number): number;
}
export interface SignalFile {
  /** One entry per controller: seconds for a full round, and where in its round it stands at time zero. */
  cycle: number[];
  offset: number[];
  /** Per controller, for each phase: second it turns green, seconds it stays green. */
  phases: number[][];
  /** Triples: a junction curve, its controller, its phase. Curves not listed are not signalled. */
  lanes: number[];
  /** Per crossing: its controller (-1 none), the phases in which people walk (bit k for phase k), and 1 where the cars stop at the crossing itself. */
  crossing: number[];
  walk: number[];
  stop: number[];
  /** Signal heads to draw, six numbers each: x, y, ground height, the way the lamps face (radians clockwise from north), controller, phase. */
  heads: number[];
}

export const AMBER = 3, ALL_RED = 2;
const GREEN_AVENUE = 40, GREEN_SIDE = 20, GREEN_WALK = 14;
/** A lane shorter than this between two signalled junctions is inside the crossing: no light at its end. */
const LINK = 30;
/** At a signalled crossing away from a junction, the stop line is this far before the middle of the crossing, m. */
export const STOP_BEFORE = 2.6;

const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (pts: Pt[]): number => { let d = 0; for (let i = 1; i < pts.length; i++) d += dist(pts[i], pts[i - 1]); return d; };
const pointAt = (pts: Pt[], s: number): Pt => {
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i], pts[i - 1]);
    if (s <= d || i === pts.length - 1) { const t = d > 0 ? Math.min(1, s / d) : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
    s -= d;
  }
  return pts[pts.length - 1];
};
/** The way a lane points where it ends, degrees clockwise from north. */
const headingAtEnd = (pts: Pt[]): number => {
  const a = pts[Math.max(0, pts.length - 3)], b = pts[pts.length - 1];
  return ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
};
/** How far apart two directions are when a street's two ways count as one, 0–90. */
const axisApart = (a: number, b: number): number => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };

/** What the lights add to the road surface: the lines cars stop at, each from one end to the other. */
export interface SignalPaint { stopLines: [Pt, Pt][] }

export function buildSignals(o: SignalInput, report: string[]): { file: SignalFile; paint: SignalPaint } {
  const { lanes } = o;
  const len = lanes.map((l) => lengthOf(l.pts));
  const prev: number[][] = lanes.map(() => []);
  lanes.forEach((l, i) => { for (const n of l.next) prev[n].push(i); });

  // ---- junctions with a signal
  const junctions = new Map<number, { curves: number[]; c: Pt }>();
  lanes.forEach((l, i) => {
    if (l.junction < 0) return;
    let j = junctions.get(l.junction);
    if (!j) junctions.set(l.junction, (j = { curves: [], c: [0, 0] }));
    j.curves.push(i);
  });
  for (const j of junctions.values()) {
    let n = 0;
    for (const c of j.curves) for (const p of lanes[c].pts) { j.c[0] += p[0]; j.c[1] += p[1]; n++; }
    j.c[0] /= n; j.c[1] /= n;
  }
  const lit = new Set<number>();
  for (const s of o.signalNodes) {
    let best = -1, bd = 40;
    for (const [id, j] of junctions) {
      const d = dist(s, j.c);
      if (d < 24) lit.add(id);
      if (d < bd) { bd = d; best = id; }
    }
    if (best >= 0) lit.add(best);
  }

  // ---- junctions close together share a controller
  const group = new Map<number, number>();
  const find = (a: number): number => { let r = a; while (group.get(r)! !== r) r = group.get(r)!; group.set(a, r); return r; };
  for (const id of lit) group.set(id, id);
  const litList = [...lit];
  for (let a = 0; a < litList.length; a++) for (let b = a + 1; b < litList.length; b++) {
    if (dist(junctions.get(litList[a])!.c, junctions.get(litList[b])!.c) < 30) group.set(find(litList[a]), find(litList[b]));
  }
  /** The junction a street lane comes out of and the one it runs into, when both are signalled. */
  const between = (i: number): [number, number] | null => {
    const l = lanes[i];
    if (l.junction >= 0 || !prev[i].length || !l.next.length) return null;
    const a = lanes[prev[i][0]].junction, b = lanes[l.next[0]].junction;
    return lit.has(a) && lit.has(b) ? [a, b] : null;
  };
  lanes.forEach((_, i) => {
    const ab = len[i] < LINK ? between(i) : null;
    if (ab) group.set(find(ab[0]), find(ab[1]));
  });
  const inside = (i: number): boolean => { const ab = len[i] < LINK ? between(i) : null; return ab !== null && find(ab[0]) === find(ab[1]); };

  const out: SignalFile = { cycle: [], offset: [], phases: [], lanes: [], crossing: o.crossings.map(() => -1), walk: o.crossings.map(() => 0), stop: o.crossings.map(() => 0), heads: [] };
  const laneController = new Int32Array(lanes.length).fill(-1), lanePhase = new Int32Array(lanes.length).fill(-1);
  const stopLines: [Pt, Pt][] = [];
  /** A stop line across lanes that run side by side, `back[k]` metres before the end of each. */
  const stopLine = (list: number[], back: number[]): void => {
    const ref = lanes[list[0]].pts, h = (headingAtEnd(ref) * Math.PI) / 180, rx = Math.cos(h), ry = -Math.sin(h);
    const o0 = pointAt(ref, Math.max(0, len[list[0]] - back[0]));
    let lo = Infinity, hi = -Infinity;
    list.forEach((i, k) => {
      const p = pointAt(lanes[i].pts, Math.max(0, len[i] - back[k])), across = (p[0] - o0[0]) * rx + (p[1] - o0[1]) * ry;
      lo = Math.min(lo, across - 1.5); hi = Math.max(hi, across + 1.5);
    });
    stopLines.push([[o0[0] + rx * lo, o0[1] + ry * lo], [o0[0] + rx * hi, o0[1] + ry * hi]]);
  };
  const head = (lane: number, back: number, controller: number, phase: number): void => {
    // On the right of the lane, a little before the place cars stop, lamps facing the cars coming.
    const pts = lanes[lane].pts, at = Math.max(0, len[lane] - back), p = pointAt(pts, at), q = pointAt(pts, Math.max(0, at - 1));
    const dx = p[0] - q[0], dy = p[1] - q[1], d = Math.hypot(dx, dy) || 1;
    const x = p[0] + (dy / d) * 2.4, y = p[1] - (dx / d) * 2.4;
    out.heads.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(o.H(x, y) * 100) / 100, Math.round(Math.atan2(-dx, -dy) * 1000) / 1000, controller, phase);
  };
  /** The lane of an approach nearest the right-hand kerb, where the pole stands. */
  const kerbmost = (list: number[]): number => {
    let best = list[0], most = -Infinity;
    const ref = lanes[list[0]].pts, e = ref[ref.length - 1], h = (headingAtEnd(ref) * Math.PI) / 180;
    for (const i of list) {
      const p = lanes[i].pts[lanes[i].pts.length - 1], right = (p[0] - e[0]) * Math.cos(h) - (p[1] - e[1]) * Math.sin(h);
      if (right > most) { most = right; best = i; }
    }
    return best;
  };

  // ---- one controller for each group of junctions: its phases and which curves go in each
  const members = new Map<number, number[]>();
  for (const id of lit) { const r = find(id); if (!members.has(r)) members.set(r, []); members.get(r)!.push(id); }
  let seed = 0, junctionControllers = 0;
  for (const ids of [...members.values()].sort((a, b) => a[0] - b[0])) {
    // The lanes that come in from outside, each with the curves that leave it.
    const entries = new Map<number, number[]>();
    for (const id of ids) for (const c of junctions.get(id)!.curves) {
      const from = lanes[c].from;
      if (from < 0 || inside(from)) continue;
      if (!entries.has(from)) entries.set(from, []);
      entries.get(from)!.push(c);
    }
    if (entries.size === 0) continue;
    // Phases: lanes pointing along the same street go together. The biggest street is sorted out first.
    const order = [...entries.keys()].sort((a, b) => lanes[b].rank - lanes[a].rank || len[b] - len[a]);
    const phases: { axis: number; lanes: number[]; rank: number }[] = [];
    for (const i of order) {
      const h = headingAtEnd(lanes[i].pts);
      let p = phases.find((q) => axisApart(q.axis, h) < 40);
      if (!p && phases.length >= 4) p = phases.reduce((a, b) => (axisApart(a.axis, h) < axisApart(b.axis, h) ? a : b));
      if (!p) phases.push((p = { axis: h % 180, lanes: [], rank: 0 }));
      p.lanes.push(i);
      p.rank = Math.max(p.rank, lanes[i].rank);
    }
    // The crossings for people here, and the phases whose cars come over each: `straight` those that have come
    // straight from their stop line, `turning` those that have turned on the way and so give way to people.
    const here = new Set<number>(ids), walks: { crossing: number; straight: number; turning: number }[] = [];
    const curvePhase = new Map<number, number>();
    phases.forEach((p, k) => { for (const from of p.lanes) for (const c of entries.get(from)!) curvePhase.set(c, k); });
    const headingAt = (lane: number, at: number): number => {
      const a = pointAt(lanes[lane].pts, Math.max(0, at - 1)), b = pointAt(lanes[lane].pts, Math.min(len[lane], at + 1));
      return ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
    };
    const apart = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);
    o.crossings.forEach((c, k) => {
      let mine = false, straight = 0, turning = 0;
      for (let q = 0; q + 1 < c.lanes.length; q += 2) {
        const lane = c.lanes[q], at = c.lanes[q + 1] / 10, l = lanes[lane], facing = headingAt(lane, at);
        if (l.junction >= 0 ? !here.has(l.junction) : !(entries.has(lane) && len[lane] - at < 30) && !inside(lane) && !(at < 30 && prev[lane].some((p) => here.has(lanes[p].junction)))) continue;
        if (inside(lane) && !here.has(lanes[l.next[0]]?.junction ?? -1)) continue;
        mine = true;
        if (entries.has(lane)) { straight |= 1 << phases.findIndex((p) => p.lanes.includes(lane)); continue; }
        // Back along the ways that lead here, as far as the stop lines they start from.
        const seen = new Set<number>([lane]), queue = [lane];
        while (queue.length) {
          const x = queue.pop()!, phase = curvePhase.get(x);
          if (phase !== undefined) {
            if (apart(headingAt(x, 0), facing) < 40) straight |= 1 << phase; else turning |= 1 << phase;
            continue;
          }
          if (x !== lane && lanes[x].junction < 0 && !inside(x)) continue;
          for (const p of prev[x]) if (!seen.has(p) && seen.size < 60) { seen.add(p); queue.push(p); }
        }
      }
      if (mine && out.crossing[k] < 0) walks.push({ crossing: k, straight, turning });
    });
    // A single street with a signal on it is a signalled crossing: the cars' green, then the people's.
    const all = (1 << phases.length) - 1;
    const walkOnly = walks.some((w) => (all & ~w.straight) === 0);
    if (phases.length === 1 && walks.length === 0) continue;
    const greens: number[] = phases.map((p) => (p.rank >= 9 ? GREEN_AVENUE : GREEN_SIDE));
    if (phases.length === 1 || walkOnly) greens.push(GREEN_WALK);
    const controller = out.cycle.length, timeline: number[] = [];
    let t = 0;
    for (const g of greens) { timeline.push(t, g); t += g + AMBER + ALL_RED; }
    out.cycle.push(t);
    out.offset.push((seed = (seed * 7 + 13) % 61) % t);
    out.phases.push(timeline);
    junctionControllers++;
    phases.forEach((p, k) => {
      for (const from of p.lanes) for (const c of entries.get(from)!) { laneController[c] = controller; lanePhase[c] = k; out.lanes.push(c, controller, k); }
      // One pole for each street coming in: lanes side by side that end together.
      const done = new Set<number>();
      for (const a of p.lanes) {
        if (done.has(a)) continue;
        const side = p.lanes.filter((b) => !done.has(b) && dist(lanes[a].pts[lanes[a].pts.length - 1], lanes[b].pts[lanes[b].pts.length - 1]) < 16 && Math.abs(((headingAtEnd(lanes[a].pts) - headingAtEnd(lanes[b].pts) + 540) % 360) - 180) < 30);
        for (const b of side) done.add(b);
        head(kerbmost(side), 0.5, controller, k);
        stopLine(side, side.map(() => 0.3));
      }
    });
    for (const w of walks) {
      out.crossing[w.crossing] = controller;
      // People walk in the phases that send no cars over the crossing; where there is none, in those that send
      // only cars that have turned, which wait for them; and in the phase of their own, where there is one.
      const clear = all & ~(w.straight | w.turning);
      out.walk[w.crossing] = (clear || (all & ~w.straight)) | (greens.length > phases.length ? 1 << phases.length : 0);
    }
  }

  // ---- signalled crossings away from any junction: the cars' green, then the people's
  const centre = (k: number): Pt => {
    const c = o.crossings[k].lanes;
    let x = 0, y = 0, n = 0;
    for (let q = 0; q + 1 < c.length; q += 2) { const p = pointAt(lanes[c[q]].pts, c[q + 1] / 10); x += p[0]; y += p[1]; n++; }
    return [x / n, y / n];
  };
  const centres = o.crossings.map((_, k) => centre(k));
  const taken = new Set<number>(), spots: { at: Pt; crossings: number[] }[] = [];
  for (const s of o.crossingNodes) {
    let best = -1, bd = 12;
    centres.forEach((c, k) => { const d = dist(s, c); if (d < bd && out.crossing[k] < 0 && !taken.has(k)) { bd = d; best = k; } });
    if (best < 0) continue;
    taken.add(best);
    // The two halves of one crossing over a divided avenue run together, and so do two crossings side by side
    // (one for people, one for bicycles): cars must not meet a second light a few metres past the first.
    const spot = spots.find((q) => dist(q.at, centres[best]) < 28 || q.crossings.some((k) => dist(centres[k], centres[best]) < 9));
    if (spot) spot.crossings.push(best); else spots.push({ at: centres[best], crossings: [best] });
  }
  for (const spot of spots) {
    const controller = out.cycle.length;
    let rank = 0;
    for (const k of spot.crossings) for (let q = 0; q + 1 < o.crossings[k].lanes.length; q += 2) rank = Math.max(rank, lanes[o.crossings[k].lanes[q]].rank);
    const green = rank >= 9 ? GREEN_AVENUE : GREEN_SIDE;
    out.cycle.push(green + GREEN_WALK + 2 * (AMBER + ALL_RED));
    out.offset.push((seed = (seed * 7 + 13) % 61) % out.cycle[controller]);
    out.phases.push([0, green, green + AMBER + ALL_RED, GREEN_WALK]);
    for (const k of spot.crossings) {
      out.crossing[k] = controller; out.walk[k] = 2; out.stop[k] = 1;
      // A pole at the kerb for each direction of cars: lanes crossed that run the same way.
      const c = o.crossings[k].lanes, done = new Set<number>();
      for (let q = 0; q + 1 < c.length; q += 2) {
        if (done.has(q)) continue;
        const sameWay: number[] = [];
        for (let w = q; w + 1 < c.length; w += 2) if (!done.has(w) && Math.abs(((headingAtEnd(lanes[c[q]].pts) - headingAtEnd(lanes[c[w]].pts) + 540) % 360) - 180) < 40) { sameWay.push(w); done.add(w); }
        const lane = c[sameWay.reduce((a, b) => {
          const pa = pointAt(lanes[c[a]].pts, c[a + 1] / 10), pb = pointAt(lanes[c[b]].pts, c[b + 1] / 10), h = (headingAtEnd(lanes[c[q]].pts) * Math.PI) / 180;
          return (pb[0] - pa[0]) * Math.cos(h) - (pb[1] - pa[1]) * Math.sin(h) > 0 ? b : a;
        })];
        const at = c[c.indexOf(lane) + 1] / 10;
        head(lane, len[lane] - at + 2.5, controller, 0);
        stopLine(sameWay.map((w) => c[w]), sameWay.map((w) => len[c[w]] - c[w + 1] / 10 + STOP_BEFORE));
      }
    }
  }
  report.push(`traffic lights: ${junctionControllers} sets at junctions (${lit.size} junctions, ${out.lanes.length / 3} signalled ways through them), ${spots.length} signalled crossings on their own, ` +
    `${out.crossing.filter((c) => c >= 0).length} crossings for people run by a light, ${out.heads.length / 6} signal heads; from ${o.signalNodes.length} signals and ${o.crossingNodes.length} signalled crossings on the map`);
  return { file: out, paint: { stopLines } };
}
