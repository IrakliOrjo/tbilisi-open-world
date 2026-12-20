// Steps 0.4b–0.6 (data side): convert the OSM snapshot and elevation tiles into
// the grey-box data set that the 2D debug map and the 3D viewer load.
// Usage: node pipeline/build-greybox.ts [districtId]
// Output: public/world/<id>/greybox/{greybox.json, terrain.bin}
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, districtArg, loadDistrict, loadWorld, osmSnapshotPath } from './lib/config.ts';
import { loadOsm } from './lib/osm.ts';
import type { OsmWay } from './lib/osm.ts';
import { makeProjection } from './lib/projection.ts';
import { TERRAIN_CELL, buildBaseTerrain } from './lib/terrain.ts';
import { AvenueIndex, classify } from './lib/archetypes.ts';
import { loadStreets } from './lib/streets.ts';
import { extractAreas, extractBuildings, flat, num, r2, ringArea, yes } from './lib/features.ts';
import { centroid, pointAlong, pointInRing, polylineLength, signedArea } from '../src/shared/geom.ts';
import type { Pt, Ring } from '../src/shared/geom.ts';
import type { GbData, GbLabel, GbLine, GbRoad, HeightSource } from '../src/shared/greybox.ts';

const world = loadWorld();
const district = loadDistrict(districtArg());
const proj = makeProjection(world);
const osm = loadOsm(osmSnapshotPath(district), proj);


// ---------------------------------------------------------------- terrain
const base = buildBaseTerrain(district, proj);
const hf = base.hf;
const heights = hf.data;
const { cols, rows, originX, originY } = hf.meta;
const { minH, maxH, corners } = base;
const gridMaxX = originX + (cols - 1) * TERRAIN_CELL, gridMaxY = originY + (rows - 1) * TERRAIN_CELL;

// ---------------------------------------------------------------- helpers
const inGrid = ([x, y]: Pt): boolean => x >= originX && x <= gridMaxX && y >= originY && y <= gridMaxY;

// ---------------------------------------------------------------- buildings
const { buildings, footprints } = extractBuildings(osm, hf, resolve(ROOT, 'districts', district.id, 'overrides/buildings.json'), inGrid);
// Step 2.1: the kind of building each footprint was taken for, so the 2D map can show it.
const avenues = new AvenueIndex(loadStreets(osm, resolve(ROOT, 'districts', district.id, 'overrides/streets.json')));
for (const f of footprints) f.b.arch = classify(f, avenues);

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
const areas = extractAreas(osm, inGrid);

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
// Several boundaries side by side are built as one (Vake and Vera): the first is drawn as `boundary`, all of them as `boundaries`.
const boundaries = [district.boundaryRelation].flat().map((id) => {
  const rel = osm.relations.find((r) => r.id === id);
  if (!rel) throw new Error(`Boundary relation ${id} is not in the snapshot`);
  const polys = osm.polygons(rel).sort((a, b) => Math.abs(signedArea(b.outer)) - Math.abs(signedArea(a.outer)));
  if (!polys.length) throw new Error(`Boundary relation ${id} did not close into a ring (is the fetch box too small?)`);
  return polys[0].outer;
});
const boundary = boundaries[0];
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
const inBoundary = solid.filter((f) => boundaries.some((b) => pointInRing(centroid(f.outer), b)));
const drivable = roads.filter((r) => DRIVABLE.has(r.cls));
const kmOf = (rs: GbRoad[]) => rs.reduce((a, r) => a + polylineLength(roadLines.get(r.id)!), 0) / 1000;
const pct = (a: number, b: number) => Math.round((100 * a) / b);
const stats: GbData['stats'] = {
  boundaryAreaKm2: r2(boundaries.reduce((a, b) => a + Math.abs(signedArea(b)), 0) / 1e6),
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
  boundaries: boundaries.map(flat),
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
