// Step 1.3: the ground everything stands on. Starts from the base terrain,
// then reshapes it around the street network so each street is level across
// its width and the land beside it blends back to the natural slope.
import type { Heightfield } from '../../src/shared/heightfield.ts';
import type { Street } from './streets.ts';

export interface Raster {
  cols: number;
  rows: number;
  cell: number;
  originX: number;
  originY: number;
  data: Float32Array;
}

export function sampleRaster(r: Raster, x: number, y: number): number {
  let u = (x - r.originX) / r.cell, v = (y - r.originY) / r.cell;
  u = Math.min(Math.max(u, 0), r.cols - 1.000001);
  v = Math.min(Math.max(v, 0), r.rows - 1.000001);
  const i = Math.floor(u), j = Math.floor(v);
  u -= i;
  v -= j;
  const k = j * r.cols + i, d = r.data;
  return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + r.cols] * (1 - u) + d[k + r.cols + 1] * u) * v;
}

/** Upward-pointing unit normal of the surface, in game space (x east, y up, z south). */
export function rasterNormal(r: Raster, x: number, y: number): [number, number, number] {
  const e = r.cell;
  const dx = (sampleRaster(r, x + e, y) - sampleRaster(r, x - e, y)) / (2 * e);
  const dy = (sampleRaster(r, x, y + e) - sampleRaster(r, x, y - e)) / (2 * e);
  const len = Math.hypot(dx, 1, dy);
  return [-dx / len, 1 / len, dy / len];
}

const GROUND_CELL = 2; // metres

export function buildGround(base: Heightfield, streets: Street[]): Raster {
  const bm = base.meta;
  const cols = Math.floor(((bm.cols - 1) * bm.cell) / GROUND_CELL) + 1;
  const rows = Math.floor(((bm.rows - 1) * bm.cell) / GROUND_CELL) + 1;
  const { originX, originY } = bm;
  const natural = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) natural[j * cols + i] = base.sample(originX + i * GROUND_CELL, originY + j * GROUND_CELL);

  const sumW = new Float32Array(cols * rows), sumWZ = new Float32Array(cols * rows), maxK = new Float32Array(cols * rows);
  // The elevation data is radar from orbit and reads a few metres high among tall buildings and
  // trees. A graded street is the better measure of where the ground really is, so the amount by
  // which each street sits above or below the data is carried over to the land around it: city
  // blocks follow their streets, and no bank or pit is left where the data had a bump.
  const shiftW = new Float32Array(cols * rows), shiftWR = new Float32Array(cols * rows), shiftK = new Float32Array(cols * rows);
  // A street that runs onto a bridge shapes no ground beyond its end: the land falls away there and the deck carries on.
  const bridgeEnds = new Set<number>();
  for (const s of streets) if (s.bridge) { bridgeEnds.add(s.nodeIds[0]); bridgeEnds.add(s.nodeIds[s.nodeIds.length - 1]); }
  for (const s of streets) {
    if (s.kind === 'sidewalk' || s.bridge) continue; // sidewalks ride on their street; bridges leave the ground alone
    const openStart = bridgeEnds.has(s.nodeIds[0]), openEnd = bridgeEnds.has(s.nodeIds[s.nodeIds.length - 1]);
    const drive = s.kind === 'drive';
    // Flat zone beyond the paved edge, and the distance over which the land blends back.
    const margin = drive ? 0.8 : 0.3;
    const blend = !drive ? (s.kind === 'steps' ? 2.5 : 3) : s.cls === 'service' ? 6 : 12;
    const priority = drive ? (s.cls === 'service' ? 0.3 : 1) : 0.05;
    // Streets for cars also correct the land around them (see below): fully out to `full`, fading to nothing at `far`.
    const full = !drive ? 0 : s.cls === 'service' ? 8 : 30, far = !drive ? 0 : s.cls === 'service' ? 28 : 90;
    const reach = Math.max(s.paveL, s.paveR) + margin + Math.max(blend, far);
    for (let n = 1; n < s.line.length; n++) {
      const [ax, ay] = s.line[n - 1], [bx, by] = s.line[n];
      const za = s.z[n - 1], zb = s.z[n];
      // Height added or dug away to make room under a bridge is the road's alone: the land around does not follow it.
      const ra = za - (s.lift?.[n - 1] ?? 0) - base.sample(ax, ay), rb = zb - (s.lift?.[n] ?? 0) - base.sample(bx, by);
      const first = openStart && n === 1, last = openEnd && n === s.line.length - 1;
      const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
      if (l2 < 1e-6) continue;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - originX) / GROUND_CELL));
      const i1 = Math.min(cols - 1, Math.ceil((Math.max(ax, bx) + reach - originX) / GROUND_CELL));
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - reach - originY) / GROUND_CELL));
      const j1 = Math.min(rows - 1, Math.ceil((Math.max(ay, by) + reach - originY) / GROUND_CELL));
      for (let j = j0; j <= j1; j++) {
        const py = originY + j * GROUND_CELL;
        for (let i = i0; i <= i1; i++) {
          const px = originX + i * GROUND_CELL;
          const along = ((px - ax) * ex + (py - ay) * ey) / l2;
          if ((first && along < 0) || (last && along > 1)) continue;
          const t = Math.max(0, Math.min(1, along));
          const qx = ax + ex * t, qy = ay + ey * t;
          const d = Math.hypot(px - qx, py - qy);
          const left = ex * (py - ay) - ey * (px - ax) > 0;
          const flat = (left ? s.paveL : s.paveR) + margin;
          const c = j * cols + i;
          if (d < flat + far) {
            const u = Math.max(0, (d - flat - full) / (far - full));
            const k2 = 1 - u * u * (3 - 2 * u);
            // The nearest street counts most.
            const w2 = (k2 * priority) / ((d + 4) * (d + 4));
            shiftW[c] += w2;
            shiftWR[c] += w2 * (ra + (rb - ra) * t);
            if (k2 > shiftK[c]) shiftK[c] = k2;
          }
          if (d > flat + blend) continue;
          let k = 1;
          if (d > flat) {
            const u = (d - flat) / blend;
            k = 1 - u * u * (3 - 2 * u);
          }
          // On the street itself its own height holds, whatever passes close by at another height
          // (a ramp up to a flyover beside the road that stays down).
          const w = (d > flat ? k * k * k * k : 1000) * priority;
          sumW[c] += w;
          sumWZ[c] += w * (za + (zb - za) * t);
          if (k > maxK[c]) maxK[c] = k;
        }
      }
    }
  }
  const data = new Float32Array(cols * rows);
  for (let c = 0; c < data.length; c++) {
    const land = shiftW[c] > 0 ? natural[c] + shiftK[c] * (shiftWR[c] / shiftW[c]) : natural[c];
    data[c] = sumW[c] > 0 ? land + maxK[c] * (sumWZ[c] / sumW[c] - land) : land;
  }
  return { cols, rows, cell: GROUND_CELL, originX, originY, data };
}

/** Levels the ground inside an outline to one height, easing back to the land around it over `margin` metres. */
export function levelGround(r: Raster, ring: [number, number][], level: number, margin: number): void {
  shapeGround(r, ring, () => level, margin);
}

/** How strongly a hand-shaped patch holds a point: 1 inside its outline, fading to 0 at `margin` metres outside it. */
export function shapeWeight(ring: [number, number][], margin: number, x: number, y: number): number {
  let inside = false, d = Infinity;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [ax, ay] = ring[a], [bx, by] = ring[b];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const ex = bx - ax, ey = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
  }
  if (inside) return 1;
  if (d >= margin) return 0;
  const u = d / margin;
  return 1 - u * u * (3 - 2 * u);
}

/** Brings the ground inside an outline to the height `level` gives for each point (a terrace, a ramp), blending back over `margin` metres. */
export function shapeGround(r: Raster, ring: [number, number][], level: (x: number, y: number) => number, margin: number): void {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  const i0 = Math.max(0, Math.floor((Math.min(...xs) - margin - r.originX) / r.cell)), i1 = Math.min(r.cols - 1, Math.ceil((Math.max(...xs) + margin - r.originX) / r.cell));
  const j0 = Math.max(0, Math.floor((Math.min(...ys) - margin - r.originY) / r.cell)), j1 = Math.min(r.rows - 1, Math.ceil((Math.max(...ys) + margin - r.originY) / r.cell));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = r.originX + i * r.cell, y = r.originY + j * r.cell;
      const k = shapeWeight(ring, margin, x, y);
      if (k > 0) r.data[j * r.cols + i] += k * (level(x, y) - r.data[j * r.cols + i]);
    }
  }
}

export const COVER = { bare: 0, grass: 1, wood: 2, water: 3 } as const;

/**
 * Land cover on a 4 m grid: rough grass by default, bare earth in built-up places,
 * then the mapped areas (largest first, so small ones stay on top).
 */
export function buildCover(
  ground: Raster, areas: { kind: number; outer: number[]; holes?: number[][] }[], builtUp: { x: number; y: number; r: number }[],
): Raster {
  const cell = 4;
  const cols = Math.floor(((ground.cols - 1) * ground.cell) / cell) + 1;
  const rows = Math.floor(((ground.rows - 1) * ground.cell) / cell) + 1;
  const data = new Float32Array(cols * rows).fill(COVER.grass);
  for (const b of builtUp) {
    const i0 = Math.max(0, Math.ceil((b.x - b.r - ground.originX) / cell)), i1 = Math.min(cols - 1, Math.floor((b.x + b.r - ground.originX) / cell));
    const j0 = Math.max(0, Math.ceil((b.y - b.r - ground.originY) / cell)), j1 = Math.min(rows - 1, Math.floor((b.y + b.r - ground.originY) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (Math.hypot(ground.originX + i * cell - b.x, ground.originY + j * cell - b.y) <= b.r) data[j * cols + i] = COVER.bare;
      }
    }
  }
  for (const a of areas) {
    const rings = [a.outer, ...(a.holes ?? [])];
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < a.outer.length; i += 2) { y0 = Math.min(y0, a.outer[i]); y1 = Math.max(y1, a.outer[i]); }
    const j0 = Math.max(0, Math.ceil((y0 - ground.originY) / cell)), j1 = Math.min(rows - 1, Math.floor((y1 - ground.originY) / cell));
    for (let j = j0; j <= j1; j++) {
      const y = ground.originY + j * cell;
      const xs: number[] = [];
      for (const f of rings) {
        for (let i = 0, p = f.length - 2; i < f.length; p = i, i += 2) {
          const ya = f[p + 1], yb = f[i + 1];
          if (ya > y !== yb > y) xs.push(f[p] + ((y - ya) / (yb - ya)) * (f[i] - f[p]));
        }
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - ground.originX) / cell)), i1 = Math.min(cols - 1, Math.floor((xs[k + 1] - ground.originX) / cell));
        for (let i = i0; i <= i1; i++) data[j * cols + i] = a.kind;
      }
    }
  }
  return { cols, rows, cell, originX: ground.originX, originY: ground.originY, data };
}

/** Nearest-cell lookup of land cover. */
export function coverAt(cover: Raster, x: number, y: number): number {
  const i = Math.min(cover.cols - 1, Math.max(0, Math.round((x - cover.originX) / cover.cell)));
  const j = Math.min(cover.rows - 1, Math.max(0, Math.round((y - cover.originY) / cover.cell)));
  return cover.data[j * cover.cols + i];
}
