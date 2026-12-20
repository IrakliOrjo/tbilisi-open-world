// Phase 3: drawing thousands of trees, lamps and cars cheaply.
//
// Each kind of thing is one model drawn many times in a single draw call. The
// copies live in a "pool": a list of where each one stands, refilled as the
// player moves. The graphics card places every copy, and also hides the ones
// that are too far or too near for this level of detail, so swapping detail
// levels costs the processor nothing.
import * as THREE from 'three/webgpu';
import { attribute, cos, length, sin, uniform, vec3 } from 'three/tsl';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Where the camera is; levels of detail are chosen by distance from here. */
export const viewer = uniform(new THREE.Vector3());
/** Per copy: position and one more number (scale or heading). */
export const ia: Node = attribute('ia', 'vec4');
/** Per copy: four more numbers; what they mean depends on the kind of thing. */
export const ib: Node = attribute('ib', 'vec4');
/** Per corner of the model: colour, and in the fourth number what the surface is. */
export const paint: Node = attribute('paint', 'vec4');

/** A vector turned about the vertical axis. */
export const turned = (v: Node, angle: Node): Node => {
  const c = cos(angle), s = sin(angle);
  return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
};
/** A vector tipped about the left–right axis: a positive angle lifts whatever points to -z. */
export const tipped = (v: Node, angle: Node): Node => {
  const c = cos(angle), s = sin(angle);
  return vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c)));
};
/** Distance on the ground from the camera to this copy. */
export const farness = (): Node => length(ia.xz.sub((viewer as Node).xz));

export type V3 = [number, number, number];
export type Rgba = [number, number, number, number?];

/** Collects the corners and triangles of a model. */
export class Shape {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly uvs: number[] = [];
  private readonly idx: number[] = [];

  vert(p: V3, n: V3, c: Rgba, u = -1, v = -1): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2], c[3] ?? 0);
    this.uvs.push(u, v);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** A flat four-cornered face; corners go anticlockwise seen from the front. `uv` gives texture corners in the same order. */
  face(a: V3, b: V3, c: V3, d: V3, color: Rgba, uv?: [number, number][]): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const i = [a, b, c, d].map((p, k) => this.vert(p, [nx, ny, nz], color, uv ? uv[k][0] : -1, uv ? uv[k][1] : -1));
    this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }

  /** A three-cornered flat face. */
  flat(a: V3, b: V3, c: V3, color: Rgba): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    this.idx.push(this.vert(a, [nx, ny, nz], color), this.vert(b, [nx, ny, nz], color), this.vert(c, [nx, ny, nz], color));
  }

  /** A box with its faces along the axes. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: Rgba, bottom = false): void {
    this.face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    this.face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    this.face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
    if (bottom) this.face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
  }

  /** A round pipe along a path, as wide at each point as its `r`. Used for trunks, branches and posts. */
  tube(path: { p: V3; r: number }[], sides: number, color: Rgba, u = -1, v = -1): void {
    const rings: number[][] = [];
    for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)].p, b = path[Math.min(path.length - 1, i + 1)].p;
      // Two directions across the pipe.
      let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const up: V3 = Math.abs(dy) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      let sx = dy * up[2] - dz * up[1], sy = dz * up[0] - dx * up[2], sz = dx * up[1] - dy * up[0];
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      const tx = dy * sz - dz * sy, ty = dz * sx - dx * sz, tz = dx * sy - dy * sx;
      const ring: number[] = [];
      for (let k = 0; k < sides; k++) {
        const ang = (k / sides) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
        const n: V3 = [sx * c + tx * s, sy * c + ty * s, sz * c + tz * s];
        const { p, r } = path[i];
        ring.push(this.vert([p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, color, u, v));
      }
      rings.push(ring);
    }
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const a = rings[i - 1][k], b = rings[i - 1][(k + 1) % sides], c = rings[i][(k + 1) % sides], d = rings[i][k];
        // The ring always runs anticlockwise about the path, so these face outward whichever way it goes.
        this.idx.push(a, b, c, a, c, d);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('paint', new THREE.Float32BufferAttribute(this.col, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.idx);
    return g;
  }

  get triangles(): number {
    return this.idx.length / 3;
  }
}

/** One model drawn many times: fill it with `add`, then `commit`. */
export class Pool {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private n = 0;

  constructor(model: THREE.BufferGeometry, material: THREE.Material, capacity: number, shadows: boolean) {
    this.capacity = capacity;
    const g = this.geometry = new THREE.InstancedBufferGeometry();
    for (const name of Object.keys(model.attributes)) g.setAttribute(name, model.getAttribute(name));
    g.setIndex(model.index);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    // Not marked as ever-changing (DynamicDrawUsage): the renderer sends such a list to the graphics card whole on
    // every frame, changed or not (4 MB a frame for the trees alone). `commit` says when there is something to send.
    g.setAttribute('ia', this.a);
    g.setAttribute('ib', this.b);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, material);
    // The copies are spread around the player, so the mesh as a whole is always in view.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = true;
  }

  clear(): void {
    this.n = 0;
  }

  /** Adds a copy; false when the pool is full. */
  add(ax: number, ay: number, az: number, aw: number, bx: number, by: number, bz: number, bw: number): boolean {
    if (this.n >= this.capacity) return false;
    const a = this.a.array as Float32Array, b = this.b.array as Float32Array, i = this.n * 4;
    a[i] = ax; a[i + 1] = ay; a[i + 2] = az; a[i + 3] = aw;
    b[i] = bx; b[i + 1] = by; b[i + 2] = bz; b[i + 3] = bw;
    this.n++;
    return true;
  }

  commit(): void {
    this.geometry.instanceCount = this.n;
    // With no copies it is not drawn at all (nor into the shadows): each passer-by's model has a pool of its own.
    this.mesh.visible = this.n > 0;
    // Only the part in use is sent to the graphics card.
    for (const attr of [this.a, this.b]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, Math.max(1, this.n) * 4);
      attr.needsUpdate = true;
    }
  }

  get count(): number {
    return this.n;
  }
}

/** A repeatable stream of 0…1 numbers. */
export function randomStream(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A colour as the linear numbers shaders work in. */
export function rgb(hex: string, alpha = 0): Rgba {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b, alpha];
}
