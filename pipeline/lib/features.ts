// Buildings and land-cover areas read from the map snapshot. Shared by the
// grey-box build and the game world build.
import { existsSync, readFileSync } from 'node:fs';
import type { Osm, Polygon, Tags } from './osm.ts';
import { centroid, pointInRing, signedArea } from '../../src/shared/geom.ts';
import type { Pt, Ring } from '../../src/shared/geom.ts';
import type { GbArea, GbBuilding, HeightSource } from '../../src/shared/greybox.ts';

export const LEVEL_HEIGHT = 3.1; // metres per storey
export const PLINTH = 0.8; // metres added once per building

export const r2 = (v: number): number => Math.round(v * 100) / 100;
export const flat = (pts: Pt[]): number[] => pts.flatMap(([x, y]) => [r2(x), r2(y)]);
export const num = (v: string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const m = /-?\d+(\.\d+)?/.exec(v.replace(',', '.'));
  return m ? Number(m[0]) : undefined;
};
export const yes = (v: string | undefined): boolean => v !== undefined && v !== 'no';

export interface BuildingOverride {
  /** Not built at all: an outline that is no house, such as the canopy over a bridge. */
  skip?: boolean;
  levels?: number;
  height?: number;
  /** One of the archetype ids in pipeline/lib/archetypes.ts, to correct the automatic choice. */
  archetype?: string;
  /** Wall colour, "#rrggbb". For a glass front, the tint of the glass. */
  color?: string;
  /** Wall material: plaster, weathered, brick, panel, stone, ribbed or cladding. */
  material?: string;
  /** "glass" turns every wall into a glass curtain wall, as on an office tower. */
  facade?: string;
  /**
   * A base of rusticated stone blocks under the painted walls, as on many Stalin-era and newer
   * Vake houses: how many storeys it covers (1 when left out) and the stone's colour, "#rrggbb".
   * With "as": "bands" it is smooth render scored in level bands instead of stone blocks.
   */
  base?: { levels?: number; color?: string; as?: string };
  /** What the street side of the ground floor is: "shops" (shopfronts), "homes" (flats' windows) or "arcade" (a row of arches). */
  ground?: string;
}
export interface Footprint {
  b: GbBuilding; tags: Tags; outer: Ring; holes: Ring[]; area: number; partArea: number; inferred?: boolean;
  /** The hand correction for this building, if any. */
  fix?: BuildingOverride;
  /** For a detailed part: the building it belongs to. */
  host?: Footprint;
}
/** Something that gives the ground height at a map point. */
export interface HeightSampler { sample(x: number, y: number): number }

export function extractBuildings(
  osm: Osm, hf: HeightSampler, overridesPath: string, inGrid: (p: Pt) => boolean,
): { buildings: GbBuilding[]; footprints: Footprint[] } {
  /**
   * Hand corrections, keyed by OSM id with a type prefix ("w123" for a way, "r45" for a relation):
   *   { "w123456": { "levels": 9 }, "r789": { "height": 41.5 }, "w42": { "archetype": "tower", "color": "#c9b08a" } }
   */
  const overrides: Record<string, BuildingOverride> =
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

  const buildings: GbBuilding[] = [];
  const footprints: Footprint[] = [];

  function addBuilding(id: number, key: string, tags: Tags, poly: Polygon): void {
    if (tags.location === 'underground' || tags.building === 'no' || overrides[key]?.skip) return;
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
    footprints.push({ b, tags, outer: poly.outer, holes: poly.holes, area, partArea: 0, fix: overrides[key] });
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
      part.host = host;
      // Parts stand on the same ground level as the building they belong to.
      part.b.ground = host.b.ground;
      part.b.groundMin = host.b.groundMin;
    }
    for (const f of outlines) if (f.partArea > 0.6 * f.area) f.b.replaced = true;
  }
  return { buildings, footprints };
}

function areaKind(t: Tags): GbArea['kind'] | null {
  if (t.leisure === 'park' || t.leisure === 'garden') return 'park';
  if (t.leisure === 'pitch') return 'pitch';
  if (t.leisure === 'playground') return 'play';
  // Scrub on Tbilisi's hills is thicket and young oak and hornbeam, as dense as the woods seen from above.
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub') return 'wood';
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir') return 'water';
  if (t.landuse === 'grass' || t.landuse === 'meadow' || t.landuse === 'village_green' || t.landuse === 'recreation_ground' || t.natural === 'grassland') return 'green';
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 'cemetery';
  if (t.landuse === 'construction') return 'construction';
  if (t.amenity === 'parking' && t.parking !== 'underground' && !t.building) return 'parking';
  if ((t.highway === 'pedestrian' || t.highway === 'footway') && yes(t.area)) return 'plaza';
  return null;
}

export function extractAreas(osm: Osm, inGrid: (p: Pt) => boolean): GbArea[] {
  const areas: GbArea[] = [];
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
  return areas;
}

export function ringArea(f: number[]): number {
  let a = 0;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += f[j] * f[i + 1] - f[i] * f[j + 1];
  return Math.abs(a / 2);
}
