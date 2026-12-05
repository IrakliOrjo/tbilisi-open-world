// 16 Otar Taktakishvili Street / 33 Irakli Abashidze Street, across the street from the Antre
// house. Built from a Street View photograph (June 2025) sent by the owner of the project; sizes
// are read off the photograph, so they are estimates.
//
// The generator draws the building; only its end wall on Taktakishvili is drawn here. That wall
// is a tall blank face of weathered render with one column of openings up the middle: a black
// door in a stone frame, an iron balcony with a tin roof over it, then a barred window and plain
// windows above. Its lowest storey is covered in graffiti and pasted notices. In the yard
// entrance beside it stands a small pink dumpling house with a blue sign.
import { FINISH, MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { at, box, hex, linear, railQuad, shade } from '../lib/buildings.ts';
import type { Frame, PaintPiece } from '../lib/buildings.ts';
import { PANE_UV, faceOf, outward, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { Mesh, Rgb } from '../lib/mesh.ts';

const SEED = 77;
// ---- colours (sRGB)
const RENDER = hex('#c4beac'), BASE = hex('#c7b8aa'), FRAME = hex('#8f887c'), DOOR = hex('#1b1b1c');
const SLAB = hex('#4a4744'), IRON = hex('#2b2a29'), SHEET = hex('#8e8c86'), TIN = hex('#4d4741'), WHITE = hex('#e4e2db');
const BROWN = hex('#5a3d2b'), PINK = hex('#b97a6b');
const WEATHERED = plainCode(SEED, MAT.weathered);

// ---- heights above the street at the door
const LEDGE = 2.78, STOREY = 3.1, FIRST = 2.95;
const floorOf = (k: number): number => FIRST + (k - 1) * STOREY;

/** A thin straight strip lying on a frame's wall plane, d out, from (x0, y0) to (x1, y1). */
function strip(mesh: Mesh, f: Frame, x0: number, y0: number, x1: number, y1: number, d: number, w: number, color: Rgb): void {
  const len = Math.hypot(x1 - x0, y1 - y0), ox = (-(y1 - y0) / len) * (w / 2), oy = ((x1 - x0) / len) * (w / 2);
  mesh.quad(p3(f, x0 - ox, d, y0 - oy), p3(f, x1 - ox, d, y1 - oy), p3(f, x1 + ox, d, y1 + oy), p3(f, x0 + ox, d, y0 + oy), outward(f), color);
}

export const taktakishvili16: Landmark = (fp, env, out, generate) => {
  const corner = (dx: number, dy: number): Pt => fp.outer.reduce((best, p) => (p[0] * dx + p[1] * dy > best[0] * dx + best[1] * dy ? p : best));
  const SW = corner(-1, -1), NW = corner(-1, 1);
  const west = faceOf(NW, SW), f = west.f, L = west.len;
  const isWest = (a: Pt, b: Pt): boolean => Math.hypot(a[0] - NW[0], a[1] - NW[1]) < 0.5 && Math.hypot(b[0] - SW[0], b[1] - SW[1]) < 0.5;
  // Everything else as the generator makes it, in the same weathered render.
  generate({ skip: isWest, look: { wall: RENDER, material: MAT.weathered, trim: shade(RENDER, 1.1) } });

  // The generator's heights, so the wall meets its roof.
  let sum = 0, low = Infinity;
  for (const p of fp.outer) {
    const h = env.ground(p[0], p[1]);
    sum += h;
    low = Math.min(low, h);
  }
  const top = sum / fp.outer.length + fp.b.h;
  const streetAt = (s: number): number => env.ground(...at(f, s, 1.0));
  for (const s of [0, L / 2, L]) low = Math.min(low, streetAt(s));
  low -= 1;
  const sd = 7.5, g = streetAt(sd), Y = (k: number): number => g + floorOf(k);

  // ---- the wall: a lighter, stained lowest storey under a plain face
  const uv = (y0: number, y1: number): [number, number, number, number] => [0, L / 3, (y0 - g) / STOREY, (y1 - g) / STOREY];
  wallQuad(out.walls, f, 0, L, low, g + LEDGE, 0, BASE, WEATHERED, uv(low, g + LEDGE));
  wallQuad(out.walls, f, 0, L, g + LEDGE, top, 0, RENDER, WEATHERED, uv(g + LEDGE, top));

  // ---- the yard entrance to the north: a pink dumpling house set back in it, with its blue sign
  {
    const yard: Frame = { ...f, o: at(f, 0, -5.2) };
    const s0 = -5.6, s1 = -0.15, depth = 4.2, gy = env.ground(...at(yard, (s0 + s1) / 2, 0)), h = 2.65, base = gy - 0.6;
    const flat = plainCode(SEED + 1, MAT.weathered);
    wallQuad(out.walls, yard, s0, s1, base, gy + h, 0, PINK, flat, [0, 2, 0, 1]);
    out.walls.quad(p3(yard, s0, -depth, base), p3(yard, s0, 0, base), p3(yard, s0, 0, gy + h), p3(yard, s0, -depth, gy + h), [-f.tx, 0, f.ty], shade(PINK, 0.9), { uv: [[0, 0], [1, 0], [1, 1], [0, 1]], ...flat });
    out.walls.quad(p3(yard, s1, -depth, base), p3(yard, s0, -depth, base), p3(yard, s0, -depth, gy + h), p3(yard, s1, -depth, gy + h), [-f.nx, 0, f.ny], shade(PINK, 0.85), { uv: [[0, 0], [2, 0], [2, 1], [0, 1]], ...flat });
    out.roofs.quad(p3(yard, s0, -depth, gy + h), p3(yard, s0, 0, gy + h), p3(yard, s1, 0, gy + h), p3(yard, s1, -depth, gy + h), [0, 1, 0], linear(hex('#5d5953')));
    if (out.detail && out.glaze && out.signs) {
      box(out.detail, yard, s0 - 0.05, s1, 0, 0.12, gy + h - 0.05, gy + h + 0.08, shade(PINK, 0.8));
      box(out.detail, yard, -3.9, -2.95, 0, 0.04, gy - 0.05, gy + 2.15, hex('#4a3a2e'));
      wallQuad(out.glaze, yard, -2.4, -0.9, gy + 0.9, gy + 2.1, 0.02, BROWN, paneCode(SEED, 1.5, FINISH.dark), PANE_UV);
      const p = at(yard, (s0 + s1) / 2, 0.16);
      out.signs.push({ id: -16033001, dist: 0, x: p[0], y: p[1], h: gy + h + 0.32, w: s1 - s0 - 0.3, height: 0.5, nx: f.nx, ny: f.ny, name: 'პელმენი', kind: 0, colors: ['#3a3d8f', '#ffffff'] });
    }
  }

  const detail = out.detail, glaze = out.glaze, rail = out.rail;
  if (!detail || !glaze || !rail) return;

  // ---- the door: black, in a raised stone frame
  {
    const s0 = sd - 0.95, s1 = sd + 0.95, y0 = streetAt(sd) - 0.05, y1 = g + 2.1;
    box(detail, f, s0, s1, 0, 0.03, y0, y1, DOOR);
    box(detail, f, sd - 0.02, sd + 0.02, 0.03, 0.04, y0, y1, hex('#0e0e0e'));
    box(detail, f, sd - 0.55, sd - 0.2, 0.03, 0.04, g + 1.45, g + 1.7, WHITE); // notices on the door
    box(detail, f, s0 - 0.24, s0, 0, 0.09, y0, y1 + 0.24, FRAME);
    box(detail, f, s1, s1 + 0.24, 0, 0.09, y0, y1 + 0.24, FRAME);
    box(detail, f, s0 - 0.24, s1 + 0.24, 0, 0.09, y1, y1 + 0.24, FRAME);
    box(detail, f, s0 - 0.1, s1 + 0.1, 0, 0.3, y0 - 0.1, streetAt(sd) + 0.08, shade(FRAME, 0.85)); // step
  }
  // Two round vents to its left, as short dark pipes.
  for (const s of [4.4, 5.15]) {
    const ring: [number, number][] = [];
    for (let k = 0; k <= 10; k++) ring.push([Math.cos((k / 10) * Math.PI * 2), Math.sin((k / 10) * Math.PI * 2)]);
    for (let k = 0; k < 10; k++) {
      const [a, b] = [ring[k], ring[k + 1]], r = 0.16, ri = 0.11, y = g + 2.33;
      detail.quad(p3(f, s + a[0] * ri, 0.02, y + a[1] * ri), p3(f, s + b[0] * ri, 0.02, y + b[1] * ri), p3(f, s + b[0] * r, 0.02, y + b[1] * r), p3(f, s + a[0] * r, 0.02, y + a[1] * r), outward(f), hex('#dcd8cf'));
      detail.tri(p3(f, s, 0.01, y), p3(f, s + b[0] * ri, 0.01, y + b[1] * ri), p3(f, s + a[0] * ri, 0.01, y + a[1] * ri), outward(f), hex('#1a1918'));
    }
  }
  // A cable along the top of the lowest storey, another coming down to it, the house number and a meter box.
  box(detail, f, 0, L, 0.02, 0.05, g + LEDGE - 0.02, g + LEDGE + 0.02, IRON);
  strip(detail, f, 11.0, Y(3) + 0.5, 11.9, g + LEDGE, 0.025, 0.03, IRON);
  box(detail, f, 15.6, 16.0, 0.02, 0.2, g + 3.1, g + 3.5, hex('#c9c8c3'));
  if (out.signs) {
    const p = at(f, 12.75, 0.04);
    out.signs.push({ id: -16033002, dist: 0, x: p[0], y: p[1], h: g + 3.05, w: 0.5, height: 0.3, nx: f.nx, ny: f.ny, name: '16', kind: 9 });
  }

  // ---- the iron balcony on the first floor, with a tin roof on posts
  {
    const b0 = sd - 1.75, b1 = sd + 1.55, depth = 1.05, y = Y(1), railTop = y + 1.0;
    box(detail, f, b0, b1, 0, depth, y - 0.16, y, SLAB);
    box(detail, f, b0 - 0.02, b1 + 0.02, depth - 0.01, depth + 0.02, y - 0.2, y - 0.12, shade(SLAB, 0.8));
    // Grey sheet behind iron zigzags, front and ends.
    box(detail, f, b0, b1, depth - 0.06, depth - 0.04, y + 0.12, railTop - 0.06, SHEET);
    box(detail, f, b0, b0 + 0.02, 0, depth - 0.04, y + 0.12, railTop - 0.06, SHEET);
    box(detail, f, b1 - 0.02, b1, 0, depth - 0.04, y + 0.12, railTop - 0.06, SHEET);
    const front: Frame = { ...f, o: at(f, 0, depth) };
    for (let x = b0; x + 0.22 <= b1 + 0.01; x += 0.22) {
      strip(detail, front, x, railTop - 0.08, x + 0.11, y + 0.3, 0.005, 0.025, IRON);
      strip(detail, front, x + 0.11, y + 0.3, x + 0.22, railTop - 0.08, 0.005, 0.025, IRON);
    }
    box(detail, f, b0 - 0.02, b1 + 0.02, depth - 0.07, depth + 0.02, railTop - 0.06, railTop, IRON);
    box(detail, f, b0, b1, depth - 0.07, depth + 0.01, y + 0.02, y + 0.1, IRON);
    railQuad(rail, f, b0 + 0.01, depth - 0.02, b0 + 0.01, 0, y + 0.1, railTop, IRON, 0);
    railQuad(rail, f, b1 - 0.01, 0, b1 - 0.01, depth - 0.02, y + 0.1, railTop, IRON, 0);
    // Posts at the front corners and the sloping tin roof.
    const roofBack = y + 2.85, roofFront = y + 2.55, reach = depth + 0.1;
    for (const x of [b0 + 0.02, b1 - 0.06]) box(detail, f, x, x + 0.04, depth - 0.06, depth - 0.02, y, roofFront, IRON);
    const ribs = Math.round((b1 - b0 + 0.2) / 0.075);
    for (let k = 0; k < ribs; k++) {
      const x0 = b0 - 0.1 + k * 0.075, x1 = x0 + 0.075, lift = k % 2 ? 0.025 : 0;
      detail.quad(p3(f, x0, 0, roofBack + lift), p3(f, x0, reach, roofFront + lift), p3(f, x1, reach, roofFront + lift), p3(f, x1, 0, roofBack + lift), [0, 1, 0], shade(TIN, k % 2 ? 1.08 : 0.92));
      detail.quad(p3(f, x0, reach, roofFront + lift), p3(f, x0, reach, roofFront - 0.04), p3(f, x1, reach, roofFront - 0.04), p3(f, x1, reach, roofFront + lift), outward(f), shade(TIN, 0.7));
    }
    detail.quad(p3(f, b1 + 0.1, 0, roofBack - 0.03), p3(f, b1 + 0.1, reach, roofFront - 0.03), p3(f, b0 - 0.1, reach, roofFront - 0.03), p3(f, b0 - 0.1, 0, roofBack - 0.03), [0, -1, 0], shade(TIN, 0.6));
    solidIn(out.solids, f, b0, b1, 0, depth, y - 0.16, y + 2.9);
    // At the back: an open door in a white frame, and a window behind a white folding grille.
    wallQuad(glaze, f, sd - 1.3, sd - 0.45, y + 0.02, y + 2.15, 0.01, WHITE, paneCode(SEED, 0.85, FINISH.dark), PANE_UV);
    box(detail, f, sd - 1.37, sd - 1.3, 0, 0.06, y, y + 2.22, WHITE);
    box(detail, f, sd - 0.45, sd - 0.38, 0, 0.06, y, y + 2.22, WHITE);
    box(detail, f, sd - 1.37, sd - 0.38, 0, 0.06, y + 2.15, y + 2.22, WHITE);
    box(detail, f, sd - 1.28, sd - 1.24, 0.06, 0.8, y + 0.02, y + 2.12, shade(WHITE, 0.9)); // the open leaf
    wallQuad(glaze, f, sd - 0.25, sd + 1.15, y + 0.35, y + 2.15, 0.01, WHITE, paneCode(SEED, 1.4, FINISH.light | FINISH.lattice), PANE_UV);
    for (let k = 0; k <= 8; k++) {
      const x = sd - 0.25 + (1.4 * k) / 8;
      if (k < 8) {
        strip(detail, f, x, y + 0.4, x + 0.175, y + 2.1, 0.05, 0.02, WHITE);
        strip(detail, f, x + 0.175, y + 0.4, x, y + 2.1, 0.05, 0.02, WHITE);
      }
    }
    // The air conditioner high on the left, and a few pots.
    box(detail, f, sd - 1.65, sd - 1.0, 0.02, 0.3, y + 2.0, y + 2.48, WHITE);
    for (const [x, c] of [[sd - 0.1, '#a5442f'], [sd + 1.3, '#7d5a3e']] as const) {
      box(detail, f, x - 0.12, x + 0.12, 0.3, 0.54, y, y + 0.22, hex(c));
      box(detail, f, x - 0.16, x + 0.16, 0.26, 0.58, y + 0.22, y + 0.5, hex('#4f7a3a'));
    }
  }

  // ---- above it: a barred window with curtains, then plain white windows to the top
  {
    const y = Y(2), s0 = sd - 0.8, s1 = sd + 0.8, y0 = y + 0.95, y1 = y + 2.2;
    wallQuad(glaze, f, s0, s1, y0, y1, 0.0, BROWN, paneCode(SEED, 1.6, FINISH.lattice), PANE_UV);
    box(detail, f, s0 - 0.07, s0, -0.02, 0.06, y0, y1, BROWN);
    box(detail, f, s1, s1 + 0.07, -0.02, 0.06, y0, y1, BROWN);
    box(detail, f, s0 - 0.07, s1 + 0.07, -0.02, 0.06, y1, y1 + 0.07, BROWN);
    box(detail, f, s0 - 0.1, s1 + 0.1, -0.02, 0.12, y0 - 0.06, y0, shade(RENDER, 0.85));
    for (let k = 1; k < 9; k++) box(detail, f, s0 + (k * 1.6) / 9 - 0.012, s0 + (k * 1.6) / 9 + 0.012, 0.1, 0.12, y0, y1, WHITE);
    for (const yy of [y0 + 0.35, y0 + 0.8]) box(detail, f, s0, s1, 0.1, 0.12, yy - 0.012, yy + 0.012, WHITE);
  }
  for (let k = 3; k <= 6; k++) {
    const y = Y(k), s0 = sd - 0.6, s1 = sd + 0.6, y0 = y + 0.95, y1 = y + 2.25;
    if (y1 > top - 0.6) break;
    wallQuad(glaze, f, s0, s1, y0, y1, -0.02, WHITE, paneCode(SEED, 1.2, FINISH.light), PANE_UV);
    box(detail, f, s0 - 0.06, s0, -0.03, 0.03, y0, y1, WHITE);
    box(detail, f, s1, s1 + 0.06, -0.03, 0.03, y0, y1, WHITE);
    box(detail, f, s0 - 0.06, s1 + 0.06, -0.03, 0.03, y1, y1 + 0.06, WHITE);
    box(detail, f, sd - 0.03, sd + 0.03, -0.02, 0.03, y0, y1, WHITE);
    box(detail, f, s0 - 0.1, s1 + 0.1, -0.03, 0.1, y0 - 0.05, y0, shade(RENDER, 0.85));
  }

  // ---- the graffiti, placed as in the photograph: x along the wall from its north end, y up from the street
  const bottom = Math.min(streetAt(0), streetAt(L)) - 0.4, ht = g + 3.6 - bottom, lift = g - bottom;
  const pieces: PaintPiece[] = ([
    { k: 'tag', x: 0.35, y: 1.85, s: 0.3, c: '#3c5cc4', t: 'Ongso', r: 6 },
    { k: 'scrawl', x: 0.2, y: 0.55, s: 0.025, c: '#c0453a', c2: '#2d2b2a', w: 1.5, h: 1.0 },
    { k: 'tag', x: 0.6, y: 1.05, s: 0.28, c: '#c0453a', t: 'RR', r: -4 },
    { k: 'scrawl', x: 2.5, y: 0.4, s: 0.02, c: '#262422', c2: '#6b3d82', w: 3.9, h: 1.05 },
    { k: 'bubble', x: 2.55, y: 1.72, s: 0.78, c: '#f4f2ec', c2: '#8f8a82', t: 'NOR', r: 2 },
    { k: 'spray', x: 3.15, y: 1.52, s: 0.32, c: '#cf2f36', t: 'FUCK RUZZIA!', r: 4, drips: true },
    { k: 'tag', x: 5.9, y: 0.85, s: 0.2, c: '#6d6a66', t: 'ZU SA' },
    { k: 'tag', x: 8.55, y: 0.85, s: 0.24, c: '#2a2827', t: 'BB' },
    { k: 'mural', x: 8.9, y: 0.4, s: 0.03, c: '#d63c3c', c2: '#e8c22e', w: 4.0, h: 1.25 },
    { k: 'outline', x: 8.85, y: 2.02, s: 0.45, c: '#efeee9', t: 'YOS', r: 3 },
    { k: 'tag', x: 9.9, y: 1.62, s: 0.3, c: '#1f1e1d', t: 'საქართველო', r: 2 },
    { k: 'stencil', x: 10.5, y: 2.2, s: 0.16, c: '#1d1c1b', t: 'ბინის რემონტი\n555 00 00 00' },
    { k: 'scrawl', x: 13.2, y: 1.7, s: 0.015, c: '#2a2928', w: 3.3, h: 1.0 },
    { k: 'outline', x: 13.35, y: 1.62, s: 0.55, c: '#1e1d1c', t: 'C.K' },
    { k: 'outline', x: 14.45, y: 2.85, s: 0.38, c: '#2a2928', t: 'C.K' },
    { k: 'posters', x: 14.5, y: 1.35, s: 0.02, c: '#f1efe8', w: 2.0, h: 0.72 },
  ] as PaintPiece[]).map((p) => ({ ...p, y: p.y + lift }));
  const mid = at(f, L / 2, 0.025);
  out.paint?.push({ x: mid[0], y: mid[1], h: bottom + ht / 2, w: L, ht, a: Math.atan2(f.nx, f.ny), seed: SEED, p: pieces });
};
