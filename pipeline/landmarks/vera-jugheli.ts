// Medea Jugheli Street, below the Hilton: the blue hall with its slanted concrete fins at the foot of the street, and the
// white building up the slope with bundles of brown slats across its windows. Read from Google's street photographs of
// April 2025; sizes are estimates.
import { MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, hex, shade } from '../lib/buildings.ts';
import { PANE_UV, faceOf, outward, p3, paneCode, plainCode, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const SEED = 173;
const BLUE = hex('#4b77a2'), CONCRETE = hex('#b9b6b0'), GLASS = hex('#4a555c');

/** The hall's street side, west end to east end. */
const HALL_W: Pt = [-1106.3, 1894.4], HALL_E: Pt = [-1064, 1894.1];
export const blueHall: Landmark = (_f, env, out, generate) => {
  const { f: fr, len } = faceOf(HALL_W, HALL_E), H = (x: number): number => env.ground(...(p3(fr, x, 0.5, 0).slice(0, 2) as Pt));
  generate({ tidy: true, skip: (a, b) => Math.abs(a[1] - 1894.2) < 0.5 && Math.abs(b[1] - 1894.2) < 0.5 });
  const lo = Math.min(H(0), H(len)), g = (H(0) + H(len)) / 2, top = g + 10.8, y0 = g + 2.9, y1 = g + 9.6, panel = 6.5;
  wallQuad(out.walls, fr, 0, len, lo - 1, top, 0, BLUE, plainCode(SEED, MAT.plaster), [0, len / 3, 0, 3.5]);
  // Tall windows between fins that stand out further at the head than at the foot.
  const n = 16, end = len - panel, w = end / n;
  for (let i = 0; i < n; i++) {
    for (const [a, b] of [[y0 + 0.2, g + 6], [g + 6.3, y1]]) wallQuad(out.walls, fr, i * w + 0.75, (i + 1) * w - 0.35, a, b, 0.05, GLASS, paneCode(SEED + i, 2, 0), PANE_UV);
  }
  for (let i = 0; i <= n; i++) {
    const x = Math.max(0.15, i * w), c = shade(CONCRETE, i % 3 ? 1.02 : 0.94), foot = 0.45, head = 1.15;
    for (const e of [-0.15, 0.15]) {
      const k = Math.sign(e);
      out.walls.quad(p3(fr, x + e, 0, y0), p3(fr, x + e, foot, y0), p3(fr, x + e, head, y1 + 0.5), p3(fr, x + e, 0, y1 + 0.5), [k * fr.tx, 0, -k * fr.ty], shade(c, 0.9));
    }
    out.walls.quad(p3(fr, x - 0.15, foot, y0), p3(fr, x + 0.15, foot, y0), p3(fr, x + 0.15, head, y1 + 0.5), p3(fr, x - 0.15, head, y1 + 0.5), outward(fr), c);
  }
  box(out.walls, fr, 0, end, 0, 1.2, y1 + 0.5, top + 0.1, BLUE);
  // The blank pale panel at the east end, over a low blue foot.
  box(out.walls, fr, end + 0.2, len, 0, 0.5, g + 0.9, top + 0.1, hex('#c9c7c3'));
};

/** The white building's street side, foot of the slope last. */
const SLAT_S: Pt = [-1254.4, 1919], SLAT_N: Pt = [-1232.1, 1946.6];
export const slatted: Landmark = (_f, env, out, generate) => {
  generate({ tidy: true });
  const { f: fr, len } = faceOf(SLAT_S, SLAT_N), g = (env.ground(...SLAT_S) + env.ground(...SLAT_N)) / 2, BROWN = hex('#5d4236');
  // Bundles of upright slats, each run hung a little higher or lower than the next.
  for (const [x0, x1, y0, y1] of [[1, 4.4, 2.6, 8.2], [11, 17.5, 5.4, 10.2], [20, 24.6, 3.4, 7.2], [26.6, 34.4, 4.2, 10]]) {
    for (let x = x0, i = 0; x < Math.min(x1, len); x += 0.55, i++) {
      const drop = [0, 0.5, 0.2, 0.8, 0.35][i % 5];
      box(out.detail ?? out.walls, fr, x - 0.07, x + 0.07, 0.12, 0.3, g + y0 + drop, g + y1 - drop * 0.6, shade(BROWN, i % 2 ? 1.1 : 0.95));
    }
  }
};
