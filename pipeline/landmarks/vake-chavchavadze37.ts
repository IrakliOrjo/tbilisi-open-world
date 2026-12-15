// The old yard houses of 37 Ilia Chavchavadze Avenue, across the avenue from Hausart Plaza, and the
// TESSUTO pavilion on the pavement in front of them. Read from a visitor's street photographs of
// July 2024; sizes are estimates.
//
// Each house is a long two-storey row running back from the avenue under a low rust-red metal
// roof, gabled at the ends, the gable infilled with red brick and pierced by an oval vent. On the
// avenue end of 37g (and, darker, of 37e) the upper storey is an open wooden veranda on thin
// posts, with a turned-baluster railing, over a rendered ground floor with the door.
import { FLOOR, MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, hex, linear, railQuad, shade, upright } from '../lib/buildings.ts';
import type { Frame } from '../lib/buildings.ts';
import { PLINTH } from '../lib/features.ts';
import { plainCode } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { Rgb } from '../lib/mesh.ts';

const SEED = 37;
const ROOF = linear(hex('#7a4130')), BRICK = hex('#8c4a3a'), RENDER = hex('#d4d0c7'), POST = hex('#5e4330'), RAIL = hex('#8b6b4b');
/** How steep the roofs are, and how far they reach past the walls at the sides and the ends. */
const PITCH = Math.tan((20 * Math.PI) / 180), EAVES = 0.5, ENDS = 0.6;

/** A long house: its corners, with the short side toward the avenue (the southern one) as the front. */
function plan(outer: Pt[]) {
  const pts = outer.slice();
  const byY = pts.slice().sort((a, b) => a[1] - b[1]);
  const [p, q] = [byY[0], byY[1]].sort((a, b) => a[0] - b[0]); // front: west then east
  const width = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const tx = (q[0] - p[0]) / width, ty = (q[1] - p[1]) / width;
  const nx = -ty, ny = tx; // into the house, away from the avenue
  const length = Math.max(...pts.map((r) => (r[0] - p[0]) * nx + (r[1] - p[1]) * ny));
  /** A map point: x along the front from its west corner, d back into the house. */
  const pt = (x: number, d: number): Pt => [p[0] + tx * x + nx * d, p[1] + ty * x + ny * d];
  // The kit's boxes and railings take a frame whose d points to the right of x, i.e. out of the front.
  const K: Frame = { o: p, tx, ty, nx: ty, ny: -tx };
  return { width, length, pt, K, tx, ty, nx, ny };
}

const yardHouse = (opts: { veranda?: number; wall: string; dark?: boolean }): Landmark => (f, env, out, generate) => {
  const { width: W, length: L, pt, K, tx, ty, nx, ny } = plan(f.outer);
  const V = opts.veranda ?? 0;
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  // The rows climb the slope away from the avenue; they are seated on the ground at their avenue end, where they are seen
  // (the generator would seat them on the average of the lot, a couple of metres into the ground at the front).
  const mean = f.outer.reduce((s, p) => s + H(p), 0) / f.outer.length;
  const groundLevel = Math.max(H(pt(0, 0)), H(pt(W, 0)), H(pt(W / 2, -0.5))) + 0.05;
  const sink = mean - groundLevel;
  const base = groundLevel + PLINTH, E = groundLevel + f.b.h, R = E + (W / 2) * PITCH;
  const low = Math.min(...f.outer.map(H)) - 1;
  const wall = hex(opts.wall);
  const o = pt(0, 0);
  /** The outline's corners further back than d, from east to west, to close a ring begun along the front. */
  const back = (d: number): Pt[] => f.outer
    .filter((r) => (r[0] - o[0]) * nx + (r[1] - o[1]) * ny > d + 0.5)
    .sort((a, b) => ((b[0] - o[0]) * tx + (b[1] - o[1]) * ty) - ((a[0] - o[0]) * tx + (a[1] - o[1]) * ty));
  // The generator draws the walls (behind the veranda when there is one) under a flat top the roof hides.
  generate({
    outline: V > 0 ? [pt(0, V), pt(W, V), ...back(V)] : undefined,
    look: { wall, roof: 'slab', roofColor: ROOF }, sink,
  });

  const P3 = (x: number, d: number, h: number): [number, number, number] => { const q = pt(x, d); return [q[0], q[1], h]; };
  const south: [number, number, number] = [-nx, 0, ny], north: [number, number, number] = [nx, 0, -ny];
  // ---- the roof: two slopes from the eaves to the ridge, overhanging at the sides and both ends
  const drop = EAVES * PITCH;
  for (const side of [-1, 1]) {
    const xe = side < 0 ? -EAVES : W + EAVES;
    const facing: [number, number, number] = [side * tx, 1.6, -side * ty];
    out.roofs.quad(P3(xe, -ENDS, E - drop), P3(xe, L + ENDS, E - drop), P3(W / 2, L + ENDS, R), P3(W / 2, -ENDS, R), facing, ROOF);
    out.roofs.quad(P3(xe, -ENDS, E - drop - 0.12), P3(xe, L + ENDS, E - drop - 0.12), P3(W / 2, L + ENDS, R - 0.12), P3(W / 2, -ENDS, R - 0.12), [facing[0], -1, facing[2]], linear(shade(hex('#7a4130'), 0.6)));
    // The edge of the sheet along the eaves.
    out.roofs.quad(P3(xe, -ENDS, E - drop - 0.12), P3(xe, L + ENDS, E - drop - 0.12), P3(xe, L + ENDS, E - drop), P3(xe, -ENDS, E - drop), [side * tx, 0, -side * ty], ROOF);
  }
  // ---- the gables: red brick, with an oval vent in the front one
  out.walls.tri(P3(0, 0, E), P3(W, 0, E), P3(W / 2, 0, R), south, BRICK);
  out.walls.tri(P3(0, L, E), P3(W, L, E), P3(W / 2, L, R), north, BRICK);
  if (out.detail) {
    const cy = E + (R - E) * 0.42, rx = Math.min(0.9, W * 0.08), ry = rx * 0.5, n = 14;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      out.detail.tri(P3(W / 2, -0.03, cy), P3(W / 2 + Math.cos(a0) * rx, -0.03, cy + Math.sin(a0) * ry), P3(W / 2 + Math.cos(a1) * rx, -0.03, cy + Math.sin(a1) * ry), south, hex('#1d1a18'));
    }
  }
  if (V <= 0) return;

  // ---- the veranda
  const F1 = base + FLOOR; // its floor, the upper storey's
  const render = plainCode(SEED, MAT.weathered);
  const face = (x0: number, d0: number, x1: number, d1: number, y0: number, y1: number, color: Rgb): void => {
    const w = Math.hypot((x1 - x0), (d1 - d0)) / 3;
    const a = pt(x0, d0), b = pt(x1, d1);
    // upright() in a frame with o at a, x toward b: faces the left of travel.
    const fr: Frame = { o: a, tx: (b[0] - a[0]) / (w * 3), ty: (b[1] - a[1]) / (w * 3), nx: 0, ny: 0 };
    upright(out.walls, fr, 0, 0, w * 3, 0, y0, y1, color, { uv: [[0, (y0 - base) / FLOOR], [w, (y0 - base) / FLOOR], [w, (y1 - base) / FLOOR], [0, (y1 - base) / FLOOR]], a: render.a, b: render.b });
  };
  // The rendered ground floor under it: the front (facing the avenue) and both ends.
  face(W, 0, 0, 0, low, F1, RENDER);
  face(0, 0, 0, V, low, F1, RENDER);
  face(W, V, W, 0, low, F1, RENDER);
  // The veranda floor and the ceiling under the roof.
  out.roofs.quad(P3(0, 0, F1), P3(W, 0, F1), P3(W, V, F1), P3(0, V, F1), [0, 1, 0], linear(hex('#6d5442')));
  out.roofs.quad(P3(0, 0, E - 0.05), P3(W, 0, E - 0.05), P3(W, V, E - 0.05), P3(0, V, E - 0.05), [0, -1, 0], linear(hex('#4a3a2e')));
  // The lean-to over the front of the veranda, below the gable.
  out.roofs.quad(P3(-EAVES, 0, E), P3(W + EAVES, 0, E), P3(W + EAVES, -1.1, E - 0.4), P3(-EAVES, -1.1, E - 0.4), [-nx, 1.6, ny], ROOF);
  out.roofs.quad(P3(-EAVES, 0, E - 0.1), P3(W + EAVES, 0, E - 0.1), P3(W + EAVES, -1.1, E - 0.5), P3(-EAVES, -1.1, E - 0.5), [-nx, -1, ny], linear(hex('#4a3a2e')));
  if (out.detail && out.rail) {
    const detail = out.detail, post = opts.dark ? shade(POST, 0.7) : POST, rail = opts.dark ? shade(RAIL, 0.6) : RAIL;
    // In K, d is out of the front: a point d metres into the house is at -d.
    const kb = (x0: number, x1: number, d0: number, d1: number, y0: number, y1: number, c: Rgb): void => box(detail, K, x0, x1, -d1, -d0, y0, y1, c);
    // A floor edge, posts up to the eaves, the railing and its handrail.
    kb(-0.05, W + 0.05, -0.1, V, F1 - 0.3, F1, shade(RENDER, 0.85));
    const posts = Math.max(2, Math.round(W / 2.6));
    for (let i = 0; i <= posts; i++) {
      const x = 0.12 + ((W - 0.24) * i) / posts;
      kb(x - 0.08, x + 0.08, 0.04, 0.2, F1, E, post);
    }
    for (const x of [0.12, W - 0.12]) kb(x - 0.08, x + 0.08, V - 0.2, V - 0.04, F1, E, post);
    railQuad(out.rail, K, 0.1, -0.12, W - 0.1, -0.12, F1, F1 + 0.95, rail, 2);
    railQuad(out.rail, K, 0.12, -0.12, 0.12, -V, F1, F1 + 0.95, rail, 2);
    railQuad(out.rail, K, W - 0.12, -V, W - 0.12, -0.12, F1, F1 + 0.95, rail, 2);
    kb(0.05, W - 0.05, 0.06, 0.2, F1 + 0.92, F1 + 1.0, post);
    // The door under the veranda, in the middle of the front, and the step to it.
    kb(W / 2 - 0.6, W / 2 + 0.6, -0.04, 0.02, H(pt(W / 2, 0)), H(pt(W / 2, 0)) + 2.2, hex('#3a3430'));
    kb(W / 2 - 0.9, W / 2 + 0.9, -0.6, 0, H(pt(W / 2, -0.3)) - 0.2, H(pt(W / 2, -0.3)) + 0.15, shade(RENDER, 0.8));
  }
};

/** TESSUTO: a one-storey pavilion clad in black boards, its name across the top in white. */
const tessuto: Landmark = (f, env, out, generate) => {
  generate({ look: { roof: 'slab' } });
  if (!out.signs) return;
  // The wall facing the avenue: the longest one whose outside looks south.
  const ring = f.outer;
  let best: { a: Pt; b: Pt; len: number } | null = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    if (mid[1] < cy - 1 && (!best || len > best.len)) best = { a, b, len };
  }
  if (!best) return;
  const { a, b, len } = best;
  let snx = (b[1] - a[1]) / len, sny = -(b[0] - a[0]) / len;
  if (sny > 0) { snx = -snx; sny = -sny; }
  const g = env.ground((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  out.signs.push({
    id: 11781297355, dist: 0, x: (a[0] + b[0]) / 2 + snx * 0.08, y: (a[1] + b[1]) / 2 + sny * 0.08, h: g + 2.7, w: Math.min(len - 0.4, 8), height: 1.0,
    nx: snx, ny: sny, name: 'ტესსუტო', sub: 'TESSUTO', kind: 5, colors: ['#121314', '#f1f1ef'],
  });
};

export const chavchavadze37: Record<string, Landmark> = {
  w78390130: yardHouse({ veranda: 2.2, wall: '#c9a96e' }), // 37g, the veranda straight across from Hausart
  w78390129: yardHouse({ veranda: 2.0, wall: '#a8916f', dark: true }), // 37e, to its west
  w78390131: yardHouse({ wall: '#c8b18a' }), // 37a, behind TESSUTO
  w78390136: yardHouse({ veranda: 2.0, wall: '#bfa983' }), // 37v, the next one west, beside the Czech Embassy
  w92012092: tessuto, // 37t
};
