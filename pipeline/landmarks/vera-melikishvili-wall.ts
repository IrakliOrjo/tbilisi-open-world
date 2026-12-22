// The long stone wall on the south side of Petre Melikishvili Avenue between the bank and Vasil Petriashvili
// Street: dark rough blocks with shops in half-round arches, a stone balustrade along the top, and the terrace of
// the old brick house behind it. Read from Google's street photographs of April 2025; sizes are estimates.
import { MAT } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, cap, hex, linear, shade } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { PANE_UV, faceOf, outward, p3, paneCode, plainCode, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const SEED = 83, STONE = hex('#77716a'), COPING = hex('#a39c8f'), GLASS = hex('#59656b');
/** The wall's face, from Petriashvili Street west: the arcade, then the plain wall below the brick house. */
const E: Pt = [-1703.5, 1685.9], M: Pt = [-1737.4, 1697.4], W: Pt = [-1788, 1714];
const TALL = 4.5;

export const melikishviliWall: Landmark = (f, env, out) => {
  const code = plainCode(SEED, MAT.stone), H = (p: Pt): number => env.ground(p[0], p[1]);
  const grounds = [E, M, W].map(H), top = Math.max(grounds[0], grounds[1]) + TALL;
  /** One stretch of wall with arches at `centres`: [centre, half-width, a gate or a shop]. */
  const stretch = (a: Pt, b: Pt, arches: [number, number, boolean][]): void => {
    const { f: fr, len } = faceOf(a, b), low = Math.min(H(a), H(b)) - 0.6;
    const face = (x0: number, x1: number, y0: number, y1: number, z0 = y0, z1 = y1): void => {
      out.walls.quad(p3(fr, x0, 0, y0), p3(fr, x1, 0, z0), p3(fr, x1, 0, z1), p3(fr, x0, 0, y1), outward(fr), STONE,
        { uv: [[x0 / 3, (y0 - low) / 3.1], [x1 / 3, (z0 - low) / 3.1], [x1 / 3, (z1 - low) / 3.1], [x0 / 3, (y1 - low) / 3.1]], a: code.a, b: code.b });
    };
    let x = 0;
    for (const [c, r, gate] of arches) {
      const g = env.ground(...(p3(fr, c, 0.3, 0).slice(0, 2) as Pt)), spring = g + (gate ? 1.5 : 0.8), n = 12;
      face(x, c - r, low, top);
      const y = (t: number): number => spring + Math.sqrt(Math.max(0, r * r - t * t));
      for (let i = 0; i < n; i++) {
        const t0 = -r * Math.cos((i / n) * Math.PI), t1 = -r * Math.cos(((i + 1) / n) * Math.PI);
        face(c + t0, c + t1, y(t0), top, y(t1), top);
        // The arch's own thickness, and a ring of larger blocks standing a little proud round it.
        out.walls.quad(p3(fr, c + t0, 0, y(t0)), p3(fr, c + t1, 0, y(t1)), p3(fr, c + t1, -0.7, y(t1)), p3(fr, c + t0, -0.7, y(t0)), [0, -1, 0], shade(STONE, 0.7));
        const k = (r + 0.55) / r, o0 = spring + (y(t0) - spring) * k, o1 = spring + (y(t1) - spring) * k;
        out.walls.quad(p3(fr, c + t0, 0.08, y(t0)), p3(fr, c + t1, 0.08, y(t1)), p3(fr, c + t1 * k, 0.08, o1), p3(fr, c + t0 * k, 0.08, o0), outward(fr), shade(STONE, i % 2 ? 1.12 : 0.96));
      }
      for (const s of [-1, 1]) out.walls.quad(p3(fr, c + s * r, 0, low), p3(fr, c + s * r, -0.7, low), p3(fr, c + s * r, -0.7, spring), p3(fr, c + s * r, 0, spring), [-s * fr.tx, 0, s * fr.ty], shade(STONE, 0.8));
      wallQuad(out.walls, fr, c - r, c + r, low, spring + r, -0.7, gate ? hex('#2c2a28') : GLASS, gate ? plainCode(SEED, MAT.flat) : paneCode(SEED, r * 2, 16), PANE_UV);
      x = c + r;
    }
    face(x, len, low, top);
    // Coping, balusters and rail.
    box(out.walls, fr, 0, len, -0.5, 0.15, top, top + 0.2, COPING);
    box(out.walls, fr, 0, len, -0.32, -0.02, top + 0.85, top + 1.02, COPING);
    if (out.detail) for (let p = 0.2; p < len; p += 0.42) box(out.detail, fr, p - 0.09, p + 0.09, -0.26, -0.08, top + 0.2, top + 0.85, shade(COPING, 0.92), false);
    for (let p = 0.3; p < len; p += 5) box(out.walls, fr, p - 0.3, p + 0.3, -0.42, 0.06, top + 0.2, top + 1.08, COPING);
  };
  stretch(E, M, [[4.5, 1.7, false], [11.5, 2.2, false], [18.5, 2.2, false], [25.5, 2.2, false], [32, 2, false]]);
  stretch(M, W, [[9, 1.5, true]]);
  // The terrace behind the balustrade, back to the houses.
  const back = (p: Pt, d: number): Pt => { const { f: fr } = faceOf(E, W); return [p[0] - fr.nx * d, p[1] - fr.ny * d]; };
  cap(out.roofs, ringRegion(oriented([E, M, W, back(W, 8), back(M, 7), back(E, 5)], true)), top + 0.02, true, linear(hex('#8f8a80')));
  for (const [a, b] of [[back(E, 5), E], [W, back(W, 8)]] as [Pt, Pt][]) {
    const { f: fr, len } = faceOf(a, b), low = Math.min(H(a), H(b)) - 0.6;
    wallQuad(out.walls, fr, 0, len, low, top, 0, STONE, code, [0, len / 3, 0, (top - low) / 3.1]);
  }
  void f;
};
