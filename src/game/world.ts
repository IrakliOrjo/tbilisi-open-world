// Step 1.6: loads the district and streams detailed tiles around the player.
// Everything is in game space: x east, y up, z south (map y = -z).
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Heightfield } from '../shared/heightfield.ts';
import { forget } from './forget.ts';
import type { Materials } from './materials.ts';
import { Nav } from './nav.ts';
import { off } from './off.ts';
import { GorgeFloors } from '../shared/gorge.ts';
import { paintOverview } from './overviewPicture.ts';
import type { Collider, Physics } from './physics.ts';
import { StreetLife } from './streetlife.ts';
import type { Manifest, Overview, OverviewStreet, TileProps } from './types.ts';

// `?near=250` in the address tries another distance than the quality level's, for measuring what it saves.
const ASKED = Number(new URLSearchParams(location.search).get('near')) || 0;
/** Tiles whose centre is within `near` (m) get loaded, and are dropped this much further out. main.ts sets it from the quality level. */
export const streetDetail = { near: 300 };
const KEEP = 90;
const MAX_LOADING = 4;

type Ranges = Record<string, [number, number]>;

/**
 * The bytes of one of the world's model files. In the built game they are packed (gzip, as `<file>.gz`: see
 * packWorld in vite.config.ts), because the hosting sends them as they are and they pack to a third or a quarter.
 */
async function readModel(url: string): Promise<ArrayBuffer> {
  const res = await fetch(import.meta.env.PROD ? `${url}.gz` : url);
  if (!res.ok) throw new Error(`${url}: the server answered ${res.status}.`);
  const bytes = await res.arrayBuffer(), head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  // (A server that says the file is gzip has had the browser unpack it already.)
  if (head[0] !== 0x1f || head[1] !== 0x8b) return bytes;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** One big mesh whose triangles are grouped by tile, so a tile's share can be hidden. */
class RangedMesh {
  readonly mesh: THREE.Mesh;
  private readonly ranges: Ranges;
  private readonly full: Uint32Array;
  private readonly live: THREE.BufferAttribute;

  constructor(mesh: THREE.Mesh) {
    this.mesh = mesh;
    this.ranges = mesh.userData.ranges as Ranges;
    this.full = Uint32Array.from(mesh.geometry.index!.array);
    this.live = new THREE.BufferAttribute(this.full.slice(), 1);
    mesh.geometry.setIndex(this.live);
  }

  /** Shows every tile except the given ones. */
  hide(hidden: Set<string>): void {
    const out = this.live.array as Uint32Array;
    let n = 0;
    for (const id in this.ranges) {
      if (hidden.has(id)) continue;
      const [start, count] = this.ranges[id];
      out.set(this.full.subarray(start, start + count), n);
      n += count;
    }
    this.mesh.geometry.setDrawRange(0, n);
    this.live.needsUpdate = true;
  }
}

/** World-space triangles of part of a mesh's index list, for physics. */
function rangeTriangles(mesh: THREE.Mesh, [start, count]: [number, number]): { positions: number[]; indices: number[] } {
  const index = mesh.geometry.index!, pos = mesh.geometry.getAttribute('position');
  const remap = new Map<number, number>();
  const positions: number[] = [], indices: number[] = [];
  const v = new THREE.Vector3();
  for (let i = start; i < start + count; i++) {
    const src = index.getX(i);
    let k = remap.get(src);
    if (k === undefined) {
      k = positions.length / 3;
      remap.set(src, k);
      v.fromBufferAttribute(pos, src).applyMatrix4(mesh.matrixWorld);
      positions.push(v.x, v.y, v.z);
    }
    indices.push(k);
  }
  return { positions, indices };
}

/** The pipeline stores facade data under names glTF allows; the materials read them under these. */
function renameFacadeAttributes(geometry: THREE.BufferGeometry): void {
  for (const [from, to] of [['_facade', 'facade'], ['_facade2', 'facade2']] as const) {
    const a = geometry.getAttribute(from);
    if (!a) continue;
    geometry.setAttribute(to, a);
    geometry.deleteAttribute(from);
  }
}

/**
 * Gives a mesh number lists of its own, not views of the one file it came in, and once the graphics card has them
 * lets go of all but the shape (the corners and their order), which the solid walls are made from (rangeTriangles).
 */
function keepOnlyShape(mesh: THREE.Mesh): void {
  type List = { array: THREE.TypedArray };
  const holder = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): List => ('data' in a ? a.data : a) as List;
  const { index, attributes } = mesh.geometry, rest = Object.keys(attributes).filter((k) => k !== 'position').map((k) => holder(attributes[k]));
  for (const list of new Set([holder(index!), holder(attributes.position), ...rest])) list.array = list.array.slice();
  mesh.onAfterRender = () => {
    mesh.onAfterRender = () => {};
    for (const list of rest) list.array = list.array.slice(0, 0);
  };
}

interface Tile { id: string; cx: number; cz: number; state: 'loading' | 'ready' | 'failed'; group?: THREE.Group; colliders: Collider[] }

/** Finds the street nearest to a point, for the on-screen street name. */
class StreetFinder {
  private readonly cell = 60;
  private readonly grid = new Map<string, { s: OverviewStreet; i: number }[]>();

  constructor(streets: OverviewStreet[]) {
    for (const s of streets) {
      if (s.kind !== 'drive' || !s.name) continue;
      for (let i = 0; i + 3 < s.pts.length; i += 2) {
        const x0 = Math.min(s.pts[i], s.pts[i + 2]), x1 = Math.max(s.pts[i], s.pts[i + 2]);
        const y0 = Math.min(s.pts[i + 1], s.pts[i + 3]), y1 = Math.max(s.pts[i + 1], s.pts[i + 3]);
        for (let a = Math.floor(x0 / this.cell); a <= Math.floor(x1 / this.cell); a++) {
          for (let b = Math.floor(y0 / this.cell); b <= Math.floor(y1 / this.cell); b++) {
            const cell = `${a},${b}`;
            let list = this.grid.get(cell);
            if (!list) this.grid.set(cell, (list = []));
            list.push({ s, i });
          }
        }
      }
    }
  }

  nearest(x: number, y: number, max = 45): OverviewStreet | null {
    const a = Math.floor(x / this.cell), b = Math.floor(y / this.cell);
    let best: OverviewStreet | null = null, bestD = max;
    for (let i = a - 1; i <= a + 1; i++) {
      for (let j = b - 1; j <= b + 1; j++) {
        for (const { s, i: n } of this.grid.get(`${i},${j}`) ?? []) {
          const ax = s.pts[n], ay = s.pts[n + 1], ex = s.pts[n + 2] - ax, ey = s.pts[n + 3] - ay;
          const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
          // Prefer the street you are standing on over a wider one nearby.
          const d = Math.max(0, Math.hypot(x - ax - ex * t, y - ay - ey * t) - Math.max(s.pl, s.pr));
          if (d < bestD) { bestD = d; best = s; }
        }
      }
    }
    return best;
  }
}

export class World {
  readonly manifest: Manifest;
  readonly heights: Heightfield;
  /** The height map with the gorges cut into it. */
  private readonly floors: GorgeFloors;
  readonly streets: StreetFinder;
  /** Streets and land use for the whole district, as drawn on the far ground (and on the minimap). */
  readonly overview: Overview;
  /** Trees, lamps, parked cars and signs. */
  readonly life: StreetLife;
  /** Lanes and walkways for traffic and pedestrians; null when the world was built without them. */
  nav: Nav | null = null;
  private readonly base: string;
  private readonly scene: THREE.Scene;
  private readonly physics: Physics;
  private readonly materials: Materials;
  private readonly loader = new GLTFLoader();
  private readonly available = new Map<string, { cx: number; cz: number }>();
  private readonly tiles = new Map<string, Tile>();
  private readonly farTerrain: RangedMesh;
  /**
   * Putting a tile into the world is cut into small jobs (its ground, each block of buildings, its street
   * furniture), and only a few milliseconds of them are done per frame. Streets arriving while you drive
   * then cost a little of several frames and not all of one.
   */
  private readonly jobs: (() => void)[] = [];
  /** For each tile, the parts of the building meshes that stand in it. */
  private readonly buildingParts = new Map<string, { mesh: THREE.Mesh; range: [number, number] }[]>();

  private constructor(base: string, manifest: Manifest, heights: Heightfield, overview: Overview, cover: Uint8Array, far: THREE.Group,
    scene: THREE.Scene, physics: Physics, materials: Materials, anisotropy: number, life: StreetLife) {
    this.base = base;
    this.life = life;
    this.manifest = manifest;
    this.heights = heights;
    this.floors = new GorgeFloors(manifest.gorges ?? [], (x, y) => heights.sample(x, y));
    this.scene = scene;
    this.physics = physics;
    this.materials = materials;
    this.overview = overview;
    this.streets = new StreetFinder(overview.streets);
    const half = manifest.tileSize / 2;
    if (!off('tiles')) for (const t of manifest.tiles) {
      this.available.set(`${t.ix}_${t.iy}`, { cx: t.ix * manifest.tileSize + half, cz: -(t.iy * manifest.tileSize + half) });
    }

    scene.add(far);
    far.updateMatrixWorld(true);
    const terrain = far.getObjectByName('far_terrain') as THREE.Mesh;
    terrain.material = materials.makeFarTerrain(paintOverview(overview, { ...manifest.cover, data: cover }, materials.averages, anisotropy), manifest.extent);
    terrain.receiveShadow = true;
    // It spans the whole district, so it is never off screen as a whole.
    terrain.frustumCulled = false;
    this.farTerrain = new RangedMesh(terrain);
    if (off('far')) {
      for (const o of [...far.children]) if (o !== terrain && !o.getObjectByName('far_terrain')) far.remove(o);
    }
    // Walls and roofs of every building, in blocks of a few tiles.
    far.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.userData.kind) return;
      renameFacadeAttributes(mesh.geometry);
      mesh.material = materials.byName[(mesh.material as THREE.Material).name];
      mesh.castShadow = mesh.receiveShadow = true;
      keepOnlyShape(mesh);
      if (mesh.userData.kind === 'open') { mesh.castShadow = mesh.name !== 'open_glass'; return; }
      for (const [id, range] of Object.entries(mesh.userData.ranges as Ranges)) {
        if (!range[1]) continue;
        let list = this.buildingParts.get(id);
        if (!list) this.buildingParts.set(id, (list = []));
        list.push({ mesh, range });
      }
    });
  }

  static async load(districtId: string, scene: THREE.Scene, physics: Physics, materials: Materials, anisotropy: number): Promise<World> {
    const base = `/world/${districtId}`;
    const manifestRes = await fetch(`${base}/manifest.json`);
    if (!manifestRes.ok) throw new Error('World data is missing. Run "npm run pipeline" first.');
    const manifest = (await manifestRes.json()) as Manifest;
    const [heightBuf, coverBuf, overview, far, life] = await Promise.all([
      fetch(`${base}/${manifest.height.file}`).then((r) => r.arrayBuffer()),
      fetch(`${base}/${manifest.cover.file}`).then((r) => r.arrayBuffer()),
      fetch(`${base}/${manifest.overview}`).then((r) => r.json() as Promise<Overview>),
      readModel(`${base}/${manifest.far}`).then((bytes) => new GLTFLoader().parseAsync(bytes, `${base}/`)),
      StreetLife.load(base, manifest, scene, physics, anisotropy),
    ]);
    const heights = new Heightfield(manifest.height, new Float32Array(heightBuf));
    const nav = manifest.nav ? await Nav.load(base, manifest.nav).catch((e) => { console.warn('No traffic or pedestrians: the lane file could not be read.', e); return null; }) : null;
    const world = new World(base, manifest, heights, overview, new Uint8Array(coverBuf), far.scene, scene, physics, materials, anisotropy, life);
    world.nav = nav;
    return world;
  }

  /** Ground height from the coarse grid (10 m): good for placing things before tiles arrive. */
  private detailed: Set<string> | null = null;

  /**
   * Whether a spot (x east, y north: map metres) lies where the streets are built in detail, kerbs, pavements and
   * all, and not only in the distant view round the edge. Rides and hails pick their kerbs only there.
   */
  detailedAt(x: number, y: number): boolean {
    this.detailed ??= new Set(this.manifest.tiles.map((t) => `${t.ix}_${t.iy}`));
    const size = this.manifest.tileSize;
    return this.detailed.has(`${Math.floor(x / size)}_${Math.floor(y / size)}`);
  }

  heightAt(x: number, z: number): number {
    return this.floors.height(x, -z);
  }

  private idAt(x: number, z: number): string {
    const s = this.manifest.tileSize;
    return `${Math.floor(x / s)}_${Math.floor(-z / s)}`;
  }

  /** 'ready' when there is detailed ground with physics here, 'pending' while it loads, 'none' outside the detailed area. */
  groundState(x: number, z: number): 'ready' | 'pending' | 'none' {
    const id = this.idAt(x, z);
    if (!this.available.has(id)) return 'none';
    return this.tiles.get(id)?.state === 'ready' ? 'ready' : 'pending';
  }

  get loadedTiles(): number {
    let n = 0;
    for (const t of this.tiles.values()) if (t.state === 'ready') n++;
    return n;
  }

  /** Call every frame with the player's position. */
  update(x: number, z: number): void {
    const near = ASKED || streetDetail.near;
    // When the player is standing where the ground has not arrived yet, there is nothing to keep smooth: hurry.
    const until = performance.now() + (this.groundState(x, z) === 'ready' ? 2.5 : 14);
    do {
      const job = this.jobs.shift();
      if (!job) break;
      job();
    } while (performance.now() < until);
    let changed = false;
    for (const tile of this.tiles.values()) {
      if (tile.state !== 'loading' && Math.hypot(tile.cx - x, tile.cz - z) > near + KEEP) {
        this.unload(tile);
        changed = true;
      }
    }
    let loading = 0;
    for (const t of this.tiles.values()) if (t.state === 'loading') loading++;
    if (loading < MAX_LOADING) {
      const wanted: { id: string; cx: number; cz: number; d: number }[] = [];
      for (const [id, c] of this.available) {
        if (this.tiles.has(id)) continue;
        const d = Math.hypot(c.cx - x, c.cz - z);
        if (d < near) wanted.push({ id, cx: c.cx, cz: c.cz, d });
      }
      wanted.sort((a, b) => a.d - b.d);
      for (const w of wanted.slice(0, MAX_LOADING - loading)) void this.load(w.id, w.cx, w.cz);
    }
    if (changed) this.refreshFar();
  }

  private async load(id: string, cx: number, cz: number): Promise<void> {
    const tile: Tile = { id, cx, cz, state: 'loading', colliders: [] };
    this.tiles.set(id, tile);
    const failed = (err: unknown): void => {
      console.error(`tile ${id} failed to load`, err);
      tile.state = 'failed';
    };
    /** A step of putting the tile into the world; skipped if an earlier step went wrong. */
    const job = (work: () => void): void => {
      this.jobs.push(() => {
        if (tile.state !== 'loading') return;
        try { work(); } catch (err) { failed(err); }
      });
    };
    let group: THREE.Group;
    try {
      group = (await this.loader.parseAsync(await readModel(`${this.base}/tiles/${id}.glb`), `${this.base}/tiles/`)).scene;
    } catch (err) {
      failed(err);
      return;
    }
    job(() => {
      group.updateMatrixWorld(true);
      const positions: number[] = [], indices: number[] = [];
      const v = new THREE.Vector3();
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const name = (mesh.material as THREE.Material).name;
        renameFacadeAttributes(mesh.geometry);
        mesh.material = this.materials.byName[name] ?? this.materials.byName.concrete;
        mesh.visible = mesh.userData.visible !== false;
        mesh.receiveShadow = true;
        // Balconies and cornices throw shadows on their own walls.
        if (name === 'trim') mesh.castShadow = true;
        if (mesh.userData.collide) {
          const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.index!;
          const first = positions.length / 3;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            positions.push(v.x, v.y, v.z);
          }
          for (let i = 0; i < index.count; i++) indices.push(first + index.getX(i));
        }
      });
      const ground = this.physics.addTrimesh(Float32Array.from(positions), Uint32Array.from(indices));
      if (ground) tile.colliders.push(ground);
    });
    for (const part of this.buildingParts.get(id) ?? []) {
      job(() => {
        const t = rangeTriangles(part.mesh, part.range);
        const solid = this.physics.addTrimesh(Float32Array.from(t.positions), Uint32Array.from(t.indices));
        if (solid) tile.colliders.push(solid);
      });
    }
    job(() => {
      tile.colliders.push(...this.life.addTile(id, group.getObjectByName('props')?.userData as TileProps | undefined));
    });
    job(() => {
      tile.group = group;
      tile.state = 'ready';
      this.scene.add(group);
      this.refreshFar();
    });
  }

  private unload(tile: Tile): void {
    for (const c of tile.colliders) this.physics.remove(c);
    if (tile.state === 'ready') this.life.removeTile(tile.id);
    if (tile.group) {
      this.scene.remove(tile.group);
      tile.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      forget(tile.group);
    }
    this.tiles.delete(tile.id);
  }

  /** Hides the distant terrain wherever detailed ground is showing. */
  private refreshFar(): void {
    const ready = new Set<string>();
    for (const t of this.tiles.values()) if (t.state === 'ready') ready.add(t.id);
    this.farTerrain.hide(ready);
  }
}
