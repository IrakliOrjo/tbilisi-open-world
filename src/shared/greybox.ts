// File format written by pipeline/build-greybox.ts and read by the Phase 0
// viewers. All coordinates are local metres (x east, y north) from the world
// origin; rings and lines are flat arrays [x0, y0, x1, y1, …].
import type { HeightfieldMeta } from './heightfield.ts';

export type HeightSource = 'height' | 'levels' | 'override' | 'rule';

export interface GbBuilding {
  id: number;
  /** True when the id is an OSM relation rather than a way. */
  rel?: boolean;
  /** 'part' is a detailed piece of a larger building. */
  kind: 'building' | 'part';
  /** OSM building value: apartments, house, garages, yes, … */
  type: string;
  name?: string;
  outer: number[];
  holes?: number[][];
  /** Height of the roof above the ground level of the building, metres. */
  h: number;
  /** Height where the volume starts (above 0 only for raised parts). */
  minH: number;
  /** Mean and lowest terrain height under the footprint, metres above sea level. */
  ground: number;
  groundMin: number;
  levels?: number;
  /** Where h came from. 'rule' means it was guessed. */
  src: HeightSource;
  /** True when detailed parts replace this outline in 3D. */
  replaced?: boolean;
  /** Building type chosen for the facade (see pipeline/lib/archetypes.ts). */
  arch?: string;
}

export interface GbRoad {
  id: number;
  /** OSM highway value, except footways marked as 'sidewalk' or 'crossing'. */
  cls: string;
  name?: string;
  nameEn?: string;
  width: number;
  /** True when width came from a width or lanes tag rather than a class default. */
  widthKnown: boolean;
  lanes?: number;
  oneway?: boolean;
  bridge?: boolean;
  tunnel?: boolean;
  pts: number[];
}

export interface GbArea {
  id: number;
  kind: 'park' | 'green' | 'wood' | 'water' | 'pitch' | 'play' | 'plaza' | 'parking' | 'cemetery' | 'construction';
  name?: string;
  nameEn?: string;
  outer: number[];
  holes?: number[][];
}

export interface GbLine {
  kind: 'tree_row' | 'waterway' | 'aerialway' | 'wall';
  name?: string;
  tunnel?: boolean;
  pts: number[];
}

export interface GbLabel {
  kind: 'street' | 'park' | 'place';
  text: string;
  textEn?: string;
  x: number;
  y: number;
  /** 0 = most important. */
  rank: number;
}

export interface GbViewpoint { name: string; x: number; y: number; height: number; heading: number; pitch: number }

export interface GbData {
  district: { id: string; name: { en: string; ka: string } };
  generatedAt: string;
  osmDataAsOf: string | null;
  origin: { lat: number; lon: number };
  /** lon/lat of the terrain grid corners, for converting positions back to map coordinates. */
  corners: { sw: [number, number]; se: [number, number]; nw: [number, number]; ne: [number, number] };
  terrain: HeightfieldMeta & { minH: number; maxH: number; file: string };
  boundary: number[];
  /** Every boundary built in detail (the first is `boundary`). */
  boundaries?: number[][];
  core: number[];
  viewpoints: GbViewpoint[];
  buildings: GbBuilding[];
  roads: GbRoad[];
  areas: GbArea[];
  lines: GbLine[];
  /** Flat [x, y, …] of mapped single trees. */
  trees: number[];
  busStops: { x: number; y: number; name?: string; nameEn?: string }[];
  labels: GbLabel[];
  stats: Record<string, number | string>;
}
