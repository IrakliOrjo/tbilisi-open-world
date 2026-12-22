// Steps 1.3–1.4 geometry that is built along street lines rather than from
// regions: stairs, painted markings, zebra crossings and bridge decks.
import type { Pt } from '../../src/shared/geom.ts';
import type { Mesh, P3 } from './mesh.ts';
import { busLanes } from './nav.ts';
import { LANE_WIDTH, eachWay, offsetLine } from './streets.ts';
import type { Street } from './streets.ts';

type Height = (x: number, y: number) => number;
const UP: [number, number, number] = [0, 1, 0];

/** A polyline with a lookup by distance along it. */
class Path {
  readonly arc: number[] = [0];
  readonly pts: Pt[];
  constructor(pts: Pt[]) {
    this.pts = pts;
    for (let i = 1; i < pts.length; i++) this.arc.push(this.arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  get length(): number {
    return this.arc[this.arc.length - 1];
  }
  /** Segment index and position within it for a distance along the line. */
  locate(a: number): [number, number] {
    const arc = this.arc;
    let lo = 0, hi = arc.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arc[mid] <= a) lo = mid;
      else hi = mid - 1;
    }
    const span = arc[lo + 1] - arc[lo];
    return [lo, span > 1e-9 ? Math.min(1, Math.max(0, (a - arc[lo]) / span)) : 0];
  }
}
const lerpPt = (line: Pt[], i: number, t: number): Pt => [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];

/** The outline of a stair run, used to cut it out of the ground. */
export function stepsOutline(s: Street): Pt[] {
  return [...offsetLine(s.line, s.halfL), ...offsetLine(s.line, -s.halfR).reverse()];
}

/** Visible treads and risers, plus a smooth ramp for the physics. */
export function buildSteps(s: Street, visual: Mesh, ramp: Mesh, ground?: Height): void {
  const path = new Path(s.line), z = s.z, len = path.length;
  if (len < 0.5) return;
  const L = offsetLine(s.line, s.halfL), R = offsetLine(s.line, -s.halfR);
  const at = (a: number): { l: Pt; r: Pt; z: number } => {
    const [i, t] = path.locate(a);
    return { l: lerpPt(L, i, t), r: lerpPt(R, i, t), z: z[i] + (z[i + 1] - z[i]) * t };
  };
  // Tread edges: one wherever the path has climbed another riser's height, so
  // every riser is the same and level stretches become landings.
  let climb = 0;
  for (let i = 1; i < z.length; i++) climb += Math.abs(z[i] - z[i - 1]);
  const riser = climb / Math.max(1, Math.round(climb / 0.16));
  const edges: number[] = [0];
  let acc = 0, next = riser;
  for (let i = 1; i < z.length && riser > 0.01; i++) {
    const dz = Math.abs(z[i] - z[i - 1]), seg = path.arc[i] - path.arc[i - 1];
    while (acc + dz >= next - 1e-9 && dz > 0) {
      const a = path.arc[i - 1] + (seg * (next - acc)) / dz;
      // Very steep stretches would give treads too short to stand on: skip an edge there.
      if (a - edges[edges.length - 1] >= 0.24 && len - a >= 0.24) edges.push(a);
      next += riser;
    }
    acc += dz;
  }
  edges.push(len);

  let prev = at(0), prevLevel: number | null = null;
  for (let k = 1; k < edges.length; k++) {
    const next = at(edges[k]), level = Math.max(prev.z, next.z);
    let dx = (next.l[0] + next.r[0] - prev.l[0] - prev.r[0]) / 2, dy = (next.l[1] + next.r[1] - prev.l[1] - prev.r[1]) / 2;
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    const back: [number, number, number] = [-dx, 0, dy], fwd: [number, number, number] = [dx, 0, -dy];
    visual.quad([...prev.l, level], [...prev.r, level], [...next.r, level], [...next.l, level], UP);
    // Riser at the near edge of this tread.
    const from = prevLevel ?? prev.z;
    if (Math.abs(level - from) > 0.005) {
      const lo = Math.min(from, level), hi = Math.max(from, level);
      visual.quad([...prev.l, lo], [...prev.r, lo], [...prev.r, hi], [...prev.l, hi], level > from ? back : fwd);
    }
    if (k === edges.length - 1 && level > next.z + 0.005) {
      visual.quad([...next.l, next.z], [...next.r, next.z], [...next.r, level], [...next.l, level], fwd);
    }
    // Side faces, down into the ground.
    const base = Math.min(prev.z, next.z) - 0.4;
    visual.quad([...prev.l, base], [...next.l, base], [...next.l, level], [...prev.l, level], [-dy, 0, -dx]);
    visual.quad([...prev.r, base], [...next.r, base], [...next.r, level], [...prev.r, level], [dy, 0, dx]);
    // Where the stair is cut into a bank, a stone cheek closes the gap between the tread and the ground above it.
    if (ground) {
      for (const [a, b, n] of [[prev.l, next.l, [dy, 0, dx]], [prev.r, next.r, [-dy, 0, -dx]]] as [Pt, Pt, [number, number, number]][]) {
        const ha = Math.max(level, ground(a[0], a[1])), hb = Math.max(level, ground(b[0], b[1]));
        if (ha > level + 0.03 || hb > level + 0.03) visual.quad([...a, level], [...b, level], [...b, hb + 0.02], [...a, ha + 0.02], n);
      }
    }
    prev = next;
    prevLevel = level;
  }
  const lift = Math.min(0.08, riser / 2);
  for (let i = 1; i < s.line.length; i++) {
    ramp.quad([...L[i - 1], z[i - 1] + lift], [...R[i - 1], z[i - 1] + lift], [...R[i], z[i] + lift], [...L[i], z[i] + lift], UP);
  }
}

/** A painted strip lying on the road between two distances along a street, at a sideways offset. */
function paint(mesh: Mesh, path: Path, side: Pt[], a0: number, a1: number, width: number, H: Height): void {
  const LIFT = 0.035;
  for (let a = a0; a < a1 - 0.01;) {
    const b = Math.min(a1, a + 3);
    const [i0, t0] = path.locate(a), [i1, t1] = path.locate(b);
    const p = lerpPt(side, i0, t0), q = lerpPt(side, i1, t1);
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > 0.01) {
      const nx = (-(q[1] - p[1]) / l) * (width / 2), ny = ((q[0] - p[0]) / l) * (width / 2);
      const c: Pt[] = [[p[0] - nx, p[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny], [p[0] + nx, p[1] + ny]];
      const v = c.map(([x, y]): P3 => [x, y, H(x, y) + LIFT]);
      mesh.quad(v[0], v[1], v[2], v[3], UP);
    }
    a = b;
  }
}

export interface Junction { node: number; clear: number }

/**
 * Lane lines for one street.
 * `gaps` are stretches [from, to] along the street where nothing is painted (junctions, crossings).
 */
export function buildLaneLines(s: Street, gaps: [number, number][], mesh: Mesh, H: Height): void {
  if (s.bridge) return;
  const main = s.cls === 'primary' || s.cls === 'secondary' || s.cls === 'trunk';
  const minor = s.cls === 'tertiary' || ((s.cls === 'residential' || s.cls === 'unclassified') && s.lanesKnown);
  if (!main && !minor) return;
  const path = new Path(s.pts);
  // Free stretches between the gaps.
  const sorted = [...gaps].sort((a, b) => a[0] - b[0]);
  const free: [number, number][] = [];
  let cursor = 1.5;
  for (const [g0, g1] of sorted) {
    if (g0 > cursor + 2) free.push([cursor, g0]);
    cursor = Math.max(cursor, g1);
  }
  if (path.length - 1.5 > cursor + 2) free.push([cursor, path.length - 1.5]);
  if (!free.length) return;

  const lines: { d: number; dashed: boolean }[] = [];
  // The line beside a bus lane is unbroken.
  const bus = busLanes(s);
  if (s.oneway) {
    for (let k = 1; k < s.lanes; k++) lines.push({ d: (k - s.lanes / 2) * LANE_WIDTH, dashed: !((k === 1 && bus.kerb) || (k === s.lanes - 1 && (bus.inner || bus.contra))) });
    // The middle of a divided road whose two halves share one surface.
    if (s.dual !== undefined) lines.push({ d: s.halfL - 0.16, dashed: false });
  } else if (s.lanes >= 2) {
    // More lanes one way than the other: the middle line moves over.
    const [fwd, back] = eachWay(s) ?? [Math.floor(s.lanes / 2), Math.floor(s.lanes / 2)], mid = ((fwd - back) / 2) * LANE_WIDTH;
    if (s.lanes >= 4) lines.push({ d: mid + 0.16, dashed: false }, { d: mid - 0.16, dashed: false });
    else lines.push({ d: 0, dashed: !main });
    for (let k = 1; k < back; k++) lines.push({ d: mid + k * LANE_WIDTH, dashed: !(k === back - 1 && bus.backKerb) });
    for (let k = 1; k < fwd; k++) lines.push({ d: mid - k * LANE_WIDTH, dashed: !(k === fwd - 1 && bus.kerb) });
  }
  for (const { d, dashed } of lines) {
    if (d > s.halfL - 0.1 || -d > s.halfR - 0.1) continue;
    const side = d === 0 ? s.pts : offsetLine(s.pts, d);
    for (const [f0, f1] of free) {
      if (!dashed) paint(mesh, path, side, f0, f1, 0.12, H);
      else for (let a = f0; a + 3 <= f1; a += 9) paint(mesh, path, side, a, a + 3, 0.12, H);
    }
  }
}

/** The line cars stop at before a traffic light, from one end to the other. */
export function buildStopLine(a: Pt, b: Pt, mesh: Mesh, H: Height): void {
  const WIDTH = 0.4, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < 0.5) return;
  const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, nx = (-uy * WIDTH) / 2, ny = (ux * WIDTH) / 2;
  // In short pieces, so that it lies on a cambered or sloping road.
  for (let d = 0; d < l - 0.01; d += 2) {
    const e = Math.min(l, d + 2), p: Pt = [a[0] + ux * d, a[1] + uy * d], q: Pt = [a[0] + ux * e, a[1] + uy * e];
    const c: Pt[] = [[p[0] - nx, p[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny], [p[0] + nx, p[1] + ny]];
    const v = c.map(([x, y]): P3 => [x, y, H(x, y) + 0.035]);
    mesh.quad(v[0], v[1], v[2], v[3], UP);
  }
}

// Road lettering, drawn tall so that it reads from a driver's seat. Rows from the top.
const LETTERS: Record<string, string[]> = {
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  S: ['###', '#..', '###', '..#', '###'],
};

/** A lane kept for buses: BUS painted along it every so often, facing those who drive it. */
export function buildBusLane(pts: Pt[], mesh: Mesh, H: Height): void {
  const path = new Path(pts);
  if (path.length < 30) return;
  const WIDE = 0.6, TALL = 2.6, GAP = 0.22, cw = WIDE / 3, ch = TALL / 5, word = 'BUS', total = word.length * WIDE + (word.length - 1) * GAP;
  const every = path.length < 90 ? path.length : 70;
  for (let s = Math.min(14, path.length / 2); s + 4 < path.length; s += every) {
    const [i0, t0] = path.locate(s), [i1, t1] = path.locate(s + 1.5);
    const p = lerpPt(pts, i0, t0), q = lerpPt(pts, i1, t1), l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 0.01) continue;
    const dx = (q[0] - p[0]) / l, dy = (q[1] - p[1]) / l, rx = dy, ry = -dx;
    [...word].forEach((letter, n) => {
      LETTERS[letter].forEach((row, r) => {
        [...row].forEach((cell, col) => {
          if (cell !== '#') return;
          const x0 = -total / 2 + n * (WIDE + GAP) + col * cw, y0 = (2 - r - 0.5) * ch;
          const corner = (x: number, y: number): P3 => { const wx = p[0] + rx * x + dx * y, wy = p[1] + ry * x + dy * y; return [wx, wy, H(wx, wy) + 0.035]; };
          // Anticlockwise seen from above: across to the right, then forward.
          mesh.quad(corner(x0, y0), corner(x0 + cw, y0), corner(x0 + cw, y0 + ch), corner(x0, y0 + ch), UP);
        });
      });
    });
  }
}

/** Zebra stripes across a street at one of its points. */
export function buildZebra(s: Street, index: number, mesh: Mesh, H: Height): void {
  const p = s.pts[index], a = s.pts[Math.max(0, index - 1)], b = s.pts[Math.min(s.pts.length - 1, index + 1)];
  let dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (l < 0.01) return;
  dx /= l; dy /= l;
  const nx = -dy, ny = dx; // left
  const STRIPE = 0.4, PITCH = 0.9, LENGTH = 3;
  const from = -s.halfR + 0.35, to = s.halfL - (s.dual !== undefined ? 0 : 0.35);
  const count = Math.floor((to - from + (PITCH - STRIPE)) / PITCH);
  const start = (from + to) / 2 - ((count - 1) * PITCH) / 2;
  for (let k = 0; k < count; k++) {
    const d = start + k * PITCH;
    const cx = p[0] + nx * d, cy = p[1] + ny * d;
    const c: Pt[] = [
      [cx - dx * LENGTH / 2 - nx * STRIPE / 2, cy - dy * LENGTH / 2 - ny * STRIPE / 2],
      [cx + dx * LENGTH / 2 - nx * STRIPE / 2, cy + dy * LENGTH / 2 - ny * STRIPE / 2],
      [cx + dx * LENGTH / 2 + nx * STRIPE / 2, cy + dy * LENGTH / 2 + ny * STRIPE / 2],
      [cx - dx * LENGTH / 2 + nx * STRIPE / 2, cy - dy * LENGTH / 2 + ny * STRIPE / 2],
    ];
    const v = c.map(([x, y]): P3 => [x, y, H(x, y) + 0.035]);
    mesh.quad(v[0], v[1], v[2], v[3], UP);
  }
}

/**
 * One stone arch from bank to bank under a bridge, wide enough for the road below and its sidewalks: the vault, and
 * the walls over and beside it on both faces of the bridge.
 */
function stoneArch(
  s: Street, arc: number[], total: number, slab: number, edge: number, mesh: Mesh,
  H: (x: number, y: number) => number, blocked: (x: number, y: number, r: number) => boolean,
): void {
  /** A point `d` metres along the bridge and `v` to the left of its line, with the height of the deck's underside there. */
  const P = (d: number, v: number): [number, number, number, number, number] => {
    let i = 1;
    while (i < arc.length - 1 && arc[i] < d) i++;
    const t = (d - arc[i - 1]) / (arc[i] - arc[i - 1] || 1), a = s.line[i - 1], b = s.line[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
    return [a[0] + (b[0] - a[0]) * t - dy * v, a[1] + (b[1] - a[1]) * t + dx * v, s.z[i - 1] + (s.z[i] - s.z[i - 1]) * t - slab, dx, dy];
  };
  // The middle of the road below: where the bridge's line lies over a carriageway, its own ends aside.
  let first = Infinity, last = -Infinity;
  for (let d = 5; d < total - 5; d += 0.5) { const [x, y] = P(d, 0); if (blocked(x, y, 0)) { first = Math.min(first, d); last = Math.max(last, d); } }
  const mid = first < last ? (first + last) / 2 : total / 2;
  const half = Math.min(mid - 0.5, total - mid - 0.5, Math.max(8, (last - first) / 2 + 4.5));
  const crown = P(mid, 0)[2] - 0.35, foot = Math.min(crown - 2.5, H(P(mid, 0)[0], P(mid, 0)[1]) + 0.9);
  const curve = (d: number): number => foot + (crown - foot) * Math.sqrt(Math.max(0, 1 - ((d - mid) / half) ** 2));
  const L = s.halfL + edge - 0.05, R = -s.halfR - edge + 0.05;
  const cuts = [0];
  for (let k = 0; k <= 24; k++) cuts.push(mid - half * Math.cos((k / 24) * Math.PI));
  cuts.push(total);
  for (let k = 1; k < cuts.length; k++) {
    const d0 = cuts[k - 1], d1 = cuts[k], open = k > 1 && k < cuts.length - 1;
    if (d1 - d0 < 1e-3) continue;
    for (const v of [L, R]) {
      const a = P(d0, v), b = P(d1, v), side = Math.sign(v), n: [number, number, number] = [-a[4] * side, 0, -a[3] * side];
      const low = (q: number[], d: number): number => (open ? curve(d) : Math.min(q[2], H(q[0], q[1])) - 1);
      mesh.quad([a[0], a[1], low(a, d0)], [b[0], b[1], low(b, d1)], [b[0], b[1], b[2] + 0.05], [a[0], a[1], a[2] + 0.05], n);
      // A ledge along the top of the wall, and a ring of longer stones round the arch, both a little proud of it.
      const out = (q: number[], z: number, by: number): P3 => [q[0] - q[4] * side * by, q[1] + q[3] * side * by, z];
      mesh.quad(out(a, a[2] - 0.3, 0.16), out(b, b[2] - 0.3, 0.16), out(b, b[2], 0.16), out(a, a[2], 0.16), n);
      mesh.quad(out(a, a[2] - 0.3, 0), out(b, b[2] - 0.3, 0), out(b, b[2] - 0.3, 0.16), out(a, a[2] - 0.3, 0.16), [0, -1, 0]);
      if (open) mesh.quad(out(a, curve(d0), 0.1), out(b, curve(d1), 0.1), out(b, Math.min(b[2] - 0.3, curve(d1) + 0.55), 0.1), out(a, Math.min(a[2] - 0.3, curve(d0) + 0.55), 0.1), n);
    }
    const lA = P(d0, L), lB = P(d1, L), rA = P(d0, R), rB = P(d1, R);
    if (!open) continue;
    // The vault: it looks down and in toward the middle of the road.
    const rise = curve(d1) - curve(d0), run = d1 - d0, q = Math.hypot(rise, run);
    mesh.quad([rA[0], rA[1], curve(d0)], [lA[0], lA[1], curve(d0)], [lB[0], lB[1], curve(d1)], [rB[0], rB[1], curve(d1)], [(rise / q) * lA[3], -run / q, -(rise / q) * lA[4]]);
  }
  // The straight feet the vault springs from.
  for (const [d, k] of [[mid - half, 1], [mid + half, -1]] as const) {
    const l = P(d, L), r = P(d, R);
    mesh.quad([l[0], l[1], foot - 3], [r[0], r[1], foot - 3], [r[0], r[1], foot], [l[0], l[1], foot], [l[3] * k, 0, -l[4] * k]);
  }
}

/**
 * A simple bridge: road surface, slab sides and underside, low parapets, and piers where it stands well clear
 * of the ground. `blocked` says where a pier may not stand (a road passes there).
 */
export function buildBridge(s: Street, road: Mesh, concrete: Mesh, H: (x: number, y: number) => number, blocked: (x: number, y: number, r: number) => boolean): void {
  const EDGE = 0.5, SLAB = 0.9, RAIL = 1.0, RAIL_W = 0.25;
  // Piers: a wall across under a wide deck, a single column under a narrow one, about every 20 m.
  const arc = [0];
  for (let i = 1; i < s.line.length; i++) arc.push(arc[i - 1] + Math.hypot(s.line[i][0] - s.line[i - 1][0], s.line[i][1] - s.line[i - 1][1]));
  const total = arc[arc.length - 1], width = s.halfL + s.halfR;
  const acrossHalf = width > 7 ? width * 0.3 : 0.7, alongHalf = width > 7 ? 0.5 : 0.7;
  const spans = Math.max(1, Math.round(total / 20));
  const tryPier = (d: number): boolean => {
    let i = 1;
    while (i < arc.length - 1 && arc[i] < d) i++;
    const t = (d - arc[i - 1]) / (arc[i] - arc[i - 1] || 1), a = s.line[i - 1], b = s.line[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
    // Under the middle of the deck, which is not the mapped line when the two sides differ.
    const off = (s.halfL - s.halfR) / 2;
    const x = a[0] + (b[0] - a[0]) * t - dy * off, y = a[1] + (b[1] - a[1]) * t + dx * off;
    const top = s.z[i - 1] + (s.z[i] - s.z[i - 1]) * t - SLAB, foot = H(x, y);
    if (top - foot < 1.5) return true; // the deck is on the ground here: nothing to hold up
    if (blocked(x, y, Math.max(acrossHalf, alongHalf) + 0.6)) return false;
    const c = (u: number, v: number, h: number): [number, number, number] => [x + dx * u - dy * v, y + dy * u + dx * v, h];
    const lo = foot - 1, U = alongHalf, V = acrossHalf;
    concrete.quad(c(-U, -V, lo), c(U, -V, lo), c(U, -V, top), c(-U, -V, top), [dy, 0, dx]);
    concrete.quad(c(-U, V, lo), c(U, V, lo), c(U, V, top), c(-U, V, top), [-dy, 0, -dx]);
    concrete.quad(c(U, -V, lo), c(U, V, lo), c(U, V, top), c(U, -V, top), [dx, 0, -dy]);
    concrete.quad(c(-U, -V, lo), c(-U, V, lo), c(-U, V, top), c(-U, -V, top), [-dx, 0, dy]);
    return true;
  };
  if (s.arch) stoneArch(s, arc, total, SLAB, EDGE, concrete, H, blocked);
  else for (let k = 1; k < spans; k++) {
    const d = (total * k) / spans;
    // A road in the way: the pier moves along the bridge to the nearest clear spot.
    for (const shift of [0, 3, -3, 6, -6, 9, -9]) if (d + shift > 2 && d + shift < total - 2 && tryPier(d + shift)) break;
  }
  const L = offsetLine(s.line, s.halfL), R = offsetLine(s.line, -s.halfR);
  const LO = offsetLine(s.line, s.halfL + EDGE), RO = offsetLine(s.line, -s.halfR - EDGE);
  const LI = offsetLine(s.line, s.halfL + EDGE - RAIL_W), RI = offsetLine(s.line, -s.halfR - EDGE + RAIL_W);
  const z = s.z;
  for (let i = 1; i < s.line.length; i++) {
    const seg = Math.hypot(s.line[i][0] - s.line[i - 1][0], s.line[i][1] - s.line[i - 1][1]);
    if (seg < 0.01) continue;
    const dx = (s.line[i][0] - s.line[i - 1][0]) / seg, dy = (s.line[i][1] - s.line[i - 1][1]) / seg;
    const left: [number, number, number] = [-dy, 0, -dx], right: [number, number, number] = [dy, 0, dx];
    const z0 = z[i - 1], z1 = z[i], j = i - 1;
    road.quad([...R[j], z0], [...L[j], z0], [...L[i], z1], [...R[i], z1], UP);
    // Verges under the parapets.
    concrete.quad([...L[j], z0], [...LO[j], z0], [...LO[i], z1], [...L[i], z1], UP);
    concrete.quad([...RO[j], z0], [...R[j], z0], [...R[i], z1], [...RO[i], z1], UP);
    // Slab sides and underside.
    concrete.quad([...LO[j], z0 - SLAB], [...LO[i], z1 - SLAB], [...LO[i], z1 + RAIL], [...LO[j], z0 + RAIL], left);
    concrete.quad([...RO[j], z0 - SLAB], [...RO[i], z1 - SLAB], [...RO[i], z1 + RAIL], [...RO[j], z0 + RAIL], right);
    concrete.quad([...RO[j], z0 - SLAB], [...LO[j], z0 - SLAB], [...LO[i], z1 - SLAB], [...RO[i], z1 - SLAB], [0, -1, 0]);
    // Parapet inner faces and tops.
    concrete.quad([...LI[j], z0], [...LI[i], z1], [...LI[i], z1 + RAIL], [...LI[j], z0 + RAIL], right);
    concrete.quad([...RI[j], z0], [...RI[i], z1], [...RI[i], z1 + RAIL], [...RI[j], z0 + RAIL], left);
    concrete.quad([...LI[j], z0 + RAIL], [...LO[j], z0 + RAIL], [...LO[i], z1 + RAIL], [...LI[i], z1 + RAIL], UP);
    concrete.quad([...RO[j], z0 + RAIL], [...RI[j], z0 + RAIL], [...RI[i], z1 + RAIL], [...RO[i], z1 + RAIL], UP);
  }
}
