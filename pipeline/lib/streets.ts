// Step 1.1: the street model. Reads every highway from the map, decides how
// wide its carriageway and sidewalks are, and solves a smooth height profile
// along the whole network.
import { existsSync, readFileSync } from 'node:fs';
import type { Pt } from '../../src/shared/geom.ts';
import type { Osm, Tags } from './osm.ts';

export type StreetKind = 'drive' | 'foot' | 'steps' | 'sidewalk';

export interface Street {
  id: number;
  kind: StreetKind;
  /** OSM highway value. */
  cls: string;
  tags: Tags;
  name?: string;
  nameEn?: string;
  nodeIds: number[];
  pts: Pt[];
  lanes: number;
  lanesKnown: boolean;
  oneway: boolean;
  bridge: boolean;
  /** Carriageway edge, metres left and right of the mapped line (left = left of travel direction). */
  halfL: number;
  halfR: number;
  /** Outer edge of the paved strip (sidewalk included). Equal to half when there is no sidewalk. */
  paveL: number;
  paveR: number;
  /** Distance to the opposite carriageway when the two were merged into one surface. */
  dual?: number;
  /** Unpaved path. */
  dirt: boolean;
  /** A carriageway of stone setts or cobbles instead of asphalt. */
  setts?: boolean;
  /** A footbridge drawn as a plain timber one (see StreetOverride.deck). */
  timber?: boolean;
  /** A bridge standing on one stone arch (see StreetOverride.deck). */
  arch?: boolean;
  /** Where the width came from, for the report. */
  widthSource: 'override' | 'sidewalk lines' | 'lanes' | 'width tag' | 'class default';
  /** Street trees asked for in the corrections file (see StreetOverride.trees). */
  trees?: string;
  /** A bridge that stays where it is while the road under it is dug down to make room (see StreetOverride.under). */
  sinkUnder?: boolean;
  /** Nobody walks along it (see StreetOverride.walk). */
  noWalk?: boolean;
  /** No traffic drives along it (see StreetOverride.cars). */
  noCars?: boolean;
  noTurnTo?: number[];
  /** Densified line with solved heights. */
  line: Pt[];
  z: number[];
  /** How far each point was moved up or down from the lie of the land to leave room between a bridge and the road under it. */
  lift?: number[];
}

export interface StreetOverride {
  lanes?: number;
  /** Carriageway half-width, metres. */
  half?: number;
  halfL?: number;
  halfR?: number;
  /** Sidewalk width, metres (0 = none). */
  sidewalk?: number;
  sidewalkL?: number;
  sidewalkR?: number;
  /** Trees along both sidewalks: "plane" or "broadleaf" for an unbroken row of that kind, "none" for no trees. */
  trees?: string;
  /** For a bridge: "sink" digs the road under it down to make room, where the bridge itself would otherwise be raised. */
  under?: string;
  /** For a bridge: "arch" carries it on one stone arch over the road below, where it would otherwise be a slab on piers. "timber" draws a footbridge (one with a `profile`) as planks between railings. */
  deck?: string;
  /** What a carriageway is paved with, where the map has it wrong or leaves it out: "setts" or "asphalt". */
  surface?: string;
  /** False keeps people on foot off a yard lane they would otherwise walk down the middle of (a garage ramp, a private drive), or off a path or a stair. */
  walk?: boolean;
  /** false: no traffic drives along it, though it is a street on the map. */
  cars?: boolean;
  /** Streets (way ids) nobody turns into out of this one, besides the turns the map forbids. */
  noTurnTo?: number[];
  /** The arrows on the lanes at the far end of a one-way street, as the map's turn:lanes writes them, left lane first: "left|through|through". */
  turn?: string;
  /**
   * For a footbridge, or a stair up to one: the height of its deck along it, as [metres from its first point, metres above
   * the sea], null for the ground there. A footbridge is built only where this is given.
   */
  profile?: [number, number | null][];
}
interface OverrideFile { byName?: Record<string, StreetOverride>; byWay?: Record<string, StreetOverride> }

export const LANE_WIDTH = 3.25;
/** The map's words for a carriageway of stones. */
const SETT_SURFACES = new Set(['sett', 'cobblestone', 'unhewn_cobblestone']);

/**
 * The lanes each way on a two-way street, [the way it is drawn, coming back],
 * where the map says and they are not simply half and half: an avenue that
 * widens to four lanes before its lights, with two left for coming back.
 */
export function eachWay(s: Street): [number, number] | null {
  if (s.oneway || s.lanes < 3) return null;
  const t = s.tags;
  const count = (dir: string): number | undefined => {
    const n = Number(t[`lanes:${dir}`]);
    if (t[`lanes:${dir}`] && Number.isFinite(n)) return n;
    return [t[`turn:lanes:${dir}`], t[`bus:lanes:${dir}`], t[`psv:lanes:${dir}`]].find((v) => v?.includes('|'))?.split('|').length;
  };
  let f = count('forward'), b = count('backward');
  if (f === undefined && b === undefined) return null;
  f ??= s.lanes - b!;
  b ??= s.lanes - f;
  return f >= 1 && b >= 1 && f + b === s.lanes && f !== b ? [f, b] : null;
}
const DRIVE = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link',
]);
const FOOT = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'track', 'bridleway']);
/** Total carriageway width when the map gives no lane count: [two-way, one-way]. */
const DEFAULT_WIDTH: Record<string, [number, number]> = {
  motorway: [14, 7.5], trunk: [14, 7.5], primary: [13, 7], secondary: [11, 7], tertiary: [8, 6.5],
  unclassified: [6, 5], residential: [6, 5], living_street: [4.5, 4], service: [3.6, 3.4],
  motorway_link: [6, 5.5], trunk_link: [6, 5.5], primary_link: [6, 5], secondary_link: [6, 5], tertiary_link: [6, 5],
};
/** Sidewalk width used when a street has none mapped beside it. */
const DEFAULT_SIDEWALK: Record<string, number> = { primary: 3, secondary: 3, tertiary: 2.5, residential: 1.8, unclassified: 1.5 };
const FOOT_WIDTH: Record<string, number> = { footway: 2, path: 1.4, pedestrian: 4, cycleway: 2, track: 2.6, bridleway: 1.5, steps: 2 };
const DIRT_SURFACES = new Set(['ground', 'dirt', 'unpaved', 'earth', 'grass', 'gravel', 'fine_gravel', 'compacted', 'sand', 'mud', 'rock', 'pebblestone', 'woodchips']);
const SKIP = new Set(['proposed', 'construction', 'platform', 'bus_stop', 'elevator', 'corridor', 'razed', 'abandoned', 'ladder', 'rest_area', 'services', 'via_ferrata']);

const num = (v: string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const m = /-?\d+(\.\d+)?/.exec(v.replace(',', '.'));
  return m ? Number(m[0]) : undefined;
};
const yes = (v: string | undefined): boolean => v !== undefined && v !== 'no';

/** Grid of line segments for ray queries. */
class SegmentIndex {
  private cell = 40;
  private grid = new Map<string, [number, number, number, number, number][]>();
  add(pts: Pt[], owner: number): void {
    for (let i = 1; i < pts.length; i++) {
      const s: [number, number, number, number, number] = [pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], owner];
      const i0 = Math.floor(Math.min(s[0], s[2]) / this.cell), i1 = Math.floor(Math.max(s[0], s[2]) / this.cell);
      const j0 = Math.floor(Math.min(s[1], s[3]) / this.cell), j1 = Math.floor(Math.max(s[1], s[3]) / this.cell);
      for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) {
        const k = `${a},${b}`;
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(s);
      }
    }
  }
  /** Distance along a ray to the nearest accepted segment, or NaN. Also returns the hit segment's direction. */
  ray(px: number, py: number, dx: number, dy: number, max: number, accept: (owner: number, sx: number, sy: number) => boolean): number {
    let best = Infinity;
    const ex0 = px + dx * max, ey0 = py + dy * max;
    const i0 = Math.floor(Math.min(px, ex0) / this.cell), i1 = Math.floor(Math.max(px, ex0) / this.cell);
    const j0 = Math.floor(Math.min(py, ey0) / this.cell), j1 = Math.floor(Math.max(py, ey0) / this.cell);
    for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) {
      for (const [ax, ay, bx, by, owner] of this.grid.get(`${a},${b}`) ?? []) {
        const ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((ax - px) * ey - (ay - py) * ex) / den, u = ((ax - px) * dy - (ay - py) * dx) / den;
        if (t > 0.5 && t < best && u >= 0 && u <= 1 && accept(owner, ex, ey)) best = t;
      }
    }
    return best <= max ? best : NaN;
  }
}

const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

export function loadStreets(osm: Osm, overridesPath: string): Street[] {
  const overrides: OverrideFile = existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, 'utf8')) : {};
  const streets: Street[] = [];

  for (const way of osm.ways.values()) {
    const t = way.tags;
    if (!t?.highway || SKIP.has(t.highway) || yes(t.area)) continue;
    const passage = t.tunnel === 'building_passage' || t.covered === 'yes' || t.tunnel === 'covered';
    if (yes(t.tunnel) && !passage) continue; // real tunnels and underpasses are not built yet
    if (t.indoor === 'yes' || t.location === 'underground' || (num(t.layer) ?? 0) < 0) continue;
    const cls = t.highway;
    let kind: StreetKind;
    if (DRIVE.has(cls)) kind = 'drive';
    else if (cls === 'steps') kind = 'steps';
    else if (cls === 'footway' && t.footway === 'sidewalk') kind = 'sidewalk';
    else if (cls === 'footway' && t.footway === 'crossing') continue; // painted from crossing nodes instead
    else if (FOOT.has(cls)) kind = 'foot';
    else continue;
    const bridge = yes(t.bridge);
    if (bridge && kind !== 'drive') continue; // see loadFootbridges
    const nodeIds: number[] = [], pts: Pt[] = [];
    for (const id of way.nodes) {
      const p = osm.pos(id);
      if (p) { nodeIds.push(id); pts.push(p); }
    }
    if (pts.length < 2) continue;

    const oneway = t.oneway === 'yes' || t.junction === 'roundabout';
    const lanesTag = num(t.lanes);
    const widthTag = num(t.width);
    let half: number, lanes: number, source: Street['widthSource'];
    if (kind === 'drive') {
      const def = DEFAULT_WIDTH[cls] ?? [6, 5];
      if (widthTag) { half = widthTag / 2; source = 'width tag'; }
      else if (lanesTag) { half = Math.max(1.9, (lanesTag * LANE_WIDTH) / 2); source = 'lanes'; }
      else { half = (oneway ? def[1] : def[0]) / 2; source = 'class default'; }
      lanes = lanesTag ?? Math.max(1, Math.round((half * 2) / LANE_WIDTH));
    } else {
      half = (widthTag ?? FOOT_WIDTH[cls] ?? 2) / 2;
      if (kind === 'sidewalk') half = Math.max(1.5, half);
      lanes = 0;
      source = widthTag ? 'width tag' : 'class default';
    }
    const dirt = kind === 'foot' && (t.surface ? DIRT_SURFACES.has(t.surface) : cls === 'path' || cls === 'track');
    streets.push({
      id: way.id, kind, cls, tags: t, name: t.name, nameEn: t['name:en'], nodeIds, pts,
      lanes, lanesKnown: lanesTag !== undefined, oneway, bridge,
      halfL: half, halfR: half, paveL: half, paveR: half, dirt, widthSource: source, line: [], z: [],
    });
  }

  // ---- widths from the map's own sidewalk lines and paired carriageways
  const sidewalkIndex = new SegmentIndex(), driveIndex = new SegmentIndex();
  streets.forEach((s, i) => {
    if (s.kind === 'sidewalk') sidewalkIndex.add(s.pts, i);
    else if (s.kind === 'drive' && s.cls !== 'service') driveIndex.add(s.pts, i);
  });

  streets.forEach((s, idx) => {
    if (s.kind !== 'drive') return;
    const t = s.tags;
    const lanesHalf = s.halfL;
    const noSidewalkClass = s.cls === 'service' || s.cls === 'living_street' || s.cls.endsWith('_link') || s.bridge;
    const sw = t.sidewalk, both = t['sidewalk:both'];
    const off = (v: string | undefined): boolean => v === 'no' || v === 'none';
    let allowL = !off(sw) && sw !== 'right' && !off(both) && !off(t['sidewalk:left']);
    let allowR = !off(sw) && sw !== 'left' && !off(both) && !off(t['sidewalk:right']);

    // Sample across the street every 12 m.
    const hitsL: number[] = [], hitsR: number[] = [], opposite: number[] = [];
    let samples = 0;
    if (s.cls !== 'service') {
      for (let i = 1; i < s.pts.length; i++) {
        const [ax, ay] = s.pts[i - 1], [bx, by] = s.pts[i];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 1) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux; // n points left
        for (let d = Math.min(4, len / 2); d < len; d += 12) {
          const px = ax + ux * d, py = ay + uy * d;
          samples++;
          const parallel = (_o: number, ex: number, ey: number): boolean => Math.abs(ex * ux + ey * uy) > 0.8 * Math.hypot(ex, ey);
          const l = sidewalkIndex.ray(px, py, nx, ny, 22, parallel), r = sidewalkIndex.ray(px, py, -nx, -ny, 22, parallel);
          if (!isNaN(l)) hitsL.push(l);
          if (!isNaN(r)) hitsR.push(r);
          if (s.oneway) {
            // The other half of a divided road: same name, running the opposite way, on the left.
            const o = driveIndex.ray(px, py, nx, ny, 30, (owner, ex, ey) => {
              const other = streets[owner];
              return owner !== idx && other.oneway && other.bridge === s.bridge && other.name !== undefined && other.name === s.name && ex * ux + ey * uy < -0.8 * Math.hypot(ex, ey);
            });
            if (!isNaN(o)) opposite.push(o);
          }
        }
      }
    }
    const enough = (h: number[]): boolean => h.length >= 2 && h.length >= samples * 0.35;
    let dL = enough(hitsL) ? median(hitsL) : NaN;
    const dR = enough(hitsR) ? median(hitsR) : NaN;
    const spacing = enough(opposite) ? median(opposite) : NaN;

    let halfL = lanesHalf, halfR = lanesHalf;
    if (!isNaN(spacing)) {
      // Divided road: nothing but the other carriageway (or a median) on the left.
      allowL = false;
      dL = NaN;
      if (spacing / 2 <= lanesHalf + 3.5) { halfL = spacing / 2 + 0.05; s.dual = spacing; }
      else halfL = lanesHalf + 0.3;
    }
    const side = (d: number, allow: boolean, half: number): [number, number] => {
      if (!allow || noSidewalkClass) return [half, half];
      if (!isNaN(d)) {
        // A sidewalk line is mapped beside the street: the kerb sits about 2 m inside it.
        // Extra room beyond the lanes (up to one parking lane) becomes carriageway.
        const h = Math.min(Math.max(d - 2, half), half + 2.6);
        s.widthSource = 'sidewalk lines';
        // A sidewalk far from the kerb is separated from the road by a verge: the
        // street keeps only a kerb strip, and the sidewalk is paved along its own line.
        if (d + 1.5 - h > 9) return [h, h + 0.5];
        return [h, Math.max(d + 1.5, h + 1.5)];
      }
      return [half, half + (DEFAULT_SIDEWALK[s.cls] ?? 0)];
    };
    [halfL, s.paveL] = isNaN(spacing) ? side(dL, allowL, halfL) : [halfL, halfL];
    [halfR, s.paveR] = side(dR, allowR, halfR);
    s.halfL = halfL;
    s.halfR = halfR;

    const { trees, under, walk, cars, noTurnTo, turn, deck, surface, ...o } = { ...(s.nameEn ? overrides.byName?.[s.nameEn] : undefined), ...overrides.byWay?.[String(s.id)] };
    if (trees) s.trees = trees;
    if (turn) s.tags = { ...s.tags, 'turn:lanes': turn };
    if (walk === false) s.noWalk = true;
    if (cars === false) s.noCars = true;
    if (noTurnTo) s.noTurnTo = noTurnTo;
    if (under === 'sink') s.sinkUnder = true;
    if (deck === 'arch') s.arch = true;
    s.setts = surface ? surface === 'setts' : SETT_SURFACES.has(s.tags.surface ?? '');
    if (Object.keys(o).length) {
      s.widthSource = 'override';
      if (o.lanes) { s.lanes = o.lanes; s.lanesKnown = true; }
      const swL = o.sidewalkL ?? o.sidewalk, swR = o.sidewalkR ?? o.sidewalk;
      const keepL = s.paveL - s.halfL, keepR = s.paveR - s.halfR;
      if (s.dual === undefined) s.halfL = o.halfL ?? o.half ?? s.halfL;
      s.halfR = o.halfR ?? o.half ?? s.halfR;
      s.paveL = s.halfL + (s.dual === undefined ? swL ?? keepL : 0);
      s.paveR = s.halfR + (swR ?? keepR);
    }
  });
  // A path or a stair takes a width given by hand for its way: `half` on each side of its line.
  for (const s of streets) {
    const half = s.kind === 'drive' ? undefined : overrides.byWay?.[String(s.id)]?.half;
    if (overrides.byWay?.[String(s.id)]?.walk === false) s.noWalk = true;
    if (half) { s.halfL = s.halfR = s.paveL = s.paveR = half; s.widthSource = 'override'; }
  }
  return streets;
}

/**
 * The footbridges and their stairs whose heights are given by hand (see StreetOverride.profile). They are kept apart from
 * the streets: they shape no ground, are not painted on it, and pass over whatever lies below without meeting it.
 */
export function loadFootbridges(osm: Osm, overridesPath: string, ground: (x: number, y: number) => number): Street[] {
  const overrides: OverrideFile = existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, 'utf8')) : {};
  const out: Street[] = [];
  for (const [id, o] of Object.entries(overrides.byWay ?? {})) {
    if (!o.profile) continue;
    const way = osm.ways.get(Number(id)), t = way?.tags;
    if (!way || !t?.highway) { console.warn(`footbridge ${id} is not on the map`); continue; }
    const nodeIds: number[] = [], pts: Pt[] = [], arc: number[] = [];
    for (const n of way.nodes) {
      const p = osm.pos(n);
      if (!p) continue;
      arc.push(pts.length ? arc[arc.length - 1] + Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) : 0);
      nodeIds.push(n);
      pts.push(p);
    }
    if (pts.length < 2) continue;
    const total = arc[arc.length - 1];
    const at = (d: number): Pt => {
      let i = 1;
      while (i < arc.length - 1 && arc[i] < d) i++;
      const k = Math.max(0, Math.min(1, (d - arc[i - 1]) / (arc[i] - arc[i - 1] || 1)));
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
    };
    // Where it comes down it lies a finger's breadth over the ground, so that the two do not flicker.
    const marks = o.profile.map(([d, h]): [number, number] => { const e = Math.max(0, Math.min(total, d)); return [e, h ?? ground(...at(e)) + 0.04]; });
    const height = (d: number): number => {
      let i = 1;
      while (i < marks.length - 1 && marks[i][0] < d) i++;
      const [a, za] = marks[i - 1], [b, zb] = marks[i];
      return za + (zb - za) * Math.max(0, Math.min(1, (d - a) / (b - a || 1)));
    };
    const cuts = [...new Set([...arc, ...marks.map((m) => m[0])])].sort((a, b) => a - b).filter((d, i, all) => i === 0 || d - all[i - 1] > 0.01);
    const half = o.half ?? (num(t.width) ?? FOOT_WIDTH[t.highway] ?? 2) / 2;
    out.push({
      id: way.id, kind: t.highway === 'steps' ? 'steps' : 'foot', cls: t.highway, tags: t, name: t.name, nameEn: t['name:en'], nodeIds, pts,
      lanes: 0, lanesKnown: false, oneway: false, bridge: true, halfL: half, halfR: half, paveL: half, paveR: half, dirt: false,
      widthSource: o.half ? 'override' : 'width tag', noWalk: o.walk === false || undefined, timber: o.deck === 'timber' || undefined, line: cuts.map(at), z: cuts.map(height),
    });
  }
  return out;
}

/**
 * Densifies the given streets and solves a smooth height profile over their
 * network: each point is pulled toward the target height under it and toward
 * its neighbours along the street. `fixed` pins map nodes to known heights
 * (used to hang paths and stairs onto streets that were solved before them).
 * `above` lists bridges solved earlier that these streets may pass under.
 * Returns the solved height of every map node used.
 */
export function solveElevations(
  streets: Street[], target: (x: number, y: number) => number, fixed?: Map<number, number>, above?: Street[],
): Map<number, number> {
  const STEP: Record<StreetKind, number> = { drive: 12, foot: 8, steps: 2, sidewalk: 8 };
  // How far (metres) bumps are smoothed out along each kind of street.
  const SMOOTH: Record<StreetKind, number> = { drive: 45, foot: 12, steps: 6, sidewalk: 12 };
  // The elevation data is radar from orbit: it sees rooftops and trees, so among tall buildings it
  // wanders a few metres up and down. A real avenue is graded to an even slope, so the wider the
  // street, the more firmly its bumps are ironed out; yard lanes stay closest to the ground they cross.
  const DRIVE_SMOOTH: Record<string, number> = {
    motorway: 170, trunk: 170, primary: 170, secondary: 150, tertiary: 110, service: 35,
    motorway_link: 90, trunk_link: 90, primary_link: 90, secondary_link: 90, tertiary_link: 90,
  };

  const nodeOf = new Map<number, number>(); // OSM node id -> graph node
  const want: number[] = [], mass: number[] = [], pinned: boolean[] = [];
  const adj: [number, number][][] = []; // per node: [neighbour, weight]
  const newNode = (p: Pt, osmId?: number): number => {
    const pin = osmId !== undefined ? fixed?.get(osmId) : undefined;
    want.push(pin ?? target(p[0], p[1]));
    pinned.push(pin !== undefined);
    mass.push(0);
    adj.push([]);
    return want.length - 1;
  };
  const graphNodes: number[][] = [];

  for (const s of streets) {
    const line: Pt[] = [], nodes: number[] = [];
    for (let i = 0; i < s.pts.length; i++) {
      if (i > 0) {
        const [ax, ay] = s.pts[i - 1], [bx, by] = s.pts[i];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP[s.kind]));
        for (let k = 1; k < n; k++) {
          const p: Pt = [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n];
          line.push(p);
          nodes.push(newNode(p));
        }
      }
      let g = nodeOf.get(s.nodeIds[i]);
      if (g === undefined) nodeOf.set(s.nodeIds[i], (g = newNode(s.pts[i], s.nodeIds[i])));
      line.push(s.pts[i]);
      nodes.push(g);
    }
    s.line = line;
    graphNodes.push(nodes);
    const L = (s.kind === 'drive' ? DRIVE_SMOOTH[s.cls] : undefined) ?? SMOOTH[s.kind];
    for (let i = 1; i < line.length; i++) {
      const len = Math.max(0.05, Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      const a = nodes[i - 1], b = nodes[i], w = (L * L) / len;
      adj[a].push([b, w]);
      adj[b].push([a, w]);
      // Bridges do not follow the terrain: their inner points are free and get interpolated.
      if (!s.bridge) { mass[a] += len / 2; mass[b] += len / 2; }
    }
    // A stair starts and ends exactly at ground level, however steep the slope between.
    if (s.kind === 'steps') { mass[nodes[0]] += 1e4; mass[nodes[nodes.length - 1]] += 1e4; }
  }

  // The two carriageways of a divided road are one street. Each is tied to the spot beside it on
  // the other, so the road does not tilt or step across its middle.
  // (The springs along the streets alone, without those ties, are kept for the bridge heights further down.)
  const along = adj.map((a) => a.slice());
  const TIE = 3000, CELL = 40;
  const halves = new Map<string, [number, number][]>(); // grid cell -> [street, segment]
  streets.forEach((s, si) => {
    if (s.dual === undefined) return;
    for (let i = 1; i < s.line.length; i++) {
      const k = `${Math.floor(s.line[i][0] / CELL)},${Math.floor(s.line[i][1] / CELL)}`;
      let cell = halves.get(k);
      if (!cell) halves.set(k, (cell = []));
      cell.push([si, i]);
    }
  });
  streets.forEach((s, si) => {
    if (s.dual === undefined) return;
    const reach = s.dual * 1.5 + 2;
    s.line.forEach(([px, py], n) => {
      let best = reach, pair: [number, number, number] | null = null;
      const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const [oi, i] of halves.get(`${gx},${gy}`) ?? []) {
          const o = streets[oi];
          // A flyover and the road under it share a name but not a height.
          if (oi === si || o.name !== s.name || o.bridge !== s.bridge) continue;
          const [ax, ay] = o.line[i - 1], [bx, by] = o.line[i];
          const ex = bx - ax, ey = by - ay;
          const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1)));
          const d = Math.hypot(px - ax - ex * t, py - ay - ey * t);
          if (d < best) { best = d; pair = [graphNodes[oi][i - 1], graphNodes[oi][i], t]; }
        }
      }
      if (!pair) return;
      const a = graphNodes[si][n];
      for (const [b, w] of [[pair[0], TIE * (1 - pair[2])], [pair[1], TIE * pair[2]]]) {
        if (w < 1 || a === b) continue;
        adj[a].push([b, w]);
        adj[b].push([a, w]);
      }
    });
  });

  /** Settles `v` so each point balances the pull of its own target (`to`, with weight `m`) against its neighbours. */
  const relax = (v: Float64Array, to: ArrayLike<number>, m: ArrayLike<number>, links: [number, number][][]): void => {
    // Sweeps alternate direction and overshoot a little, which settles long smooth stretches far sooner.
    const RELAX = 1.85;
    for (let iter = 0; iter < 3000; iter++) {
      let moved = 0;
      for (let n = 0; n < v.length; n++) {
        const i = iter % 2 ? v.length - 1 - n : n;
        if (pinned[i]) continue;
        let numer = m[i] * to[i], denom = m[i];
        for (const [j, w] of links[i]) { numer += w * v[j]; denom += w; }
        if (denom <= 0) continue;
        const step = (numer / denom - v[i]) * RELAX;
        v[i] += step;
        if (Math.abs(step) > moved) moved = Math.abs(step);
      }
      if (moved < 0.0005) break;
    }
  };
  // First the lie of the land.
  const natural = Float64Array.from(want);
  relax(natural, want, mass, adj);

  // Then room under the bridges. A bridge keeps clear of every road it crosses: where the land alone leaves
  // too little room, the deck is held up over the road (or, for a bridge marked so, the road is dug down
  // under it). What is solved here is only the height added to or taken from the lie of the land, `lift`:
  // nothing where no bridge is near, and smooth along each street. It does not pass across the middle of a
  // divided road, since a flyover's ramp rises beside the carriageway that stays on the ground.
  // The deck is only kept from coming lower than it must: between the roads it crosses it runs straight,
  // like a string pulled tight over them, and it comes down to its ends no steeper than RAMP. Whatever
  // height is still left at an end goes into the road that leads up to it.
  const crossings = findCrossings(streets, graphNodes, above ?? []);
  const lift = new Float64Array(natural.length), liftTo = new Float64Array(natural.length), liftMass = Float64Array.from(mass);
  const z = (n: number): number => natural[n] + lift[n];
  const HOLD = 1e5, RAMP = 0.07;
  const held = new Map<number, number>();
  /** Where a held point would settle if it were let go. */
  const free = (n: number): number => {
    let numer = 0, denom = mass[n];
    for (const [j, w] of along[n]) { numer += w * lift[j]; denom += w; }
    return natural[n] + (denom > 0 ? numer / denom : lift[n]);
  };
  for (let round = 0; round < 40 && crossings.length; round++) {
    let worst = 0, changed = false;
    // The least height each point of a raised bridge may have, and the most each point of a sunk road may have.
    const floor = new Map<number, number>(), ceiling = new Map<number, number>(), stay = new Set<number>();
    for (const c of crossings) {
      const deck = c.deckZ ?? z(c.deck[0]) + (z(c.deck[1]) - z(c.deck[0])) * c.deckT;
      const road = z(c.road[0]) + (z(c.road[1]) - z(c.road[0])) * c.roadT;
      const short = c.room - (deck - road);
      if (!c.held && short <= 0) continue;
      c.held = true;
      worst = Math.max(worst, short);
      for (const n of c.nodes) {
        if (c.sink) ceiling.set(n, Math.min(ceiling.get(n) ?? Infinity, deck - c.room));
        else floor.set(n, Math.max(floor.get(n) ?? -Infinity, road + c.room));
      }
      // The one that does not give way stays where the land put it, or the two would drag each other along.
      if (c.sink) { if (c.deckZ === undefined) for (const n of c.deck) stay.add(n); } else for (const n of c.road) stay.add(n);
    }
    const next = new Map<number, number>();
    for (const [n, h] of floor) if (held.has(n) ? free(n) <= h + 0.01 : z(n) < h + 0.005) next.set(n, h);
    for (const [n, h] of ceiling) if (held.has(n) ? free(n) >= h - 0.01 : z(n) > h - 0.005) next.set(n, h);
    // The ends of each raised bridge.
    streets.forEach((s, si) => {
      if (!s.bridge || s.sinkUnder) return;
      const nodes = graphNodes[si];
      if (!nodes.some((n) => floor.has(n))) return;
      let arc = 0;
      const at = nodes.map((_, i) => (i ? (arc += Math.hypot(s.line[i][0] - s.line[i - 1][0], s.line[i][1] - s.line[i - 1][1])) : 0));
      for (const e of [0, nodes.length - 1]) {
        let h = natural[nodes[e]];
        nodes.forEach((n, i) => { const f = floor.get(n); if (f !== undefined) h = Math.max(h, f - RAMP * Math.abs(at[i] - at[e])); });
        next.set(nodes[e], Math.max(next.get(nodes[e]) ?? -Infinity, h));
      }
    });
    for (const n of stay) if (!next.has(n)) next.set(n, natural[n]);
    for (const n of held.keys()) if (!next.has(n)) { liftTo[n] = 0; liftMass[n] = mass[n]; changed = true; }
    for (const [n, h] of next) {
      if (Math.abs((held.get(n) ?? Infinity) - h) > 0.005) changed = true;
      liftTo[n] = h - natural[n];
      liftMass[n] = HOLD;
    }
    held.clear();
    for (const [n, h] of next) held.set(n, h);
    if (worst < 0.03 && !changed) break;
    relax(lift, liftTo, liftMass, along);
  }
  if (process.env.BRIDGE_DEBUG) for (const c of crossings) {
    const at = (v: (n: number) => number, p: [number, number], t: number): number => v(p[0]) + (v(p[1]) - v(p[0])) * t;
    const was = (n: number): number => natural[n];
    console.log(`  bridge crossing${c.sink ? ' (road sunk)' : ''}: deck ${(c.deckZ ?? at(was, c.deck, c.deckT)).toFixed(1)} -> ${(c.deckZ ?? at(z, c.deck, c.deckT)).toFixed(1)}, road ${at(was, c.road, c.roadT).toFixed(1)} -> ${at(z, c.road, c.roadT).toFixed(1)}`);
  }
  streets.forEach((s, i) => {
    s.z = graphNodes[i].map(z);
    s.lift = graphNodes[i].map((n) => lift[n]);
  });
  const solved = new Map<number, number>();
  for (const [osmId, n] of nodeOf) solved.set(osmId, z(n));
  return solved;
}

/** Room between a road and the top of a bridge deck over it: headroom for a bus, and the slab. */
export const CLEARANCE = 5.4;
/** The same over a yard lane, which carries cars and vans but no buses. */
const CLEARANCE_LANE = 3.6;

interface Crossing {
  /** The two points of the bridge either side of the crossing and how far between them it lies; `deckZ` instead when the bridge was solved earlier. */
  deck: [number, number];
  deckT: number;
  deckZ?: number;
  road: [number, number];
  roadT: number;
  /** Room to keep between the two. */
  room: number;
  /** The road gives way instead of the bridge. */
  sink: boolean;
  /** The points that are held: of the bridge, or of the road when it gives way. */
  nodes: number[];
  held: boolean;
}

/** Every place where a bridge passes over another street without meeting it. */
function findCrossings(streets: Street[], graphNodes: number[][], above: Street[]): Crossing[] {
  const out: Crossing[] = [];
  const layer = (s: Street): number => (s.bridge ? Number(s.tags.layer) || 1 : 0);
  const box = (s: Street): [number, number, number, number] => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of s.line) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [x0, y0, x1, y1];
  };
  const boxes = streets.map(box);
  /** Points of a line within `reach` metres along it of the spot `t` of the way through segment `i`. */
  const around = (line: Pt[], i: number, t: number, reach: number): number[] => {
    const seg = (k: number): number => Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
    const list = [i - 1, i];
    for (let k = i - 1, d = seg(i) * t; k > 0 && (d += seg(k)) <= reach; k--) list.push(k - 1);
    for (let k = i + 1, d = seg(i) * (1 - t); k < line.length && (d += seg(k)) <= reach; k++) list.push(k);
    return list;
  };
  const bridges: { s: Street; nodes: number[] | null; box: [number, number, number, number] }[] = [];
  streets.forEach((s, i) => { if (s.bridge && s.kind === 'drive') bridges.push({ s, nodes: graphNodes[i], box: boxes[i] }); });
  for (const s of above) if (s.bridge && s.line.length) bridges.push({ s, nodes: null, box: box(s) });
  for (const b of bridges) {
    streets.forEach((o, oi) => {
      const ob = boxes[oi], on = graphNodes[oi];
      if (o === b.s || o.kind !== 'drive' || layer(o) >= layer(b.s)) return;
      if (ob[0] > b.box[2] || ob[2] < b.box[0] || ob[1] > b.box[3] || ob[3] < b.box[1]) return;
      for (let i = 1; i < b.s.line.length; i++) {
        const [ax, ay] = b.s.line[i - 1], dx = b.s.line[i][0] - ax, dy = b.s.line[i][1] - ay;
        for (let j = 1; j < o.line.length; j++) {
          // Where the two meet at a shared point they are joined, not crossing.
          if (b.nodes && (b.nodes[i - 1] === on[j - 1] || b.nodes[i - 1] === on[j] || b.nodes[i] === on[j - 1] || b.nodes[i] === on[j])) continue;
          const [cx, cy] = o.line[j - 1], ex = o.line[j][0] - cx, ey = o.line[j][1] - cy;
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((cx - ax) * ey - (cy - ay) * ex) / den, u = ((cx - ax) * dy - (cy - ay) * dx) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          // The two overlap for longer the flatter the angle between them.
          const sin = Math.max(0.3, Math.abs(den) / (Math.hypot(dx, dy) * Math.hypot(ex, ey)));
          const reach = (Math.max(b.s.halfL, b.s.halfR) + Math.max(o.halfL, o.halfR) + 1) / sin;
          const sink = !b.nodes || b.s.sinkUnder === true;
          out.push({
            deck: b.nodes ? [b.nodes[i - 1], b.nodes[i]] : [0, 0], deckT: t,
            deckZ: b.nodes ? undefined : b.s.z[i - 1] + (b.s.z[i] - b.s.z[i - 1]) * t,
            road: [on[j - 1], on[j]], roadT: u, sink, held: false, room: o.cls === 'service' ? CLEARANCE_LANE : CLEARANCE,
            nodes: sink ? around(o.line, j, u, reach).map((k) => on[k]) : around(b.s.line, i, t, reach).map((k) => b.nodes![k]),
          });
        }
      }
    });
  }
  return out;
}

/** Shifts a line sideways (positive = left of travel) with mitred corners. */
export function offsetLine(pts: Pt[], d: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let n1x = -(p[1] - a[1]), n1y = p[0] - a[0], n2x = -(b[1] - p[1]), n2y = b[0] - p[0];
    const l1 = Math.hypot(n1x, n1y), l2 = Math.hypot(n2x, n2y);
    if (l1 < 1e-9) { n1x = n2x; n1y = n2y; } else { n1x /= l1; n1y /= l1; }
    if (l2 < 1e-9) { n2x = n1x; n2y = n1y; } else { n2x /= l2; n2y /= l2; }
    if (l1 < 1e-9) { const l = Math.hypot(n1x, n1y) || 1; n1x /= l; n1y /= l; }
    let mx = n1x + n2x, my = n1y + n2y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n1x; my = n1y; } else { mx /= ml; my /= ml; }
    const k = Math.min(2.5, 1 / Math.max(0.4, mx * n1x + my * n1y));
    out.push([p[0] + mx * d * k, p[1] + my * d * k]);
  }
  return out;
}
