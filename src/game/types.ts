// Shapes of the files written by pipeline/build-world.ts.
import type { HeightfieldMeta } from '../shared/heightfield.ts';

export interface Manifest {
  district: { id: string; name: { en: string; ka: string } };
  /** The neighbourhoods built in detail (Vake, Vera), named as on the map: outlines in map metres, x y x y …. */
  areas?: { name: { en: string; ka: string }; ring: number[] }[];
  generatedAt: string;
  osmDataAsOf: string | null;
  credits: string;
  origin: { lat: number; lon: number };
  corners: { sw: [number, number]; se: [number, number]; nw: [number, number]; ne: [number, number] };
  tileSize: number;
  /** Map metres: west, south, east, north. */
  extent: [number, number, number, number];
  height: HeightfieldMeta & { file: string; minH: number; maxH: number };
  /** Gorges, which the height map leaves out. */
  gorges?: import('../shared/gorge.ts').GorgeShape[];
  /** Land cover grid, one byte per cell: 0 bare, 1 grass, 2 woodland, 3 water. Row 0 is the southern edge. */
  cover: { file: string; cols: number; rows: number; cell: number };
  far: string;
  /** Five numbers per tree (x, y, ground height, tree height, kind) in a file of 32-bit floats; `tiles` says which rows stand in each tile. */
  trees: PlacedIndex;
  /** Five numbers per lamp: x, y, ground height, heading in radians clockwise from north, height of the light. */
  lamps: PlacedIndex;
  overview: string;
  /** Lanes for cars and walkways for people (Phase 7). Missing in worlds built before it. */
  nav?: { file: string; points: string };
  /** Outlines, ids and drawn kinds of the buildings, fetched only when the player asks what a building is. */
  buildings: string;
  spawn: { x: number; y: number; heading: number };
  /** Spots the player can jump to with the number keys. */
  places: { name: string; x: number; y: number; heading: number }[];
  /**
   * Models made elsewhere that stand in the street (a sculpture): `model` is its folder under /props, `heading` the way
   * its front faces (radians clockwise from north), `size` its height in metres, `lift` how far above the ground it
   * stands, `width` and `depth` the solid box round it (none when 0).
   */
  models?: { model: string; x: number; y: number; heading: number; size: number; lift: number; width: number; depth: number }[];
  /**
   * Aerial tramways: two track ropes (flat x, y, height lists from the upper station down), the towers between the
   * stations (ground height g, height h, heading along the line) and the seconds one trip takes.
   */
  ropeways?: { name: string; duration: number; tracks: number[][]; towers: { x: number; y: number; g: number; h: number; heading: number }[] }[];
  tiles: { ix: number; iy: number; triangles: number; minH: number; maxH: number }[];
}

export interface OverviewStreet {
  kind: 'drive' | 'foot' | 'steps';
  cls: string;
  name?: string;
  nameEn?: string;
  dirt?: boolean;
  /** Carriageway half-widths left and right, then paved half-widths (sidewalk included). */
  hl: number;
  hr: number;
  pl: number;
  pr: number;
  /** Flat [x, y, …] in map metres. */
  pts: number[];
}

export interface Overview {
  extent: [number, number, number, number];
  areas: { kind: string; outer: number[]; holes?: number[][] }[];
  streets: OverviewStreet[];
}

/** Where the rows of each tile start in a file of placed things, and how many there are. */
export interface PlacedIndex { file: string; count: number; tiles: Record<string, [number, number]> }

/** What a tile file carries for the game to place: parked cars, things to bump into, and boards with words. */
export interface TileProps {
  /** Seven numbers per car: x, y, ground height, heading, pitch (radians), body type, colour number. */
  cars: number[];
  /** Seven numbers per box: x, y, bottom, top, half-size along, half-size across, heading. */
  solids: number[];
  /** Words on walls; `c` is the board and lettering colour when the real sign is known. */
  boards: { x: number; y: number; h: number; w: number; ht: number; a: number; t: string; s?: string; k: number; c?: [string, string] }[];
  /** Graffiti and posters on walls: see Paint in pipeline/lib/buildings.ts. */
  paint?: WallPaint[];
}

/** A stretch of wall with paint on it: centre, height of its middle, size, heading, and the pieces painted. */
export interface WallPaint { x: number; y: number; h: number; w: number; ht: number; a: number; seed: number; p: PaintPiece[] }
export interface PaintPiece { k: 'spray' | 'bubble' | 'outline' | 'tag' | 'stencil' | 'scrawl' | 'mural' | 'posters'; x: number; y: number; s: number; c: string; c2?: string; t?: string; r?: number; w?: number; h?: number; drips?: boolean }
