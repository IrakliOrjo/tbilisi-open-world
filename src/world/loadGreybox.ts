import type { GbData } from '../shared/greybox.ts';
import { Heightfield } from '../shared/heightfield.ts';

export interface Greybox {
  data: GbData;
  hf: Heightfield;
}

export async function loadGreybox(districtId: string): Promise<Greybox> {
  const base = `${import.meta.env.BASE_URL}world/${districtId}/greybox/`;
  const res = await fetch(base + 'greybox.json');
  if (!res.ok) throw new Error(`No grey-box data for "${districtId}". Run: npm run build:greybox`);
  const data = (await res.json()) as GbData;
  const bin = await fetch(base + data.terrain.file);
  if (!bin.ok) throw new Error('Terrain file is missing');
  const hf = new Heightfield(data.terrain, new Float32Array(await bin.arrayBuffer()));
  return { data, hf };
}

/** Converts a local position back to lon/lat (good to well under a metre at district scale). */
export function toLonLat(data: GbData, x: number, y: number): [number, number] {
  const t = data.terrain;
  const u = (x - t.originX) / ((t.cols - 1) * t.cell);
  const v = (y - t.originY) / ((t.rows - 1) * t.cell);
  const { sw, se, nw, ne } = data.corners;
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  return [
    lerp(lerp(sw[0], se[0], u), lerp(nw[0], ne[0], u), v),
    lerp(lerp(sw[1], se[1], u), lerp(nw[1], ne[1], u), v),
  ];
}

/** Finds the nearest named street to a point. */
export class StreetIndex {
  private cell = 60;
  private grid = new Map<string, number[]>();
  private data: GbData;

  constructor(data: GbData) {
    this.data = data;
    data.roads.forEach((r, idx) => {
      if (!r.name || r.cls === 'steps' || r.cls === 'footway' || r.cls === 'path') return;
      for (let i = 0; i < r.pts.length; i += 2) {
        const k = `${Math.floor(r.pts[i] / this.cell)},${Math.floor(r.pts[i + 1] / this.cell)}`;
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        if (list[list.length - 1] !== idx) list.push(idx);
      }
    });
  }

  nearest(x: number, y: number): { name: string; nameEn?: string; dist: number } | null {
    const ci = Math.floor(x / this.cell), cj = Math.floor(y / this.cell);
    let best: { name: string; nameEn?: string; dist: number } | null = null;
    for (let i = ci - 2; i <= ci + 2; i++) {
      for (let j = cj - 2; j <= cj + 2; j++) {
        for (const idx of this.grid.get(`${i},${j}`) ?? []) {
          const r = this.data.roads[idx];
          for (let p = 2; p < r.pts.length; p += 2) {
            const d = segDist(x, y, r.pts[p - 2], r.pts[p - 1], r.pts[p], r.pts[p + 1]);
            if (!best || d < best.dist) best = { name: r.name!, nameEn: r.nameEn, dist: d };
          }
        }
      }
    }
    return best;
  }
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
