// Shadrevani, 1 Vasil Petriashvili Street, behind its long brick garden wall: thin old bricks on a rendered foot,
// with piers that end in small gables over round-headed niches. The wall is read from street photographs of May 2018
// (nothing newer shows it; Google's April 2025 picture shows only its corner on Melikishvili Avenue); sizes are
// estimates. The house stands out of sight behind the trees and is the generator's.
import { MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { block, box, hex, shade } from '../lib/buildings.ts';
import { faceOf, outward, p3, plainCode, solidIn } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const BRICK = hex('#8d7560'), FOOT = hex('#a19a8d'), NICHE = hex('#3d332b');
/** The wall along the street, uphill end first (OSM way 1462868077): the street is on its right. */
const A: Pt = [-1717, 1629], B: Pt = [-1693, 1675];

export const shadrevani: Landmark = (_f, env, out, generate) => {
  generate({ tidy: true });
  const { f, len } = faceOf(A, B), code = plainCode(91, MAT.brick), n = Math.round(len / 5.2), step = len / n;
  const g = (x: number): number => { const p = p3(f, x, 0.3, 0); return env.ground(p[0], p[1]); };
  for (let i = 0; i < n; i++) {
    const x0 = i * step, x1 = x0 + step, y0 = g(x0), y1 = g(x1), low = Math.min(y0, y1) - 0.5, top = Math.max(y0, y1) + 2.9;
    for (const [d, dir] of [[0, 1], [-0.4, -1]]) {
      const n3 = outward(f).map((v) => v * dir) as [number, number, number];
      out.walls.quad(p3(f, x0, d, low), p3(f, x1, d, low), p3(f, x1, d, top), p3(f, x0, d, top), n3, BRICK,
        { uv: [[x0 / 3, 0], [x1 / 3, 0], [x1 / 3, (top - low) / 3.1], [x0 / 3, (top - low) / 3.1]], a: code.a, b: code.b });
    }
    box(out.walls, f, x0, x1, -0.45, 0.05, top, top + 0.1, shade(BRICK, 0.85));
    out.walls.quad(p3(f, x0, 0.07, y0 - 0.4), p3(f, x1, 0.07, y1 - 0.4), p3(f, x1, 0.07, y1 + 1), p3(f, x0, 0.07, y0 + 1), outward(f), FOOT);
    solidIn(out.solids, f, x0, x1, -0.4, 0, low, top);
  }
  for (let i = 0; i <= n; i++) {
    const x = Math.min(len - 0.6, Math.max(0.6, i * step)), y = g(x), top = y + 3.5;
    block(out.walls, f, x - 0.6, x + 0.6, -0.5, 0.14, y - 0.5, top, shade(BRICK, 1.45));
    // The gable: a small ridge from front to back.
    const e = 0.75, peak = top + 0.5, dark = shade(BRICK, 0.8);
    for (const s of [-1, 1]) out.walls.quad(p3(f, x + s * e, 0.24, top), p3(f, x + s * e, -0.6, top), p3(f, x, -0.6, peak), p3(f, x, 0.24, peak), [s * f.tx, 1, -s * f.ty], dark);
    out.walls.tri(p3(f, x - e, 0.24, top), p3(f, x + e, 0.24, top), p3(f, x, 0.24, peak), outward(f), shade(BRICK, 1.45));
    if (!out.detail) continue;
    box(out.detail, f, x - 0.22, x + 0.22, 0.14, 0.15, y + 2.35, y + 2.95, NICHE);
    out.detail.tri(p3(f, x - 0.22, 0.15, y + 2.95), p3(f, x + 0.22, 0.15, y + 2.95), p3(f, x, 0.15, y + 3.15), outward(f), NICHE);
  }
};
