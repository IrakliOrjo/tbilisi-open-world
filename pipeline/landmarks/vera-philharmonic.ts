// Tbilisi Concert Hall (the Philharmonic), 1 Petre Melikishvili Avenue: a glass drum under a wide flat disc of a
// roof, on a deck that is level with the avenue and stands a storey above Merab Kostava Street, where shops lie
// under it. Read from Google's street photographs of April 2025 (Kostava Street) and October 2026 (the avenue);
// the outlines are the map's, heights are estimates.
//
// The map draws the hall in parts. The drum (r18129600) is made here whole; the middle part (r18129601) becomes
// the stair tower on its west side; the podium (r18129593) the deck, and its roof strip (r18129594) the edge of the
// deck over Kostava Street's pavement. The stage block behind (r18129596, 98, 99) is the generator's.
import { MAT } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { block, box, cap, hex, linear, railQuad, shade } from '../lib/buildings.ts';
import type { Surroundings } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { PANE_UV, faceOf, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { Mesh, Rgb } from '../lib/mesh.ts';

const SEED = 61;
const C: Pt = [-1320.4, 1570.1];
const PALE = hex('#cdc9bf'), GREY = hex('#a3a6a7'), DARK = hex('#2e3032'), GRANITE = hex('#7f807c'), BEIGE = hex('#c3b496'), GLASS = hex('#9fb2ba'), PAVING = hex('#a9a59b');
const N = 96;

/** The deck's level: the avenue's pavement along the plaza. */
const deckLevel = (env: Surroundings): number =>
  Math.max(...([[-1358, 1549], [-1331, 1534], [-1304, 1522]] as Pt[]).map((p) => env.ground(p[0], p[1]))) + 0.2;

const on = (r: number, k: number): Pt => [C[0] + r * Math.cos((k / N) * Math.PI * 2), C[1] + r * Math.sin((k / N) * Math.PI * 2)];
/** A band round the drum from radius r0 at height y0 to r1 at y1, facing out (and down, when it widens upward). */
function band(m: Mesh, r0: number, y0: number, r1: number, y1: number, color: Rgb): void {
  for (let k = 0; k < N; k++) {
    const a = on(r0, k), b = on(r0, k + 1), c = on(r1, k + 1), d = on(r1, k), mid = on(1, k + 0.5);
    m.quad([...a, y0], [...b, y0], [...c, y1], [...d, y1], [mid[0] - C[0], r0 - r1, -(mid[1] - C[1])], color);
  }
}
/** A level ring between two radii. */
function ring(m: Mesh, r0: number, r1: number, y: number, up: boolean, color: Rgb): void {
  for (let k = 0; k < N; k++) m.quad([...on(r0, k), y], [...on(r1, k), y], [...on(r1, k + 1), y], [...on(r0, k + 1), y], [0, up ? 1 : -1, 0], color);
}
/** Glazing round the drum in panes, `rows` high. */
function glazing(m: Mesh, r: number, y0: number, y1: number, rows: number, step = 1): void {
  const code = paneCode(SEED, 2.2);
  for (let k = 0; k < N; k += step) {
    const { f, len } = faceOf(on(r, k), on(r, k + step));
    for (let j = 0; j < rows; j++) wallQuad(m, f, 0, len, y0 + ((y1 - y0) * j) / rows, y0 + ((y1 - y0) * (j + 1)) / rows, 0, GLASS, code, PANE_UV);
  }
}

export const philharmonicDrum: Landmark = (_f, env, out) => {
  const D = deckLevel(env), w = out.walls;
  // The glazed ground floor, set back behind the columns.
  glazing(w, 28, D, D + 5.2, 2, 2);
  // The ring terrace on its columns: soffit, pale edge, floor.
  ring(w, 28, 36.5, D + 5.2, false, shade(PALE, 0.72));
  band(w, 36.5, D + 5.2, 36.5, D + 6.4, PALE);
  ring(out.roofs, 32.5, 36.5, D + 6.4, true, linear(shade(PALE, 0.9)));
  // The low glazed storey behind the terrace, and the pale band over it.
  glazing(w, 32.5, D + 6.4, D + 9.6, 1);
  ring(w, 32.5, 34.2, D + 9.6, false, shade(PALE, 0.75));
  band(w, 34.2, D + 9.6, 34.2, D + 10.9, PALE);
  ring(out.roofs, 32.8, 34.2, D + 10.9, true, linear(shade(PALE, 0.9)));
  // The tall glass wall of the foyer.
  glazing(w, 32.8, D + 10.9, D + 21.2, 5);
  // The roof: a disc wider than the drum, its underside sloping out to a grey edge.
  band(w, 32.8, D + 21.2, 37.8, D + 22.1, shade(GREY, 0.8));
  band(w, 37.8, D + 22.1, 38.2, D + 24.2, GREY);
  band(out.roofs, 38.2, D + 24.2, 34, D + 24.9, linear(GREY));
  cap(out.roofs, ringRegion(Array.from({ length: N }, (_, k) => on(34, k))), D + 24.9, true, linear(shade(GREY, 0.92)));
  // Round dark columns under the terrace.
  for (let k = 0; k < N; k += 4) {
    const { f } = faceOf(on(34, k), on(34, k + 1));
    for (const [hx, hd] of [[0.42, 0.28], [0.28, 0.42]]) block(w, f, -hx, hx, -hd, hd, D, D + 5.2, DARK);
    solidIn(out.solids, f, -0.4, 0.4, -0.4, 0.4, D, D + 5.2);
  }
  if (out.rail) {
    for (const [r, y] of [[36.2, D + 6.4], [34, D + 10.9]]) {
      for (let k = 0; k < N; k++) {
        const { f, len } = faceOf(on(r, k), on(r, k + 1));
        railQuad(out.rail, f, 0, 0, len, 0, y, y + 1, hex('#6d7072'), 0);
      }
    }
  }
  if (out.detail) {
    // The advertising screen on the glass toward the junction with Kostava Street.
    const a = Math.atan2(1533 - C[1], -1243 - C[0]), p: Pt = [C[0] + 33.4 * Math.cos(a), C[1] + 33.4 * Math.sin(a)];
    const { f } = faceOf(p, [p[0] - Math.sin(a), p[1] + Math.cos(a)]);
    box(out.detail, f, -5.5, 5.5, -2, 0.5, D + 12.4, D + 19.6, hex('#26282b'));
    box(out.detail, f, -5.3, 5.3, 0.5, 0.53, D + 12.6, D + 19.4, hex('#b8453c'));
  }
};

/** The stair tower west of the drum: pale stone, open landings zigzagging up its west side, a slab over it. */
export const philharmonicStairs: Landmark = (_f, env, out) => {
  const D = deckLevel(env), H = D + 23.5, clad = plainCode(SEED, MAT.cladding);
  const T: Pt[] = oriented([[-1355.9, 1561.9], [-1347, 1560], [-1338, 1592], [-1345.5, 1593.5], [-1353.9, 1579.1]], true);
  const low = Math.min(...T.map((p) => env.ground(p[0], p[1]))) - 0.6;
  T.forEach((a, i) => {
    const { f, len } = faceOf(a, T[(i + 1) % T.length]);
    wallQuad(out.walls, f, 0, len, low, H, 0, BEIGE, clad, [0, len / 3, 0, (H - low) / 3.1]);
  });
  const mid: Pt = [T.reduce((s, p) => s + p[0], 0) / T.length, T.reduce((s, p) => s + p[1], 0) / T.length];
  const eaves = T.map(([x, y]): Pt => { const d = Math.hypot(x - mid[0], y - mid[1]); return [x + ((x - mid[0]) / d) * 2, y + ((y - mid[1]) / d) * 2]; });
  cap(out.roofs, ringRegion(eaves), H + 1.4, true, linear(shade(GREY, 0.9)));
  cap(out.walls, ringRegion(eaves), H, false, shade(GREY, 0.7));
  eaves.forEach((a, i) => { const { f, len } = faceOf(a, eaves[(i + 1) % eaves.length]); wallQuad(out.walls, f, 0, len, H, H + 1.4, 0, GREY, plainCode(SEED, MAT.flat), [0, 1, 0, 1]); });
  // The flights: six landings, each joined to the next by a sloping slab.
  const { f, len } = faceOf([-1353.9, 1579.1], [-1355.9, 1561.9]), rise = 3.3, x0 = 3, x1 = len - 3;
  for (let i = 0; i < 6; i++) {
    const y = D + 5 + i * rise - 1.5, [a, b] = i % 2 ? [x1, x0] : [x0, x1];
    const at = (x: number, d: number, h: number): [number, number, number] => [f.o[0] + f.tx * x + f.nx * d, f.o[1] + f.ty * x + f.ny * d, h];
    box(out.walls, f, Math.min(a, a + Math.sign(a - b) * 1.5), Math.max(a, a + Math.sign(a - b) * 1.5), 0, 1.7, y - 0.2, y + 0.9, PALE);
    if (i === 5) break;
    out.walls.quad(at(a, 1.7, y - 0.2), at(b, 1.7, y + rise - 0.2), at(b, 1.7, y + rise + 0.9), at(a, 1.7, y + 0.9), [f.nx, 0, -f.ny], PALE);
    out.walls.quad(at(a, 0, y - 0.2), at(b, 0, y + rise - 0.2), at(b, 1.7, y + rise - 0.2), at(a, 1.7, y - 0.2), [0, -1, 0], shade(PALE, 0.7));
    out.walls.quad(at(a, 0, y), at(b, 0, y + rise), at(b, 1.7, y + rise), at(a, 1.7, y), [0, 1, 0], shade(PALE, 0.9));
  }
};

const KOSTAVA: Pt[] = [[-1267.9, 1548], [-1282, 1573.2], [-1295.6, 1597.6], [-1302, 1609], [-1303.6, 1611.6], [-1304.2, 1612.6], [-1324, 1639.9]];
const isKostava = (a: Pt, b: Pt): boolean => [a, b].every((p) => KOSTAVA.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5));

/** The deck: paved, granite at its edges, dark shopfronts under it along Kostava Street. */
export const philharmonicDeck: Landmark = (f, env, out) => {
  const D = deckLevel(env), stone = plainCode(SEED, MAT.cladding), R = oriented(f.outer, true);
  cap(out.roofs, ringRegion(R), D, true, linear(PAVING));
  R.forEach((a, i) => {
    const b = R[(i + 1) % R.length], { f: fr, len } = faceOf(a, b);
    const low = Math.min(env.ground(a[0], a[1]), env.ground(b[0], b[1])) - 0.6;
    if (len < 0.05 || low > D) return;
    if (isKostava(a, b)) {
      const n = Math.max(1, Math.round(len / 4.5));
      for (let k = 0; k < n; k++) wallQuad(out.walls, fr, (len * k) / n, (len * (k + 1)) / n, low, D, 0, shade(GLASS, 0.5), paneCode(SEED + k, 4.5, 16), PANE_UV);
    } else wallQuad(out.walls, fr, 0, len, low, D, 0, GRANITE, stone, [0, len / 3, 0, (D - low) / 3.1]);
  });
};

/** The deck's edge standing out over the pavement of Kostava Street, on square piers, with a railing along the top. */
export const philharmonicEdge: Landmark = (f, env, out) => {
  const D = deckLevel(env), R = oriented(f.outer, true), stone = plainCode(SEED, MAT.cladding);
  cap(out.roofs, ringRegion(R), D, true, linear(PAVING));
  cap(out.walls, ringRegion(R), D - 1.5, false, shade(GRANITE, 0.55));
  R.forEach((a, i) => {
    const b = R[(i + 1) % R.length], { f: fr, len } = faceOf(a, b);
    if (len < 0.05 || isKostava(a, b)) return;
    wallQuad(out.walls, fr, 0, len, D - 1.5, D, 0, GRANITE, stone, [0, len / 3, 0, 0.5]);
    if (out.rail) railQuad(out.rail, fr, 0, -0.15, len, -0.15, D, D + 1, hex('#3a3c3e'), 0);
    if (len < 8) return;
    for (let x = 3; x < len - 1; x += 6) {
      const g = env.ground(fr.o[0] + fr.tx * x - fr.nx, fr.o[1] + fr.ty * x - fr.ny);
      block(out.walls, fr, x - 0.3, x + 0.3, -1.3, -0.7, g - 0.4, D - 1.5, shade(GRANITE, 0.8));
      solidIn(out.solids, fr, x - 0.3, x + 0.3, -1.3, -0.7, g - 0.4, D - 1.5);
    }
  });
};
