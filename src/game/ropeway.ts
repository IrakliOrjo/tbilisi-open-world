// Aerial tramways (the world file's manifest.ropeways): the two track ropes, the steel towers and two cabins that
// shuttle to and fro, one going up while the other comes down, waiting at the stations between trips. The pipeline
// works out where the ropes hang (pipeline/lib/ropeways.ts); this draws them and moves the cabins along them.
import * as THREE from 'three/webgpu';
import type { World } from './world.ts';

type Line = NonNullable<World['manifest']['ropeways']>[number];

/** Seconds a cabin stands at a station between trips. */
const DWELL = 40;
/** From the rope down to the cabin's roof: the carriage on the rope and the hanger under it. */
const HANGER = 3.2;
const CABIN = { along: 2.7, across: 2.2, high: 2.3 };
const BLUE = '#5aa7d8', WHITE = '#eef0ee', GLASS = '#24343f', STEEL = '#c9ccc9', ROPE = '#2a2b2c';

/** A track rope with its length measured, for finding a point a given distance down it. */
class Track {
  readonly pts: THREE.Vector3[] = [];
  readonly at: number[] = [0];
  constructor(flat: number[]) {
    for (let i = 0; i < flat.length; i += 3) this.pts.push(new THREE.Vector3(flat[i], flat[i + 2], -flat[i + 1]));
    for (let i = 1; i < this.pts.length; i++) this.at.push(this.at[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]));
  }
  get length(): number { return this.at[this.at.length - 1]; }
  /** The point `s` metres from the upper station, and the way the rope runs there (downhill). */
  place(s: number, out: THREE.Vector3, dir: THREE.Vector3): void {
    let i = 1;
    while (i < this.at.length - 1 && this.at[i] < s) i++;
    const a = this.pts[i - 1], b = this.pts[i], t = Math.max(0, Math.min(1, (s - this.at[i - 1]) / (this.at[i] - this.at[i - 1] || 1)));
    out.lerpVectors(a, b, t);
    dir.subVectors(b, a).normalize();
  }
}

function cabin(): THREE.Group {
  const g = new THREE.Group();
  const mat = (c: string, rough = 0.6, metal = 0.1): THREE.MeshStandardNodeMaterial => {
    const m = new THREE.MeshStandardNodeMaterial();
    m.color = new THREE.Color(c);
    m.roughness = rough;
    m.metalness = metal;
    return m;
  };
  const add = (w: number, h: number, d: number, y: number, m: THREE.Material): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.y = y;
    mesh.castShadow = true;
    g.add(mesh);
  };
  const { along, across, high } = CABIN, top = -HANGER;
  // Box x runs along the rope, z across it; the group hangs from its origin on the rope.
  add(along, high * 0.45, across, top - high + high * 0.225, mat(BLUE));
  add(along + 0.04, high * 0.42, across + 0.04, top - high * 0.32, mat(GLASS, 0.15, 0.3));
  add(along, high * 0.13, across, top - high * 0.065, mat(BLUE));
  add(along + 0.2, 0.12, across + 0.2, top + 0.06, mat(WHITE));
  add(0.12, HANGER - 0.3, 0.12, -HANGER / 2 + 0.05, mat(STEEL, 0.4, 0.7));
  add(1.6, 0.35, 0.35, 0, mat(STEEL, 0.4, 0.7));
  return g;
}

function tower(t: Line['towers'][number], gauge: number): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardNodeMaterial();
  m.color = new THREE.Color(STEEL);
  m.roughness = 0.5;
  m.metalness = 0.5;
  // A tapering steel column and, at its head, a cross-beam carrying both ropes (the group's x runs across the line).
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.9, t.h + 2, 8), m);
  column.position.y = (t.h - 2) / 2;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(gauge * 2 + 2, 0.9, 1.2), m);
  beam.position.y = t.h - 0.6;
  for (const part of [column, beam]) { part.castShadow = true; g.add(part); }
  g.position.set(t.x, t.g, -t.y);
  g.rotation.y = -t.heading;
  return g;
}

export class Ropeways {
  private readonly lines: { line: Line; tracks: Track[]; cabins: THREE.Group[] }[] = [];
  private clock = 0;
  private readonly p = new THREE.Vector3();
  private readonly d = new THREE.Vector3();

  constructor(scene: THREE.Scene, world: World) {
    const ropeMat = new THREE.LineBasicNodeMaterial();
    ropeMat.color = new THREE.Color(ROPE);
    for (const line of world.manifest.ropeways ?? []) {
      const tracks = line.tracks.map((t) => new Track(t));
      for (const t of tracks) {
        const rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints(t.pts), ropeMat);
        rope.frustumCulled = false;
        scene.add(rope);
      }
      const [a, b] = tracks, gauge = a.pts[0].distanceTo(b.pts[0]) / 2;
      for (const t of line.towers) scene.add(tower(t, gauge));
      const cabins = tracks.map(() => cabin());
      for (const c of cabins) scene.add(c);
      this.lines.push({ line, tracks, cabins });
    }
    // Start part way through a trip, so the cabins are out on the ropes when the game begins.
    this.clock = DWELL + 0.3 * (this.lines[0]?.line.duration ?? 0);
  }

  /** How far down from the upper station a cabin is, 0 to 1, at a time in the timetable: wait, go down, wait, come up. */
  static where(time: number, duration: number): number {
    const period = 2 * (duration + DWELL), t = ((time % period) + period) % period;
    const ease = (u: number): number => (1 - Math.cos(Math.PI * u)) / 2;
    if (t < DWELL) return 0;
    if (t < DWELL + duration) return ease((t - DWELL) / duration);
    if (t < 2 * DWELL + duration) return 1;
    return 1 - ease((t - 2 * DWELL - duration) / duration);
  }

  update(dt: number): void {
    this.clock += dt;
    for (const { line, tracks, cabins } of this.lines) {
      tracks.forEach((track, i) => {
        // The second cabin keeps the opposite timetable: it comes up while the first goes down.
        const f = Ropeways.where(this.clock + (i ? line.duration + DWELL : 0), line.duration);
        track.place(f * track.length, this.p, this.d);
        const c = cabins[i];
        c.position.copy(this.p);
        c.rotation.y = Math.atan2(-this.d.z, this.d.x);
      });
    }
  }

  /** Where each cabin is now, for checks from the console. */
  get cabins(): THREE.Vector3[] {
    return this.lines.flatMap((l) => l.cabins.map((c) => c.position.clone()));
  }
}
