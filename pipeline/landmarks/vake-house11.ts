// 11 Otar Taktakishvili Street, beside the yard gate of the Antre house. Built from Street View
// photographs (June 2025) sent by the owner of the project; sizes are read off the photographs,
// so they are estimates.
//
// A narrow eight-storey house in beige render, its front in three parts. On the left, rounded
// concrete balconies stacked one above the other, the lowest carried on a round column; under it
// a barred bow window over a grey band and a recessed entrance, and a white garage door beside it.
// In the middle a stair tower standing forward of the front, with a tall window on every landing
// in a recessed strip. On the right, yellow brick with a rounded glazed bay running up to the
// roof, an arched barred window over a small curved iron balcony, and a grey garage door.
import earcut from 'earcut';
import { FINISH, GROUND, MAT, STYLE, bayCode } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { at, box, cap, hex, level, linear, railQuad, shade } from '../lib/buildings.ts';
import type { BuildingMeshes, Frame } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { PANE_UV, band, faceOf, fanCap, halfRound, outward, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Code, Landmark } from '../lib/landmarks.ts';
import type { Mesh } from '../lib/mesh.ts';

const SEED = 57;
// ---- heights: the ground storey is taller than the rest
const GROUND_H = 3.3, STOREY = 3.0, UPPER = 7;
/** Floor of storey k above the ground storey (1 = the storey of the bow window), above the street level g. */
const floorAt = (k: number): number => GROUND_H + (k - 1) * STOREY;
const TOP = floorAt(UPPER + 1), PARAPET = 0.5;

// ---- colours (sRGB)
const RENDER = hex('#ddd0b1'), BRICK = hex('#d6c19d'), CONCRETE = hex('#c6beac'), WHITE = hex('#e6e3da');
const BAND = hex('#8f979d'), COLUMN = hex('#a9abaa'), GARAGE = hex('#7f817c'), BROWN = hex('#4a3426'), IRON = hex('#2e2d2c');
const FLOOR_TILE = hex('#8c8984');

const PLASTER = plainCode(SEED, MAT.plaster);
const BRICKS = plainCode(SEED, MAT.brick);
const WHITE_PANE = (w: number): Code => paneCode(SEED, w, FINISH.light);
const DARK_PANE = (w: number): Code => paneCode(SEED, w, FINISH.dark);
const STAIR_PANE = (w: number): Code => paneCode(SEED, w, FINISH.dark | FINISH.lattice);

type Out = BuildingMeshes;

/** A window set almost flush in the wall: white plastic with a middle mullion, or brown with iron bars. */
function windowAt(out: Out, f: Frame, s0: number, s1: number, y0: number, y1: number, d: number, kind: 'white' | 'barred'): void {
  if (!out.glaze || !out.detail) return;
  const w = s1 - s0, frame = kind === 'white' ? WHITE : BROWN;
  wallQuad(out.glaze, f, s0, s1, y0, y1, d, frame, kind === 'white' ? WHITE_PANE(w) : DARK_PANE(w), PANE_UV);
  const t = 0.06, d1 = d + 0.05;
  box(out.detail, f, s0 - t, s0, d - 0.03, d1, y0, y1, frame);
  box(out.detail, f, s1, s1 + t, d - 0.03, d1, y0, y1, frame);
  box(out.detail, f, s0 - t, s1 + t, d - 0.03, d1, y1, y1 + t, frame);
  box(out.detail, f, s0 - t - 0.03, s1 + t + 0.03, d - 0.03, d + 0.1, y0 - 0.05, y0, shade(WHITE, 0.9)); // sill
  if (kind === 'white') {
    if (w > 0.8) box(out.detail, f, (s0 + s1) / 2 - 0.035, (s0 + s1) / 2 + 0.035, d, d1, y0, y1, frame);
  } else bars(out.detail, f, s0, s1, y0, y1, d + 0.08);
}
function bars(detail: Mesh, f: Frame, s0: number, s1: number, y0: number, y1: number, d: number): void {
  const n = Math.max(2, Math.round((s1 - s0) / 0.13));
  for (let k = 1; k < n; k++) {
    const x = s0 + ((s1 - s0) * k) / n;
    box(detail, f, x - 0.012, x + 0.012, d - 0.012, d + 0.012, y0, y1, IRON);
  }
  for (const y of [y0 + 0.25, (y0 + y1) / 2, y1 - 0.25]) box(detail, f, s0, s1, d - 0.012, d + 0.012, y - 0.015, y + 0.015, IRON);
}

/** A frame along one straight piece of a curved front, facing out of it. */
function facet(f: Frame, a: Pt, b: Pt): { fr: Frame; len: number } {
  const { f: fr, len } = faceOf(at(f, a[0], a[1]), at(f, b[0], b[1]));
  return { fr, len };
}

/** A rounded concrete balcony with a solid parapet, as on every storey of the left part. */
function roundBalcony(detail: Mesh, f: Frame, c: number, w: number, depth: number, y: number): void {
  const outer = halfRound(c, w, depth, 14), inner = halfRound(c, w - 0.12, depth - 0.12, 14), mid: Pt = [c, 0];
  fanCap(detail, f, [mid, ...inner], y, true, shade(CONCRETE, 0.9));
  fanCap(detail, f, [mid, ...outer], y - 0.22, false, shade(CONCRETE, 0.75));
  band(detail, f, outer, y - 0.22, y + 1.0, mid, CONCRETE);
  band(detail, f, inner, y, y + 1.0, mid, shade(CONCRETE, 0.85), true);
  for (let k = 0; k + 1 < outer.length; k++) {
    const [a, b, bi, ai] = [outer[k], outer[k + 1], inner[k + 1], inner[k]];
    detail.quad(p3(f, a[0], a[1], y + 1.0), p3(f, b[0], b[1], y + 1.0), p3(f, bi[0], bi[1], y + 1.0), p3(f, ai[0], ai[1], y + 1.0), [0, 1, 0], shade(CONCRETE, 1.05));
  }
}

/** A rounded window standing out of the wall: render below and above, a band of glass between, in facets. */
function bowWindow(out: Out, f: Frame, c: number, w: number, depth: number, y0: number, y1: number): void {
  if (!out.glaze || !out.detail) return;
  const pts = halfRound(c, w, depth, 5), mid: Pt = [c, 0], g0 = y0 + 0.55, g1 = y1 - 0.35;
  for (let k = 0; k + 1 < pts.length; k++) {
    const { fr, len } = facet(f, pts[k], pts[k + 1]);
    wallQuad(out.walls, fr, 0, len, y0, g0, 0, RENDER, PLASTER, [0, len / 3, 0, 0.2]);
    wallQuad(out.walls, fr, 0, len, g1, y1, 0, RENDER, PLASTER, [0, len / 3, 0, 0.1]);
    wallQuad(out.glaze, fr, 0, len, g0, g1, -0.04, BROWN, DARK_PANE(len), PANE_UV);
    box(out.detail, fr, -0.04, 0.04, -0.06, 0.03, g0, g1, BROWN);
    bars(out.detail, fr, 0.05, len - 0.05, g0, g1, 0.05);
  }
  band(out.detail, f, pts, g0 - 0.06, g0, mid, shade(WHITE, 0.9)); // sill
  fanCap(out.detail, f, [mid, ...pts], y0, false, BAND);
  fanCap(out.detail, f, [mid, ...pts], y1, true, shade(RENDER, 0.9));
}

/** The rounded glazed bay of the right part: white frames, a low white panel at each floor. */
function glazedBay(out: Out, f: Frame, c: number, w: number, depth: number, y0: number, storeys: number, y1: number): void {
  if (!out.glaze || !out.detail) return;
  const pts = halfRound(c, w, depth, 6), mid: Pt = [c, 0];
  for (let k = 0; k + 1 < pts.length; k++) {
    const { fr, len } = facet(f, pts[k], pts[k + 1]);
    for (let j = 0; j < storeys; j++) {
      const yF = y0 + j * STOREY, yT = Math.min(y1, yF + STOREY);
      box(out.detail, fr, 0, len, -0.05, 0.02, yF, yF + 0.45, WHITE);
      wallQuad(out.glaze, fr, 0, len, yF + 0.45, yT, -0.03, WHITE, WHITE_PANE(len), PANE_UV);
      box(out.detail, fr, 0, len, -0.05, 0.03, yF + 1.45, yF + 1.5, WHITE); // transom
    }
    box(out.detail, fr, -0.04, 0.04, -0.06, 0.03, y0, y1, WHITE);
  }
  fanCap(out.detail, f, [mid, ...pts], y0, false, WHITE);
  fanCap(out.detail, f, [mid, ...pts], y1, true, WHITE);
  band(out.detail, f, pts, y1, y1 + 0.2, mid, WHITE);
}

/** A round column, as an eight-sided post, with its box for the player. */
function column(detail: Mesh, f: Frame, s: number, d: number, r: number, y0: number, y1: number, solids: Out['solids']): void {
  const ring: Pt[] = [];
  for (let k = 0; k <= 8; k++) ring.push([s + Math.cos((k / 8) * Math.PI * 2) * r, d + Math.sin((k / 8) * Math.PI * 2) * r]);
  band(detail, f, ring, y0, y1, [s, d], COLUMN);
  solidIn(solids, f, s - r, s + r, d - r, d + r, y0, y1);
}

export const house11: Landmark = (fp, env, out) => {
  const corner = (dx: number, dy: number): Pt => fp.outer.reduce((best, p) => (p[0] * dx + p[1] * dy > best[0] * dx + best[1] * dy ? p : best));
  const NE = corner(1, 1), SE = corner(1, -1), SW = corner(-1, -1), NW = corner(-1, 1);
  const east = faceOf(SE, NE), south = faceOf(SW, SE), west = faceOf(NW, SW), north = faceOf(NE, NW);
  const f = east.f, L = east.len;
  const streetAt = (s: number): number => env.ground(...at(f, s, 1.0));
  // Heights are counted from the street at the foot of the front.
  const g = (streetAt(0.5) + streetAt(L - 0.5)) / 2;
  let low = Infinity;
  for (const p of fp.outer) low = Math.min(low, env.ground(p[0], p[1]));
  low = Math.min(low, streetAt(0), streetAt(L)) - 1;
  const top = g + TOP, wallTop = top + PARAPET;
  const Y = (k: number): number => g + floorAt(k);

  // ---- the front wall, with the entrance cut into it
  const ent = { s0: 2.6, s1: 5.1, depth: 1.2 }, entFloor = streetAt((ent.s0 + ent.s1) / 2), entTop = g + 2.75;
  {
    const flat = [0, low, L, low, L, wallTop, 0, wallTop, ent.s0, entFloor - 0.05, ent.s1, entFloor - 0.05, ent.s1, entTop, ent.s0, entTop];
    const tris = earcut(flat, [4]), first = out.walls.pos.length / 3;
    for (let i = 0; i < flat.length; i += 2) {
      const p = at(f, flat[i], 0);
      out.walls.vertex(p[0], p[1], flat[i + 1], outward(f), RENDER, { u: flat[i] / 3, v: (flat[i + 1] - g) / 3, a: PLASTER.a, b: PLASTER.b });
    }
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      const ccw = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1]) > 0;
      out.walls.idx.push(first + a, first + (ccw ? b : c), first + (ccw ? c : b));
    }
    // The recess: back wall, sides and ceiling are solid, so they are walls too.
    const back: Frame = { ...f, o: at(f, 0, -ent.depth) };
    wallQuad(out.walls, back, ent.s0, ent.s1, entFloor - 0.05, entTop, 0, RENDER, PLASTER, [0, 1, 0, 1]);
    out.walls.quad(p3(f, ent.s0, 0, entFloor - 0.05), p3(f, ent.s0, -ent.depth, entFloor - 0.05), p3(f, ent.s0, -ent.depth, entTop), p3(f, ent.s0, 0, entTop), [f.tx, 0, -f.ty], shade(RENDER, 0.9));
    out.walls.quad(p3(f, ent.s1, -ent.depth, entFloor - 0.05), p3(f, ent.s1, 0, entFloor - 0.05), p3(f, ent.s1, 0, entTop), p3(f, ent.s1, -ent.depth, entTop), [-f.tx, 0, f.ty], shade(RENDER, 0.9));
    out.walls.quad(p3(f, ent.s0, 0, entTop), p3(f, ent.s1, 0, entTop), p3(f, ent.s1, -ent.depth, entTop), p3(f, ent.s0, -ent.depth, entTop), [0, -1, 0], shade(RENDER, 0.7));
  }

  // ---- the stair tower standing forward of the front
  const tw = { s0: 5.3, s1: 9.5, out: 0.55, c0: 6.75, c1: 8.05, back: 0.25 }, towerTop = wallTop + 0.6;
  {
    const uv = (s0: number, s1: number, y0: number, y1: number): [number, number, number, number] => [s0 / 3, s1 / 3, (y0 - g) / 3, (y1 - g) / 3];
    wallQuad(out.walls, f, tw.s0, tw.c0, low, towerTop, tw.out, RENDER, PLASTER, uv(tw.s0, tw.c0, low, towerTop));
    wallQuad(out.walls, f, tw.c1, tw.s1, low, towerTop, tw.out, RENDER, PLASTER, uv(tw.c1, tw.s1, low, towerTop));
    wallQuad(out.walls, f, tw.c0, tw.c1, low, towerTop, tw.back, shade(RENDER, 0.95), PLASTER, uv(tw.c0, tw.c1, low, towerTop));
    const side = (s: number, d0: number, d1: number, dir: number): void =>
      out.walls.quad(p3(f, s, d0, low), p3(f, s, d1, low), p3(f, s, d1, towerTop), p3(f, s, d0, towerTop), [f.tx * dir, 0, -f.ty * dir], shade(RENDER, 0.88));
    side(tw.s0, 0, tw.out, -1);
    side(tw.s1, 0, tw.out, 1);
    side(tw.c0, tw.back, tw.out, 1);
    side(tw.c1, tw.back, tw.out, -1);
    // Its top stands above the roof.
    out.walls.quad(p3(f, tw.s0, -3, towerTop), p3(f, tw.s1, -3, towerTop), p3(f, tw.s1, tw.out, towerTop), p3(f, tw.s0, tw.out, towerTop), [0, 1, 0], shade(RENDER, 0.8));
    out.walls.quad(p3(f, tw.s1, -3, wallTop), p3(f, tw.s0, -3, wallTop), p3(f, tw.s0, -3, towerTop), p3(f, tw.s1, -3, towerTop), [-f.nx, 0, f.ny], shade(RENDER, 0.85));
    for (const [s, dir] of [[tw.s0, -1], [tw.s1, 1]] as const) {
      out.walls.quad(p3(f, s, -3, wallTop), p3(f, s, 0, wallTop), p3(f, s, 0, towerTop), p3(f, s, -3, towerTop), [f.tx * dir, 0, -f.ty * dir], shade(RENDER, 0.85));
    }
  }

  // ---- the other three walls: ordinary windows, drawn by the shader
  for (const face of [south, west, north]) {
    const bays = Math.max(1, Math.round(face.len / 3.2)), bw = face.len / bays;
    const code: Code = { a: [STYLE.block + 16 * GROUND.homes, SEED, 0, 0], b: [UPPER + 1, bayCode(bw), MAT.plaster, 0] };
    wallQuad(out.walls, face.f, 0, face.len, low, wallTop, 0, RENDER, code, [0, bays, (low - g - 0.3) / 3, (wallTop - g - 0.3) / 3]);
  }
  // ---- roof
  cap(out.roofs, ringRegion(oriented([SW, SE, NE, NW], true)), top, true, linear(hex('#6b6863')));

  const detail = out.detail, glaze = out.glaze, rail = out.rail;
  if (!detail || !glaze || !rail) return;
  // Parapet coping all round.
  for (const face of [east, south, west, north]) box(detail, face.f, -0.05, face.len + 0.05, -0.3, 0.06, wallTop, wallTop + 0.08, shade(RENDER, 1.08));

  // ---- left part
  // White garage door.
  {
    const s0 = 0.2, s1 = 2.05, y0 = streetAt(1.1), y1 = g + 2.5;
    box(detail, f, s0, s1, 0, 0.04, y0 - 0.1, y1, WHITE);
    for (let k = 1; k < 4; k++) box(detail, f, s0 + ((s1 - s0) * k) / 4 - 0.02, s0 + ((s1 - s0) * k) / 4 + 0.02, 0.04, 0.06, y0, y1, shade(WHITE, 0.88));
    box(detail, f, s0 - 0.06, s1 + 0.06, 0, 0.07, y1, y1 + 0.08, shade(WHITE, 0.85));
  }
  // The entrance: a white door and a shop window at the back of the recess, under a grey band.
  {
    const back: Frame = { ...f, o: at(f, 0, -ent.depth + 0.02) };
    box(detail, back, 2.75, 3.65, 0, 0.05, entFloor, entFloor + 2.2, WHITE);
    wallQuad(glaze, back, 3.85, 4.95, entFloor + 0.35, entTop - 0.15, 0.01, BROWN, DARK_PANE(1.1), PANE_UV);
    level(detail, f, ent.s0, ent.s1, -ent.depth, 0, entFloor + 0.02, true, FLOOR_TILE);
    box(detail, f, 2.3, 5.25, 0, 0.78, entTop, g + GROUND_H, BAND);
    column(detail, f, 2.35, 1.1, 0.15, streetAt(2.35) - 0.1, Y(2) - 0.22, out.solids);
  }
  // Bow window over the entrance, and the rounded balconies above it.
  bowWindow(out, f, 3.75, 1.4, 0.7, Y(1), Y(2) - 0.22);
  windowAt(out, f, 0.4, 1.6, Y(1) + 0.6, Y(1) + 2.4, 0.04, 'barred');
  for (let k = 2; k <= UPPER; k++) {
    roundBalcony(detail, f, 3.2, 1.55, 1.45, Y(k));
    windowAt(out, f, 0.4, 1.45, Y(k) + 0.85, Y(k) + 2.35, 0.04, 'white');
    windowAt(out, f, 2.6, 3.4, Y(k) + 0.08, Y(k) + 2.35, 0.04, 'white'); // balcony door
    windowAt(out, f, 4.6, 5.15, Y(k) + 0.85, Y(k) + 2.35, 0.04, 'white');
  }
  // Brick on the upper storeys at the left edge.
  wallQuad(out.walls, f, 0, 1.95, Y(4) - 0.4, top, 0.02, BRICK, BRICKS, [0, 0.65, 0, 1]);

  // ---- the stair tower: a tall window on every landing in the recessed strip, a slit in the left pier
  {
    const strip: Frame = { ...f, o: at(f, 0, tw.back) }, pier: Frame = { ...f, o: at(f, 0, tw.out) };
    for (let k = 1; k <= UPPER; k++) {
      const y0 = Y(k) + 0.45, y1 = Math.min(Y(k) + 2.75, top - 0.2);
      wallQuad(glaze, strip, 6.95, 7.85, y0, y1, 0.02, BROWN, STAIR_PANE(0.9), PANE_UV);
      box(detail, strip, 6.9, 7.9, 0, 0.12, y0 - 0.06, y0, shade(RENDER, 0.9));
      wallQuad(glaze, pier, 5.78, 6.06, Y(k) + 0.6, Y(k) + 2.5, 0.02, BROWN, DARK_PANE(0.3), PANE_UV);
    }
    // A low door at the foot of the strip.
    box(detail, strip, 7.0, 7.8, 0, 0.05, streetAt(7.4) - 0.05, g + 2.2, hex('#6d5f50'));
  }

  // ---- right part
  // Yellow brick from the first floor up.
  wallQuad(out.walls, f, tw.s1, L, Y(1) - 0.3, top, 0.02, BRICK, BRICKS, [0, (L - tw.s1) / 3, 0, 1]);
  // A white door with a small barred window above it, then the grey garage door between white piers.
  {
    const y0 = streetAt(10.05);
    box(detail, f, 9.7, 10.4, 0, 0.05, y0 - 0.05, g + 2.2, WHITE);
    windowAt(out, f, 9.75, 10.35, g + 2.45, g + 3.0, 0.03, 'barred');
    const s0 = 10.75, s1 = 13.2, gy = streetAt(12);
    box(detail, f, s0, s1, 0, 0.03, gy - 0.1, g + 2.65, GARAGE);
    box(detail, f, (s0 + s1) / 2 - 0.02, (s0 + s1) / 2 + 0.02, 0.03, 0.05, gy, g + 2.65, shade(GARAGE, 0.8));
    for (const y of [gy + 0.9, gy + 1.8]) box(detail, f, s0, s1, 0.03, 0.05, y - 0.02, y + 0.02, shade(GARAGE, 0.85));
    box(detail, f, 12.3, 12.75, 0.03, 0.04, g + 1.6, g + 2.15, hex('#d9d6cf')); // the no-parking notice
    for (const s of [s0 - 0.2, s1]) box(detail, f, s, s + 0.2, 0, 0.12, gy - 0.1, Y(1), WHITE);
    box(detail, f, s0 - 0.2, s1 + 0.2, 0, 0.12, g + 2.65, Y(1), WHITE);
  }
  // The curved iron balcony on its white base, and the arched barred window behind it.
  {
    const c = 12.3, w = 1.25, depth = 0.6, yB = Y(1) + 0.6;
    const outer = halfRound(c, w, depth, 10), mid: Pt = [c, 0];
    band(detail, f, outer, Y(1), yB, mid, WHITE);
    fanCap(detail, f, [mid, ...outer], yB, true, shade(WHITE, 0.9));
    fanCap(detail, f, [mid, ...outer], Y(1), false, shade(WHITE, 0.75));
    const r = halfRound(c, w - 0.03, depth - 0.03, 10);
    for (let k = 0; k + 1 < r.length; k++) {
      const { fr, len } = facet(f, r[k], r[k + 1]);
      railQuad(rail, fr, len, 0, 0, 0, yB, yB + 0.85, IRON, 0);
    }
    const a0 = 11.4, a1 = 13.2, rad = (a1 - a0) / 2, spring = yB + 1.05;
    windowAt(out, f, a0, a1, yB + 0.05, spring, 0.04, 'barred');
    // The round head: dark glass with bars, inside a raised white surround.
    const cx = (a0 + a1) / 2, d = 0.04;
    for (let k = 0; k < 12; k++) {
      const t0 = (k / 12) * Math.PI, t1 = ((k + 1) / 12) * Math.PI;
      glaze.quad(p3(f, cx, d, spring), p3(f, cx + Math.cos(t0) * rad, d, spring + Math.sin(t0) * rad), p3(f, cx + Math.cos(t1) * rad, d, spring + Math.sin(t1) * rad), p3(f, cx, d, spring), outward(f), BROWN,
        { uv: [[0.5, 1.5], [0.5 + Math.cos(t0) / 2, 1.5 + Math.sin(t0) / 2], [0.5 + Math.cos(t1) / 2, 1.5 + Math.sin(t1) / 2], [0.5, 1.5]], ...DARK_PANE(a1 - a0) });
      const q = (t: number, R: number, dd: number) => p3(f, cx + Math.cos(t) * R, dd, spring + Math.sin(t) * R);
      detail.quad(q(t1, rad, 0.12), q(t0, rad, 0.12), q(t0, rad + 0.28, 0.12), q(t1, rad + 0.28, 0.12), outward(f), WHITE);
      detail.quad(q(t0, rad + 0.28, 0), q(t1, rad + 0.28, 0), q(t1, rad + 0.28, 0.12), q(t0, rad + 0.28, 0.12), [0, 1, 0], shade(WHITE, 0.9));
    }
    for (let k = 1; k < 8; k++) {
      const x = a0 + ((a1 - a0) * k) / 8, h = Math.sqrt(Math.max(0, rad * rad - (x - cx) * (x - cx)));
      box(detail, f, x - 0.012, x + 0.012, 0.1, 0.12, spring, spring + h, IRON);
    }
    box(detail, f, a0 - 0.28, a0, 0, 0.12, yB, spring, WHITE);
    box(detail, f, a1, a1 + 0.28, 0, 0.12, yB, spring, WHITE);
    // Air conditioner beside it.
    box(detail, f, 13.55, 14.3, 0.03, 0.33, Y(1) + 1.1, Y(1) + 1.65, WHITE);
  }
  // The glazed bay up to the roof, and a white window on brick beside it on every storey.
  glazedBay(out, f, 10.55, 1.0, 0.75, Y(2), UPPER - 1, top - 0.3);
  for (let k = 2; k <= UPPER; k++) windowAt(out, f, 12.7, 13.5, Y(k) + 0.85, Y(k) + 2.2, 0.04, 'white');
  box(detail, f, 13.65, 14.35, 0.03, 0.33, Y(3) + 1.2, Y(3) + 1.72, WHITE);
  // Rain pipes either side of the tower, and at the right edge.
  for (const s of [5.24, 9.62, L - 0.2]) box(detail, f, s - 0.05, s + 0.05, 0.04, 0.14, g, top, hex('#77797a'));
};
