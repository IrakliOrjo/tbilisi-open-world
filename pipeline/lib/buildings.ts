// Steps 2.2–2.6: turns one building footprint into walls, a roof and the
// details that make it read as Tbilisi: balconies closed in differently by
// each owner, air conditioners, laundry lines, yellow gas pipes.
//
// Walls are flat faces. Their windows are drawn by the game's facade shader
// from a grid position and a few style bytes stored on every vertex (see
// src/shared/facadeStyles.ts), so a whole building costs a handful of
// triangles and looks the same from any distance. Only things that stick out
// of the wall are built as geometry, and only for buildings near the player.
import earcut from 'earcut';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt, Ring } from '../../src/shared/geom.ts';
import { FINISH, FLAG_LOGGIA, FLOOR, GROUND, MAT, STYLE, WINDOWS, bayCode, columnPattern, inPattern } from '../../src/shared/facadeStyles.ts';
import { chance, levelsOf, shapeOf } from './archetypes.ts';
import type { Archetype } from './archetypes.ts';
import { difference, keyOf, offsetSharp, ringRegion, toPolygons, union, vertexKeys } from './clip.ts';
import type { Region } from './clip.ts';
import { PLINTH } from './features.ts';
import type { Footprint } from './features.ts';
import { PLAIN } from './mesh.ts';
import type { Bytes4, Mesh, P3, Rgb } from './mesh.ts';
import type { Solid } from './furniture.ts';
import type { Street } from './streets.ts';

export const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linear = (c: Rgb): Rgb => [lin(c[0]), lin(c[1]), lin(c[2])];
export const shade = (c: Rgb, k: number): Rgb => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];

// ---------------------------------------------------------------- the Tbilisi palette (step 2.5)
type WallChoice = [material: number, weight: number, colours: string[]];
const WALLS: Record<Archetype, WallChoice[]> = {
  // Tuff and plaster in warm ochres and dusty pinks.
  avenue: [[MAT.plaster, 3, ['#cdb38c', '#d3bb9c', '#bfa98a', '#cfb7a2', '#c4a486', '#d9c9af', '#b3a288', '#c9ad92']], [MAT.stone, 1, ['#cbb695', '#c2ab8c', '#d2bfa3']]],
  // Yellow Soviet brick, grey plaster or bare panels.
  block: [[MAT.brick, 5, ['#cdb98c', '#c4ad82', '#bdae8e', '#c9b596', '#b9a57f']], [MAT.brick, 1, ['#a37560', '#9a6c57']], [MAT.weathered, 3, ['#c3bbab', '#cbbfa8', '#b9b2a4', '#c9c0b0']], [MAT.panel, 2, ['#b0aca3', '#b9b3a8', '#a8a59e']]],
  tower: [[MAT.panel, 5, ['#b1ada4', '#bab5ab', '#a5a39c', '#bdb19f', '#c1bcb1']], [MAT.weathered, 2, ['#c2baa9', '#b5b0a4']], [MAT.brick, 1, ['#c6b48f']]],
  old: [[MAT.plaster, 3, ['#d6b68e', '#cba47c', '#dbc9a5', '#bd9377', '#cabca5', '#c6aba2', '#d8d1c2', '#b9b59f', '#d2a98a']], [MAT.weathered, 2, ['#cbb89a', '#c0a88c', '#d0c4ae']], [MAT.brick, 2, ['#9c6853', '#a8735b', '#8f5f4c']]],
  modern: [[MAT.plaster, 4, ['#e0ddd5', '#cfccc6', '#e7e1d3', '#d6d0c4', '#c2beb7']], [MAT.cladding, 3, ['#55565a', '#665a50', '#8d9093', '#3f4246', '#a39a8c']], [MAT.plaster, 1, ['#c9b69a', '#b8a58e']]],
  private: [[MAT.plaster, 4, ['#dbd4c4', '#cdc1aa', '#e2dbcd', '#c4b69e', '#d5c2a4', '#c8b9a6']], [MAT.weathered, 2, ['#b5b0a6', '#aaa69e', '#bdb4a3']], [MAT.brick, 1, ['#a57561', '#c2ae88']]],
  // Painted and rusting sheet metal.
  garage: [[MAT.ribbed, 3, ['#7d5c4a', '#5f6d5c', '#8d8f8e', '#68747f', '#9fa3a5', '#75695a', '#59626b']], [MAT.weathered, 1, ['#b3aea4', '#a8a297']]],
  public: [[MAT.plaster, 3, ['#d1c9b8', '#bfb6a4', '#d7cfbf', '#c6bba6']], [MAT.stone, 2, ['#c4af8c', '#cbb99b', '#b9a98c']], [MAT.brick, 1, ['#b08a70']]],
};
const TIN = ['#7c3d30', '#8b4b3b', '#6f5b51', '#7e8387', '#5d6b5f', '#9ba1a4', '#71483d', '#864638', '#6a6e72'].map((h) => linear(hex(h)));
const FLAT = ['#57544f', '#6b6863', '#4c4a47', '#7a756c', '#605c57'].map((h) => linear(hex(h)));
/** Sheet colours of balcony fronts, the way each flat has painted or replaced its own. */
const PANELS = ['#a9b6bd', '#8fa39a', '#d9d2bd', '#b98f6f', '#9aa0a3', '#c9c3b5', '#7f95a8', '#b7a98f', '#e3dfd6', '#8c8a84'].map(hex);
const CLOTHS = ['#f1eee8', '#e9e4da', '#b7c7d9', '#c94f46', '#3f5f8a', '#d9c36a', '#7fa57a', '#2f3338', '#e3a9b4', '#9a7fb3'].map(hex);
const CONCRETE: Rgb = hex('#a5a199');
const WHITE: Rgb = hex('#e6e4de');
const PIPE: Rgb = hex('#d6ab1f');
const IRON: Rgb = hex('#2e2d2c');

function pick<T>(list: T[], id: number, salt: number): T {
  return list[Math.floor(chance(id, salt) * list.length) % list.length];
}

/** How one building is finished. Detailed parts share the look of the building they belong to. */
export interface Look {
  arch: Archetype;
  style: number;
  seed: number;
  material: number;
  wall: Rgb;
  trim: Rgb;
  roof: 'hip' | 'parapet' | 'slab';
  roofColor: Rgb;
  /** Target width of one window bay, metres. */
  bay: number;
}

const BAY: Record<Archetype, number> = { avenue: 3.4, block: 3.1, tower: 3.3, old: 2.7, modern: 3.7, private: 3.3, garage: 3.2, public: 3.5 };

export function lookOf(f: Footprint, arch: Archetype): Look {
  const owner = f.host ?? f, id = owner.b.id;
  const choices = WALLS[arch];
  let roll = chance(id, 2) * choices.reduce((sum, c) => sum + c[1], 0);
  let choice = choices[0];
  for (const c of choices) {
    roll -= c[1];
    if (roll < 0) { choice = c; break; }
  }
  let wall = hex(pick(choice[2], id, 3));
  const painted = owner.fix?.color ?? owner.tags['building:colour'];
  if (painted && /^#[0-9a-f]{6}$/i.test(painted)) wall = hex(painted);
  // A little variation so two neighbours with the same paint are not identical.
  wall = shade(wall, 0.94 + 0.12 * chance(id, 4));

  let material: number = choice[0];
  const asked = owner.fix?.material;
  if (asked && asked in MAT && asked !== 'flat') material = MAT[asked as keyof typeof MAT];
  const curtain = owner.fix?.facade === 'glass';

  const levels = levelsOf(owner);
  const tagged = owner.tags['roof:shape'];
  let roof: Look['roof'];
  if (tagged === 'flat') roof = arch === 'block' || arch === 'garage' || arch === 'private' ? 'slab' : 'parapet';
  else if (tagged && tagged !== 'dome' && tagged !== 'round' && tagged !== 'onion') roof = 'hip';
  else if (arch === 'avenue' || arch === 'old' || arch === 'private') roof = 'hip';
  else if (arch === 'block') roof = chance(id, 5) < 0.5 ? 'hip' : 'slab';
  else if (arch === 'garage') roof = 'slab';
  else if (arch === 'public') roof = levels >= 3 || owner.area > 700 ? 'parapet' : 'hip';
  else roof = 'parapet';
  if (curtain) roof = 'parapet';

  return {
    arch, style: curtain ? STYLE.curtain : STYLE[arch], seed: Math.floor(chance(id, 6) * 256), material, wall,
    trim: arch === 'avenue' || arch === 'old' ? shade(wall, 1.18) : shade(wall, 1.08),
    roof, roofColor: roof === 'hip' ? pick(TIN, id, 7) : pick(FLAT, id, 7),
    bay: BAY[arch] * (0.94 + 0.12 * chance(id, 8)),
  };
}

// ---------------------------------------------------------------- what stands around a building
export interface Surroundings {
  ground(x: number, y: number): number;
  /** Height of another building covering the point, 0 when there is none. */
  neighbour(p: Pt, self: Footprint): number;
  /** True when a street lies ahead of the point in direction (nx, ny) with no building in between. */
  facesStreet(p: Pt, nx: number, ny: number, self: Footprint): boolean;
  /** Mapped shops, cafés and offices within a few metres of the segment. */
  shopsAlong(a: Pt, b: Pt): number;
  /** True when the building stands on a main street. */
  onAvenue(f: Footprint): boolean;
  /** Lanes and paths the map runs through the building at street level (tunnel=building_passage): line and half-width. */
  passages?(f: Footprint): { pts: Pt[]; half: number }[];
  /** Named shops, cafés and offices within reach of the segment, for sign boards. */
  shopNames?(a: Pt, b: Pt): ShopName[];
  /** A footbridge or a stair up to one, by way id, with the heights along its deck. */
  footbridge?(id: number): Street | undefined;
}

export interface ShopName { id: number; p: Pt; name: string; sub?: string; kind: number }
/** A sign board over a shopfront: centre point on the wall, size, the way it faces, and what it says. */
export interface SignSpot {
  id: number;
  /** How far the mapped shop is from this wall; the nearest wall wins when several claim it. */
  dist: number;
  x: number; y: number; h: number;
  w: number; height: number;
  /** Map direction the board faces. */
  nx: number; ny: number;
  name: string; sub?: string; kind: number;
  /** Board and lettering colours, "#rrggbb", when the real sign is known; otherwise picked by trade. */
  colors?: [string, string];
}

export interface BuildingMeshes {
  /** Wall faces, drawn everywhere. */
  walls: Mesh;
  /** Roof surfaces, drawn everywhere. */
  roofs: Mesh;
  /** Balconies, cornices and street details near the player; null when the building lies outside the detailed area. */
  detail: Mesh | null;
  /** Glazing of closed-in balconies: drawn like windows. */
  glaze: Mesh | null;
  /** Railings, laundry and glass balcony fronts: thin things seen from both sides. */
  rail: Mesh | null;
  /** Collects sign boards for the named shops along the building's shopfronts. */
  signs?: SignSpot[];
  /** Boxes the player bumps into, for things a hand-built landmark puts outside its outline (a porch, a gate). */
  solids?: Solid[];
  /** Slender steelwork and tinted glass one can see through (a canopy over a bridge): drawn from any distance, nothing bumps into them. */
  open?: { steel: Mesh; glass: Mesh };
  /** Paint on walls (graffiti, posters) a hand-built landmark asks for; the game draws it. */
  paint?: Paint[];
}

/**
 * One stretch of wall with paint on it, drawn by the game as a picture just in front of the wall:
 * centre point and height of its middle, size in metres, the way it faces, and what is painted.
 */
export interface Paint { x: number; y: number; h: number; w: number; ht: number; a: number; seed: number; p: PaintPiece[] }
/**
 * One piece of paint, placed in metres from the bottom left corner of its stretch as seen from in front.
 * Kinds with words (t): spray, bubble (filled, outlined in c2), outline, tag (hand-written), stencil.
 * Kinds that fill a box w × h: scrawl (tangled lines), mural (coloured shapes outlined in black), posters.
 * s is the letter height or line width; r a slant in degrees.
 */
export interface PaintPiece { k: 'spray' | 'bubble' | 'outline' | 'tag' | 'stencil' | 'scrawl' | 'mural' | 'posters'; x: number; y: number; s: number; c: string; c2?: string; t?: string; r?: number; w?: number; h?: number; drips?: boolean }

// ---------------------------------------------------------------- walls
interface Edge { a: Pt; b: Pt; len: number; tx: number; ty: number; nx: number; ny: number; s0: number }
interface Run {
  edges: Edge[];
  length: number;
  blind: boolean;
  front: boolean;
  /** Number of window bays; 0 for a wall without windows. */
  bays: number;
  bayW: number;
  ground: number;
  balconies: number;
  stairs: number;
  loggia: boolean;
  /** Drawn by a hand-built landmark instead: the generator only puts the cornice on it. */
  hand?: boolean;
}

/** Splits a ring into straight stretches of wall. The outside is on the right of travel. */
function wallRuns(ring: Ring): Edge[][] {
  const edges: Edge[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.05) continue;
    const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
    edges.push({ a, b, len, tx, ty, nx: ty, ny: -tx, s0: 0 });
  }
  if (edges.length < 3) return [];
  const turns = (i: number): boolean => {
    const p = edges[(i + edges.length - 1) % edges.length], e = edges[i];
    // A wall ends at a turn of more than about 12 degrees; the short facets of a rounded wall stay one wall.
    return p.tx * e.tx + p.ty * e.ty < (p.len < 5 && e.len < 5 ? 0.8 : 0.978);
  };
  let start = edges.findIndex((_, i) => turns(i));
  if (start < 0) start = 0;
  const runs: Edge[][] = [];
  for (let k = 0; k < edges.length; k++) {
    const i = (start + k) % edges.length;
    if (k === 0 || turns(i)) runs.push([]);
    runs[runs.length - 1].push(edges[i]);
  }
  for (const run of runs) {
    let s = 0;
    for (const e of run) { e.s0 = s; s += e.len; }
  }
  return runs;
}

/** A point on a run, `s` metres from its start and `out` metres in front of the wall. */
function along(run: Run, s: number, out = 0): { p: Pt; e: Edge } {
  let e = run.edges[run.edges.length - 1];
  for (const c of run.edges) if (s <= c.s0 + c.len) { e = c; break; }
  const d = s - e.s0;
  return { p: [e.a[0] + e.tx * d + e.nx * out, e.a[1] + e.ty * d + e.ny * out], e };
}

// ---------------------------------------------------------------- small geometry helpers
/** A frame standing on a wall: x runs along it, d points out of it. */
export interface Frame { o: Pt; tx: number; ty: number; nx: number; ny: number }
export const at = (f: Frame, x: number, d: number): Pt => [f.o[0] + f.tx * x + f.nx * d, f.o[1] + f.ty * x + f.ny * d];
const game = (x: number, y: number): [number, number, number] => [x, 0, -y];

/** An upright rectangle between two points of a frame. It faces the left of travel from the first point to the second. */
export function upright(mesh: Mesh, f: Frame, x0: number, d0: number, x1: number, d1: number, y0: number, y1: number, color: Rgb,
  attr?: { uv: [Pt, Pt, Pt, Pt]; a: Bytes4; b: Bytes4 }): void {
  const p = at(f, x0, d0), q = at(f, x1, d1);
  const dx = q[0] - p[0], dy = q[1] - p[1];
  mesh.quad([p[0], p[1], y0], [q[0], q[1], y0], [q[0], q[1], y1], [p[0], p[1], y1], game(-dy, dx), color, attr);
}

/** A level rectangle in a frame, facing up or down. */
export function level(mesh: Mesh, f: Frame, x0: number, x1: number, d0: number, d1: number, y: number, up: boolean, color: Rgb): void {
  const a = at(f, x0, d0), b = at(f, x1, d0), c = at(f, x1, d1), d = at(f, x0, d1);
  mesh.quad([a[0], a[1], y], [b[0], b[1], y], [c[0], c[1], y], [d[0], d[1], y], [0, up ? 1 : -1, 0], color);
}

/** A box standing out from a wall. The face against the wall is left out. */
export function box(mesh: Mesh, f: Frame, x0: number, x1: number, d0: number, d1: number, y0: number, y1: number, color: Rgb, bottom = true): void {
  upright(mesh, f, x1, d1, x0, d1, y0, y1, color); // front
  upright(mesh, f, x0, d1, x0, d0, y0, y1, shade(color, 0.92));
  upright(mesh, f, x1, d0, x1, d1, y0, y1, shade(color, 0.92));
  level(mesh, f, x0, x1, d0, d1, y1, true, color);
  if (bottom) level(mesh, f, x0, x1, d0, d1, y0, false, shade(color, 0.8));
}

/** A free-standing box: all four sides and the top. */
export function block(mesh: Mesh, f: Frame, x0: number, x1: number, d0: number, d1: number, y0: number, y1: number, color: Rgb): void {
  box(mesh, f, x0, x1, d0, d1, y0, y1, color, false);
  upright(mesh, f, x0, d0, x1, d0, y0, y1, shade(color, 0.92));
}

/** Triangulates a region as a level surface. */
export function cap(mesh: Mesh, region: Region, h: number, up: boolean, color: Rgb): void {
  for (const poly of toPolygons(region, 0.05)) {
    const flat: number[] = [], holes: number[] = [];
    for (const [x, y] of poly.outer) flat.push(x, y);
    for (const hole of poly.holes) {
      holes.push(flat.length / 2);
      for (const [x, y] of hole) flat.push(x, y);
    }
    const tris = earcut(flat, holes);
    const first = mesh.pos.length / 3;
    for (let i = 0; i < flat.length; i += 2) mesh.vertex(flat[i], flat[i + 1], h, [0, up ? 1 : -1, 0], color);
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      const ccw = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1]) > 0;
      if (ccw === up) mesh.idx.push(first + a, first + b, first + c);
      else mesh.idx.push(first + a, first + c, first + b);
    }
  }
}

/** Upright faces around a region's outline, facing outward. */
function skirt(mesh: Mesh, region: Region, y0: number, y1: number, color: Rgb): void {
  for (const poly of toPolygons(region, 0.05)) {
    for (const ring of [poly.outer, ...poly.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.02) continue;
        mesh.quad([a[0], a[1], y0], [b[0], b[1], y0], [b[0], b[1], y1], [a[0], a[1], y1], game(b[1] - a[1], -(b[0] - a[0])), color);
      }
    }
  }
}

// ---------------------------------------------------------------- roofs (step 2.4)
/**
 * A hipped tin roof over any outline. The outline is shrunk in steps with
 * sharp corners, which is how roof planes of equal pitch meet, and each step
 * is lifted; the strips between steps are the roof planes.
 */
export function hipRoof(roofs: Mesh, detail: Mesh | null, region: Region, top: number, o: { pitch: number; maxRise: number; overhang: number; color: Rgb; trim: Rgb }): void {
  const eaves = offsetSharp(region, o.overhang);
  if (!eaves.length) return cap(roofs, region, top, true, o.color);
  const lip = 0.14, eave = top + lip;
  skirt(roofs, eaves, top, eave, shade(o.color, 0.8));
  if (detail) cap(detail, difference(eaves, region), top, false, shade(o.trim, 0.9));

  // How far the outline can shrink before nothing is left.
  const limit = o.maxRise / o.pitch;
  let reach = limit;
  if (!offsetSharp(eaves, -limit).length) {
    let lo = 0, hi = limit;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      if (offsetSharp(eaves, -mid).length) lo = mid;
      else hi = mid;
    }
    reach = lo * 0.97;
  }
  if (reach < 0.25) return cap(roofs, eaves, eave, true, o.color);

  const steps = reach < 2.2 ? 1 : reach < 5 ? 2 : 3;
  let prev = eaves, prevH = eave;
  for (let k = 1; k <= steps; k++) {
    const d = (reach * k) / steps;
    const cur = offsetSharp(eaves, -d);
    if (!cur.length) break;
    const h = eave + d * o.pitch;
    const upper = vertexKeys(cur);
    for (const poly of toPolygons(difference(prev, cur), 0.02)) {
      const flat: number[] = [], holes: number[] = [], pts: P3[] = [];
      const add = (p: Pt): void => {
        flat.push(p[0], p[1]);
        pts.push([p[0], p[1], upper.has(keyOf(p)) ? h : prevH]);
      };
      poly.outer.forEach(add);
      for (const hole of poly.holes) {
        holes.push(flat.length / 2);
        hole.forEach(add);
      }
      const tris = earcut(flat, holes);
      for (let t = 0; t < tris.length; t += 3) roofs.tri(pts[tris[t]], pts[tris[t + 1]], pts[tris[t + 2]], [0, 1, 0], o.color);
    }
    prev = cur;
    prevH = h;
  }
  cap(roofs, prev, prevH, true, o.color);
}

/** A flat roof slab that sticks out a little past the walls. */
function slabRoof(roofs: Mesh, detail: Mesh | null, region: Region, top: number, overhang: number, color: Rgb): void {
  const edge = offsetSharp(region, overhang);
  if (!edge.length) return cap(roofs, region, top, true, color);
  const grey = linear(CONCRETE);
  skirt(roofs, edge, top, top + 0.2, shade(grey, 0.85));
  cap(roofs, edge, top + 0.2, true, color);
  if (detail) cap(detail, difference(edge, region), top, false, shade(CONCRETE, 0.8));
}

// ---------------------------------------------------------------- one building
const AC_SHARE: Record<Archetype, number> = { avenue: 0.2, block: 0.24, tower: 0.26, old: 0.14, modern: 0.1, private: 0.05, garage: 0, public: 0.12 };

/** What a hand-built landmark may change when it lets the generator draw most of a building. */
export interface Generated {
  /** Walls the landmark draws itself, by their ends (the outside on the right going from a to b). */
  skip?: (a: Pt, b: Pt) => boolean;
  /** Changes to the generated look, such as the wall colour. */
  look?: Partial<Look>;
  /** The outline to build on, when it is not the mapped one (a low wing the landmark draws itself is left off it). */
  outline?: Ring;
  /** False leaves out the archways the map asks for (tunnel=building_passage): the landmark makes its own way through. */
  passages?: boolean;
  /**
   * Openings the landmark wants left in the walls: from a to b along the outline (points on a wall, give or take
   * 0.3 m) and from the ground up to the height `top`. Nothing is drawn in them; the landmark lines them itself.
   */
  cuts?: { a: Pt; b: Pt; top: number }[];
  /**
   * What the real boards over the mapped shops look like, by the shop's map id: board and lettering colours,
   * the words when the map has them wrong, and how many times taller than an ordinary board it is.
   */
  signs?: Record<number, { colors?: [string, string]; name?: string; sub?: string; tall?: number }>;
  /** Finishes (FINISH, added together) for every generated wall: small-paned windows, white frames. */
  finish?: number;
  /**
   * Where the entrance doors are: points on the walls (give or take half a metre). The wall each lies on gets its door in
   * that window bay, and no other wall gets one. An empty list leaves the building without a generated door.
   */
  doors?: Pt[];
  /** True keeps the walls clear of air conditioners, dishes and laundry (a school, an office kept in order). */
  tidy?: boolean;
  /** Metres to seat the house lower than the average ground of its lot would: on a slope, so the front door is near street level. */
  sink?: number;
}

export function buildBuilding(f: Footprint, look: Look, env: Surroundings, out: BuildingMeshes, opts: Generated = {}): void {
  if (opts.look) look = { ...look, ...opts.look };
  const b = f.b, owner = f.host ?? f, id = b.id;
  const outer = oriented(opts.outline ?? f.outer, true), holes = f.holes.map((h) => oriented(h, false));
  // Floors are counted from the ground level of the whole building, so detailed parts line up.
  let sum = 0, low = Infinity;
  for (const [x, y] of oriented(owner.outer, true)) {
    const g = env.ground(x, y);
    sum += g;
    low = Math.min(low, g);
  }
  const groundLevel = sum / owner.outer.length - (opts.sink ?? 0);
  const base = groundLevel + PLINTH; // floor of the ground storey: v = 0
  const top = groundLevel + b.h;
  const bottom = b.minH > 0 ? groundLevel + b.minH : low - 1;
  const levels = Math.max(1, Math.min(250, Math.floor((b.h - PLINTH) / FLOOR + 0.35)));
  const parapet = look.roof === 'parapet' ? 0.55 : 0;
  const wallTop = top + parapet;
  const arch = look.arch, win = WINDOWS[look.style];
  // A glass curtain wall has no balconies, pipes or shopfronts of its own.
  const curtain = look.style === STYLE.curtain;
  const avenue = env.onAvenue(owner);
  const rnd = (salt: number): number => chance(id, salt);
  const vOf = (y: number): number => (y - base) / FLOOR;
  const asked = owner.fix?.base;
  const stoneBase = asked && !curtain
    ? { levels: Math.max(0.3, Math.min(4, asked.levels ?? 1)), color: asked.color && /^#[0-9a-f]{6}$/i.test(asked.color) ? hex(asked.color) : shade(look.wall, 0.62), bands: asked.as === 'bands' }
    : null;

  // ---- lay out every stretch of wall
  const runs: Run[] = [];
  let longest = 0;
  for (const ring of [outer, ...holes]) {
    for (const edges of wallRuns(ring)) {
      const length = edges.reduce((sum2, e) => sum2 + e.len, 0);
      const run: Run = { edges, length, blind: false, front: false, bays: 0, bayW: look.bay, ground: GROUND.blank, balconies: 0, stairs: 0, loggia: false };
      run.hand = !!opts.skip && edges.some((e) => opts.skip!(e.a, e.b));
      // A wall that touches a neighbour of about its own height has no windows.
      let covered = 0, samples = 0;
      for (let s = Math.min(1.2, length / 2); s < length; s += 2.5) {
        samples++;
        if (env.neighbour(along(run, s, 0.6).p, f) >= b.h * 0.6) covered++;
      }
      run.blind = samples > 0 && covered / samples >= 0.6;
      if (!run.blind) {
        for (const share of [0.5, 0.25, 0.75]) {
          const { p, e } = along(run, length * share);
          if (env.facesStreet(p, e.nx, e.ny, f)) { run.front = true; break; }
        }
      }
      runs.push(run);
      if (!run.blind) longest = Math.max(longest, length);
    }
  }

  let salt = 100;
  for (const run of runs) {
    salt += 17;
    const L = run.length;
    if (curtain) {
      run.bays = Math.max(1, Math.round(L / look.bay));
      run.bayW = L / run.bays;
      run.ground = GROUND.blank;
      continue;
    }
    if (run.blind || run.hand || L < 2.4) continue;
    run.bays = Math.max(1, Math.round(L / look.bay));
    if (L / run.bays > 6.4) run.bays = Math.ceil(L / 6.4);
    run.bayW = L / run.bays;
    const n = run.bays;

    // Ground floor.
    if (arch === 'garage') run.ground = run.front || L === longest ? GROUND.garage : GROUND.blank;
    else if (arch === 'avenue') {
      // Some avenue buildings have a row of arches at street level; the rest have plain shopfronts in a stone base.
      run.ground = !run.front ? GROUND.homes : chance(owner.b.id, 12) < 0.42 ? GROUND.arcade : GROUND.shops;
    }
    else if (run.front && arch !== 'private') {
      let shops = 0;
      for (const e of run.edges) shops += env.shopsAlong(e.a, e.b);
      run.ground = shops > 0 || (avenue && (arch === 'modern' || arch === 'public' || rnd(salt) < 0.5)) ? GROUND.shops : GROUND.homes;
    } else run.ground = GROUND.homes;
    // The corrections file can say what the street side really has.
    const askedGround = owner.fix?.ground;
    if (run.front && arch !== 'garage' && (askedGround === 'shops' || askedGround === 'homes' || askedGround === 'arcade')) run.ground = GROUND[askedGround];

    // Stairwells show on the courtyard side of Soviet blocks.
    if ((arch === 'block' || arch === 'tower') && !run.front && n >= 5) {
      const period = arch === 'block' ? 5 + (look.seed % 2) : 6;
      run.stairs = columnPattern(period, 2);
    }
    // One entrance door on the longest wall of a house or public building.
    if (opts.doors) {
      // The landmark says where the doors are: the bay of this wall the point lies in.
      for (const door of opts.doors) {
        for (const e of run.edges) {
          const s = (door[0] - e.a[0]) * e.tx + (door[1] - e.a[1]) * e.ty, d = Math.abs((door[0] - e.a[0]) * e.nx + (door[1] - e.a[1]) * e.ny);
          if (d < 0.5 && s >= 0 && s <= e.len && n <= 15) run.stairs = columnPattern(n, Math.min(n - 1, Math.floor((e.s0 + s) / run.bayW)));
        }
      }
    } else if ((arch === 'private' || arch === 'old' || arch === 'public') && L === longest && n <= 15) run.stairs = columnPattern(n, Math.floor(n / 2));
    // Balconies.
    if (arch === 'block' && n >= 3 && (run.front || rnd(salt + 1) < 0.75)) run.balconies = columnPattern(3 + (look.seed % 2), 1);
    else if (arch === 'avenue' && n >= 3) run.balconies = columnPattern((run.front ? 3 : 4) + (look.seed % 2), 1);
    else if (arch === 'old' && n >= 2) {
      // Some old houses have one long wooden gallery on the courtyard side.
      if (!run.front && L >= 8 && rnd(salt + 2) < 0.45) run.balconies = columnPattern(1, 0);
      else if (run.front || rnd(salt + 2) < 0.5) run.balconies = columnPattern(2, n % 2 === 1 ? 0 : 1);
    } else if (arch === 'modern' && n >= 2) {
      run.balconies = columnPattern(2 + (look.seed % 2), look.seed % 2);
      run.loggia = look.seed % 5 < 3;
    } else if (arch === 'tower' && n >= 3) {
      run.balconies = columnPattern(3, 1);
      run.loggia = true;
    }
  }

  // ---- passages through the building to the yard: a hole in each wall they cross, lined inside
  // Each cut is [from, to, top] along one edge; each opening runs from where the lane goes in to where it comes out.
  const cutsOf = new Map<Edge, [number, number, number][]>();
  const openings: { p: Pt; q: Pt; half: number; top: number }[] = [];
  // Openings a hand-built landmark asks for, on whichever walls they lie along.
  for (const cut of opts.cuts ?? []) {
    for (const run of runs) {
      for (const e of run.edges) {
        const sa = (cut.a[0] - e.a[0]) * e.tx + (cut.a[1] - e.a[1]) * e.ty, sb = (cut.b[0] - e.a[0]) * e.tx + (cut.b[1] - e.a[1]) * e.ty;
        const da = Math.abs((cut.a[0] - e.a[0]) * e.nx + (cut.a[1] - e.a[1]) * e.ny), db = Math.abs((cut.b[0] - e.a[0]) * e.nx + (cut.b[1] - e.a[1]) * e.ny);
        const c0 = Math.max(0, Math.min(sa, sb)), c1 = Math.min(e.len, Math.max(sa, sb));
        if (da > 0.3 || db > 0.3 || c1 - c0 < 0.05) continue;
        const list = cutsOf.get(e) ?? [];
        list.push([c0, c1, cut.top]);
        cutsOf.set(e, list);
      }
    }
  }
  if (env.passages && b.minH === 0 && opts.passages !== false) {
    for (const pass of env.passages(f)) {
      // The lane often ends on the wall itself, so it is carried on a little past both ends.
      const pts = pass.pts.map((q) => [q[0], q[1]] as Pt);
      for (const [i, j] of [[0, 1], [pts.length - 1, pts.length - 2]]) {
        const dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1], l = Math.hypot(dx, dy) || 1;
        pts[i] = [pts[i][0] + (dx / l) * 2.5, pts[i][1] + (dy / l) * 2.5];
      }
      const hits: { t: number; p: Pt; e: Edge; s: number; dx: number; dy: number }[] = [];
      let acc = 0;
      for (let i = 1; i < pts.length; i++) {
        const u = pts[i - 1], v = pts[i], ux = v[0] - u[0], uy = v[1] - u[1], ul = Math.hypot(ux, uy);
        if (ul < 1e-6) continue;
        for (const run of runs) {
          for (const e of run.edges) {
            const ex = e.b[0] - e.a[0], ey = e.b[1] - e.a[1], den = ux * ey - uy * ex;
            if (Math.abs(den) < 1e-9) continue;
            const wx = e.a[0] - u[0], wy = e.a[1] - u[1];
            const t = (wx * ey - wy * ex) / den, k = (wx * uy - wy * ux) / den;
            if (t < 0 || t > 1 || k < 0 || k > 1) continue;
            hits.push({ t: acc + t * ul, p: [u[0] + ux * t, u[1] + uy * t], e, s: k * e.len, dx: ux / ul, dy: uy / ul });
          }
        }
        acc += ul;
      }
      hits.sort((h1, h2) => h1.t - h2.t);
      for (let k = 0; k + 1 < hits.length; k += 2) {
        const h1 = hits[k], h2 = hits[k + 1];
        const mid: Pt = [(h1.p[0] + h2.p[0]) / 2, (h1.p[1] + h2.p[1]) / 2];
        if (!inside(mid, outer) || holes.some((h) => inside(mid, h))) continue;
        const half = Math.max(1.3, Math.min(2.0, pass.half));
        const gMax = Math.max(env.ground(...h1.p), env.ground(...h2.p));
        const top = Math.max(gMax + 2.9, Math.min(gMax + 4.4, base + FLOOR - 0.3));
        openings.push({ p: h1.p, q: h2.p, half, top });
        for (const h of [h1, h2]) {
          // A lane crossing a wall at a slant opens a wider hole in it.
          const sin = Math.max(0.4, Math.abs(h.dx * h.e.ty - h.dy * h.e.tx));
          const w = half / sin;
          const list = cutsOf.get(h.e) ?? [];
          list.push([Math.max(0, h.s - w), Math.min(h.e.len, h.s + w), top]);
          cutsOf.set(h.e, list);
        }
      }
    }
  }

  // ---- wall faces
  for (const run of runs) {
    if (run.hand) continue;
    const windows = run.bays > 0;
    const a: Bytes4 = windows
      ? [look.style + 16 * run.ground, look.seed, run.balconies, run.stairs]
      : [STYLE.plain + 16 * GROUND.blank, look.seed, 0, 0];
    const bb: Bytes4 = [levels, bayCode(run.bayW), look.material + 8 * (run.loggia ? FLAG_LOGGIA : 0), windows ? opts.finish ?? 0 : 0];
    // A stone base (asked for in the corrections file) is the same wall, windows and all, in rusticated stone up to a floor line.
    const stone: Bytes4 = [levels, bayCode(run.bayW), (stoneBase?.bands ? MAT.plaster : MAT.stone) + 8 * (run.loggia ? FLAG_LOGGIA : 0),
      FINISH.ashlar | (stoneBase?.bands ? FINISH.bands : 0) | (windows ? opts.finish ?? 0 : 0)];
    const split = stoneBase ? Math.min(wallTop, Math.max(bottom, base + stoneBase.levels * FLOOR)) : bottom;
    for (const e of run.edges) {
      const face = (x0: number, x1: number, y0: number, y1: number, color: Rgb, b4: Bytes4): void => {
        if (y1 - y0 < 0.01 || x1 - x0 < 0.01) return;
        const u0 = (e.s0 + x0) / run.bayW, u1 = (e.s0 + x1) / run.bayW;
        const pa: Pt = [e.a[0] + e.tx * x0, e.a[1] + e.ty * x0], pb: Pt = [e.a[0] + e.tx * x1, e.a[1] + e.ty * x1];
        out.walls.quad([pa[0], pa[1], y0], [pb[0], pb[1], y0], [pb[0], pb[1], y1], [pa[0], pa[1], y1], game(e.nx, e.ny), color,
          { uv: [[u0, vOf(y0)], [u1, vOf(y0)], [u1, vOf(y1)], [u0, vOf(y1)]], a, b: b4 });
      };
      // The wall from y0 up: stone base, then paint.
      const column = (x0: number, x1: number, y0: number): void => {
        if (stoneBase && split > y0) face(x0, x1, y0, split, stoneBase.color, stone);
        face(x0, x1, Math.max(y0, split), wallTop, look.wall, bb);
      };
      let x = 0;
      for (const [c0, c1, top] of (cutsOf.get(e) ?? []).sort((m, n) => m[0] - n[0])) {
        column(x, Math.max(x, c0), bottom);
        column(Math.max(x, c0), c1, top);
        x = Math.max(x, c1);
      }
      column(x, e.len, bottom);
    }
  }
  // The inside of each passage: its two side walls and its ceiling, plain plaster a shade darker than the front.
  for (const o of openings) {
    const dx = o.q[0] - o.p[0], dy = o.q[1] - o.p[1], len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const mx = -dy / len, my = dx / len;
    const pa: Bytes4 = [STYLE.plain + 16 * GROUND.blank, look.seed, 0, 0], pb: Bytes4 = [levels, bayCode(look.bay), look.material, 0];
    const side = shade(look.wall, 0.82);
    for (const k of [-1, 1]) {
      const a0: Pt = [o.p[0] + mx * k * o.half, o.p[1] + my * k * o.half], a1: Pt = [o.q[0] + mx * k * o.half, o.q[1] + my * k * o.half];
      out.walls.quad([a0[0], a0[1], bottom], [a1[0], a1[1], bottom], [a1[0], a1[1], o.top], [a0[0], a0[1], o.top], game(-mx * k, -my * k), side,
        { uv: [[0, vOf(bottom)], [len / look.bay, vOf(bottom)], [len / look.bay, vOf(o.top)], [0, vOf(o.top)]], a: pa, b: pb });
    }
    const c = (q: Pt, k: number): P3 => [q[0] + mx * k * o.half, q[1] + my * k * o.half, o.top];
    out.walls.quad(c(o.p, -1), c(o.q, -1), c(o.q, 1), c(o.p, 1), [0, -1, 0], shade(look.wall, 0.62),
      { uv: [[0, 0], [len / look.bay, 0], [len / look.bay, 0.5], [0, 0.5]], a: pa, b: pb });
  }

  // ---- roof
  let region: Region = ringRegion(outer);
  if (holes.length) region = difference(region, union(...holes.map((h) => ringRegion(h))));
  const small = f.area < 60;
  if (look.roof === 'hip') {
    hipRoof(out.roofs, out.detail, region, top, {
      pitch: arch === 'private' ? 0.55 : 0.48, maxRise: arch === 'avenue' ? 4 : arch === 'private' ? 2.8 : 3.3,
      overhang: small ? 0.25 : arch === 'avenue' ? 0.5 : 0.4, color: look.roofColor, trim: look.trim,
    });
  } else if (look.roof === 'slab') slabRoof(out.roofs, out.detail, region, top, arch === 'garage' ? 0.12 : 0.32, look.roofColor);
  else cap(out.roofs, region, top, true, look.roofColor);
  // The underside of a part that starts above the ground.
  if (b.minH > 0) cap(out.roofs, region, bottom, false, linear(shade(look.wall, 0.7)));

  if (!out.detail || !out.rail || !out.glaze) return;
  const detail = out.detail, rail = out.rail, glaze = out.glaze;

  // ---- sign boards of the named shops (step 3.4): one bay each, over the shopfront
  if (out.signs && env.shopNames && b.minH === 0) {
    for (const run of runs) {
      if (!run.bays || (run.ground !== GROUND.shops && run.ground !== GROUND.arcade)) continue;
      const taken = new Set<number>();
      // No board hangs across an opening cut through the wall.
      for (const e of run.edges) {
        for (const [c0, c1, cutTop] of cutsOf.get(e) ?? []) {
          if (cutTop < base + 0.7 * FLOOR) continue;
          for (let i = 0; i < run.bays; i++) if ((i + 0.95) * run.bayW > e.s0 + c0 && (i + 0.05) * run.bayW < e.s0 + c1) taken.add(i);
        }
      }
      for (const e of run.edges) {
        for (const shop of env.shopNames(e.a, e.b)) {
          const along2 = Math.max(0, Math.min(e.len, (shop.p[0] - e.a[0]) * e.tx + (shop.p[1] - e.a[1]) * e.ty));
          const across = (shop.p[0] - e.a[0]) * e.nx + (shop.p[1] - e.a[1]) * e.ny;
          let bay = Math.min(run.bays - 1, Math.floor((e.s0 + along2) / run.bayW));
          for (const step of [0, 1, -1, 2, -2]) {
            if (bay + step >= 0 && bay + step < run.bays && !taken.has(bay + step)) { bay += step; break; }
          }
          if (taken.has(bay)) continue;
          const s = (bay + 0.5) * run.bayW;
          const { p, e: edge } = along(run, s, 0.07);
          if (s - run.bayW * 0.45 < edge.s0 - 0.05 || s + run.bayW * 0.45 > edge.s0 + edge.len + 0.05) continue;
          taken.add(bay);
          const arcade = run.ground === GROUND.arcade;
          const real = opts.signs?.[shop.id], tall = real?.tall ?? 1, height = FLOOR * (arcade ? 0.13 : 0.18);
          out.signs.push({
            id: shop.id, dist: Math.abs(across), x: p[0], y: p[1], h: base + (arcade ? 0.565 : 0.85) * FLOOR + ((tall - 1) * height) / 2,
            w: run.bayW * (arcade ? 0.66 : 0.94), height: height * tall, nx: edge.nx, ny: edge.ny,
            name: real?.name ?? shop.name, sub: real?.name ? real.sub : real?.sub ?? shop.sub, kind: shop.kind, colors: real?.colors,
          });
        }
      }
    }
  }

  // ---- inside of the parapet and things on a flat roof
  if (parapet > 0) {
    for (const run of runs) {
      for (const e of run.edges) {
        const fr: Frame = { o: e.a, tx: e.tx, ty: e.ty, nx: e.nx, ny: e.ny };
        upright(detail, fr, 0, -0.02, e.len, -0.02, top, wallTop, shade(look.wall, 0.85));
      }
    }
  }
  if (look.roof !== 'hip' && f.area > 180 && arch !== 'garage' && b.minH === 0) {
    const inner = toPolygons(offsetSharp(region, -3.2), 4), clear = toPolygons(offsetSharp(region, -2.2), 1);
    if (inner.length) {
      const shape = shapeOf(outer, f.area);
      const count = Math.max(1, Math.min(5, Math.round(shape.length / 24)));
      const ring = inner[0].outer;
      for (let k = 0; k < count; k++) {
        // Stair heads and lift rooms sit along the middle of the roof.
        const i = Math.floor(rnd(300 + k) * ring.length), j = (i + Math.floor(ring.length / 2)) % ring.length;
        const t = 0.3 + 0.4 * rnd(310 + k);
        const c: Pt = [ring[i][0] + (ring[j][0] - ring[i][0]) * t, ring[i][1] + (ring[j][1] - ring[i][1]) * t];
        const e = runs[0]?.edges[0];
        if (!e || !clear.some((p) => inside(c, p.outer))) continue;
        const fr: Frame = { o: c, tx: e.tx, ty: e.ty, nx: e.nx, ny: e.ny };
        const w = 1.4 + rnd(320 + k) * 1.2, d = 1.2 + rnd(330 + k), h = arch === 'modern' ? 1.6 + rnd(340 + k) : 2.1 + rnd(340 + k) * 0.8;
        block(detail, fr, -w, w, -d, d, top, top + h, shade(k % 2 ? CONCRETE : look.wall, 0.9));
      }
    }
  }

  // ---- things on the walls
  let cell = 1000;
  for (const run of curtain ? [] : runs) {
    // Cornice under the roof of masonry buildings.
    if ((arch === 'avenue' || arch === 'old') && look.roof === 'hip') {
      for (const e of run.edges) {
        const fr: Frame = { o: e.a, tx: e.tx, ty: e.ty, nx: e.nx, ny: e.ny };
        const reach = arch === 'avenue' ? 0.3 : 0.2, drop = arch === 'avenue' ? 0.45 : 0.3;
        box(detail, fr, -reach, e.len + reach, 0, reach, top - drop, top, look.trim);
      }
    }
    if (!run.bays) continue;
    const bayW = run.bayW;

    for (let i = 0; i < run.bays; i++) {
      const s = (i + 0.5) * bayW;
      const { p, e } = along(run, s);
      // Skip bays that bend around a corner of a curved wall.
      if (s - bayW * 0.45 < e.s0 - 0.05 || s + bayW * 0.45 > e.s0 + e.len + 0.05) { cell += levels; continue; }
      const fr: Frame = { o: p, tx: e.tx, ty: e.ty, nx: e.nx, ny: e.ny };
      const stair = inPattern(run.stairs, i), balcony = inPattern(run.balconies, i) && !stair;
      const gallery = run.balconies % 16 === 1;

      // Nothing hangs in an opening cut through the wall.
      const open = (cutsOf.get(e) ?? []).filter(([c0, c1]) => s - e.s0 + bayW * 0.4 > c0 && s - e.s0 - bayW * 0.4 < c1);
      for (let j = 1; j < levels; j++) {
        cell++;
        const yF = base + j * FLOOR;
        if (yF < bottom + 0.5) continue;
        if (open.some((c) => c[2] > yF - 0.3)) continue;
        const r = chance(id, cell), r2 = chance(id, cell + 50000);

        if (balcony && !run.loggia) {
          const left = gallery && i > 0, right = gallery && i < run.bays - 1;
          if (arch === 'block') blockBalcony(detail, glaze, rail, fr, bayW, yF, r, r2, look);
          else if (arch === 'avenue') openBalcony(detail, rail, fr, Math.min(bayW * 0.72, 2.6), 0.9, yF, 0.18, look.trim, 1, look.trim, false, false);
          else if (arch === 'modern') glassBalcony(detail, rail, fr, bayW * 0.96, 1.3, yF);
          else if (gallery) {
            const wood = hex(pick(['#6b4a35', '#7a5a43', '#4f6b6a', '#5d4634', '#8a6a4f'], owner.b.id, 9));
            openBalcony(detail, rail, fr, bayW, 1.3, yF, 0.12, wood, 2, wood, left, right);
            // Posts carrying the gallery above.
            box(detail, fr, -bayW / 2 - 0.05, -bayW / 2 + 0.05, 1.18, 1.28, yF, yF + FLOOR - 0.12, wood);
            if (i === run.bays - 1) box(detail, fr, bayW / 2 - 0.05, bayW / 2 + 0.05, 1.18, 1.28, yF, yF + FLOOR - 0.12, wood);
            if (j === levels - 1) box(detail, fr, -bayW / 2, bayW / 2, 0, 1.45, yF + FLOOR - 0.12, yF + FLOOR - 0.04, shade(wood, 0.8));
          } else openBalcony(detail, rail, fr, Math.min(bayW * 0.8, 2.3), 0.95, yF, 0.12, CONCRETE, 0, IRON, false, false);
          continue;
        }
        if (stair || !win.w || opts.tidy) continue;
        const sillY = yF + win.sill * FLOOR, halfW = (win.w * bayW) / 2;
        // Air conditioner beside or under the window.
        if (r < AC_SHARE[arch] && !(balcony && run.loggia)) {
          const x = r2 < 0.5 ? halfW + 0.12 : -halfW - 0.9;
          const y = r2 < 0.7 ? sillY - 0.62 : sillY + 0.1;
          if (x > -bayW / 2 + 0.05 && x + 0.78 < bayW / 2 - 0.05) {
            box(detail, fr, x, x + 0.78, 0.03, 0.31, y, y + 0.52, shade(WHITE, 0.9 + 0.1 * r2));
            // The dark fan opening.
            upright(detail, fr, x + 0.7, 0.315, x + 0.3, 0.315, y + 0.08, y + 0.44, hex('#3a3c3d'));
          }
        } else if (!run.front && r > 0.86 && (arch === 'block' || arch === 'tower' || arch === 'old')) {
          // Laundry on a line under the window.
          const y = sillY - 0.12, reach = 0.42;
          box(detail, fr, -halfW - 0.05, -halfW, 0, reach, y - 0.02, y + 0.02, IRON);
          box(detail, fr, halfW, halfW + 0.05, 0, reach, y - 0.02, y + 0.02, IRON);
          let x = -halfW + 0.05;
          for (let k = 0; x < halfW - 0.2 && k < 6; k++) {
            const w = 0.22 + chance(id, cell + 60000 + k) * 0.4, h = 0.35 + chance(id, cell + 61000 + k) * 0.5;
            const w2 = Math.min(w, halfW - 0.05 - x);
            railQuad(rail, fr, x, reach, x + w2, reach, y - h, y, pick(CLOTHS, id, cell + 62000 + k), 3);
            x += w2 + 0.06 + chance(id, cell + 63000 + k) * 0.15;
          }
        } else if (r > 0.975 && arch !== 'modern' && arch !== 'public') {
          // Satellite dish.
          dish(detail, fr, halfW + 0.35 < bayW / 2 ? halfW + 0.3 : 0, sillY + 0.3, shade(WHITE, 0.85));
        }
      }
      cell += 3;
    }

    // Yellow gas pipe along the wall, with a riser from the ground.
    const piped = arch === 'block' || arch === 'old' || ((arch === 'avenue' || arch === 'tower') && !run.front) || (arch === 'private' && run.front);
    if (piped && run.length > 5 && chance(owner.b.id, 11) < 0.85) {
      const y = base + Math.min(2.55, FLOOR * 0.82);
      for (const e of run.edges) {
        if (e.len < 0.6) continue;
        const fr: Frame = { o: e.a, tx: e.tx, ty: e.ty, nx: e.nx, ny: e.ny };
        const x0 = e === run.edges[0] ? 0.35 : 0, x1 = e === run.edges[run.edges.length - 1] ? e.len - 0.35 : e.len;
        // Round any passage, not across it.
        let x = x0;
        for (const [c0, c1, top] of cutsOf.get(e) ?? []) {
          if (top < y) continue;
          if (c0 > x) box(detail, fr, x, Math.min(c0, x1), 0.05, 0.11, y, y + 0.06, PIPE);
          x = Math.max(x, c1);
        }
        if (x1 > x) box(detail, fr, x, x1, 0.05, 0.11, y, y + 0.06, PIPE);
      }
      const e = run.edges[0];
      const fr: Frame = { o: e.a, tx: e.tx, ty: e.ty, nx: e.nx, ny: e.ny };
      const foot = at(fr, 0.38, 0.08);
      box(detail, fr, 0.35, 0.41, 0.05, 0.11, env.ground(foot[0], foot[1]) + 0.15, y, PIPE, false);
    }
  }
}

function inside(p: Pt, ring: Ring): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// ---------------------------------------------------------------- the facade kit (step 2.2)
/** A thin piece seen from both sides: railing bars (kind 0 iron, 1 stone balusters, 2 wood), cloth (3) or a glass pane (4). u and v are metres. */
export function railQuad(rail: Mesh, f: Frame, x0: number, d0: number, x1: number, d1: number, y0: number, y1: number, color: Rgb, kind: number): void {
  const len = Math.hypot(x1 - x0, d1 - d0), h = y1 - y0;
  upright(rail, f, x0, d0, x1, d1, y0, y1, color, { uv: [[0, 0], [len, 0], [len, h], [0, h]], a: [kind, 0, 0, 0], b: PLAIN.b });
}

/** Slab with an open railing. */
function openBalcony(detail: Mesh, rail: Mesh, f: Frame, w: number, depth: number, yF: number, thick: number, slab: Rgb, kind: number, color: Rgb,
  joinLeft: boolean, joinRight: boolean): void {
  const x0 = -w / 2, x1 = w / 2, h = kind === 1 ? 0.95 : 1.02;
  box(detail, f, x0, x1, 0, depth, yF - thick, yF, slab);
  railQuad(rail, f, x1, depth - 0.04, x0, depth - 0.04, yF, yF + h, color, kind);
  if (!joinLeft) railQuad(rail, f, x0 + 0.02, depth - 0.04, x0 + 0.02, 0, yF, yF + h, color, kind);
  if (!joinRight) railQuad(rail, f, x1 - 0.02, 0, x1 - 0.02, depth - 0.04, yF, yF + h, color, kind);
}

/** Glass-fronted balcony of a new block. */
function glassBalcony(detail: Mesh, rail: Mesh, f: Frame, w: number, depth: number, yF: number): void {
  const x0 = -w / 2, x1 = w / 2, glass: Rgb = hex('#8fa3ab'), slab: Rgb = hex('#d8d6d1');
  upright(detail, f, x1, depth, x0, depth, yF - 0.16, yF, slab);
  upright(detail, f, x0, depth, x0, 0, yF - 0.16, yF, slab);
  upright(detail, f, x1, 0, x1, depth, yF - 0.16, yF, slab);
  level(detail, f, x0, x1, 0, depth, yF - 0.16, false, shade(slab, 0.8));
  railQuad(rail, f, x1, depth - 0.03, x0, depth - 0.03, yF, yF + 1.05, glass, 4);
  railQuad(rail, f, x0 + 0.03, depth, x0 + 0.03, 0, yF, yF + 1.05, glass, 4);
  railQuad(rail, f, x1 - 0.03, 0, x1 - 0.03, depth, yF, yF + 1.05, glass, 4);
}

/**
 * The balcony of a Soviet block. Every flat has dealt with its own: left
 * open, fronted with sheet metal of some colour, or closed in with glazing.
 */
function blockBalcony(detail: Mesh, glaze: Mesh, rail: Mesh, f: Frame, bayW: number, yF: number, r: number, r2: number, look: Look): void {
  const w = Math.min(bayW * 0.94, 3.3), depth = 1.0, x0 = -w / 2, x1 = w / 2;
  upright(detail, f, x1, depth, x0, depth, yF - 0.13, yF, CONCRETE);
  upright(detail, f, x0, depth, x0, 0, yF - 0.13, yF, CONCRETE);
  upright(detail, f, x1, 0, x1, depth, yF - 0.13, yF, CONCRETE);
  level(detail, f, x0, x1, 0, depth, yF - 0.13, false, shade(CONCRETE, 0.8));
  const front = (y0: number, y1: number, color: Rgb, attr?: (len: number) => { uv: [Pt, Pt, Pt, Pt]; a: Bytes4; b: Bytes4 }): void => {
    const mesh = attr ? glaze : detail;
    upright(mesh, f, x1, depth, x0, depth, y0, y1, color, attr?.(w));
    upright(mesh, f, x0, depth, x0, 0, y0, y1, shade(color, 0.93), attr?.(depth));
    upright(mesh, f, x1, 0, x1, depth, y0, y1, shade(color, 0.93), attr?.(depth));
  };
  if (r < 0.52) {
    // Closed in: a solid lower part, then glazing up to a small roof.
    const panel = r2 < 0.4 ? look.wall : pick(PANELS, Math.floor(r * 1e6), 1);
    front(yF, yF + 1.0, panel);
    const seed = Math.floor(r2 * 255);
    front(yF + 1.0, yF + 2.5, WHITE, (len) => {
      const panes = Math.max(1, Math.round(len / 0.72));
      return { uv: [[0, 1], [panes, 1], [panes, 2], [0, 2]], a: [STYLE.glazing + 16 * GROUND.blank, seed, 0, 0], b: [2, bayCode(len / panes), MAT.flat, 0] };
    });
    level(detail, f, x0 - 0.05, x1 + 0.05, 0, depth + 0.08, yF + 2.53, true, shade(CONCRETE, 0.85));
    upright(detail, f, x1 + 0.05, depth + 0.08, x0 - 0.05, depth + 0.08, yF + 2.47, yF + 2.53, shade(CONCRETE, 0.85));
  } else if (r < 0.8) {
    // Open, fronted with painted sheet.
    const panel = pick(PANELS, Math.floor(r * 1e6), 2);
    front(yF + 0.08, yF + 1.0, panel);
    // Seen from inside too.
    upright(detail, f, x0, depth - 0.01, x1, depth - 0.01, yF + 0.08, yF + 1.0, shade(panel, 0.8));
  } else {
    level(detail, f, x0, x1, 0, depth, yF, true, CONCRETE);
    railQuad(rail, f, x1, depth - 0.03, x0, depth - 0.03, yF, yF + 1.0, IRON, 0);
    railQuad(rail, f, x0 + 0.02, depth - 0.03, x0 + 0.02, 0, yF, yF + 1.0, IRON, 0);
    railQuad(rail, f, x1 - 0.02, 0, x1 - 0.02, depth - 0.03, yF, yF + 1.0, IRON, 0);
  }
}

/** A satellite dish: a tilted six-sided plate on a short arm. */
function dish(detail: Mesh, f: Frame, x: number, y: number, color: Rgb): void {
  const r = 0.36, d = 0.42;
  box(detail, f, x - 0.02, x + 0.02, 0, d, y - 0.02, y + 0.02, IRON);
  const c = at(f, x, d);
  const pts: P3[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    // Tilted back to look up at the sky.
    const side = Math.cos(a) * r, up = Math.sin(a) * r;
    const p = at(f, x + side, d + up * 0.45);
    pts.push([p[0], p[1], y + up * 0.9]);
  }
  const centre: P3 = [c[0], c[1], y];
  const facing = game(f.nx, f.ny);
  facing[1] = 0.5;
  for (let k = 0; k < 6; k++) {
    detail.tri(centre, pts[k], pts[(k + 1) % 6], facing, color);
    detail.tri(centre, pts[(k + 1) % 6], pts[k], [-facing[0], -facing[1], -facing[2]], shade(color, 0.7));
  }
}
