// Phase 4: hand-built buildings. The generator makes every ordinary building
// from its outline; a landmark is a building whose shape the generator cannot
// guess (a leaning wall, a hole through the middle), so its walls are written
// out by hand in pipeline/landmarks/<district>.ts and take the place of the
// generated ones for that one OSM id.
import { existsSync } from 'node:fs';
import type { BuildingMeshes, Surroundings } from './buildings.ts';
import type { Footprint } from './features.ts';
import type { Bytes4, Mesh, P3, Rgb } from './mesh.ts';
import type { Pt } from '../../src/shared/geom.ts';

export type Landmark = (f: Footprint, env: Surroundings, out: BuildingMeshes) => void;
/** Patches of ground a landmark wants level (a forecourt, a terrace): outline and height. */
export type Pads = (f: Footprint, ground: (x: number, y: number) => number) => { ring: Pt[]; level: number }[];
export interface Landmarks { landmarks: Record<string, Landmark>; pads: Record<string, Pads> }

/** The district's hand-built buildings, by OSM id with a type letter ("w123", "r45"). */
export async function loadLandmarks(districtId: string): Promise<Landmarks> {
  const url = new URL(`../landmarks/${districtId}.ts`, import.meta.url);
  if (!existsSync(url)) return { landmarks: {}, pads: {} };
  const file = (await import(url.href)) as Partial<Landmarks>;
  return { landmarks: file.landmarks ?? {}, pads: file.pads ?? {} };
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
