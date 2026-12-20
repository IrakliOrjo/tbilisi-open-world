// The Embassy of the Czech Republic, 37 Ilia Chavchavadze Avenue, and its front on the avenue. Read from a
// visitor's street photographs of October 2024; sizes are estimates.
//
// The house stands well back in a garden of dark conifers: red-brown brick, a band of terracotta louvres
// across the upper storey of its south front, a brick stair tower over the roof and a lattice antenna on a
// mast. Along the avenue the garden is shut by a dark green mesh fence (a prop, from the map's line); at its
// west end, where the cobbled drive goes in, the fence turns into a solid gate of dark panels with red
// traffic signs on it, and a small maroon guard booth stands on the pavement beside it. Two flags fly
// just inside the fence, the Czech and the Ukrainian.
import { box, hex, linear, shade } from '../lib/buildings.ts';
import type { Frame } from '../lib/buildings.ts';
import { bar } from '../lib/furniture.ts';
import { solidIn } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { Mesh, P3, Rgb } from '../lib/mesh.ts';
import type { Pt } from '../../src/shared/geom.ts';

const BRICK = '#86513f', LOUVRE = hex('#b86a4c'), PANEL = hex('#3b4239'), BOOTH = hex('#4a2227'), BOOTH_GLASS = hex('#1d2226');
const STEEL = hex('#b9bcbd'), SIGN_BLUE = hex('#2a4f9c'), RED = hex('#c8202b'), WHITE = hex('#f1efe9');

/**
 * A kit frame along a line from a to b: x runs from a toward b, d to the right of that (the kit's boxes face out
 * only in a frame whose d is the right-hand normal).
 */
function along(a: Pt, b: Pt): Frame & { len: number } {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
  return { o: a, tx, ty, nx: ty, ny: -tx, len };
}
const P = (f: Frame, x: number, d: number, h: number): P3 => [f.o[0] + f.tx * x + f.nx * d, f.o[1] + f.ty * x + f.ny * d, h];

/** A flat round disc standing upright in a frame's x-y plane at d, facing +d: a road sign's face. */
function disc(mesh: Mesh, f: Frame, x: number, d: number, y: number, r: number, color: Rgb): void {
  const n = 16, facing: [number, number, number] = [f.nx, 0, -f.ny];
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
    mesh.tri(P(f, x, d, y), P(f, x + Math.cos(a0) * r, d, y + Math.sin(a0) * r), P(f, x + Math.cos(a1) * r, d, y + Math.sin(a1) * r), facing, color);
  }
}

export const czechEmbassy: Landmark = (f, env, out, generate) => {
  generate({ look: { wall: hex(BRICK), roof: 'parapet', roofColor: linear(hex('#6f6a64')) }, tidy: true });
  const detail = out.detail;
  if (!detail) return;
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  const g0 = f.outer.reduce((s, p) => s + H(p), 0) / f.outer.length, top = g0 + f.b.h;

  // ---- the house: the louvre band across the upper storey of the south front (the west wing, facing the avenue)
  const S = along([-3537.4, 1991.9], [-3525.1, 1989.3]);
  for (let i = 0; i < 8; i++) {
    const y = top - 3.4 + i * 0.36;
    box(detail, S, 1.2, S.len - 1.2, 0.05, 0.32, y, y + 0.2, shade(LOUVRE, i % 2 ? 0.94 : 1.04));
  }
  for (const x of [1.2, S.len / 2, S.len - 1.2]) box(detail, S, x - 0.08, x + 0.08, 0.05, 0.36, top - 3.5, top - 0.4, shade(LOUVRE, 0.7));
  // The brick stair tower over the roof at the east end of the wing, and a squat plant room beside the antenna.
  box(detail, S, S.len - 3.4, S.len - 0.6, -3.2, -0.3, top - 0.2, top + 2.6, shade(hex(BRICK), 0.92));
  box(detail, S, S.len - 3.5, S.len - 0.5, -3.3, -0.2, top + 2.6, top + 2.75, hex('#5d5751'));
  box(detail, S, 2.5, 5.5, -5, -2.4, top - 0.2, top + 1.3, hex('#77706a'));
  // The antenna: a lattice mast on the roof carrying a boom with crossed elements, shortest at the front.
  {
    const m = P(S, 6.5, -7, top), mastTop = top + 7.5, mt = 0.12;
    for (const [dx, dy] of [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]]) bar(detail, [m[0] + dx, m[1] + dy, top], [m[0] + dx * 0.3, m[1] + dy * 0.3, mastTop], mt, STEEL);
    for (let k = 1; k < 7; k++) {
      const y = top + k, s = 0.3 * (1 - (0.7 * k) / 7.5);
      bar(detail, [m[0] - s, m[1] - s, y], [m[0] + s, m[1] + s, y + 0.9], 0.05, STEEL);
      bar(detail, [m[0] + s, m[1] - s, y], [m[0] - s, m[1] + s, y + 0.9], 0.05, STEEL);
    }
    // The boom runs east-west; its elements cross it level, longest at the back.
    const B = along([m[0] - 4, m[1] + 0.8], [m[0] + 4, m[1] - 0.8]);
    bar(detail, P(B, 0, 0, mastTop), P(B, B.len, 0, mastTop), 0.09, STEEL);
    for (let k = 0; k <= 8; k++) {
      const x = (B.len * k) / 8, half = 4.2 - k * 0.38;
      bar(detail, P(B, x, -half, mastTop), P(B, x, half, mastTop), 0.035, STEEL);
      bar(detail, P(B, x, 0, mastTop - half * 0.5), P(B, x, 0, mastTop + half * 0.5), 0.035, STEEL);
    }
  }

  // ---- the avenue front. F runs along the fence from the gate post east to its corner; d is out toward the avenue.
  const F = along([-3554.8, 1969.1], [-3516.1, 1960.9]);
  const gF = (x: number, d: number): number => { const p = P(F, x, d, 0); return env.ground(p[0], p[1]); };
  // The gate and the solid stretch beside it: dark panels between square posts, on a concrete kerb.
  {
    const x0 = -4.8, x1 = 4.6, n = 5;
    for (let i = 0; i < n; i++) {
      const a = x0 + ((x1 - x0) * i) / n, b = x0 + ((x1 - x0) * (i + 1)) / n, y = gF((a + b) / 2, 0);
      box(detail, F, a, b, -0.12, 0.12, y - 0.3, y + 0.15, hex('#8f8c85'));
      box(detail, F, a + 0.04, b - 0.04, -0.04, 0.04, y + 0.15, y + 2.3, shade(PANEL, i % 2 ? 0.95 : 1.04));
      box(detail, F, a - 0.06, a + 0.06, -0.07, 0.07, y - 0.1, y + 2.45, shade(PANEL, 0.8));
    }
    box(detail, F, x1 - 0.06, x1 + 0.06, -0.07, 0.07, gF(x1, 0) - 0.1, gF(x1, 0) + 2.45, shade(PANEL, 0.8));
    solidIn(out.solids, F, x0, x1, -0.12, 0.12, gF(0, 0) - 0.3, gF(0, 0) + 2.4);
    // Two signs on the street face: no entry (red with a white bar) and no stopping (blue ringed red, crossed).
    const y = gF(-1, 0) + 1.6;
    disc(detail, F, -1.6, 0.06, y, 0.3, RED);
    box(detail, F, -1.82, -1.38, 0.065, 0.08, y - 0.06, y + 0.06, WHITE);
    disc(detail, F, -0.6, 0.06, y, 0.3, RED);
    disc(detail, F, -0.6, 0.07, y, 0.24, SIGN_BLUE);
    bar(detail, P(F, -0.78, 0.08, y - 0.18), P(F, -0.42, 0.08, y + 0.18), 0.05, RED);
    bar(detail, P(F, -0.78, 0.08, y + 0.18), P(F, -0.42, 0.08, y - 0.18), 0.05, RED);
  }
  // The guard booth on the pavement beside the gate: maroon walls, dark windows all round, a blue name band on top.
  {
    const x0 = 4.7, x1 = 6.3, d0 = 1.3, d1 = 2.9, y = Math.min(gF(x0, d0), gF(x1, d1)) - 0.05;
    box(detail, F, x0, x1, d0, d1, y, y + 0.9, BOOTH);
    box(detail, F, x0 - 0.01, x1 + 0.01, d0 - 0.01, d1 + 0.01, y + 0.9, y + 2.05, BOOTH_GLASS);
    for (const [a, b] of [[x0, d0], [x1, d0], [x1, d1], [x0, d1]]) box(detail, F, a - 0.06, a + 0.06, b - 0.06, b + 0.06, y + 0.9, y + 2.05, BOOTH);
    box(detail, F, x0 - 0.05, x1 + 0.05, d0 - 0.05, d1 + 0.05, y + 2.05, y + 2.45, SIGN_BLUE);
    box(detail, F, x0 - 0.12, x1 + 0.12, d0 - 0.12, d1 + 0.12, y + 2.45, y + 2.58, shade(BOOTH, 0.8));
    // The door, on the side away from the gate.
    box(detail, F, x0 + 0.3, x1 - 0.3, d1, d1 + 0.02, y + 0.02, y + 2.0, shade(BOOTH, 0.75));
    solidIn(out.solids, F, x0, x1, d0, d1, y, y + 2.6);
  }
  // The flags, just inside the fence: white over red with a blue wedge, and blue over yellow. Still air: they hang
  // half out from their poles, facing the avenue.
  {
    const flag = (x: number, paint: (y: number) => void): void => {
      const d = -2.2, y0 = gF(x, d) - 0.2, h = 8;
      box(detail, F, x - 0.05, x + 0.05, d - 0.05, d + 0.05, y0, y0 + h, hex('#cfd0cc'));
      box(detail, F, x - 0.08, x + 0.08, d - 0.08, d + 0.08, y0 + h, y0 + h + 0.12, hex('#d6c27a'));
      paint(y0 + h - 1.1);
      solidIn(out.solids, F, x - 0.08, x + 0.08, d - 0.08, d + 0.08, y0, y0 + h);
    };
    const cloth = (x: number, y: number, w: number, h: number, c: Rgb, dz = 0): void => box(detail, F, x, x + w, -2.2 - 0.01 - dz, -2.2 + 0.01 + dz, y, y + h, c);
    flag(8, (y) => {
      cloth(8.06, y + 0.5, 1.5, 0.5, WHITE);
      cloth(8.06, y, 1.5, 0.5, hex('#d22630'));
      for (let k = 0; k < 6; k++) cloth(8.06, y + 0.5 - (0.5 * (6 - k)) / 6, 0.75 * (k + 1) / 6, (1 * (6 - k)) / 6, hex('#11457e'), 0.004);
    });
    flag(10.6, (y) => {
      cloth(10.66, y + 0.5, 1.5, 0.5, hex('#0057b7'));
      cloth(10.66, y, 1.5, 0.5, hex('#ffd500'));
    });
  }
  // The bicycle stand on the pavement east of the booth: steel hoops square to the fence, and its blue sign.
  {
    for (let k = 0; k < 5; k++) {
      const x = 8.6 + k * 0.9, d0 = 4.2, d1 = 4.9, y = gF(x, 4.55);
      bar(detail, P(F, x, d0, y - 0.1), P(F, x, d0, y + 0.7), 0.05, STEEL);
      bar(detail, P(F, x, d1, y - 0.1), P(F, x, d1, y + 0.7), 0.05, STEEL);
      bar(detail, P(F, x, d0, y + 0.7), P(F, x, d1, y + 0.7), 0.05, STEEL);
      solidIn(out.solids, F, x - 0.04, x + 0.04, d0, d1, y, y + 0.75);
    }
    const x = 13.4, d = 4.6, y = gF(x, d);
    box(detail, F, x - 0.03, x + 0.03, d - 0.03, d + 0.03, y - 0.1, y + 2.7, STEEL);
    box(detail, F, x - 0.22, x + 0.22, d + 0.03, d + 0.05, y + 2.2, y + 2.64, SIGN_BLUE);
    box(detail, F, x - 0.08, x + 0.04, d + 0.05, d + 0.06, y + 2.3, y + 2.56, WHITE);
    box(detail, F, x - 0.2, x + 0.2, d + 0.03, d + 0.05, y + 1.92, y + 2.16, WHITE);
  }
};

/** The small white house with a red tiled roof seen through the embassy gate, in the church grounds to the west. */
export const whiteHouse: Landmark = (_f, _env, _out, generate) => {
  generate({ look: { wall: hex('#ece8df'), roof: 'hip', roofColor: linear(hex('#a2432c')) } });
};
