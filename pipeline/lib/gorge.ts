// Gorges: ground cut out along an exact outline, with upright rock between its floor and the land above. The ground
// grid (2 m) cannot hold a cliff, so nothing of a gorge goes into it: inside an outline the height comes from the
// gorge's own floor, and the rock faces, the stream and the waterfall are meshes of their own.
import { existsSync, readFileSync } from 'node:fs';
import { bufferLine, difference, intersect, ringRegion, toPolygons, union, type Region } from './clip.ts';
import { surface, type Mesh, type Rgb } from './mesh.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { GorgeFloors, type GorgeShape } from '../../src/shared/gorge.ts';
import type { Street } from './streets.ts';

type Height = (x: number, y: number) => number;
type P3 = [number, number, number];

interface RawGorge {
  name: string;
  /** Outline of the top edge, map metres. */
  ring?: Pt[];
  /** Cut along a line as well: a stream bed `half` metres wide each side. */
  along?: { line: Pt[]; half: number };
  /** Its floor: points along its length, each with the height there [x, y, metres above the sea]. */
  floor: [number, number, number][];
  /** Lines where the floor runs out level on to the land: over the last `blend` metres it comes to the land's height. */
  exits?: [Pt, Pt][];
  blend?: number;
  /** The stream: its line, half its width, and how high the water stands over the floor. */
  water?: { line: Pt[]; half: number; lift: number };
  /** Pools: round, at the water's height there. */
  pools?: { at: Pt; r: number }[];
  /** What the floor is: bare earth or rock. */
  bed: 'earth' | 'rock';
  /** A railing on the land along the edge. */
  rail?: boolean;
}
interface RawFall { lip: [Pt, Pt]; top: number; foot: number; out: Pt; strands: [number, number][] }

interface Gorge { raw: RawGorge; region: Region; rings: { outer: Pt[]; holes: Pt[][] }[] }

const hash = (a: number, b: number, c: number): number => {
  const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
/** Smooth noise 0–1 over the map, a different one for every layer of rock. */
const noise = (x: number, y: number, layer: number): number => {
  const i = Math.floor(x), j = Math.floor(y), s = (t: number): number => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j);
  return (hash(i, j, layer) * (1 - u) + hash(i + 1, j, layer) * u) * (1 - v) + (hash(i, j + 1, layer) * (1 - u) + hash(i + 1, j + 1, layer) * u) * v;
};

const readFile = (path: string): { gorges?: RawGorge[]; falls?: RawFall[] } => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {});
const shapesOf = (raw: RawGorge[]): Gorge[] => raw.map((g) => {
  const pools = (g.pools ?? []).map((p) => bufferLine([[p.at[0] - 0.01, p.at[1]], [p.at[0] + 0.01, p.at[1]]], p.r));
  const region = union(g.ring ? ringRegion(g.ring) : [], g.along ? bufferLine(g.along.line, g.along.half) : [], ...pools);
  return { raw: g, region, rings: toPolygons(region, 1) };
});

export class Gorges extends GorgeFloors {
  readonly list: Gorge[];
  readonly falls: RawFall[];

  constructor(path: string, land: Height) {
    const raw = readFile(path), list = shapesOf(raw.gorges ?? []);
    super(list.map((g): GorgeShape => ({ rings: g.rings, floor: g.raw.floor, exits: g.raw.exits, blend: g.raw.blend })), land);
    this.list = list;
    this.falls = raw.falls ?? [];
  }

  /** Whether a line runs mostly down in a gorge (such a path must not pull the land above down to itself). */
  carries(line: Pt[]): boolean { return line.filter(([x, y]) => this.at(x, y) >= 0).length * 2 > line.length; }

  /** The ground each gorge covers itself, less what later ones cut out of it. */
  regionOf(i: number): Region {
    const later = this.list.slice(i + 1).map((g) => g.region);
    return later.length ? difference(this.list[i].region, union(...later)) : this.list[i].region;
  }
  get whole(): Region { return this.list.length ? union(...this.list.map((g) => g.region)) : []; }

  /** Whether the ground at a point is a gorge's bare rock or stream, where nothing grows or stands. */
  onRock(x: number, y: number): boolean { const i = this.at(x, y); return i >= 0 && this.list[i].raw.bed === 'rock'; }

  /** Of the trees the rules plant on the floor of a gorge only one in four stays: it is a rocky place, and they hide it. */
  bare(x: number, y: number): boolean { return this.at(x, y) >= 0 && hash(Math.round(x), Math.round(y), 1) > 0.25; }

  touches(x0: number, y0: number, x1: number, y1: number): boolean {
    return this.boxes.some((b) => b[0] < x1 + 2 && b[2] > x0 - 2 && b[1] < y1 + 2 && b[3] > y0 - 2);
  }

  /** The upright edges: pieces of outline about a metre long, `n` pointing into the gorge. */
  edges(): { a: Pt; b: Pt; na: Pt; nb: Pt; i: number; up: number }[] {
    const out: { a: Pt; b: Pt; na: Pt; nb: Pt; i: number; up: number }[] = [];
    this.list.forEach((g, i) => {
      for (const poly of g.rings) for (const ring of [poly.outer, ...poly.holes]) {
        const pts: Pt[] = [];
        ring.forEach((a, k) => {
          const b = ring[(k + 1) % ring.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.1));
          for (let q = 0; q < n; q++) pts.push([a[0] + ((b[0] - a[0]) * q) / n, a[1] + ((b[1] - a[1]) * q) / n]);
        });
        // The outer ring runs counter-clockwise and the holes clockwise, so the gorge is on the left of travel.
        const normal = pts.map((_, k): Pt => {
          const a = pts[(k + pts.length - 1) % pts.length], b = pts[(k + 1) % pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        });
        pts.forEach((a, k) => {
          const m = (k + 1) % pts.length, b = pts[m], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (l < 0.02) return;
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
          if (this.at(mx + nx * 0.06, my + ny * 0.06) !== i) return; // a later one is cut in there
          const up = this.at(mx - nx * 0.06, my - ny * 0.06);
          if (up > i) return; // that one draws the face between the two
          out.push({ a, b, na: normal[k], nb: normal[m], i, up });
        });
      }
    });
    return out;
  }

  /** Where a railing stands on the land along the edge: lines a step back from it, wherever the drop is deep and `free` says there is room. */
  rails(free: (x: number, y: number) => boolean): Pt[][] {
    const out: Pt[][] = [], back = 0.45;
    let end: Pt | null = null;
    for (const e of this.edges()) {
      const p = (q: Pt, n: Pt): Pt => [q[0] - n[0] * back, q[1] - n[1] * back], a = p(e.a, e.na), b = p(e.b, e.nb);
      const drop = this.floor(e.up, a[0], a[1]) - this.floor(e.i, e.a[0], e.a[1]);
      if (!this.list[e.i].raw.rail || e.up >= 0 || drop < 1.4 || !free(...a) || !free(...b)) { end = null; continue; }
      if (end && Math.hypot(end[0] - a[0], end[1] - a[1]) < 0.01) out[out.length - 1].push(b);
      else out.push([a, b]);
      end = b;
    }
    return out;
  }

  /**
   * Rock faces, floors, stream and waterfall inside one tile. `solid` is what people bump into and is not drawn: upright faces
   * without ledges, since anybody running along a ledged one is carried up it step by step.
   */
  build(rect: Region, inTile: (x: number, y: number) => boolean, rock: Mesh, water: Mesh, fall: Mesh, solid: Mesh): void {
    const LAYER = 0.62;
    for (const e of this.edges()) {
      if (!inTile((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2)) continue;
      const ends = [[e.a, e.na], [e.b, e.nb]] as const;
      const lo = ends.map(([p]) => this.floor(e.i, p[0], p[1])), hi = ends.map(([p]) => this.floor(e.up, p[0], p[1]));
      if (Math.max(hi[0] - lo[0], hi[1] - lo[1]) < 0.04 && Math.min(hi[0] - lo[0], hi[1] - lo[1]) > -0.04) continue;
      const nx = (e.na[0] + e.nb[0]) / 2, ny = (e.na[1] + e.nb[1]) / 2, into: P3 = [nx, 0, -ny], up: P3 = [0, 1, 0];
      if (hi[0] + hi[1] < lo[0] + lo[1]) {
        // The floor stands above the land here: a plain face looking outwards.
        for (const m of [rock, solid]) m.quad([...e.a, hi[0] - 0.3], [...e.b, hi[1] - 0.3], [...e.b, lo[1]], [...e.a, lo[0]], [-nx, 0, ny], this.tone(e.a, 0));
        continue;
      }
      // Beds of rock, each standing out or lying back a little: how far, by smooth noise along the face, so that neighbours meet.
      // It dies away towards the rim, where the face has to meet the land. (Every figure here belongs to the point, none to the piece.)
      const out = (p: Pt, layer: number, drop: number, under: number): number => {
        const deep = Math.min(1, drop / 2.5) * Math.max(0, Math.min(1, under / 1.3));
        const big = noise(p[0] / 6, p[1] / 6, Math.floor(layer / 5)), small = noise(p[0] / 1.7, p[1] / 1.7, layer + 40), ledge = hash(layer, 11, 4) > 0.72 ? 0.3 : 0;
        return deep * (0.6 * big + 0.4 * small + ledge);
      };
      const wall = ends.map(([p, n], s): Pt => { const d = 0.6 * Math.max(0, Math.min(1, (hi[s] - lo[s] - 1.4) / 1.5)); return [p[0] + n[0] * d, p[1] + n[1] * d]; });
      // (A low bank leans, so that whoever has got down into the stream can walk out of it again.)
      const foot = ends.map(([, n], s): Pt => { const drop = hi[s] - lo[s], d = drop < 1.4 ? Math.max(0, drop) * 1.05 : 0; return [wall[s][0] + n[0] * d, wall[s][1] + n[1] * d]; });
      solid.quad([...foot[0], lo[0] - 0.05], [...foot[1], lo[1] - 0.05], [...wall[1], hi[1]], [...wall[0], hi[0]], into);
      solid.quad([...wall[0], hi[0]], [...wall[1], hi[1]], [...e.b, hi[1]], [...e.a, hi[0]], up);
      // Behind it all a plain face, so that nothing shows through between two beds.
      const behind = (p: Pt, n: Pt, z: number): P3 => [p[0] - n[0] * 0.03, p[1] - n[1] * 0.03, z];
      rock.quad(behind(e.a, e.na, lo[0] - 0.35), behind(e.b, e.nb, lo[1] - 0.35), behind(e.b, e.nb, hi[1]), behind(e.a, e.na, hi[0]), into, this.tone(e.a, 2));
      const dip = (p: Pt): number => p[0] * 0.05 + p[1] * 0.03; // the beds lie on a slant
      const z0 = ends.map(([p], s) => lo[s] - 0.35 + dip(p)), z1 = ends.map(([p], s) => hi[s] + dip(p));
      const first = Math.floor(Math.min(...z0) / LAYER), last = Math.floor((Math.max(...z1) - 1e-6) / LAYER);
      let below: [P3, P3] | null = null;
      for (let layer = first; layer <= last; layer++) {
        const at = ends.map(([p, n], s): [P3, P3] => {
          const d = out(p, layer, hi[s] - lo[s], z1[s] - (layer + 0.5) * LAYER), q: Pt = [p[0] + n[0] * d, p[1] + n[1] * d];
          const l = Math.min(z1[s], Math.max(z0[s], layer * LAYER)), h = Math.min(z1[s], Math.max(z0[s], (layer + 1) * LAYER));
          return [[q[0], q[1], l - dip(p)], [q[0], q[1], h - dip(p)]];
        });
        const c = this.tone([(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2], layer);
        if (at[0][1][2] - at[0][0][2] > 1e-3 || at[1][1][2] - at[1][0][2] > 1e-3) rock.quad(at[0][0], at[1][0], at[1][1], at[0][1], into, c);
        if (below) {
          // The ledge between this bed and the one under it: seen from above where the lower one stands out, from below where it lies back.
          const nearer = (below[0][0] - at[0][0][0]) * nx + (below[0][1] - at[0][0][1]) * ny + (below[1][0] - at[1][0][0]) * nx + (below[1][1] - at[1][0][1]) * ny > 0;
          rock.quad(below[0], below[1], at[1][0], at[0][0], nearer ? up : [0, -1, 0], c);
        }
        below = [at[0][1], at[1][1]];
      }
      // A rough lip over the edge of the grass, which is cut into bigger triangles and would show a crack.
      const lip = 0.45, A: P3 = [...e.a, hi[0] + 0.05], B: P3 = [...e.b, hi[1] + 0.05];
      const back = (p: Pt, n: Pt): P3 => { const q: Pt = [p[0] - n[0] * lip, p[1] - n[1] * lip]; return [q[0], q[1], this.floor(e.up, q[0], q[1]) - 0.06]; };
      for (const m of [rock, solid]) m.quad(A, B, back(e.b, e.nb), back(e.a, e.na), up, this.tone(e.a, last));
      rock.quad([...e.a, hi[0] - 0.05], [...e.b, hi[1] - 0.05], B, A, into, this.tone(e.a, last));
    }
    this.list.forEach((g, i) => {
      const h: Height = (x, y) => this.floor(i, x, y);
      if (g.raw.bed === 'rock') {
        for (const p of toPolygons(intersect(this.regionOf(i), rect), 0.02)) for (const m of [rock, solid]) surface(m, p, { height: h, normal: () => [0, 1, 0], maxEdge: 2, color: (x, y) => this.tone([x, y], 3) });
      }
      const w = g.raw.water;
      if (!w) return;
      const wet = intersect(intersect(union(bufferLine(w.line, w.half), ...(g.raw.pools ?? []).map((p) => bufferLine([[p.at[0] - 0.01, p.at[1]], [p.at[0] + 0.01, p.at[1]]], p.r - 0.4))), this.regionOf(i)), rect);
      for (const p of toPolygons(wet, 0.02)) surface(water, p, { height: (x, y) => h(x, y) + w.lift, normal: () => [0, 1, 0], maxEdge: 2 });
    });
    for (const f of this.falls) {
      const [[ax, ay], [bx, by]] = f.lip;
      if (!inTile((ax + bx) / 2, (ay + by) / 2)) continue;
      const len = Math.hypot(f.out[0], f.out[1]) || 1, ox = f.out[0] / len, oy = f.out[1] / len, N = 14;
      for (const [s0, s1] of f.strands) {
        // Each strand leaves the lip level, bends over and falls, widening on the way.
        const row = (v: number): [P3, P3] => {
          const z = f.top + 0.12 - (f.top - f.foot) * v ** 1.35, d = -1 + 2.7 * v ** 0.22, m = (s0 + s1) / 2, w = ((s1 - s0) / 2) * (1 + 0.7 * v);
          const p = (s: number): P3 => [ax + (bx - ax) * s + ox * d, ay + (by - ay) * s + oy * d, z];
          return [p(m - w), p(m + w)];
        };
        for (let k = 0; k < N; k++) { const a = row(k / N), b = row((k + 1) / N); fall.quad(b[0], b[1], a[1], a[0], [ox, 0.2, -oy]); }
      }
    }
  }

  /** Grey beds, some of them browner, each a shade lighter or darker and none even along its length. */
  private tone(p: Pt, layer: number): Rgb {
    const k = 0.84 + 0.12 * hash(layer, 3, 9) + 0.3 * (noise(p[0] / 2.3, p[1] / 2.3, layer) - 0.5) + 0.22 * (noise(p[0] / 9, p[1] / 9, 7) - 0.5), warm = noise(p[0] / 11, p[1] / 11, Math.floor(layer / 4));
    return [(0.67 + 0.06 * warm) * k, (0.625 + 0.02 * warm) * k, (0.57 - 0.05 * warm) * k];
  }
}

/** A plain footbridge of timber: planks on two beams, posts and three rails each side. The deck people stand on is `floor`, which is not drawn. */
export function buildTimberBridge(s: Street, detail: Mesh, floor: Mesh, solid: (x: number, y: number, z0: number, z1: number, hx: number, hy: number, turn: number) => void, joined: (x: number, y: number) => boolean): void {
  const WOOD: Rgb = [0.42, 0.3, 0.2], DARK: Rgb = [0.27, 0.2, 0.15], UP: P3 = [0, 1, 0];
  const bar = (a: P3, b: P3, w: number, t: number, c: Rgb): void => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / l) * w, ny = ((b[0] - a[0]) / l) * w;
    const p = (q: P3, k: number, z: number): P3 => [q[0] + nx * k, q[1] + ny * k, q[2] + z];
    detail.quad(p(a, -1, t), p(b, -1, t), p(b, 1, t), p(a, 1, t), UP, c);
    detail.quad(p(a, -1, -t), p(b, -1, -t), p(b, 1, -t), p(a, 1, -t), [0, -1, 0], c);
    for (const k of [-1, 1]) detail.quad(p(a, k, -t), p(b, k, -t), p(b, k, t), p(a, k, t), [nx * k, 0, -ny * k], c);
  };
  const post = ([x, y, z]: P3, tx: number, ty: number): void => {
    const r = 0.045;
    for (const [dx, dy] of [[tx, ty], [-tx, -ty], [-ty, tx], [ty, -tx]]) {
      const c1: Pt = [x + (dx - dy) * r, y + (dy + dx) * r], c2: Pt = [x + (dx + dy) * r, y + (dy - dx) * r];
      detail.quad([...c1, z - 0.1], [...c2, z - 0.1], [...c2, z + 1.1], [...c1, z + 1.1], [dx, 0, -dy], DARK);
    }
  };
  for (let i = 1; i < s.line.length; i++) {
    const [ax, ay] = s.line[i - 1], [bx, by] = s.line[i], za = s.z[i - 1], zb = s.z[i], len = Math.hypot(bx - ax, by - ay);
    if (len < 0.05) continue;
    const tx = (bx - ax) / len, ty = (by - ay) / len, nx = -ty, ny = tx, H = s.halfL;
    const at = (d: number, k: number, up: number): P3 => [ax + tx * d + nx * k, ay + ty * d + ny * k, za + ((zb - za) * d) / len + up];
    floor.quad(at(0, -H, 0), at(len, -H, 0), at(len, H, 0), at(0, H, 0), UP);
    const planks = Math.max(1, Math.round(len / 0.24));
    for (let k = 0; k < planks; k++) {
      const m = ((k + 0.5) * len) / planks, half = len / planks / 2 - 0.012, v = 0.88 + 0.24 * hash(k, i, s.id % 97), c: Rgb = [WOOD[0] * v, WOOD[1] * v, WOOD[2] * v];
      detail.quad(at(m - half, -H, 0), at(m + half, -H, 0), at(m + half, H, 0), at(m - half, H, 0), UP, c);
      for (const e of [-1, 1]) detail.quad(at(m - half, e * H, -0.05), at(m + half, e * H, -0.05), at(m + half, e * H, 0), at(m - half, e * H, 0), [nx * e, 0, -ny * e], c);
    }
    detail.quad(at(0, -H, -0.05), at(len, -H, -0.05), at(len, H, -0.05), at(0, H, -0.05), [0, -1, 0], DARK);
    for (const e of [-1, 1]) {
      const k = e * (H - 0.07);
      bar(at(0, e * (H - 0.25), -0.17), at(len, e * (H - 0.25), -0.17), 0.08, 0.12, DARK);
      // The railing in short pieces: none where another bridge joins this one, and nothing solid at the ends, where the way turns off.
      const pieces = Math.max(1, Math.round(len / 0.6)), step = len / pieces, clear = (d: number): boolean => { const [x, y] = at(d, k, 0); return !joined(x, y); };
      let since = 9;
      for (let q = 0; q < pieces; q++) {
        const a = q * step, b = a + step, d = a + step / 2;
        if (!clear(d)) { if (since < 9) post(at(a, k, 0), tx, ty); since = 9; continue; }
        for (const up of [0.4, 0.72, 1.04]) bar(at(a, k, up), at(b, k, up), 0.035, 0.03, DARK);
        if (since >= 1.7) { post(at(a, k, 0), tx, ty); since = 0; }
        since += step;
        if (q === pieces - 1) post(at(b, k, 0), tx, ty);
        if ((i === 1 && d < 1) || (i === s.line.length - 1 && len - d < 1)) continue;
        const [x, y, z] = at(d, k, 0);
        solid(x, y, z - 0.1, z + 1.1, step / 2, 0.05, Math.atan2(-ty, tx));
      }
    }
  }
}
