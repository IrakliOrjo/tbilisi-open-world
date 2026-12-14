// Phase 3: decides where the things that stand in the streets go. Trees come
// from the map where it has them (single trees and tree rows) and are planted
// by rule everywhere else: along sidewalks, in parks, woods and courtyards.
// Lamps and parked cars follow the streets; benches, bins, drinking fountains
// and bus stops sit where the map has them.
//
// Everything here is placement only: lists of positions. The shapes are made
// in pipeline/lib/furniture.ts (baked into tiles) and src/game/props.ts (trees,
// lamps and cars, drawn as many copies of a few models).
import { pointInRing } from '../../src/shared/geom.ts';
import type { Pt, Ring } from '../../src/shared/geom.ts';
import type { GbArea } from '../../src/shared/greybox.ts';
import { chance } from './archetypes.ts';
import type { FootprintIndex } from './archetypes.ts';
import { COVER, coverAt } from './ground.ts';
import type { Raster } from './ground.ts';
import { islandAt } from './islands.ts';
import type { Island } from './islands.ts';
import type { Osm } from './osm.ts';
import type { Projection } from './projection.ts';
import { eachWay, offsetLine } from './streets.ts';
import type { Street } from './streets.ts';

export const SPECIES = { plane: 0, broadleaf: 1, pine: 2, cypress: 3 } as const;
export interface Tree { x: number; y: number; g: number; h: number; species: number; wood: boolean; seed: number }
/** A lamp post. `h` is the height of the light; under 5 m it is a park lantern. `heading` points the arm, radians clockwise from north. */
export interface Lamp { x: number; y: number; g: number; heading: number; h: number }
export interface Car { x: number; y: number; g: number; heading: number; pitch: number; type: number; color: number }
export interface Furniture {
  /** `island` is the shelter of a bus stop in the middle of an avenue: open to both sides. */
  kind: 'bench' | 'bin' | 'fountain' | 'shelter' | 'island' | 'stop' | 'gate' | 'awning' | 'table' | 'planter' | 'umbrella'
    /** The steel columns people drop rubbish into over an underground container; a folding café table with its chairs; a bed of clipped shrubs; one clipped ball of box; a stone figure on a pedestal; a traffic cone; a paved terrace. */
    | 'wastepoint' | 'bistro' | 'hedge' | 'shrub' | 'statue' | 'cone' | 'paving'
    /** A low wall of stone setts (width long, depth thick, height tall); a lattice girder of red steel on posts (width long, depth and height its section, lift the clear height under it); a model made elsewhere, which the game stands here (`model` its name, height its size, lift how far above the ground). */
    | 'wall' | 'truss' | 'model'
    /** A planting bed between kerb stones (width long, depth deep at its right-hand end and depth2 at its left, color the earth, color2 the kerb). */
    | 'bed'
    /** A bronze bust on a tall plinth of black granite; a seated bronze figure in an armchair on a rough granite block (height the figure's); a painted cube to sit on (color, width its side). */
    | 'bust' | 'monument' | 'cube'
    /** An iron park fence on a low granite base (width long, height the iron's), in bays that follow the ground. */
    | 'fence'
    /** A small football pitch: turf, lines, goals, a ball-stop fence and a low stand along its front (width long, depth broad, height the fence's). */
    | 'pitch';
  x: number; y: number;
  /** Radians clockwise from north: the way the thing faces. */
  heading: number;
  width?: number;
  /** For a gate: how far the paved way in runs. For an awning: how far it reaches out. For a planter: its thickness. */
  depth?: number;
  /** For a bed: its depth at the left-hand end, when it tapers. */
  depth2?: number;
  /** For an awning: its top above the street. For a planter: the box's height. */
  height?: number;
  /** Paint, "#rrggbb": a bench's slats, an awning, a table's chairs, a planter box, an umbrella. */
  color?: string;
  /** A second paint: an awning's stripes, a table's top. */
  color2?: string;
  /** Chairs at a table: 2 or 4. */
  seats?: number;
  /** How many columns a waste point has. */
  count?: number;
  /** How far above the height map the thing stands: 0.15 on a raised sidewalk. */
  lift?: number;
  name?: string;
  /** For a model: its folder under public/props. */
  model?: string;
}
export interface StreetLife { trees: Tree[]; lamps: Lamp[]; cars: Car[]; furniture: Furniture[] }

export interface LifeInput {
  osm: Osm;
  proj: Projection;
  streets: Street[];
  areas: GbArea[];
  footIndex: FootprintIndex;
  /** Bus-stop platforms in the middle of a carriageway. */
  islands: Island[];
  H(x: number, y: number): number;
  cover: Raster;
  /** West, south, east, north of the built area, map metres. */
  extent: [number, number, number, number];
  zebraNodes: Set<number>;
  gates: { x: number; y: number; heading: number; width: number; through: number }[];
}

// ---------------------------------------------------------------- finding what is where
const ROAD = 1, PAVE = 2, PATH = 4, STEPS = 8;
interface Seg { ax: number; ay: number; bx: number; by: number; half: number; kind: number; owner: Street }
export interface Near { gap: number; px: number; py: number; tx: number; ty: number; half: number; owner: Street }

/** Paved surfaces as centre lines with half-widths, on a grid for quick "what is near this point". */
class SurfaceIndex {
  private readonly cell = 32;
  private readonly reach = 8;
  private readonly grid = new Map<string, Seg[]>();

  add(line: Pt[], half: number, kind: number, owner: Street): void {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], pad = half + this.reach;
      const seg: Seg = { ax: a[0], ay: a[1], bx: b[0], by: b[1], half, kind, owner };
      for (let x = Math.floor((Math.min(a[0], b[0]) - pad) / this.cell); x <= Math.floor((Math.max(a[0], b[0]) + pad) / this.cell); x++) {
        for (let y = Math.floor((Math.min(a[1], b[1]) - pad) / this.cell); y <= Math.floor((Math.max(a[1], b[1]) + pad) / this.cell); y++) {
          const k = `${x},${y}`;
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(seg);
        }
      }
    }
  }

  /** The nearest surface of the given kinds, by distance to its edge (negative when standing on it). Looks about 8 m around. */
  nearest(x: number, y: number, kinds: number, skip?: Street): Near | null {
    let best: Near | null = null;
    for (const s of this.grid.get(`${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`) ?? []) {
      if (!(s.kind & kinds) || s.owner === skip) continue;
      const ex = s.bx - s.ax, ey = s.by - s.ay, len2 = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (y - s.ay) * ey) / len2));
      const px = s.ax + ex * t, py = s.ay + ey * t;
      const gap = Math.hypot(x - px, y - py) - s.half;
      if (!best || gap < best.gap) {
        const len = Math.sqrt(len2);
        best = { gap, px, py, tx: ex / len, ty: ey / len, half: s.half, owner: s.owner };
      }
    }
    return best;
  }

  gap(x: number, y: number, kinds: number, skip?: Street): number {
    return this.nearest(x, y, kinds, skip)?.gap ?? Infinity;
  }
}

interface Shape { kind: GbArea['kind']; outer: Ring; holes: Ring[]; x0: number; y0: number; x1: number; y1: number }
class AreaIndex {
  private readonly cell = 64;
  private readonly grid = new Map<string, Shape[]>();
  readonly shapes: Shape[] = [];

  constructor(areas: GbArea[]) {
    const ring = (f: number[]): Ring => {
      const r: Ring = [];
      for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]);
      return r;
    };
    for (const a of areas) {
      const outer = ring(a.outer);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const shape: Shape = { kind: a.kind, outer, holes: (a.holes ?? []).map(ring), x0, y0, x1, y1 };
      this.shapes.push(shape);
      for (let x = Math.floor(x0 / this.cell); x <= Math.floor(x1 / this.cell); x++) {
        for (let y = Math.floor(y0 / this.cell); y <= Math.floor(y1 / this.cell); y++) {
          const k = `${x},${y}`;
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(shape);
        }
      }
    }
  }

  /** True when the point lies in an area of one of the kinds. */
  has(x: number, y: number, kinds: Set<GbArea['kind']>): boolean {
    for (const s of this.grid.get(`${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`) ?? []) {
      if (!kinds.has(s.kind) || x < s.x0 || x > s.x1 || y < s.y0 || y > s.y1) continue;
      if (pointInRing([x, y], s.outer) && !s.holes.some((h) => pointInRing([x, y], h))) return true;
    }
    return false;
  }
}

/** Points kept apart: refuses a point closer than `min` to one already taken. */
export class Spacing {
  private readonly grid = new Map<string, Pt[]>();
  private readonly cell: number;
  constructor(cell = 8) { this.cell = cell; }
  near(x: number, y: number, min: number): boolean {
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (const p of this.grid.get(`${i},${j}`) ?? []) if (Math.hypot(p[0] - x, p[1] - y) < min) return true;
      }
    }
    return false;
  }
  add(x: number, y: number): void {
    const k = `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
    let list = this.grid.get(k);
    if (!list) this.grid.set(k, (list = []));
    list.push([x, y]);
  }
}

/** A repeatable 0…1 number for a pair of whole numbers and a purpose. */
const rnd = (a: number, b: number, salt: number): number => chance((Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) | 0, salt);
/** Radians clockwise from north of a map direction. */
const headingOf = (dx: number, dy: number): number => Math.atan2(dx, dy);

/** Walks a line: the point and direction at a distance from its start. */
export function lineAt(pts: Pt[], arc: number[], d: number): { x: number; y: number; tx: number; ty: number } {
  let i = 1;
  while (i < pts.length - 1 && arc[i] < d) i++;
  const a = pts[i - 1], b = pts[i], len = arc[i] - arc[i - 1] || 1;
  const t = Math.max(0, Math.min(1, (d - arc[i - 1]) / len));
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, tx: (b[0] - a[0]) / len, ty: (b[1] - a[1]) / len };
}
export function arcOf(pts: Pt[]): number[] {
  const arc = [0];
  for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return arc;
}

const AVENUES = new Set(['primary', 'secondary', 'tertiary', 'trunk']);
const LOCAL = new Set(['residential', 'unclassified', 'living_street']);

/**
 * The sides of a street (1 left, -1 right of the way it is drawn) where cars park at the kerb.
 * Traffic lanes (lib/nav.ts) are laid out in what is left of the carriageway.
 */
export function kerbParking(s: Street): number[] {
  const width = s.halfL + s.halfR;
  let sides: number[] = [];
  // Where the map lists the lanes one by one (arrows before a junction, more lanes one way than the other) they fill the street from kerb to kerb.
  if (eachWay(s) || Object.keys(s.tags).some((k) => k.startsWith('turn:lanes'))) return [];
  if (LOCAL.has(s.cls) || s.cls === 'tertiary') sides = width >= 7.6 ? [1, -1] : width >= 5.5 ? [-1] : [];
  else if (s.cls === 'secondary') sides = width >= 11 ? [1, -1] : [];
  return s.dual !== undefined ? sides.filter((side) => side < 0) : sides;
}

export function placeStreetLife(o: LifeInput): StreetLife {
  const { osm, proj, streets, H, footIndex } = o;
  const [X0, Y0, X1, Y1] = o.extent;
  /** True in the way in through a gate, which is kept clear. */
  const inGate = (x: number, y: number): boolean => o.gates.some((g) => {
    const a = (g.heading * Math.PI) / 180, dx = x - g.x, dy = y - g.y;
    const along = dx * Math.sin(a) + dy * Math.cos(a), across = dx * Math.cos(a) - dy * Math.sin(a);
    return along > -9 && along < g.through + 3 && Math.abs(across) < g.width / 2 + 2.5;
  });
  const inside = (x: number, y: number): boolean => x > X0 + 2 && x < X1 - 2 && y > Y0 + 2 && y < Y1 - 2 && !inGate(x, y);

  const surfaces = new SurfaceIndex();
  for (const s of streets) {
    if (s.kind === 'drive') {
      const mid = (s.halfL - s.halfR) / 2;
      surfaces.add(offsetLine(s.pts, mid), (s.halfL + s.halfR) / 2, ROAD, s);
      if (s.paveL > s.halfL + 0.01 || s.paveR > s.halfR + 0.01) surfaces.add(offsetLine(s.pts, (s.paveL - s.paveR) / 2), (s.paveL + s.paveR) / 2, PAVE, s);
    } else if (s.kind === 'sidewalk') surfaces.add(s.pts, s.halfL, PAVE, s);
    else if (s.kind === 'steps') surfaces.add(s.pts, Math.max(s.halfL, 1.2), STEPS, s);
    else surfaces.add(s.pts, s.halfL, PATH, s);
  }
  const areas = new AreaIndex(o.areas);
  const PARK = new Set<GbArea['kind']>(['park', 'cemetery']);
  const NO_TREES = new Set<GbArea['kind']>(['pitch', 'play', 'parking', 'plaza', 'water', 'construction']);

  /** True when a building stands within `r` metres of the point. */
  const built = (x: number, y: number, r: number): boolean => {
    if (footIndex.at([x, y])) return true;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      if (footIndex.at([x + Math.cos(a) * r, y + Math.sin(a) * r])) return true;
    }
    return false;
  };

  // Where each street meets others, as distances along it. Two streets meeting end to end are one street carrying on.
  const drives = streets.filter((s) => s.kind === 'drive');
  const nodeUse = new Map<number, { s: Street; i: number }[]>();
  for (const s of drives) {
    s.nodeIds.forEach((id, i) => {
      let list = nodeUse.get(id);
      if (!list) nodeUse.set(id, (list = []));
      list.push({ s, i });
    });
  }
  const junctions = (s: Street, arc: number[]): { at: number; half: number; zebra: boolean }[] => {
    const out: { at: number; half: number; zebra: boolean }[] = [];
    s.nodeIds.forEach((id, i) => {
      if (o.zebraNodes.has(id)) out.push({ at: arc[i], half: 0, zebra: true });
      const others = (nodeUse.get(id) ?? []).filter((u) => u.s !== s);
      if (!others.length) return;
      const end = i === 0 || i === s.pts.length - 1;
      if (end && others.length === 1 && (others[0].i === 0 || others[0].i === others[0].s.pts.length - 1)) return;
      out.push({ at: arc[i], half: Math.max(...others.map((u) => Math.max(u.s.halfL, u.s.halfR))), zebra: false });
    });
    return out;
  };
  const blocked = (js: { at: number; half: number; zebra: boolean }[], d: number, margin: number, zebraMargin: number): boolean =>
    js.some((j) => Math.abs(j.at - d) < (j.zebra ? zebraMargin : j.half + margin));

  const trees: Tree[] = [], lamps: Lamp[] = [], cars: Car[] = [], furniture: Furniture[] = [];
  const treeSpots = new Spacing(), lampSpots = new Spacing(), carSpots = new Spacing(), stopSpots = new Spacing(16);
  const addTree = (x: number, y: number, species: number, h: number, wood: boolean, seed: number): void => {
    trees.push({ x, y, g: H(x, y), h, species, wood, seed: Math.floor(seed * 1000) % 1000 });
    treeSpots.add(x, y);
  };

  // ---------------------------------------------------------------- bus stops (their place decides where cars may not park)
  for (const n of osm.nodes.values()) {
    if (n.tags?.highway !== 'bus_stop') continue;
    const [x, y] = proj.toLocal(n.lon, n.lat);
    if (!inside(x, y)) continue;
    // A stop on an island in the middle of the avenue: its shelter stands on the island, open to the buses on both sides.
    const mid = islandAt(o.islands, x, y);
    if (mid) {
      if (stopSpots.near(mid.x, mid.y, 12)) continue;
      stopSpots.add(mid.x, mid.y);
      const { a, b } = mid.island;
      furniture.push({ kind: 'island', x: mid.x, y: mid.y, heading: headingOf(b[1] - a[1], -(b[0] - a[0])), name: n.tags.name });
      continue;
    }
    const road = surfaces.nearest(x, y, ROAD);
    if (!road || stopSpots.near(x, y, 12)) continue;
    let ax = x - road.px, ay = y - road.py;
    const len = Math.hypot(ax, ay);
    if (len < 0.3) { ax = -road.ty; ay = road.tx; } else { ax /= len; ay /= len; }
    stopSpots.add(x, y);
    const facing = headingOf(-ax, -ay);
    const sx = road.px + ax * (road.half + 1.75), sy = road.py + ay * (road.half + 1.75);
    // A shelter where the sidewalk has room for one, a pole with a sign otherwise.
    if (!built(sx, sy, 1.6) && surfaces.gap(sx, sy, ROAD) > 0.9) furniture.push({ kind: 'shelter', x: sx, y: sy, heading: facing, name: n.tags.name });
    else {
      const px = road.px + ax * (road.half + 0.55), py = road.py + ay * (road.half + 0.55);
      if (!footIndex.at([px, py])) furniture.push({ kind: 'stop', x: px, y: py, heading: facing });
    }
  }

  // ---------------------------------------------------------------- lamps (step 3.2)
  for (const s of drives) {
    const avenue = AVENUES.has(s.cls);
    if (s.bridge || (!avenue && !LOCAL.has(s.cls))) continue;
    const arc = arcOf(s.pts), total = arc[arc.length - 1], js = junctions(s, arc);
    const spacing = avenue ? 30 : 34;
    // On one half of a divided road the left side is the middle of the road: nothing stands there.
    const sides = (avenue ? [1, -1] : [chance(s.id, 21) < 0.5 ? 1 : -1]).filter((side) => side < 0 || s.dual === undefined);
    for (const side of sides) {
      // side 1 is the left of the direction the line was drawn in.
      const half = side > 0 ? s.halfL : s.halfR, pave = side > 0 ? s.paveL : s.paveR;
      const out = half + (pave - half >= 0.9 ? 0.5 : 0.4);
      for (let d = (side > 0 ? 0.25 : 0.75) * spacing; d < total - 3; d += spacing) {
        if (blocked(js, d, 2.5, 0)) continue;
        const p = lineAt(s.pts, arc, d);
        const x = p.x - p.ty * side * out, y = p.y + p.tx * side * out;
        if (!inside(x, y) || footIndex.at([x, y]) || surfaces.gap(x, y, ROAD, s) < 0.3 || lampSpots.near(x, y, 9)) continue;
        lamps.push({ x, y, g: H(x, y), heading: headingOf(p.ty * side, -p.tx * side), h: avenue ? 9 : 7.5 });
        lampSpots.add(x, y);
      }
    }
  }
  // Lanterns along the paved paths of parks.
  for (const s of streets) {
    if (s.kind !== 'foot' || s.dirt) continue;
    const arc = arcOf(s.pts), total = arc[arc.length - 1];
    if (total < 20) continue;
    const side = chance(s.id, 22) < 0.5 ? 1 : -1;
    for (let d = 8; d < total - 4; d += 26) {
      const p = lineAt(s.pts, arc, d);
      const x = p.x - p.ty * side * (s.halfL + 0.5), y = p.y + p.tx * side * (s.halfL + 0.5);
      if (!inside(x, y) || !areas.has(x, y, PARK) || built(x, y, 1) || surfaces.gap(x, y, ROAD | PATH | STEPS) < 0.25 || lampSpots.near(x, y, 14)) continue;
      lamps.push({ x, y, g: H(x, y), heading: headingOf(p.ty * side, -p.tx * side), h: 4 });
      lampSpots.add(x, y);
    }
  }

  // ---------------------------------------------------------------- trees (steps 3.1 and 3.5)
  const heightOf = (species: number, r: number, big = false): number =>
    species === SPECIES.plane ? (big ? 15 : 11) + r * 5 : species === SPECIES.broadleaf ? 6 + r * 5.5 : species === SPECIES.pine ? 9 + r * 8 : 9 + r * 7;
  // Trees the map has, one by one.
  for (const n of osm.nodes.values()) {
    const t = n.tags;
    if (t?.natural !== 'tree') continue;
    const [x, y] = proj.toLocal(n.lon, n.lat);
    if (!inside(x, y) || footIndex.at([x, y])) continue;
    const kind = `${t.genus ?? ''} ${t.species ?? ''}`.toLowerCase();
    const r = chance(n.id, 31);
    const species = /populus|cupressus/.test(kind) ? SPECIES.cypress : t.leaf_type === 'needleleaved' || /pinus|picea|cedrus|larix/.test(kind) ? SPECIES.pine
      : /platanus/.test(kind) ? SPECIES.plane : r < 0.4 ? SPECIES.plane : SPECIES.broadleaf;
    addTree(x, y, species, heightOf(species, chance(n.id, 32)), false, chance(n.id, 33));
  }
  // Mapped rows of trees.
  for (const w of osm.ways.values()) {
    if (w.tags?.natural !== 'tree_row') continue;
    const pts = osm.line(w);
    if (pts.length < 2) continue;
    const arc = arcOf(pts), total = arc[arc.length - 1];
    const needle = w.tags.leaf_type === 'needleleaved';
    const species = needle ? (chance(w.id, 34) < 0.5 ? SPECIES.cypress : SPECIES.pine) : chance(w.id, 34) < 0.7 ? SPECIES.plane : SPECIES.broadleaf;
    const step = species === SPECIES.cypress ? 5 : 8;
    let i = 0;
    for (let d = Math.min(2, total / 2); d <= total; d += step, i++) {
      const p = lineAt(pts, arc, d);
      if (!inside(p.x, p.y) || built(p.x, p.y, 0.8) || surfaces.gap(p.x, p.y, ROAD) < 0.4 || treeSpots.near(p.x, p.y, 4) || lampSpots.near(p.x, p.y, 2.5)) continue;
      addTree(p.x, p.y, species, heightOf(species, 0.35 + 0.5 * chance(w.id, 40 + i), true), false, chance(w.id, 200 + i));
    }
  }
  // Along the sidewalks: plane trees on the avenues, a mix on the side streets.
  for (const s of drives) {
    const avenue = AVENUES.has(s.cls);
    // A row asked for in the corrections file is planted whatever the street, unbroken and of the one kind.
    const asked = s.trees === 'plane' ? SPECIES.plane : s.trees === 'broadleaf' ? SPECIES.broadleaf : undefined;
    if (s.trees === 'none' || s.bridge) continue;
    if (asked === undefined && (!avenue && !LOCAL.has(s.cls))) continue;
    if (asked === undefined && !avenue && chance(s.id, 35) > 0.75) continue;
    const arc = arcOf(s.pts), total = arc[arc.length - 1], js = junctions(s, arc);
    const species = asked ?? (avenue || chance(s.id, 36) < 0.55 ? SPECIES.plane : SPECIES.broadleaf);
    for (const side of [1, -1]) {
      const half = side > 0 ? s.halfL : s.halfR, pave = side > 0 ? s.paveL : s.paveR;
      if (pave - half < 1.7) continue;
      const out = half + Math.min(0.9, (pave - half) * 0.35);
      const spacing = asked !== undefined ? 8.5 : avenue ? 9.5 : 10.5;
      let i = 0;
      for (let d = 5 + (side > 0 ? 0 : spacing / 2); d < total - 4; d += spacing, i++) {
        const jitter = (chance(s.id, 300 + i * 2 + side) - 0.5) * 2.4;
        if (blocked(js, d + jitter, 3.5, 2.5) || chance(s.id, 500 + i * 2 + side) > (asked !== undefined ? 0.97 : avenue ? 0.9 : 0.8)) continue;
        const p = lineAt(s.pts, arc, d + jitter);
        const x = p.x - p.ty * side * out, y = p.y + p.tx * side * out;
        if (!inside(x, y) || built(x, y, 0.9) || surfaces.gap(x, y, ROAD, s) < 0.5 || treeSpots.near(x, y, 5.5) || lampSpots.near(x, y, 3)) continue;
        addTree(x, y, species, heightOf(species, chance(s.id, 700 + i * 2 + side), avenue || asked === SPECIES.plane), false, chance(s.id, 900 + i * 2 + side));
      }
    }
  }
  // Everywhere else: woods, parks, rough hillsides and courtyards, on a loose grid.
  const GRID = 6;
  for (let j = Math.ceil(Y0 / GRID); j * GRID < Y1; j++) {
    for (let i = Math.ceil(X0 / GRID); i * GRID < X1; i++) {
      const x = (i + 0.1 + 0.8 * rnd(i, j, 1)) * GRID, y = (j + 0.1 + 0.8 * rnd(i, j, 2)) * GRID;
      if (!inside(x, y)) continue;
      const c = coverAt(o.cover, x, y), roll = rnd(i, j, 3);
      // Stands of one kind of tree, about 70 m across.
      const stand = rnd(Math.floor(x / 70), Math.floor(y / 70), 4);
      const mix = rnd(i, j, 5);
      let species: number, wood = false;
      if (c === COVER.wood) {
        if (roll > 0.72) continue;
        wood = true;
        species = (stand < 0.6 ? mix < 0.85 : mix < 0.25) ? SPECIES.pine : SPECIES.broadleaf;
      } else if (c === COVER.grass) {
        if (areas.has(x, y, PARK)) {
          if (roll > 0.3) continue;
          species = mix < 0.3 ? SPECIES.plane : mix < 0.6 ? SPECIES.broadleaf : mix < 0.9 ? SPECIES.pine : SPECIES.cypress;
        } else {
          if (roll > 0.07) continue;
          species = mix < 0.55 ? SPECIES.broadleaf : mix < 0.85 ? SPECIES.pine : SPECIES.cypress;
        }
      } else if (c === COVER.bare) {
        if (roll > 0.12) continue;
        species = mix < 0.5 ? SPECIES.broadleaf : mix < 0.7 ? SPECIES.plane : mix < 0.85 ? SPECIES.cypress : SPECIES.pine;
      } else continue;
      if (areas.has(x, y, NO_TREES)) continue;
      if (surfaces.gap(x, y, ROAD | PAVE | PATH | STEPS) < (wood ? 1 : 1.6) || built(x, y, wood ? 2 : 3) || treeSpots.near(x, y, wood ? 3 : 5) || lampSpots.near(x, y, 2.5)) continue;
      addTree(x, y, species, heightOf(species, rnd(i, j, 6)), wood, rnd(i, j, 7));
    }
  }

  // ---------------------------------------------------------------- benches, bins, drinking fountains (step 3.2)
  for (const n of osm.nodes.values()) {
    const t = n.tags;
    if (!t || (t.amenity !== 'bench' && t.amenity !== 'waste_basket' && t.amenity !== 'drinking_water')) continue;
    let [x, y] = proj.toLocal(n.lon, n.lat);
    if (!inside(x, y)) continue;
    const near = surfaces.nearest(x, y, ROAD | PAVE | PATH);
    let heading = chance(n.id, 51) * Math.PI * 2;
    if (near) {
      let ax = x - near.px, ay = y - near.py;
      const len = Math.hypot(ax, ay);
      if (len < 0.2) { const side = chance(n.id, 52) < 0.5 ? 1 : -1; ax = -near.ty * side; ay = near.tx * side; } else { ax /= len; ay /= len; }
      // Things mapped on a path stand at its edge and face it.
      if (near.gap < 0.45 && near.owner.kind !== 'drive') { x = near.px + ax * (near.half + 0.5); y = near.py + ay * (near.half + 0.5); }
      heading = headingOf(-ax, -ay);
    }
    if (footIndex.at([x, y]) || surfaces.gap(x, y, ROAD) < 0.4) continue;
    if (t.amenity === 'bench') {
      furniture.push({ kind: 'bench', x, y, heading });
      // A bin beside some benches.
      if (chance(n.id, 53) < 0.3) furniture.push({ kind: 'bin', x: x + Math.cos(heading) * 1.35, y: y - Math.sin(heading) * 1.35, heading });
    } else furniture.push({ kind: t.amenity === 'waste_basket' ? 'bin' : 'fountain', x, y, heading });
  }
  for (const f of [...furniture]) {
    if (f.kind === 'shelter') furniture.push({ kind: 'bin', x: f.x + Math.cos(f.heading) * 2.6, y: f.y - Math.sin(f.heading) * 2.6, heading: f.heading });
  }
  // Underground rubbish containers: a row of steel columns on the sidewalk, just inside the kerb, facing the people walking past.
  for (const n of osm.nodes.values()) {
    const t = n.tags;
    if (!t || t.amenity !== 'waste_disposal' || t.location !== 'underground') continue;
    let [x, y] = proj.toLocal(n.lon, n.lat);
    if (!inside(x, y)) continue;
    const road = surfaces.nearest(x, y, ROAD);
    if (!road || road.gap > 8) continue;
    let ax = x - road.px, ay = y - road.py;
    const len = Math.hypot(ax, ay);
    if (len < 0.3) { ax = -road.ty; ay = road.tx; } else { ax /= len; ay /= len; }
    // The map often puts them on the edge of the carriageway: they stand 0.7 m in from the kerb.
    const out = Math.max(road.half + 0.7, Math.min(len, road.half + 1.6));
    x = road.px + ax * out;
    y = road.py + ay * out;
    // The row is 5 m long: it slides along the kerb to the nearest gap between the street's trees and lamp posts.
    const clear = (px: number, py: number): boolean => !trees.some((t) => Math.hypot(t.x - px, t.y - py) < 3.4) && !lamps.some((l) => Math.hypot(l.x - px, l.y - py) < 3);
    for (let k = 0; k <= 16 && !clear(x, y); k++) {
      const step = Math.ceil(k / 2) * 0.5 * (k % 2 ? 1 : -1);
      const px = road.px + ax * out - ay * step, py = road.py + ay * out + ax * step;
      if (clear(px, py)) { x = px; y = py; }
    }
    if (footIndex.at([x, y]) || surfaces.gap(x, y, ROAD) < 0.4) continue;
    furniture.push({ kind: 'wastepoint', x, y, heading: headingOf(ax, ay), count: 5, lift: surfaces.gap(x, y, PAVE) <= 0 ? 0.15 : 0 });
  }
  for (const g of o.gates) furniture.push({ kind: 'gate', x: g.x, y: g.y, heading: (g.heading * Math.PI) / 180, width: g.width, depth: g.through });

  // ---------------------------------------------------------------- parked cars (step 3.3)
  const SLOT = 5.5;
  const addCar = (x: number, y: number, tx: number, ty: number, id: number, salt: number): boolean => {
    if (!inside(x, y) || carSpots.near(x, y, 2.2)) return false;
    const g = H(x, y), front = H(x + tx * 1.4, y + ty * 1.4), back = H(x - tx * 1.4, y - ty * 1.4);
    const pitch = Math.atan2(front - back, 2.8);
    if (Math.abs(pitch) > 0.2) return false;
    const r = chance(id, salt), k = chance(id, salt + 1);
    // Mostly white, silver, grey and black, the way the streets look.
    const color = k < 0.24 ? 0 : k < 0.44 ? 1 : k < 0.6 ? 2 : k < 0.76 ? 3 : k < 0.84 ? 4 : k < 0.9 ? 5 : k < 0.95 ? 6 : k < 0.98 ? 7 : 8;
    cars.push({ x, y, g: Math.max(g, (front + back) / 2), heading: headingOf(tx, ty), pitch, type: r < 0.5 ? 0 : r < 0.82 ? 1 : 2, color });
    carSpots.add(x, y);
    return true;
  };
  for (const s of drives) {
    if (s.bridge) continue;
    const arc = arcOf(s.pts), total = arc[arc.length - 1];
    if (total < 14) continue;
    const js = junctions(s, arc);
    const yard = s.cls === 'service';
    let sides = kerbParking(s);
    if (yard) sides = (chance(s.id, 61) < 0.6 ? [chance(s.id, 62) < 0.5 ? 1 : -1] : []).filter((side) => side < 0 || s.dual === undefined);
    for (const side of sides) {
      const half = side > 0 ? s.halfL : s.halfR;
      // At the kerb on a street; beside the lane in a yard.
      const out = yard ? half + 1.25 : half - 1.08;
      const fill = yard ? 0.4 : AVENUES.has(s.cls) ? 0.78 : 0.7;
      for (let d = 4, i = 0; d < total - 4; d += SLOT, i++) {
        // Stretches of kerb fill up and empty together.
        const stretch = chance(s.id, 70 + side + Math.floor(i / 6) * 2);
        if (chance(s.id, 100 + i * 2 + side) > fill * (0.55 + 0.9 * stretch) || blocked(js, d, yard ? 4.5 : 6.5, 4)) continue;
        const p = lineAt(s.pts, arc, d);
        const x = p.x - p.ty * side * out, y = p.y + p.tx * side * out;
        if (stopSpots.near(x, y, 13)) continue;
        if (yard && (built(x, y, 1.5) || surfaces.gap(x, y, ROAD | PATH | STEPS) < 0.25 || treeSpots.near(x, y, 1.6))) continue;
        if (!yard && surfaces.gap(x, y, ROAD, s) < 1.6) continue;
        // Cars on the left of a two-way street face the other way.
        const flip = side > 0 && !s.oneway ? -1 : 1;
        addCar(x, y, p.tx * flip, p.ty * flip, s.id, 2000 + i * 4 + side);
      }
    }
  }
  // Car parks: rows of cars across the short side.
  let lot = 0;
  for (const shape of areas.shapes) {
    if (shape.kind !== 'parking') continue;
    lot++;
    // The longest edge sets the direction of the rows.
    let ux = 1, uy = 0, longest = 0;
    for (let i = 0; i < shape.outer.length; i++) {
      const a = shape.outer[i], b = shape.outer[(i + 1) % shape.outer.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > longest) { longest = len; ux = (b[0] - a[0]) / len; uy = (b[1] - a[1]) / len; }
    }
    const vx = -uy, vy = ux;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of shape.outer) {
      const u = x * ux + y * uy, v = x * vx + y * vy;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const inLot = (x: number, y: number): boolean => pointInRing([x, y], shape.outer) && !shape.holes.some((h) => pointInRing([x, y], h));
    let row = 0;
    for (let v = v0 + 2.8; v < v1 - 2.6; v += 8.4, row++) {
      let i = 0;
      for (let u = u0 + 1.6; u < u1 - 1.4; u += 2.7, i++) {
        if (chance(lot, 3000 + row * 97 + i) > 0.62) continue;
        const x = u * ux + v * vx, y = u * uy + v * vy;
        const corners: Pt[] = [[x + vx * 2.3 + ux * 1, y + vy * 2.3 + uy * 1], [x + vx * 2.3 - ux * 1, y + vy * 2.3 - uy * 1], [x - vx * 2.3 + ux * 1, y - vy * 2.3 + uy * 1], [x - vx * 2.3 - ux * 1, y - vy * 2.3 - uy * 1]];
        if (!corners.every((c) => inLot(c[0], c[1])) || built(x, y, 2.3) || surfaces.gap(x, y, ROAD | PATH) < 1.2 || treeSpots.near(x, y, 1.8)) continue;
        const flip = row % 2 ? 1 : -1;
        addCar(x, y, vx * flip, vy * flip, lot, 5000 + row * 211 + i * 2);
      }
    }
  }
  return { trees, lamps, cars, furniture };
}
