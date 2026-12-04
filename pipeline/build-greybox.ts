// Steps 0.4b–0.6 (data side): convert the OSM snapshot and elevation tiles into
// the grey-box data set that the 2D debug map and the 3D viewer load.
// Usage: node pipeline/build-greybox.ts [districtId]
// Output: public/world/<id>/greybox/{greybox.json, terrain.bin}
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, districtArg, loadDistrict, loadWorld, osmSnapshotPath } from './lib/config.ts';
import { loadDem } from './lib/dem.ts';
import { loadOsm } from './lib/osm.ts';
import type { OsmWay, Polygon, Tags } from './lib/osm.ts';
import { makeProjection } from './lib/projection.ts';
import { centroid, pointAlong, pointInRing, polylineLength, signedArea } from '../src/shared/geom.ts';
import type { Pt, Ring } from '../src/shared/geom.ts';
import type { GbArea, GbBuilding, GbData, GbLabel, GbLine, GbRoad, HeightSource } from '../src/shared/greybox.ts';
import { Heightfield } from '../src/shared/heightfield.ts';

const TERRAIN_CELL = 10; // metres
const TERRAIN_PAD = 100; // metres of terrain beyond the fetch box
const LEVEL_HEIGHT = 3.1; // metres per storey
const PLINTH = 0.8; // metres added once per building

const world = loadWorld();
const district = loadDistrict(districtArg());
const proj = makeProjection(world);
const osm = loadOsm(osmSnapshotPath(district), proj);
const [bs, bw, bn, be] = district.fetchBBox;

const r2 = (v: number): number => Math.round(v * 100) / 100;
const flat = (pts: Pt[]): number[] => pts.flatMap(([x, y]) => [r2(x), r2(y)]);

// ---------------------------------------------------------------- terrain
const cornersLocal = [proj.toLocal(bw, bs), proj.toLocal(be, bs), proj.toLocal(bw, bn), proj.toLocal(be, bn)];
const originX = Math.floor((Math.min(...cornersLocal.map((c) => c[0])) - TERRAIN_PAD) / TERRAIN_CELL) * TERRAIN_CELL;
const originY = Math.floor((Math.min(...cornersLocal.map((c) => c[1])) - TERRAIN_PAD) / TERRAIN_CELL) * TERRAIN_CELL;
const maxX = Math.max(...cornersLocal.map((c) => c[0])) + TERRAIN_PAD;
const maxY = Math.max(...cornersLocal.map((c) => c[1])) + TERRAIN_PAD;
const cols = Math.ceil((maxX - originX) / TERRAIN_CELL) + 1;
const rows = Math.ceil((maxY - originY) / TERRAIN_CELL) + 1;

const cornerLL = (x: number, y: number): [number, number] => proj.toLonLat(x, y);
const gridMaxX = originX + (cols - 1) * TERRAIN_CELL, gridMaxY = originY + (rows - 1) * TERRAIN_CELL;
const corners = {
  sw: cornerLL(originX, originY), se: cornerLL(gridMaxX, originY),
  nw: cornerLL(originX, gridMaxY), ne: cornerLL(gridMaxX, gridMaxY),
};
const demBox: [number, number, number, number] = [
  Math.min(corners.sw[1], corners.se[1]) - 0.002, Math.min(corners.sw[0], corners.nw[0]) - 0.002,
  Math.max(corners.nw[1], corners.ne[1]) + 0.002, Math.max(corners.se[0], corners.ne[0]) + 0.002,
];
const dem = loadDem(demBox);

let heights: Float32Array = new Float32Array(cols * rows);
for (let j = 0; j < rows; j++) {
  for (let i = 0; i < cols; i++) {
    const [lon, lat] = proj.toLonLat(originX + i * TERRAIN_CELL, originY + j * TERRAIN_CELL);
    heights[j * cols + i] = dem.sample(lon, lat);
  }
}
// The source is whole metres and includes rooftops; a light blur removes the
// 1 m terracing and the worst bumps. Proper street-anchored terrain is Phase 1.
heights = gaussianBlur(heights, cols, rows, 1.5);
let minH = Infinity, maxH = -Infinity;
for (const h of heights) {
  if (h < minH) minH = h;
  if (h > maxH) maxH = h;
}
const hf = new Heightfield({ cols, rows, cell: TERRAIN_CELL, originX, originY }, heights);

function gaussianBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const radius = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  let sum = 0;
  for (let k = -radius; k <= radius; k++) {
    const v = Math.exp(-(k * k) / (2 * sigma * sigma));
    kernel.push(v);
    sum += v;
  }
  const tmp = new Float32Array(src.length), dst = new Float32Array(src.length);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[j * w + Math.min(w - 1, Math.max(0, i + k))] * kernel[k + radius];
    tmp[j * w + i] = acc / sum;
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += tmp[Math.min(h - 1, Math.max(0, j + k)) * w + i] * kernel[k + radius];
    dst[j * w + i] = acc / sum;
  }
  return dst;
}

// ---------------------------------------------------------------- helpers
const num = (v: string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const m = /-?\d+(\.\d+)?/.exec(v.replace(',', '.'));
  return m ? Number(m[0]) : undefined;
};
const yes = (v: string | undefined): boolean => v !== undefined && v !== 'no';
const inGrid = ([x, y]: Pt): boolean => x >= originX && x <= gridMaxX && y >= originY && y <= gridMaxY;

/**
 * Hand corrections, keyed by OSM id with a type prefix ("w123" for a way, "r45" for a relation):
 *   { "w123456": { "levels": 9 }, "r789": { "height": 41.5 } }
 */
const overridesPath = resolve(ROOT, 'districts', district.id, 'overrides/buildings.json');
const overrides: Record<string, { levels?: number; height?: number }> =
  existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, 'utf8')) : {};

const ONE_STOREY = new Set(['garage', 'garages', 'carport', 'shed', 'hut', 'kiosk', 'service', 'roof', 'toilets', 'cabin', 'greenhouse', 'guardhouse', 'container', 'canopy']);
const TWO_STOREY = new Set(['house', 'detached', 'semidetached_house', 'bungalow', 'terrace']);

function buildingHeight(tags: Tags, area: number, key: string): { h: number; levels?: number; src: HeightSource } {
  const fix = overrides[key];
  if (fix?.height) return { h: fix.height, levels: fix.levels, src: 'override' };
  if (fix?.levels) return { h: fix.levels * LEVEL_HEIGHT + PLINTH, levels: fix.levels, src: 'override' };
  const tagged = num(tags.height) ?? num(tags['building:height']);
  const levels = num(tags['building:levels']);
  if (tagged && tagged > 0) return { h: tagged, levels: levels || undefined, src: 'height' };
  if (levels && levels > 0) {
    const roof = num(tags['roof:height']) ?? (num(tags['roof:levels']) ?? 0) * 2.5;
    return { h: levels * LEVEL_HEIGHT + PLINTH + roof, levels, src: 'levels' };
  }
  // Nothing mapped: guess from the building type and footprint size. Guesses for
  // ordinary buildings are refined from their neighbours further down.
  const type = tags.building ?? tags['building:part'] ?? 'yes';
  let guess: number;
  if (ONE_STOREY.has(type)) guess = 1;
  else if (type === 'stadium' || type === 'grandstand') guess = 3;
  else if (TWO_STOREY.has(type)) guess = 2;
  else if (type === 'apartments') guess = area < 250 ? 4 : 6;
  else guess = area < 40 ? 1 : area < 140 ? 2 : area < 350 ? 3 : 5;
  return { h: guess * LEVEL_HEIGHT + PLINTH, levels: guess, src: 'rule' };
}

// ---------------------------------------------------------------- buildings
const buildings: GbBuilding[] = [];
const footprints: { b: GbBuilding; outer: Ring; area: number; partArea: number; inferred?: boolean }[] = [];

function addBuilding(id: number, key: string, tags: Tags, poly: Polygon): void {
  if (tags.location === 'underground' || tags.building === 'no') return;
  const c = centroid(poly.outer);
  if (!inGrid(c)) return;
  const isPart = tags['building:part'] !== undefined && tags.building === undefined;
  const area = Math.abs(signedArea(poly.outer));
  const { h, levels, src } = buildingHeight(tags, area, key);
  const minLevel = num(tags['building:min_level']);
  const minHRaw = num(tags.min_height) ?? (minLevel ? minLevel * LEVEL_HEIGHT + PLINTH : 0);
  const minHt = Math.max(0, Math.min(minHRaw, h - 0.5));
  let gSum = 0, gMin = Infinity;
  for (const [x, y] of poly.outer) {
    const g = hf.sample(x, y);
    gSum += g;
    if (g < gMin) gMin = g;
  }
  const b: GbBuilding = {
    id, rel: key.startsWith('r') || undefined, kind: isPart ? 'part' : 'building',
    type: tags.building ?? tags['building:part'] ?? 'yes',
    name: tags.name,
    outer: flat(poly.outer),
    holes: poly.holes.length ? poly.holes.map(flat) : undefined,
    h: r2(h), minH: r2(minHt), ground: r2(gSum / poly.outer.length), groundMin: r2(gMin),
    levels, src,
  };
  buildings.push(b);
  footprints.push({ b, outer: poly.outer, area, partArea: 0 });
}

const relationBuildingWays = new Set<number>();
for (const rel of osm.relations) {
  const t = rel.tags;
  if (!t || t.type !== 'multipolygon' || (!t.building && !t['building:part'])) continue;
  for (const m of rel.members) if (m.type === 'way' && (m.role || 'outer') === 'outer') relationBuildingWays.add(m.ref);
  for (const poly of osm.polygons(rel)) addBuilding(rel.id, `r${rel.id}`, t, poly);
}
for (const way of osm.ways.values()) {
  const t = way.tags;
  if (!t || (!t.building && !t['building:part']) || relationBuildingWays.has(way.id)) continue;
  const ring = osm.ring(way);
  if (ring) addBuilding(way.id, `w${way.id}`, t, { outer: ring, holes: [] });
}

// Refine guessed heights from the neighbourhood: an unmapped building usually
// matches the mapped buildings of similar footprint around it.
{
  const cellSize = 120;
  const known = new Map<string, { c: Pt; area: number; levels: number }[]>();
  for (const f of footprints) {
    if (f.b.kind !== 'building' || f.b.src === 'rule') continue;
    const levels = f.b.levels ?? Math.max(1, Math.round((f.b.h - PLINTH) / LEVEL_HEIGHT));
    const c = centroid(f.outer);
    const k = `${Math.floor(c[0] / cellSize)},${Math.floor(c[1] / cellSize)}`;
    if (!known.has(k)) known.set(k, []);
    known.get(k)!.push({ c, area: f.area, levels });
  }
  for (const f of footprints) {
    const b = f.b;
    if (b.kind !== 'building' || b.src !== 'rule' || ONE_STOREY.has(b.type) || b.type === 'stadium' || b.type === 'grandstand') continue;
    const c = centroid(f.outer);
    const ci = Math.floor(c[0] / cellSize), cj = Math.floor(c[1] / cellSize);
    const similar: number[] = [];
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (const n of known.get(`${i},${j}`) ?? []) {
          if (Math.hypot(n.c[0] - c[0], n.c[1] - c[1]) < 110 && n.area > f.area * 0.5 && n.area < f.area * 2) similar.push(n.levels);
        }
      }
    }
    if (similar.length < 3) continue;
    similar.sort((x, y) => x - y);
    const median = similar[Math.floor(similar.length / 2)];
    b.levels = median;
    b.h = r2(median * LEVEL_HEIGHT + PLINTH);
    f.inferred = true;
  }
}

// A building mapped with detailed parts is drawn from its parts, not its outline.
{
  const cellSize = 100;
  const index = new Map<string, typeof footprints>();
  const outlines = footprints.filter((f) => f.b.kind === 'building');
  for (const f of outlines) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of f.outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    for (let i = Math.floor(x0 / cellSize); i <= Math.floor(x1 / cellSize); i++) {
      for (let j = Math.floor(y0 / cellSize); j <= Math.floor(y1 / cellSize); j++) {
        const k = `${i},${j}`;
        if (!index.has(k)) index.set(k, []);
        index.get(k)!.push(f);
      }
    }
  }
  for (const part of footprints) {
    if (part.b.kind !== 'part') continue;
    const c = centroid(part.outer);
    const host = (index.get(`${Math.floor(c[0] / cellSize)},${Math.floor(c[1] / cellSize)}`) ?? []).find((f) => pointInRing(c, f.outer));
    if (!host) continue;
    host.partArea += part.area;
    // Parts stand on the same ground level as the building they belong to.
    part.b.ground = host.b.ground;
    part.b.groundMin = host.b.groundMin;
  }
  for (const f of outlines) if (f.partArea > 0.6 * f.area) f.b.replaced = true;
}

// ---------------------------------------------------------------- roads
const SKIP_HIGHWAY = new Set(['proposed', 'construction', 'platform', 'bus_stop', 'elevator', 'corridor', 'razed', 'abandoned', 'ladder', 'rest_area', 'services', 'via_ferrata']);
const DEFAULT_WIDTH: Record<string, number> = {
  motorway: 14, trunk: 14, primary: 13, secondary: 11, tertiary: 8.5, unclassified: 6.5, residential: 6.5,
  living_street: 5, service: 3.5, pedestrian: 5, track: 3, footway: 2, sidewalk: 2, crossing: 3, path: 1.5,
  cycleway: 2, steps: 2, motorway_link: 6, trunk_link: 6, primary_link: 5.5, secondary_link: 5, tertiary_link: 5,
};
const LANE_WIDTH = 3.25;
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);

const roads: GbRoad[] = [];
const areas: GbArea[] = [];
const roadLines = new Map<number, Pt[]>();

for (const way of osm.ways.values()) {
  const t = way.tags;
  if (!t?.highway || SKIP_HIGHWAY.has(t.highway)) continue;
  if (yes(t.area)) continue; // pedestrian squares are handled with the areas below
  const pts = osm.line(way);
  if (pts.length < 2 || !pts.some(inGrid)) continue;
  let cls = t.highway;
  if (cls === 'footway' && t.footway === 'sidewalk') cls = 'sidewalk';
  if (cls === 'footway' && t.footway === 'crossing') cls = 'crossing';
  const lanes = num(t.lanes);
  const tagWidth = num(t.width);
  const laneBased = lanes && DRIVABLE.has(cls) ? lanes * LANE_WIDTH + (lanes === 1 ? 1 : 0) : undefined;
  const width = tagWidth ?? laneBased ?? DEFAULT_WIDTH[cls] ?? 3;
  roads.push({
    id: way.id, cls,
    name: t.name, nameEn: t['name:en'],
    width: r2(width), widthKnown: tagWidth !== undefined || laneBased !== undefined,
    lanes, oneway: t.oneway === 'yes' || undefined,
    bridge: yes(t.bridge) || undefined, tunnel: yes(t.tunnel) || undefined,
    pts: flat(pts),
  });
  roadLines.set(way.id, pts);
}

// ---------------------------------------------------------------- areas
function areaKind(t: Tags): GbArea['kind'] | null {
  if (t.leisure === 'park' || t.leisure === 'garden') return 'park';
  if (t.leisure === 'pitch') return 'pitch';
  if (t.leisure === 'playground') return 'play';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir') return 'water';
  if (t.landuse === 'grass' || t.landuse === 'meadow' || t.landuse === 'village_green' || t.landuse === 'recreation_ground' || t.natural === 'grassland' || t.natural === 'scrub') return 'green';
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 'cemetery';
  if (t.landuse === 'construction') return 'construction';
  if (t.amenity === 'parking' && t.parking !== 'underground' && !t.building) return 'parking';
  if ((t.highway === 'pedestrian' || t.highway === 'footway') && yes(t.area)) return 'plaza';
  return null;
}
function addArea(id: number, t: Tags, poly: Polygon): void {
  const kind = areaKind(t);
  if (!kind || !inGrid(centroid(poly.outer))) return;
  areas.push({ id, kind, name: t.name, nameEn: t['name:en'], outer: flat(poly.outer), holes: poly.holes.length ? poly.holes.map(flat) : undefined });
}
for (const rel of osm.relations) {
  if (rel.tags?.type === 'multipolygon' && !rel.tags.building) for (const poly of osm.polygons(rel)) addArea(rel.id, rel.tags, poly);
}
for (const way of osm.ways.values()) {
  if (!way.tags || way.tags.building) continue;
  const ring = osm.ring(way);
  if (ring) addArea(way.id, way.tags, { outer: ring, holes: [] });
}
// Draw big areas first so small ones (pitches, playgrounds inside a park) stay visible.
areas.sort((a, b) => ringArea(b.outer) - ringArea(a.outer));
function ringArea(f: number[]): number {
  let a = 0;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += f[j] * f[i + 1] - f[i] * f[j + 1];
  return Math.abs(a / 2);
}

// ---------------------------------------------------------------- lines and points
const lines: GbLine[] = [];
const trees: number[] = [];
const busStops: GbData['busStops'] = [];
const addLine = (way: OsmWay, kind: GbLine['kind']): void => {
  const pts = osm.line(way);
  if (pts.length >= 2 && pts.some(inGrid)) lines.push({ kind, name: way.tags?.name, tunnel: yes(way.tags?.tunnel) || undefined, pts: flat(pts) });
};
for (const way of osm.ways.values()) {
  const t = way.tags;
  if (!t) continue;
  if (t.natural === 'tree_row') addLine(way, 'tree_row');
  else if (t.waterway === 'river' || t.waterway === 'stream' || t.waterway === 'canal') addLine(way, 'waterway');
  else if (t.aerialway && t.aerialway !== 'station') addLine(way, 'aerialway');
  else if (t.barrier === 'retaining_wall' || t.barrier === 'wall' || t.barrier === 'city_wall') addLine(way, 'wall');
}
for (const n of osm.nodes.values()) {
  const t = n.tags;
  if (!t) continue;
  const p = osm.pos(n.id)!;
  if (!inGrid(p)) continue;
  if (t.natural === 'tree') trees.push(r2(p[0]), r2(p[1]));
  else if (t.highway === 'bus_stop') busStops.push({ x: r2(p[0]), y: r2(p[1]), name: t.name, nameEn: t['name:en'] });
}

// ---------------------------------------------------------------- labels
const labels: GbLabel[] = [];
const RANK: Record<string, number> = { primary: 0, secondary: 0, tertiary: 1, residential: 2, unclassified: 2, living_street: 3, pedestrian: 3 };
{
  const placed = new Map<string, Pt[]>();
  const candidates = roads
    .filter((r) => r.name && RANK[r.cls] !== undefined && !r.tunnel)
    .map((r) => ({ r, pts: roadLines.get(r.id)!, len: polylineLength(roadLines.get(r.id)!) }))
    .sort((a, b) => b.len - a.len);
  for (const { r, pts, len } of candidates) {
    const mid = pointAlong(pts, len / 2);
    if (!inGrid(mid)) continue;
    const prev = placed.get(r.name!) ?? [];
    if (prev.some((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) < 450)) continue;
    prev.push(mid);
    placed.set(r.name!, prev);
    labels.push({ kind: 'street', text: r.name!, textEn: r.nameEn, x: r2(mid[0]), y: r2(mid[1]), rank: RANK[r.cls] });
  }
  for (const a of areas) {
    if (!a.name || (a.kind !== 'park' && a.kind !== 'water')) continue;
    const ring: Ring = [];
    for (let i = 0; i < a.outer.length; i += 2) ring.push([a.outer[i], a.outer[i + 1]]);
    const c = centroid(ring);
    labels.push({ kind: 'park', text: a.name, textEn: a.nameEn, x: r2(c[0]), y: r2(c[1]), rank: ringArea(a.outer) > 20000 ? 0 : 2 });
  }
}

// ---------------------------------------------------------------- boundary, core, viewpoints
const boundaryRel = osm.relations.find((r) => r.id === district.boundaryRelation);
if (!boundaryRel) throw new Error(`Boundary relation ${district.boundaryRelation} is not in the snapshot`);
const boundaryPolys = osm.polygons(boundaryRel).sort((a, b) => Math.abs(signedArea(b.outer)) - Math.abs(signedArea(a.outer)));
if (!boundaryPolys.length) throw new Error('Boundary relation did not close into a ring (is the fetch box too small?)');
const boundary = boundaryPolys[0].outer;
const core = district.core.map(([lon, lat]) => proj.toLocal(lon, lat));
const viewpoints = district.viewpoints.map((v) => {
  const [x, y] = proj.toLocal(v.lon, v.lat);
  return { name: v.name, x: r2(x), y: r2(y), height: v.height, heading: v.heading, pitch: v.pitch };
});

// ---------------------------------------------------------------- stats and output
const solid = footprints.filter((f) => f.b.kind === 'building');
const bySrc = (s: HeightSource) => solid.filter((f) => f.b.src === s);
const areaOf = (fs: typeof footprints) => fs.reduce((a, f) => a + f.area, 0);
const totalArea = areaOf(solid);
const inBoundary = solid.filter((f) => pointInRing(centroid(f.outer), boundary));
const drivable = roads.filter((r) => DRIVABLE.has(r.cls));
const kmOf = (rs: GbRoad[]) => rs.reduce((a, r) => a + polylineLength(roadLines.get(r.id)!), 0) / 1000;
const pct = (a: number, b: number) => Math.round((100 * a) / b);
const stats: GbData['stats'] = {
  boundaryAreaKm2: r2(Math.abs(signedArea(boundary)) / 1e6),
  buildings: solid.length,
  buildingsInsideBoundary: inBoundary.length,
  buildingParts: footprints.length - solid.length,
  outlinesReplacedByParts: solid.filter((f) => f.b.replaced).length,
  heightFromHeightTag: bySrc('height').length,
  heightFromLevels: bySrc('levels').length,
  heightFromOverride: bySrc('override').length,
  heightGuessed: bySrc('rule').length,
  guessedFromNeighbours: solid.filter((f) => f.inferred).length,
  guessedShareOfFootprintAreaPct: pct(areaOf(bySrc('rule')), totalArea),
  guessedInsideBoundary: inBoundary.filter((f) => f.b.src === 'rule').length,
  guessedInsideBoundaryAreaPct: pct(areaOf(inBoundary.filter((f) => f.b.src === 'rule')), areaOf(inBoundary)),
  buildingsInsideCore: solid.filter((f) => pointInRing(centroid(f.outer), core)).length,
  guessedInsideCore: solid.filter((f) => f.b.src === 'rule' && pointInRing(centroid(f.outer), core)).length,
  tallestBuildingM: Math.max(...solid.map((f) => f.b.h)),
  roadSegments: roads.length,
  drivableKm: r2(kmOf(drivable)),
  drivableKmWithKnownWidthPct: pct(kmOf(drivable.filter((r) => r.widthKnown)), kmOf(drivable)),
  footpathKm: r2(kmOf(roads.filter((r) => ['footway', 'sidewalk', 'path', 'pedestrian', 'crossing'].includes(r.cls)))),
  stairsKm: r2(kmOf(roads.filter((r) => r.cls === 'steps'))),
  areas: areas.length,
  mappedTrees: trees.length / 2,
  treeRows: lines.filter((l) => l.kind === 'tree_row').length,
  busStops: busStops.length,
  terrainMinM: r2(minH),
  terrainMaxM: r2(maxH),
};

const data: GbData = {
  district: { id: district.id, name: district.name },
  generatedAt: new Date().toISOString(),
  osmDataAsOf: osm.dataAsOf,
  origin: { lat: world.origin.lat, lon: world.origin.lon },
  corners,
  terrain: { cols, rows, cell: TERRAIN_CELL, originX, originY, minH: r2(minH), maxH: r2(maxH), file: 'terrain.bin' },
  boundary: flat(boundary),
  core: flat(core),
  viewpoints,
  buildings, roads, areas, lines, trees, busStops, labels, stats,
};

const outDir = resolve(ROOT, 'public/world', district.id, 'greybox');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'terrain.bin'), Buffer.from(heights.buffer, heights.byteOffset, heights.byteLength));
const json = JSON.stringify(data);
writeFileSync(resolve(outDir, 'greybox.json'), json);
console.log(`Wrote ${outDir}`);
console.log(`  greybox.json ${(json.length / 1e6).toFixed(1)} MB, terrain ${cols} x ${rows} cells of ${TERRAIN_CELL} m`);
console.table(stats);
