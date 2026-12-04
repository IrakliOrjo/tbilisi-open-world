// Geometry builders with no rendering-library dependency, so the same code can
// later run in the offline pipeline. Output space is the game's 3D space:
// X = east, Y = up, Z = south (so map y becomes -Z).
import earcut from 'earcut';
import type { Heightfield } from './heightfield.ts';

export interface MeshArrays {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

export type Rgb = [number, number, number];

/** Collects triangles from many objects into one mesh. */
export class MeshBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: Rgb): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  build(): MeshArrays {
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      colors: new Float32Array(this.col),
      indices: new Uint32Array(this.idx),
    };
  }
}

function ringSignedArea(f: number[]): number {
  let a = 0;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += f[j] * f[i + 1] - f[i] * f[j + 1];
  return a / 2;
}

function reversed(f: number[]): number[] {
  const out: number[] = [];
  for (let i = f.length - 2; i >= 0; i -= 2) out.push(f[i], f[i + 1]);
  return out;
}

/**
 * Extrudes a footprint (flat [x, y, …] rings in map metres) between two
 * heights. Returns the index of the first vertex it added, so callers can
 * recolour a building later.
 */
export function extrudeFootprint(
  mb: MeshBuilder, outerIn: number[], holesIn: number[][] | undefined,
  bottom: number, top: number, wall: Rgb, roof: Rgb, capBottom: boolean,
): { first: number; count: number } {
  const first = mb.vertexCount;
  const outer = ringSignedArea(outerIn) >= 0 ? outerIn : reversed(outerIn);
  const holes = (holesIn ?? []).map((h) => (ringSignedArea(h) <= 0 ? h : reversed(h)));

  // Walls: one flat quad per edge. With the outer ring counter-clockwise and
  // holes clockwise, the right-hand side of each edge is always outside.
  for (const ring of [outer, ...holes]) {
    for (let i = 0; i < ring.length; i += 2) {
      const ax = ring[i], ay = ring[i + 1];
      const j = (i + 2) % ring.length;
      const bx = ring[j], by = ring[j + 1];
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      const nx = dy / len, nz = dx / len; // outward normal, already in 3D space
      const v0 = mb.vertex(ax, bottom, -ay, nx, 0, nz, wall);
      const v1 = mb.vertex(bx, bottom, -by, nx, 0, nz, wall);
      const v2 = mb.vertex(bx, top, -by, nx, 0, nz, wall);
      const v3 = mb.vertex(ax, top, -ay, nx, 0, nz, wall);
      mb.triangle(v0, v1, v2);
      mb.triangle(v0, v2, v3);
    }
  }

  // Roof (and floor for raised parts).
  const coords = [...outer];
  const holeStarts: number[] = [];
  for (const h of holes) {
    holeStarts.push(coords.length / 2);
    coords.push(...h);
  }
  const tris = earcut(coords, holeStarts);
  const cap = (y: number, up: boolean): void => {
    const base = mb.vertexCount;
    for (let i = 0; i < coords.length; i += 2) mb.vertex(coords[i], y, -coords[i + 1], 0, up ? 1 : -1, 0, roof);
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      const ccw =
        (coords[b * 2] - coords[a * 2]) * (coords[c * 2 + 1] - coords[a * 2 + 1]) -
        (coords[c * 2] - coords[a * 2]) * (coords[b * 2 + 1] - coords[a * 2 + 1]) > 0;
      // Counter-clockwise on the map faces up in 3D.
      if (ccw === up) mb.triangle(base + a, base + b, base + c);
      else mb.triangle(base + a, base + c, base + b);
    }
  };
  cap(top, true);
  if (capBottom) cap(bottom, false);
  return { first, count: mb.vertexCount - first };
}

/**
 * A flat strip of the given width along a line, laid on the terrain.
 * Both edges take their own ground height, so the strip follows cross-slopes.
 */
export function ribbon(mb: MeshBuilder, line: number[], width: number, hf: Heightfield, lift: number, color: Rgb, step = 5): void {
  // Densify so the strip hugs the terrain between map points.
  const pts: number[] = [line[0], line[1]];
  for (let i = 2; i < line.length; i += 2) {
    const ax = line[i - 2], ay = line[i - 1], bx = line[i], by = line[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) pts.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  const count = pts.length / 2;
  if (count < 2) return;
  const half = width / 2;
  const base = mb.vertexCount;
  for (let i = 0; i < count; i++) {
    const x = pts[i * 2], y = pts[i * 2 + 1];
    const px = pts[Math.max(0, i - 1) * 2], py = pts[Math.max(0, i - 1) * 2 + 1];
    const qx = pts[Math.min(count - 1, i + 1) * 2], qy = pts[Math.min(count - 1, i + 1) * 2 + 1];
    // Left-hand normal of the incoming and outgoing directions, averaged (a simple mitre).
    let n1x = -(y - py), n1y = x - px, n2x = -(qy - y), n2y = qx - x;
    const l1 = Math.hypot(n1x, n1y) || 1, l2 = Math.hypot(n2x, n2y) || 1;
    n1x /= l1; n1y /= l1; n2x /= l2; n2y /= l2;
    if (i === 0) { n1x = n2x; n1y = n2y; }
    if (i === count - 1) { n2x = n1x; n2y = n1y; }
    let mx = n1x + n2x, my = n1y + n2y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n1x; my = n1y; } else { mx /= ml; my /= ml; }
    const scale = Math.min(2, 1 / Math.max(0.5, mx * n1x + my * n1y));
    const ox = mx * half * scale, oy = my * half * scale;
    const lx = x + ox, ly = y + oy, rx = x - ox, ry = y - oy;
    mb.vertex(lx, hf.sample(lx, ly) + lift, -ly, 0, 1, 0, color);
    mb.vertex(rx, hf.sample(rx, ry) + lift, -ry, 0, 1, 0, color);
  }
  for (let i = 0; i < count - 1; i++) {
    const l0 = base + i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
    // Travelling forward with left on the left: (r0, r1, l1) is counter-clockwise on the map.
    mb.triangle(r0, r1, l1);
    mb.triangle(r0, l1, l0);
  }
}

/** The terrain grid as a mesh with smooth normals and UVs covering the whole grid. */
export function terrainMesh(hf: Heightfield): { positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array } {
  const { cols, rows, cell, originX, originY } = hf.meta;
  const d = hf.data;
  const positions = new Float32Array(cols * rows * 3);
  const normals = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      positions[k * 3] = originX + i * cell;
      positions[k * 3 + 1] = d[k];
      positions[k * 3 + 2] = -(originY + j * cell);
      const dhdx = (d[j * cols + Math.min(cols - 1, i + 1)] - d[j * cols + Math.max(0, i - 1)]) / (2 * cell);
      const dhdy = (d[Math.min(rows - 1, j + 1) * cols + i] - d[Math.max(0, j - 1) * cols + i]) / (2 * cell);
      const len = Math.hypot(dhdx, 1, dhdy);
      normals[k * 3] = -dhdx / len;
      normals[k * 3 + 1] = 1 / len;
      normals[k * 3 + 2] = dhdy / len;
      uvs[k * 2] = i / (cols - 1);
      uvs[k * 2 + 1] = j / (rows - 1);
    }
  }
  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let t = 0;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, e = c + 1;
      indices[t++] = a; indices[t++] = b; indices[t++] = e;
      indices[t++] = a; indices[t++] = e; indices[t++] = c;
    }
  }
  return { positions, normals, uvs, indices };
}
