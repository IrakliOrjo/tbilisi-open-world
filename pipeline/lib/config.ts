import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../..');

export interface LonLat { lon: number; lat: number }

export interface WorldConfig {
  origin: LonLat & { name: string };
  tileSize: number;
}

/** A closed ring of [lon, lat] pairs. */
export type LonLatRing = [number, number][];

export interface DistrictConfig {
  id: string;
  name: { en: string; ka: string };
  /** south, west, north, east */
  fetchBBox: [number, number, number, number];
  /** Pin a snapshot file name; null means "use the newest one". */
  osmSnapshot: string | null;
  /** OSM relation whose outer ring is the district boundary, or several side by side (Vake and Vera), built as one. */
  boundaryRelation: number | number[];
  /** Neighbourhoods built the same way whose outline is drawn here, where the map has none that fits. */
  drawnBoundaries?: { name: { en: string; ka: string }; ring: LonLatRing }[];
  /** Places outside the boundary still built at full detail: everything within `margin` metres of these OSM ways. */
  detailZones?: { name: string; ways: number[]; margin: number }[];
  /** Corners [lon, lat] (south-west, north-east) of the parts of the box that stay bare land: their ground is there, but no streets, buildings or trees. */
  bareLand?: [[number, number], [number, number]][];
  /** Area built at full detail first. */
  core: LonLatRing;
  /** Spots on the ground the game can jump to; `spawn: true` marks where the player starts. */
  places: { name: string; lon: number; lat: number; heading: number; spawn?: boolean }[];
  /** Placeholder park entrances: where the gap is, which way you walk in (degrees clockwise from north) and how wide it is. */
  gates?: { name: string; lon: number; lat: number; heading: number; width: number; through?: number }[];
  /** Camera positions for the grey-box viewer. */
  viewpoints: { name: string; lon: number; lat: number; height: number; heading: number; pitch: number }[];
}

export function loadWorld(): WorldConfig {
  return JSON.parse(readFileSync(resolve(ROOT, 'districts/world.json'), 'utf8'));
}

export function loadDistrict(id: string): DistrictConfig {
  return JSON.parse(readFileSync(resolve(ROOT, 'districts', id, 'district.json'), 'utf8'));
}

export function districtArg(): string {
  return process.argv[2] ?? 'vake';
}

export function rawDir(id: string): string {
  return resolve(ROOT, 'data/raw', id);
}

export function demDir(): string {
  return resolve(ROOT, 'data/raw/dem');
}

export function osmSnapshotPath(d: DistrictConfig): string {
  const dir = rawDir(d.id);
  if (d.osmSnapshot) return resolve(dir, d.osmSnapshot);
  const files = readdirSync(dir).filter((f) => /^osm-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f)).sort();
  const latest = files.at(-1);
  if (!latest) throw new Error(`No OSM snapshot in ${dir}. Run: npm run fetch:osm`);
  return resolve(dir, latest);
}
