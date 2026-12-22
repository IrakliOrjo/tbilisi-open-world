// Iakob Nikoladze Street and Varaziskhevi Street: the Artizan hotel's front of brick fins at 14 Nikoladze Street, the
// white building beside it whose panels fold down to the pavement, and the restaurant pavilions of dark brick at
// 1 Varaziskhevi Street. Read from Google's street photographs of April and May 2025, the pavilions also from October
// 2022; sizes are estimates.
import { MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, hex, shade } from '../lib/buildings.ts';
import { PANE_UV, faceOf, outward, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const SEED = 131;
const BRICK = hex('#8c6d58'), MORTAR = hex('#c9b49c'), DARK = hex('#2f2d2c'), GLASS = hex('#39424a'), WHITE = hex('#ececea'), SEAM = hex('#8b8d8e');

/** The hotel's street front, north end to south end (two buildings on the map). */
const HOTEL_N: Pt = [-1622.5, 1769.8], HOTEL_S: Pt = [-1638.2, 1747.5];
export const artizan: Landmark = (_f, env, out, generate) => {
  generate({ tidy: true });
  const { f: fr, len } = faceOf(HOTEL_N, HOTEL_S), H = (p: Pt): number => env.ground(p[0], p[1]);
  const lo = Math.min(H(HOTEL_N), H(HOTEL_S)), g = (H(HOTEL_N) + H(HOTEL_S)) / 2;
  const OUT = 1.3, FLOOR = 4.1, STOREY = 3.1, code = plainCode(SEED, MAT.brick), flat = plainCode(SEED, MAT.flat);
  // The ground floor: glass between dark posts, back in the shade of the storeys above.
  wallQuad(out.walls, fr, 0, len, lo - 1, g + FLOOR, 0.05, DARK, flat, [0, len / 3, 0, 1]);
  const bays = 8;
  for (let i = 0; i < bays; i++) {
    const x0 = (len * i) / bays + 0.2, x1 = (len * (i + 1)) / bays - 0.2;
    if (i === 6) continue; // the dark doorway of the bar
    const base = H(p3(fr, (x0 + x1) / 2, 1, 0).slice(0, 2) as Pt) + 0.3;
    wallQuad(out.walls, fr, x0, x1, base, g + 3.3, 0.1, GLASS, paneCode(SEED + i, 3, 16), PANE_UV);
  }
  box(out.walls, fr, 0, len, 0, OUT, g + FLOOR - 0.35, g + FLOOR, DARK);
  // Three storeys of brick panels between light ledges and fins, a window in every third or so.
  const top = g + FLOOR + 3 * STOREY, n = Math.round(len / 0.95);
  wallQuad(out.walls, fr, 0, len, g + FLOOR, top, OUT - 0.45, BRICK, code, [0, len / 3, 0, 3]);
  for (const x of [0, len]) out.walls.quad(p3(fr, x, 0, g + FLOOR), p3(fr, x, OUT, g + FLOOR), p3(fr, x, OUT, top), p3(fr, x, 0, top), [fr.tx * (x ? 1 : -1), 0, -fr.ty * (x ? 1 : -1)], BRICK);
  for (let s = 0; s <= 3; s++) box(out.walls, fr, 0, len, 0, OUT + 0.06, g + FLOOR + s * STOREY - (s ? 0.12 : 0), g + FLOOR + s * STOREY + 0.12, MORTAR);
  for (let s = 0; s < 3; s++) {
    const y0 = g + FLOOR + s * STOREY + 0.12, y1 = y0 + STOREY - 0.24;
    for (let i = 0; i < n; i++) {
      const x = (len * i) / n, w = len / n, window = (i + s * 2) % 5 < 2, first = (i + s * 2) % 5 === 0;
      if (!(window && !first)) box(out.walls, fr, x - 0.05, x + 0.05, OUT - 0.45, OUT, y0, y1, MORTAR);
      if (first && i + 1 < n) {
        wallQuad(out.walls, fr, x + 0.12, x + 2 * w - 0.08, y0 + 0.15, y1, OUT - 0.4, GLASS, paneCode(SEED + i + s * 40, 2, 16), PANE_UV);
      } else if (!window) {
        // The panel is turned a little, so its two sides catch the light differently.
        const m = x + w * (i % 2 ? 0.35 : 0.65);
        for (const [a, da, b, db, k] of [[x + 0.05, OUT - 0.44, m, OUT - 0.12, 1.08], [m, OUT - 0.12, x + w - 0.05, OUT - 0.44, 0.88]] as const) {
          out.walls.quad(p3(fr, a, da, y0), p3(fr, b, db, y0), p3(fr, b, db, y1), p3(fr, a, da, y1), outward(fr), shade(BRICK, k),
            { uv: [[a / 3, 0], [b / 3, 0], [b / 3, 1], [a / 3, 1]], a: code.a, b: code.b });
        }
      }
    }
  }
  // The gilt door case of the entrance.
  box(out.walls, fr, len * 0.42, len * 0.42 + 2.2, 0, 0.35, lo - 0.5, g + 3.2, hex('#8a6a34'));
  solidIn(out.solids, fr, len * 0.42, len * 0.42 + 2.2, 0, 0.35, lo - 0.5, g + 3.2);
};

/** The white building's street front, north end to south end. */
const FOLD_N: Pt = [-1611.9, 1783.3], FOLD_S: Pt = [-1622.5, 1769.8];
export const folded: Landmark = (_f, env, out, generate) => {
  generate({ tidy: true });
  const { f: fr, len } = faceOf(FOLD_N, FOLD_S), H = (p: Pt): number => env.ground(p[0], p[1]);
  const lo = Math.min(H(FOLD_N), H(FOLD_S)), g = (H(FOLD_N) + H(FOLD_S)) / 2, OUT = 1.3, Y = g + 4.6, top = g + 13.6;
  const flat = plainCode(SEED, MAT.flat);
  wallQuad(out.walls, fr, 0, len, lo - 1, Y, 0.05, DARK, flat, [0, len / 3, 0, 1]);
  for (let i = 0; i < 5; i++) wallQuad(out.walls, fr, (len * i) / 5 + 0.1, (len * (i + 1)) / 5 - 0.1, g + 0.2, Y - 0.2, 0.09, GLASS, paneCode(SEED + i, 3, 16), PANE_UV);
  // The panelled storeys, flush with the hotel's.
  wallQuad(out.walls, fr, 0, len, Y, top, OUT, WHITE, flat, [0, len / 3, 0, 3]);
  for (const x of [0, len]) out.walls.quad(p3(fr, x, 0, Y), p3(fr, x, OUT, Y), p3(fr, x, OUT, top), p3(fr, x, 0, top), [fr.tx * (x ? 1 : -1), 0, -fr.ty * (x ? 1 : -1)], shade(WHITE, 0.95));
  box(out.walls, fr, 0, len, -0.2, OUT, top - 0.05, top + 0.1, WHITE);
  if (out.detail) {
    for (let x = 1.25; x < len - 0.3; x += 1.25) box(out.detail, fr, x - 0.02, x + 0.02, OUT, OUT + 0.02, Y, top, SEAM, false);
    for (let y = Y + 1.5; y < top; y += 1.5) box(out.detail, fr, 0, len, OUT, OUT + 0.02, y - 0.02, y + 0.02, SEAM, false);
  }
  // Small upright windows, scattered.
  for (const [x, y] of [[2.6, 1], [6.4, 1.1], [11.4, 1], [4, 4.1], [8.9, 4.2], [13.9, 4], [2.6, 7], [7.6, 7.1], [12.6, 7]]) {
    wallQuad(out.walls, fr, x, x + 0.95, Y + y, Y + y + 1.7, OUT + 0.03, GLASS, paneCode(SEED + Math.round(x), 1, 16), PANE_UV);
  }
  // The fold: from the edge of the storeys the panels lean back and down to one low point by the wall.
  const A = p3(fr, 0, OUT, Y), B = p3(fr, len, OUT, Y), tip = p3(fr, len * 0.62, 0.35, H(p3(fr, len * 0.62, 1, 0).slice(0, 2) as Pt) + 0.25), back = p3(fr, 0, 0.12, Y - 0.6), end = p3(fr, len, 0.12, Y - 0.2);
  const face = outward(fr), down: [number, number, number] = [face[0] * 0.7, -0.7, face[2] * 0.7];
  out.walls.tri(A, tip, B, down, shade(WHITE, 0.97));
  out.walls.tri(A, back, tip, down, shade(WHITE, 0.82));
  out.walls.tri(B, tip, end, down, shade(WHITE, 0.88));
  if (out.detail) for (let k = 1; k < 9; k++) {
    // Joints between the panels, fanning out from the tip.
    const t = k / 9, q = (w: number): ReturnType<typeof p3> => {
      const x = A[0] + (B[0] - A[0]) * (t + w), y = A[1] + (B[1] - A[1]) * (t + w);
      return [x + fr.nx * 0.02, y + fr.ny * 0.02, A[2]];
    };
    out.detail.tri(q(-0.002), [tip[0] + fr.nx * 0.03, tip[1] + fr.ny * 0.03, tip[2]], q(0.002), down, SEAM);
  }
};

/** The pavilions' street side, south end to north end. */
const PAV: Pt[] = [[-1775.6, 1981.1], [-1771.7, 2001.1], [-1765.9, 2010.4], [-1758.7, 2015.4]];
export const pavilions: Landmark = (_f, env, out, generate) => {
  generate({ tidy: true });
  const code = plainCode(SEED, MAT.brick), flat = plainCode(SEED, MAT.flat);
  let k = 0;
  for (let i = 1; i < PAV.length; i++) {
    const { f: fr, len } = faceOf(PAV[i - 1], PAV[i]), n = Math.max(1, Math.round(len / 7));
    for (let j = 0; j < n; j++, k++) {
      // A row of boxes with a big window each, the one in the middle taller and black.
      const x0 = (len * j) / n + 0.35, x1 = (len * (j + 1)) / n - 0.35, black = k === 2, d = black ? 1.6 : 1.1, c = black ? hex('#25272a') : shade(hex('#75544a'), k % 2 ? 1.06 : 0.95);
      const g = env.ground(...(p3(fr, (x0 + x1) / 2, 0.5, 0).slice(0, 2) as Pt)), top = g + (black ? 5 : 4.1);
      wallQuad(out.walls, fr, x0, x1, g - 1.5, top, d, c, black ? flat : code, [x0 / 3, x1 / 3, 0, (top - g + 1.5) / 3.1]);
      for (const x of [x0, x1]) {
        const s = x === x0 ? -1 : 1;
        out.walls.quad(p3(fr, x, -0.3, g - 1.5), p3(fr, x, d, g - 1.5), p3(fr, x, d, top), p3(fr, x, -0.3, top), [fr.tx * s, 0, -fr.ty * s], shade(c, 0.9));
      }
      box(out.walls, fr, x0, x1, -0.6, d + 0.05, top - 0.12, top + 0.12, shade(c, 0.8));
      wallQuad(out.walls, fr, x0 + (x1 - x0) * 0.2, x1 - (x1 - x0) * 0.2, g + 0.5, top - 0.7, d + 0.03, GLASS, paneCode(SEED + k, 4, 0), PANE_UV);
      solidIn(out.solids, fr, x0, x1, 0, d, g - 1, top);
    }
  }
};
