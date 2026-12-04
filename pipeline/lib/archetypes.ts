// Step 2.1: decides which kind of Tbilisi building each footprint is. The map
// rarely says when a building was built, so the choice is made from its use,
// storey count, footprint shape and whether it stands on a main street.
// A wrong choice is corrected in districts/<id>/overrides/buildings.json:
//   { "w123456": { "archetype": "tower" } }
import { pointInRing } from '../../src/shared/geom.ts';
import type { Pt, Ring } from '../../src/shared/geom.ts';
import { LEVEL_HEIGHT, PLINTH, num } from './features.ts';
import type { Footprint } from './features.ts';
import type { Street } from './streets.ts';

import { ARCHETYPES } from '../../src/shared/archetypes.ts';
import type { Archetype } from '../../src/shared/archetypes.ts';

export { ARCHETYPES };
export type { Archetype };
export const archetypeIndex = (a: Archetype): number => ARCHETYPES.findIndex((x) => x.id === a);

const SMALL = new Set(['garage', 'garages', 'carport', 'shed', 'hut', 'kiosk', 'service', 'roof', 'toilets', 'cabin', 'greenhouse', 'guardhouse', 'container', 'canopy', 'tomb']);
const HOUSES = new Set(['house', 'detached', 'semidetached_house', 'bungalow', 'terrace']);
const PUBLIC = new Set([
  'church', 'cathedral', 'chapel', 'mosque', 'synagogue', 'monastery', 'school', 'university', 'college', 'kindergarten', 'hospital',
  'government', 'public', 'civic', 'stadium', 'grandstand', 'sports_hall', 'sports_centre', 'train_station', 'museum', 'theatre', 'industrial', 'warehouse',
]);
const COMMERCIAL = new Set(['retail', 'commercial', 'office', 'hotel', 'supermarket']);

export interface Shape {
  /** Sides of the smallest rectangle around the footprint, long then short. */
  length: number;
  width: number;
  /** Footprint area divided by that rectangle's area: 1 for a plain rectangle. */
  fill: number;
}

/** The smallest rectangle around a ring, trying each edge direction. */
export function shapeOf(ring: Ring, area: number): Shape {
  let best: Shape = { length: 0, width: 0, fill: 0 }, bestArea = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of ring) {
      const u = x * ux + y * uy, v = -x * uy + y * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const box = (u1 - u0) * (v1 - v0);
    if (box < bestArea) {
      bestArea = box;
      best = { length: Math.max(u1 - u0, v1 - v0), width: Math.min(u1 - u0, v1 - v0), fill: area / Math.max(box, 0.01) };
    }
  }
  return best;
}

/** Storeys of a building, from the map or worked back from its height. */
export const levelsOf = (f: Footprint): number => Math.max(1, Math.round(f.b.levels ?? (f.b.h - PLINTH) / LEVEL_HEIGHT));

/** A repeatable pseudo-random number in 0…1 for a building and a purpose. */
export function chance(id: number, salt: number): number {
  let h = (Math.imul(id | 0, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Finds whether a point is close to a main street. */
export class AvenueIndex {
  private readonly cell = 40;
  private readonly grid = new Map<string, { a: Pt; b: Pt; reach: number }[]>();

  constructor(streets: Street[]) {
    for (const s of streets) {
      if (s.kind !== 'drive' || !['primary', 'secondary', 'tertiary', 'trunk'].includes(s.cls)) continue;
      const reach = Math.max(s.paveL, s.paveR, (s.dual ?? 0) + s.paveR) + 12;
      for (let i = 1; i < s.pts.length; i++) {
        const a = s.pts[i - 1], b = s.pts[i];
        for (let x = Math.floor((Math.min(a[0], b[0]) - reach) / this.cell); x <= Math.floor((Math.max(a[0], b[0]) + reach) / this.cell); x++) {
          for (let y = Math.floor((Math.min(a[1], b[1]) - reach) / this.cell); y <= Math.floor((Math.max(a[1], b[1]) + reach) / this.cell); y++) {
            const k = `${x},${y}`;
            let list = this.grid.get(k);
            if (!list) this.grid.set(k, (list = []));
            list.push({ a, b, reach });
          }
        }
      }
    }
  }

  near([x, y]: Pt): boolean {
    for (const { a, b, reach } of this.grid.get(`${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`) ?? []) {
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      if (Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t) <= reach) return true;
    }
    return false;
  }

  /** True when any corner of the ring is close to a main street. */
  fronts(ring: Ring): boolean {
    return ring.some((p) => this.near(p));
  }
}

export function classify(f: Footprint, avenues: AvenueIndex): Archetype {
  // A detailed part looks like the building it belongs to.
  if (f.host) return classify(f.host, avenues);
  const fixed = f.fix?.archetype;
  if (fixed && ARCHETYPES.some((a) => a.id === fixed)) return fixed as Archetype;

  const t = f.b.type, tags = f.tags, levels = levelsOf(f), area = f.area;
  const shape = shapeOf(f.outer, area);
  const onAvenue = avenues.fronts(f.outer);
  const coin = chance(f.b.id, 1);

  if (SMALL.has(t) || (area < 32 && levels <= 1)) return 'garage';
  if (PUBLIC.has(t) || ['place_of_worship', 'school', 'university', 'kindergarten', 'hospital', 'library', 'theatre', 'community_centre'].includes(tags.amenity ?? '')) return 'public';

  const year = num(tags.start_date);
  if (year && year > 1700 && year < 2100) {
    if (year < 1935) return levels <= 4 ? 'old' : 'avenue';
    if (year < 1960) return 'avenue';
    if (year < 1970) return levels <= 6 ? 'block' : 'tower';
    if (year < 1993) return levels >= 6 ? 'tower' : 'block';
    return levels <= 2 && area < 300 ? 'private' : 'modern';
  }
  if (tags['building:material'] === 'glass') return 'modern';
  if (t === 'construction') return 'modern';
  if (HOUSES.has(t)) return levels <= 3 ? 'private' : 'old';
  if (COMMERCIAL.has(t)) return levels <= 3 ? 'public' : 'modern';

  if (levels >= 17) return 'modern';
  if (levels >= 8) {
    // Soviet nine-storey slabs are long plain rectangles; the 12–16 storey towers are compact ones.
    if (shape.length >= 38 && shape.width <= 19 && shape.fill >= 0.72) return 'tower';
    if (levels <= 16 && shape.fill >= 0.84 && area >= 300 && area <= 800) return coin < 0.6 ? 'tower' : 'modern';
    return 'modern';
  }
  if (levels >= 6) {
    if (onAvenue) return 'avenue';
    return shape.length >= 30 && shape.fill >= 0.75 ? 'block' : 'modern';
  }
  if (levels >= 4) {
    if (onAvenue) return 'avenue';
    if (area < 200) return 'old';
    if (shape.length >= 26 && shape.fill >= 0.7) return 'block';
    return coin < 0.5 ? 'block' : 'old';
  }
  if (levels === 3) return area >= 130 || onAvenue ? 'old' : 'private';
  if (levels === 2) return t === 'apartments' || area >= 260 || (onAvenue && area >= 120) ? 'old' : 'private';
  if (area >= 450) return 'public';
  return area < 45 ? 'garage' : 'private';
}

/** Finds which building, if any, covers a point. */
export class FootprintIndex {
  private readonly cell = 50;
  private readonly grid = new Map<string, Footprint[]>();

  constructor(footprints: Footprint[]) {
    for (const f of footprints) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of f.outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      for (let i = Math.floor(x0 / this.cell); i <= Math.floor(x1 / this.cell); i++) {
        for (let j = Math.floor(y0 / this.cell); j <= Math.floor(y1 / this.cell); j++) {
          const k = `${i},${j}`;
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(f);
        }
      }
    }
  }

  /** The building covering the point, other than `self`. */
  at(p: Pt, self?: Footprint): Footprint | null {
    for (const f of this.grid.get(`${Math.floor(p[0] / this.cell)},${Math.floor(p[1] / this.cell)}`) ?? []) {
      if (f === self || !pointInRing(p, f.outer)) continue;
      if (f.holes.some((h) => pointInRing(p, h))) continue;
      return f;
    }
    return null;
  }
}
