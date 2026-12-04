// Base terrain: the elevation tiles resampled onto a regular grid in local metres.
import type { DistrictConfig } from './config.ts';
import { loadDem } from './dem.ts';
import type { Projection } from './projection.ts';
import { Heightfield } from '../../src/shared/heightfield.ts';

export const TERRAIN_CELL = 10; // metres
const TERRAIN_PAD = 100; // metres of terrain beyond the fetch box

export interface BaseTerrain {
  hf: Heightfield;
  minH: number;
  maxH: number;
  /** lon/lat of the grid corners. */
  corners: { sw: [number, number]; se: [number, number]; nw: [number, number]; ne: [number, number] };
}

export function buildBaseTerrain(district: DistrictConfig, proj: Projection): BaseTerrain {
  const [bs, bw, bn, be] = district.fetchBBox;
  const c = [proj.toLocal(bw, bs), proj.toLocal(be, bs), proj.toLocal(bw, bn), proj.toLocal(be, bn)];
  const originX = Math.floor((Math.min(...c.map((p) => p[0])) - TERRAIN_PAD) / TERRAIN_CELL) * TERRAIN_CELL;
  const originY = Math.floor((Math.min(...c.map((p) => p[1])) - TERRAIN_PAD) / TERRAIN_CELL) * TERRAIN_CELL;
  const maxX = Math.max(...c.map((p) => p[0])) + TERRAIN_PAD;
  const maxY = Math.max(...c.map((p) => p[1])) + TERRAIN_PAD;
  const cols = Math.ceil((maxX - originX) / TERRAIN_CELL) + 1;
  const rows = Math.ceil((maxY - originY) / TERRAIN_CELL) + 1;
  const gridMaxX = originX + (cols - 1) * TERRAIN_CELL, gridMaxY = originY + (rows - 1) * TERRAIN_CELL;
  const corners = {
    sw: proj.toLonLat(originX, originY), se: proj.toLonLat(gridMaxX, originY),
    nw: proj.toLonLat(originX, gridMaxY), ne: proj.toLonLat(gridMaxX, gridMaxY),
  };
  const dem = loadDem([
    Math.min(corners.sw[1], corners.se[1]) - 0.002, Math.min(corners.sw[0], corners.nw[0]) - 0.002,
    Math.max(corners.nw[1], corners.ne[1]) + 0.002, Math.max(corners.se[0], corners.ne[0]) + 0.002,
  ]);
  let heights: Float32Array = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const [lon, lat] = proj.toLonLat(originX + i * TERRAIN_CELL, originY + j * TERRAIN_CELL);
      heights[j * cols + i] = dem.sample(lon, lat);
    }
  }
  // The source is whole metres and includes rooftops; a light blur removes the
  // 1 m terracing and the worst bumps.
  heights = gaussianBlur(heights, cols, rows, 1.5);
  let minH = Infinity, maxH = -Infinity;
  for (const h of heights) {
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  return { hf: new Heightfield({ cols, rows, cell: TERRAIN_CELL, originX, originY }, heights), minH, maxH, corners };
}

export function gaussianBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const radius = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  let sum = 0;
  for (let k = -radius; k <= radius; k++) {
    const v = Math.exp(-(k * k) / (2 * sigma * sigma));
    kernel.push(v);
    sum += v;
  }
  const tmp = new Float32Array(src.length), dst = new Float32Array(src.length);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[j * w + Math.min(w - 1, Math.max(0, i + k))] * kernel[k + radius];
    tmp[j * w + i] = acc / sum;
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += tmp[Math.min(h - 1, Math.max(0, j + k)) * w + i] * kernel[k + radius];
    dst[j * w + i] = acc / sum;
  }
  return dst;
}
