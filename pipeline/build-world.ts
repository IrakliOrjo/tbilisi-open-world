// Phase 1: builds the game world for a district from the map snapshot.
// Usage: node pipeline/build-world.ts [districtId]
// Output: public/world/<id>/
//   manifest.json   what there is to load
//   tiles/X_Y.glb   one 128 m tile: asphalt, kerbs, sidewalks, paths, stairs, markings, terrain, and building details (balconies, pipes, …)
//   far.glb         low-detail terrain for the whole area, and the walls and roofs of every building in 512 m blocks
//   overview.json   streets and land cover, for the distant ground picture and the street-name display
//   height.bin      ground height on a 10 m grid
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, districtArg, loadDistrict, loadWorld, osmSnapshotPath } from './lib/config.ts';
import { loadOsm } from './lib/osm.ts';
import { loadBoundaries } from './lib/boundaries.ts';
import { makeProjection } from './lib/projection.ts';
import { buildBaseTerrain } from './lib/terrain.ts';
import { extractAreas, extractBuildings, r2 } from './lib/features.ts';
import type { GbArea } from '../src/shared/greybox.ts';
import { loadFootbridges, loadStreets, offsetLine, solveElevations } from './lib/streets.ts';
import type { Street } from './lib/streets.ts';
import { COVER, buildCover, buildGround, coverAt, levelGround, rasterNormal, sampleRaster, shapeGround, shapeWeight } from './lib/ground.ts';
import { area, bufferLine, clean, difference, grow, intersect, rawRegion, rectRegion, ringRegion, toPolygons, union } from './lib/clip.ts';
import type { Region } from './lib/clip.ts';
import { Mesh, surface, walls } from './lib/mesh.ts';
import type { Rgb } from './lib/mesh.ts';
import { writeGlb } from './lib/glb.ts';
import type { GlbMesh } from './lib/glb.ts';
import { buildBridge, buildBusLane, buildLaneLines, buildSteps, buildStopLine, buildZebra, stepsOutline } from './lib/details.ts';
import { ARCHETYPES, AvenueIndex, FootprintIndex, classify } from './lib/archetypes.ts';
import type { Archetype } from './lib/archetypes.ts';
import { buildBuilding, lookOf } from './lib/buildings.ts';
import type { Paint, ShopName, SignSpot, Surroundings } from './lib/buildings.ts';
import { SPECIES, Spacing, arcOf, lineAt, placeStreetLife } from './lib/streetlife.ts';
import type { Furniture, Tree } from './lib/streetlife.ts';
import { bakeFurniture } from './lib/furniture.ts';
import { findIslands } from './lib/islands.ts';
import { loadLandmarks } from './lib/landmarks.ts';
import { loadCafes } from './lib/cafes.ts';
import { bakePier, lineOutline } from './lib/piers.ts';
import { findRopeways } from './lib/ropeways.ts';
import { buildNav } from './lib/nav.ts';
import { Gorges, buildTimberBridge } from './lib/gorge.ts';
import type { Solid } from './lib/furniture.ts';
import type { Footprint } from './lib/features.ts';
import { centroid, oriented, pointInRing, polylineLength, signedArea } from '../src/shared/geom.ts';
import type { Pt, Ring } from '../src/shared/geom.ts';

const CURB = 0.15; // kerb height, metres
const CURB_WIDTH = 0.18;
const CORNER_RADIUS = 2.5; // kerb radius at street corners
/** Under a tramway's ropes: how far to each side a cabin swings, and how far below the rope its floor hangs (with room to spare). */
const CABIN_ROOM = 6, CABIN_DROP = 7;
const NEAR_MARGIN = 130; // detailed tiles extend this far beyond the district boundary
const FAR_CELL = 16;
const CHUNK = 4; // buildings are grouped into blocks of this many tiles a side
// Every ground surface is split to the same edge length, so neighbouring
// surfaces share their edge points and no gaps open between them.
const MAX_EDGE = 8;

const t0 = performance.now();
const world = loadWorld();
const district = loadDistrict(districtArg());
const proj = makeProjection(world);
const osm = loadOsm(osmSnapshotPath(district), proj);
const TILE = world.tileSize;

// ---------------------------------------------------------------- ground
const base = buildBaseTerrain(district, proj);
const bm = base.hf.meta;
const X0 = bm.originX, Y0 = bm.originY, X1 = X0 + (bm.cols - 1) * bm.cell, Y1 = Y0 + (bm.rows - 1) * bm.cell;
const inGrid = ([x, y]: Pt): boolean => x >= X0 && x <= X1 && y >= Y0 && y <= Y1;
// The part of the map where streets, buildings and trees are put: all of it but the land the district leaves bare.
const bare = (district.bareLand ?? []).map((r) => r.map(([lon, lat]) => proj.toLocal(lon, lat)));
const inMap = (p: Pt): boolean => inGrid(p) && !bare.some(([a, b]) => p[0] >= a[0] && p[0] <= b[0] && p[1] >= a[1] && p[1] <= b[1]);

const streets = loadStreets(osm, resolve(ROOT, 'districts', district.id, 'overrides/streets.json')).filter((s) => s.pts.some(inMap))
  // (A spiral stair climbs over itself: the stair builder cannot make one.)
  .filter((s) => osm.ways.get(s.id)?.tags?.steps !== 'spiral');
// Heights in two passes. Streets for cars come first and shape the ground;
// paths, stairs and sidewalks are then solved on that reshaped ground and
// pinned to the streets wherever they meet them, so a stair ends level with its street.
const driving = streets.filter((s) => s.kind === 'drive'), walking = streets.filter((s) => s.kind !== 'drive');
// Through streets are graded first; yard and service lanes are then laid on the land those streets have corrected.
const through = driving.filter((s) => s.cls !== 'service'), lanes = driving.filter((s) => s.cls === 'service');
const streetNodes = solveElevations(through, (x, y) => base.hf.sample(x, y));
const throughGround = buildGround(base.hf, through);
for (const [id, z] of solveElevations(lanes, (x, y) => sampleRaster(throughGround, x, y), streetNodes, through)) streetNodes.set(id, z);
const roadGround = buildGround(base.hf, driving);
// Ground shaped by hand (districts/<id>/overrides/ground.json): a terrace cut into a slope, a ramp. Each patch is an
// outline in map metres and the height inside it: `level`, or `from`/`to` with `levels` for an even slope between two
// points. With `rel` the heights are measured from the ground at that point as the streets leave it. `margin` is how far
// the land takes to blend back (2 m unless given). `guide` patches only steer the paths and stairs that cross them.
interface GroundPatch { ring: Pt[]; margin: number; guide: boolean; level: (x: number, y: number) => number }
const groundPatches: GroundPatch[] = [];
/** Whether a point lies in or within a few metres of ground shaped by hand. */
const shapedNear = (x: number, y: number): boolean => groundPatches.some((g) => !g.guide && shapeWeight(g.ring, g.margin + 4, x, y) > 0);
{
  const file = resolve(ROOT, 'districts', district.id, 'overrides/ground.json');
  type Raw = { ring: Pt[]; level?: number; from?: Pt; to?: Pt; levels?: [number, number]; rel?: Pt; margin?: number; guide?: boolean };
  const raw = existsSync(file) ? ((JSON.parse(readFileSync(file, 'utf8')) as { patches?: Raw[] }).patches ?? []) : [];
  for (const p of raw) {
    if (!(p.ring?.length >= 3)) continue;
    const zero = p.rel ? sampleRaster(roadGround, p.rel[0], p.rel[1]) : 0;
    if (p.from && p.to && p.levels) {
      const [ax, ay] = p.from, ex = p.to[0] - ax, ey = p.to[1] - ay, l2 = ex * ex + ey * ey || 1, [za, zb] = p.levels;
      groundPatches.push({ ring: p.ring, margin: p.margin ?? 2, guide: !!p.guide, level: (x, y) => zero + za + (zb - za) * Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l2)) });
    } else if (typeof p.level === 'number') {
      const level = zero + p.level;
      groundPatches.push({ ring: p.ring, margin: p.margin ?? 2, guide: !!p.guide, level: () => level });
    }
  }
  if (groundPatches.length) console.log(`ground shaped by hand: ${groundPatches.length} patches`);
}
const patched = (h: number, x: number, y: number): number => {
  for (const p of groundPatches) {
    const k = shapeWeight(p.ring, p.margin, x, y);
    if (k > 0) h += k * (p.level(x, y) - h);
  }
  return h;
};
// Gorges (districts/<id>/overrides/gorges.json): cut out of the land along an exact outline, not shaped into the ground grid.
// `landH` is the land with none of them in it; `H`, further down, is the ground as it is, floor and all.
let landH = (x: number, y: number): number => patched(sampleRaster(roadGround, x, y), x, y);
const gorges = new Gorges(resolve(ROOT, 'districts', district.id, 'overrides/gorges.json'), (x, y) => landH(x, y));
if (gorges.list.length) console.log(`gorges: ${gorges.list.length} outlines`);
solveElevations(walking, (x, y) => gorges.height(x, y), streetNodes);
const ground = buildGround(base.hf, streets.filter((s) => s.kind === 'drive' || !gorges.carries(s.pts)));
for (const p of groundPatches) if (!p.guide) shapeGround(ground, p.ring, p.level, p.margin);
// Lakes and big ponds: the elevation data is too coarse to know where a shore is, so the water would hang below a
// bank on one side and drown a slope on the other. The land along the whole shore is brought to a little above one
// water level (the lower part of what the data says the shore is), blending back into the hillside.
const LAKE_FREEBOARD = 0.35, LAKE_SHORE = 9, LAKE_ROAD_NEAR = 70, LAKE_BELOW_ROAD = 3;
/** `at`: the height of the water where it is not the same everywhere (a river falls). */
const lakes: { id: number; ring: Ring; level: number; at?: (x: number, y: number) => number }[] = [];
for (const way of osm.ways.values()) {
  const t = way.tags;
  if (t?.natural !== 'water' || !['lake', 'pond', 'reservoir'].includes(t.water ?? '') || t.intermittent === 'yes') continue;
  const ring = osm.ring(way);
  if (!ring || Math.abs(signedArea(ring)) < 3000 || !ring.every(inGrid)) continue;
  const shore = ring.map(([x, y]) => sampleRaster(ground, x, y)).sort((a, b) => a - b);
  // A road that runs along the shore was laid above the water: keep the water a few metres below the lowest of it.
  let road = Infinity;
  for (const s of driving) for (const [x, y] of s.pts) if (ring.some(([rx, ry]) => Math.hypot(x - rx, y - ry) < LAKE_ROAD_NEAR)) road = Math.min(road, sampleRaster(ground, x, y));
  const level = Math.min(shore[Math.floor(shore.length * 0.25)], road - LAKE_BELOW_ROAD);
  shapeGround(ground, ring, () => level + LAKE_FREEBOARD, LAKE_SHORE);
  lakes.push({ id: way.id, ring, level });
  console.log(`lake ${t.name ?? way.id}: shore ${shore[0].toFixed(1)} to ${shore[shore.length - 1].toFixed(1)} m on the data, lowest road beside it ${road.toFixed(1)} m, water at ${level.toFixed(1)} m`);
}
// Rivers: the Mtkvari's water is one outline many kilometres long, so its middle lies off the map and the areas step
// below passes it by. The part inside the map is kept, at one level a few metres under the lowest embankment road
// beside it, and the ground under it is brought down to that level as for a lake. Over a long stretch one level is wrong
// at one end or the other: `rivers` in overrides/ground.json gives a river's fall by its id, as `from`, `to` (map metres)
// and `levels` (metres above the sea) at the two; it is level above the first and below the second.
const RIVER_BELOW_ROAD = 5, RIVER_ROAD_NEAR = 80;
const riverAreas: GbArea[] = [];
{
  const mapRect = rectRegion(X0, Y0, X1, Y1);
  const isRiver = (t: Record<string, string> | undefined): boolean => t?.natural === 'water' && t.water === 'river';
  const found: { id: number; name?: string; nameEn?: string; poly: { outer: Ring; holes: Ring[] } }[] = [];
  for (const way of osm.ways.values()) {
    const ring = isRiver(way.tags) ? osm.ring(way) : null;
    if (ring) found.push({ id: way.id, name: way.tags!.name, nameEn: way.tags!['name:en'], poly: { outer: ring, holes: [] } });
  }
  for (const rel of osm.relations) {
    if (rel.tags?.type === 'multipolygon' && isRiver(rel.tags)) for (const poly of osm.polygons(rel)) found.push({ id: rel.id, name: rel.tags.name, nameEn: rel.tags['name:en'], poly });
  }
  const file = resolve(ROOT, 'districts', district.id, 'overrides/ground.json');
  const falls = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { rivers?: Record<string, { from: Pt; to: Pt; levels: [number, number] }> }).rivers ?? {} : {};
  for (const f of found) {
    // A river the areas step already keeps (its middle on the map) is left to it.
    if (inGrid(centroid(f.poly.outer))) continue;
    let region = ringRegion(f.poly.outer);
    for (const h of f.poly.holes) region = difference(region, ringRegion(h));
    for (const piece of toPolygons(intersect(region, mapRect))) {
      if (Math.abs(signedArea(piece.outer)) < 3000) continue;
      let road = Infinity;
      for (const st of driving) for (const [x, y] of st.pts) if (piece.outer.some(([rx, ry]) => Math.hypot(x - rx, y - ry) < RIVER_ROAD_NEAR)) road = Math.min(road, sampleRaster(ground, x, y));
      const shore = piece.outer.map(([x, y]) => sampleRaster(ground, x, y)).sort((a, b) => a - b);
      const level = Math.min(shore[Math.floor(shore.length * 0.25)], road - RIVER_BELOW_ROAD);
      const fall = falls[f.id];
      let at: ((x: number, y: number) => number) | undefined;
      if (fall) {
        const [ax, ay] = fall.from, ex = fall.to[0] - ax, ey = fall.to[1] - ay, l2 = ex * ex + ey * ey || 1, [za, zb] = fall.levels;
        at = (x, y) => za + (zb - za) * Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l2));
      }
      shapeGround(ground, piece.outer, (x, y) => (at?.(x, y) ?? level) + LAKE_FREEBOARD, LAKE_SHORE);
      lakes.push({ id: f.id, ring: piece.outer, level, at });
      riverAreas.push({ id: f.id, kind: 'water', name: f.name, nameEn: f.nameEn, outer: piece.outer.flat(), holes: piece.holes.length ? piece.holes.map((h) => h.flat()) : undefined });
      console.log(`river ${f.name ?? f.id}: ${Math.round(Math.abs(signedArea(piece.outer)) / 1000)}k m² on the map, lowest road beside it ${road.toFixed(1)} m, water at ${fall ? fall.levels.map((z) => z.toFixed(1)).join(' falling to ') : level.toFixed(1)} m`);
    }
  }
}
landH = (x, y) => sampleRaster(ground, x, y);
const H = (x: number, y: number): number => gorges.height(x, y);
const footbridges = loadFootbridges(osm, resolve(ROOT, 'districts', district.id, 'overrides/streets.json'), H);
if (footbridges.length) console.log(`footbridges: ${footbridges.length} decks and stairs`);
/** Footbridges drawn here, as plain timber ones (`"deck": "timber"`); the others are drawn by a landmark. */
const timber = new Set(footbridges.filter((s) => s.timber).map((s) => s.id));
const N =(x: number, y: number): [number, number, number] => rasterNormal(ground, x, y);

const areas = [...riverAreas, ...extractAreas(osm, inGrid)];
// Paving laid by hand (districts/<id>/overrides/paving.json): a forecourt or a yard the map leaves as bare ground.
// Each is an outline in map metres; it is paved like the sidewalks and raised with them, and no tree is planted on it.
const handPaved: Pt[][] = [];
/** With `"as": "setts"`: stone setts laid flush with the ground, slopes and all, with no kerb (a park plaza, a faced bank). */
const handSetts: Pt[][] = [];
/** With `"as": "island"`: a raised island in the carriageway, cut out of the asphalt (the strip of trees between an avenue and its lay-by). */
const handIslands: Pt[][] = [];
/** With `"as": "striped"`: nothing is paved; the kerbs inside the outline are painted black and white, a metre each. */
const stripedKerbs: Pt[][] = [];
{
  const file = resolve(ROOT, 'districts', district.id, 'overrides/paving.json');
  if (existsSync(file)) {
    for (const a of (JSON.parse(readFileSync(file, 'utf8')) as { areas?: { ring: Pt[]; as?: string }[] }).areas ?? []) {
      if (a.ring?.length >= 3) (a.as === 'setts' ? handSetts : a.as === 'island' ? handIslands : a.as === 'striped' ? stripedKerbs : handPaved).push(a.ring);
    }
  }
  [...handPaved, ...handSetts].forEach((ring, i) => areas.push({ id: -1000 - i, kind: 'plaza', outer: ring.flatMap(([x, y]) => [x, y]) }));
}
const ringOf = (f: number[]): Ring => {
  const r: Ring = [];
  for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]);
  return r;
};
const COVER_OF: Record<string, number | undefined> = {
  park: COVER.grass, green: COVER.grass, pitch: COVER.grass, cemetery: COVER.grass, wood: COVER.wood,
  play: COVER.bare, construction: COVER.bare,
};
const { footprints } = extractBuildings(osm, { sample: landH }, resolve(ROOT, 'districts', district.id, 'overrides/buildings.json'), inMap);
// Hand-built landmarks (Phase 4), and the ground some of them need levelled first.
const { landmarks, pads, pits } = await loadLandmarks(district.id);
/** Holes hand-built landmarks dig in the ground: nothing of the ground is drawn inside them. */
const pitRings: Pt[][] = [];
for (const f of footprints) {
  for (const pad of pads[`${f.b.rel ? 'r' : 'w'}${f.b.id}`]?.(f, H) ?? []) levelGround(ground, pad.ring, pad.level, 4);
  pitRings.push(...(pits[`${f.b.rel ? 'r' : 'w'}${f.b.id}`]?.(f) ?? []));
}
// Unmapped ground is bare earth around buildings and streets, rough grass everywhere else.
const builtUp: { x: number; y: number; r: number }[] = [];
for (const f of footprints) {
  const c = centroid(f.outer);
  builtUp.push({ x: c[0], y: c[1], r: Math.sqrt(f.area / Math.PI) + 22 });
}
for (const s of streets) {
  if (s.kind !== 'drive') continue;
  for (const [x, y] of s.line) builtUp.push({ x, y, r: 18 });
}
// Cover drawn by hand where the map has it wrong or leaves it out (a forest no one mapped): drawn over the mapped areas.
const handCover: { kind: number; outer: number[] }[] = [];
{
  const file = resolve(ROOT, 'districts', district.id, 'overrides/cover.json');
  if (existsSync(file)) {
    for (const a of (JSON.parse(readFileSync(file, 'utf8')) as { areas?: { cover: keyof typeof COVER; ring: Pt[] }[] }).areas ?? []) {
      if (!(a.cover in COVER) || a.cover === 'water') throw new Error(`cover.json: unknown cover "${a.cover}"`);
      handCover.push({ kind: COVER[a.cover], outer: a.ring.flat() });
    }
  }
}
const cover = buildCover(ground, [...areas.filter((a) => COVER_OF[a.kind] !== undefined).map((a) => ({ kind: COVER_OF[a.kind]!, outer: a.outer, holes: a.holes })), ...handCover], builtUp);
console.log(`ground: ${ground.cols} x ${ground.rows} cells of ${ground.cell} m, ${streets.length} streets (${((performance.now() - t0) / 1000).toFixed(1)} s)`);

// ---------------------------------------------------------------- tiles
const tileOf = (v: number): number => Math.floor(v / TILE);
const key = (ix: number, iy: number): string => `${ix}_${iy}`;
const IX0 = tileOf(X0), IX1 = tileOf(X1 - 0.01), IY0 = tileOf(Y0), IY1 = tileOf(Y1 - 0.01);

// The neighbourhoods built in detail, each under its own name from the map (the game names the one the player is in).
const areasBuilt = loadBoundaries(district, osm, proj);
const boundaries = areasBuilt.map((a) => a.ring);
const inBoundary = (p: [number, number]): boolean => boundaries.some((b) => pointInRing(p, b));
// Beyond the boundary, the places the district names (a lake up the hill and the road to it) are built in detail too.
const zoneRegions = (district.detailZones ?? []).flatMap((z) => z.ways.map((id) => {
  const way = osm.ways.get(id);
  if (!way) throw new Error(`Detail zone "${z.name}": way ${id} is not in the snapshot`);
  const ring = osm.ring(way);
  return ring ? grow(ringRegion(ring), z.margin) : bufferLine(osm.line(way), z.margin);
}));
const nearZone = union(...boundaries.map((b) => grow(ringRegion(b), NEAR_MARGIN)), ...zoneRegions);
const nearTiles: [number, number][] = [];
for (let iy = IY0; iy <= IY1; iy++) {
  for (let ix = IX0; ix <= IX1; ix++) {
    const x0 = ix * TILE, y0 = iy * TILE;
    if (x0 < X0 || y0 < Y0 || x0 + TILE > X1 || y0 + TILE > Y1) continue;
    if (area(intersect(rectRegion(x0, y0, x0 + TILE, y0 + TILE), nearZone)) > 1) nearTiles.push([ix, iy]);
  }
}

// ---------------------------------------------------------------- what lies in each tile
interface Item {
  /** carriageway, paved strip beside a street, mapped sidewalk line, paved path, dirt path, stairs */
  kind: 'road' | 'pave' | 'sidewalk' | 'path' | 'dirt' | 'steps';
  line: Pt[];
  half: number;
  street: Street;
}
const SEARCH = CORNER_RADIUS + 8;
const index = new Map<string, Item[]>();
const polyIndex = new Map<string, { kind: string; region: Region; level?: number; at?: (x: number, y: number) => number }[]>();
const put = <K, T>(map: Map<K, T[]>, k: K, v: T): void => {
  let list = map.get(k);
  if (!list) map.set(k, (list = []));
  list.push(v);
};
function addItem(item: Item): void {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of item.line) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = item.half + SEARCH;
  for (let ix = tileOf(x0 - pad); ix <= tileOf(x1 + pad); ix++) for (let iy = tileOf(y0 - pad); iy <= tileOf(y1 + pad); iy++) put(index, key(ix, iy), item);
}
for (const s of streets) {
  if (s.kind === 'drive') {
    if (s.bridge) continue;
    addItem({ kind: 'road', line: offsetLine(s.pts, (s.halfL - s.halfR) / 2), half: (s.halfL + s.halfR) / 2, street: s });
    if (s.paveL > s.halfL + 0.01 || s.paveR > s.halfR + 0.01) {
      addItem({ kind: 'pave', line: offsetLine(s.pts, (s.paveL - s.paveR) / 2), half: (s.paveL + s.paveR) / 2, street: s });
    }
  } else if (s.kind === 'sidewalk') addItem({ kind: 'sidewalk', line: s.pts, half: s.halfL, street: s });
  else if (s.kind === 'steps') addItem({ kind: 'steps', line: stepsOutline(s), half: 0, street: s });
  else addItem({ kind: s.dirt ? 'dirt' : 'path', line: s.pts, half: s.halfL, street: s });
}
// Bus-stop platforms in the middle of an avenue: raised like the sidewalks (their outlines join the ground below, once the lanes are known).
const islands = findIslands(osm, proj, streets);
// Mapped areas that are paved or water.
for (const a of areas) {
  if (a.kind !== 'parking' && a.kind !== 'plaza' && a.kind !== 'water') continue;
  const outer = ringOf(a.outer);
  let region = ringRegion(outer);
  for (const h of a.holes ?? []) region = difference(region, ringRegion(ringOf(h)));
  const lake = a.kind === 'water' ? lakes.find((l) => l.id === a.id) : undefined;
  let level = lake?.level;
  if (a.kind === 'water') {
    if (level === undefined) {
      level = Infinity;
      for (const [x, y] of outer) level = Math.min(level, H(x, y));
      level -= 0.1;
    }
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  for (let ix = tileOf(x0 - SEARCH); ix <= tileOf(x1 + SEARCH); ix++) for (let iy = tileOf(y0 - SEARCH); iy <= tileOf(y1 + SEARCH); iy++) put(polyIndex, key(ix, iy), { kind: a.kind, region, level, at: lake?.at });
}

for (const [rings, kind] of [[handPaved, 'pavement'], [handSetts, 'setts']] as const) {
  for (const ring of rings) {
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), region = ringRegion(ring);
    for (let ix = tileOf(Math.min(...xs) - SEARCH); ix <= tileOf(Math.max(...xs) + SEARCH); ix++) {
      for (let iy = tileOf(Math.min(...ys) - SEARCH); iy <= tileOf(Math.max(...ys) + SEARCH); iy++) put(polyIndex, key(ix, iy), { kind, region });
    }
  }
}

/** The parts of a line that pass near a rectangle. */
function runs(line: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] | null = null;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    if (Math.max(a[0], b[0]) >= x0 && Math.min(a[0], b[0]) <= x1 && Math.max(a[1], b[1]) >= y0 && Math.min(a[1], b[1]) <= y1) {
      if (!cur) out.push((cur = [a]));
      cur.push(b);
    } else cur = null;
  }
  return out;
}

// ---------------------------------------------------------------- markings: where lines stop
const driveMain = streets.filter((s) => s.kind === 'drive' && s.cls !== 'service' && !s.bridge);
const nodeUse = new Map<number, { s: Street; i: number }[]>();
for (const s of driveMain) s.nodeIds.forEach((id, i) => put(nodeUse, id, { s, i }));
const arcAt = (s: Street): number[] => {
  const arc = [0];
  for (let i = 1; i < s.pts.length; i++) arc.push(arc[i - 1] + Math.hypot(s.pts[i][0] - s.pts[i - 1][0], s.pts[i][1] - s.pts[i - 1][1]));
  return arc;
};
const zebraNodes = new Set<number>();
for (const n of osm.nodes.values()) {
  const t = n.tags;
  if (!t || t.highway !== 'crossing') continue;
  if (t.crossing === 'unmarked' || t.crossing === 'no' || t['crossing:markings'] === 'no') continue;
  zebraNodes.add(n.id);
}
function lineGaps(s: Street): [number, number][] {
  const arc = arcAt(s), gaps: [number, number][] = [];
  s.nodeIds.forEach((id, i) => {
    if (zebraNodes.has(id)) gaps.push([arc[i] - 2.5, arc[i] + 2.5]);
    const others = (nodeUse.get(id) ?? []).filter((u) => u.s !== s);
    if (!others.length) return;
    const end = i === 0 || i === s.pts.length - 1;
    // Two ways meeting end to end are the same street carrying on.
    if (end && others.length === 1 && (others[0].i === 0 || others[0].i === others[0].s.pts.length - 1)) return;
    const clear = Math.min(16, Math.max(...others.map((u) => Math.max(u.s.halfL, u.s.halfR))) + 3.5);
    gaps.push([arc[i] - clear, arc[i] + clear]);
  });
  return gaps;
}

// ---------------------------------------------------------------- buildings (Phase 2)
// Park gates. Where a building stands across the way in, a passage is cut through it.
const gates = (district.gates ?? []).map((g) => {
  const [x, y] = proj.toLocal(g.lon, g.lat);
  return { x, y, heading: g.heading, width: g.width, through: g.through ?? 0 };
});
function cutPassages(list: Footprint[]): Footprint[] {
  const out: Footprint[] = [];
  for (const f of list) {
    let region: Region | null = null;
    for (const g of gates) {
      if (!g.through || f.b.minH > 3) continue;
      const a = (g.heading * Math.PI) / 180, dx = Math.sin(a), dy = Math.cos(a), hw = g.width / 2;
      const at = (along: number, side: number): Pt => [g.x + dx * along + dy * side, g.y + dy * along - dx * side];
      const gap = ringRegion([at(-1, -hw), at(-1, hw), at(g.through, hw), at(g.through, -hw)]);
      let whole = ringRegion(f.outer);
      for (const h of f.holes) whole = difference(whole, ringRegion(h));
      if (area(intersect(region ?? whole, gap)) > 1) region = difference(region ?? whole, gap);
    }
    if (!region) { out.push(f); continue; }
    for (const piece of toPolygons(region, 4)) {
      const flat = (r: Pt[]): number[] => r.flatMap(([x, y]) => [r2(x), r2(y)]);
      out.push({ ...f, outer: piece.outer, holes: piece.holes, area: Math.abs(signedArea(piece.outer)), b: { ...f.b, outer: flat(piece.outer), holes: piece.holes.map(flat) } });
    }
  }
  return out;
}
const solid = cutPassages(footprints.filter((f) => !f.b.replaced));
const avenues = new AvenueIndex(streets);
const footIndex = new FootprintIndex(solid);
const onAvenue = new Map<Footprint, boolean>();
// Streets a shopfront can face: anything for cars except yard and service lanes.
const streetGrid = new Map<string, { a: Pt; b: Pt; reach: number }[]>();
const GRID = 40;
for (const s of streets) {
  if (s.kind !== 'drive' || s.cls === 'service') continue;
  const reach = Math.max(s.paveL, s.paveR, (s.dual ?? 0) + s.paveR);
  for (let i = 1; i < s.pts.length; i++) {
    const a = s.pts[i - 1], b = s.pts[i];
    for (let x = Math.floor((Math.min(a[0], b[0]) - reach) / GRID); x <= Math.floor((Math.max(a[0], b[0]) + reach) / GRID); x++) {
      for (let y = Math.floor((Math.min(a[1], b[1]) - reach) / GRID); y <= Math.floor((Math.max(a[1], b[1]) + reach) / GRID); y++) put(streetGrid, `${x},${y}`, { a, b, reach });
    }
  }
}
const segmentDistance = (x: number, y: number, a: Pt, b: Pt): number => {
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
  return Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t);
};
const onStreet = (x: number, y: number): boolean =>
  (streetGrid.get(`${Math.floor(x / GRID)},${Math.floor(y / GRID)}`) ?? []).some((g) => segmentDistance(x, y, g.a, g.b) <= g.reach);
// Mapped shops, cafés, offices and the like.
const shopGrid = new Map<string, Pt[]>();
const nameGrid = new Map<string, ShopName[]>();
const georgian = /[\u10a0-\u10ff]/;
/** Sign colours go by trade: 0 food, 1 cafés and restaurants, 2 health, 3 banks and offices, 4 clothes and beauty, 5 the rest. */
const tradeOf = (t: Record<string, string>): number =>
  ['convenience', 'supermarket', 'greengrocer', 'bakery', 'butcher', 'alcohol', 'confectionery', 'deli', 'pastry'].includes(t.shop ?? '') ? 0
    : ['cafe', 'restaurant', 'fast_food', 'bar', 'pub', 'ice_cream'].includes(t.amenity ?? '') ? 1
      : ['pharmacy', 'dentist', 'clinic'].includes(t.amenity ?? '') || ['chemist', 'optician', 'medical_supply'].includes(t.shop ?? '') ? 2
        : t.amenity === 'bank' || t.amenity === 'bureau_de_change' || t.office ? 3
          : ['clothes', 'beauty', 'hairdresser', 'shoes', 'jewelry', 'cosmetics', 'florist', 'boutique'].includes(t.shop ?? '') ? 4 : 5;
let shopCount = 0;
for (const n of osm.nodes.values()) {
  const t = n.tags;
  if (!t || !(t.shop || t.office || t.craft || ['cafe', 'restaurant', 'fast_food', 'bar', 'pub', 'pharmacy', 'bank', 'dentist', 'clinic', 'ice_cream', 'bureau_de_change'].includes(t.amenity ?? ''))) continue;
  const p = proj.toLocal(n.lon, n.lat);
  if (!inGrid(p)) continue;
  put(shopGrid, `${Math.floor(p[0] / GRID)},${Math.floor(p[1] / GRID)}`, p);
  shopCount++;
  // What the sign says: the Georgian name, with the Latin one under it when the map has both.
  const name = (t['name:ka'] ?? t.name ?? '').trim();
  if (name && name.length <= 34) {
    const latin = (t['name:en'] ?? (t.name && !georgian.test(t.name) ? t.name : '')).trim();
    const sub = georgian.test(name) && latin && latin !== name && latin.length <= 34 ? latin : undefined;
    put(nameGrid, `${Math.floor(p[0] / GRID)},${Math.floor(p[1] / GRID)}`, { id: n.id, p, name, sub, kind: tradeOf(t) });
  }
}
// Lanes and paths that run through buildings at street level: each opens an archway (step: yard entrances).
const passageLines: { pts: Pt[]; half: number; box: [number, number, number, number] }[] = [];
for (const s of streets) {
  const t = osm.ways.get(s.id)?.tags;
  if (!t || !(t.tunnel === 'building_passage' || t.tunnel === 'covered' || t.covered === 'yes')) continue;
  const xs = s.pts.map((p) => p[0]), ys = s.pts.map((p) => p[1]);
  passageLines.push({ pts: s.pts, half: (s.halfL + s.halfR) / 2, box: [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3] });
}
console.log(`passages through buildings: ${passageLines.length} on the map`);
const surroundings: Surroundings = {
  passages(f) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of f.outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return passageLines.filter((l) => l.box[0] <= x1 && l.box[2] >= x0 && l.box[1] <= y1 && l.box[3] >= y0);
  },
  ground: landH,
  footbridge: (id) => footbridges.find((s) => s.id === id),
  neighbour: (p, self) => footIndex.at(p, self)?.b.h ?? 0,
  facesStreet(p, nx, ny, self) {
    for (let t = 2.5; t <= 32; t += 2.5) {
      const x = p[0] + nx * t, y = p[1] + ny * t;
      if (footIndex.at([x, y], self)) return false;
      if (onStreet(x, y)) return true;
    }
    return false;
  },
  shopsAlong(a, b) {
    let n = 0;
    for (let x = Math.floor((Math.min(a[0], b[0]) - 6) / GRID); x <= Math.floor((Math.max(a[0], b[0]) + 6) / GRID); x++) {
      for (let y = Math.floor((Math.min(a[1], b[1]) - 6) / GRID); y <= Math.floor((Math.max(a[1], b[1]) + 6) / GRID); y++) {
        for (const q of shopGrid.get(`${x},${y}`) ?? []) if (segmentDistance(q[0], q[1], a, b) <= 6) n++;
      }
    }
    return n;
  },
  shopNames(a, b) {
    const out: ShopName[] = [];
    for (let x = Math.floor((Math.min(a[0], b[0]) - 9) / GRID); x <= Math.floor((Math.max(a[0], b[0]) + 9) / GRID); x++) {
      for (let y = Math.floor((Math.min(a[1], b[1]) - 9) / GRID); y <= Math.floor((Math.max(a[1], b[1]) + 9) / GRID); y++) {
        for (const q of nameGrid.get(`${x},${y}`) ?? []) if (segmentDistance(q.p[0], q.p[1], a, b) <= 9) out.push(q);
      }
    }
    return out;
  },
  onAvenue(f) {
    let v = onAvenue.get(f);
    if (v === undefined) onAvenue.set(f, (v = avenues.fronts(f.outer)));
    return v;
  },
};

const nearKeys = new Set(nearTiles.map(([ix, iy]) => key(ix, iy)));
const buildingTile = new Map<string, Footprint[]>();
for (const f of solid) {
  const c = centroid(f.outer);
  put(buildingTile, key(tileOf(c[0]), tileOf(c[1])), f);
}
interface Chunk { walls: Mesh; roofs: Mesh; wallRanges: Record<string, [number, number]>; roofRanges: Record<string, [number, number]> }
const chunks = new Map<string, Chunk>();
const open = { steel: new Mesh(true, false, true), glass: new Mesh(true, false, true) };
const tileDetail = new Map<string, { detail: Mesh; glaze: Mesh; rail: Mesh }>();
const detailOf = (k: string): { detail: Mesh; glaze: Mesh; rail: Mesh } => {
  let d = tileDetail.get(k);
  if (!d) tileDetail.set(k, (d = { detail: new Mesh(true, false, true), glaze: new Mesh(true, true), rail: new Mesh(true, true) }));
  return d;
};
const signClaims: SignSpot[] = [];
/** Solid boxes hand-built landmarks put outside their outlines; sorted into tiles with the street furniture. */
const landmarkSolids: Solid[] = [];
/** Graffiti and posters hand-built landmarks paint on their walls; sorted into tiles with the boards. */
const landmarkPaint: Paint[] = [];
const archCount: Record<string, number> = {};
/** Every building standing on the ground, for the game's "what is this building" key. */
const listed: { id: string; host?: string; kind: Archetype; levels?: number; h: number; name?: string; addr?: string; outer: number[] }[] = [];
const osmKey = (f: Footprint): string => `${f.b.rel ? 'r' : 'w'}${f.b.id}`;
for (const [k, list] of buildingTile) {
  const [tx, ty] = k.split('_').map(Number);
  const ck = key(Math.floor(tx / CHUNK), Math.floor(ty / CHUNK));
  let chunk = chunks.get(ck);
  if (!chunk) chunks.set(ck, (chunk = { walls: new Mesh(true, true), roofs: new Mesh(true), wallRanges: {}, roofRanges: {} }));
  const near = nearKeys.has(k) ? detailOf(k) : null;
  const w0 = chunk.walls.idx.length, r0 = chunk.roofs.idx.length;
  for (const f of list) {
    const arch: Archetype = classify(f, avenues);
    if (!f.host) archCount[arch] = (archCount[arch] ?? 0) + 1;
    if (f.b.minH < 3) {
      const t = (f.host ?? f).tags, addr = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
      listed.push({
        id: osmKey(f), host: f.host ? osmKey(f.host) : undefined, kind: arch, levels: f.b.levels, h: Math.round(f.b.h * 10) / 10,
        name: t['name:en'] ?? t.name, addr: addr || undefined, outer: f.outer.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]),
      });
    }
    const meshes = { walls: chunk.walls, roofs: chunk.roofs, detail: near?.detail ?? null, glaze: near?.glaze ?? null, rail: near?.rail ?? null, signs: signClaims, solids: landmarkSolids, paint: landmarkPaint, open };
    // A hand-built landmark takes the place of the generated building.
    const landmark = landmarks[osmKey(f)];
    if (landmark) landmark(f, surroundings, meshes, (opts) => buildBuilding(f, lookOf(f, arch), surroundings, meshes, opts));
    else buildBuilding(f, lookOf(f, arch), surroundings, meshes);
  }
  chunk.wallRanges[k] = [w0, chunk.walls.idx.length - w0];
  chunk.roofRanges[k] = [r0, chunk.roofs.idx.length - r0];
}
console.log(`buildings: ${solid.length} in ${chunks.size} blocks, ${shopCount} mapped shops (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
console.log('building types:', ARCHETYPES.map((a) => `${a.id} ${archCount[a.id] ?? 0}`).join(', '));

// ---------------------------------------------------------------- street life (Phase 3)
const life = placeStreetLife({ osm, proj, streets, areas, footIndex, islands, H, cover, extent: [X0, Y0, X1, Y1], zebraNodes, gates });
life.trees = life.trees.filter((t) => inMap([t.x, t.y]));
// Café terraces written by hand: their awnings, tables and planters join the street furniture, their names the shop signs.
const cafes = loadCafes(resolve(ROOT, 'districts', district.id, 'overrides/cafes.json'), footprints, proj, osmKey);
life.furniture.push(...cafes.furniture);
// Things set down by hand (districts/<id>/overrides/props.json): hedge beds, clipped shrubs, café sets, a statue.
// Each has a kind, a place in map metres (x east, y north, as the game's top-left panel shows them) and the way it faces in degrees.
{
  const file = resolve(ROOT, 'districts', district.id, 'overrides/props.json');
  const props = existsSync(file) ? ((JSON.parse(readFileSync(file, 'utf8')) as { props?: (Omit<Furniture, 'heading'> & { heading?: number })[] }).props ?? []) : [];
  const KINDS = new Set(['bench', 'bin', 'fountain', 'planter', 'umbrella', 'table', 'wastepoint', 'bistro', 'hedge', 'shrub', 'statue', 'cone', 'paving', 'wall', 'truss', 'model', 'bed', 'bust', 'monument', 'cube', 'fence', 'pitch']);
  // Trees planted by hand: `species` (plane, broadleaf, pine, cypress) and `height`. Each takes the place of any tree the rules
  // put within `clear` metres of it (5 unless given); `kind: "clear"` only takes trees away.
  const planted: Tree[] = [];
  // A clear with `cars: true` also takes away the cars the rules parked within it (a kerb where nobody parks), and with
  // `trees: false` it leaves the trees standing.
  for (const p of props as unknown as { kind: string; x: number; y: number; species?: string; height?: number; clear?: number; cars?: boolean; trees?: boolean }[]) {
    if (p.kind !== 'tree' && p.kind !== 'clear') continue;
    const r = p.clear ?? 5;
    if (p.cars) life.cars = life.cars.filter((c) => Math.hypot(c.x - p.x, c.y - p.y) >= r);
    if (p.trees !== false) life.trees = life.trees.filter((t) => Math.hypot(t.x - p.x, t.y - p.y) >= r);
    if (p.kind !== 'tree') continue;
    const species = SPECIES[(p.species ?? 'plane') as keyof typeof SPECIES] ?? SPECIES.plane;
    planted.push({ x: p.x, y: p.y, g: H(p.x, p.y), h: p.height ?? 14, species, wood: false, seed: Math.abs(Math.floor(p.x * 7.3 + p.y * 3.1)) % 1000 });
  }
  life.trees.push(...planted);
  // Lamp posts set by hand: `height` is the light's (4 unless given; under 5 m it is a park lantern), `heading` the way an arm points.
  for (const p of props as unknown as { kind: string; x: number; y: number; height?: number; heading?: number }[]) {
    if (p.kind === 'lamp') life.lamps.push({ x: p.x, y: p.y, g: H(p.x, p.y), heading: ((p.heading ?? 0) * Math.PI) / 180, h: p.height ?? 4 });
  }
  for (const p of props as ((typeof props)[number] & { line?: Pt[] })[]) {
    if ((p.kind as string) === 'tree' || (p.kind as string) === 'clear' || (p.kind as string) === 'lamp') continue;
    // A wall may be given as a line of points: one straight piece between each two, facing left of the way it is drawn.
    if ((p.kind === 'wall' || p.kind === 'fence') && p.line && p.line.length >= 2) {
      for (let i = 1; i < p.line.length; i++) {
        const [ax, ay] = p.line[i - 1], [bx, by] = p.line[i], len = Math.hypot(bx - ax, by - ay);
        if (len > 0.05) life.furniture.push({ ...p, x: (ax + bx) / 2, y: (ay + by) / 2, width: len + (p.depth ?? 0.45) * 0.5, heading: Math.atan2(-(by - ay), bx - ax) });
      }
      continue;
    }
    if (!KINDS.has(p.kind) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) { console.warn(`props.json: skipped ${JSON.stringify(p)}`); continue; }
    life.furniture.push({ ...p, heading: ((p.heading ?? 0) * Math.PI) / 180 });
  }
  if (props.length) console.log(`props set down by hand: ${props.length}`);
}
// Nothing tall stands under a bridge: a tree or a lamp there would come up through the deck. (Under a footbridge there is
// a canopy to think of as well.)
const decks = [...driving.filter((s) => s.bridge), ...footbridges.filter((s) => s.kind !== 'steps')];
const underDeck = (x: number, y: number): boolean => decks.some((s) => {
  for (let i = 1; i < s.line.length; i++) {
    const [ax, ay] = s.line[i - 1], ex = s.line[i][0] - ax, ey = s.line[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    if (Math.hypot(x - ax - ex * t, y - ay - ey * t) < Math.max(s.halfL, s.halfR) + (s.kind === 'drive' ? 3 : 8) && s.z[i - 1] + (s.z[i] - s.z[i - 1]) * t - H(x, y) > 1) return true;
  }
  return false;
});
life.trees = life.trees.filter((t) => !gorges.onRock(t.x, t.y) && !gorges.bare(t.x, t.y));
life.lamps = life.lamps.filter((l) => !gorges.onRock(l.x, l.y));
// Railings along the edge of a gorge, but where a bridge starts or a house stands.
{
  const near = (x: number, y: number): boolean => footbridges.some((s) => s.line.some((b, i) => i > 0 && segmentDistance(x, y, s.line[i - 1], b) < s.halfL + 0.5));
  const steps = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]];
  for (const line of gorges.rails((x, y) => !near(x, y) && !onStreet(x, y) && !steps.some(([dx, dy]) => footIndex.at([x + dx, y + dy])))) {
    for (let i = 0; i < line.length - 1; i += 2) {
      const [ax, ay] = line[i], [bx, by] = line[Math.min(i + 2, line.length - 1)];
      life.furniture.push({ kind: 'fence', x: (ax + bx) / 2, y: (ay + by) / 2, width: Math.hypot(bx - ax, by - ay), height: 0.75, heading: Math.atan2(-(by - ay), bx - ax), color: '#2b2f30', color2: '#8b8377' } as Furniture);
    }
  }
}
{
  const trees = life.trees.length, lamps = life.lamps.length;
  life.trees = life.trees.filter((t) => !underDeck(t.x, t.y));
  life.lamps = life.lamps.filter((l) => !underDeck(l.x, l.y));
  console.log(`under bridges: ${trees - life.trees.length} trees and ${lamps - life.lamps.length} lamps left out`);
}
// Aerial tramways whose whole line is built in detail (the one from Vake Park up to Turtle Lake). No tree stands
// tall enough under the ropes to touch a passing cabin: the line runs through a cleared strip, as the real one does.
const { ropeways, report: ropeReport } = findRopeways(osm, H, (p) => nearKeys.has(key(tileOf(p[0]), tileOf(p[1]))));
for (const r of ropeReport) console.log(`aerial tramway ${r}`);
{
  const before = life.trees.length;
  for (const r of ropeways) {
    const pts: number[] = r.tracks.flat();
    life.trees = life.trees.filter((t) => {
      for (let i = 0; i < pts.length; i += 3) {
        if (Math.abs(pts[i] - t.x) > CABIN_ROOM || Math.abs(pts[i + 1] - t.y) > CABIN_ROOM) continue;
        if (Math.hypot(pts[i] - t.x, pts[i + 1] - t.y) < CABIN_ROOM && pts[i + 2] - CABIN_DROP < t.g + t.h) return false;
      }
      return true;
    });
  }
  if (ropeways.length) console.log(`under the tramway ropes: ${before - life.trees.length} trees cleared`);
}
for (const c of cafes.signs) signClaims.push({ ...c, h: c.h + H(c.x, c.y) });
if (cafes.report.length) console.log(`cafés: ${cafes.report.join('; ')}`);
const keyAt = (x: number, y: number): string => key(tileOf(x), tileOf(y));
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** A board with words on it, drawn by the game: where it hangs, its size, the way it faces, what it says. kind 9 is a street name plate. */
interface Board { x: number; y: number; h: number; w: number; ht: number; a: number; t: string; s?: string; k: number; c?: [string, string] }
type Props = { cars: number[]; solids: number[]; boards: Board[]; paint?: Paint[] };
const tileProps = new Map<string, Props>();
const propsOf = (k: string): Props => {
  let p = tileProps.get(k);
  if (!p) tileProps.set(k, (p = { cars: [], solids: [], boards: [] }));
  return p;
};
for (const p of landmarkPaint) {
  const k = keyAt(p.x, p.y);
  if (nearKeys.has(k)) (propsOf(k).paint ??= []).push(p);
}
let furnitureCount = 0;
for (const item of life.furniture) {
  const k = keyAt(item.x, item.y);
  if (!nearKeys.has(k)) continue;
  const d = detailOf(k), solids: Solid[] = [];
  bakeFurniture(item, H, d.detail, d.rail, solids);
  for (const s of solids) propsOf(k).solids.push(r2(s[0]), r2(s[1]), r2(s[2]), r2(s[3]), r2(s[4]), r2(s[5]), r3(s[6]));
  furnitureCount++;
}
// Timber piers on the lakes, from the map (an outline, or a line given a width).
let pierCount = 0;
for (const way of osm.ways.values()) {
  if (way.tags?.man_made !== 'pier') continue;
  const ring = osm.ring(way), line = ring ? null : osm.line(way);
  const pts = ring ?? line!;
  const lake = pts.length >= 2 ? lakes.find((l) => pts.some((q) => pointInRing(q, l.ring))) : undefined;
  if (!lake) continue;
  const outline = ring ?? lineOutline(line!, Number(way.tags.width) || 2.4);
  const [cx, cy] = centroid(outline), k = keyAt(cx, cy);
  if (!nearKeys.has(k)) continue;
  const solids: Solid[] = [];
  bakePier({ id: way.id, outline, water: lake.level, lake: lake.ring }, detailOf(k).detail, solids);
  for (const s of solids) propsOf(k).solids.push(r2(s[0]), r2(s[1]), r2(s[2]), r2(s[3]), r2(s[4]), r2(s[5]), r3(s[6]));
  pierCount++;
}
if (pierCount) console.log(`piers: ${pierCount}`);
for (const s of landmarkSolids) {
  const k = keyAt(s[0], s[1]);
  if (nearKeys.has(k)) propsOf(k).solids.push(r2(s[0]), r2(s[1]), r2(s[2]), r2(s[3]), r2(s[4]), r2(s[5]), r3(s[6]));
}
let carCount = 0;
for (const c of life.cars) {
  const k = keyAt(c.x, c.y);
  if (!nearKeys.has(k)) continue;
  propsOf(k).cars.push(r2(c.x), r2(c.y), r2(c.g), r3(c.heading), r3(c.pitch), c.type, c.color);
  carCount++;
}
// Each named shop gets one board, on the wall nearest to where the map puts it.
const bestClaim = new Map<number, SignSpot>();
for (const c of signClaims) {
  if (cafes.replaced.has(c.id)) continue;
  const b = bestClaim.get(c.id);
  if (!b || c.dist < b.dist) bestClaim.set(c.id, c);
}
const boardSpots = new Spacing(4);
let signCount = 0;
for (const c of bestClaim.values()) {
  const k = keyAt(c.x, c.y);
  if (!nearKeys.has(k) || boardSpots.near(c.x, c.y, 1.2)) continue;
  boardSpots.add(c.x, c.y);
  propsOf(k).boards.push({ x: r2(c.x), y: r2(c.y), h: r2(c.h), w: r2(c.w), ht: r2(c.height), a: r3(Math.atan2(c.nx, c.ny)), t: c.name, s: c.sub, k: c.kind, c: c.colors });
  signCount++;
}
// Street name plates on the walls near every corner (step 3.4).
interface WallEdge { a: Pt; len: number; tx: number; ty: number; nx: number; ny: number }
const wallGrid = new Map<string, WallEdge[]>();
for (const f of solid) {
  if (f.b.minH > 0) continue;
  const ring = oriented(f.outer, true);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 2.2) continue;
    const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
    const edge: WallEdge = { a, len, tx, ty, nx: ty, ny: -tx };
    for (let x = Math.floor((Math.min(a[0], b[0]) - 10) / GRID); x <= Math.floor((Math.max(a[0], b[0]) + 10) / GRID); x++) {
      for (let y = Math.floor((Math.min(a[1], b[1]) - 10) / GRID); y <= Math.floor((Math.max(a[1], b[1]) + 10) / GRID); y++) put(wallGrid, `${x},${y}`, edge);
    }
  }
}
const plateSpots = new Map<string, Spacing>();
let plateCount = 0;
for (const s of driveMain) {
  if (!s.name) continue;
  const arc = arcOf(s.pts), total = arc[arc.length - 1];
  let spots = plateSpots.get(s.name);
  if (!spots) plateSpots.set(s.name, (spots = new Spacing(32)));
  s.nodeIds.forEach((id, i) => {
    const others = (nodeUse.get(id) ?? []).filter((u) => u.s !== s && u.s.name !== s.name);
    if (!others.length) return;
    const clear = Math.max(...others.map((u) => Math.max(u.s.paveL, u.s.paveR))) + 5;
    for (const dir of [1, -1]) {
      const d = arc[i] + dir * clear;
      if (d < 1 || d > total - 1) continue;
      const p = lineAt(s.pts, arc, d);
      for (const side of [1, -1]) {
        const out = (side > 0 ? s.paveL : s.paveR) + 1.5;
        const qx = p.x - p.ty * side * out, qy = p.y + p.tx * side * out;
        let best: { x: number; y: number; e: WallEdge; d: number } | null = null;
        for (const e of wallGrid.get(`${Math.floor(qx / GRID)},${Math.floor(qy / GRID)}`) ?? []) {
          const t = Math.max(0.7, Math.min(e.len - 0.7, (qx - e.a[0]) * e.tx + (qy - e.a[1]) * e.ty));
          const cx = e.a[0] + e.tx * t, cy = e.a[1] + e.ty * t, dist = Math.hypot(qx - cx, qy - cy);
          // The wall must look onto this street.
          const toStreet = Math.hypot(p.x - cx, p.y - cy) || 1;
          if (dist > 9 || ((p.x - cx) * e.nx + (p.y - cy) * e.ny) / toStreet < 0.7) continue;
          if (!best || dist < best.d) best = { x: cx, y: cy, e, d: dist };
        }
        if (!best || !s.name || spots!.near(best.x, best.y, 28)) continue;
        const k = keyAt(best.x, best.y);
        if (!nearKeys.has(k)) continue;
        spots!.add(best.x, best.y);
        propsOf(k).boards.push({
          x: r2(best.x + best.e.nx * 0.06), y: r2(best.y + best.e.ny * 0.06), h: r2(H(best.x, best.y) + 3.0), w: 1.15, ht: 0.36,
          a: r3(Math.atan2(best.e.nx, best.e.ny)), t: s.name, s: s.nameEn, k: 9,
        });
        plateCount++;
      }
    }
  });
}
// Trees and lamps are needed far beyond the detailed tiles, so they go into two files of their own, sorted by tile.
function writeSorted<T extends { x: number; y: number }>(file: string, items: T[], row: (t: T) => number[]): { file: string; count: number; tiles: Record<string, [number, number]> } {
  const byTile = new Map<string, T[]>();
  for (const t of items) put(byTile, keyAt(t.x, t.y), t);
  const tiles: Record<string, [number, number]> = {};
  const data: number[] = [];
  let n = 0;
  for (const [k, list] of byTile) {
    tiles[k] = [n, list.length];
    for (const t of list) data.push(...row(t));
    n += list.length;
  }
  mkdirSync(resolve(ROOT, 'public/world', district.id), { recursive: true });
  writeFileSync(resolve(ROOT, 'public/world', district.id, file), Buffer.from(new Float32Array(data).buffer));
  return { file, count: n, tiles };
}
const treeIndex = writeSorted('trees.bin', life.trees, (t) => [t.x, t.y, t.g, t.h, t.species + (t.wood ? 4 : 0) + t.seed / 1000]);
const lampIndex = writeSorted('lamps.bin', life.lamps, (l) => [l.x, l.y, l.g, l.heading, l.h]);
const bySpecies = [0, 0, 0, 0];
for (const t of life.trees) bySpecies[t.species]++;
console.log(`street life: ${life.trees.length} trees (plane ${bySpecies[0]}, broadleaf ${bySpecies[1]}, pine ${bySpecies[2]}, cypress ${bySpecies[3]}; ${life.trees.filter((t) => t.wood).length} in woods), ` +
  `${life.lamps.length} lamps, ${carCount} parked cars, ${furnitureCount} pieces of furniture, ${signCount} shop signs, ${plateCount} street plates (${((performance.now() - t0) / 1000).toFixed(1)} s)`);

// ---------------------------------------------------------------- lanes and walkways (Phase 7)
const nav = buildNav({
  osm, streets, H, extent: [X0, Y0, X1, Y1], zebraNodes, curb: CURB, footbridges,
  // An island's shelter has people waiting on both sides of it, each lot facing its own buses.
  stops: life.furniture.flatMap((f) => f.kind === 'shelter' || f.kind === 'stop' ? [{ x: f.x, y: f.y, heading: f.heading }]
    : f.kind === 'island' ? [0, Math.PI].map((turn) => ({ x: f.x + Math.sin(f.heading + turn) * 0.25, y: f.y + Math.cos(f.heading + turn) * 0.25, heading: f.heading + turn })) : []),
});
for (const line of nav.report) console.log(line);
writeFileSync(resolve(ROOT, 'public/world', district.id, 'nav.json'), JSON.stringify(nav.file));
writeFileSync(resolve(ROOT, 'public/world', district.id, 'nav.bin'), Buffer.from(nav.points.buffer));
// The islands, trimmed so a bus in the lane beside one clears its kerb.
const BUS_CLEAR = 1.55;
for (const island of [...islands, ...handIslands.map((ring) => ({ ring: oriented(ring, true) }))]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of island.ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  let region = ringRegion(island.ring);
  for (const lane of nav.lanes) {
    if (!lane.some(([x, y]) => x > x0 - 4 && x < x1 + 4 && y > y0 - 4 && y < y1 + 4)) continue;
    region = difference(region, bufferLine(lane, BUS_CLEAR));
  }
  region = clean(region);
  for (let ix = tileOf(x0 - SEARCH); ix <= tileOf(x1 + SEARCH); ix++) for (let iy = tileOf(y0 - SEARCH); iy <= tileOf(y1 + SEARCH); iy++) put(polyIndex, key(ix, iy), { kind: 'island', region });
}
console.log(`bus-stop islands: ${islands.length} (${islands.map((i) => `${Math.hypot(i.b[0] - i.a[0], i.b[1] - i.a[1]).toFixed(0)} m by ${(i.half * 2).toFixed(1)} m`).join(', ')})`);
console.log(`nav: ${nav.file.lanePoints} lane points, ${nav.file.walkPoints} walkway points (${((performance.now() - t0) / 1000).toFixed(1)} s)`);

// ---------------------------------------------------------------- build the tiles
const outDir = resolve(ROOT, 'public/world', district.id);
rmSync(resolve(outDir, 'tiles'), { recursive: true, force: true });
mkdirSync(resolve(outDir, 'tiles'), { recursive: true });

/** Whether a spot lies on a carriageway (bridges aside), give or take `r` metres: no bridge pier may stand there. */
const roadBoxes = driving.filter((s) => !s.bridge).map((s) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of s.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { s, x0, y0, x1, y1 };
});
function onRoad(x: number, y: number, r: number): boolean {
  for (const b of roadBoxes) {
    const reach = Math.max(b.s.halfL, b.s.halfR) + r;
    if (x < b.x0 - reach || x > b.x1 + reach || y < b.y0 - reach || y > b.y1 + reach) continue;
    for (let i = 1; i < b.s.pts.length; i++) {
      const [ax, ay] = b.s.pts[i - 1], ex = b.s.pts[i][0] - ax, ey = b.s.pts[i][1] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
      const left = ex * (y - ay) - ey * (x - ax) > 0;
      if (Math.hypot(x - ax - ex * t, y - ay - ey * t) < (left ? b.s.halfL : b.s.halfR) + r) return true;
    }
  }
  return false;
}

const COVER_COLOR: Rgb[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 0]];
const BANK_COLOR = COVER_COLOR[COVER.bare];
const midTile = (s: Street): string => {
  const p = s.line[Math.floor(s.line.length / 2)];
  return key(tileOf(p[0]), tileOf(p[1]));
};
const byMidTile = new Map<string, Street[]>();
for (const s of streets) if (s.kind === 'steps' || (s.kind === 'drive' && s.bridge)) put(byMidTile, midTile(s), s);
for (const s of footbridges) if (s.kind === 'steps' || timber.has(s.id)) put(byMidTile, midTile(s), s);
const zebrasByTile = new Map<string, { s: Street; i: number }[]>();
for (const s of driveMain) {
  s.nodeIds.forEach((id, i) => {
    if (zebraNodes.has(id)) put(zebrasByTile, key(tileOf(s.pts[i][0]), tileOf(s.pts[i][1])), { s, i });
  });
}
const linesByTile = new Map<string, Street[]>();
for (const s of driveMain) {
  const seen = new Set<string>();
  for (const [x, y] of s.pts) seen.add(key(tileOf(x), tileOf(y)));
  // Each street's lines are painted once, by the tile where it starts.
  put(linesByTile, [...seen][0], s);
}

// Paint that comes with the traffic: stop lines at the lights, BUS on the bus lanes.
const stopLinesByTile = new Map<string, [Pt, Pt][]>(), busLanesByTile = new Map<string, Pt[][]>();
for (const line of nav.stopLines) put(stopLinesByTile, key(tileOf((line[0][0] + line[1][0]) / 2), tileOf((line[0][1] + line[1][1]) / 2)), line);
for (const lane of nav.busLanes) put(busLanesByTile, key(tileOf(lane[0][0]), tileOf(lane[0][1])), lane);

const manifestTiles: { ix: number; iy: number; triangles: number; minH: number; maxH: number }[] = [];
let tileBytes = 0, tileTriangles = 0;
const totals: Record<string, number> = {};

for (const [ix, iy] of nearTiles) {
  const k = key(ix, iy);
  const x0 = ix * TILE, y0 = iy * TILE, x1 = x0 + TILE, y1 = y0 + TILE;
  const rect = rectRegion(x0, y0, x1, y1);
  const items = index.get(k) ?? [];
  const polys = polyIndex.get(k) ?? [];

  const buffers = (kind: Item['kind'], only?: (it: Item) => boolean): Region => {
    const parts: Region[] = [];
    for (const it of items) {
      if (it.kind !== kind || (only && !only(it))) continue;
      const pad = it.half + SEARCH;
      for (const run of runs(it.line, x0 - pad, y0 - pad, x1 + pad, y1 + pad)) parts.push(bufferLine(run, it.half));
    }
    return parts.length ? union(...parts) : [];
  };
  const mapped = (kind: string): Region => union(...polys.filter((p) => p.kind === kind).map((p) => p.region));

  // Carriageway, with rounded kerb corners where streets meet.
  const roadRaw = union(buffers('road'), mapped('parking'));
  // (The islands where buses stop in the middle of an avenue are cut out of it, and stand raised like the sidewalks.)
  const islandsHere = mapped('island');
  const C = difference(clean(grow(grow(roadRaw, CORNER_RADIUS), -CORNER_RADIUS)), islandsHere);
  const Cg = grow(C, CURB_WIDTH);
  const P = clean(union(buffers('pave'), buffers('sidewalk'), islandsHere, mapped('pavement')));
  const T = union(...items.filter((it) => it.kind === 'steps').map((it) => rawRegion(it.line)));
  const W = mapped('water');
  const pathRaw = clean(union(buffers('path'), mapped('plaza')));
  const dirtRaw = clean(buffers('dirt'));

  const raised = difference(difference(P, C), T); // kerb and sidewalk together
  // Setts laid by hand, flush with the ground: they take the place of any path or grass there.
  const S = difference(mapped('setts'), union(C, P, T, W));
  // Carriageways of stone setts. Where one meets a street of asphalt, the asphalt runs through.
  const stones = buffers('road', (it) => it.street.setts === true);
  const G = stones.length ? intersect(C, difference(grow(stones, 1.5), union(buffers('road', (it) => !it.street.setts), mapped('parking')))) : [];
  const regions = {
    asphalt: intersect(difference(C, G), rect),
    cobbles: intersect(G, rect),
    curb: intersect(intersect(raised, Cg), rect),
    sidewalk: intersect(difference(raised, Cg), rect),
    setts: intersect(S, rect),
    footpath: intersect(difference(pathRaw, union(C, P, T, W, S)), rect),
    dirtpath: intersect(difference(dirtRaw, union(C, P, T, W, pathRaw, S)), rect),
    terrain: difference(rect, union(C, P, T, W, pathRaw, dirtRaw, S)),
  };
  // Holes dug by hand-built landmarks (a garage ramp): the ground is left out there, whatever it is.
  const pitsHere = pitRings.filter((ring) => ring.some(([x, y]) => x >= x0 - 1 && x <= x1 + 1 && y >= y0 - 1 && y <= y1 + 1));
  if (pitsHere.length) {
    const hole = union(...pitsHere.map((ring) => ringRegion(ring)));
    for (const name of Object.keys(regions) as (keyof typeof regions)[]) regions[name] = difference(regions[name], hole);
  }

  // In a gorge the ground is drawn at the gorge's floor, apart from the land around it.
  const inGorges: { i: number; regions: typeof regions }[] = [];
  if (gorges.touches(x0, y0, x1, y1)) {
    gorges.list.forEach((g, i) => {
      if (g.raw.bed === 'rock') return; // drawn whole by the gorge itself
      const own = gorges.regionOf(i), part = { ...regions };
      for (const name of Object.keys(regions) as (keyof typeof regions)[]) part[name] = regions[name].length ? intersect(regions[name], own) : [];
      inGorges.push({ i, regions: part });
    });
    const hole = gorges.whole;
    for (const name of Object.keys(regions) as (keyof typeof regions)[]) regions[name] = difference(regions[name], hole);
  }

  const meshes: Record<string, Mesh> = {
    rock: new Mesh(true, false, true), fall: new Mesh(), terrain: new Mesh(true), asphalt: new Mesh(), cobbles: new Mesh(), sidewalk: new Mesh(), curb: new Mesh(), footpath: new Mesh(),
    dirtpath: new Mesh(), water: new Mesh(), steps: new Mesh(), ramp: new Mesh(), marking: new Mesh(), concrete: new Mesh(),
  };
  if (gorges.touches(x0, y0, x1, y1)) {
    for (const { i, regions: part } of inGorges) {
      const height = (x: number, y: number): number => gorges.floor(i, x, y), o = { height, normal: (): [number, number, number] => [0, 1, 0], maxEdge: 2 };
      for (const name of ['footpath', 'dirtpath', 'terrain', 'sidewalk', 'asphalt'] as const) {
        for (const p of toPolygons(part[name], 0.05)) surface(meshes[name], p, name === 'terrain' ? { ...o, color: (x, y) => COVER_COLOR[coverAt(cover, x, y)] } : o);
      }
    }
    gorges.build(rect, (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1, meshes.rock, meshes.water, meshes.fall, meshes.ramp);
  }
  // Everything below lies on the land.
  const H = landH;
  const raisedH = (x: number, y: number): number => H(x, y) + CURB;
  const EPS = 0.02;
  const onBorder = (a: Pt, b: Pt): boolean =>
    (Math.abs(a[0] - x0) < EPS && Math.abs(b[0] - x0) < EPS) || (Math.abs(a[0] - x1) < EPS && Math.abs(b[0] - x1) < EPS) ||
    (Math.abs(a[1] - y0) < EPS && Math.abs(b[1] - y0) < EPS) || (Math.abs(a[1] - y1) < EPS && Math.abs(b[1] - y1) < EPS);

  for (const p of toPolygons(regions.asphalt)) surface(meshes.asphalt, p, { height: H, normal: N, maxEdge: MAX_EDGE });
  for (const p of toPolygons(regions.cobbles)) surface(meshes.cobbles, p, { height: H, normal: N, maxEdge: MAX_EDGE });
  for (const p of toPolygons(regions.sidewalk)) surface(meshes.sidewalk, p, { height: raisedH, normal: N, maxEdge: MAX_EDGE });
  // Setts lie on banks and terraces shaped by hand, so they are cut finely enough to follow them. Where two kinds of
  // ground meet on such a slope each is cut into its own triangles and a crack can open between them: a skirt hanging
  // from each edge closes it (round the setts, and round the other ground near a hand-shaped patch).
  const skirt = (mesh: Mesh, p: Parameters<typeof walls>[1], maxEdge: number, near: boolean, color?: Rgb): void => walls(mesh, p, {
    top: H, bottom: (x, y) => H(x, y) - 1, maxEdge, color,
    skip: (a, b) => onBorder(a, b) || (near && !shapedNear((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) && !shapedNear(a[0], a[1]) && !shapedNear(b[0], b[1])),
  });
  for (const p of toPolygons(regions.setts)) {
    surface(meshes.sidewalk, p, { height: H, normal: N, maxEdge: 2 });
    skirt(meshes.sidewalk, p, 2, false);
  }
  for (const p of toPolygons(regions.curb, 0.01)) surface(meshes.curb, p, { height: raisedH, normal: N, maxEdge: MAX_EDGE });
  // Kerb faces, and the back edge of the sidewalk where it stands above the ground.
  for (const p of toPolygons(intersect(raised, rect), 0.01)) {
    walls(meshes.curb, p, { top: raisedH, bottom: (x, y) => H(x, y) - 0.05, skip: onBorder, maxEdge: MAX_EDGE });
  }
  const shapedHere = groundPatches.some((g) => !g.guide && g.ring.some(([x, y]) => x > x0 - 8 && x < x1 + 8 && y > y0 - 8 && y < y1 + 8));
  for (const p of toPolygons(regions.footpath)) {
    surface(meshes.footpath, p, { height: H, normal: N, maxEdge: MAX_EDGE });
    if (shapedHere) skirt(meshes.footpath, p, MAX_EDGE, true);
  }
  for (const p of toPolygons(regions.dirtpath)) surface(meshes.dirtpath, p, { height: H, normal: N, maxEdge: MAX_EDGE });
  for (const p of toPolygons(regions.terrain)) {
    surface(meshes.terrain, p, { height: H, normal: N, maxEdge: MAX_EDGE, color: (x, y) => COVER_COLOR[coverAt(cover, x, y)] });
    if (shapedHere) skirt(meshes.terrain, p, MAX_EDGE, true, COVER_COLOR[coverAt(cover, p.outer[0][0], p.outer[0][1])]);
  }
  for (const w of polys) {
    if (w.kind !== 'water') continue;
    const flat = w.level!, level = w.at ?? ((): number => flat);
    for (const p of toPolygons(intersect(difference(w.region, union(C, P)), rect))) {
      surface(meshes.water, p, { height: level, normal: () => [0, 1, 0], maxEdge: w.at ? 40 : 1e9 });
      // The bank: an earth face from the shore down under the water, facing the lake, so no gap shows at the waterline.
      const inward = { outer: [...p.outer].reverse(), holes: p.holes.map((h) => [...h].reverse()) };
      walls(meshes.terrain, inward, { top: H, bottom: (x, y) => level(x, y) - 1.5, skip: onBorder, maxEdge: MAX_EDGE, color: BANK_COLOR });
    }
  }
  for (const s of byMidTile.get(k) ?? []) {
    if (s.kind === 'steps') buildSteps(s, meshes.steps, meshes.ramp, gorges.carries(s.pts) ? gorges.height.bind(gorges) : H);
    else if (s.kind !== 'drive') {
      buildTimberBridge(s, detailOf(k).detail, meshes.ramp, (x, y, z0, z1, hx, hy, turn) => propsOf(k).solids.push(r2(x), r2(y), r2(z0), r2(z1), r2(hx), r2(hy), r3(turn)),
        (x, y) => footbridges.some((o) => o !== s && o.line.some((b, i) => i > 0 && segmentDistance(x, y, o.line[i - 1], b) < o.halfL + 0.2)));
    }
    else buildBridge(s, s.setts ? meshes.cobbles : meshes.asphalt, meshes.concrete, H, onRoad);
  }
  // (Nobody paints lanes on setts.)
  for (const s of linesByTile.get(k) ?? []) if (!s.setts) buildLaneLines(s, lineGaps(s), meshes.marking, H);
  for (const z of zebrasByTile.get(k) ?? []) buildZebra(z.s, z.i, meshes.marking, H);
  for (const [a, b] of stopLinesByTile.get(k) ?? []) buildStopLine(a, b, meshes.marking, H);
  for (const lane of busLanesByTile.get(k) ?? []) buildBusLane(lane, meshes.marking, H);

  // Kerbs painted black and white: blocks laid along the edge of the carriageway, over the ordinary kerb.
  const stripes = tileDetail.get(k)?.detail;
  const stripedHere = stripes ? stripedKerbs.filter((ring) => ring.some(([x, y]) => x > x0 - 400 && x < x1 + 400 && y > y0 - 400 && y < y1 + 400)) : [];
  if (stripes && stripedHere.length) for (const p of toPolygons(C)) for (const ring of [oriented(p.outer, true), ...p.holes.map((h) => oriented(h, false))]) {
    // Points a metre apart along the edge; the carriageway is on the left of it, the kerb on the right.
    const pts: Pt[] = [];
    let left = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length], len = Math.hypot(bx - ax, by - ay);
      for (; left < len; left += 1) pts.push([ax + ((bx - ax) * left) / len, ay + ((by - ay) * left) / len]);
      left -= len;
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05 || mx < x0 || mx >= x1 || my < y0 || my >= y1 || !stripedHere.some((z) => pointInRing([mx, my], z))) continue;
      const nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len, W = 0.28, c: Rgb = i % 2 ? [0.86, 0.86, 0.83] : [0.13, 0.13, 0.14];
      const ha = H(a[0], a[1]), hb = H(b[0], b[1]), up = CURB + 0.03, f = 0.03; // a little proud of the kerb underneath
      const A: Pt = [a[0] - nx * f, a[1] - ny * f], B: Pt = [b[0] - nx * f, b[1] - ny * f], A2: Pt = [a[0] + nx * W, a[1] + ny * W], B2: Pt = [b[0] + nx * W, b[1] + ny * W];
      stripes.quad([...A, ha + up], [...B, hb + up], [...B2, hb + up], [...A2, ha + up], [0, 1, 0], c);
      stripes.quad([...A, ha - 0.05], [...B, hb - 0.05], [...B, hb + up], [...A, ha + up], [-nx, 0, ny], c);
      stripes.quad([...A2, ha - 0.05], [...B2, hb - 0.05], [...B2, hb + up], [...A2, ha + up], [nx, 0, -ny], c);
    }
  }

  let minH = Infinity, maxH = -Infinity;
  for (const m of Object.values(meshes)) {
    for (let i = 1; i < m.pos.length; i += 3) { minH = Math.min(minH, m.pos[i]); maxH = Math.max(maxH, m.pos[i]); }
  }
  const list: GlbMesh[] = [
    { name: 'terrain', mesh: meshes.terrain, collide: true },
    { name: 'asphalt', mesh: meshes.asphalt, collide: true },
    { name: 'cobbles', mesh: meshes.cobbles, collide: true },
    { name: 'sidewalk', mesh: meshes.sidewalk, collide: true },
    { name: 'curb', mesh: meshes.curb, collide: true },
    { name: 'footpath', mesh: meshes.footpath, collide: true },
    { name: 'dirtpath', mesh: meshes.dirtpath, collide: true },
    { name: 'water', mesh: meshes.water, collide: true },
    { name: 'rock', mesh: meshes.rock, collide: false },
    { name: 'waterfall', mesh: meshes.fall, collide: false },
    { name: 'concrete', mesh: meshes.concrete, collide: true },
    { name: 'steps', mesh: meshes.steps, collide: false },
    { name: 'ramp', mesh: meshes.ramp, collide: true, visible: false },
    { name: 'marking', mesh: meshes.marking, collide: false },
  ];
  const near = tileDetail.get(k);
  if (near) {
    list.push(
      { name: 'bdetail', material: 'trim', mesh: near.detail, collide: false },
      { name: 'bglaze', material: 'facade', mesh: near.glaze, collide: false },
      { name: 'brail', material: 'rail', mesh: near.rail, collide: false },
    );
  }
  const file = resolve(outDir, 'tiles', `${k}.glb`);
  const triangles = await writeGlb(file, [x0 + TILE / 2, Math.round(minH), -(y0 + TILE / 2)], list, true, tileProps.get(k));
  for (const m of list) totals[m.name] = (totals[m.name] ?? 0) + m.mesh.idx.length / 3;
  tileBytes += statSync(file).size;
  tileTriangles += triangles;
  manifestTiles.push({ ix, iy, triangles, minH: r2(minH), maxH: r2(maxH) });
}
console.log(`tiles: ${nearTiles.length} written, ${(tileBytes / 1e6).toFixed(1)} MB, ${Math.round(tileTriangles / 1000)}k triangles (${((performance.now() - t0) / 1000).toFixed(1)} s)`);

// ---------------------------------------------------------------- far: terrain and buildings
const farTerrain = new Mesh();
const terrainRanges: Record<string, [number, number]> = {};
const clampX = (x: number): number => Math.min(X1, Math.max(X0, x)), clampY = (y: number): number => Math.min(Y1, Math.max(Y0, y));
for (let iy = IY0; iy <= IY1; iy++) {
  for (let ix = IX0; ix <= IX1; ix++) {
    const start = farTerrain.idx.length;
    const n = TILE / FAR_CELL, first = farTerrain.pos.length / 3;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const x = clampX(ix * TILE + i * FAR_CELL), y = clampY(iy * TILE + j * FAR_CELL);
        farTerrain.vertex(x, y, landH(x, y), N(x, y));
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = first + j * (n + 1) + i, b = a + 1, c = a + n + 2, d = a + n + 1;
        farTerrain.idx.push(a, b, c, a, c, d);
      }
    }
    // Round the tile a skirt hangs from its edge. Where the tile beside it is shown in detail the ground there is finer,
    // and the water of a river lies lower, so the sky would show through the step: a white line across the river.
    // Tiles with nothing built in detail beside them never meet it and need none.
    const edge: number[] = [], meetsDetail = manifestTiles.some((t) => Math.abs(t.ix - ix) + Math.abs(t.iy - iy) === 1);
    if (meetsDetail) {
      for (let i = 0; i < n; i++) edge.push(i);
      for (let j = 0; j < n; j++) edge.push(j * (n + 1) + n);
      for (let i = n; i > 0; i--) edge.push(n * (n + 1) + i);
      for (let j = n; j > 0; j--) edge.push(j * (n + 1));
    }
    const at = edge.map((v): Pt => [farTerrain.pos[3 * (first + v)], -farTerrain.pos[3 * (first + v) + 2]]);
    const hem = at.map((p, k) => {
      let low = H(p[0], p[1]);
      for (const q of [at[(k + at.length - 1) % at.length], at[(k + 1) % at.length]]) {
        for (let t = 2 / FAR_CELL; t <= 1; t += 2 / FAR_CELL) low = Math.min(low, H(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t));
      }
      return farTerrain.vertex(p[0], p[1], low - LAKE_FREEBOARD - 0.5, N(p[0], p[1]));
    });
    edge.forEach((v, k) => {
      const l = (k + 1) % edge.length, a = first + v, b = first + edge[l];
      farTerrain.idx.push(b, a, hem[k], b, hem[k], hem[l]);
    });
    terrainRanges[key(ix, iy)] = [start, farTerrain.idx.length - start];
  }
}

const farMeshes: GlbMesh[] = [{ name: 'far_terrain', mesh: farTerrain, collide: false, extras: { ranges: terrainRanges } }];
let wallTriangles = 0, roofTriangles = 0;
for (const [ck, c] of chunks) {
  farMeshes.push(
    { name: `walls_${ck}`, material: 'facade', mesh: c.walls, collide: true, compact: true, extras: { kind: 'walls', ranges: c.wallRanges } },
    { name: `roofs_${ck}`, material: 'roof', mesh: c.roofs, collide: true, compact: true, extras: { kind: 'roofs', ranges: c.roofRanges } },
  );
  wallTriangles += c.walls.idx.length / 3;
  roofTriangles += c.roofs.idx.length / 3;
}
if (!open.steel.empty) farMeshes.push({ name: 'open_steel', material: 'trim', mesh: open.steel, collide: false, extras: { kind: 'open' } });
if (!open.glass.empty) farMeshes.push({ name: 'open_glass', material: 'tintglass', mesh: open.glass, collide: false, extras: { kind: 'open' } });
const farFile = resolve(outDir, 'far.glb');
const farTriangles = await writeGlb(farFile, [Math.round((X0 + X1) / 2), Math.round(base.minH), -Math.round((Y0 + Y1) / 2)], farMeshes);
console.log(`building triangles drawn everywhere: walls ${Math.round(wallTriangles / 1000)}k, roofs ${Math.round(roofTriangles / 1000)}k`);

// ---------------------------------------------------------------- overview, heights, manifest
const r1 = (v: number): number => Math.round(v * 10) / 10;
const flat1 = (pts: Pt[]): number[] => pts.flatMap(([x, y]) => [r1(x), r1(y)]);
const overview = {
  extent: [X0, Y0, X1, Y1],
  areas: areas.map((a) => ({ kind: a.kind, outer: a.outer.map(r1), holes: a.holes?.map((h) => h.map(r1)) })),
  streets: [...streets.filter((s) => s.kind !== 'sidewalk'), ...footbridges].map((s) => ({
    kind: s.kind, cls: s.cls, name: s.name, nameEn: s.nameEn, dirt: s.dirt || undefined,
    hl: r1(s.halfL), hr: r1(s.halfR), pl: r1(s.paveL), pr: r1(s.paveR), pts: flat1(s.pts),
  })),
};
const overviewJson = JSON.stringify(overview);
writeFileSync(resolve(outDir, 'overview.json'), overviewJson);
writeFileSync(resolve(outDir, 'buildings.json'), JSON.stringify(listed));

const heights = new Float32Array(bm.cols * bm.rows);
for (let j = 0; j < bm.rows; j++) for (let i = 0; i < bm.cols; i++) heights[j * bm.cols + i] = landH(X0 + i * bm.cell, Y0 + j * bm.cell);
writeFileSync(resolve(outDir, 'height.bin'), Buffer.from(heights.buffer));
// Land cover at half resolution, for the picture on the distant ground.
const coverOut = { cols: Math.ceil(cover.cols / 2), rows: Math.ceil(cover.rows / 2), cell: cover.cell * 2 };
const coverBytes = new Uint8Array(coverOut.cols * coverOut.rows);
for (let j = 0; j < coverOut.rows; j++) for (let i = 0; i < coverOut.cols; i++) coverBytes[j * coverOut.cols + i] = cover.data[j * 2 * cover.cols + i * 2];
writeFileSync(resolve(outDir, 'cover.bin'), coverBytes);

const places = district.places.map((v) => {
  const [x, y] = proj.toLocal(v.lon, v.lat);
  return { name: v.name, x: r2(x), y: r2(y), heading: v.heading, spawn: v.spawn };
});
const spawn = places.find((v) => v.spawn) ?? places[0];
const manifest = {
  district: { id: district.id, name: district.name },
  areas: areasBuilt.map((a) => ({ name: a.name, ring: a.ring.flatMap(([x, y]) => [Math.round(x), Math.round(y)]) })),
  generatedAt: new Date().toISOString(),
  osmDataAsOf: osm.dataAsOf,
  credits: 'Map data © OpenStreetMap contributors (ODbL). Elevation: NASA SRTM.',
  origin: world.origin,
  corners: base.corners,
  tileSize: TILE,
  extent: [X0, Y0, X1, Y1],
  height: { file: 'height.bin', cols: bm.cols, rows: bm.rows, cell: bm.cell, originX: X0, originY: Y0, minH: r2(base.minH), maxH: r2(base.maxH) },
  cover: { file: 'cover.bin', ...coverOut },
  far: 'far.glb',
  trees: treeIndex,
  lamps: lampIndex,
  overview: 'overview.json',
  nav: { file: 'nav.json', points: 'nav.bin' },
  buildings: 'buildings.json',
  spawn: { x: spawn.x, y: spawn.y, heading: spawn.heading },
  places: places.map(({ name, x, y, heading }) => ({ name, x, y, heading })),
  // Models made elsewhere (public/props/<model>/<model>.glb) that the game stands in the street: a sculpture.
  models: life.furniture.filter((f) => f.kind === 'model' && f.model).map((f) => ({
    model: f.model!, x: r2(f.x), y: r2(f.y), heading: r3(f.heading), size: f.height ?? 2, lift: f.lift ?? 0, width: f.width ?? 0, depth: f.depth ?? 0,
  })),
  ropeways: ropeways.length ? ropeways : undefined,
  // (height.bin is the land without them.)
  gorges: gorges.shapes.length ? gorges.shapes.map((g) => ({ ...g, rings: g.rings.map((r) => ({ outer: r.outer.map(([x, y]): Pt => [r2(x), r2(y)]), holes: r.holes.map((h) => h.map(([x, y]): Pt => [r2(x), r2(y)])) })) })) : undefined,
  tiles: manifestTiles,
};
writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifest));

// ---------------------------------------------------------------- report
console.log(`far.glb ${(statSync(farFile).size / 1e6).toFixed(1)} MB, ${Math.round(farTriangles / 1000)}k triangles; overview.json ${(overviewJson.length / 1e6).toFixed(1)} MB`);
console.log('triangles by surface:', Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Math.round(v)])));

// Width table for the named main streets (step 1.1).
const table = new Map<string, { len: number; lanes: number[]; road: number[]; swL: number[]; swR: number[]; src: Set<string>; dual: boolean }>();
for (const s of streets) {
  if (s.kind !== 'drive' || !['primary', 'secondary', 'tertiary'].includes(s.cls) || !s.pts.some(inBoundary)) continue;
  const name = s.nameEn ?? s.name;
  if (!name) continue;
  let row = table.get(name);
  if (!row) table.set(name, (row = { len: 0, lanes: [], road: [], swL: [], swR: [], src: new Set(), dual: false }));
  const len = polylineLength(s.pts);
  row.len += len;
  const w = Math.max(1, Math.round(len / 10));
  for (let i = 0; i < w; i++) {
    row.lanes.push(s.lanes);
    row.road.push(s.dual !== undefined ? s.dual + 2 * s.halfR : s.halfL + s.halfR);
    row.swL.push(s.dual !== undefined ? s.paveR - s.halfR : s.paveL - s.halfL);
    row.swR.push(s.paveR - s.halfR);
  }
  row.src.add(s.widthSource);
  if (s.dual !== undefined) row.dual = true;
}
const med = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.table([...table.entries()].sort((a, b) => b[1].len - a[1].len).slice(0, 24).map(([name, r]) => ({
  street: name, 'length m': Math.round(r.len / (r.dual ? 2 : 1)), 'lanes each way': r.dual ? med(r.lanes) : '-', lanes: r.dual ? med(r.lanes) * 2 : med(r.lanes),
  'asphalt m': r1(med(r.road)), 'sidewalk L m': r1(med(r.swL)), 'sidewalk R m': r1(med(r.swR)), from: [...r.src].join(', '),
})));
console.log(`done in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
