// Vake Holy Trinity Church (ვაკის წმ. სამების ეკლესია), in its fenced garden on Ilia Chavchavadze Avenue, just
// west of the Czech Embassy. Read from a visitor's street photographs of October 2024 and visitors' photographs
// of the church in 2025; sizes are estimates.
//
// A small Georgian cross-domed church of cream ashlar: four tall arms under grey metal gable roofs, lower corner
// rooms under lean-to roofs between them, an eight-sided drum with tall slit windows at the crossing under a
// pointed metal roof and a cross, and an arched porch at the west end. Along the avenue the garden is shut by a
// black iron railing (a prop, from the map's line) with two gates standing open: the pedestrians' gate, with a
// round cross on each leaf, and the drive. Just inside the first stands a small pale blue shrine under an
// arched copper roof, between two lanterns.
import { FINISH, FLOOR, MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, hex, linear, railQuad, shade } from '../lib/buildings.ts';
import type { Frame } from '../lib/buildings.ts';
import { plainCode, solidIn } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { P3, Rgb } from '../lib/mesh.ts';

const SEED = 61;
const STONE = hex('#cdbd9c'), PLINTH_STONE = hex('#a89c84'), DARK = hex('#2a2622');
const ROOF = linear(hex('#8d9194')), ROOF_UNDER = linear(hex('#5f6264'));
const IRON = hex('#1d1f1f'), GOLD = hex('#b08a3e'), PIER = hex('#8d8a83');

/** The church's own frame: x along its axis toward the altar (east-north-east), y across it (south-south-east). */
const C: Pt = [-3597.6, 2000.8];
const AX = [Math.sin((62 * Math.PI) / 180), Math.cos((62 * Math.PI) / 180)];
const AY = [AX[1], -AX[0]];
const P = (x: number, y: number, h: number): P3 => [C[0] + AX[0] * x + AY[0] * y, C[1] + AX[1] * x + AY[1] * y, h];
/** Which way a face looks, in game space, for a direction in the church's frame. */
const look = (x: number, y: number, up = 0): [number, number, number] => [AX[0] * x + AY[0] * y, up, -(AX[1] * x + AY[1] * y)];

/** A kit frame along a line from a to b: x from a toward b, d to the right of that. */
function along(a: Pt, b: Pt): Frame & { len: number } {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
  return { o: a, tx, ty, nx: ty, ny: -tx, len };
}
const Q = (f: Frame, x: number, d: number, h: number): P3 => [f.o[0] + f.tx * x + f.nx * d, f.o[1] + f.ty * x + f.ny * d, h];

export const trinity: Landmark = (_f, env, out) => {
  const corners: Pt[] = [[-6.6, -5.8], [6.6, -5.8], [6.6, 5.8], [-6.6, 5.8], [-8.8, -2.2], [-8.8, 2.2]].map(([x, y]) => { const p = P(x, y, 0); return [p[0], p[1]]; });
  const g = Math.min(...corners.map((p) => env.ground(p[0], p[1]))) + 0.35; // the floor, on a low plinth
  const low = g - 1.2;
  const L = 6.4, W = 5.6, A = 2.6; // half length, half breadth, half width of the arms
  const E1 = g + 5.0, E2 = g + 8.2, PITCH = Math.tan((28 * Math.PI) / 180), R2 = E2 + A * PITCH;
  const stone = plainCode(SEED, MAT.stone, FINISH.ashlar);

  /** A stretch of stone wall from (x0, y0) to (x1, y1) in the church frame, y0h to y1h up, looking `n` (a direction in the frame). */
  const wall = (x0: number, y0: number, x1: number, y1: number, h0: number, h1: number, n: [number, number], color = STONE): void => {
    const len = Math.hypot(x1 - x0, y1 - y0) / 3, v0 = (h0 - g) / FLOOR, v1 = (h1 - g) / FLOOR;
    out.walls.quad(P(x0, y0, h0), P(x1, y1, h0), P(x1, y1, h1), P(x0, y0, h1), look(n[0], n[1]), color,
      { uv: [[0, v0], [len, v0], [len, v1], [0, v1]], a: stone.a, b: stone.b });
  };
  /** A gable: a stone triangle from (x0, y0) to (x1, y1) at the eaves h0 up to the ridge h1 over its middle. */
  const gable = (x0: number, y0: number, x1: number, y1: number, h0: number, h1: number, n: [number, number]): void => {
    const len = Math.hypot(x1 - x0, y1 - y0) / 3, v0 = (h0 - g) / FLOOR, v1 = (h1 - g) / FLOOR;
    out.walls.quad(P(x0, y0, h0), P(x1, y1, h0), P((x0 + x1) / 2, (y0 + y1) / 2, h1), P((x0 + x1) / 2, (y0 + y1) / 2, h1), look(n[0], n[1]), STONE,
      { uv: [[0, v0], [len, v0], [len / 2, v1], [len / 2, v1]], a: stone.a, b: stone.b });
  };
  /** A sloping sheet of roof between four points, its top and its underside. */
  const sheet = (a: P3, b: P3, c: P3, d: P3, n: [number, number]): void => {
    out.roofs.quad(a, b, c, d, look(n[0], n[1], 1.6), ROOF);
    const dn = (p: P3): P3 => [p[0], p[1], p[2] - 0.1];
    out.roofs.quad(dn(a), dn(b), dn(c), dn(d), look(n[0], n[1], -1), ROOF_UNDER);
  };

  // ---- the plinth all round
  for (const [x0, y0, x1, y1, n] of [[-L, -W, L, -W, [0, -1]], [L, -W, L, W, [1, 0]], [L, W, -L, W, [0, 1]], [-L, W, -L, -W, [-1, 0]]] as [number, number, number, number, [number, number]][]) {
    const ox = n[0] * 0.15, oy = n[1] * 0.15;
    out.walls.quad(P(x0 + ox, y0 + oy, low), P(x1 + ox, y1 + oy, low), P(x1 + ox, y1 + oy, g), P(x0 + ox, y0 + oy, g), look(n[0], n[1]), PLINTH_STONE);
  }

  // ---- the walls: the low corner rooms to E1, the four arms to E2 with a gable at each end
  for (const s of [-1, 1]) {
    // The long sides (y = ±W): corner rooms at both ends, the cross arm in the middle.
    const n: [number, number] = [0, s];
    wall(-L, s * W, -A, s * W, low, E1, n);
    wall(-A, s * W, A, s * W, low, E2, n);
    wall(A, s * W, L, s * W, low, E1, n);
    gable(-A, s * W, A, s * W, E2, R2, n);
    // The ends (x = ±L).
    const m: [number, number] = [s, 0];
    wall(s * L, -W, s * L, -A, low, E1, m);
    wall(s * L, -A, s * L, A, low, E2, m);
    wall(s * L, A, s * L, W, low, E1, m);
    gable(s * L, -A, s * L, A, E2, R2, m);
    // The arms' own walls rising above the corner rooms.
    for (const t of [-1, 1]) {
      wall(t * A, s * W, t * A, s * A, E1 - 0.3, E2, [t, 0]); // the cross arm's sides
      wall(s * L, t * A, s * A, t * A, E1 - 0.3, E2, [0, t]); // the long arm's sides
    }
  }

  // ---- the roofs: a gable over each arm, lean-tos over the corner rooms
  const o = 0.35, dropO = o * PITCH;
  for (const t of [-1, 1]) {
    // Over the long arm (ridge along x).
    sheet(P(-L - o, t * (A + o), E2 - dropO), P(L + o, t * (A + o), E2 - dropO), P(L + o, 0, R2), P(-L - o, 0, R2), [0, t]);
    // Over the cross arm (ridge along y).
    sheet(P(t * (A + o), -W - o, E2 - dropO), P(t * (A + o), W + o, E2 - dropO), P(0, W + o, R2), P(0, -W - o, R2), [t, 0]);
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      // Sloping out from the long arm's side, down past the outer wall.
      const hi = E1 + 1.0, lo = E1 - 0.15;
      sheet(P(sx * A, sy * A, hi), P(sx * (L + o), sy * A, hi), P(sx * (L + o), sy * (W + o), lo), P(sx * A, sy * (W + o), lo), [0, sy]);
      // The little triangle of wall under it at the church's end.
      out.walls.quad(P(sx * L, sy * A, E1), P(sx * L, sy * W, E1), P(sx * L, sy * A, hi), P(sx * L, sy * A, hi), look(sx, 0), STONE);
    }
  }

  // ---- the drum at the crossing: eight sides, tall slit windows, a cornice and a pointed roof with a cross
  const r = 2.25, d0 = R2 - 0.6, D = R2 + 5.2, cone = D + 3.6;
  const ring = (rad: number, k: number): [number, number] => [Math.cos(((k + 0.5) / 8) * Math.PI * 2) * rad, Math.sin(((k + 0.5) / 8) * Math.PI * 2) * rad];
  for (let k = 0; k < 8; k++) {
    const [ax, ay] = ring(r, k), [bx, by] = ring(r, k + 1), mx = (ax + bx) / 2, my = (ay + by) / 2, ml = Math.hypot(mx, my);
    const n: [number, number] = [mx / ml, my / ml];
    wall(ax, ay, bx, by, d0, D, n);
    if (out.detail) {
      // A slit window in every face but one in three (the photographs show them on most sides).
      if (k % 3 !== 1) {
        const w = 0.16, cx = mx * 1.01, cy = my * 1.01, sl = Math.hypot(bx - ax, by - ay), tx = (bx - ax) / sl, ty = (by - ay) / sl;
        out.detail.quad(P(cx - tx * w, cy - ty * w, D - 3.9), P(cx + tx * w, cy + ty * w, D - 3.9), P(cx + tx * w, cy + ty * w, D - 1.1), P(cx - tx * w, cy - ty * w, D - 1.1), look(n[0], n[1]), DARK);
      }
    }
    // The cornice, standing a little out.
    const [cx0, cy0] = ring(r + 0.18, k), [cx1, cy1] = ring(r + 0.18, k + 1);
    out.walls.quad(P(cx0, cy0, D - 0.05), P(cx1, cy1, D - 0.05), P(cx1, cy1, D + 0.3), P(cx0, cy0, D + 0.3), look(n[0], n[1]), shade(STONE, 1.05));
    out.roofs.quad(P(ax, ay, D - 0.05), P(bx, by, D - 0.05), P(cx1, cy1, D - 0.05), P(cx0, cy0, D - 0.05), [0, -1, 0], linear(shade(STONE, 0.7)));
    // The roof: from just past the cornice to the point.
    const [rx0, ry0] = ring(r + 0.4, k), [rx1, ry1] = ring(r + 0.4, k + 1);
    out.roofs.quad(P(rx0, ry0, D + 0.2), P(rx1, ry1, D + 0.2), P(0, 0, cone), P(0, 0, cone), look(n[0], n[1], 0.9), ROOF);
    out.roofs.quad(P(rx0, ry0, D + 0.1), P(rx1, ry1, D + 0.1), P(cx1, cy1, D + 0.3), P(cx0, cy0, D + 0.3), look(n[0], n[1], -1), ROOF_UNDER);
  }
  // ---- the porch at the west end: a gabled stone porch with a round-arched opening
  const PX = -8.8, PH = g + 4.0, PA = 2.2, PR = PH + PA * PITCH;
  for (const t of [-1, 1]) {
    wall(PX, t * PA, -L, t * PA, low, PH, [0, t]);
    sheet(P(PX - 0.3, t * (PA + 0.3), PH - 0.3 * PITCH), P(-L, t * (PA + 0.3), PH - 0.3 * PITCH), P(-L, 0, PR), P(PX - 0.3, 0, PR), [0, t]);
  }
  wall(PX, PA, PX, -PA, low, PH, [-1, 0]);
  gable(PX, PA, PX, -PA, PH, PR, [-1, 0]);

  if (!out.detail) return;
  const detail = out.detail;
  /** A dark opening on a wall, a little out from it: a slit window or a doorway, with a round head. */
  const opening = (x: number, y: number, n: [number, number], w: number, h0: number, h1: number, color: Rgb = DARK): void => {
    const tx = -n[1], ty = n[0], ox = x + n[0] * 0.03, oy = y + n[1] * 0.03;
    detail.quad(P(ox - tx * w, oy - ty * w, h0), P(ox + tx * w, oy + ty * w, h0), P(ox + tx * w, oy + ty * w, h1), P(ox - tx * w, oy - ty * w, h1), look(n[0], n[1]), color);
    const seg = 6;
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI, a1 = ((k + 1) / seg) * Math.PI;
      detail.tri(P(ox, oy, h1), P(ox + tx * Math.cos(a0) * w, oy + ty * Math.cos(a0) * w, h1 + Math.sin(a0) * w), P(ox + tx * Math.cos(a1) * w, oy + ty * Math.cos(a1) * w, h1 + Math.sin(a1) * w), look(n[0], n[1]), color);
    }
  };
  // Slit windows high in every gable and down the arms' ends, low ones in the corner rooms.
  for (const s of [-1, 1]) {
    opening(0, s * W, [0, s], 0.22, E2 - 1.6, E2 + 0.2);
    opening(0, s * W, [0, s], 0.3, g + 1.6, g + 3.6);
    opening(L, 0, [1, 0], 0.22, E2 - 1.4, E2 + 0.4);
    opening(L, 0, [1, 0], 0.3, g + 1.8, g + 3.8);
    for (const x of [-4.5, 4.5]) opening(x, s * W, [0, s], 0.2, g + 2.0, g + 3.4);
  }
  opening(-L, 0, [-1, 0], 0.22, E2 - 1.4, E2 + 0.4);
  // The doors: the church's own inside the porch, and the porch's wide arch.
  opening(-L, 0, [-1, 0], 0.65, g, g + 2.3, hex('#3b2a20'));
  opening(PX, 0, [-1, 0], 1.15, g, g + 2.3, hex('#24201c'));
  // A cross carved over the main door's gable, a lighter stone.
  {
    const x = PX - 0.04, h = PH + 0.45, c = shade(STONE, 1.12);
    const n: [number, number] = [-1, 0];
    detail.quad(P(x, -0.07, h - 0.35), P(x, 0.07, h - 0.35), P(x, 0.07, h + 0.35), P(x, -0.07, h + 0.35), look(n[0], n[1]), c);
    detail.quad(P(x, -0.25, h + 0.05), P(x, 0.25, h + 0.05), P(x, 0.25, h + 0.19), P(x, -0.25, h + 0.19), look(n[0], n[1]), c);
  }
  // The cross on the drum: an upright and a bar, dark iron, and its gilt ball.
  {
    const cf: Frame = { o: [P(0, 0, 0)[0], P(0, 0, 0)[1]], tx: AY[0], ty: AY[1], nx: AY[1], ny: -AY[0] };
    box(detail, cf, -0.06, 0.06, -0.06, 0.06, cone - 0.2, cone + 1.4, IRON);
    box(detail, cf, -0.36, 0.36, -0.05, 0.05, cone + 0.85, cone + 0.97, IRON);
    box(detail, cf, -0.12, 0.12, -0.12, 0.12, cone - 0.05, cone + 0.2, GOLD);
  }
  solidIn(out.solids, { o: C, tx: AX[0], ty: AX[1], nx: AY[0], ny: AY[1] }, -L, L, -W, W, low, R2);
  solidIn(out.solids, { o: C, tx: AX[0], ty: AX[1], nx: AY[0], ny: AY[1] }, PX, -L, -PA, PA, low, PH);

  // ---- the gates in the railing along the avenue, both standing open into the garden
  const gate = (hinge: Pt, t: [number, number], leaf: number, medallion: boolean): void => {
    const gy = env.ground(hinge[0], hinge[1]);
    // The stone pier at the hinge, and the leaf swung in (north) square to the railing.
    const F = along(hinge, [hinge[0] + t[0], hinge[1] + t[1]]);
    box(detail, F, -0.28, 0.28, -0.28, 0.28, gy - 0.3, gy + 2.3, PIER);
    box(detail, F, -0.34, 0.34, -0.34, 0.34, gy + 2.3, gy + 2.42, shade(PIER, 1.1));
    // Swung 65 degrees in from shut, so the leaves (and their crosses) still show from the avenue.
    const sw = (65 * Math.PI) / 180;
    // Into the garden is north, away from the avenue, whichever way the leaf is hung.
    const ix = F.ny > 0 ? F.nx : -F.nx, iy = F.ny > 0 ? F.ny : -F.ny;
    const inward: Pt = [hinge[0] + (F.tx * Math.cos(sw) + ix * Math.sin(sw)) * leaf, hinge[1] + (F.ty * Math.cos(sw) + iy * Math.sin(sw)) * leaf];
    const Lf = along(hinge, inward);
    railQuad(out.rail ?? detail, Lf, 0.1, 0, leaf, 0, gy + 0.1, gy + 2.0, IRON, 0);
    box(detail, Lf, 0.1, leaf, -0.03, 0.03, gy + 1.95, gy + 2.05, IRON);
    box(detail, Lf, leaf - 0.05, leaf, -0.03, 0.03, gy + 0.05, gy + 2.05, IRON);
    if (medallion) {
      // A round gilt plate with a cross, in the middle of the leaf, on both faces.
      const m = leaf / 2, h = gy + 1.2, n = 12;
      for (const side of [-1, 1]) {
        const dd = side * 0.05, facing: [number, number, number] = [Lf.nx * side, 0, -Lf.ny * side];
        for (let k = 0; k < n; k++) {
          const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
          detail.tri(Q(Lf, m, dd, h), Q(Lf, m + Math.cos(a0) * 0.32, dd, h + Math.sin(a0) * 0.32), Q(Lf, m + Math.cos(a1) * 0.32, dd, h + Math.sin(a1) * 0.32), facing, GOLD);
        }
        box(detail, Lf, m - 0.03, m + 0.03, dd - 0.01, dd + 0.01, h - 0.25, h + 0.25, shade(GOLD, 0.6));
        box(detail, Lf, m - 0.18, m + 0.18, dd - 0.01, dd + 0.01, h + 0.02, h + 0.08, shade(GOLD, 0.6));
      }
    }
    solidIn(out.solids, Lf, 0.1, leaf, -0.05, 0.05, gy, gy + 2.0);
    solidIn(out.solids, F, -0.28, 0.28, -0.28, 0.28, gy, gy + 2.4);
  };
  const t1: [number, number] = [0.977, -0.214];
  const W1: Pt = [-3611.4, 1978.8];
  gate([W1[0] - t1[0] * 1.5, W1[1] - t1[1] * 1.5], t1, 1.4, true);
  gate([W1[0] + t1[0] * 1.5, W1[1] + t1[1] * 1.5], [-t1[0], -t1[1]], 1.4, true);
  const D1: Pt = [-3597.8, 1975.9], t2: [number, number] = [0.979, -0.205];
  gate([D1[0] - t2[0] * 2.5, D1[1] - t2[1] * 2.5], t2, 2.3, false);
  gate([D1[0] + t2[0] * 2.5, D1[1] + t2[1] * 2.5], [-t2[0], -t2[1]], 2.3, false);

  // ---- the shrine just inside the pedestrians' gate: pale blue under an arched copper roof, a lantern each side
  {
    const F = along([-3613.0, 1985.6], [-3610.4, 1985.0]), gy = env.ground(-3611.7, 1985.3);
    const blue = hex('#9db7c6'), copper = hex('#7b4a2c');
    box(detail, F, 0, F.len, -0.7, 0.7, gy - 0.2, gy + 1.9, blue);
    box(detail, F, 0.5, F.len - 0.5, 0.7, 0.72, gy + 0.6, gy + 1.6, hex('#3d3a36'));
    const seg = 8, R = 1.0, y0 = gy + 1.85;
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI, a1 = ((k + 1) / seg) * Math.PI;
      const p = (x: number, a: number): P3 => Q(F, x, Math.cos(a) * R, y0 + Math.sin(a) * R * 0.75);
      const mid = (a0 + a1) / 2, facing: [number, number, number] = [F.nx * Math.cos(mid), Math.sin(mid), -F.ny * Math.cos(mid)];
      detail.quad(p(-0.15, a0), p(F.len + 0.15, a0), p(F.len + 0.15, a1), p(-0.15, a1), facing, shade(copper, 0.85 + 0.2 * Math.sin(mid)));
      detail.quad(p(-0.15, a0), p(F.len + 0.15, a0), p(F.len + 0.15, a1), p(-0.15, a1), [-facing[0], -facing[1], -facing[2]], shade(copper, 0.5));
    }
    for (const x of [-0.9, F.len + 0.9]) {
      box(detail, F, x - 0.05, x + 0.05, -0.05, 0.05, gy - 0.2, gy + 2.3, IRON);
      box(detail, F, x - 0.14, x + 0.14, -0.14, 0.14, gy + 2.3, gy + 2.65, hex('#f2e6c4'));
      box(detail, F, x - 0.17, x + 0.17, -0.17, 0.17, gy + 2.65, gy + 2.73, IRON);
    }
    solidIn(out.solids, F, 0, F.len, -0.7, 0.7, gy, gy + 2.5);
  }
};

