// 23 Ilia Chavchavadze Avenue, the cream eleven-storey house beside Mziuri, and the one-storey
// pavilion on its park end where the Lui café is. Read from visitors' street photographs of
// 2022–2024 (Google's own car has not photographed this stretch); sizes are estimates.
//
// The generator draws the house. By hand: the pavilion is taken off the outline and built low;
// the east end stands open two storeys high on piers, and inside it the ramp goes down to the
// garage under the house, with a walkway beside it through to the yard; the boards over the
// shops are in their real colours.
import { FINISH, FLOOR, MAT } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { block, box, cap, hex, linear, railQuad, shade } from '../lib/buildings.ts';
import type { Frame } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { PLINTH } from '../lib/features.ts';
import type { Footprint } from '../lib/features.ts';
import { PANE_UV, faceOf, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Code, Face, Landmark, Pits } from '../lib/landmarks.ts';
import type { P3, Rgb } from '../lib/mesh.ts';

const CREAM = hex('#e3d9c7'), RUSTIC = hex('#d9cfbb'), PINK = hex('#cb9b87'), IRON = hex('#2b2d2e');
const SEED = 23;
/** The shops along the avenue, by their ids on the map. */
const MANAMO = 11727883020, ISTORE = 4426238792, OPTIMIST = 4389589699;

// ---------------------------------------------------------------- where things are
const nearest = (ring: Pt[], x: number, y: number): Pt =>
  ring.reduce((best, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(best[0] - x, best[1] - y) ? p : best));
const unit = (a: Pt, b: Pt): Pt => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
};

/** The garage ramp: where it starts and ends along the way through the house, how wide it is and how far down it goes. */
const RAMP = { from: 2.6, to: 15.4, half: 1.8, drop: 2.45 };
/** The inner walls of the open end, either side of the lane: metres to the left (west) of its middle line. */
const WEST = 3.0, EAST = -3.2;

/** The open east end of the house: its corners on the mapped outline and the lane through it. */
function portico(f: Footprint) {
  const o = f.outer;
  // South face from west to east, and north face from east to west: the outside is on the right of both.
  const SW = nearest(o, -2765.2, 1827.1), S0 = nearest(o, -2761.8, 1826.3), SE = nearest(o, -2757.7, 1825.3);
  const NE = nearest(o, -2753.7, 1842.7), N0 = nearest(o, -2757.9, 1843.7), NW = nearest(o, -2761.2, 1844.4);
  // The lane the map runs through the house, from the avenue side to the yard: s along it, t to its left (west).
  const w = unit(S0, N0), l: Pt = [-w[1], w[0]];
  const lane: Frame = { o: S0, tx: w[0], ty: w[1], nx: l[0], ny: l[1] };
  const at = (s: number, t: number): Pt => [S0[0] + w[0] * s + l[0] * t, S0[1] + w[1] * s + l[1] * t];
  const length = Math.hypot(N0[0] - S0[0], N0[1] - S0[1]);
  return { SW, S0, SE, NE, N0, NW, w, l, lane, at, length, south: faceOf(SW, SE), north: faceOf(NE, NW) };
}

/** The pavilion's corners on the house's outline, and the corner it shares with the house alone. */
function pavilionCorners(f: Footprint) {
  const o = f.outer;
  const SW = nearest(o, -2789.3, 1834.0), SE = nearest(o, -2785.4, 1833.0), NW = nearest(o, -2785.8, 1847.7), N1 = nearest(o, -2783.8, 1847.2);
  // The fourth corner lies inside the house's outline: where the line from SE parallel to the park wall meets the north wall.
  const dx = NW[0] - SW[0], dy = NW[1] - SW[1], ex = N1[0] - NW[0], ey = N1[1] - NW[1];
  const den = dx * ey - dy * ex || 1;
  const k = ((NW[0] - SE[0]) * ey - (NW[1] - SE[1]) * ex) / den;
  const NE: Pt = [SE[0] + dx * k, SE[1] + dy * k];
  return { SW, SE, NW, NE };
}

/** The ground is left out where the ramp goes down. */
export const chavchavadze23Pits: Pits = (f) => {
  const { at } = portico(f);
  return [[at(RAMP.from, -RAMP.half), at(RAMP.to, -RAMP.half), at(RAMP.to, RAMP.half), at(RAMP.from, RAMP.half)]];
};

const up = (p: Pt, h: number): P3 => [p[0], p[1], h];
/** A plain wall face between two map points, from y0 to y1, facing `toward` (a map direction). */
function plane(out: Parameters<Landmark>[2], a: Pt, b: Pt, y0: [number, number], y1: [number, number], toward: Pt, color: Rgb, code: Code): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) / 3;
  out.walls.quad(up(a, y0[0]), up(b, y0[1]), up(b, y1[1]), up(a, y1[0]), [toward[0], 0, -toward[1]], color,
    { uv: [[0, 0], [len, 0], [len, (y1[1] - y0[1]) / FLOOR], [0, (y1[0] - y0[0]) / FLOOR]], a: code.a, b: code.b });
}

// ---------------------------------------------------------------- the house
export const chavchavadze23: Landmark = (f, env, out, generate) => {
  const P = portico(f), pav = pavilionCorners(f);
  const { at, w, l, lane, south, north } = P;
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  // The generator counts storeys from the mean ground at the outline's corners.
  const groundLevel = f.outer.reduce((sum, p) => sum + H(p), 0) / f.outer.length;
  const base = groundLevel + PLINTH;
  const top = base + 2 * FLOOR - 0.3; // the ceiling of the open end, two storeys up
  const plaster = plainCode(SEED, MAT.plaster), rustic = plainCode(SEED, MAT.stone, FINISH.ashlar);

  // The outline without the pavilion: its two outer corners give way to the one it shares with the house.
  const outline = f.outer.flatMap((p) => (p === pav.SW ? [pav.NE] : p === pav.NW ? [] : [p]));
  const PIER_E = 1.0, PIER_W = 0.5;
  const sA = p3(south.f, PIER_W, 0, 0), sB = p3(south.f, south.len - PIER_E, 0, 0);
  const nA = p3(north.f, PIER_E + 0.1, 0, 0), nB = p3(north.f, north.len - PIER_W + 0.1, 0, 0);
  generate({
    outline, passages: false,
    cuts: [{ a: [sA[0], sA[1]], b: [sB[0], sB[1]], top }, { a: [nA[0], nA[1]], b: [nB[0], nB[1]], top }],
    look: { wall: CREAM, trim: shade(CREAM, 1.08), roof: 'parapet', roofColor: linear(hex('#5f5c58')) },
    signs: { [OPTIMIST]: { colors: ['#121212', '#f4f2ee'], tall: 1.9 } },
  });
  // The other two boards by hand, in the order they hang along the avenue: the wall steps in and out here, and the
  // generator, which gives each shop one whole bay, finds no room for them where the map has the shops.
  if (out.signs) {
    const optimist = out.signs.filter((c) => c.id === OPTIMIST).sort((a, b) => a.dist - b.dist)[0];
    if (optimist) {
      // iStore in the next bay to the west, in dark grey.
      const bay = optimist.w / 0.94;
      out.signs.push({ ...optimist, id: ISTORE, dist: -1, x: optimist.x + optimist.ny * bay, y: optimist.y - optimist.nx * bay, h: optimist.h - 0.12, height: 0.82, name: 'აისთორი', sub: 'iStore', kind: 5, colors: ['#4a4a4e', '#f3f3f1'] });
      // Manamo Home's long turquoise board on the stretch of wall next to the pavilion.
      const wall = faceOf(nearest(f.outer, -2785.7, 1832.3), nearest(f.outer, -2778.8, 1830.7));
      const q = p3(wall.f, wall.len / 2 - 0.2, 0.07, 0);
      out.signs.push({ ...optimist, id: MANAMO, dist: -1, x: q[0], y: q[1], h: optimist.h - 0.08, w: 4.6, height: 0.9, nx: wall.f.nx, ny: wall.f.ny, name: 'მანამო', sub: 'Manamo Home', kind: 5, colors: ['#8ed6bd', '#27413a'] });
    }
  }

  // ---- the open end: side walls, ceiling, piers
  const L = P.length, low = Math.min(H(at(0, 0)), H(at(L, 0)), H(at(0, EAST)), H(at(L, WEST))) - 1;
  const inner = shade(CREAM, 0.9);
  plane(out, at(0, WEST), at(L, WEST), [low, low], [top, top], [-l[0], -l[1]], inner, plaster);
  plane(out, at(L, EAST), at(0, EAST), [low, low], [top, top], l, inner, plaster);
  out.walls.quad(up(at(0, EAST), top), up(at(0, WEST), top), up(at(L, WEST), top), up(at(L, EAST), top), [0, -1, 0], shade(CREAM, 0.72));
  // Piers either side of the opening and a beam over it, standing a hand's breadth proud of the wall, in banded stone.
  const frame = (face: Face, pierL: number, pierR: number): void => {
    const g = Math.min(H(face.f.o), H([face.f.o[0] + face.f.tx * face.len, face.f.o[1] + face.f.ty * face.len])) - 0.6;
    const D = 0.1, v0 = (g - base) / FLOOR, v1 = (top + 0.55 - base) / FLOOR;
    for (const [x0, x1] of [[-0.02, pierL], [face.len - pierR, face.len + D]]) {
      wallQuad(out.walls, face.f, x0, x1, g, top + 0.55, D, RUSTIC, rustic, [x0 / 3, x1 / 3, v0, v1]);
      for (const x of [x0, x1]) plane(out, up2(face.f, x, 0), up2(face.f, x, D), [g, g], [top + 0.55, top + 0.55], x === x0 ? [-face.f.tx, -face.f.ty] : [face.f.tx, face.f.ty], shade(RUSTIC, 0.92), plaster);
    }
    wallQuad(out.walls, face.f, pierL, face.len - pierR, top, top + 0.55, D, shade(CREAM, 1.03), plaster, [0, 1, 0, 0.2]);
    out.walls.quad(p3(face.f, pierL, 0, top), p3(face.f, face.len - pierR, 0, top), p3(face.f, face.len - pierR, D, top), p3(face.f, pierL, D, top), [0, -1, 0], shade(CREAM, 0.8));
  };
  frame(south, PIER_W, PIER_E);
  frame(north, PIER_E + 0.1, PIER_W - 0.1);

  // ---- the ramp down to the garage
  const g0 = (H(at(RAMP.from, -RAMP.half)) + H(at(RAMP.from, RAMP.half))) / 2, floor = g0 - RAMP.drop;
  const asphalt = linear(hex('#55565a'));
  out.roofs.quad(up(at(RAMP.from, -RAMP.half), H(at(RAMP.from, -RAMP.half))), up(at(RAMP.from, RAMP.half), H(at(RAMP.from, RAMP.half))),
    up(at(RAMP.to, RAMP.half), floor), up(at(RAMP.to, -RAMP.half), floor), [0, 1, 0], asphalt);
  const concrete = hex('#a8a59e');
  for (const side of [-1, 1]) {
    const t = side * RAMP.half, a = at(RAMP.from, t), b = at(RAMP.to, t);
    // From the kerb beside the lane down to the ramp.
    plane(out, a, b, [H(a) - 0.02, floor], [H(a) + 0.16, H(b) + 0.16], [-l[0] * side, -l[1] * side], concrete, plaster);
  }
  // The end wall with the garage door in it.
  const eA = at(RAMP.to, RAMP.half), eB = at(RAMP.to, -RAMP.half), yEnd = Math.max(H(eA), H(eB)) + 0.02;
  plane(out, eA, eB, [floor, floor], [yEnd, yEnd], [-w[0], -w[1]], concrete, plaster);
  const door = plainCode(SEED, MAT.ribbed);
  plane(out, at(RAMP.to - 0.04, RAMP.half - 0.2), at(RAMP.to - 0.04, -RAMP.half + 0.2), [floor, floor], [floor + 2.15, floor + 2.15], [-w[0], -w[1]], hex('#3a3c40'), door);

  // ---- what stands round the ramp: a railing on the walkway side, a low wall with two columns on the other, a wall across the end
  if (out.detail && out.rail) {
    const detail = out.detail;
    const kerb = (s: number, t: number): number => H(at(s, t)) + 0.15;
    // Iron railing between the walkway and the ramp.
    const r0 = RAMP.from - 0.3, r1 = RAMP.to + 0.2, yR = Math.max(kerb(r0, RAMP.half + 0.3), kerb(r1, RAMP.half + 0.3));
    railQuad(out.rail, lane, r0, RAMP.half + 0.06, r1, RAMP.half + 0.06, yR - 0.2, yR + 1.05, IRON, 0);
    box(detail, lane, r0, r1, RAMP.half + 0.03, RAMP.half + 0.09, yR + 1.03, yR + 1.08, IRON);
    for (let s = r0; s <= r1 + 0.01; s += (r1 - r0) / 6) block(detail, lane, s - 0.03, s + 0.03, RAMP.half + 0.03, RAMP.half + 0.09, yR - 0.3, yR + 1.08, IRON);
    solidIn(out.solids, lane, r0, r1, RAMP.half, RAMP.half + 0.12, yR - 0.3, yR + 1.08);
    // Low wall on the east side, with the two columns that carry the floors above.
    const yE = Math.max(kerb(r0, -RAMP.half - 0.3), kerb(r1, -RAMP.half - 0.3));
    block(detail, lane, r0, r1, -RAMP.half - 0.22, -RAMP.half - 0.02, yE - 0.4, yE + 0.95, shade(CREAM, 0.96));
    block(detail, lane, r0 - 0.03, r1 + 0.03, -RAMP.half - 0.26, -RAMP.half + 0.02, yE + 0.95, yE + 1.02, shade(CREAM, 1.05));
    solidIn(out.solids, lane, r0, r1, -RAMP.half - 0.24, -RAMP.half, yE - 0.4, yE + 1.02);
    for (const s of [RAMP.from + 3.4, RAMP.from + 9.4]) {
      block(detail, lane, s - 0.25, s + 0.25, -RAMP.half - 0.52, -RAMP.half - 0.02, yE - 0.4, top, CREAM);
      solidIn(out.solids, lane, s - 0.25, s + 0.25, -RAMP.half - 0.52, -RAMP.half - 0.02, yE - 0.4, top);
    }
    // Wall across the far end, above the garage door.
    const yN = Math.max(H(at(RAMP.to + 0.3, -RAMP.half)), H(at(RAMP.to + 0.3, RAMP.half)));
    block(detail, lane, RAMP.to, RAMP.to + 0.2, -RAMP.half - 0.22, RAMP.half + 0.09, yN - 0.3, yN + 0.95, shade(CREAM, 0.96));
    solidIn(out.solids, lane, RAMP.to, RAMP.to + 0.2, -RAMP.half - 0.22, RAMP.half + 0.09, yN - 0.3, yN + 0.95);
    // A band on the door wall where the door's box sits, and the beam the parking sign hangs from.
    box(detail, { o: at(RAMP.to, RAMP.half), tx: -l[0], ty: -l[1], nx: -w[0], ny: -w[1] }, 0.1, 2 * RAMP.half - 0.1, 0, 0.12, floor + 2.15, floor + 2.4, hex('#55585c'));
    box(detail, { o: at(1.0, WEST), tx: -l[0], ty: -l[1], nx: -w[0], ny: -w[1] }, 0, WEST - EAST, 0, 0.25, top - 0.45, top, shade(CREAM, 0.85));

    // The pink plinth under the shop windows along the avenue.
    const ring = oriented(outline, true);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], face = faceOf(a, b);
      // Walls that look toward the avenue, west of the open end.
      if (face.len < 1.2 || face.f.nx * w[0] + face.f.ny * w[1] > -0.8 || (a === P.SW && b === P.SE) || a === P.S0 || b === P.S0) continue;
      const g = Math.min(H(a), H(b)) - 0.4;
      box(detail, face.f, 0, face.len, 0, 0.05, g, base - 0.02, PINK);
    }
  }

  // ---- boards: the house number on the corner pier, and P over the way down
  if (out.signs) {
    const q = p3(south.f, south.len - PIER_E / 2 + 0.05, 0.13, 0);
    out.signs.push({ id: -230001, dist: 0, x: q[0], y: q[1], h: H([q[0], q[1]]) + 3.3, w: 0.62, height: 0.42, nx: south.f.nx, ny: south.f.ny, name: '23', kind: 1, colors: ['#d9cfbb', '#4a4640'] });
    const c = at(1.0 - 0.27, (WEST + EAST) / 2);
    out.signs.push({ id: -230002, dist: 0, x: c[0], y: c[1], h: top - 0.75, w: 0.75, height: 0.75, nx: -w[0], ny: -w[1], name: 'P', kind: 1, colors: ['#1f5fa8', '#ffffff'] });
  }
};
const up2 = (f: Frame, x: number, d: number): Pt => [f.o[0] + f.tx * x + f.nx * d, f.o[1] + f.ty * x + f.ny * d];

// ---------------------------------------------------------------- the pavilion (Lui)
/**
 * One storey on the park end of the house: cream walls with banded corners under a flat roof. The short front on the
 * avenue is one big window under the café's dark board; the long side on the park is a row of windows.
 */
export const luiPavilion: Landmark = (f, env, out) => {
  const ring = oriented(f.outer, true);
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  const low = Math.min(...ring.map(H)) - 1;
  const south = ring.reduce((best, p) => (p[1] < best[1] ? p : best)), i0 = ring.indexOf(south);
  // Faces, the outside on the right: the avenue front is the short wall that starts at the southernmost corner or ends there.
  const faces: Face[] = ring.map((a, i) => faceOf(a, ring[(i + 1) % ring.length]));
  const front = [faces[i0], faces[(i0 + ring.length - 1) % ring.length]].reduce((a, b) => (a.f.ny < b.f.ny ? a : b));
  const g = Math.max(H(front.f.o), H(up2(front.f, front.len, 0))) + 0.15; // the pavement at the door
  const top = g + 4.35, glass = hex('#3d464d');
  const plaster = plainCode(SEED, MAT.plaster), rustic = plainCode(SEED, MAT.stone, FINISH.ashlar);
  const detail = out.detail;

  /** One wall: banded corners, cream between, and windows (x0, x1, sill, head) set back in it. */
  const wall = (face: Face, windows: [number, number, number, number][], corners = 0.45): void => {
    const fr = face.f, v = (y: number): number => (y - g) / FLOOR;
    const piece = (x0: number, x1: number, y0: number, y1: number, banded = false): void => {
      if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return;
      wallQuad(out.walls, fr, x0, x1, y0, y1, 0, banded ? RUSTIC : CREAM, banded ? rustic : plaster, [x0 / 3, x1 / 3, v(y0), v(y1)]);
    };
    piece(0, corners, low, top, true);
    piece(face.len - corners, face.len, low, top, true);
    let x = corners;
    for (const [x0, x1, y0, y1] of windows) {
      piece(x, x0, low, top);
      piece(x0, x1, low, g + y0);
      piece(x0, x1, g + y1, top);
      wallQuad(out.walls, fr, x0, x1, g + y0, g + y1, -0.14, glass, paneCode(SEED + Math.round(x0), x1 - x0, FINISH.dark), PANE_UV);
      if (detail) {
        // The reveals round the window, and a dark sill.
        const side = shade(CREAM, 0.8);
        detail.quad(p3(fr, x0, 0, g + y0), p3(fr, x0, -0.14, g + y0), p3(fr, x0, -0.14, g + y1), p3(fr, x0, 0, g + y1), [fr.tx, 0, -fr.ty], side);
        detail.quad(p3(fr, x1, 0, g + y0), p3(fr, x1, -0.14, g + y0), p3(fr, x1, -0.14, g + y1), p3(fr, x1, 0, g + y1), [-fr.tx, 0, fr.ty], side);
        detail.quad(p3(fr, x0, 0, g + y1), p3(fr, x1, 0, g + y1), p3(fr, x1, -0.14, g + y1), p3(fr, x0, -0.14, g + y1), [0, -1, 0], side);
        box(detail, fr, x0 - 0.04, x1 + 0.04, -0.14, 0.05, g + y0 - 0.06, g + y0, hex('#3a3a3c'));
      }
      x = x1;
    }
    piece(x, face.len - corners, low, top);
    // The coping along the top.
    if (detail) box(detail, fr, -0.08, face.len + 0.08, 0, 0.1, top - 0.28, top + 0.06, shade(CREAM, 1.06));
  };

  for (const face of faces) {
    // The wall against the house is never seen.
    const mid = up2(face.f, face.len / 2, 0.6);
    if (env.neighbour(mid, f) > 8) continue;
    if (face === front) {
      wall(face, [[0.55, face.len - 0.55, 0.3, 2.75]]);
      if (out.signs) {
        const q = p3(face.f, face.len / 2, 0.07, 0);
        out.signs.push({ id: 9181660117, dist: 0, x: q[0], y: q[1], h: g + 3.42, w: face.len - 1.0, height: 0.86, nx: face.f.nx, ny: face.f.ny, name: 'ლუი', sub: 'Lui Coffee', kind: 1, colors: ['#2a2b2c', '#7fd36b'] });
      }
      if (detail) {
        // The air conditioner on the right-hand corner, and the door handle's side of the window as a darker leaf.
        box(detail, face.f, face.len - 0.5, face.len - 0.04, 0.02, 0.3, g + 2.2, g + 2.72, hex('#e2e0da'));
        box(detail, face.f, face.len - 0.44, face.len - 0.1, 0.3, 0.305, g + 2.27, g + 2.65, hex('#3a3c3d'));
      }
    } else if (face.len > 8) {
      // The park side: four tall windows.
      const n = 4, room = face.len - 1.6, each = room / n;
      wall(face, Array.from({ length: n }, (_, i) => [0.8 + each * i + 0.3, 0.8 + each * (i + 1) - 0.3, 0.55, 2.75] as [number, number, number, number]));
    } else wall(face, []);
  }
  // Flat roof inside a low parapet.
  cap(out.roofs, ringRegion(ring), top, true, linear(hex('#6b6863')));
};
