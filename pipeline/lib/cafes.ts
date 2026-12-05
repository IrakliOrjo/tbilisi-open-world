// Café terraces, written by hand in districts/<id>/overrides/cafes.json: the map knows where some
// cafés are but not what stands outside them. Each entry names the building and a point at its
// shopfront; the café is laid out against the nearest wall of that building: an awning with the
// café's name on its front, tables with chairs, planter boxes round the terrace, umbrellas, benches.
// The pieces are street furniture (pipeline/lib/furniture.ts), so they are baked into the tiles.
import { existsSync, readFileSync } from 'node:fs';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import type { SignSpot } from './buildings.ts';
import type { Footprint } from './features.ts';
import type { Projection } from './projection.ts';
import type { Furniture } from './streetlife.ts';

export interface CafeSpec {
  /** Sign text: the Georgian name, with `sub` (the Latin name) under it. Leave both out for no sign. */
  name?: string;
  sub?: string;
  /** The building's id, as the E key gives it, and a point at the shopfront. */
  building: string;
  lat: number;
  lon: number;
  /** Width of the terrace along the wall, and how far it reaches out from the wall, metres. */
  width?: number;
  depth?: number;
  /** Awning colour, "#rrggbb"; `stripes` alternates a second colour; `awningHeight` is its top above the street. */
  awning?: string;
  stripes?: string;
  awningHeight?: number;
  /** Sign board and lettering colours; the awning colour on white when left out. */
  sign?: [string, string];
  /** How many tables, chairs at each (2 or 4), chair colour and table top colour. */
  tables?: number;
  seats?: number;
  chair?: string;
  top?: string;
  /** Planter boxes along the front of the terrace: colour and height; `enclose` adds them at both ends too. */
  planters?: string;
  planterHeight?: number;
  enclose?: boolean;
  /** Where the way in through the planters is. */
  gap?: 'start' | 'middle' | 'end';
  /** Market umbrellas over the tables, in this colour. */
  umbrella?: string;
  /** Other pieces, placed by x along the wall from the middle of the terrace (+x to the right seen from the street) and d out from the wall. */
  extras?: { kind: 'bench' | 'planter' | 'umbrella'; x: number; d: number; color?: string; width?: number; turn?: number }[];
  /** Mapped shops whose own sign board this café's sign replaces. */
  osm?: number[];
}

export interface Cafes {
  furniture: Furniture[];
  signs: SignSpot[];
  /** Map ids of shops that should get no sign of their own. */
  replaced: Set<number>;
  report: string[];
}

const hexOk = (c: string | undefined): c is string => !!c && /^#[0-9a-f]{6}$/i.test(c);

export function loadCafes(path: string, footprints: Footprint[], proj: Projection, osmKey: (f: Footprint) => string): Cafes {
  const out: Cafes = { furniture: [], signs: [], replaced: new Set(), report: [] };
  if (!existsSync(path)) return out;
  const file = JSON.parse(readFileSync(path, 'utf8')) as { cafes?: CafeSpec[] };
  const byKey = new Map<string, Footprint>();
  for (const f of footprints) if (!f.host) byKey.set(osmKey(f), f);
  let signId = -1;

  for (const c of file.cafes ?? []) {
    const f = byKey.get(c.building);
    if (!f) {
      out.report.push(`${c.sub ?? c.name ?? c.building}: no building ${c.building}`);
      continue;
    }
    const p = proj.toLocal(c.lon, c.lat);
    // The wall nearest the point; the outside is on the right going round the ring.
    const ring = oriented(f.outer, true);
    let best: { a: Pt; tx: number; ty: number; len: number; s: number; dist: number } | null = null;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1.5) continue;
      const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
      const s = Math.max(0, Math.min(len, (p[0] - a[0]) * tx + (p[1] - a[1]) * ty));
      const dist = Math.hypot(a[0] + tx * s - p[0], a[1] + ty * s - p[1]);
      if (!best || dist < best.dist) best = { a, tx, ty, len, s, dist };
    }
    if (!best) continue;
    const { a, tx, ty, len } = best;
    const nx = ty, ny = -tx;
    const heading = Math.atan2(nx, ny);
    const width = Math.min(c.width ?? 6, len);
    const mid = Math.max(width / 2, Math.min(len - width / 2, best.s));
    // x runs along the wall the way the ring goes, which is to the right seen from the street; d out from it.
    const spot = (x: number, d: number): Pt => [a[0] + tx * (mid + x) + nx * d, a[1] + ty * (mid + x) + ny * d];
    const put = (item: Omit<Furniture, 'x' | 'y' | 'heading'>, x: number, d: number, turn = 0): void => {
      const q = spot(x, d);
      out.furniture.push({ ...item, x: q[0], y: q[1], heading: heading + turn } as Furniture);
    };

    const depth = c.depth ?? 2.6, height = c.awningHeight ?? 3.1;
    const awning = hexOk(c.awning) ? c.awning : '#2f3033';
    const reach = Math.min(1.9, Math.max(1.1, depth * 0.6));
    put({ kind: 'awning', width, depth: reach, height, color: awning, color2: hexOk(c.stripes) ? c.stripes : undefined }, 0, 0);

    // Tables in a row down the middle of the terrace, chairs on the wall side and the street side.
    const planterD = hexOk(c.planters) ? 0.5 : 0;
    const usable = depth - planterD;
    const tables = Math.max(0, Math.min(12, c.tables ?? Math.max(1, Math.floor(width / 2.2))));
    for (let i = 0; i < tables; i++) {
      const x = -width / 2 + (width * (i + 0.5)) / tables;
      put({ kind: 'table', seats: c.seats ?? 2, color: hexOk(c.chair) ? c.chair : '#2b2b2b', color2: hexOk(c.top) ? c.top : '#9a7650' }, x, usable / 2 + 0.05);
      if (hexOk(c.umbrella) && i % 2 === 0) put({ kind: 'umbrella', width: 2.3, color: c.umbrella }, x, usable / 2 + 0.05);
    }

    // Planter boxes along the front, about a metre and a quarter each, leaving a way in.
    if (hexOk(c.planters)) {
      const ph = c.planterHeight ?? 0.55, gapW = 1.2;
      const gapAt = c.gap === 'start' ? -width / 2 + gapW / 2 : c.gap === 'end' ? width / 2 - gapW / 2 : 0;
      const runs: [number, number][] = [[-width / 2, gapAt - gapW / 2], [gapAt + gapW / 2, width / 2]];
      for (const [x0, x1] of runs) {
        const n = Math.round((x1 - x0) / 1.25);
        if (n < 1) continue;
        const w = (x1 - x0) / n;
        for (let i = 0; i < n; i++) put({ kind: 'planter', width: w - 0.06, depth: 0.5, height: ph, color: c.planters }, x0 + w * (i + 0.5), depth - 0.25);
      }
      if (c.enclose) {
        for (const side of [-1, 1]) {
          const n = Math.max(1, Math.round((depth - 0.9) / 1.25)), w = (depth - 0.9) / n;
          for (let i = 0; i < n; i++) put({ kind: 'planter', width: w - 0.06, depth: 0.5, height: ph, color: c.planters }, side * (width / 2 - 0.25), 0.4 + w * (i + 0.5), Math.PI / 2);
        }
      }
    }

    for (const e of c.extras ?? []) {
      const turn = ((e.turn ?? 0) * Math.PI) / 180;
      if (e.kind === 'bench') put({ kind: 'bench', color: hexOk(e.color) ? e.color : undefined }, e.x, e.d, turn);
      else if (e.kind === 'planter') put({ kind: 'planter', width: e.width ?? 1.2, depth: 0.5, height: 0.6, color: hexOk(e.color) ? e.color : '#3d3f41' }, e.x, e.d, turn);
      else put({ kind: 'umbrella', width: e.width ?? 2.3, color: hexOk(e.color) ? e.color : '#c0392b' }, e.x, e.d, turn);
    }

    // The name on the front of the awning.
    if (c.name) {
      const drop = Math.min(0.5, reach * 0.3), flap = 0.34;
      const q = spot(0, reach + 0.035), ground = 0; // height is filled in by the caller, which knows the ground
      const colors: [string, string] = c.sign && hexOk(c.sign[0]) && hexOk(c.sign[1]) ? c.sign : [awning, '#f4f1ea'];
      out.signs.push({
        id: signId--, dist: 0, x: q[0], y: q[1], h: ground + height - drop - flap / 2 + 0.01, w: Math.min(width * 0.55, 3.2), height: flap * 0.86,
        nx, ny, name: c.name, sub: c.sub, kind: 1, colors,
      });
    }
    for (const id of c.osm ?? []) out.replaced.add(id);
    out.report.push(`${c.sub ?? c.name ?? c.building}: ${width.toFixed(1)} m on ${c.building}, ${best.dist.toFixed(1)} m from the point given`);
  }
  return out;
}
