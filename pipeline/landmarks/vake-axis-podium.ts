// The shopping podium of Axis Towers on Ilia Chavchavadze Avenue (37ლ), its front on the avenue, from the church
// west to the drive. Read from a visitor's street photographs of October 2024; sizes are estimates.
//
// A white stone-clad front, three storeys high. From the church westward: a block set back behind a raised café
// terrace with white umbrellas, its tall windows in three columns; a pier carrying the Subway, Dunkin' and Wendy's
// signs over a tall dark entrance up a few steps; then the middle of the front opened by one wide, low arch of
// glass in a grid, over shopfronts and a café terrace under a row of white sail awnings, the HOMEMART sign over
// the arch; and at the west end, Carrefour's shopfront and sign. The generator draws the rest of the podium.
import { FLOOR, MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, hex, shade } from '../lib/buildings.ts';
import type { Frame } from '../lib/buildings.ts';
import { PLINTH } from '../lib/features.ts';
import { plainCode, solidIn } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { Mesh, P3, Rgb } from '../lib/mesh.ts';

const SEED = 77;
const WHITE = hex('#ecebe6'), GLASS = hex('#3b474d'), DARK = hex('#23272a'), MULLION = hex('#c4c7c5'), SAIL = hex('#f1efe8');

/** A kit frame along a wall from a to b: x from a toward b, d out of the wall (to the right of a→b). */
function along(a: Pt, b: Pt): Frame & { len: number } {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
  return { o: a, tx, ty, nx: ty, ny: -tx, len };
}
const Q = (f: Frame, x: number, d: number, h: number): P3 => [f.o[0] + f.tx * x + f.nx * d, f.o[1] + f.ty * x + f.ny * d, h];
const out3 = (f: Frame, s = 1): [number, number, number] => [f.nx * s, 0, -f.ny * s];

// The walls drawn here, by their corners: the main front (west to east), the step back, the set-back block's front.
const W0: Pt = [-3689.7, 1998.2], W1: Pt = [-3646.3, 1988.6], S1: Pt = [-3645.6, 1991], E1: Pt = [-3637.5, 1989.4];
const near = (p: Pt, q: Pt): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.6;
const mine = (a: Pt, b: Pt): boolean => [[W0, W1], [W1, S1], [S1, E1]].some(([p, q]) => (near(a, p) && near(b, q)) || (near(a, q) && near(b, p)));

export const axisPodium: Landmark = (f, env, out, generate) => {
  generate({ skip: mine, look: { wall: WHITE, roof: 'parapet' } });
  const owner = f.host ?? f;
  const groundLevel = owner.outer.reduce((s, p) => s + env.ground(p[0], p[1]), 0) / owner.outer.length;
  const base = groundLevel + PLINTH, top = groundLevel + f.b.h + 0.55;
  const low = Math.min(...[W0, W1, S1, E1].map((p) => env.ground(p[0], p[1]))) - 0.6;
  const clad = plainCode(SEED, MAT.cladding);
  const detail = out.detail;

  /** Cladding on a wall frame from x0 to x1, its foot (y0a at x0, y0b at x1) up to its top (y1a, y1b), `d` out. */
  const panel = (F: Frame, x0: number, x1: number, y0a: number, y0b: number, y1a: number, y1b: number, d = 0, color: Rgb = WHITE): void => {
    const u = (x: number): number => x / 3, v = (y: number): number => (y - base) / FLOOR;
    out.walls.quad(Q(F, x0, d, y0a), Q(F, x1, d, y0b), Q(F, x1, d, y1b), Q(F, x0, d, y1a), out3(F), color,
      { uv: [[u(x0), v(y0a)], [u(x1), v(y0b)], [u(x1), v(y1b)], [u(x0), v(y1a)]], a: clad.a, b: clad.b });
  };
  /** A flat coloured face on a wall frame (glass, a dark doorway), `d` out from the wall. */
  const flat = (m: Mesh, F: Frame, x0: number, x1: number, y0a: number, y0b: number, y1a: number, y1b: number, d: number, color: Rgb, s = 1): void => {
    m.quad(Q(F, x0, d, y0a), Q(F, x1, d, y0b), Q(F, x1, d, y1b), Q(F, x0, d, y1a), out3(F, s), color);
  };

  // ================================================================ the main front
  const F = along(W0, W1), L = F.len;
  // ---- the west block: Carrefour's shopfront under the sign
  panel(F, 0, 9, base + 4.0, base + 4.0, top, top);
  panel(F, 0, 0.8, low, low, base + 4.0, base + 4.0);
  panel(F, 8.2, 9, low, low, base + 4.0, base + 4.0);
  if (detail) {
    flat(detail, F, 0.8, 8.2, low, low, base + 3.7, base + 3.7, -0.25, GLASS);
    flat(detail, F, 0.8, 8.2, base + 3.7, base + 3.7, base + 4.0, base + 4.0, -0.25, shade(WHITE, 0.8));
    for (const x of [0.8, 2.65, 4.5, 6.35, 8.2]) box(detail, F, x - 0.05, x + 0.05, -0.25, -0.15, low, base + 3.7, MULLION);
    flat(detail, F, 3.6, 5.4, low, low, base + 2.6, base + 2.6, -0.2, DARK);
  }

  // ---- the arch: a wide segmental arch of glass from x 9.5 to 36, springing over the shopfronts
  const A0 = 9.5, A1 = 36, mid = (A0 + A1) / 2, half = (A1 - A0) / 2, spring = base + 4.3, rise = 6.3;
  const R = (half * half + rise * rise) / (2 * rise);
  const arch = (x: number): number => spring + Math.sqrt(Math.max(0, R * R - (x - mid) * (x - mid))) - (R - rise);
  panel(F, 9, A0, low, low, top, top);
  panel(F, A1, 36.5, low, low, top, top);
  const RECESS = -0.4, n = 28;
  for (let i = 0; i < n; i++) {
    const x0 = A0 + ((A1 - A0) * i) / n, x1 = A0 + ((A1 - A0) * (i + 1)) / n, y0 = arch(x0), y1 = arch(x1);
    panel(F, x0, x1, y0, y1, top, top);
    // The soffit of the arch, back to the glass.
    out.walls.quad(Q(F, x0, 0, y0), Q(F, x1, 0, y1), Q(F, x1, RECESS, y1), Q(F, x0, RECESS, y0), [0, -1, 0], shade(WHITE, 0.82));
    if (detail) flat(detail, F, x0, x1, low, low, y0, y1, RECESS, GLASS);
  }
  if (detail) {
    // The glazing grid: mullions up to the arch, transoms across it.
    for (let x = A0 + 1.33; x < A1 - 0.3; x += 1.33) box(detail, F, x - 0.04, x + 0.04, RECESS, RECESS + 0.08, low, arch(x), MULLION);
    for (const y of [base + 4.3, base + 6.1, base + 7.9, base + 9.5]) {
      // Where the transom meets the arch on each side.
      const reach = Math.sqrt(Math.max(0, R * R - (y - spring + (R - rise)) ** 2));
      const xa = Math.max(A0, mid - reach), xb = Math.min(A1, mid + reach);
      if (xb - xa > 0.5) box(detail, F, xa, xb, RECESS, RECESS + 0.08, y - 0.05, y + 0.05, MULLION);
    }
    // The jambs of the opening.
    for (const [x, s] of [[A0, 1], [A1, -1]] as [number, number][]) {
      out.walls.quad(Q(F, x, 0, low), Q(F, x, RECESS, low), Q(F, x, RECESS, spring), Q(F, x, 0, spring), [F.tx * s, 0, -F.ty * s], shade(WHITE, 0.88));
    }
    // The sail awnings over the café terrace under the arch: five bays, each a cloth rising to a peak at its front.
    const bays = 5, deep = 4.2; // the poles stand clear of the walkway along the front
    for (let k = 0; k < bays; k++) {
      const x0 = A0 + 0.4 + ((A1 - A0 - 0.8) * k) / bays, x1 = A0 + 0.4 + ((A1 - A0 - 0.8) * (k + 1)) / bays, xm = (x0 + x1) / 2;
      const a = Q(F, x0, 0, base + 3.7), b = Q(F, x1, 0, base + 3.7), c = Q(F, x1, deep, base + 3.3), d = Q(F, x0, deep, base + 3.3), m = Q(F, xm, deep * 0.62, base + 4.5);
      for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]] as [P3, P3][]) {
        detail.tri(p, q, m, [0, 1, 0], SAIL);
        detail.tri(q, p, m, [0, -1, 0], shade(SAIL, 0.72));
      }
      for (const x of [x0, x1]) box(detail, F, x - 0.04, x + 0.04, deep - 0.04, deep + 0.04, env.ground(...(Q(F, x, deep, 0).slice(0, 2) as [number, number])) - 0.1, base + 3.35, SAIL);
    }
  }

  // ---- the pier with the brands' signs, and the tall entrance up its steps
  panel(F, 36.5, L, base + 5.4, base + 5.4, top, top);
  panel(F, 36.5, 38.3, low, low, base + 5.4, base + 5.4);
  panel(F, 42.3, L, low, low, base + 5.4, base + 5.4);
  if (detail) {
    flat(detail, F, 38.3, 42.3, low, low, base + 5.4, base + 5.4, -1.4, DARK);
    for (const x of [38.3, 42.3]) out.walls.quad(Q(F, x, 0, low), Q(F, x, -1.4, low), Q(F, x, -1.4, base + 5.4), Q(F, x, 0, base + 5.4), [F.tx * (x < 40 ? 1 : -1), 0, -F.ty * (x < 40 ? 1 : -1)], shade(WHITE, 0.85));
    out.walls.quad(Q(F, 38.3, 0, base + 5.4), Q(F, 42.3, 0, base + 5.4), Q(F, 42.3, -1.4, base + 5.4), Q(F, 38.3, -1.4, base + 5.4), [0, -1, 0], shade(WHITE, 0.75));
    // Three steps up to the doors.
    const gy = env.ground(...(Q(F, 40.3, 0.6, 0).slice(0, 2) as [number, number]));
    for (let k = 0; k < 3; k++) box(detail, F, 38.1, 42.5, -1.4, 1.2 - k * 0.4, gy - 0.3, gy + 0.16 * (k + 1), shade(hex('#d8d5cd'), 0.95 - k * 0.03));
    solidIn(out.solids, F, 38.1, 42.5, 0, 1.2, gy - 0.3, gy + 0.16);
  }

  // ---- the step back to the set-back block, and that block's front with its tall windows
  const S = along(W1, S1);
  panel(S, 0, S.len, low, low, top, top);
  const E = along(S1, E1);
  panel(E, 0, E.len, low, low, top, top);
  if (detail) {
    flat(detail, E, 0.4, E.len - 0.4, low, low, base + 3.3, base + 3.3, 0.03, GLASS);
    for (const xc of [1.75, 4.13, 6.5]) {
      flat(detail, E, xc - 0.65, xc + 0.65, base + 3.9, base + 3.9, base + 7.1, base + 7.1, 0.03, DARK);
      flat(detail, E, xc - 0.7, xc + 0.7, base + 7.6, base + 7.6, base + 11.1, base + 11.1, 0.03, shade(WHITE, 0.9));
      flat(detail, E, xc - 0.6, xc + 0.6, base + 7.7, base + 7.7, base + 11.0, base + 11.0, 0.05, hex('#5b6266'));
    }
    // The raised terrace in front, white stone, the café's tables under two umbrellas (props).
    const gy = Math.max(env.ground(...(Q(E, 1, 2, 0).slice(0, 2) as [number, number])), env.ground(...(Q(E, 7, 2, 0).slice(0, 2) as [number, number])));
    box(detail, E, -0.6, E.len + 0.2, 0, 4.2, gy - 0.6, gy + 0.42, hex('#dcd9d1'));
    solidIn(out.solids, E, -0.6, E.len + 0.2, 0, 4.2, gy - 0.6, gy + 0.42);
  }

  // ---- the signs (two boards closer than 1.2 m on the map keep only one, so the pier's three are staggered)
  if (out.signs) {
    const sign = (G: Frame & { len: number }, id: number, x: number, h: number, w: number, height: number, name: string, sub: string, colors: [string, string]): void => {
      const p = Q(G, x, 0.08, 0);
      out.signs!.push({ id, dist: 0, x: p[0], y: p[1], h, w, height, nx: G.nx, ny: G.ny, name, sub, kind: 5, colors });
    };
    sign(F, 5497572861, 4.5, base + 4.4, 6.2, 1.0, 'კარფური', 'Carrefour Market', ['#ecebe6', '#1d4f9f']);
    sign(F, -600002, mid - 2, base + 11.0, 10.5, 1.9, 'HOMEMART', 'ჰომმარტი', ['#ecebe6', '#e0a812']);
    sign(F, 11375341369, 41.6, base + 10.2, 5.0, 1.1, 'SUBWAY', '', ['#ecebe6', '#1f8f3a']);
    sign(F, 3742757178, 40.0, base + 8.8, 4.6, 1.0, "DUNKIN'", '', ['#ecebe6', '#e2547f']);
    sign(F, 2937229720, 41.6 - 3.2, base + 6.9, 4.2, 1.3, "Wendy's", 'ვენდის', ['#ecebe6', '#d71f35']);
  }
};
