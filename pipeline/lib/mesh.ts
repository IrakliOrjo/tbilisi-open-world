// Mesh building for the pipeline. Input coordinates are map metres
// (x east, y north) plus a height; output is game space (x, up, -y).
// Meshes carry no texture coordinates: the game's materials texture every
// surface from its position in the world, so textures line up across tiles.
import earcut from 'earcut';
import type { Pt } from '../../src/shared/geom.ts';
import type { Polygon } from './clip.ts';

export type Rgb = [number, number, number];
/** A point on the map with a height: [x, y, h]. */
export type P3 = [number, number, number];

/** Four small whole numbers (0–255) stored with a vertex. */
export type Bytes4 = [number, number, number, number];
/**
 * Extra vertex data for building walls: where the point sits in the grid of
 * window bays and storeys, and how the wall should be drawn (see src/game/facade.ts).
 */
export interface FacadeAttr { u: number; v: number; a: Bytes4; b: Bytes4 }
/** Drawn as a plain coloured surface with no windows. */
export const PLAIN: { a: Bytes4; b: Bytes4 } = { a: [15, 0, 0, 0], b: [0, 0, 7, 0] };

export class Mesh {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  fa: number[] = [];
  fb: number[] = [];
  idx: number[] = [];
  readonly hasColor: boolean;
  /** Carries facade data; colours are then sRGB and stored as bytes. */
  readonly hasFacade: boolean;

  /** When set, colours are given as sRGB and stored as linear light, which plain vertex-coloured materials expect. */
  private readonly toLinear: boolean;

  constructor(hasColor = false, hasFacade = false, srgbInput = false) {
    this.hasColor = hasColor || hasFacade;
    this.hasFacade = hasFacade;
    this.toLinear = srgbInput && !hasFacade;
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  vertex(x: number, y: number, h: number, n: [number, number, number], c?: Rgb, f?: FacadeAttr): number {
    this.pos.push(x, h, -y);
    this.nrm.push(n[0], n[1], n[2]);
    if (this.hasColor) {
      if (c && this.toLinear) for (const v of c) this.col.push(v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      else this.col.push(...(c ?? [1, 1, 1]));
    }
    if (this.hasFacade) {
      this.uv.push(f?.u ?? 0, f?.v ?? 0);
      this.fa.push(...(f?.a ?? PLAIN.a));
      this.fb.push(...(f?.b ?? PLAIN.b));
    }
    return this.pos.length / 3 - 1;
  }

  /**
   * A flat four-sided face. Corners go around the face; the winding is fixed to face `facing`.
   * `uv` gives the facade grid position of each corner, in the same order.
   */
  quad(a: P3, b: P3, c: P3, d: P3, facing: [number, number, number], color?: Rgb, f?: { uv: [Pt, Pt, Pt, Pt]; a: Bytes4; b: Bytes4 }): void {
    // Face normal in game space from the corner order.
    const ux = b[0] - a[0], uy = b[2] - a[2], uz = -(b[1] - a[1]);
    const vx = d[0] - a[0], vy = d[2] - a[2], vz = -(d[1] - a[1]);
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const flip = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
    const n: [number, number, number] = flip ? [-nx, -ny, -nz] : [nx, ny, nz];
    const at = (i: number): FacadeAttr | undefined => (f ? { u: f.uv[i][0], v: f.uv[i][1], a: f.a, b: f.b } : undefined);
    const i0 = this.vertex(a[0], a[1], a[2], n, color, at(0));
    const i1 = this.vertex(b[0], b[1], b[2], n, color, at(1));
    const i2 = this.vertex(c[0], c[1], c[2], n, color, at(2));
    const i3 = this.vertex(d[0], d[1], d[2], n, color, at(3));
    if (flip) this.idx.push(i0, i2, i1, i0, i3, i2);
    else this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  /** A flat triangle with its own normal, facing whichever way its corners run counter-clockwise seen from `facing`. */
  tri(a: P3, b: P3, c: P3, facing: [number, number, number], color?: Rgb): void {
    const ux = b[0] - a[0], uy = b[2] - a[2], uz = -(b[1] - a[1]);
    const vx = c[0] - a[0], vy = c[2] - a[2], vz = -(c[1] - a[1]);
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len; ny /= len; nz /= len;
    const flip = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
    const n: [number, number, number] = flip ? [-nx, -ny, -nz] : [nx, ny, nz];
    const i0 = this.vertex(a[0], a[1], a[2], n, color);
    const i1 = this.vertex(b[0], b[1], b[2], n, color);
    const i2 = this.vertex(c[0], c[1], c[2], n, color);
    if (flip) this.idx.push(i0, i2, i1);
    else this.idx.push(i0, i1, i2);
  }
}

export interface SurfaceOptions {
  /** Height of the surface at a map point. */
  height(x: number, y: number): number;
  /** Surface normal at a map point, game space. */
  normal(x: number, y: number): [number, number, number];
  color?(x: number, y: number): Rgb;
  /**
   * Triangles are split until no edge is longer than this, so the surface follows the ground.
   * Surfaces that touch must use the same value: then they split their common edge at the
   * same points and no gap can open between them.
   */
  maxEdge: number;
}

/** Triangulates a polygon and lays it on the ground as an upward-facing surface. */
export function surface(mesh: Mesh, poly: Polygon, o: SurfaceOptions): void {
  const flat: number[] = [];
  const holeStarts: number[] = [];
  for (const [x, y] of poly.outer) flat.push(x, y);
  for (const h of poly.holes) {
    holeStarts.push(flat.length / 2);
    for (const [x, y] of h) flat.push(x, y);
  }
  const tris = earcut(flat, holeStarts);
  if (!tris.length) return;

  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < flat.length; i += 2) { xs.push(flat[i]); ys.push(flat[i + 1]); }
  const mid = new Map<number, number>();
  const midpoint = (a: number, b: number): number => {
    const key = a < b ? a * 4194304 + b : b * 4194304 + a;
    let m = mid.get(key);
    if (m === undefined) {
      m = xs.length;
      xs.push((xs[a] + xs[b]) / 2);
      ys.push((ys[a] + ys[b]) / 2);
      mid.set(key, m);
    }
    return m;
  };
  // Longest-edge bisection. A shared edge is always split at the same midpoint, so no cracks open.
  const max2 = o.maxEdge * o.maxEdge;
  const stack: number[] = [...tris];
  const done: number[] = [];
  while (stack.length) {
    const c = stack.pop()!, b = stack.pop()!, a = stack.pop()!;
    const ab = (xs[a] - xs[b]) ** 2 + (ys[a] - ys[b]) ** 2;
    const bc = (xs[b] - xs[c]) ** 2 + (ys[b] - ys[c]) ** 2;
    const ca = (xs[c] - xs[a]) ** 2 + (ys[c] - ys[a]) ** 2;
    const longest = Math.max(ab, bc, ca);
    if (longest <= max2) { done.push(a, b, c); continue; }
    if (longest === ab) { const m = midpoint(a, b); stack.push(a, m, c, m, b, c); }
    else if (longest === bc) { const m = midpoint(b, c); stack.push(a, b, m, a, m, c); }
    else { const m = midpoint(c, a); stack.push(a, b, m, m, b, c); }
  }

  const remap = new Int32Array(xs.length).fill(-1);
  const use = (i: number): number => {
    if (remap[i] < 0) {
      const x = xs[i], y = ys[i];
      remap[i] = mesh.vertex(x, y, o.height(x, y), o.normal(x, y), o.color?.(x, y));
    }
    return remap[i];
  };
  for (let t = 0; t < done.length; t += 3) {
    const a = done[t], b = done[t + 1], c = done[t + 2];
    const ccw = (xs[b] - xs[a]) * (ys[c] - ys[a]) - (xs[c] - xs[a]) * (ys[b] - ys[a]) > 0;
    // Counter-clockwise on the map faces up in game space.
    if (ccw) mesh.idx.push(use(a), use(b), use(c));
    else mesh.idx.push(use(a), use(c), use(b));
  }
}

export interface WallOptions {
  top(x: number, y: number): number;
  bottom(x: number, y: number): number;
  /** Return true for edges that must not get a wall (edges cut by the tile border). */
  skip?(a: Pt, b: Pt): boolean;
  /** Long edges are split until no piece is longer than this, so the wall follows sloping ground. */
  maxEdge?: number;
  color?: Rgb;
}

/** Vertical faces around a polygon's outline and holes, facing outward. */
export function walls(mesh: Mesh, poly: Polygon, o: WallOptions): void {
  const maxEdge = o.maxEdge ?? Infinity;
  const face = (a: Pt, b: Pt, facing: [number, number, number]): void => {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > maxEdge) {
      // Halve long edges the same way surface() does, so the wall meets the surface it borders.
      const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      face(a, m, facing);
      face(m, b, facing);
      return;
    }
    mesh.quad([a[0], a[1], o.bottom(a[0], a[1])], [b[0], b[1], o.bottom(b[0], b[1])], [b[0], b[1], o.top(b[0], b[1])], [a[0], a[1], o.top(a[0], a[1])], facing, o.color);
  };
  for (const ring of [poly.outer, ...poly.holes]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.01 || o.skip?.(a, b)) continue;
      // Outer rings run counter-clockwise and holes clockwise, so outside is on the right of travel.
      face(a, b, [(b[1] - a[1]) / len, 0, (b[0] - a[0]) / len]);
    }
  }
}
