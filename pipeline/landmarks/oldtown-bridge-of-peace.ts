// The Bridge of Peace over the Mtkvari, from Erekle II Lane to Rike Park (Michele De Lucchi, 2010): a level deck with glass
// sides, a stair down to each embankment on either side, and over it a wave of steel and tinted glass that arches high over
// the river, dips beside the deck at both banks and flicks up at its two tips. The plan of the wave is the map's outline
// (way 440933580); its heights are read from visitors' photographs of 2019 to 2025, the map's 20 m, and are estimates.
// The heights along the deck and the stairs are in districts/vake/overrides/streets.json (`profile`).
import type { Pt } from '../../src/shared/geom.ts';
import { hex } from '../lib/buildings.ts';
import { solidIn } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { Mesh, P3, Rgb } from '../lib/mesh.ts';
import { offsetLine } from '../lib/streets.ts';
import type { Street } from '../lib/streets.ts';
import type { BuildingMeshes } from '../lib/buildings.ts';

const DECK = 125589004, RAMP = 784030759, STAIRS = [77984293, 1047664365, 77984294, 1047664416];
/** The tips of the wave: over the embankment road, and in Rike Park. */
const A: Pt = [505.2, -48.9], B: Pt = [620.4, -43.6];
/** The level the wave's heights are measured from, metres above the sea: the deck over the middle of the river. */
const LEVEL = 403.9;
/** How far down the deck's slab and the low walls of the stairs reach. */
const SLAB = 0.45;
const WHITE = hex('#e6e8e6'), STEEL = hex('#8fb3b3'), CONCRETE = hex('#b4b2ab'), PAVING = hex('#8d8c88'), GLASS = hex('#5fc0bd'), SIDE = hex('#8fd0c8');

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const plus = (a: P3, b: P3, k: number): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
/** A direction on the map (east, north, up) as the game has it. */
const game = (n: P3): [number, number, number] => [n[0], n[2], -n[1]];

/** A round bar through a line of points, `n` sides to it. */
function bar(mesh: Mesh, pts: P3[], r: number, n: number, color: Rgb): void {
  const rings = pts.map((p, i) => {
    const d = unit(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));
    const u = unit(cross(d, Math.abs(d[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1])), v = cross(u, d);
    return Array.from({ length: n }, (_, k) => {
      const t = (k / n) * Math.PI * 2, o = plus([u[0] * Math.cos(t), u[1] * Math.cos(t), u[2] * Math.cos(t)], v, Math.sin(t));
      return mesh.vertex(...plus(p, o, r), game(o), color);
    });
  });
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < n; k++) {
    const a = rings[i - 1][k], b = rings[i - 1][(k + 1) % n], c = rings[i][(k + 1) % n], d = rings[i][k];
    mesh.idx.push(a, d, c, a, c, b);
  }
}

/** A value between given ones [place, value], eased so that it is level at each of them. */
function wave(marks: [number, number][], u: number): number {
  let i = 1;
  while (i < marks.length - 1 && marks[i][0] < u) i++;
  const [a, za] = marks[i - 1], [b, zb] = marks[i], t = Math.max(0, Math.min(1, (u - a) / (b - a)));
  return za + (zb - za) * (1 - Math.cos(t * Math.PI)) / 2;
}
/** The same, in straight lines. */
function run(marks: [number, number][], u: number): number {
  let i = 1;
  while (i < marks.length - 1 && marks[i][0] < u) i++;
  const [a, za] = marks[i - 1], [b, zb] = marks[i];
  return za + (zb - za) * Math.max(0, Math.min(1, (u - a) / (b - a)));
}
/** Half the width of the wave along it, off the map's outline. */
const WIDTH: [number, number][] = [[0, 0], [0.02, 2.6], [0.045, 4.3], [0.08, 6], [0.13, 7.9], [0.2, 9.3], [0.28, 8.5], [0.38, 6.9], [0.5, 6.1], [0.62, 6.8], [0.72, 8.4], [0.8, 9.3], [0.87, 7.9], [0.92, 6], [0.955, 4.3], [0.98, 2.6], [1, 0]];
/** The height of its back and of its two edges, over LEVEL. */
const BACK: [number, number][] = [[0, 8.4], [0.2, 6.2], [0.5, 13.4], [0.8, 6.2], [1, 8.4]];
const EDGE: [number, number][] = [[0, 8.2], [0.2, -3], [0.5, 8], [0.8, -3], [1, 8.2]];

/** A point of the wave: u along it from the Old Town, v across it from -1 (south) to 1. */
function shell(u: number, v: number): P3 {
  const dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy), w = run(WIDTH, u) * v;
  const edge = wave(EDGE, u), back = Math.max(edge, wave(BACK, u));
  return [A[0] + dx * u - (dy / l) * w, A[1] + dy * u + (dx / l) * w, LEVEL + edge + (back - edge) * (1 - Math.abs(v) ** 2.1)];
}

/** Paving, sides and underside of a deck. Its glass sides leave gaps (metres along it, from and to). */
function deck(s: Street, out: BuildingMeshes, gaps: { side: number; from: number; to: number }[]): void {
  const UP: [number, number, number] = [0, 1, 0], DOWN: [number, number, number] = [0, -1, 0];
  const L = offsetLine(s.line, s.halfL), R = offsetLine(s.line, -s.halfR);
  for (let i = 1; i < s.line.length; i++) {
    const [ax, ay] = s.line[i - 1], len = Math.hypot(s.line[i][0] - ax, s.line[i][1] - ay), dx = (s.line[i][0] - ax) / len, dy = (s.line[i][1] - ay) / len;
    const z0 = s.z[i - 1], z1 = s.z[i];
    out.walls.quad([...R[i - 1], z0], [...L[i - 1], z0], [...L[i], z1], [...R[i], z1], UP, PAVING);
    out.walls.quad([...R[i - 1], z0 - SLAB], [...L[i - 1], z0 - SLAB], [...L[i], z1 - SLAB], [...R[i], z1 - SLAB], DOWN, CONCRETE);
    for (const [E, side] of [[L, 1], [R, -1]] as const) {
      out.walls.quad([...E[i - 1], z0 - SLAB], [...E[i], z1 - SLAB], [...E[i], z1], [...E[i - 1], z0], [-dy * side, 0, -dx * side], WHITE);
    }
  }
  const arc = [0];
  for (let i = 1; i < s.line.length; i++) arc.push(arc[i - 1] + Math.hypot(s.line[i][0] - s.line[i - 1][0], s.line[i][1] - s.line[i - 1][1]));
  const total = arc[arc.length - 1];
  for (const side of [1, -1]) {
    const cuts = gaps.filter((g) => g.side === side).sort((a, b) => a.from - b.from);
    let from = 0;
    for (const g of [...cuts, { side, from: total, to: total }]) {
      if (g.from - from > 0.3) balustrade(s, arc, out, side * (s.halfL - 0.08), from, g.from);
      from = g.to;
    }
  }
}

/** Panes of glass under a steel handrail along one side of a deck or a stair, solid to whoever leans on them. */
function balustrade(s: Street, arc: number[], out: BuildingMeshes, off: number, from: number, to: number): void {
  const at = (d: number): P3 => {
    let i = 1;
    while (i < arc.length - 1 && arc[i] < d) i++;
    const t = (d - arc[i - 1]) / (arc[i] - arc[i - 1] || 1), a = s.line[i - 1], b = s.line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / l) * off, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / l) * off, s.z[i - 1] + (s.z[i] - s.z[i - 1]) * t];
  };
  const n = Math.max(1, Math.round((to - from) / 1.9)), pts = Array.from({ length: n + 1 }, (_, k) => at(from + ((to - from) * k) / n));
  if (out.open) bar(out.open.steel, pts.map((p): P3 => [p[0], p[1], p[2] + 1.12]), 0.04, 5, WHITE);
  for (let k = 1; k <= n; k++) {
    const a = pts[k - 1], b = pts[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
    out.open?.glass.quad([a[0], a[1], a[2] + 0.06], [b[0], b[1], b[2] + 0.06], [b[0], b[1], b[2] + 1.08], [a[0], a[1], a[2] + 1.08], [ty, 0, tx], SIDE);
    if (out.open) bar(out.open.steel, [[a[0], a[1], a[2] - 0.1], [a[0], a[1], a[2] + 1.12]], 0.025, 4, WHITE);
    solidIn(out.solids, { o: [a[0], a[1]], tx, ty, nx: ty, ny: -tx }, 0, len, -0.05, 0.05, Math.min(a[2], b[2]) - 0.2, Math.max(a[2], b[2]) + 1.15);
  }
}

/** A straight leg of concrete, square, from its foot to its head. */
function leg(mesh: Mesh, foot: P3, head: P3, across: Pt, wide: number, deep: number): void {
  const along: Pt = [-across[1], across[0]];
  const corner = (p: P3, u: number, v: number): P3 => [p[0] + along[0] * u * deep + across[0] * v * wide, p[1] + along[1] * u * deep + across[1] * v * wide, p[2]];
  for (const [u0, v0, u1, v1, n] of [[-1, -1, 1, -1, [-across[0], -across[1]]], [1, 1, -1, 1, across], [1, -1, 1, 1, along], [-1, 1, -1, -1, [-along[0], -along[1]]]] as [number, number, number, number, Pt][]) {
    mesh.quad(corner(foot, u0, v0), corner(foot, u1, v1), corner(head, u1, v1), corner(head, u0, v0), [n[0], 0, -n[1]], CONCRETE);
  }
}

export const bridgeOfPeace: Landmark = (_f, env, out) => {
  const main = env.footbridge?.(DECK), ramp = env.footbridge?.(RAMP);
  if (!main || !ramp) throw new Error('The Bridge of Peace has no deck: its `profile` is missing from overrides/streets.json');
  const dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy), along: Pt = [dx / l, dy / l], across: Pt = [-along[1], along[0]];

  // ---- the deck, open at its sides where the stairs leave it
  // (Its line runs from Rike Park to the Old Town: its left is the south side.)
  const stairs = STAIRS.map((id) => env.footbridge?.(id)).filter((s): s is Street => s !== undefined);
  const gaps = stairs.map((s) => {
    const top = s.z[0] > s.z[s.z.length - 1] ? s.line : [...s.line].reverse(), o = top[0], e = top[top.length - 1];
    const ex = e[0] - o[0], ey = e[1] - o[1], q = Math.hypot(ex, ey), sin = Math.abs(ex * across[0] + ey * across[1]) / q, cos = (ex * along[0] + ey * along[1]) / q;
    const d = Math.hypot(o[0] - B[0], o[1] - B[1]) - (cos / sin) * main.halfL, half = s.halfL / sin;
    return { side: ex * across[0] + ey * across[1] < 0 ? 1 : -1, from: d - half, to: d + half };
  });
  deck(main, out, gaps);
  deck(ramp, out, []);
  // A sloping slab under each flight, and its glass sides from where it leaves the deck.
  for (const s of stairs) {
    // (A little outside the treads' own ends, so that the two do not flicker.)
    const L = offsetLine(s.line, s.halfL + 0.06), R = offsetLine(s.line, -s.halfR - 0.06), arc = [0];
    for (let i = 1; i < s.line.length; i++) {
      const [ax, ay] = s.line[i - 1], len = Math.hypot(s.line[i][0] - ax, s.line[i][1] - ay), ux = (s.line[i][0] - ax) / len, uy = (s.line[i][1] - ay) / len, z0 = s.z[i - 1], z1 = s.z[i];
      arc.push(arc[i - 1] + len);
      // (The treads are drawn only near the player: this slope just under them is what is seen of the flight from afar.)
      const lip = Math.abs(z1 - z0) < 0.05 ? -0.05 : 0.1;
      out.walls.quad([...R[i - 1], z0 - 0.25], [...L[i - 1], z0 - 0.25], [...L[i], z1 - 0.25], [...R[i], z1 - 0.25], [0, 1, 0], PAVING);
      out.walls.quad([...R[i - 1], z0 - 0.75], [...L[i - 1], z0 - 0.75], [...L[i], z1 - 0.75], [...R[i], z1 - 0.75], [0, -1, 0], CONCRETE);
      for (const [E, side] of [[L, 1], [R, -1]] as const) out.walls.quad([...E[i - 1], z0 - 0.75], [...E[i], z1 - 0.75], [...E[i], z1 + lip], [...E[i - 1], z0 + lip], [-uy * side, 0, -ux * side], WHITE);
    }
    // Each glass side starts where it meets the side of the deck: one sooner than the other, as the flight leaves on a slant.
    const total = arc[arc.length - 1], down = s.z[0] > s.z[s.z.length - 1], n = s.line.length;
    const [o, e] = down ? [s.line[0], s.line[n - 1]] : [s.line[n - 1], s.line[0]], q = Math.hypot(e[0] - o[0], e[1] - o[1]);
    const ec = ((e[0] - o[0]) * along[0] + (e[1] - o[1]) * along[1]) / q, es = ((e[0] - o[0]) * across[0] + (e[1] - o[1]) * across[1]) / q;
    for (const side of [1, -1]) {
      const off = side * (s.halfL - 0.02), clear = (main.halfL - 0.08 - (down ? off : -off) * ec * Math.sign(es)) / Math.abs(es);
      balustrade(s, arc, out, off, down ? clear : 0.4, down ? total - 0.4 : total - clear);
    }
  }

  // ---- what holds the deck: a leaning leg from each bank to the head of its stairs, and a post beside the embankment road
  const spot = (x: number, v: number, h: number): P3 => { const t = (x - A[0]) / dx; return [x + across[0] * v, A[1] + dy * t + across[1] * v, h]; };
  for (const [foot, head, top] of [[529.5, 541.5, 403.9], [599.5, 587.5, 402.3]] as const) {
    const p = spot(foot, 0, 0);
    leg(out.walls, [p[0], p[1], env.ground(p[0], p[1]) - 2], spot(head, 0, top - SLAB + 0.05), across, 1.1, 0.55);
  }
  const post: Pt = [499, -49.2], ends = [ramp.line[0], ramp.line[ramp.line.length - 1]], share = Math.hypot(post[0] - ends[0][0], post[1] - ends[0][1]) / Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
  const under = ramp.z[0] + (ramp.z[ramp.z.length - 1] - ramp.z[0]) * share - SLAB, floor = env.ground(...post);
  leg(out.walls, [...post, floor - 1], [...post, under + 0.05], across, 0.9, 0.3);

  // ---- the wave
  if (!out.open) return;
  const { steel, glass } = out.open, NU = 54, NV = 12, grid: P3[][] = [];
  for (let i = 0; i <= NU; i++) grid.push(Array.from({ length: NV + 1 }, (_, j) => shell(i / NU, (j / NV) * 2 - 1)));
  // Panes over the steel, each a little out from it. Smooth shading, as the real panes follow the curve.
  const normal = (u: number, v: number): P3 => {
    const e = 0.004, a = Math.max(0.03, Math.min(0.97, u)), b = Math.max(-0.97, Math.min(0.97, v)), n = unit(cross(sub(shell(a + e, b), shell(a - e, b)), sub(shell(a, b + e), shell(a, b - e))));
    return n[2] < 0 ? [-n[0], -n[1], -n[2]] : n;
  };
  const ids = grid.map((row, i) => row.map((p, j) => { const n = normal(i / NU, (j / NV) * 2 - 1); return glass.vertex(...plus(p, n, 0.16), game(n), GLASS); }));
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = ids[i][j], b = ids[i + 1][j], c = ids[i + 1][j + 1], d = ids[i][j + 1];
    glass.idx.push(a, b, c, a, c, d);
  }
  // The lattice: bars both ways on the slant, and a rib across at every other line.
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) bar(steel, (i + j) % 2 ? [grid[i][j], grid[i + 1][j + 1]] : [grid[i][j + 1], grid[i + 1][j]], 0.1, 4, STEEL);
  for (let i = 2; i < NU; i += 2) bar(steel, grid[i], 0.11, 4, STEEL);
  // Two white tubes along each edge, one outside and below the other, tied together.
  for (const v of [-1, 1]) {
    const fine = Array.from({ length: 109 }, (_, i) => shell(i / 108, v)), out2 = fine.map((p, i): P3 => {
      const k = Math.min(1, Math.min(i, 108 - i) / 8);
      return [p[0] + across[0] * v * 0.35 * k, p[1] + across[1] * v * 0.35 * k, p[2] - 0.95 * k];
    });
    bar(steel, fine, 0.2, 7, WHITE);
    bar(steel, out2, 0.24, 7, WHITE);
    for (let i = 4; i <= 104; i += 2) bar(steel, [fine[i], out2[i]], 0.08, 4, WHITE);
    // Where the edge comes lowest, three legs run together to a foot on the bank.
    for (const u of [0.2, 0.8]) {
      const low = shell(u, v), foot: Pt = [low[0] + (u < 0.5 ? -1.5 : 1.5), low[1] - across[1] * v * 1.2], base: P3 = [...foot, env.ground(...foot) - 0.5];
      for (const e of [-0.045, 0, 0.045]) bar(steel, [base, plus(shell(u + e, v), [0, 0, 1], -0.95)], 0.2, 6, WHITE);
    }
    // Hangers from the edge down to the deck over the river.
    for (let u = 0.32; u < 0.69; u += 0.04) {
      const top = shell(u, v), t = spot(top[0], v * 2.25, 0), d = Math.hypot(top[0] - B[0], top[1] - B[1]), z = deckHeight(main, Math.min(d, 115));
      bar(steel, [top, [t[0], t[1], z]], 0.02, 3, WHITE);
    }
  }
};

function deckHeight(s: Street, d: number): number {
  let gone = 0;
  for (let i = 1; i < s.line.length; i++) {
    const len = Math.hypot(s.line[i][0] - s.line[i - 1][0], s.line[i][1] - s.line[i - 1][1]);
    if (gone + len >= d) return s.z[i - 1] + (s.z[i] - s.z[i - 1]) * ((d - gone) / len);
    gone += len;
  }
  return s.z[s.z.length - 1];
}
