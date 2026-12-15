// Hausart Plaza, 60b Ilia Chavchavadze Avenue: a 24-storey slab of flats on a glass base.
// Read from visitors' street photographs (July 2024) and Google's car photographs from the
// lane east of it (October 2026); every size here is an estimate from those pictures.
//
// The map gives one outline, 53 by 33 m, for the whole lot. On it stands a two-storey glass
// base with shops (Halyk Bank, Kasco, a perfume shop) behind a paved forecourt, and on the base,
// over the east part of the lot, the tower: about 40 m along the avenue and 20 m deep. Its
// front is in three bands: sand-coloured stone panels with tall windows on the west, a dark
// brown strip with narrow windows, and on the east stacked glass balconies that turn the
// corner. Stone-framed boxes stand out from the walls at a few heights, and the top steps back.
import { FLOOR, GROUND, MAT, STYLE, bayCode } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { at, box, cap, hex, linear, railQuad, shade, upright } from '../lib/buildings.ts';
import type { Frame } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { Mesh, Rgb } from '../lib/mesh.ts';

const SEED = 60;
const SAND = hex('#e8dfcb'), BROWN = hex('#4b3431'), WHITE = hex('#e9e6df');
const GLASS = hex('#4a5963'), SHOP_GLASS = hex('#36424a'), UPPER_GLASS = hex('#7d94a1');

/** The base: two tall storeys, and the white band over them. */
const BASE_STOREY = 4.4, BAND = 0.7, BASE_TOP = 2 * BASE_STOREY + BAND;
/** Storeys of the tower over the base, and how many of them the full plan reaches before the top steps back. */
const STOREYS = 22, BODY = 19;
/** The tower on the lot, in metres along the avenue front from the west corner (x) and out from the front (d, negative inward). */
const T = { x0: 13, x1: 51.5, d0: -20, d1: 0 };
/** Along the front: where the stone gives way to the brown strip, and the strip to the balconies. */
const BROWN_X0 = 24, BROWN_X1 = 33;
/** The balconies turn the corner and run this far back along the east wall. */
const EAST_BALCONIES = 9;
/** How deep the balconies are: the glass wall stands this far behind the face. */
const DEEP = 1.6;

type Code = { a: [number, number, number, number]; b: [number, number, number, number] };
const code = (style: number, material: number, bay: number, storeys: number): Code =>
  ({ a: [style + 16 * GROUND.blank, SEED, 0, 0], b: [storeys, bayCode(bay), material, 0] });
const STONE = code(STYLE.public, MAT.cladding, 2.1, STOREYS), STRIP = code(STYLE.public, MAT.flat, 1.7, STOREYS);
const CURTAIN = code(STYLE.curtain, MAT.flat, 1.5, STOREYS), SHOPS = code(STYLE.curtain, MAT.flat, 2.6, 1), UPPER = code(STYLE.curtain, MAT.flat, 1.4, 1);
const PLAIN = code(STYLE.plain, MAT.cladding, 3, 1);

export const hausart: Landmark = (f, env, out) => {
  // The four corners of the outline, which is very nearly a rectangle.
  const corner = (dx: number, dy: number): Pt => f.outer.reduce((best, p) => (p[0] * dx + p[1] * dy > best[0] * dx + best[1] * dy ? p : best));
  const NW = corner(-1, 1), NE = corner(1, 1), SW = corner(-1, -1);
  const len = Math.hypot(NE[0] - NW[0], NE[1] - NW[1]);
  const tx = (NE[0] - NW[0]) / len, ty = (NE[1] - NW[1]) / len;
  // x east along the avenue front, d north out of it.
  const F: Frame = { o: NW, tx, ty, nx: -ty, ny: tx };
  // The kit's boxes take a frame whose d points to the right of x: this one, with d turned round.
  const K: Frame = { o: NW, tx, ty, nx: ty, ny: -tx };
  const kbox = (mesh: Mesh, x0: number, x1: number, d0: number, d1: number, y0: number, y1: number, color: Rgb): void => box(mesh, K, x0, x1, -d1, -d0, y0, y1, color);
  const depth = -((SW[0] - NW[0]) * F.nx + (SW[1] - NW[1]) * F.ny);
  const L = { x0: 0, x1: len, d0: -depth, d1: 0 };

  const H = (p: Pt): number => env.ground(p[0], p[1]);
  const g = f.outer.reduce((s, p) => s + H(p), 0) / f.outer.length;
  const low = Math.min(...f.outer.map(H)) - 1;
  const t0 = g + BASE_TOP; // floor of the tower's first storey
  const storey = (n: number): number => t0 + n * FLOOR;

  /**
   * An upright face from (x0, d0) to (x1, d1) of the frame, facing the left of that direction, from y0 to y1.
   * The window grid counts bays of `bay` metres from u0 and storeys of `per` metres from `from`.
   */
  const face = (x0: number, d0: number, x1: number, d1: number, y0: number, y1: number, color: Rgb, c: Code, bay: number, from = t0, per = FLOOR, u0 = 0): void => {
    const w = Math.hypot(x1 - x0, d1 - d0) / bay, v0 = (y0 - from) / per, v1 = (y1 - from) / per;
    upright(out.walls, F, x0, d0, x1, d1, y0, y1, color, { uv: [[u0, v0], [u0 + w, v0], [u0 + w, v1], [u0, v1]], a: c.a, b: c.b });
  };
  /** The four sides of a box in the frame (north, east, south, west), each with its own look, and a lid. */
  const sides = (r: { x0: number; x1: number; d0: number; d1: number }, y0: number, y1: number, look: (side: 'n' | 'e' | 's' | 'w') => [Rgb, Code, number] | null, lid = true): void => {
    const n = look('n'), e = look('e'), s = look('s'), w = look('w');
    if (n) face(r.x0, r.d1, r.x1, r.d1, y0, y1, ...n);
    if (e) face(r.x1, r.d1, r.x1, r.d0, y0, y1, ...e);
    if (s) face(r.x1, r.d0, r.x0, r.d0, y0, y1, ...s);
    if (w) face(r.x0, r.d0, r.x0, r.d1, y0, y1, ...w);
    if (lid) cap(out.roofs, ringRegion(oriented([at(F, r.x0, r.d0), at(F, r.x1, r.d0), at(F, r.x1, r.d1), at(F, r.x0, r.d1)], true)), y1, true, linear(hex('#8a8883')));
  };
  const stone = (): [Rgb, Code, number] => [SAND, STONE, 2.1];

  // ---------------------------------------------------------------- the glass base
  const sh = (y: number, c: Code, bay: number, color: Rgb): [Rgb, Code, number, number, number] => [color, c, bay, y, BASE_STOREY];
  for (const [y0, y1, c, bay, color] of [[low, g + BASE_STOREY, SHOPS, 2.6, SHOP_GLASS], [g + BASE_STOREY, g + 2 * BASE_STOREY, UPPER, 1.4, UPPER_GLASS]] as const) {
    const [col, cd, b, from, per] = sh(g, c, bay, color);
    // Glass on the avenue, on the lane to the east and on the west end; the back, toward the school yard, is plain.
    face(L.x0, L.d1, L.x1, L.d1, y0, y1, col, cd, b, from, per);
    face(L.x1, L.d1, L.x1, L.d0, y0, y1, col, cd, b, from, per);
    face(L.x0, L.d0, L.x0, L.d1, y0, y1, col, cd, b, from, per);
    face(L.x1, L.d0, L.x0, L.d0, y0, y1, shade(SAND, 0.95), PLAIN, 3, from, per);
  }
  // The white band round the top of the base, standing a little proud of the glass, and its roof.
  const bandY0 = g + 2 * BASE_STOREY, edge = { x0: L.x0 - 0.3, x1: L.x1 + 0.3, d0: L.d0 - 0.3, d1: L.d1 + 0.3 };
  sides(edge, bandY0, t0, () => [WHITE, PLAIN, 3], false);
  const ring = (r: { x0: number; x1: number; d0: number; d1: number }): Pt[] => oriented([at(F, r.x0, r.d0), at(F, r.x1, r.d0), at(F, r.x1, r.d1), at(F, r.x0, r.d1)], true);
  cap(out.roofs, ringRegion(ring(edge)), t0, true, linear(hex('#9a9893')));
  cap(out.roofs, ringRegion(ring(edge)), bandY0, false, linear(shade(WHITE, 0.7)));
  if (out.detail) {
    // A white band where the upper floor passes behind the glass, and the upper storey's white grid on the avenue side.
    const y = g + BASE_STOREY, detail = out.detail;
    kbox(detail, L.x0, L.x1, 0, 0.15, y - 0.2, y + 0.3, WHITE);
    kbox(detail, L.x1, L.x1 + 0.15, L.d0, L.d1 + 0.15, y - 0.2, y + 0.3, WHITE);
    kbox(detail, L.x0 - 0.15, L.x0, L.d0, L.d1 + 0.15, y - 0.2, y + 0.3, WHITE);
    const n = Math.round(len / 1.4);
    for (let k = 1; k < n; k++) kbox(detail, (k * len) / n - 0.05, (k * len) / n + 0.05, 0, 0.08, y + 0.3, bandY0, WHITE);
    kbox(detail, L.x0, L.x1, 0, 0.08, y + 0.3 + (bandY0 - y - 0.3) / 2 - 0.04, y + 0.3 + (bandY0 - y - 0.3) / 2 + 0.04, WHITE);
  }

  // ---------------------------------------------------------------- the tower's walls
  const top = storey(BODY);
  // West end and back: stone with tall windows.
  face(T.x0, T.d0, T.x0, T.d1, t0, top, SAND, STONE, 2.1);
  face(T.x1, T.d0, 31, T.d0, t0, top, SAND, STONE, 2.1);
  face(21, T.d0, T.x0, T.d0, t0, top, SAND, STONE, 2.1);
  // The back has a stack of balconies in its middle too.
  face(31, T.d0 + DEEP, 21, T.d0 + DEEP, t0, top, GLASS, CURTAIN, 1.5);
  face(31, T.d0, 31, T.d0 + DEEP, t0, top, SAND, PLAIN, 3);
  face(21, T.d0 + DEEP, 21, T.d0, t0, top, SAND, PLAIN, 3);
  // The front: stone, then the brown strip, then the glass behind the balconies.
  face(T.x0, T.d1, BROWN_X0, T.d1, t0, top, SAND, STONE, 2.1);
  face(BROWN_X0, T.d1, BROWN_X1, T.d1, t0, top, BROWN, STRIP, 1.7);
  face(BROWN_X1, T.d1, BROWN_X1, T.d1 - DEEP, t0, top, BROWN, PLAIN, 3); // the strip's end beside the balconies
  face(BROWN_X1, T.d1 - DEEP, T.x1 - DEEP, T.d1 - DEEP, t0, top, GLASS, CURTAIN, 1.5);
  // The east wall: the balconies come round the corner, then stone.
  face(T.x1 - DEEP, T.d1 - DEEP, T.x1 - DEEP, T.d1 - EAST_BALCONIES, t0, top, GLASS, CURTAIN, 1.5);
  face(T.x1 - DEEP, T.d1 - EAST_BALCONIES, T.x1, T.d1 - EAST_BALCONIES, t0, top, SAND, PLAIN, 3);
  face(T.x1, T.d1 - EAST_BALCONIES, T.x1, T.d0, t0, top, SAND, STONE, 2.1);
  // The roof of the body, a terrace round the stepped top (it also closes the balcony recesses).
  cap(out.roofs, ringRegion(ring(T)), top, true, linear(hex('#8a8883')));

  // ---------------------------------------------------------------- balconies: white slabs and glass fronts
  if (out.detail && out.rail) {
    const detail = out.detail, rail = out.rail;
    const glassRail = hex('#b9cad3');
    for (let n = 0; n <= BODY; n++) {
      const y = storey(n);
      // The front run and the corner.
      kbox(detail, BROWN_X1, T.x1, -DEEP, 0.05, y - 0.28, y, WHITE);
      kbox(detail, T.x1 - DEEP, T.x1 + 0.05, -EAST_BALCONIES, -DEEP, y - 0.28, y, WHITE);
      kbox(detail, 21, 31, T.d0 - 0.05, T.d0 + DEEP, y - 0.28, y, WHITE);
      if (n === BODY) continue;
      railQuad(rail, F, BROWN_X1, 0, T.x1, 0, y, y + 1.05, glassRail, 4);
      railQuad(rail, F, T.x1, 0, T.x1, -EAST_BALCONIES, y, y + 1.05, glassRail, 4);
      railQuad(rail, F, 31, T.d0, 21, T.d0, y, y + 1.05, glassRail, 4);
      // Low walls between neighbours' balconies along the front.
      for (const x of [40, 46]) kbox(detail, x - 0.1, x + 0.1, -DEEP, 0, y, y + 2.6, shade(WHITE, 0.95));
    }
  }

  // ---------------------------------------------------------------- the boxes standing out of the walls
  /** A stone frame, open at the front, around glazing set back inside it: `out` is how far it stands out. */
  const frameBox = (r: { x0: number; x1: number; d0: number; d1: number }, from: number, storeys: number, facing: 'n' | 'e'): void => {
    const y0 = storey(from) - 0.3, y1 = storey(from + storeys) + 0.3, rim = 0.45;
    // The outside of the frame: the sides, the top and the soffit.
    sides(r, y0, y1, (s) => (s === facing ? null : [SAND, PLAIN, 3]));
    cap(out.roofs, ringRegion(ring(r)), y0, false, linear(shade(SAND, 0.7)));
    // The rim round the open face, and the glass inside it.
    if (facing === 'n') {
      face(r.x0, r.d1, r.x0 + rim, r.d1, y0, y1, SAND, PLAIN, 3);
      face(r.x1 - rim, r.d1, r.x1, r.d1, y0, y1, SAND, PLAIN, 3);
      face(r.x0 + rim, r.d1, r.x1 - rim, r.d1, y1 - rim, y1, SAND, PLAIN, 3);
      face(r.x0 + rim, r.d1, r.x1 - rim, r.d1, y0, y0 + rim, SAND, PLAIN, 3);
      face(r.x0 + rim, r.d1 - 1.0, r.x1 - rim, r.d1 - 1.0, y0 + rim, y1 - rim, GLASS, CURTAIN, 1.5);
      face(r.x0 + rim, r.d1, r.x0 + rim, r.d1 - 1.0, y0 + rim, y1 - rim, shade(SAND, 0.85), PLAIN, 3);
      face(r.x1 - rim, r.d1 - 1.0, r.x1 - rim, r.d1, y0 + rim, y1 - rim, shade(SAND, 0.85), PLAIN, 3);
    } else {
      face(r.x1, r.d1, r.x1, r.d1 - rim, y0, y1, SAND, PLAIN, 3);
      face(r.x1, r.d0 + rim, r.x1, r.d0, y0, y1, SAND, PLAIN, 3);
      face(r.x1, r.d1 - rim, r.x1, r.d0 + rim, y1 - rim, y1, SAND, PLAIN, 3);
      face(r.x1, r.d1 - rim, r.x1, r.d0 + rim, y0, y0 + rim, SAND, PLAIN, 3);
      face(r.x1 - 1.2, r.d1 - rim, r.x1 - 1.2, r.d0 + rim, y0 + rim, y1 - rim, GLASS, CURTAIN, 1.5);
    }
    if (out.detail) {
      // The floors inside, so the frame does not look hollow.
      for (let k = 1; k < storeys; k++) {
        const y = storey(from + k);
        if (facing === 'n') kbox(out.detail, r.x0 + rim, r.x1 - rim, r.d1 - 1.0, r.d1, y - 0.25, y, shade(SAND, 0.95));
        else kbox(out.detail, r.x1 - 1.2, r.x1, r.d0 + rim, r.d1 - rim, y - 0.25, y, shade(SAND, 0.95));
      }
    }
  };
  // A wide frame across the balconies on the front, a third of the way up.
  frameBox({ x0: BROWN_X1 + 1, x1: T.x1 - 2, d0: -0.2, d1: 1.2 }, 7, 2, 'n');
  // At the east end of the front, higher up.
  frameBox({ x0: T.x1 - 6.5, x1: T.x1 + 0.6, d0: -1, d1: 2.2 }, 12, 2, 'n');
  // On the east wall at its back end, two of them.
  frameBox({ x0: T.x1 - 0.5, x1: T.x1 + 2.4, d0: T.d0 + 0.5, d1: T.d0 + 7.5 }, 4, 2, 'e');
  frameBox({ x0: T.x1 - 0.5, x1: T.x1 + 2.4, d0: T.d0 + 1, d1: T.d0 + 8 }, 14, 3, 'e');

  // ---------------------------------------------------------------- the top, stepping back
  // West block: stone, three storeys over the body.
  const west = { x0: T.x0, x1: BROWN_X1, d0: T.d0, d1: T.d1 - 1.5 };
  sides(west, top, storey(STOREYS), stone);
  // The brown strip carries on up its front to the very top.
  face(BROWN_X0, west.d1 + 0.02, BROWN_X1, west.d1 + 0.02, top, storey(STOREYS) + 1.2, BROWN, STRIP, 1.7);
  // East block: two storeys, glass in front.
  const east = { x0: BROWN_X1 + 3, x1: T.x1, d0: T.d0 + 3, d1: T.d1 - 3 };
  sides(east, top, storey(STOREYS - 1), (s) => (s === 'n' || s === 'e' ? [GLASS, CURTAIN, 1.5] : stone()));
  // Open frames crowning both corners of the front.
  frameBox({ x0: T.x0 - 0.5, x1: T.x0 + 7, d0: west.d1 - 1, d1: west.d1 + 1.5 }, STOREYS - 2, 2, 'n');
  frameBox({ x0: east.x1 - 7, x1: east.x1 + 0.5, d0: east.d1 - 1, d1: east.d1 + 1.5 }, STOREYS - 3, 2, 'n');
  // Parapets.
  if (out.detail) {
    for (const r of [west, east]) {
      const y = r === west ? storey(STOREYS) : storey(STOREYS - 1);
      kbox(out.detail, r.x0, r.x1, r.d1 - 0.25, r.d1, y, y + 0.9, shade(SAND, 0.97));
      kbox(out.detail, r.x0, r.x1, r.d0, r.d0 + 0.25, y, y + 0.9, shade(SAND, 0.97));
      kbox(out.detail, r.x0, r.x0 + 0.25, r.d0, r.d1, y, y + 0.9, shade(SAND, 0.97));
      kbox(out.detail, r.x1 - 0.25, r.x1, r.d0, r.d1, y, y + 0.9, shade(SAND, 0.97));
    }
  }

  // ---------------------------------------------------------------- shop boards over the glass
  if (out.signs) {
    const board = (id: number, x: number, w: number, name: string, sub: string, colors: [string, string]): void => {
      const p = at(F, x, 0.08);
      out.signs!.push({ id, dist: 0, x: p[0], y: p[1], h: g + BASE_STOREY - 0.55, w, height: 0.7, nx: F.nx, ny: F.ny, name, sub, kind: 5, colors });
    };
    board(10653182295, 38, 5.5, 'ხალიკ ბანკი', 'Halyk Bank', ['#1f7a4d', '#f3e7b0']); // the bank, green
    board(11688751182, 4, 4, 'კასკო', 'Kasco', ['#1d1d1f', '#f2f2f0']);
    board(-600001, 16, 4.5, 'ბიუთი სენთი', 'BEAUTY SCENT', ['#151515', '#d9b25a']); // the perfume shop, black with gold
  }
};
