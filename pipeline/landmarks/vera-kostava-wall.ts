// The retaining wall on the west side of Merab Kostava Street, where Iakob Nikoladze Street climbs away from it: grey
// slabs with a parapet along the ramp, a half-round niche at its high north end, and behind the ramp a lower wall with
// a restaurant's dark windows in it. The map has only a shed there. Read from Google's street photographs of April
// 2025 and October 2026; sizes are estimates.
import { MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { oriented } from '../../src/shared/geom.ts';
import { box, cap, hex, linear, shade } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { PANE_UV, faceOf, outward, p3, paneCode, plainCode, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const SEED = 91, SLAB = hex('#a5a19a'), COPING = hex('#aeaba3'), GLASS = hex('#2f3436');
/** The foot of the wall along Kostava Street, south to north, each with how far back its top reaches. */
const FOOT: [Pt, number][] = [[[-1458.4, 1924.5], 2], [[-1464.8, 1944.9], 2.8], [[-1471.1, 1966.5], 5], [[-1479, 1986], 7], [[-1484, 1996], 7]];
/** The wall behind the ramp. */
const UPPER: Pt[] = [[-1465.5, 1905], [-1470.5, 1921], [-1479, 1945]];

/** A point of the foot, moved `d` metres back from the street (less than nothing: toward it). */
const back = (k: number, d: number): Pt => {
  const a = FOOT[Math.max(0, k - 1)][0], b = FOOT[Math.min(FOOT.length - 1, k + 1)][0], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [FOOT[k][0][0] - ((b[1] - a[1]) / l) * d, FOOT[k][0][1] + ((b[0] - a[0]) / l) * d];
};
/** Along the ramp the map has no pavement, and the two streets' asphalt would run together up the wall: as far as this point the wall brings a strip of its own. */
const PAVED = 2, PAVE = 2.1;
/** Where the ordinary ground is left out: under that strip, and under the top of the wall. */
export const kostavaWallPit = (): Pt[][] => [[
  ...FOOT.slice(0, PAVED + 1).map((_, k) => back(k, -PAVE)),
  ...FOOT.slice(PAVED).map(([p]) => p),
  ...FOOT.map(([, d], k) => back(k, d - 0.3)).reverse(),
]];

export const kostavaWall: Landmark = (_f, env, out) => {
  const code = plainCode(SEED, MAT.cladding), H = (p: Pt): number => env.ground(p[0], p[1]);
  // Every stretch is drawn from south to north, so that it faces east, to the street.
  const tops = FOOT.map(([, d], k) => Math.max(H(back(k, d + 1)), H(FOOT[k][0]) + 0.6) + 0.15);
  for (let k = 1; k < tops.length; k++) tops[k] = Math.max(tops[k], tops[k - 1]);
  /** A sloping-topped stretch of wall from a to b, slab joints every 1.5 m, with a parapet. */
  const stretch = (a: Pt, b: Pt, ta: number, tb: number, parapet: boolean): void => {
    const { f: fr, len } = faceOf(a, b), low = Math.min(H(a), H(b)) - 3, n = Math.max(1, Math.round(len / 1.5));
    for (let i = 0; i < n; i++) {
      const x0 = (len * i) / n, x1 = (len * (i + 1)) / n, y0 = ta + ((tb - ta) * i) / n, y1 = ta + ((tb - ta) * (i + 1)) / n;
      out.walls.quad(p3(fr, x0, 0, low), p3(fr, x1, 0, low), p3(fr, x1, 0, y1), p3(fr, x0, 0, y0), outward(fr), shade(SLAB, 0.95 + 0.1 * ((i * 7) % 3) / 2),
        { uv: [[x0 / 3, 0], [x1 / 3, 0], [x1 / 3, (y1 - low) / 3.1], [x0 / 3, (y0 - low) / 3.1]], a: code.a, b: code.b });
      const y = Math.max(y0, y1);
      if (!parapet) { box(out.walls, fr, x0, x1, -0.5, 0.1, Math.min(y0, y1) - 0.1, y + 0.18, COPING); continue; }
      box(out.walls, fr, x0, x1, -0.35, 0.05, Math.min(y0, y1) - 0.1, y + 0.15, COPING);
      box(out.walls, fr, x0, x1, -0.35, 0.05, y + 0.72, y + 0.95, COPING);
      if (out.detail) for (let q = 0; q < 3; q++) box(out.detail, fr, x0 + 0.15 + q * 0.5, x0 + 0.4 + q * 0.5, -0.27, -0.03, y + 0.15, y + 0.72, shade(SLAB, 0.9), false);
    }
  };
  for (let k = 1; k < FOOT.length; k++) {
    stretch(FOOT[k - 1][0], FOOT[k][0], tops[k - 1], tops[k], true);
    const ring = oriented([FOOT[k - 1][0], FOOT[k][0], back(k, FOOT[k][1]), back(k - 1, FOOT[k - 1][1])], true);
    cap(out.roofs, ringRegion(ring), (tops[k] + tops[k - 1]) / 2 - 0.05, true, linear(hex('#7d7a74')));
  }
  for (let k = 1; k <= PAVED; k++) {
    const a = back(k - 1, -PAVE), b = back(k, -PAVE), za = H(a) + 0.14, zb = H(b) + 0.14, { f: fr, len } = faceOf(a, b);
    const n = Math.round(len / 2), g = (t: number): number => za + (zb - za) * t, w = (p: Pt, q: Pt, t: number, z: number): [number, number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, z];
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      out.walls.quad(w(a, b, t0, g(t0)), w(a, b, t1, g(t1)), w(FOOT[k - 1][0], FOOT[k][0], t1, g(t1)), w(FOOT[k - 1][0], FOOT[k][0], t0, g(t0)), [0, 1, 0], shade(hex('#8f8a82'), i % 2 ? 1 : 0.96));
      out.walls.quad(p3(fr, t0 * len, 0, g(t0) - 0.5), p3(fr, t1 * len, 0, g(t1) - 0.5), p3(fr, t1 * len, 0, g(t1)), p3(fr, t0 * len, 0, g(t0)), outward(fr), COPING);
    }
  }
  // The north end, turned back into the slope.
  const last = FOOT.length - 1;
  stretch(FOOT[last][0], back(last, FOOT[last][1] + 4), tops[last], tops[last], false);
  // The niche: a ring of long stones round a dark half-circle, near the north end.
  {
    const { f: fr, len } = faceOf(FOOT[last - 1][0], FOOT[last][0]), c = len * 0.45, r = 3, spring = H([-1481.5, 1991]) + 0.2, n = 16;
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI, t1 = ((i + 1) / n) * Math.PI;
      const P = (t: number, q: number, z: number): ReturnType<typeof p3> => p3(fr, c - Math.cos(t) * q, z, spring + Math.sin(t) * q);
      out.walls.quad(P(t0, r, 0.25), P(t1, r, 0.25), P(t1, r + 0.9, 0.25), P(t0, r + 0.9, 0.25), outward(fr), shade(COPING, i % 2 ? 1.04 : 0.93));
      out.walls.quad(p3(fr, c - Math.cos(t0) * r, 0.04, spring - 1), p3(fr, c - Math.cos(t1) * r, 0.04, spring - 1), P(t1, r, 0.04), P(t0, r, 0.04), outward(fr), hex('#4f4d4a'));
    }
  }
  // Behind the ramp: 3.6 m of wall, the restaurant's windows at its south end.
  for (let k = 1; k < UPPER.length; k++) {
    const a = UPPER[k - 1], b = UPPER[k], ta = H(a) + 3.6, tb = H(b) + 3.6;
    stretch(a, b, ta, tb, false);
    if (k !== 1) continue;
    const { f: fr, len } = faceOf(a, b), g = Math.min(H(a), H(b));
    for (let x = 1; x + 2.6 < len; x += 3.4) wallQuad(out.walls, fr, x, x + 2.6, g + 0.9, g + 2.7, 0.05, GLASS, paneCode(SEED, 2.6, 16), PANE_UV);
  }
};
