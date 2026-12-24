// Phase 7: the two networks that moving things follow.
//
// Lanes are for cars. Every street that carries traffic is cut where it meets
// another, and each piece gets its lanes: lines down the carriageway, clear of
// the cars parked at the kerb, that stop short of the junction. Across the
// junction the lanes are joined by short curves, one for every turn that is
// allowed. The game moves cars along these lines and uses the list of curves
// that cross each other to decide who waits.
//
// Walkways are for people: the sidewalks beside the streets, the sidewalk
// lines and paths the map has, stairs, yard lanes, and the places where a
// walkway crosses a carriageway. They are joined into one network wherever
// they meet.
import { densify } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import type { Osm } from './osm.ts';
import { buildSignals } from './signals.ts';
import type { SignalFile } from './signals.ts';
import { kerbParking } from './streetlife.ts';
import { LANE_WIDTH, eachWay, offsetLine } from './streets.ts';
import type { Street } from './streets.ts';

export interface NavInput {
  osm: Osm;
  streets: Street[];
  H(x: number, y: number): number;
  /** West, south, east, north of the built area, map metres. */
  extent: [number, number, number, number];
  /** Crossing points painted as zebras. */
  zebraNodes: Set<number>;
  /** Bus stops: where people wait, and the way they face. */
  stops: { x: number; y: number; heading: number }[];
  /** Height of the sidewalk above the road. */
  curb: number;
  /** Footbridges and their stairs: people walk on them, over whatever lies below. */
  footbridges?: Street[];
}

/** What the game loads (src/game/nav.ts reads it back). Distances are metres; `first` lists hold one more entry than there are lines. */
export interface NavFile {
  /** Three numbers per point (x, map y, height) in nav.bin: first the lane points, then the walkway points. */
  lanePoints: number;
  walkPoints: number;
  lanes: {
    first: number[];
    /** Speed limit, tenths of m/s. */
    speed: number[];
    /** Who goes first where lanes cross: the higher number. */
    rank: number[];
    /** How busy the street is, hundredths: decides where cars appear. 0 for the curves inside junctions. */
    weight: number[];
    /** The junction a curve belongs to, -1 for a lane along a street. */
    junction: number[];
    /** 0 straight on, 1 left turn, 2 right turn. */
    turn: number[];
    /** 1 where two cars only just pass each other. */
    tight: number[];
    /** 1 for a lane kept for buses: a bus lane, or a turn made only by them. */
    bus: number[];
    /** The lanes that run off the edge of the map. */
    exit: number[];
    next: number[][];
    /** For a curve inside a junction: the other curves there that cross or join it. */
    conflicts: number[][];
    /** For each of those: how far along this curve the two stop being in each other's way, tenths of a metre. */
    conflictEnd: number[][];
  };
  crossings: {
    /** 1 for a zebra or a crossing with lights, where cars give way to people waiting. */
    marked: number[];
    /** Pairs: lane, distance along it in tenths of a metre. */
    lanes: number[][];
    /** For each of those pairs: how much further along the lane the crossing is still in a car's way, tenths of a metre (0 straight over). */
    reach: number[][];
  };
  paths: {
    first: number[];
    /** The walkway nodes at the two ends. */
    a: number[];
    b: number[];
    /** 0 sidewalk, 1 path, 2 stairs, 3 yard lane, 4 crossing, 5 short link. */
    kind: number[];
    /** How far a walker may stray to either side, tenths of a metre. */
    room: number[];
    /** How many people it draws, hundredths. */
    weight: number[];
    /** Index into crossings, -1 when it crosses no traffic. */
    crossing: number[];
  };
  walkNodes: number;
  routes: NavRoute[];
  /** Traffic lights: see lib/signals.ts. */
  signals: SignalFile;
  /** Four numbers per bus stop: x, map y, height, heading. */
  stops: number[];
}

/** One direction of a bus line, as far as it runs through the built area. */
export interface NavRoute {
  /** The number on the front of the bus. */
  ref: string;
  /** Where it is going. */
  to: string;
  /** 0 a full-size bus, 1 a minibus. */
  mini: number;
  /** Seconds between one bus and the next. */
  headway: number;
  /** The lanes it drives, in order, curves through junctions included. */
  lanes: number[];
  /** Pairs: which of those lanes (its place in the list), and how far along it in tenths of a metre. */
  stops: number[];
}

/** `lanes` are the lines cars and buses drive along, for whoever shapes the ground around them. */
export interface Nav {
  file: NavFile; points: Float32Array; report: string[]; lanes: Pt[][];
  /** Paint for the road: the stop lines at the lights, and the lanes kept for buses. */
  stopLines: [Pt, Pt][];
  busLanes: Pt[][];
}

// ---------------------------------------------------------------- small geometry
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const arcOf = (pts: Pt[]): number[] => {
  const arc = [0];
  for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1] + dist(pts[i], pts[i - 1]));
  return arc;
};
function pointAt(pts: Pt[], arc: number[], d: number): Pt {
  let i = 1;
  while (i < pts.length - 1 && arc[i] < d) i++;
  const a = pts[i - 1], b = pts[i], len = arc[i] - arc[i - 1] || 1;
  const t = Math.max(0, Math.min(1, (d - arc[i - 1]) / len));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
/** The part of a line between two distances along it. */
function slice(pts: Pt[], arc: number[], from: number, to: number): Pt[] {
  const out: Pt[] = [pointAt(pts, arc, from)];
  for (let i = 1; i < pts.length - 1; i++) if (arc[i] > from + 0.05 && arc[i] < to - 0.05) out.push(pts[i]);
  out.push(pointAt(pts, arc, to));
  return out;
}
/** Unit direction of a line near one of its ends, taken over a few metres so a kink at the very end does not decide it. */
function endDirection(pts: Pt[], atStart: boolean, over = 6): Pt {
  const arc = arcOf(pts), total = arc[arc.length - 1];
  const a = atStart ? pts[0] : pointAt(pts, arc, Math.max(0, total - over));
  const b = atStart ? pointAt(pts, arc, Math.min(total, over)) : pts[pts.length - 1];
  const l = dist(a, b) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}
/** A line shifted sideways (positive = left). On the inside of a sharp bend the shifted line doubles back on itself; those points are dropped. */
function shifted(pts: Pt[], d: number): Pt[] {
  if (Math.abs(d) < 1e-6) return pts.map((p): Pt => [p[0], p[1]]);
  const off = offsetLine(pts, d), out: Pt[] = [off[0]];
  for (let i = 1; i < off.length; i++) {
    const last = out[out.length - 1];
    const ox = pts[i][0] - pts[i - 1][0], oy = pts[i][1] - pts[i - 1][1];
    if (ox * (off[i][0] - last[0]) + oy * (off[i][1] - last[1]) > 1e-4) out.push(off[i]);
  }
  if (out.length < 2) out.push(off[off.length - 1]);
  return out;
}
/** Where two segments cross, as the share of the way along each; null when they do not. */
function crossing(a: Pt, b: Pt, c: Pt, d: Pt): [number, number] | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6 ? null : [t, u];
}

/** Strips of ground along lines (carriageways, sidewalks), for asking "what is this point on". */
class Bands {
  private readonly cell = 32;
  private readonly grid = new Map<string, { ax: number; ay: number; bx: number; by: number; half: number; owner: Street }[]>();
  private readonly reach = 3;

  add(line: Pt[], half: number, owner: Street): void {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], pad = half + this.reach;
      const seg = { ax: a[0], ay: a[1], bx: b[0], by: b[1], half, owner };
      for (let x = Math.floor((Math.min(a[0], b[0]) - pad) / this.cell); x <= Math.floor((Math.max(a[0], b[0]) + pad) / this.cell); x++) {
        for (let y = Math.floor((Math.min(a[1], b[1]) - pad) / this.cell); y <= Math.floor((Math.max(a[1], b[1]) + pad) / this.cell); y++) {
          const k = `${x},${y}`;
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(seg);
        }
      }
    }
  }

  /** The strip the point is deepest inside (negative gap) or nearest to; null when none is near. */
  at(x: number, y: number, skip?: Street): { gap: number; owner: Street } | null {
    let best: { gap: number; owner: Street } | null = null;
    for (const s of this.grid.get(`${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`) ?? []) {
      if (s.owner === skip) continue;
      const ex = s.bx - s.ax, ey = s.by - s.ay;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (y - s.ay) * ey) / (ex * ex + ey * ey || 1)));
      const gap = Math.hypot(x - s.ax - ex * t, y - s.ay - ey * t) - s.half;
      if (gap <= this.reach && (!best || gap < best.gap)) best = { gap, owner: s.owner };
    }
    return best;
  }
}

/** Line segments on a grid, for finding the ones near a point or another segment. */
class SegmentGrid<T> {
  private readonly grid = new Map<string, { a: Pt; b: Pt; item: T }[]>();
  private readonly cell = 16;
  add(a: Pt, b: Pt, item: T): void {
    for (let x = Math.floor(Math.min(a[0], b[0]) / this.cell); x <= Math.floor(Math.max(a[0], b[0]) / this.cell); x++) {
      for (let y = Math.floor(Math.min(a[1], b[1]) / this.cell); y <= Math.floor(Math.max(a[1], b[1]) / this.cell); y++) {
        const k = `${x},${y}`;
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push({ a, b, item });
      }
    }
  }
  /** Every segment whose grid cells touch the box around a segment, grown by `pad`. A segment in several cells is given more than once. */
  *near(a: Pt, b: Pt, pad = 0): Generator<{ a: Pt; b: Pt; item: T }> {
    for (let x = Math.floor((Math.min(a[0], b[0]) - pad) / this.cell); x <= Math.floor((Math.max(a[0], b[0]) + pad) / this.cell); x++) {
      for (let y = Math.floor((Math.min(a[1], b[1]) - pad) / this.cell); y <= Math.floor((Math.max(a[1], b[1]) + pad) / this.cell); y++) {
        yield* this.grid.get(`${x},${y}`) ?? [];
      }
    }
  }
}

// ---------------------------------------------------------------- lanes
const RANK: Record<string, number> = {
  motorway: 6, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, living_street: 1,
  motorway_link: 5.5, trunk_link: 5.5, primary_link: 4.5, secondary_link: 3.5, tertiary_link: 2.5, service: 1.5,
};
/** Speed limit in km/h where the map gives none. */
const LIMIT: Record<string, number> = {
  motorway: 60, trunk: 60, primary: 50, secondary: 45, tertiary: 40, unclassified: 30, residential: 30, living_street: 15,
  motorway_link: 40, trunk_link: 40, primary_link: 35, secondary_link: 35, tertiary_link: 30, service: 20,
};
/** How much traffic a street draws, against a main avenue. */
const BUSY: Record<string, number> = {
  motorway: 1, trunk: 1, primary: 1, secondary: 0.8, tertiary: 0.55, unclassified: 0.2, residential: 0.2, living_street: 0.06,
  motorway_link: 0.5, trunk_link: 0.5, primary_link: 0.5, secondary_link: 0.4, tertiary_link: 0.3, service: 0,
};
/** Width a row of parked cars takes from the carriageway, and the narrowest lane a car is given. */
const PARKED = 2.1, MIN_LANE = 2.7;
/** Lane points are at most this far apart, so a car's height follows the road. */
const LANE_STEP = 4;
/** A lane shorter than this between two junctions is part of the crossing, not a place to queue. */
const SHORT_LANE = 30;
/** Lanes of different streets that are not joined keep this far apart, centre to centre: a car and a bus side by side. */
const CLEAR = 2.2;
/** The furthest a street's lanes are cut back from a point where another leaves at a narrow angle. */
const FAN = 40;
const STRAIGHT = 0, LEFT = 1, RIGHT = 2;
/** NAV_DEBUG=1 lists every place a bus route could not be followed. */
const DEBUG = process.env.NAV_DEBUG === '1';

interface Lane {
  pts: Pt[];
  z: number[];
  speed: number;
  rank: number;
  weight: number;
  junction: number;
  turn: number;
  tight: boolean;
  /** Buses only. */
  bus: boolean;
  next: number[];
  conflicts: number[];
  conflictEnd: number[];
  /** For a curve: the lane it leaves. */
  from: number;
  /** On a bridge deck. */
  deck: boolean;
  alive: boolean;
}

const tagNumber = (v: string | undefined): number | undefined => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : undefined;
};

/**
 * The bus lanes the map gives a street. `contra` is a lane on the left of a
 * one-way street that buses drive against the traffic (the middle of
 * Chavchavadze Avenue); `kerb` and `inner` are the outermost lanes going the
 * street's own way, `backKerb` the kerb lane coming back on a two-way street;
 * `all` is a street kept for buses altogether.
 */
export function busLanes(s: Street): { all: boolean; contra: boolean; kerb: boolean; inner: boolean; backKerb: boolean } {
  const t = s.tags;
  const all = t.psv === 'designated' || t.bus === 'designated';
  // "yes|yes|designated" lists the lanes from left to right, looking the way they run.
  const ends = (v: string | undefined): [inner: boolean, kerb: boolean] | null => {
    const p = v?.split('|');
    return p && p.length > 1 ? [p[0] === 'designated', p[p.length - 1] === 'designated'] : null;
  };
  const backward = (tagNumber(t['lanes:psv:backward']) ?? 0) > 0 || t['bus:lanes:backward'] !== undefined || t['psv:lanes:backward'] !== undefined;
  if (s.oneway) {
    const contra = t['busway:left'] === 'opposite_lane' || ((t['oneway:psv'] === 'no' || t['oneway:bus'] === 'no') && backward);
    const marked = ends(t['bus:lanes:forward'] ?? t['psv:lanes:forward'] ?? t['bus:lanes'] ?? t['psv:lanes']);
    if (marked) return { all, contra, inner: marked[0], kerb: marked[1], backKerb: false };
    const forward = tagNumber(t['lanes:psv:forward']) ?? (contra ? 0 : tagNumber(t['lanes:psv']) ?? 0);
    const inner = t['busway:left'] === 'lane';
    return { all, contra, inner, kerb: t['busway:right'] === 'lane' || t.busway === 'lane' || (forward > 0 && !inner), backKerb: false };
  }
  const fwd = ends(t['bus:lanes:forward'] ?? t['psv:lanes:forward']), back = ends(t['bus:lanes:backward'] ?? t['psv:lanes:backward']);
  return {
    all, contra: false, inner: false,
    kerb: fwd ? fwd[1] : (tagNumber(t['lanes:psv:forward']) ?? 0) > 0 || t['busway:right'] === 'lane' || t.busway === 'lane',
    backKerb: back ? back[1] : (tagNumber(t['lanes:psv:backward']) ?? 0) > 0 || t['busway:left'] === 'lane' || t.busway === 'lane',
  };
}

/**
 * Where the lanes of a street run, as distances left of the line it is drawn
 * along: those going the way it is drawn, then those coming back. Each list
 * starts with the lane nearest the kerb on its own right-hand side.
 */
function layout(s: Street): { fwd: number[]; back: number[]; fwdBus: boolean[]; backBus: boolean[]; tight: boolean } | null {
  if (s.noCars) return null;
  const parked = kerbParking(s), bus = busLanes(s);
  /** Which of `n` lanes going one way are bus lanes: never all of them, unless the street is for buses alone. */
  const flags = (n: number, kerb: boolean, inner: boolean): boolean[] => {
    const out = Array.from({ length: n }, () => bus.all);
    if (n >= 2 && kerb) out[0] = true;
    if (n >= 2 && inner && !(kerb && n === 2)) out[n - 1] = true;
    return out;
  };
  const a = -(s.halfR - (parked.includes(-1) ? PARKED : 0)), b = s.halfL - (parked.includes(1) ? PARKED : 0);
  const free = b - a;
  const even = (from: number, to: number, n: number): number[] => Array.from({ length: n }, (_, k) => from + ((k + 0.5) * (to - from)) / n);
  const fits = (list: number[]): boolean => list.every((d) => d - 1.3 >= a && d + 1.3 <= b);
  if (s.oneway) {
    if (free < 2.4) return null;
    // A bus lane against the traffic is one of the street's lanes, the leftmost.
    const want = bus.contra ? Math.max(1, tagNumber(s.tags['lanes:forward']) ?? s.lanes - 1) + 1 : s.lanes;
    const n = Math.max(1, Math.min(want, Math.floor(free / MIN_LANE)));
    const contra = bus.contra && n >= 2 ? 1 : 0;
    // Between the painted lines where there is room for that; otherwise the free width is shared out evenly.
    const painted = Array.from({ length: want }, (_, k) => (k + 0.5 - want / 2) * LANE_WIDTH);
    const across = n === want && fits(painted) ? painted : even(a, b, n);
    return { fwd: across.slice(0, n - contra), back: across.slice(n - contra), fwdBus: flags(n - contra, bus.kerb, bus.inner), backBus: contra ? [true] : [], tight: false };
  }
  // Too narrow for two cars to pass: left to people on foot.
  if (free < 3.7) return null;
  // More lanes one way than the other (four up to the lights, two coming back).
  const uneven = eachWay(s);
  if (uneven && uneven[0] + uneven[1] <= Math.floor(free / MIN_LANE)) {
    const [nf, nb] = uneven, n = nf + nb;
    const fwdBus = flags(nf, bus.kerb, false), backBus = flags(nb, bus.backKerb, false);
    const fwd = Array.from({ length: nf }, (_, k) => -(n / 2 - k - 0.5) * LANE_WIDTH), back = Array.from({ length: nb }, (_, k) => (n / 2 - k - 0.5) * LANE_WIDTH);
    if (fits(fwd) && fits(back)) return { fwd, back, fwdBus, backBus, tight: false };
    const split = a + ((b - a) * nf) / n;
    return { fwd: even(a, split, nf), back: even(split, b, nb).reverse(), fwdBus, backBus, tight: free / n < MIN_LANE };
  }
  const each = Math.max(1, Math.min(Math.floor(Math.max(2, s.lanes) / 2), Math.floor(free / 2 / MIN_LANE)));
  const painted = Array.from({ length: each }, (_, k) => -(each - k - 0.5) * LANE_WIDTH);
  const fwdBus = flags(each, bus.kerb, false), backBus = flags(each, bus.backKerb, false);
  if (each * 2 === s.lanes && fits(painted) && fits(painted.map((d) => -d))) return { fwd: painted, back: painted.map((d) => -d), fwdBus, backBus, tight: false };
  const mid = (a + b) / 2;
  return { fwd: even(a, mid, each), back: even(mid, b, each).reverse(), fwdBus, backBus, tight: free / (2 * each) < MIN_LANE };
}

interface Section { id: number; s: Street; pts: Pt[]; n0: number; n1: number; /** Where along the street's points it starts and ends. */ i0: number; i1: number; len: number }
interface End { sec: Section; atStart: boolean; away: Pt; trim: number }
/** One direction of travel along a section. */
interface Approach { sec: Section; forward: boolean; raw: Pt[][]; lanes: number[]; bus: boolean[]; tight: boolean }

/**
 * The arrows painted on the lanes of an approach, where the map has them: for
 * each lane, kerb lane first, the turns it is for (null: not marked, anything
 * goes). They hold at the far end of the mapped way only.
 */
function arrows(ap: Approach): (Set<number> | null)[] | null {
  const s = ap.sec.s, t = s.tags;
  if (ap.forward ? ap.sec.i1 !== s.pts.length - 1 : ap.sec.i0 !== 0) return null;
  const tag = s.oneway ? t['turn:lanes'] ?? t['turn:lanes:forward'] : t[`turn:lanes:${ap.forward ? 'forward' : 'backward'}`];
  const parts = tag?.split('|');
  if (!parts || parts.length !== ap.raw.length) return null;
  // The map lists them from the left; here the kerb lane comes first.
  return parts.reverse().map((p) => {
    const set = new Set<number>();
    for (const v of p.split(';')) {
      if (v.endsWith('left')) set.add(LEFT);
      else if (v.endsWith('right')) set.add(RIGHT);
      else if (v === 'through') set.add(STRAIGHT);
    }
    return set.size ? set : null;
  });
}

/**
 * Lanes along streets that are not joined to each other, yet run within a car's width of each other at the same
 * height for two metres or more: places where two cars would drive through one another. There should be none.
 * `deck` marks the ones where a bridge crosses a road and the heights leave no room between them.
 */
function tooClose(lanes: Lane[]): { a: number; b: number; at: Pt; length: number; against: boolean; deck: boolean }[] {
  const CELL = 8, NEAR = 1.75, grid = new Map<string, { lane: number; s: number; p: Pt; z: number; d: Pt }[]>();
  lanes.forEach((l, lane) => {
    if (l.junction >= 0) return;
    const arc = arcOf(l.pts), total = arc[arc.length - 1];
    for (let s = 0, k = 1; s <= total; s += 1) {
      while (k < arc.length - 1 && arc[k] < s) k++;
      const t = Math.max(0, Math.min(1, (s - arc[k - 1]) / (arc[k] - arc[k - 1] || 1))), a = l.pts[k - 1], b = l.pts[k], len = dist(a, b) || 1;
      const p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], key = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
      let list = grid.get(key);
      if (!list) grid.set(key, (list = []));
      list.push({ lane, s, p, z: l.z[k - 1] + (l.z[k] - l.z[k - 1]) * t, d: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] });
    }
  });
  /** One leads into the other, end to end or over one curve. */
  const joined = (p: number, q: number): boolean => lanes[p].next.includes(q) || lanes[p].next.some((c) => lanes[c].junction >= 0 && lanes[c].next.includes(q));
  const pairs = new Map<string, { a: number; b: number; at: Pt; min: number; a0: number; a1: number; b0: number; b1: number; against: boolean }>();
  for (const [key, list] of grid) {
    const [cx, cy] = key.split(',').map(Number);
    for (const A of list) for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (const B of grid.get(`${cx + ox},${cy + oy}`) ?? []) {
      if (B.lane <= A.lane || Math.abs(A.z - B.z) > 2.5) continue;
      const d = dist(A.p, B.p);
      if (d >= NEAR || joined(A.lane, B.lane) || joined(B.lane, A.lane)) continue;
      const k = `${A.lane}/${B.lane}`, had = pairs.get(k);
      if (!had) pairs.set(k, { a: A.lane, b: B.lane, at: A.p, min: d, a0: A.s, a1: A.s, b0: B.s, b1: B.s, against: A.d[0] * B.d[0] + A.d[1] * B.d[1] < 0 });
      else {
        had.a0 = Math.min(had.a0, A.s); had.a1 = Math.max(had.a1, A.s); had.b0 = Math.min(had.b0, B.s); had.b1 = Math.max(had.b1, B.s);
        if (d < had.min) { had.min = d; had.at = A.p; }
      }
    }
  }
  return [...pairs.values()].map((v) => ({ a: v.a, b: v.b, at: v.at, length: Math.max(v.a1 - v.a0, v.b1 - v.b0), against: v.against, deck: lanes[v.a].deck !== lanes[v.b].deck }))
    .filter((v) => v.length >= 2).sort((p, q) => q.length - p.length);
}

function buildLanes(o: NavInput, report: string[]): { lanes: Lane[]; routes: NavRoute[] } {
  const { osm, H } = o;
  const [X0, Y0, X1, Y1] = o.extent;
  // Yard lanes carry no traffic, but the short links kept for buses do.
  const traffic = o.streets.filter((s) => s.kind === 'drive' && RANK[s.cls] !== undefined && (s.cls !== 'service' || busLanes(s).all));
  const layouts = new Map<Street, NonNullable<ReturnType<typeof layout>>>();
  for (const s of traffic) {
    const l = layout(s);
    if (l) layouts.set(s, l);
  }
  const used = new Map<number, number>();
  for (const s of layouts.keys()) for (const id of s.nodeIds) used.set(id, (used.get(id) ?? 0) + 1);

  // Cut every street where another meets it.
  const sections: Section[] = [];
  for (const s of layouts.keys()) {
    let from = 0;
    for (let i = 1; i < s.pts.length; i++) {
      if (i < s.pts.length - 1 && used.get(s.nodeIds[i])! < 2) continue;
      const pts = s.pts.slice(from, i + 1);
      const arc = arcOf(pts);
      if (arc[arc.length - 1] > 0.5) sections.push({ id: sections.length, s, pts, n0: s.nodeIds[from], n1: s.nodeIds[i], i0: from, i1: i, len: arc[arc.length - 1] });
      from = i;
    }
  }
  const ends = new Map<number, End[]>();
  const endOf = new Map<string, End>();
  for (const sec of sections) {
    for (const atStart of [true, false]) {
      const d = endDirection(sec.pts, atStart);
      const e: End = { sec, atStart, away: atStart ? d : [-d[0], -d[1]], trim: 0 };
      const node = atStart ? sec.n0 : sec.n1;
      let list = ends.get(node);
      if (!list) ends.set(node, (list = []));
      list.push(e);
      endOf.set(`${sec.id}${atStart ? 'a' : 'b'}`, e);
    }
  }
  const approaches = new Map<string, Approach>();
  for (const sec of sections) {
    const l = layouts.get(sec.s)!;
    if (l.fwd.length) approaches.set(`${sec.id}f`, { sec, forward: true, raw: l.fwd.map((d) => shifted(sec.pts, d)), lanes: [], bus: l.fwdBus, tight: l.tight });
    if (l.back.length) approaches.set(`${sec.id}b`, { sec, forward: false, raw: l.back.map((d) => shifted(sec.pts, d).reverse()), lanes: [], bus: l.backBus, tight: l.tight });
  }
  /** The traffic that reaches a node along a section, and the traffic that leaves it. */
  const arriving = (e: End): Approach | undefined => approaches.get(`${e.sec.id}${e.atStart ? 'b' : 'f'}`);
  const leaving = (e: End): Approach | undefined => approaches.get(`${e.sec.id}${e.atStart ? 'f' : 'b'}`);

  // How far short of each node the lanes stop.
  const through = new Set<number>();
  for (const [node, list] of ends) {
    if (list.length === 2 && list[0].away[0] * list[1].away[0] + list[0].away[1] * list[1].away[1] < -0.9) {
      // One street carrying on. If its lanes line up, they are joined end to end.
      let fits = true, merge = false;
      for (const [a, b] of [[list[0], list[1]], [list[1], list[0]]]) {
        const A = arriving(a), B = leaving(b);
        if (!A || !B) continue;
        // Where a lane is added or lost the cars need room to move over, as they do where a bus lane begins.
        if (A.raw.length !== B.raw.length) { fits = false; merge = true; }
        else if (A.raw.some((line, k) => dist(line[line.length - 1], B.raw[k][0]) > 0.4)) fits = false;
        // Where a bus lane begins or ends, the cars beside it need room to move over.
        else if (A.bus.some((v, k) => v !== B.bus[k])) { fits = false; merge = true; }
      }
      if (fits) { through.add(node); continue; }
      for (const e of list) e.trim = merge ? 12 : 3;
      continue;
    }
    for (const e of list) {
      let trim = 0;
      for (const other of list) {
        if (other === e) continue;
        const cos = e.away[0] * other.away[0] + e.away[1] * other.away[1];
        if (Math.abs(cos) > 0.9) continue;
        // Stop a metre short of the edge of the street being met, measured along this one.
        trim = Math.max(trim, (Math.max(other.sec.s.halfL, other.sec.s.halfR) + 1) / Math.max(0.5, Math.sqrt(1 - cos * cos)));
      }
      e.trim = list.length < 2 ? 0 : Math.min(14, trim || 3);
    }
  }
  // Streets that leave a point at a narrow angle lie on top of each other for some way: a slip road peeling off, the
  // two halves of a divided avenue coming together. Their lanes begin where they are clear of each other; the ground
  // before that belongs to the junction, and is crossed on curves that take turns.
  let fans = 0;
  for (const [node, list] of ends) {
    if (through.has(node) || list.length < 2) continue;
    /** Points along every lane of the street, with how far each is from the node. */
    const sampled = list.map((e) => {
      const out: { p: Pt; s: number }[] = [];
      for (const ap of [approaches.get(`${e.sec.id}f`), approaches.get(`${e.sec.id}b`)]) {
        for (const raw of ap?.raw ?? []) {
          const line = ap!.forward === e.atStart ? raw : [...raw].reverse(), arc = arcOf(line), reach = Math.min(arc[arc.length - 1], FAN + 12);
          for (let d = 0; d <= reach; d += 0.5) out.push({ p: pointAt(line, arc, d), s: d });
        }
      }
      return out;
    });
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.sec === b.sec || a.away[0] * b.away[0] + a.away[1] * b.away[1] < 0.3) continue;
        // Both are cut back to the last place where a lane of one is too near a lane of the other.
        let d = 0;
        for (const p of sampled[i]) {
          if (p.s <= d) continue;
          for (const q of sampled[j]) if (q.s > d && dist(p.p, q.p) < CLEAR) d = Math.min(p.s, q.s);
        }
        d = Math.min(FAN, d + 1);
        if (d > Math.min(a.trim, b.trim) + 1) fans++;
        a.trim = Math.max(a.trim, d);
        b.trim = Math.max(b.trim, d);
      }
    }
  }

  const lanes: Lane[] = [];
  /** Height of a lane point: the ground, or the deck of a bridge. */
  const heightOn = (s: Street, p: Pt): number => {
    if (!s.bridge) return H(p[0], p[1]);
    let best = Infinity, z = 0;
    for (let i = 1; i < s.line.length; i++) {
      const a = s.line[i - 1], b = s.line[i], ex = b[0] - a[0], ey = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      const d = Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t);
      if (d < best) { best = d; z = s.z[i - 1] + (s.z[i] - s.z[i - 1]) * t; }
    }
    return z;
  };
  const limit = (s: Street): number => {
    const tagged = Number(/\d+/.exec(s.tags.maxspeed ?? '')?.[0]);
    return Math.min(70, Math.max(10, tagged || LIMIT[s.cls])) / 3.6;
  };
  for (const ap of approaches.values()) {
    const { sec } = ap, s = sec.s;
    const e0 = endOf.get(`${sec.id}${ap.forward ? 'a' : 'b'}`)!, e1 = endOf.get(`${sec.id}${ap.forward ? 'b' : 'a'}`)!;
    const general = ap.bus.filter((v) => !v).length;
    ap.raw.forEach((raw, k) => {
      const arc = arcOf(raw), total = arc[arc.length - 1];
      let t0 = e0.trim, t1 = e1.trim;
      // A lane always keeps a metre of its own.
      if (t0 + t1 > total - 1) { const k = Math.max(0, total - 1) / (t0 + t1 || 1); t0 *= k; t1 *= k; }
      const pts = densify(slice(raw, arc, t0, Math.max(t0 + 0.2, total - t1)), LANE_STEP);
      ap.lanes.push(lanes.length);
      lanes.push({
        // Three lanes do not carry three times the cars of one.
        pts, z: pts.map((p) => heightOn(s, p)), speed: limit(s) * (ap.tight ? 0.75 : 1), rank: RANK[s.cls] * 2 + 1, weight: ap.bus[k] ? 0 : BUSY[s.cls] / Math.sqrt(general), junction: -1,
        turn: STRAIGHT, tight: ap.tight, bus: ap.bus[k], next: [], conflicts: [], conflictEnd: [], from: -1, deck: s.bridge, alive: true,
      });
    });
  }

  // Turns the map forbids: "from this street, through this point, not into that one" (or only into that one).
  const banned = new Map<string, Set<number>>(), only = new Map<string, Set<number>>();
  for (const r of osm.relations) {
    const kind = r.tags?.type === 'restriction' ? r.tags.restriction ?? '' : '';
    if (!kind) continue;
    const from = r.members.find((m) => m.role === 'from' && m.type === 'way'), via = r.members.find((m) => m.role === 'via' && m.type === 'node');
    const to = r.members.find((m) => m.role === 'to' && m.type === 'way');
    if (!from || !via || !to) continue;
    const map = kind.startsWith('no_') ? banned : kind.startsWith('only_') ? only : null, key = `${from.ref}|${via.ref}`;
    if (!map) continue;
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    set.add(to.ref);
  }

  // Joining the lanes across each node.
  const junctionOf = new Map<number, number>();
  let joined = 0;
  /** Joins two lanes across a node with a curve, and gives the curve's number (-1 when they meet end to end and need none). */
  const connect = (from: number, to: number, node: number, turn: number, rank: number, busOnly = false): number => {
    const A = lanes[from], B = lanes[to];
    const p0 = A.pts[A.pts.length - 1], p3 = B.pts[0], span = dist(p0, p3);
    if (span < 0.3) { A.next.push(to); return -1; }
    const d0 = endDirection(A.pts, false, 3), d1 = endDirection(B.pts, true, 3), k = span * 0.4;
    const n = Math.max(2, Math.ceil(span / 1.5)), pts: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t, b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
      pts.push([b0 * p0[0] + b1 * (p0[0] + d0[0] * k) + b2 * (p3[0] - d1[0] * k) + b3 * p3[0], b0 * p0[1] + b1 * (p0[1] + d0[1] * k) + b2 * (p3[1] - d1[1] * k) + b3 * p3[1]]);
    }
    let j = junctionOf.get(node);
    if (j === undefined) junctionOf.set(node, (j = junctionOf.size));
    const z0 = A.z[A.z.length - 1], z3 = B.z[0];
    // Between two bridge decks the curve keeps to their height; anywhere else it lies on the ground.
    const onDeck = Math.abs(z0 - H(p0[0], p0[1])) > 0.5 || Math.abs(z3 - H(p3[0], p3[1])) > 0.5;
    A.next.push(lanes.length);
    lanes.push({
      pts, z: pts.map((p, i) => (onDeck ? z0 + ((z3 - z0) * i) / n : H(p[0], p[1]))), speed: Math.min(A.speed, B.speed), rank, weight: 0, junction: j,
      // A curve into a bus lane is for buses, whichever lane it leaves.
      turn, tight: A.tight || B.tight, bus: busOnly || B.bus, next: [to], conflicts: [], conflictEnd: [], from, deck: onDeck, alive: true,
    });
    joined++;
    return lanes.length - 1;
  };
  for (const [node, list] of ends) {
    for (const a of list) {
      const A = arriving(a);
      if (!A) continue;
      const moves: { B: Approach; turn: number; angle: number }[] = [];
      const allowed = only.get(`${a.sec.s.id}|${node}`), barred = banned.get(`${a.sec.s.id}|${node}`);
      for (const b of list) {
        const B = leaving(b);
        // No turning round on the spot.
        if (!B || b.sec === a.sec) continue;
        const to = b.sec.s.id;
        if (to !== a.sec.s.id && ((allowed && !allowed.has(to)) || barred?.has(to) || a.sec.s.noTurnTo?.includes(to))) continue;
        const ix = -a.away[0], iy = -a.away[1];
        const angle = Math.atan2(ix * b.away[1] - iy * b.away[0], ix * b.away[0] + iy * b.away[1]);
        if (Math.abs(angle) > 2.6) continue;
        moves.push({ B, turn: Math.abs(angle) < 0.7 ? STRAIGHT : angle > 0 ? LEFT : RIGHT, angle });
      }
      if (!moves.length) continue;
      const n = A.lanes.length, rank = RANK[a.sec.s.cls] * 2;
      const linked = new Set<number>(), made = new Set<string>();
      const link = (i: number, m: { B: Approach; turn: number }, want: number): void => {
        want = Math.max(0, Math.min(m.B.lanes.length - 1, want));
        // A car lane leads into a car lane and a bus lane into a bus lane, wherever the street ahead has one of that kind.
        let j = want;
        if (!through.has(node) && m.B.bus[j] !== A.bus[i]) {
          let best = -1;
          m.B.bus.forEach((v, k) => { if (v === A.bus[i] && (best < 0 || Math.abs(k - want) < Math.abs(best - want))) best = k; });
          if (best >= 0) j = best;
        }
        const key = `${i}>${m.B.lanes[j]}`;
        if (made.has(key)) return;
        made.add(key);
        linked.add(i);
        if (through.has(node)) lanes[A.lanes[i]].next.push(m.B.lanes[j]);
        else connect(A.lanes[i], m.B.lanes[j], node, m.turn, rank + (m.turn === LEFT ? 0 : 1));
      };
      // The outermost lanes that cars may use: they turn from these when the very outermost is a bus lane.
      const kerbCar = A.bus.indexOf(false), innerCar = A.bus.lastIndexOf(false);
      // Arrows on the lanes say which lane is for which turn. Where they name a turn this junction has none of by
      // the angles (a gentle left counted as straight on), the way furthest to that side is the one meant.
      const marked = moves.length > 1 ? arrows(A) : null;
      if (marked) {
        for (const [turn, sign] of [[LEFT, 1], [RIGHT, -1]] as const) {
          if (!marked.some((m) => m?.has(turn)) || moves.some((m) => m.turn === turn)) continue;
          const far = moves.reduce((p, q) => (q.angle * sign > p.angle * sign ? q : p));
          if (moves.filter((m) => m.turn === STRAIGHT).length > 1 && far.turn === STRAIGHT) far.turn = turn;
        }
      }
      for (const m of moves) {
        const out = m.B.lanes.length;
        const forIt = marked ? marked.map((set, i) => (set?.has(m.turn) ? i : -1)).filter((i) => i >= 0) : [];
        if (forIt.length) {
          // Lanes with no arrow go straight on with the rest. The left-turn lanes fill the street ahead from its middle, the others from its kerb.
          const list = m.turn === STRAIGHT ? marked!.map((set, i) => (set === null || set.has(STRAIGHT) ? i : -1)).filter((i) => i >= 0) : forIt;
          list.forEach((i, p) => link(i, m, m.turn === LEFT ? out - list.length + p : p));
          continue;
        }
        // Straight on from every lane; right from the kerb lane, left from the lane by the middle.
        if (m.turn === STRAIGHT) {
          for (let i = 0; i < n; i++) link(i, m, Math.min(i, out - 1));
          // Where the street gains lanes, they open out of the one by the middle.
          for (let j = n; j < out; j++) link(n - 1, m, j);
        } else if (m.turn === RIGHT) {
          link(0, m, 0);
          if (kerbCar > 0) link(kerbCar, m, 0);
        } else {
          link(n - 1, m, out - 1);
          if (innerCar >= 0 && innerCar < n - 1) link(innerCar, m, out - 1);
        }
      }
      // A lane left with nowhere to go (the middle lane where the street ends in a T) takes whichever turn is nearer.
      for (let i = 0; i < n; i++) {
        if (linked.has(i)) continue;
        const right = moves.find((m) => m.turn === RIGHT), left = moves.find((m) => m.turn === LEFT);
        const m = (i < n / 2 ? right ?? left : left ?? right) ?? moves[0];
        link(i, m, Math.min(i, m.B.lanes.length - 1));
      }
    }
  }

  // ---- bus routes: for each one, the lanes it drives through the built area and the places it stops
  const routes: NavRoute[] = [];
  const onRoute = new Set<number>();
  let busCurves = 0, routeKm = 0, routesSeen = 0, stopsPlaced = 0;
  {
    const streetOf = new Map<number, Street>();
    for (const s of layouts.keys()) streetOf.set(s.id, s);
    const sectionsOf = new Map<Street, Section[]>();
    for (const sec of sections) {
      const list = sectionsOf.get(sec.s);
      if (list) list.push(sec); else sectionsOf.set(sec.s, [sec]);
    }
    const lengths = new Map<number, number>();
    const lengthOf = (i: number): number => {
      let v = lengths.get(i);
      if (v === undefined) lengths.set(i, (v = arcOf(lanes[i].pts).at(-1)!));
      return v;
    };
    const startNode = (ap: Approach): number => (ap.forward ? ap.sec.n0 : ap.sec.n1), endNode = (ap: Approach): number => (ap.forward ? ap.sec.n1 : ap.sec.n0);
    /** The curve that already joins two lanes, -1 when they meet end to end, undefined when nothing joins them. */
    const joint = (x: number, y: number): number | undefined => {
      if (lanes[x].next.includes(y)) return -1;
      return lanes[x].next.find((c) => lanes[c].junction >= 0 && lanes[c].next[0] === y);
    };

    for (const r of osm.relations) {
      const t = r.tags;
      if (t?.type !== 'route' || t.route !== 'bus' || !t.ref) continue;
      routesSeen++;
      // The streets of the route in order, each driven from one of its points to another: stretches of lanes that follow on from each other.
      const members = r.members.filter((m) => m.type === 'way' && !/platform|stop/.test(m.role));
      const ways = members.map((m) => streetOf.get(m.ref));
      const runs: Approach[][] = [];
      let run: Approach[] = [], at: number | null = null;
      const cut = (why?: string): void => {
        if (run.length) { runs.push(run); if (why && DEBUG) console.log(`  route ${t.ref}: broken, ${why}`); }
        run = [];
      };
      for (let k = 0; k < ways.length; k++) {
        const s = ways[k], next = ways[k + 1];
        if (!s) {
          const w = osm.ways.get(members[k].ref);
          cut(w ? `way ${w.id} (${w.tags?.highway}${w.tags?.tunnel ? ', tunnel' : ''}, ${w.tags?.['name:en'] ?? w.tags?.name ?? 'no name'}) carries no traffic here` : undefined);
          at = null;
          continue;
        }
        const ids = s.nodeIds, last = ids.length - 1, closed = ids[0] === ids[last];
        const shared: number[] = [];
        if (next) ids.forEach((id, i) => { if (next.nodeIds.includes(id)) shared.push(i); });
        let ie = at === null ? -1 : ids.indexOf(at);
        if (at !== null && ie < 0) cut(`way ${s.id} does not start where the one before ended`);
        let ix: number;
        if (ie < 0) {
          // The first street of a stretch: it is driven towards the next one, from its far end.
          if (!shared.length) { at = null; continue; }
          ix = shared[shared.length - 1] === last ? last : shared[0];
          ie = ix === 0 ? last : 0;
        } else if (shared.length) {
          const ahead = shared.filter((i) => i !== ie);
          // Round a roundabout: out at the first exit that comes up. Otherwise the shared point farthest along.
          if (closed) ix = (ahead.find((i) => i > ie) ?? ahead[0] ?? ie);
          else ix = ahead.length ? ahead.reduce((b, i) => (Math.abs(i - ie) > Math.abs(b - ie) ? i : b)) : ie;
        } else ix = ie === last ? 0 : last;
        const parts: [number, number][] = closed && ix <= ie ? [[ie, last], [0, ix]] : [[ie, ix]];
        for (const [i, j] of parts) {
          if (i === j) continue;
          const forward = j > i, lo = Math.min(i, j), hi = Math.max(i, j);
          const secs = (sectionsOf.get(s) ?? []).filter((sec) => sec.i0 >= lo && sec.i1 <= hi).sort((p, q) => (forward ? p.i0 - q.i0 : q.i0 - p.i0));
          for (const sec of secs) {
            const ap = approaches.get(`${sec.id}${forward ? 'f' : 'b'}`);
            if (!ap) { cut(`way ${s.id} (${s.nameEn ?? s.cls}) has no lane going ${forward ? 'forward' : 'backward'}`); continue; }
            if (run.length && endNode(run[run.length - 1]) !== startNode(ap)) cut(`way ${s.id} is not joined to the stretch before`);
            run.push(ap);
          }
        }
        at = ids[ix];
        if (next && !shared.length) { cut(`way ${s.id} and way ${next.id} do not meet`); at = null; }
      }
      cut();

      // Where the route stops: the stop signs and platforms listed with it.
      const halts: Pt[] = [];
      for (const m of r.members) {
        if (m.type === 'node') {
          const n = osm.nodes.get(m.ref), p = osm.pos(m.ref);
          if (n && p && (/stop|platform/.test(m.role) || n.tags?.highway === 'bus_stop')) halts.push(p);
        } else if (m.type === 'way' && /platform/.test(m.role)) {
          const w = osm.ways.get(m.ref), line = w ? osm.line(w) : [];
          if (line.length) halts.push(line[Math.floor(line.length / 2)]);
        }
      }

      for (const aps of runs) {
        if (aps.reduce((d, ap) => d + ap.sec.len, 0) < 300) continue;
        // Which lane of each stretch: a bus lane where there is one, else the kerb lane, changing lane only where the
        // junctions already allow it. Where they do not, the bus gets a curve of its own, and those are kept few.
        const laneCost = (ap: Approach, i: number): number => (ap.bus[i] ? 0 : 0.25 + 0.1 * i);
        let cost = aps[0].lanes.map((_, i) => laneCost(aps[0], i));
        const back: number[][] = [];
        for (let k = 1; k < aps.length; k++) {
          const A = aps[k - 1], B = aps[k], joined = through.has(endNode(A));
          const nextCost: number[] = [], from: number[] = [];
          B.lanes.forEach((y, j) => {
            let best = Infinity, arg = 0;
            A.lanes.forEach((x, i) => {
              const step = joint(x, y) !== undefined ? 0 : joined ? Infinity : 1 + 0.05 * Math.abs(i - j);
              if (cost[i] + step < best) { best = cost[i] + step; arg = i; }
            });
            nextCost.push(best + laneCost(B, j));
            from.push(arg);
          });
          cost = nextCost;
          back.push(from);
        }
        let j = cost.indexOf(Math.min(...cost));
        if (!Number.isFinite(cost[j])) continue;
        const chosen: number[] = [];
        for (let k = aps.length - 1; k >= 0; k--) {
          chosen.unshift(aps[k].lanes[j]);
          if (k > 0) j = back[k - 1][j];
        }
        const list: number[] = [chosen[0]];
        for (let k = 1; k < chosen.length; k++) {
          const x = chosen[k - 1], y = chosen[k];
          let c = joint(x, y);
          if (c === undefined) {
            const d0 = endDirection(lanes[x].pts, false, 3), d1 = endDirection(lanes[y].pts, true, 3);
            const angle = Math.atan2(d0[0] * d1[1] - d0[1] * d1[0], d0[0] * d1[0] + d0[1] * d1[1]);
            const turn = Math.abs(angle) < 0.7 ? STRAIGHT : angle > 0 ? LEFT : RIGHT;
            c = connect(x, y, endNode(aps[k - 1]), turn, lanes[x].rank - 1 + (turn === LEFT ? 0 : 1), true);
            if (c >= 0) busCurves++;
          }
          if (c >= 0) list.push(c);
          list.push(y);
        }

        // Each stop is put on the route at the point nearest to it, taking the stops in the order the route lists them.
        const cum: number[] = [0];
        for (const i of list) cum.push(cum[cum.length - 1] + lengthOf(i));
        const stops: number[] = [];
        let cursor = 0, lastAt = -100;
        for (const h of halts) {
          let best: { q: number; s: number; d: number } | null = null;
          for (let q = cursor; q < list.length; q++) {
            if (best && cum[q] - cum[best.q] > 120) break;
            const l = lanes[list[q]];
            if (l.junction >= 0) continue;
            let run = 0;
            for (let i = 1; i < l.pts.length; i++) {
              const a = l.pts[i - 1], b = l.pts[i], ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey) || 1;
              const u = Math.max(0, Math.min(1, ((h[0] - a[0]) * ex + (h[1] - a[1]) * ey) / (len * len)));
              const d = Math.hypot(h[0] - a[0] - ex * u, h[1] - a[1] - ey * u);
              if (d < 30 && (!best || d < best.d)) best = { q, s: run + u * len, d };
              run += len;
            }
          }
          if (!best) continue;
          const len = lengthOf(list[best.q]), edge = Math.min(7, len / 2);
          const sAt = Math.max(edge, Math.min(len - edge, best.s)), along = cum[best.q] + sAt;
          cursor = best.q;
          // The sign and the platform of one stop are both listed: one halt serves them.
          if (along - lastAt < 40) continue;
          lastAt = along;
          stops.push(best.q, Math.round(sAt * 10));
        }

        const name = t['name:en'] ?? t.name ?? '', timed = /^(\d+):(\d+)/.exec(t.interval ?? t.headway ?? '');
        const mini = /^minibus/i.test(name) || t.colour === 'blue';
        routes.push({
          ref: t.ref, to: t['to:en'] ?? t.to ?? name.replace(/^.*→\s*/, ''), mini: mini ? 1 : 0,
          headway: timed ? Number(timed[1]) * 3600 + Number(timed[2]) * 60 : mini ? 720 : 600, lanes: list, stops,
        });
        for (const i of list) onRoute.add(i);
        routeKm += cum[cum.length - 1] / 1000;
        stopsPlaced += stops.length / 2;
      }
    }
  }

  // A lane that leads nowhere would strand its cars: such lanes are taken out, and then the ones that led only to
  // them. So are lanes that lead only into bus lanes. A lane like that which a bus route uses stays, for buses alone.
  const atEdge = (p: Pt): boolean => p[0] < X0 + 30 || p[0] > X1 - 30 || p[1] < Y0 + 30 || p[1] > Y1 - 30;
  let removed = 0;
  for (let changed = true; changed;) {
    changed = false;
    lanes.forEach((l, i) => {
      if (!l.alive) return;
      l.next = l.next.filter((n) => lanes[n].alive);
      if (atEdge(l.pts[l.pts.length - 1])) return;
      const stranded = l.next.length === 0 || (!l.bus && l.next.every((n) => lanes[n].bus));
      if (!stranded) return;
      if (onRoute.has(i)) {
        if (!l.bus) { l.bus = true; l.weight = 0; changed = true; }
      } else if (l.next.length === 0 || !l.bus) { l.alive = false; changed = true; removed++; }
    });
  }

  // Curves in the same junction that come within a car's width of each other cannot be driven at the same time.
  const byJunction = new Map<number, number[]>();
  lanes.forEach((l, i) => {
    if (!l.alive || l.junction < 0) return;
    let list = byJunction.get(l.junction);
    if (!list) byJunction.set(l.junction, (list = []));
    list.push(i);
  });
  const fine = new Map<number, Pt[]>();
  const sampled = (i: number): Pt[] => {
    let p = fine.get(i);
    if (!p) fine.set(i, (p = densify(lanes[i].pts, 0.8)));
    return p;
  };
  let conflicts = 0, crossed = 0;
  /** Notes that two lanes cannot be driven at the same time, if they come within a car's width of each other. */
  const meet = (x: number, y: number): boolean => {
    const a = lanes[x], b = lanes[y], pa = sampled(x), pb = sampled(y);
    // The last point on each that is within a car's width of the other.
    let lastA = -1, lastB = -1;
    for (let i = 0; i < pa.length; i++) for (let j = 0; j < pb.length; j++) if (dist(pa[i], pb[j]) < 1.7) { lastA = Math.max(lastA, i); lastB = Math.max(lastB, j); }
    if (lastA < 0) return false;
    const along = (p: Pt[], i: number): number => { let d = 0; for (let k = 1; k <= i; k++) d += dist(p[k], p[k - 1]); return d; };
    a.conflicts.push(y); a.conflictEnd.push(along(pa, lastA));
    b.conflicts.push(x); b.conflictEnd.push(along(pb, lastB));
    return true;
  };
  for (const list of byJunction.values()) {
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        // Two curves out of one lane part company; the cars on them were already in line.
        if (lanes[list[x]].from === lanes[list[y]].from) continue;
        if (meet(list[x], list[y])) conflicts++;
      }
    }
  }
  // Junctions that stand a few metres apart (the corners of a triangle of slip roads, the two sides of an avenue)
  // work as one big junction: the short lanes between them cross each other and the curves of the next junction
  // along. Those crossings are noted too, so a car takes the whole way through in one go or waits outside.
  const near: { i: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  lanes.forEach((l, i) => {
    if (!l.alive || (l.junction < 0 && arcOf(l.pts).at(-1)! >= SHORT_LANE)) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of l.pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    near.push({ i, x0: x0 - 1.7, y0: y0 - 1.7, x1, y1 });
  });
  near.sort((a, b) => a.x0 - b.x0);
  /** One leads into the other, straight on or over a lane too short to stand on. */
  const leads = (p: number, q: number): boolean => lanes[p].next.includes(q) ||
    lanes[p].next.some((m) => lanes[m].junction < 0 && lanes[m].next.includes(q) && arcOf(lanes[m].pts).at(-1)! < SHORT_LANE);
  for (let x = 0; x < near.length; x++) {
    const A = near[x], a = lanes[A.i];
    for (let y = x + 1; y < near.length && near[y].x0 <= A.x1; y++) {
      const B = near[y], b = lanes[B.i];
      if (B.y0 > A.y1 || A.y0 > B.y1) continue;
      // Curves of one junction were looked at above; lanes that follow one another are one way, not two.
      if (a.junction >= 0 && a.junction === b.junction) continue;
      if (leads(A.i, B.i) || leads(B.i, A.i)) continue;
      if (meet(A.i, B.i)) crossed++;
    }
  }
  // Renumber without the lanes taken out.
  const renumber = new Map<number, number>();
  const kept: Lane[] = [];
  lanes.forEach((l, i) => { if (l.alive) { renumber.set(i, kept.length); kept.push(l); } });
  for (const l of kept) {
    l.next = l.next.map((n) => renumber.get(n)!);
    l.conflictEnd = l.conflictEnd.filter((_, i) => renumber.has(l.conflicts[i]));
    l.conflicts = l.conflicts.filter((n) => renumber.has(n)).map((n) => renumber.get(n)!);
    l.from = renumber.get(l.from) ?? -1;
  }
  for (const r of routes) r.lanes = r.lanes.map((n) => renumber.get(n)!);
  const close = tooClose(kept), decks = close.filter((c) => c.deck).length;
  if (DEBUG) for (const c of close) console.log(`  lanes ${c.a} and ${c.b} ${c.against ? 'against each other' : 'the same way'}, within a car's width for ${c.length.toFixed(0)} m near (${c.at[0].toFixed(0)}, ${c.at[1].toFixed(0)})${c.deck ? ': a bridge over a road' : ''}`);
  let length = 0, tight = 0, busLength = 0;
  for (const l of kept) {
    if (l.junction >= 0) continue;
    const len = arcOf(l.pts).at(-1)!;
    length += len;
    if (l.tight) tight += len;
    if (l.bus) busLength += len;
  }
  report.push(`lanes: ${kept.filter((l) => l.junction < 0).length} along ${sections.length} stretches of street (${(length / 1000).toFixed(1)} km, ${(tight / 1000).toFixed(1)} km of it narrow), ` +
    `${joined} curves through ${byJunction.size} junctions, ${conflicts} pairs of curves that cross (and ${crossed} more pairs between junctions close together), ${removed} dead-end lanes left out, ` +
    `${traffic.length - layouts.size} streets too narrow for traffic`);
  report.push(`lanes too close: ${fans} pairs of streets that leave a point at a narrow angle had their lanes cut back to where they are clear of each other; ` +
    (close.length ? `${close.length} pairs of lanes still lie within a car's width of each other without being joined, ${decks} of them where a bridge crosses a road with no height between (NAV_DEBUG=1 lists them)` : 'no lanes are left lying on top of each other'));
  report.push(`buses: ${(busLength / 1000).toFixed(1)} km of bus lanes, ${routes.length} stretches of ${new Set(routes.map((r) => r.ref)).size} lines out of ${routesSeen} route directions on the map ` +
    `(${routeKm.toFixed(0)} km, ${stopsPlaced} halts), ${busCurves} turns added for buses alone`);
  return { lanes: kept, routes };
}

// ---------------------------------------------------------------- walkways
const SIDE = 0, PATH = 1, STEPS = 2, YARD = 3, CROSS = 4, LINK = 5;
/** People waiting to cross stand at least this far from the edge of the carriageway, m. */
const STAND_BACK = 0.6;
/** People on a walkway keep this far from the middle of a traffic lane, m: half a car and a step. */
const CAR_ROOM = 1.35;
/** How many people a street's sidewalks draw, against a main avenue. */
const FOOTFALL: Record<string, number> = { primary: 1, secondary: 1, trunk: 0.5, tertiary: 0.75, unclassified: 0.35, residential: 0.4, living_street: 0.3 };
/** A street no wider than this is crossed anywhere; a wider one only where the map has a crossing. */
const CROSS_ANYWHERE = 9.2;
const WALK_STEP = 6;

interface WalkLine {
  pts: Pt[];
  ids: (number | undefined)[];
  kind: number;
  room: number;
  weight: number;
  /** 0 not a crossing, 1 unmarked, 2 marked. */
  cross: number;
  /** Made here, not taken from the map: joined to whatever it touches. */
  gen: boolean;
  /** The street it runs beside, whose own carriageway does not cut it. */
  beside?: Street;
  /** For stairs and footbridges: the street that knows their height. */
  stairs?: Street;
}
interface Edge { a: number; b: number; line: number; kind: number; room: number; weight: number; cross: number; gen: boolean; stairs?: Street; dead?: boolean }
interface Chain { pts: Pt[]; z: number[]; a: number; b: number; kind: number; room: number; weight: number; cross: number; crossing: number; stairs?: Street }

function buildWalkways(o: NavInput, lanes: Lane[], report: string[]): { chains: Chain[]; nodes: number; crossings: { marked: number; lanes: number[]; reach: number[] }[] } {
  const { osm, streets, H } = o;
  const [X0, Y0, X1, Y1] = o.extent;
  const inside = (p: Pt): boolean => p[0] > X0 && p[0] < X1 && p[1] > Y0 && p[1] < Y1;
  const drives = streets.filter((s) => s.kind === 'drive' && !s.bridge);
  const carries = (s: Street): boolean => RANK[s.cls] !== undefined;
  // Carriageways with traffic, every carriageway, and every raised sidewalk.
  const roads = new Bands(), asphalt = new Bands(), paved = new Bands();
  for (const s of drives) {
    const line = offsetLine(s.pts, (s.halfL - s.halfR) / 2), half = (s.halfL + s.halfR) / 2;
    if (carries(s)) roads.add(line, half, s);
    asphalt.add(line, half, s);
    if (s.paveL > s.halfL + 0.01 || s.paveR > s.halfR + 0.01) paved.add(offsetLine(s.pts, (s.paveL - s.paveR) / 2), (s.paveL + s.paveR) / 2, s);
  }
  const mapped = new Bands();
  for (const s of streets) {
    if (s.kind !== 'sidewalk') continue;
    paved.add(s.pts, s.halfL, s);
    mapped.add(s.pts, 0, s);
  }
  // Points where the map says people cross, and whether cars give way there.
  const crossingNodes: { p: Pt; marked: boolean; id: number }[] = [];
  const crossingGrid = new Map<string, { p: Pt; marked: boolean; id: number }[]>();
  for (const n of osm.nodes.values()) {
    if (n.tags?.highway !== 'crossing') continue;
    const p = osm.pos(n.id);
    if (!p || !inside(p)) continue;
    const c = { p, marked: o.zebraNodes.has(n.id), id: n.id };
    crossingNodes.push(c);
    const k = `${Math.floor(p[0] / 16)},${Math.floor(p[1] / 16)}`;
    let list = crossingGrid.get(k);
    if (!list) crossingGrid.set(k, (list = []));
    list.push(c);
  }
  const crossingNear = (p: Pt, r: number): { marked: boolean } | null => {
    let best: { marked: boolean } | null = null, bestD = r;
    const cx = Math.floor(p[0] / 16), cy = Math.floor(p[1] / 16);
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
      for (const c of crossingGrid.get(`${x},${y}`) ?? []) {
        const d = dist(p, c.p);
        if (d < bestD) { bestD = d; best = c; }
      }
    }
    return best;
  };

  // ---- the lines people walk along, before they are cut and joined
  const raw: WalkLine[] = [];
  for (const s of streets) {
    if (!s.pts.some(inside)) continue;
    if (s.kind === 'drive') {
      if (s.bridge) continue;
      for (const side of [1, -1]) {
        const half = side > 0 ? s.halfL : s.halfR, w = (side > 0 ? s.paveL : s.paveR) - half;
        if (w < 1.05) continue;
        // Toward the buildings, clear of the trees and lamps that stand by the kerb.
        const out = Math.min(Math.max(w * 0.6, 0.6), w - 0.45);
        raw.push({
          pts: shifted(s.pts, side * (half + out)), ids: [], kind: SIDE, room: Math.max(0, Math.min(1.1, Math.min(out, w - out) - 0.35)),
          weight: FOOTFALL[s.cls] ?? 0.2, cross: 0, gen: true, beside: s,
        });
      }
      // Yard lanes and streets without sidewalks that carry no traffic are walked down the middle; not the short
      // links kept for buses.
      if (!s.noWalk && ((s.cls === 'service' && !busLanes(s).all) || s.cls === 'living_street' || (carries(s) && !layout(s)))) {
        raw.push({ pts: s.pts, ids: s.nodeIds, kind: YARD, room: Math.max(0.3, Math.min(1.2, Math.min(s.halfL, s.halfR) - 0.5)), weight: s.cls === 'service' ? 0.12 : 0.3, cross: 0, gen: false, beside: s });
      }
    } else if (s.kind === 'sidewalk') raw.push({ pts: s.pts, ids: s.nodeIds, kind: SIDE, room: 0.8, weight: 0.85, cross: 0, gen: false });
    else if (s.noWalk) continue;
    else if (s.kind === 'steps') raw.push({ pts: s.pts, ids: s.nodeIds, kind: STEPS, room: Math.max(0.2, Math.min(0.8, s.halfL - 0.45)), weight: 0.35, cross: 0, gen: false, stairs: s });
    else raw.push({ pts: s.pts, ids: s.nodeIds, kind: PATH, room: Math.max(0.1, Math.min(1.2, s.halfL - 0.4)), weight: s.dirt ? 0.05 : s.cls === 'pedestrian' ? 1 : 0.45, cross: 0, gen: false });
  }
  // Crossings the map draws as lines of their own.
  const onFootbridge = (e: Edge): boolean => e.stairs?.bridge === true;
  const onCrossingWay = new Set<number>();
  const lines: WalkLine[] = [];
  // A footbridge is not cut where it passes over a road; it meets other walkways only at the points it shares with them.
  for (const s of o.footbridges ?? []) {
    if (s.noWalk) continue;
    const steps = s.kind === 'steps';
    lines.push({ pts: s.pts, ids: s.nodeIds, kind: steps ? STEPS : PATH, room: Math.max(0.2, Math.min(1.4, s.halfL - 0.5)), weight: steps ? 0.35 : 1, cross: 0, gen: false, stairs: s });
  }
  for (const w of osm.ways.values()) {
    const t = w.tags;
    if (t?.highway !== 'footway' || t.footway !== 'crossing') continue;
    const ids: number[] = [], pts: Pt[] = [];
    for (const id of w.nodes) {
      const p = osm.pos(id);
      if (p) { ids.push(id); pts.push(p); }
    }
    if (pts.length < 2 || !pts.some(inside)) continue;
    for (const id of ids) onCrossingWay.add(id);
    const unmarked = t.crossing === 'unmarked' || t.crossing === 'informal' || t.crossing === 'no' || t['crossing:markings'] === 'no';
    lines.push({ pts, ids, kind: CROSS, room: 0.9, weight: 0.5, cross: unmarked ? 1 : 2, gen: false });
  }
  // Crossings the map marks only as a point on the street: a line straight across, reaching the sidewalk on both sides.
  for (const s of drives) {
    if (!carries(s)) continue;
    s.nodeIds.forEach((id, i) => {
      const tags = osm.nodes.get(id)?.tags;
      if (tags?.highway !== 'crossing' || onCrossingWay.has(id) || !inside(s.pts[i])) return;
      const a = s.pts[Math.max(0, i - 1)], b = s.pts[Math.min(s.pts.length - 1, i + 1)], l = dist(a, b);
      if (l < 0.01) return;
      const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, p = s.pts[i];
      // Each end stops on the line people walk along that side, or at the kerb where there is no sidewalk.
      const reach = (half: number, pave: number): number => half + (pave - half >= 1.05 ? Math.min(Math.max((pave - half) * 0.6, 0.6), pave - half - 0.45) : 0);
      const L = reach(s.halfL, s.paveL), R = reach(s.halfR, s.paveR);
      lines.push({
        pts: [[p[0] - nx * R, p[1] - ny * R], [p[0] + nx * L, p[1] + ny * L]], ids: [], kind: CROSS, room: 0.9, weight: 0.5,
        cross: o.zebraNodes.has(id) ? 2 : 1, gen: true,
      });
    });
  }

  const laneGrid = new SegmentGrid<{ lane: number; at: number }>();
  const laneLength: number[] = [];
  lanes.forEach((l, i) => {
    const arc = arcOf(l.pts);
    laneLength.push(arc[arc.length - 1]);
    for (let k = 1; k < l.pts.length; k++) laneGrid.add(l.pts[k - 1], l.pts[k], { lane: i, at: arc[k - 1] });
  });
  /** How far a point is from the middle of the nearest traffic lane (9 when none is near). */
  const laneGap = (p: Pt): number => {
    let best = 9;
    for (const hit of laneGrid.near(p, p, 4)) {
      const ex = hit.b[0] - hit.a[0], ey = hit.b[1] - hit.a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - hit.a[0]) * ex + (p[1] - hit.a[1]) * ey) / (ex * ex + ey * ey || 1)));
      best = Math.min(best, Math.hypot(p[0] - hit.a[0] - ex * t, p[1] - hit.a[1] - ey * t));
    }
    return best;
  };
  // ---- cutting: a walkway stops at the edge of a carriageway unless people may cross there
  let dropped = 0;
  for (const line of raw) {
    // A sidewalk worked out from the street's width repeats one the map already draws: that part is left to the map's line.
    const covered = (p: Pt): boolean => line.gen && (mapped.at(p[0], p[1])?.gap ?? 9) < 2.6;
    const arc = arcOf(line.pts), total = arc[arc.length - 1];
    if (total < 0.5) continue;
    const n = Math.max(1, Math.ceil(total / 1.5));
    // 0 open ground, 1 on a carriageway, 2 covered by a mapped sidewalk.
    const state: number[] = [], owner: (Street | null)[] = [];
    for (let i = 0; i <= n; i++) {
      const p = pointAt(line.pts, arc, (total * i) / n);
      const road = roads.at(p[0], p[1], line.beside);
      const on = road !== null && road.gap < -0.15;
      state.push(covered(p) ? 2 : on ? 1 : 0);
      owner.push(on ? road!.owner : null);
    }
    // A sample or two on the road at a bend is not a crossing.
    for (let i = 0; i <= n;) {
      let j = i;
      while (j < n && state[j + 1] === state[i]) j++;
      if (state[i] === 1 && (j - i) * (total / n) < 1 && (i > 0 || j < n)) for (let k = i; k <= j; k++) state[k] = i > 0 ? state[i - 1] : state[j + 1];
      i = j + 1;
    }
    // Where one run ends and the next begins: between two samples, and where one of them is on a road, at the
    // road's edge, found by halving. Walkways stop a short step back from the edge, so nobody waits in the road.
    const onRoad = (d: number): boolean => {
      const p = pointAt(line.pts, arc, d), road = roads.at(p[0], p[1], line.beside);
      return road !== null && road.gap < -0.15;
    };
    const edge = (i: number): number => {
      let lo = (total * i) / n, hi = (total * (i + 1)) / n;
      if ((state[i] === 1) === (state[i + 1] === 1)) return (lo + hi) / 2;
      const loOn = state[i] === 1;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) / 2;
        if (onRoad(mid) === loOn) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    };
    const cut = (i: number): number => {
      if ((state[i] === 1) === (state[i + 1] === 1)) return edge(i);
      const loOn = state[i] === 1;
      // Back from the edge until there is room to stand clear of it: further along a walkway that meets the road at a slant.
      const out = loOn ? 1 : -1;
      let d = edge(i) + out * 0.45;
      for (let k = 0; k < 60 && d > 0 && d < total; k++, d += out * 0.15) {
        const p = pointAt(line.pts, arc, d), road = roads.at(p[0], p[1], line.beside);
        // Clear of the cars too: on a narrow street they drive right along the edge.
        if ((!road || road.gap >= STAND_BACK) && laneGap(p) >= CAR_ROOM + 0.15) break;
      }
      return Math.max(0, Math.min(total, d));
    };
    for (let i = 0; i <= n;) {
      let j = i;
      while (j < n && state[j + 1] === state[i]) j++;
      const kind = state[i];
      if (kind !== 2) {
        const from = i === 0 ? 0 : cut(i - 1), to = j === n ? total : cut(j);
        if (to - from < 0.3) { i = j + 1; continue; }
        let cross = 0;
        if (kind === 1) {
          const street = owner[Math.floor((i + j) / 2)] ?? owner[i]!;
          const width = street.halfL + street.halfR;
          const mid = pointAt(line.pts, arc, (from + to) / 2);
          const marked = crossingNear(mid, Math.max(5, width / 2 + 1));
          // How far it is over the road itself, whatever the room left at each end for standing.
          const over = (j === n ? total : edge(j)) - (i === 0 ? 0 : edge(i - 1));
          if (over <= width * 1.6 + 2.1 && (width <= CROSS_ANYWHERE || marked)) cross = marked?.marked ? 2 : 1;
          else { dropped++; i = j + 1; continue; }
        }
        const pts = slice(line.pts, arc, from, to);
        // Points the map shares between lines keep their identity, so the lines stay joined.
        const ids = pts.map((p) => {
          const k = line.pts.findIndex((q) => q[0] === p[0] && q[1] === p[1]);
          return k >= 0 ? line.ids[k] : undefined;
        });
        lines.push({ ...line, pts, ids, cross, kind: cross ? CROSS : line.kind, room: cross ? Math.max(line.room, 0.6) : line.room });
      }
      i = j + 1;
    }
  }

  // ---- joining: one node for every shared point, every place two lines cross, and every loose end near another line
  const nodeAt: Pt[] = [];
  const nodeKey = new Map<string, number>();
  const parent: number[] = [];
  const find = (n: number): number => { while (parent[n] !== n) n = parent[n] = parent[parent[n]]; return n; };
  const newNode = (p: Pt, key?: string): number => {
    if (key !== undefined) {
      const had = nodeKey.get(key);
      if (had !== undefined) return had;
      nodeKey.set(key, nodeAt.length);
    }
    nodeAt.push(p);
    parent.push(nodeAt.length - 1);
    return nodeAt.length - 1;
  };
  let edges: Edge[] = [];
  lines.forEach((line, li) => {
    const nodes = line.pts.map((p, i) => newNode(p, line.ids[i] !== undefined ? `o${line.ids[i]}` : `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`));
    for (let i = 1; i < nodes.length; i++) {
      if (nodes[i] !== nodes[i - 1]) edges.push({ a: nodes[i - 1], b: nodes[i], line: li, kind: line.kind, room: line.room, weight: line.weight, cross: line.cross, gen: line.gen, stairs: line.stairs });
    }
  });

  /** Cuts edges at the given points: each split is a share of the way along and the node that goes there. */
  const applySplits = (splits: Map<number, { t: number; node: number }[]>): void => {
    const out: Edge[] = [];
    edges.forEach((e, i) => {
      const list = splits.get(i);
      if (!list) { out.push(e); return; }
      list.sort((x, y) => x.t - y.t);
      let from = e.a;
      for (const s of [...list, { t: 1, node: e.b }]) {
        if (find(s.node) !== find(from)) out.push({ ...e, a: from, b: s.node });
        from = s.node;
      }
    });
    edges = out;
  };
  const addSplit = (splits: Map<number, { t: number; node: number }[]>, edge: number, t: number, node: number): void => {
    let list = splits.get(edge);
    if (!list) splits.set(edge, (list = []));
    list.push({ t, node });
  };

  {
    const grid = new SegmentGrid<number>();
    edges.forEach((e, i) => grid.add(nodeAt[e.a], nodeAt[e.b], i));
    const splits = new Map<number, { t: number; node: number }[]>();
    const done = new Set<string>();
    edges.forEach((e, i) => {
      if (!e.gen) return;
      const a = nodeAt[e.a], b = nodeAt[e.b];
      for (const hit of grid.near(a, b)) {
        const j = hit.item, f = edges[j];
        if (j === i || f.line === e.line || (f.gen && j < i) || onFootbridge(f)) continue;
        const key = `${i},${j}`;
        if (done.has(key)) continue;
        done.add(key);
        if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
        const x = crossing(a, b, hit.a, hit.b);
        if (!x) continue;
        const [t, u] = x, END = 0.02;
        // At the very end of an edge the node already there is used.
        const mine = t < END ? e.a : t > 1 - END ? e.b : -1, theirs = u < END ? f.a : u > 1 - END ? f.b : -1;
        if (mine >= 0 && theirs >= 0) { parent[find(mine)] = find(theirs); continue; }
        const node = mine >= 0 ? mine : theirs >= 0 ? theirs : newNode([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        if (mine < 0) addSplit(splits, i, t, node);
        if (theirs < 0) addSplit(splits, j, u, node);
      }
    });
    applySplits(splits);
  }
  const settle = (): void => {
    for (const e of edges) { e.a = find(e.a); e.b = find(e.b); }
    edges = edges.filter((e) => e.a !== e.b && !e.dead);
  };
  settle();
  const degrees = (): Map<number, Edge[]> => {
    const at = new Map<number, Edge[]>();
    for (const e of edges) {
      for (const n of [e.a, e.b]) {
        let list = at.get(n);
        if (!list) at.set(n, (list = []));
        list.push(e);
      }
    }
    return at;
  };

  // Loose ends of a crossing where a street carries on across a junction: the two halves are joined in the middle.
  let links = 0;
  {
    const at = degrees();
    const loose = [...at].filter(([, list]) => list.length === 1 && list[0].cross > 0 && list[0].gen).map(([n, [e]]) => {
      const other = nodeAt[e.a === n ? e.b : e.a], p = nodeAt[n], l = dist(p, other) || 1;
      return { n, e, dir: [(p[0] - other[0]) / l, (p[1] - other[1]) / l] as Pt, used: false };
    });
    for (const x of loose) {
      if (x.used) continue;
      let best: (typeof loose)[number] | null = null, bestD = 4.5;
      for (const y of loose) {
        if (y === x || y.used || y.e.line === x.e.line) continue;
        const d = dist(nodeAt[x.n], nodeAt[y.n]);
        // The two must be walking toward each other.
        if (d < bestD && x.dir[0] * y.dir[0] + x.dir[1] * y.dir[1] < -0.5) { best = y; bestD = d; }
      }
      if (!best) continue;
      x.used = best.used = true;
      edges.push({ ...x.e, a: x.n, b: best.n, cross: Math.max(x.e.cross, best.e.cross), line: -1 });
      links++;
    }
    settle();
  }

  // What is left of a crossing that reaches nothing on the far side is taken away, back to the kerb.
  const prune = (): void => {
    for (let changed = true; changed;) {
      changed = false;
      const at = degrees();
      for (const [, list] of at) {
        if (list.length === 1 && !list[0].dead && (list[0].cross > 0 || list[0].kind === LINK)) { list[0].dead = true; changed = true; }
      }
      if (changed) settle();
    }
  };

  // Loose ends on open ground are joined to the nearest walkway within a few steps.
  {
    const at = degrees();
    const grid = new SegmentGrid<number>();
    edges.forEach((e, i) => { if (e.cross === 0 && !onFootbridge(e)) grid.add(nodeAt[e.a], nodeAt[e.b], i); });
    const splits = new Map<number, { t: number; node: number }[]>();
    const add: Edge[] = [];
    for (const [n, list] of at) {
      if (list.length !== 1) continue;
      const e = list[0], p = nodeAt[n];
      // The end of a crossing is joined only if it has reached the far kerb.
      if (e.cross > 0 && (roads.at(p[0], p[1])?.gap ?? 1) < -0.15) continue;
      let best: { j: number; t: number; d: number; q: Pt } | null = null;
      for (const hit of grid.near(p, p, 4)) {
        const f = edges[hit.item];
        if (f === e || (f.line === e.line && f.line >= 0) || f.a === n || f.b === n) continue;
        const ex = hit.b[0] - hit.a[0], ey = hit.b[1] - hit.a[1];
        const t = Math.max(0, Math.min(1, ((p[0] - hit.a[0]) * ex + (p[1] - hit.a[1]) * ey) / (ex * ex + ey * ey || 1)));
        const q: Pt = [hit.a[0] + ex * t, hit.a[1] + ey * t], d = dist(p, q);
        if (d < 4 && (!best || d < best.d)) best = { j: hit.item, t, d, q };
      }
      if (!best) continue;
      // Not across a carriageway.
      const mid = roads.at((p[0] + best.q[0]) / 2, (p[1] + best.q[1]) / 2);
      if (mid && mid.gap < -0.3) continue;
      const f = edges[best.j], len = dist(nodeAt[f.a], nodeAt[f.b]);
      let node: number;
      if (best.t * len < 0.6) node = f.a;
      else if ((1 - best.t) * len < 0.6) node = f.b;
      else { node = newNode(best.q); addSplit(splits, best.j, best.t, node); }
      if (best.d < 0.05) parent[find(n)] = find(node);
      else add.push({ a: n, b: node, line: -1, kind: LINK, room: 0.2, weight: Math.min(e.weight, f.weight), cross: 0, gen: true });
      links++;
    }
    applySplits(splits);
    edges.push(...add);
    settle();
  }
  prune();

  // ---- chains: runs of edges between the points where a walker has a choice
  const makeChains = (): { a: number; b: number; nodes: number[]; e: Edge }[] => {
    const at = degrees();
    // A crossing is one stretch from kerb to kerb, however many pieces it was put together from: nobody should have a reason to stop half way.
    const same = (x: Edge, y: Edge): boolean => (x.cross > 0 && y.cross > 0) || (x.kind === y.kind && x.cross === y.cross && Math.abs(x.room - y.room) < 0.25 && x.weight === y.weight && x.stairs === y.stairs);
    const isEnd = (n: number): boolean => { const l = at.get(n)!; return l.length !== 2 || !same(l[0], l[1]); };
    const seen = new Set<Edge>();
    const out: { a: number; b: number; nodes: number[]; e: Edge }[] = [];
    const walk = (start: number, first: Edge): void => {
      const nodes = [start];
      let e = first, n = start, cross = first.cross;
      for (;;) {
        seen.add(e);
        cross = Math.max(cross, e.cross);
        n = e.a === n ? e.b : e.a;
        nodes.push(n);
        if (isEnd(n) || n === start) break;
        const l = at.get(n)!;
        e = l[0] === e ? l[1] : l[0];
        if (seen.has(e)) break;
      }
      // A crossing made of marked and unmarked pieces counts as marked.
      out.push({ a: start, b: n, nodes, e: first.cross > 0 && cross > first.cross ? { ...first, cross } : first });
    };
    for (const [n, list] of at) if (isEnd(n)) for (const e of list) if (!seen.has(e)) walk(n, e);
    // Closed loops with no choice anywhere on them.
    for (const e of edges) if (!seen.has(e)) walk(e.a, e);
    return out;
  };
  // Stubs too short to be worth a walk, then islands too small to be worth a walker.
  for (let pass = 0; pass < 4; pass++) {
    const at = degrees();
    let cut = 0;
    for (const c of makeChains()) {
      let len = 0;
      for (let i = 1; i < c.nodes.length; i++) len += dist(nodeAt[c.nodes[i]], nodeAt[c.nodes[i - 1]]);
      const loose = at.get(c.a)!.length === 1 || at.get(c.b)!.length === 1;
      if (!loose || len >= 3.5) continue;
      for (let i = 1; i < c.nodes.length; i++) {
        for (const e of at.get(c.nodes[i])!) if ((e.a === c.nodes[i - 1] && e.b === c.nodes[i]) || (e.b === c.nodes[i - 1] && e.a === c.nodes[i])) e.dead = true;
      }
      cut++;
    }
    if (!cut) break;
    settle();
    prune();
  }
  {
    const at = degrees();
    const island = new Map<number, number>();
    const size: number[] = [];
    for (const start of at.keys()) {
      if (island.has(start)) continue;
      const id = size.length, stack = [start];
      let len = 0;
      island.set(start, id);
      while (stack.length) {
        const n = stack.pop()!;
        for (const e of at.get(n)!) {
          const m = e.a === n ? e.b : e.a;
          len += dist(nodeAt[n], nodeAt[m]) / 2;
          if (!island.has(m)) { island.set(m, id); stack.push(m); }
        }
      }
      size.push(len);
    }
    for (const e of edges) if (size[island.get(e.a)!] < 80) e.dead = true;
    settle();
  }

  // ---- heights, and which lanes each crossing goes over
  const walkHeight = (p: Pt): number => {
    const pave = paved.at(p[0], p[1]), road = asphalt.at(p[0], p[1]);
    return H(p[0], p[1]) + (pave && pave.gap < 0 && (!road || road.gap > 0.05) ? o.curb : 0);
  };
  const stairHeight = (s: Street, p: Pt): number => {
    let best = Infinity, z = 0;
    for (let i = 1; i < s.line.length; i++) {
      const a = s.line[i - 1], b = s.line[i], ex = b[0] - a[0], ey = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      const d = Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t);
      if (d < best) { best = d; z = s.z[i - 1] + (s.z[i] - s.z[i - 1]) * t; }
    }
    return z + (s.kind === 'steps' ? 0.08 : 0);
  };
  const dense = new Map<number, number>();
  const chains: Chain[] = [], crossings: { marked: number; lanes: number[]; reach: number[] }[] = [];
  const lengthBy = [0, 0, 0, 0, 0, 0];
  const made = makeChains();
  // A few metres of walkway that lead nowhere but out among the cars (the tail of a sidewalk in the mouth of a
  // side street) are left out.
  const spanOf = (c: (typeof made)[number]): number => arcOf(c.nodes.map((n) => nodeAt[n])).at(-1)!;
  const meet = new Map<number, (typeof made)[number][]>();
  for (const c of made) for (const n of c.a === c.b ? [c.a] : [c.a, c.b]) meet.set(n, [...(meet.get(n) ?? []), c]);
  const tail = (c: (typeof made)[number]): boolean => c.e.cross === 0 && spanOf(c) < 4;
  const stray = new Set<(typeof made)[number]>();
  let strays = 0;
  for (const [n, list] of meet) {
    if (laneGap(nodeAt[n]) >= 1.2 || !list.every((c) => tail(c) && (c.a === list[0].a || c.a === list[0].b) && (c.b === list[0].a || c.b === list[0].b))) continue;
    for (const c of list) stray.add(c);
    strays++;
  }
  for (const c of made) {
    if (stray.has(c)) continue;
    const pts = densify(c.nodes.map((n) => nodeAt[n]), WALK_STEP);
    const id = (n: number): number => {
      let d = dense.get(n);
      if (d === undefined) dense.set(n, (d = dense.size));
      return d;
    };
    let crossingId = -1;
    if (c.e.cross > 0) {
      const over = new Map<number, number>();
      for (let i = 1; i < pts.length; i++) {
        for (const hit of laneGrid.near(pts[i - 1], pts[i])) {
          const x = crossing(pts[i - 1], pts[i], hit.a, hit.b);
          if (x) over.set(hit.item.lane, hit.item.at + x[1] * dist(hit.a, hit.b));
        }
      }
      // A crossing that goes over at a slant, or along the lane for a few steps, is in a car's way from before the
      // place where it meets the middle of the lane until after it: from where a car would first brush somebody
      // on it (where cars stop) to where it would last. The same for a lane it only comes right up to.
      const last = new Map(over);
      for (const p of pts) {
        for (const hit of laneGrid.near(p, p, 2)) {
          const ex = hit.b[0] - hit.a[0], ey = hit.b[1] - hit.a[1], l = Math.hypot(ex, ey) || 1;
          const t = Math.max(0, Math.min(1, ((p[0] - hit.a[0]) * ex + (p[1] - hit.a[1]) * ey) / (l * l)));
          const at = hit.item.at + t * l, lane = hit.item.lane;
          // Beside the lane, not off the end of it.
          if (at < 0.05 || at > laneLength[lane] - 0.05 || Math.hypot(p[0] - hit.a[0] - ex * t, p[1] - hit.a[1] - ey * t) >= 1.2) continue;
          over.set(lane, Math.min(over.get(lane) ?? Infinity, at));
          last.set(lane, Math.max(last.get(lane) ?? -Infinity, at));
        }
      }
      if (over.size) {
        crossingId = crossings.length;
        crossings.push({
          marked: c.e.cross === 2 ? 1 : 0, lanes: [...over].flatMap(([lane, at]) => [lane, Math.round(at * 10)]),
          reach: [...over].map(([lane, at]) => Math.round((last.get(lane)! - at) * 10)),
        });
      }
    }
    const stairs = c.e.stairs;
    // Beside a traffic lane the walkway is no wider than leaves a car room to pass.
    let room = c.e.room;
    if (c.e.cross === 0 && !onFootbridge(c.e)) for (const p of pts) room = Math.min(room, Math.max(0.1, laneGap(p) - CAR_ROOM));
    chains.push({
      pts, z: pts.map((p) => (stairs ? stairHeight(stairs, p) : walkHeight(p))), a: id(c.a), b: id(c.b), kind: c.e.kind, room, weight: c.e.weight,
      cross: c.e.cross, crossing: crossingId, stairs,
    });
    lengthBy[c.e.kind] += arcOf(pts).at(-1)!;
  }
  const km = (v: number): string => (v / 1000).toFixed(1);
  report.push(`walkways: ${chains.length} stretches between ${dense.size} corners: sidewalks ${km(lengthBy[SIDE])} km, paths ${km(lengthBy[PATH])} km, stairs ${km(lengthBy[STEPS])} km, ` +
    `yard lanes ${km(lengthBy[YARD])} km, crossings ${km(lengthBy[CROSS])} km; ${crossings.length} crossings over traffic (${crossings.filter((c) => c.marked).length} marked), ` +
    `${links} loose ends joined, ${dropped} places where a walkway stops at a wide street, ${strays} tails left out that ended among the cars, ${crossingNodes.length} crossing points on the map`);
  return { chains, nodes: dense.size, crossings };
}

// ---------------------------------------------------------------- the file
export function buildNav(o: NavInput): Nav {
  const report: string[] = [];
  const { lanes, routes } = buildLanes(o, report);
  const walk = buildWalkways(o, lanes, report);
  const r = (v: number, k: number): number => Math.round(v * k);
  const [X0, Y0, X1, Y1] = o.extent;
  const edge = (p: Pt): boolean => p[0] < X0 + 30 || p[0] > X1 - 30 || p[1] < Y0 + 30 || p[1] > Y1 - 30;

  const points: number[] = [];
  const first = (lines: { pts: Pt[]; z: number[] }[]): number[] => {
    const out: number[] = [];
    let n = 0;
    for (const l of lines) {
      out.push(n);
      l.pts.forEach((p, i) => points.push(p[0], p[1], l.z[i]));
      n += l.pts.length;
    }
    out.push(n);
    return out;
  };
  // Traffic lights (step 7.5): where the map has signals, and how they are taken to run.
  const signalNodes: Pt[] = [], signalCrossings: Pt[] = [];
  for (const n of o.osm.nodes.values()) {
    const t = n.tags;
    if (!t || (t.highway !== 'traffic_signals' && !(t.highway === 'crossing' && (t.crossing === 'traffic_signals' || t['crossing:signals'] === 'yes')))) continue;
    const p = o.osm.pos(n.id);
    if (!p || p[0] < X0 || p[0] > X1 || p[1] < Y0 || p[1] > Y1) continue;
    (t.highway === 'traffic_signals' ? signalNodes : signalCrossings).push(p);
  }
  const { file: signals, paint } = buildSignals({ lanes, crossings: walk.crossings, signalNodes, crossingNodes: signalCrossings, H: o.H }, report);
  const laneFirst = first(lanes), lanePoints = points.length / 3;
  const pathFirst = first(walk.chains), walkPoints = points.length / 3 - lanePoints;
  const file: NavFile = {
    lanePoints, walkPoints,
    lanes: {
      first: laneFirst, speed: lanes.map((l) => r(l.speed, 10)), rank: lanes.map((l) => l.rank), weight: lanes.map((l) => r(l.weight, 100)),
      junction: lanes.map((l) => l.junction), turn: lanes.map((l) => l.turn), tight: lanes.map((l) => (l.tight ? 1 : 0)), bus: lanes.map((l) => (l.bus ? 1 : 0)),
      exit: lanes.flatMap((l, i) => (l.next.length === 0 && edge(l.pts[l.pts.length - 1]) ? [i] : [])),
      next: lanes.map((l) => l.next), conflicts: lanes.map((l) => l.conflicts), conflictEnd: lanes.map((l) => l.conflictEnd.map((v) => r(v, 10))),
    },
    crossings: { marked: walk.crossings.map((c) => c.marked), lanes: walk.crossings.map((c) => c.lanes), reach: walk.crossings.map((c) => c.reach) },
    paths: {
      first: pathFirst, a: walk.chains.map((c) => c.a), b: walk.chains.map((c) => c.b), kind: walk.chains.map((c) => c.kind),
      room: walk.chains.map((c) => r(c.room, 10)), weight: walk.chains.map((c) => r(c.weight, 100)), crossing: walk.chains.map((c) => c.crossing),
    },
    walkNodes: walk.nodes,
    routes,
    signals,
    stops: o.stops.flatMap((s) => [r(s.x, 100) / 100, r(s.y, 100) / 100, r(o.H(s.x, s.y) + o.curb, 100) / 100, r(s.heading, 1000) / 1000]),
  };
  return {
    file, points: Float32Array.from(points), report, lanes: lanes.map((l) => l.pts),
    stopLines: paint.stopLines, busLanes: lanes.filter((l) => l.bus && l.junction < 0).map((l) => l.pts),
  };
}
