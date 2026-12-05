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
  /** Where the width came from, for the report. */
  widthSource: 'override' | 'sidewalk lines' | 'lanes' | 'width tag' | 'class default';
  /** Street trees asked for in the corrections file (see StreetOverride.trees). */
  trees?: string;
  /** Densified line with solved heights. */
  line: Pt[];
  z: number[];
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
}
interface OverrideFile { byName?: Record<string, StreetOverride>; byWay?: Record<string, StreetOverride> }

export const LANE_WIDTH = 3.25;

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
    if (bridge && kind !== 'drive') continue; // footbridges are not built yet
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
              return owner !== idx && other.oneway && other.name !== undefined && other.name === s.name && ex * ux + ey * uy < -0.8 * Math.hypot(ex, ey);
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

    const { trees, ...o } = { ...(s.nameEn ? overrides.byName?.[s.nameEn] : undefined), ...overrides.byWay?.[String(s.id)] };
    if (trees) s.trees = trees;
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
  return streets;
}

/**
 * Densifies the given streets and solves a smooth height profile over their
 * network: each point is pulled toward the target height under it and toward
 * its neighbours along the street. `fixed` pins map nodes to known heights
 * (used to hang paths and stairs onto streets that were solved before them).
 * Returns the solved height of every map node used.
 */
export function solveElevations(
  streets: Street[], target: (x: number, y: number) => number, fixed?: Map<number, number>,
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
          if (oi === si || o.name !== s.name) continue;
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

  const z = Float64Array.from(want);
  // Sweeps alternate direction and overshoot a little, which settles long smooth stretches far sooner.
  const RELAX = 1.85;
  for (let iter = 0; iter < 3000; iter++) {
    let moved = 0;
    for (let n = 0; n < z.length; n++) {
      const i = iter % 2 ? z.length - 1 - n : n;
      if (pinned[i]) continue;
      let numer = mass[i] * want[i], denom = mass[i];
      for (const [j, w] of adj[i]) { numer += w * z[j]; denom += w; }
      if (denom <= 0) continue;
      const step = (numer / denom - z[i]) * RELAX;
      z[i] += step;
      if (Math.abs(step) > moved) moved = Math.abs(step);
    }
    if (moved < 0.0005) break;
  }
  streets.forEach((s, i) => { s.z = graphNodes[i].map((n) => z[n]); });
  const solved = new Map<number, number>();
  for (const [osmId, n] of nodeOf) solved.set(osmId, z[n]);
  return solved;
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
