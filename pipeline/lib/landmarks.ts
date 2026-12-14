// Phase 4: hand-built buildings. The generator makes every ordinary building
// from its outline; a landmark is a building whose shape the generator cannot
// guess (a leaning wall, a hole through the middle), so its walls are written
// out by hand in pipeline/landmarks/<district>.ts and take the place of the
// generated ones for that one OSM id.
import { existsSync } from 'node:fs';
import { GROUND, MAT, STYLE, bayCode } from '../../src/shared/facadeStyles.ts';
import { at } from './buildings.ts';
import type { BuildingMeshes, Frame, Generated, Surroundings } from './buildings.ts';
import type { Footprint } from './features.ts';
import type { Solid } from './furniture.ts';
import type { Bytes4, Mesh, P3, Rgb } from './mesh.ts';
import type { Pt } from '../../src/shared/geom.ts';

/**
 * Draws one building. `generate` lets the generator draw it as usual (with any walls left out
 * for the landmark to draw itself), for a building that differs from the ordinary only in part.
 */
export type Landmark = (f: Footprint, env: Surroundings, out: BuildingMeshes, generate: (opts?: Generated) => void) => void;
/** Patches of ground a landmark wants level (a forecourt, a terrace): outline and height. */
export type Pads = (f: Footprint, ground: (x: number, y: number) => number) => { ring: Pt[]; level: number }[];
/**
 * Holes a landmark digs in the ground (the ramp down to a garage): no ground is drawn inside the outline,
 * and the landmark draws the floor and sides of the hole itself.
 */
export type Pits = (f: Footprint) => Pt[][];
export interface Landmarks { landmarks: Record<string, Landmark>; pads: Record<string, Pads>; pits: Record<string, Pits> }

/** The district's hand-built buildings, by OSM id with a type letter ("w123", "r45"). */
export async function loadLandmarks(districtId: string): Promise<Landmarks> {
  const url = new URL(`../landmarks/${districtId}.ts`, import.meta.url);
  if (!existsSync(url)) return { landmarks: {}, pads: {}, pits: {} };
  const file = (await import(url.href)) as Partial<Landmarks>;
  return { landmarks: file.landmarks ?? {}, pads: file.pads ?? {}, pits: file.pits ?? {} };
}

const sub = (a: number[], b: number[]): number[] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Map point with a height, as the game sees it: x, up, -y. */
const inGame = (p: P3): number[] => [p[0], p[2], -p[1]];

/**
 * A face that is not flat (a wall that leans more at one end than the other), cut into
 * small pieces with smooth shading. `at` gives the point for s and t in 0…1, `grid` its
 * place in the wall's window grid, `facing` roughly which way the face looks, in game space.
 */
export function patch(
  mesh: Mesh, at: (s: number, t: number) => P3, grid: (s: number, t: number) => Pt, range: [number, number, number, number],
  cuts: [number, number], facing: [number, number, number], color: Rgb, code?: { a: Bytes4; b: Bytes4 },
): void {
  const [s0, s1, t0, t1] = range, [ns, nt] = cuts, e = 1e-3;
  const ids: number[][] = [];
  for (let j = 0; j <= nt; j++) {
    const row: number[] = [];
    for (let i = 0; i <= ns; i++) {
      const s = s0 + ((s1 - s0) * i) / ns, t = t0 + ((t1 - t0) * j) / nt;
      const p = at(s, t);
      let n = cross(sub(inGame(at(s + e, t)), inGame(at(s - e, t))), sub(inGame(at(s, t + e)), inGame(at(s, t - e))));
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      n = n.map((v) => v / len);
      if (dot(n, facing) < 0) n = n.map((v) => -v);
      const [u, v] = grid(s, t);
      row.push(mesh.vertex(p[0], p[1], p[2], n as [number, number, number], color, code ? { u, v, a: code.a, b: code.b } : undefined));
    }
    ids.push(row);
  }
  // Which way round the corners must go for the face to look outward.
  const a0 = inGame(at(s0, t0)), b0 = inGame(at(s1, t0)), d0 = inGame(at(s0, t1));
  const forward = dot(cross(sub(b0, a0), sub(d0, a0)), facing) > 0;
  for (let j = 0; j < nt; j++) {
    for (let i = 0; i < ns; i++) {
      const a = ids[j][i], b = ids[j][i + 1], c = ids[j + 1][i + 1], d = ids[j + 1][i];
      if (forward) mesh.idx.push(a, b, c, a, c, d);
      else mesh.idx.push(a, c, b, a, d, c);
    }
  }
}

// ---------------------------------------------------------------- the kit hand-built buildings are made from
/** Facade bytes for a face: see src/shared/facadeStyles.ts. */
export type Code = { a: Bytes4; b: Bytes4 };
/** A face with no windows: plain wall material, with any finishes (FINISH) added together. */
export const plainCode = (seed: number, material: number, finish = 0): Code => ({ a: [STYLE.plain + 16 * GROUND.blank, seed, 0, 0], b: [0, bayCode(3), material, finish] });
/** A single pane of glass filling the face, drawn like a window; `frames` are finishes for its frame (FINISH.dark, FINISH.light, FINISH.lattice). */
export const paneCode = (seed: number, width: number, frames = 0): Code => ({ a: [STYLE.glazing + 16 * GROUND.blank, seed, 0, 0], b: [2, bayCode(width), MAT.flat, frames] });
/** The grid position a pane needs: one window filling the face. */
export const PANE_UV: [number, number, number, number] = [0, 1, 1, 2];

/** One straight wall of an outline: a frame on it (x along, d out) and its length. */
export interface Face { f: Frame; len: number }
/** The wall from a to b of an outline that runs counter-clockwise, so the outside is on the right. */
export const faceOf = (a: Pt, b: Pt): Face => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
  return { f: { o: a, tx, ty, nx: ty, ny: -tx }, len };
};
/** The way a frame's wall faces, in game space. */
export const outward = (f: Frame): [number, number, number] => [f.nx, 0, -f.ny];
/** A point of a frame at a height. */
export const p3 = (f: Frame, x: number, d: number, h: number): P3 => {
  const p = at(f, x, d);
  return [p[0], p[1], h];
};
/** A face parallel to a frame's wall, `d` out from it, from x0 to x1 and y0 to y1, facing out, with its facade grid u0, u1, v0, v1. */
export function wallQuad(mesh: Mesh, f: Frame, x0: number, x1: number, y0: number, y1: number, d: number, color: Rgb, code: Code, uv: [number, number, number, number]): void {
  const [u0, u1, v0, v1] = uv;
  mesh.quad(p3(f, x0, d, y0), p3(f, x1, d, y0), p3(f, x1, d, y1), p3(f, x0, d, y1), outward(f), color, { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], a: code.a, b: code.b });
}
/** A box for the player to bump into, in a frame: x0…x1 along, d0…d1 out, y0…y1 up. */
export function solidIn(solids: Solid[] | undefined, f: Frame, x0: number, x1: number, d0: number, d1: number, y0: number, y1: number): void {
  if (!solids) return;
  const c = at(f, (x0 + x1) / 2, (d0 + d1) / 2);
  solids.push([c[0], c[1], y0, y1, Math.abs(x1 - x0) / 2, Math.abs(d1 - d0) / 2, Math.atan2(f.nx, f.ny)]);
}
/**
 * A half-ellipse standing out from a wall, as points [x, d] of the frame from its left end round the
 * front to its right end: centre c, half-width w, reaching `depth` out.
 */
export function halfRound(c: number, w: number, depth: number, n: number): Pt[] {
  const pts: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const t = (k / n) * Math.PI;
    pts.push([c - Math.cos(t) * w, Math.sin(t) * depth]);
  }
  return pts;
}
/** A level surface over a shape in a frame (points [x, d], a fan from the first point), facing up or down. */
export function fanCap(mesh: Mesh, f: Frame, pts: Pt[], y: number, up: boolean, color: Rgb): void {
  for (let k = 1; k + 1 < pts.length; k++) {
    mesh.tri(p3(f, pts[0][0], pts[0][1], y), p3(f, pts[k][0], pts[k][1], y), p3(f, pts[k + 1][0], pts[k + 1][1], y), [0, up ? 1 : -1, 0], color);
  }
}
/** Upright faces along a line of points [x, d] in a frame, from y0 to y1, facing away from `inside` (or toward it). */
export function band(mesh: Mesh, f: Frame, pts: Pt[], y0: number, y1: number, inside: Pt, color: Rgb, toward = false): void {
  for (let k = 0; k + 1 < pts.length; k++) {
    const [a, b] = [pts[k], pts[k + 1]];
    const m = at(f, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2), c = at(f, inside[0], inside[1]);
    const dx = (m[0] - c[0]) * (toward ? -1 : 1), dy = (m[1] - c[1]) * (toward ? -1 : 1);
    mesh.quad(p3(f, a[0], a[1], y0), p3(f, b[0], b[1], y0), p3(f, b[0], b[1], y1), p3(f, a[0], a[1], y1), [dx, 0, -dy], color);
  }
}
