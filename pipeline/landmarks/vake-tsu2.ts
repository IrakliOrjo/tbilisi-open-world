// Tbilisi State University, Building 2, 3 Ilia Chavchavadze Avenue, and the Coffeesta pavilion before its west end.
// Read from Google's street photographs of May 2025 and visitors' photographs of 2018 and 2024; sizes are estimates.
//
// The university: four storeys over a dark stone plinth, the whole front in off-white render scored in level bands.
// The two lower storeys are tall, with tall windows; a cornice runs over them, and above it an attic storey of
// smaller windows under the main cornice with its dentils. In the middle of the front a deep porch stands open two
// storeys high behind four columns, with three brown doors at the back, and broad steps come down to the forecourt.
// A low dome stands on the roof behind the porch. The generator's storeys are 3.1 m, too low for this house, so its
// walls are all drawn here, with the window grid stretched to the real storey heights.
//
// Coffeesta (კოფისტა) is not on the map: a one-storey café pavilion of brown brick and dark wood with big windows,
// an olive canvas awning over a wooden deck with the drinks written along its edge, and the name in white letters
// on a frame on the roof beside the green round C. It is drawn with the university, which is its nearest building.
import { FINISH, GROUND, MAT, STYLE, bayCode } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { block, box, cap, hex, linear, shade } from '../lib/buildings.ts';
import type { BuildingMeshes, Frame, Surroundings } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { faceOf, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Code, Face, Landmark } from '../lib/landmarks.ts';
import type { Mesh, P3, Rgb } from '../lib/mesh.ts';

const SEED = 31;
const WHITE = hex('#dad7ce'), PLINTH_STONE = hex('#5e5c58'), DOOR = hex('#6b4128'), METAL = hex('#3b3d3f');
/** A point on the forecourt at the foot of the steps: every height of the house is measured from the ground here. */
const FOOT: Pt = [-2022.0, 1806.0];
/** Floor of the ground storey above the forecourt, then the storeys and bands up the front, in metres. */
const RISE = 1.9;
const STOREY = 4.6, ENTABLATURE = 1.1, ATTIC = 3.3, CORNICE = 0.8, PARAPET = 0.6;
/** Heights above the ground-storey floor. */
const MAIN_TOP = 2 * STOREY, ATTIC_FLOOR = MAIN_TOP + ENTABLATURE, ATTIC_TOP = ATTIC_FLOOR + ATTIC, ROOF = ATTIC_TOP + CORNICE;
/** The window bay, as the facade shader will read it back from its byte. */
const bayOf = (metres: number): number => 1.5 + (bayCode(metres) * 6) / 255;
const BAY = bayOf(3.6);
/** The porch: how wide its opening is, how deep it goes, and where its columns stand along the opening. */
const PORCH = { open: 11.2, depth: 3.4, columns: [0.55, 4.03, 7.17, 10.65], radius: 0.42 };

const nearest = (ring: Pt[], x: number, y: number): Pt =>
  ring.reduce((best, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(best[0] - x, best[1] - y) ? p : best));
const game = (d: Pt): [number, number, number] => [d[0], 0, -d[1]];
/** The floor of the ground storey: the dome and the house must agree on it, so both work it out from the same point. */
const floorOf = (env: Surroundings): number => env.ground(FOOT[0], FOOT[1]) + RISE;

const banded = plainCode(SEED, MAT.plaster, FINISH.ashlar | FINISH.bands);
const plinthCode = plainCode(SEED, MAT.stone, FINISH.ashlar);
/** The two tall storeys: windows in light surrounds, a light band over the ground storey, dark frames. */
const mainCode: Code = { a: [STYLE.avenue + 16 * GROUND.homes, SEED, 0, 0], b: [2, bayCode(3.6), MAT.plaster, FINISH.ashlar | FINISH.bands | FINISH.dark] };
/** The attic: squarer windows, drawn as the second storey of a two-storey grid. */
const atticCode: Code = { a: [STYLE.block + 16 * GROUND.blank, SEED, 0, 0], b: [2, bayCode(3.6), MAT.plaster, FINISH.ashlar | FINISH.bands | FINISH.dark] };

/**
 * A face with smooth normals given per corner (a column, a dome). `n` are map directions with an upward part:
 * [east, north, up]. The winding follows the corners' mean normal.
 */
function smoothQuad(mesh: Mesh, pts: [P3, P3, P3, P3], n: [number, number, number][], color: Rgb): void {
  const g = (q: [number, number, number]): [number, number, number] => {
    const v: [number, number, number] = [q[0], q[2], -q[1]];
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const [a, b, , d] = pts;
  const ux = b[0] - a[0], uy = b[2] - a[2], uz = -(b[1] - a[1]);
  const vx = d[0] - a[0], vy = d[2] - a[2], vz = -(d[1] - a[1]);
  const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
  const mean = n.map(g).reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
  const ids = pts.map((p, i) => mesh.vertex(p[0], p[1], p[2], g(n[i]), color));
  if (gx * mean[0] + gy * mean[1] + gz * mean[2] < 0) mesh.idx.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
  else mesh.idx.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
}

/** An upright round column on a map point, from y0 to y1. */
function column(mesh: Mesh, c: Pt, r: number, y0: number, y1: number, color: Rgb, sides = 16): void {
  for (let k = 0; k < sides; k++) {
    const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
    const d0: [number, number, number] = [Math.cos(a0), Math.sin(a0), 0], d1: [number, number, number] = [Math.cos(a1), Math.sin(a1), 0];
    const p = (d: number[], y: number): P3 => [c[0] + d[0] * r, c[1] + d[1] * r, y];
    smoothQuad(mesh, [p(d0, y0), p(d1, y0), p(d1, y1), p(d0, y1)], [d0, d1, d1, d0], color);
  }
}

// ---------------------------------------------------------------- the university
export const tsu2: Landmark = (f, env, out) => {
  const ring = oriented(f.outer, true);
  const F = floorOf(env);
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  const detail = out.detail;
  // The porch's stretch of the front, from its west end to its east end (the outside on the right); the mapped
  // outline bends very slightly at its middle, so it is drawn as one straight face.
  const PL = nearest(f.outer, -2029.0, 1815.5), PM = nearest(f.outer, -2022.1, 1814.9), PR = nearest(f.outer, -2015.1, 1814.2);
  const porch = faceOf(PL, PR);
  const x0 = (porch.len - PORCH.open) / 2, x1 = x0 + PORCH.open;

  /** One wall from x = s0 to s1 of a face, in its bands from the plinth to the parapet. `u0` keeps the window grid running on round the corners. */
  const wall = (face: Face, s0: number, s1: number, u0: number, opts: { main?: boolean; plinth?: boolean } = {}): void => {
    const fr = face.f;
    const low = Math.min(H(p3(fr, s0, 0.3, 0) as unknown as Pt), H(p3(fr, s1, 0.3, 0) as unknown as Pt)) - 1;
    const u = (s: number): number => u0 + (s - s0) / BAY;
    const band = (y0: number, y1: number, color: Rgb, code: Code, v: (y: number) => number): void => {
      if (y1 - y0 < 0.01) return;
      wallQuad(out.walls, fr, s0, s1, y0, y1, 0, color, code, [u(s0), u(s1), v(y0), v(y1)]);
    };
    const flat = (y: number): number => (y - F) / 3.1;
    if (opts.plinth !== false) band(low, F, PLINTH_STONE, plinthCode, flat);
    if (opts.main !== false) band(F, F + MAIN_TOP, WHITE, mainCode, (y) => (y - F) / STOREY);
    else band(F, F + MAIN_TOP, WHITE, banded, flat);
    band(F + MAIN_TOP, F + ATTIC_FLOOR, WHITE, banded, flat);
    band(F + ATTIC_FLOOR, F + ATTIC_TOP, WHITE, atticCode, (y) => 1 + (y - F - ATTIC_FLOOR) / ATTIC);
    band(F + ATTIC_TOP, F + ROOF + PARAPET, WHITE, banded, flat);
    if (!detail) return;
    // The plinth's coping, the cornice over the two tall storeys, the main cornice with its dentils, the parapet's coping.
    const ext = 0.12;
    box(detail, fr, s0 - ext, s1 + ext, 0, 0.12, F - 0.12, F + 0.02, shade(PLINTH_STONE, 1.15));
    box(detail, fr, s0 - 0.3, s1 + 0.3, 0, 0.32, F + MAIN_TOP + 0.55, F + MAIN_TOP + 0.85, shade(WHITE, 1.04));
    box(detail, fr, s0 - 0.2, s1 + 0.2, 0, 0.16, F + MAIN_TOP + 0.38, F + MAIN_TOP + 0.55, shade(WHITE, 0.94));
    box(detail, fr, s0 - 0.62, s1 + 0.62, 0, 0.62, F + ROOF - 0.32, F + ROOF, shade(WHITE, 1.05));
    box(detail, fr, s0 - 0.3, s1 + 0.3, 0, 0.3, F + ROOF - 0.62, F + ROOF - 0.32, shade(WHITE, 0.9));
    box(detail, fr, s0 - 0.1, s1 + 0.1, 0, 0.14, F + ATTIC_TOP, F + ATTIC_TOP + 0.16, shade(WHITE, 0.96));
    box(detail, fr, s0 - 0.08, s1 + 0.08, 0, 0.08, F + ROOF + PARAPET - 0.1, F + ROOF + PARAPET + 0.04, shade(WHITE, 1.02));
    // Dentils only on the walls that look toward the avenue: the others are seen from far or not at all.
    if (fr.ny < -0.5) {
      for (let s = s0 + 0.15; s < s1 - 0.1; s += 0.42) box(detail, fr, s, s + 0.2, 0.3, 0.52, F + ROOF - 0.62, F + ROOF - 0.4, shade(WHITE, 0.97), true);
      // Small windows in the plinth where it stands high enough out of the ground.
      for (let k = Math.ceil((u(s0) - 0.5)); k + 0.5 < u(s1); k++) {
        const s = s0 + (k + 0.5 - u0) * BAY;
        if (s - 0.5 < s0 || s + 0.5 > s1) continue;
        const g = H(p3(fr, s, 0.3, 0) as unknown as Pt);
        if (F - g < 1.3) continue;
        box(detail, fr, s - 0.45, s + 0.45, 0, 0.03, F - 0.95, F - 0.4, hex('#2b2d30'));
        box(detail, fr, s - 0.55, s + 0.55, 0, 0.06, F - 1.05, F - 0.95, shade(PLINTH_STONE, 1.2));
      }
    }
  };

  // ---- every wall of the outline but the porch's stretch, the window grid running on round the corners
  let u = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const face = faceOf(a, b);
    if (face.len < 0.05) continue;
    if ((a === PL && b === PM) || (a === PM && b === PR)) continue;
    wall(face, 0, face.len, u);
    u += face.len / BAY;
  }

  // ---- the porch's stretch: plain banded piers either side of the opening, and above it the entablature and attic
  wall(porch, 0, x0, 0, { main: false });
  wall(porch, x1, porch.len, x1 / BAY, { main: false });
  {
    const fr = porch.f, s0 = x0, s1 = x1;
    const flat = (y: number): number => (y - F) / 3.1;
    const uu = (s: number): number => s / BAY;
    wallQuad(out.walls, fr, s0, s1, F + MAIN_TOP, F + ATTIC_FLOOR, 0, WHITE, banded, [uu(s0), uu(s1), flat(F + MAIN_TOP), flat(F + ATTIC_FLOOR)]);
    wallQuad(out.walls, fr, s0, s1, F + ATTIC_FLOOR, F + ATTIC_TOP, 0, WHITE, atticCode, [uu(s0), uu(s1), 1, 2]);
    wallQuad(out.walls, fr, s0, s1, F + ATTIC_TOP, F + ROOF + PARAPET, 0, WHITE, banded, [uu(s0), uu(s1), flat(F + ATTIC_TOP), flat(F + ROOF + PARAPET)]);
    if (detail) {
      box(detail, fr, s0, s1, 0, 0.32, F + MAIN_TOP + 0.55, F + MAIN_TOP + 0.85, shade(WHITE, 1.04));
      box(detail, fr, s0, s1, 0, 0.16, F + MAIN_TOP + 0.38, F + MAIN_TOP + 0.55, shade(WHITE, 0.94));
      // The architrave over the columns, a little proud of the wall.
      box(detail, fr, s0 - 0.1, s1 + 0.1, -0.2, 0.2, F + MAIN_TOP - 0.05, F + MAIN_TOP + 0.38, shade(WHITE, 1.0));
      box(detail, fr, s0 - 0.62, s1 + 0.62, 0, 0.62, F + ROOF - 0.32, F + ROOF, shade(WHITE, 1.05));
      box(detail, fr, s0 - 0.3, s1 + 0.3, 0, 0.3, F + ROOF - 0.62, F + ROOF - 0.32, shade(WHITE, 0.9));
      for (let s = s0 + 0.15; s < s1 - 0.1; s += 0.42) box(detail, fr, s, s + 0.2, 0.3, 0.52, F + ROOF - 0.62, F + ROOF - 0.4, shade(WHITE, 0.97));
      box(detail, fr, s0, s1, 0, 0.14, F + ATTIC_TOP, F + ATTIC_TOP + 0.16, shade(WHITE, 0.96));
      box(detail, fr, s0 - 0.08, s1 + 0.08, 0, 0.08, F + ROOF + PARAPET - 0.1, F + ROOF + PARAPET + 0.04, shade(WHITE, 1.02));
    }
  }
  porchInside(out, env, porch, x0, x1, F);

  // ---- the roof, inside the parapet
  cap(out.roofs, ringRegion(ring), F + ROOF, true, linear(hex('#7b7872')));
};

/** The porch: the walls and ceiling inside it, its floor, the columns, the doors, the steps, flags and lamps before it. */
function porchInside(out: BuildingMeshes, env: Surroundings, porch: Face, x0: number, x1: number, F: number): void {
  const fr = porch.f, D = PORCH.depth;
  const inner = shade(WHITE, 0.9);
  const flat = (y: number): number => (y - F) / 3.1;
  // Back wall: plain over the ground storey, where the doors are, with windows in pairs over the first.
  const backU = (s: number): number => s / bayOf(1.65);
  const pairs: Code = { a: mainCode.a, b: [2, bayCode(1.65), MAT.plaster, mainCode.b[3]] };
  wallQuad(out.walls, fr, x0, x1, F - 0.2, F + STOREY, -D, inner, banded, [backU(x0), backU(x1), flat(F - 0.2), flat(F + STOREY)]);
  wallQuad(out.walls, fr, x0, x1, F + STOREY, F + MAIN_TOP, -D, inner, pairs, [backU(x0), backU(x1), 1, 2]);
  // Side walls, facing into the porch.
  const side = (x: number, inward: number): void => {
    const a = p3(fr, x, 0, 0), b = p3(fr, x, -D, 0);
    out.walls.quad([a[0], a[1], F - 0.2], [b[0], b[1], F - 0.2], [b[0], b[1], F + MAIN_TOP], [a[0], a[1], F + MAIN_TOP], [fr.tx * inward, 0, -fr.ty * inward], inner,
      { uv: [[0, flat(F - 0.2)], [D / 3, flat(F - 0.2)], [D / 3, flat(F + MAIN_TOP)], [0, flat(F + MAIN_TOP)]], a: banded.a, b: banded.b });
  };
  side(x0, 1);
  side(x1, -1);
  const detail = out.detail;
  if (!detail) return;
  // Ceiling, coffered with a grid of beams.
  {
    const c = (x: number, d: number): P3 => p3(fr, x, d, F + MAIN_TOP);
    detail.quad(c(x0, 0), c(x1, 0), c(x1, -D), c(x0, -D), [0, -1, 0], shade(WHITE, 0.78));
    for (let x = x0 + 1.1; x < x1 - 0.5; x += 1.12) box(detail, fr, x - 0.08, x + 0.08, -D, -0.75, F + MAIN_TOP - 0.22, F + MAIN_TOP, shade(WHITE, 0.85));
    for (const d of [-0.75, -2.1]) box(detail, fr, x0, x1, d - 0.08, d + 0.08, F + MAIN_TOP - 0.22, F + MAIN_TOP, shade(WHITE, 0.85));
  }
  // The porch floor, at the ground storey's floor, with a landing a metre out before the columns.
  const LAND = 1.0;
  const gOut = Math.min(env.ground(...(p3(fr, x0 - 1.2, 7, 0).slice(0, 2) as Pt)), env.ground(...(p3(fr, x1 + 1.2, 7, 0).slice(0, 2) as Pt)), env.ground(FOOT[0], FOOT[1]));
  block(detail, fr, x0 - 1.0, x1 + 1.0, -D, LAND, gOut - 0.6, F, hex('#9a958b'));
  solidIn(out.solids, fr, x0 - 1.0, x1 + 1.0, -0.2, LAND, gOut - 0.6, F);
  // The steps down to the forecourt, in two flights with a landing between.
  {
    const rise = F - gOut, count = Math.max(4, Math.round(rise / 0.16)), half = Math.ceil(count / 2), tread = 0.36, landing = 1.3;
    let d = LAND;
    for (let i = 1; i <= count; i++) {
      const y = F - (rise * i) / count;
      const d1 = d + tread + (i === half ? landing : 0);
      block(detail, fr, x0 - 1.0, x1 + 1.0, d, d1, gOut - 0.6, y, shade(hex('#a29d92'), i % 2 ? 1.04 : 0.97));
      solidIn(out.solids, fr, x0 - 1.0, x1 + 1.0, d, d1, gOut - 0.6, y);
      d = d1;
    }
    // Low cheek walls at both ends of the flights, stepping down with them.
    for (const [c0, c1] of [[x0 - 1.45, x0 - 1.0], [x1 + 1.0, x1 + 1.45]]) {
      let dd = 0;
      for (let i = 0; i <= count; i++) {
        const y = F - (rise * i) / count;
        const d1 = i === 0 ? LAND : dd + tread + (i === half ? landing : 0);
        block(detail, fr, c0, c1, dd, d1, gOut - 0.6, y + 0.45, shade(hex('#a29d92'), 0.92));
        solidIn(out.solids, fr, c0, c1, dd, d1, gOut - 0.6, y + 0.45);
        dd = d1;
      }
    }
  }
  // The columns: a square base, a shaft that narrows a little, and a capital with its scrolls.
  const top = F + MAIN_TOP - 0.05;
  for (const cx of PORCH.columns) {
    const x = x0 + cx, c = p3(fr, x, 0, 0), p: Pt = [c[0], c[1]];
    box(detail, fr, x - 0.58, x + 0.58, -0.58, 0.58, F, F + 0.32, shade(WHITE, 0.95));
    box(detail, fr, x - 0.5, x + 0.5, -0.5, 0.5, F + 0.32, F + 0.45, shade(WHITE, 1.0));
    column(detail, p, PORCH.radius, F + 0.45, top - 0.75, shade(WHITE, 1.03));
    box(detail, fr, x - 0.42, x + 0.42, -0.42, 0.42, top - 0.75, top - 0.6, shade(WHITE, 0.96));
    box(detail, fr, x - 0.7, x + 0.7, -0.45, 0.45, top - 0.6, top - 0.3, shade(WHITE, 1.02));
    for (const s of [-1, 1]) box(detail, fr, x + s * 0.62 - 0.12, x + s * 0.62 + 0.12, -0.5, 0.5, top - 0.68, top - 0.32, shade(WHITE, 0.92));
    box(detail, fr, x - 0.62, x + 0.62, -0.62, 0.62, top - 0.3, top, shade(WHITE, 1.05));
    solidIn(out.solids, fr, x - 0.45, x + 0.45, -0.45, 0.45, F, top);
  }
  // Three doors at the back, one behind each space between the columns: brown double leaves under a glazed fanlight, in a stone frame.
  for (let k = 0; k < 3; k++) {
    const x = x0 + (PORCH.columns[k] + PORCH.columns[k + 1]) / 2, w = 0.95, d = -D;
    box(detail, fr, x - w, x + w, d, d + 0.06, F, F + 3.0, DOOR);
    box(detail, fr, x - 0.02, x + 0.02, d + 0.06, d + 0.08, F, F + 3.0, shade(DOOR, 0.6));
    for (const s of [-1, 1]) {
      box(detail, fr, x + s * 0.47 - 0.34, x + s * 0.47 + 0.34, d + 0.06, d + 0.09, F + 0.3, F + 1.3, shade(DOOR, 0.88));
      box(detail, fr, x + s * 0.47 - 0.34, x + s * 0.47 + 0.34, d + 0.06, d + 0.09, F + 1.6, F + 2.75, shade(DOOR, 0.88));
    }
    box(detail, fr, x - w, x + w, d, d + 0.03, F + 3.08, F + 3.85, hex('#2f3a40'));
    box(detail, fr, x - w - 0.25, x + w + 0.25, d, d + 0.14, F + 3.85, F + 4.15, shade(WHITE, 1.02));
    for (const s of [-1, 1]) box(detail, fr, x + s * (w + 0.12) - 0.13, x + s * (w + 0.12) + 0.13, d, d + 0.14, F, F + 3.85, shade(WHITE, 1.02));
    box(detail, fr, x - w, x + w, d, d + 0.1, F + 3.0, F + 3.08, shade(WHITE, 0.95));
  }

  // ---- before the house: two flags on the forecourt to the west of the steps, and a lamp of three globes at each side
  const g = (x: number, d: number): number => { const q = p3(fr, x, d, 0); return env.ground(q[0], q[1]); };
  {
    const red = hex('#c8102e'), cloth = hex('#f2f0ea'), blue = hex('#1f3f95'), gold = hex('#e2b829');
    const flag = (x: number, d: number, paint: (x0: number, y0: number) => void): void => {
      const y0 = g(x, d) - 0.2, h = 9.5;
      block(detail, fr, x - 0.05, x + 0.05, d - 0.05, d + 0.05, y0, y0 + h, hex('#c9c9c4'));
      box(detail, fr, x - 0.08, x + 0.08, d - 0.08, d + 0.08, y0 + h, y0 + h + 0.12, hex('#d6c27a'));
      paint(x, y0 + h - 1.5);
    };
    // The cloth hangs from the pole toward the east, edge on to the wind, as a thin board facing the avenue.
    const cloth2 = (x: number, d: number, y: number, w: number, h: number, color: Rgb): void => box(detail, fr, x, x + w, d - 0.01, d + 0.01, y, y + h, color);
    flag(x0 - 6.2, 5.2, (x, y) => {
      const d = 5.2;
      cloth2(x + 0.06, d, y, 2.1, 1.4, cloth);
      cloth2(x + 0.06, d + 0.012, y + 0.58, 2.1, 0.24, red);
      cloth2(x + 1.0, d + 0.012, y, 0.24, 1.4, red);
      for (const [cx, cy] of [[0.5, 1.07], [1.66, 1.07], [0.5, 0.33], [1.66, 0.33]]) {
        cloth2(x + 0.06 + cx - 0.15, d + 0.014, y + cy - 0.03, 0.3, 0.06, red);
        cloth2(x + 0.06 + cx - 0.03, d + 0.014, y + cy - 0.15, 0.06, 0.3, red);
      }
    });
    flag(x0 - 3.8, 5.2, (x, y) => {
      const d = 5.2;
      cloth2(x + 0.06, d, y, 2.1, 1.4, blue);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        cloth2(x + 1.11 + Math.cos(a) * 0.45 - 0.04, d + 0.012, y + 0.7 + Math.sin(a) * 0.45 - 0.04, 0.08, 0.08, gold);
      }
    });
    for (const x of [x0 - 6.2, x0 - 3.8]) solidIn(out.solids, fr, x - 0.08, x + 0.08, 5.12, 5.28, g(x, 5.2) - 0.2, g(x, 5.2) + 9.5);
  }
  for (const x of [x0 - 1.9, x1 + 1.9]) {
    const d = 6.6, y0 = g(x, d) - 0.1;
    block(detail, fr, x - 0.14, x + 0.14, d - 0.14, d + 0.14, y0, y0 + 0.5, METAL);
    block(detail, fr, x - 0.06, x + 0.06, d - 0.06, d + 0.06, y0 + 0.5, y0 + 3.6, METAL);
    box(detail, fr, x - 0.55, x + 0.55, d - 0.04, d + 0.04, y0 + 3.5, y0 + 3.56, METAL);
    for (const [dx, dy] of [[-0.55, 3.56], [0.55, 3.56], [0, 3.72]]) box(detail, fr, x + dx - 0.17, x + dx + 0.17, d - 0.17, d + 0.17, y0 + dy, y0 + dy + 0.34, hex('#f4f1e4'));
    solidIn(out.solids, fr, x - 0.14, x + 0.14, d - 0.14, d + 0.14, y0, y0 + 3.6);
  }

  coffeesta(out, env);
}

// ---------------------------------------------------------------- the dome
/** The low dome on the roof behind the porch: a drum with small windows, and a shallow cap of grey sheet. */
export const tsu2Dome: Landmark = (f, env, out) => {
  const F = floorOf(env);
  const n = f.outer.length, c: Pt = [f.outer.reduce((s, p) => s + p[0], 0) / n, f.outer.reduce((s, p) => s + p[1], 0) / n];
  const r = f.outer.reduce((s, p) => s + Math.hypot(p[0] - c[0], p[1] - c[1]), 0) / n;
  const y0 = F + ROOF - 0.3, drum = 1.5, rise = 2.1, sides = 28;
  const stone = shade(WHITE, 0.97), sheet = hex('#a9aaa6');
  const mesh = out.detail ?? out.roofs;
  column(mesh, c, r, y0, y0 + drum, stone, sides);
  // A ring of small dark windows round the drum.
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, d: Pt = [Math.cos(a), Math.sin(a)];
    const fr: Frame = { o: [c[0] + d[0] * (r + 0.01), c[1] + d[1] * (r + 0.01)], tx: -d[1], ty: d[0], nx: d[0], ny: d[1] };
    mesh.quad(p3(fr, -0.3, 0, y0 + 0.4), p3(fr, 0.3, 0, y0 + 0.4), p3(fr, 0.3, 0, y0 + 1.1), p3(fr, -0.3, 0, y0 + 1.1), game(d), hex('#34383b'));
  }
  // The cornice round the top of the drum.
  for (let k = 0; k < sides; k++) {
    const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
    const p = (a: number, rr: number, y: number): P3 => [c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr, y];
    mesh.quad(p(a0, r + 0.25, y0 + drum), p(a1, r + 0.25, y0 + drum), p(a1, r + 0.25, y0 + drum + 0.25), p(a0, r + 0.25, y0 + drum + 0.25), game([Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2)]), stone);
    mesh.quad(p(a0, r, y0 + drum), p(a1, r, y0 + drum), p(a1, r + 0.25, y0 + drum), p(a0, r + 0.25, y0 + drum), [0, -1, 0], shade(stone, 0.8));
    mesh.quad(p(a0, r, y0 + drum + 0.25), p(a1, r, y0 + drum + 0.25), p(a1, r + 0.25, y0 + drum + 0.25), p(a0, r + 0.25, y0 + drum + 0.25), [0, 1, 0], stone);
  }
  // The cap: rings up a quarter-ellipse.
  const rings = 8, top = y0 + drum + 0.25;
  for (let j = 0; j < rings; j++) {
    const t0 = (j / rings) * (Math.PI / 2), t1 = ((j + 1) / rings) * (Math.PI / 2);
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
      const p = (a: number, t: number): P3 => [c[0] + Math.cos(a) * r * Math.cos(t), c[1] + Math.sin(a) * r * Math.cos(t), top + rise * Math.sin(t)];
      const nrm = (a: number, t: number): [number, number, number] => [Math.cos(a) * Math.cos(t) / r, Math.sin(a) * Math.cos(t) / r, Math.sin(t) / rise];
      smoothQuad(mesh, [p(a0, t0), p(a1, t0), p(a1, t1), p(a0, t1)], [nrm(a0, t0), nrm(a1, t0), nrm(a1, t1), nrm(a0, t1)], sheet);
    }
  }
  // A small lantern finial.
  column(mesh, c, 0.18, top + rise - 0.05, top + rise + 0.5, METAL, 8);
};

// ---------------------------------------------------------------- Coffeesta
/** The pavilion's front: from its west corner along the avenue, the outside (the avenue) on the right. */
const CAFE = { west: [-2068.35, 1799.95] as Pt, along: [0.9908, 0.1351] as Pt };
/** Its plan in the front's frame: the tall part with the sign, and the lower part to the east set back from it. */
const MAIN = { x: 10, depth: 6.4 }, WING = { x: 15, back: 1.4 };

function coffeesta(out: BuildingMeshes, env: Surroundings): void {
  const [tx, ty] = CAFE.along;
  const fr: Frame = { o: CAFE.west, tx, ty, nx: ty, ny: -tx };
  const at = (x: number, d: number): Pt => [fr.o[0] + tx * x + fr.nx * d, fr.o[1] + ty * x + fr.ny * d];
  const H = (x: number, d: number): number => { const p = at(x, d); return env.ground(p[0], p[1]); };
  const g = Math.max(H(0, 2.8), H(MAIN.x, 2.8), H(WING.x, 1.0), H(0, -MAIN.depth), H(WING.x, -MAIN.depth));
  const floor = g + 0.32, top = floor + 3.25, low = Math.min(H(0, 2.8), H(WING.x, -MAIN.depth), H(0, -MAIN.depth)) - 0.6;
  const BRICK = hex('#7c4a34'), WOOD = hex('#3a2a20'), DECK = hex('#6e4c35'), OLIVE = hex('#6d6a43'), GLASS = hex('#2f3437');
  const brick = plainCode(SEED + 7, MAT.brick), dark = plainCode(SEED + 8, MAT.flat);
  const v = (y: number): number => (y - floor) / 3.1;

  /** A wall from (xa, da) to (xb, db) in the front's frame, outside on the right going from a to b, with windows (s0, s1 along it). */
  const wall = (a: Pt, b: Pt, windows: [number, number][]): void => {
    const A = at(a[0], a[1]), B = at(b[0], b[1]), face = faceOf(A, B), f2 = face.f, L = face.len;
    const sill = floor + 0.45, head = floor + 2.55;
    const piece = (s0: number, s1: number, y0: number, y1: number, color: Rgb, code: Code): void => {
      if (s1 - s0 > 0.01 && y1 - y0 > 0.01) wallQuad(out.walls, f2, s0, s1, y0, y1, 0, color, code, [s0 / 1.2, s1 / 1.2, v(y0), v(y1)]);
    };
    let s = 0;
    for (const [w0, w1] of windows) {
      piece(s, w0, low, top - 0.7, BRICK, brick);
      piece(w0, w1, low, sill, BRICK, brick);
      wallQuad(out.walls, f2, w0, w1, sill, head, -0.06, GLASS, paneCode(SEED + Math.round(w0 * 10), (w1 - w0) / Math.max(1, Math.round((w1 - w0) / 1.3)), FINISH.dark), [0, Math.max(1, Math.round((w1 - w0) / 1.3)), 1, 2]);
      piece(w0, w1, head, top - 0.7, WOOD, dark);
      s = w1;
    }
    piece(s, L, low, top - 0.7, BRICK, brick);
    // The dark wooden fascia along the top.
    piece(0, L, top - 0.7, top, WOOD, dark);
    if (out.detail) {
      box(out.detail, f2, -0.08, L + 0.08, 0, 0.12, top - 0.72, top + 0.08, shade(WOOD, 1.1));
      for (const [w0, w1] of windows) {
        // Mullions of dark wood every 1.3 m or so, and a sill.
        const n = Math.max(1, Math.round((w1 - w0) / 1.3));
        for (let k = 0; k <= n; k++) { const x = w0 + ((w1 - w0) * k) / n; box(out.detail, f2, x - 0.05, x + 0.05, -0.06, 0.04, sill, head, WOOD); }
        box(out.detail, f2, w0, w1, -0.06, 0.05, head - 0.05, head + 0.05, WOOD);
        box(out.detail, f2, w0 - 0.05, w1 + 0.05, 0, 0.1, sill - 0.06, sill, shade(WOOD, 1.15));
      }
    }
  };
  // Round the plan, counter-clockwise from the west front corner: front, the step back to the wing, the wing's front, its east end, the back, the west end.
  const plan: Pt[] = [[0, 0], [MAIN.x, 0], [MAIN.x, -WING.back], [WING.x, -WING.back], [WING.x, -MAIN.depth], [0, -MAIN.depth]];
  const windows: [number, number][][] = [
    [[0.6, 4.6], [5.4, 9.4]], // the front: two big windows between brick piers
    [],
    [[0.5, 3.0]], // the wing's front, beside its door
    [[1.2, 3.8]],
    [],
    [[1.4, 4.6]], // the west end, toward the side street
  ];
  for (let i = 0; i < plan.length; i++) wall(plan[i], plan[(i + 1) % plan.length], windows[i]);
  const corners = plan.map(([x, d]) => at(x, d));
  cap(out.roofs, ringRegion(oriented(corners, true)), top, true, linear(hex('#4a4541')));
  solidIn(out.solids, fr, 0, MAIN.x, -MAIN.depth, 0, low, top);
  solidIn(out.solids, fr, MAIN.x, WING.x, -MAIN.depth, -WING.back, low, top);
  const detail = out.detail;
  if (!detail) return;

  // The wing's door: dark glass in a wooden frame, at the east end of its front.
  {
    const x0 = 3.4 + MAIN.x, x1 = x0 + 1.1, d = -WING.back;
    box(detail, fr, x0, x1, d, d + 0.06, floor, floor + 2.3, WOOD);
    box(detail, fr, x0 + 0.1, x1 - 0.1, d + 0.06, d + 0.08, floor + 0.15, floor + 2.15, GLASS);
  }
  // The deck before the front and the wing, one step up from the pavement, planks running along it.
  const deckFront = 2.7;
  block(detail, fr, -0.2, MAIN.x, 0, deckFront, low, floor, DECK);
  block(detail, fr, MAIN.x, WING.x + 0.2, -WING.back, 1.1, low, floor, DECK);
  for (let d = 0.18; d < deckFront; d += 0.3) box(detail, fr, -0.2, MAIN.x, d - 0.01, d + 0.01, floor, floor + 0.004, shade(DECK, 0.7), false);
  block(detail, fr, -0.2, MAIN.x, deckFront, deckFront + 0.32, low, floor - 0.16, shade(DECK, 0.9));
  block(detail, fr, MAIN.x, WING.x + 0.2, 1.1, 1.42, low, floor - 0.16, shade(DECK, 0.9));
  // A second step where the pavement falls away toward the east.
  block(detail, fr, 4.0, MAIN.x, deckFront + 0.32, deckFront + 0.64, low, floor - 0.32, shade(DECK, 0.84));
  block(detail, fr, MAIN.x, WING.x + 0.2, 1.42, 1.74, low, floor - 0.32, shade(DECK, 0.84));
  solidIn(out.solids, fr, -0.2, MAIN.x, 0, deckFront, low, floor);
  solidIn(out.solids, fr, MAIN.x, WING.x + 0.2, -WING.back, 1.1, low, floor);
  solidIn(out.solids, fr, -0.2, WING.x + 0.2, deckFront - 1.6, deckFront + 0.32, low, floor - 0.16);

  // The awnings: olive canvas sloping out from under the fascia, on thin dark posts, with the drinks on their front edge.
  const awning = (xa: number, xb: number, d0: number, d1: number, yIn: number, yOut: number, words: string, id: number): void => {
    const q = (x: number, d: number, y: number): P3 => p3(fr, x, d, y);
    const slope: [number, number, number] = [fr.nx * (yIn - yOut), d1 - d0, -fr.ny * (yIn - yOut)];
    detail.quad(q(xa, d0, yIn), q(xb, d0, yIn), q(xb, d1, yOut), q(xa, d1, yOut), slope, OLIVE);
    detail.quad(q(xa, d0, yIn - 0.02), q(xb, d0, yIn - 0.02), q(xb, d1, yOut - 0.02), q(xa, d1, yOut - 0.02), [-slope[0], -slope[1], -slope[2]], shade(OLIVE, 0.6));
    // The valance hanging from the front edge, and the canvas closing each end.
    box(detail, fr, xa, xb, d1, d1 + 0.03, yOut - 0.4, yOut, OLIVE);
    for (const x of [xa, xb]) {
      detail.tri(q(x, d0, yIn), q(x, d1, yOut), q(x, d1, yOut - 0.4), [fr.tx * (x === xa ? -1 : 1), 0, -fr.ty * (x === xa ? -1 : 1)], shade(OLIVE, 0.85));
      detail.tri(q(x, d0, yIn), q(x, d1, yOut - 0.4), q(x, d1, yOut), [fr.tx * (x === xa ? 1 : -1), 0, -fr.ty * (x === xa ? 1 : -1)], shade(OLIVE, 0.6));
      block(detail, fr, x - 0.04 + (x === xa ? 0.1 : -0.1), x + 0.04 + (x === xa ? 0.1 : -0.1), d1 - 0.12, d1 - 0.04, floor, yOut - 0.35, WOOD);
    }
    if (out.signs) {
      const c = p3(fr, (xa + xb) / 2, d1 + 0.04, 0);
      out.signs.push({ id, dist: 0, x: c[0], y: c[1], h: yOut - 0.2, w: xb - xa - 0.2, height: 0.36, nx: fr.nx, ny: fr.ny, name: words, kind: 1, colors: ['#5f5d3a', '#efe8d2'] });
    }
  };
  awning(-0.2, MAIN.x, 0.13, deckFront - 0.15, top - 0.02, floor + 2.3, 'ესპრესო · ამერიკანო · ლატე · კაპუჩინო', -178405611);
  awning(MAIN.x, WING.x + 0.2, -WING.back + 0.13, 0.95, top - 0.12, floor + 2.35, 'ჩაი · ESPRESSO', -178405612);

  // The name on the roof: white letters on a dark frame standing over the front, and the green round C beside it.
  if (out.signs) {
    const c = p3(fr, 4.1, -0.45, 0);
    out.signs.push({ id: -178405613, dist: 0, x: c[0], y: c[1], h: top + 0.75, w: 5.2, height: 0.95, nx: fr.nx, ny: fr.ny, name: 'კოფისტა', kind: 1, colors: ['#2e231c', '#f6f4ee'] });
    const l = p3(fr, 7.55, -0.45, 0);
    out.signs.push({ id: -178405614, dist: 0, x: l[0], y: l[1], h: top + 0.78, w: 1.1, height: 1.1, nx: fr.nx, ny: fr.ny, name: 'C', kind: 1, colors: ['#8fb83f', '#ffffff'] });
  }
  for (const x of [2.0, 6.2, 7.2, 7.9]) block(detail, fr, x - 0.04, x + 0.04, -0.6, -0.5, top, top + 0.3, WOOD);
  box(detail, fr, 1.45, 6.75, -0.6, -0.5, top + 0.24, top + 1.26, WOOD);
  box(detail, fr, 6.95, 8.15, -0.6, -0.5, top + 0.2, top + 1.36, hex('#6f9a33'));

  // The board on the pavement before the steps: an easel with the day's offer, and the potted shrubs along the deck's edge.
  {
    const x = 3.0, d = deckFront + 0.75, y0 = H(x, d);
    box(detail, fr, x - 0.32, x + 0.32, d - 0.05, d + 0.05, y0 + 0.1, y0 + 1.05, hex('#202020'));
    box(detail, fr, x - 0.27, x + 0.27, d + 0.05, d + 0.06, y0 + 0.18, y0 + 0.98, hex('#f2efe6'));
  }
}

// ---------------------------------------------------------------- Building 1
/**
 * Tbilisi State University, Building 1, 1 Ilia Chavchavadze Avenue, east of Building 2 across its yard: a ground storey
 * of grey stone, three storeys of cream render cut into blocks above it, and a cornice. Read from a visitor's
 * photograph of 2018 taken on the avenue at its east end; storey heights are estimates.
 */
const B1 = { ground: 4.4, storey: 4.0, upper: 3, cornice: 0.9, parapet: 0.5 };
export const tsu1: Landmark = (f, env, out) => {
  const ring = oriented(f.outer, true);
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  // The ground storey's floor stands a little above the highest point of the pavement along the avenue front.
  let high = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], fr = faceOf(a, b).f;
    if (fr.ny < -0.5) high = Math.max(high, H(a), H(b));
  }
  if (!Number.isFinite(high)) high = Math.max(...ring.map(H));
  const F = high + 0.35, upperTop = F + B1.ground + B1.upper * B1.storey, roof = upperTop + B1.cornice;
  const CREAM = hex('#efe9dc'), STONE = hex('#a29f98');
  const stoneCode: Code = { a: [STYLE.avenue + 16 * GROUND.homes, SEED + 1, 0, 0], b: [1, bayCode(3.4), MAT.stone, FINISH.ashlar | FINISH.dark] };
  const upperCode: Code = { a: [STYLE.avenue + 16 * GROUND.blank, SEED + 1, 0, 0], b: [B1.upper + 1, bayCode(3.4), MAT.plaster, FINISH.ashlar | FINISH.dark] };
  const bay = bayOf(3.4), flat = (y: number): number => (y - F) / 3.1;
  let u = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], face = faceOf(a, b), fr = face.f, L = face.len;
    if (L < 0.05) continue;
    const low = Math.min(H(a), H(b)) - 1, u0 = u, u1 = u + L / bay;
    u = u1;
    wallQuad(out.walls, fr, 0, L, low, F, 0, PLINTH_STONE, plinthCode, [u0, u1, flat(low), flat(F)]);
    wallQuad(out.walls, fr, 0, L, F, F + B1.ground, 0, STONE, stoneCode, [u0, u1, 0, 1]);
    wallQuad(out.walls, fr, 0, L, F + B1.ground, upperTop, 0, CREAM, upperCode, [u0, u1, 1, 1 + B1.upper]);
    wallQuad(out.walls, fr, 0, L, upperTop, roof + B1.parapet, 0, CREAM, banded, [u0, u1, flat(upperTop), flat(roof + B1.parapet)]);
    const detail = out.detail;
    if (!detail) continue;
    // A stone band over the ground storey, the cornice under the roof, and the parapet's coping.
    box(detail, fr, -0.15, L + 0.15, 0, 0.2, F + B1.ground - 0.1, F + B1.ground + 0.2, shade(STONE, 1.1));
    box(detail, fr, -0.55, L + 0.55, 0, 0.55, roof - 0.3, roof, shade(CREAM, 1.04));
    box(detail, fr, -0.3, L + 0.3, 0, 0.3, roof - 0.6, roof - 0.3, shade(CREAM, 0.9));
    box(detail, fr, -0.08, L + 0.08, 0, 0.08, roof + B1.parapet - 0.1, roof + B1.parapet + 0.04, shade(CREAM, 1.02));
  }
  cap(out.roofs, ringRegion(ring), roof, true, linear(hex('#7b7872')));
};
