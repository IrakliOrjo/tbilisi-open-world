// Things a mission brings and takes away again (the chairs story): the mover's van standing with its back doors
// open, and the dining chairs. Each kind is a model public/props/<kind>/<kind>.glb with a prop.json beside it; while
// a kind has no model yet it is drawn here in plain boxes. A prop stands where it is put (solid, if its kind is),
// or is carried by somebody (Actor.carry), who holds it as its kind's `hold` says.
import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Hold } from './actor.ts';
import { box, paint } from './bench.ts';
import { lit } from './light.ts';
import type { Collider, Physics } from './physics.ts';
import type { World } from './world.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export type PropKind = 'mover-van' | 'dining-chair';

/**
 * What prop.json says of a model: how long it really is along its front-to-back line (metres), and which way its
 * front (a van's nose, the way a chair's sitter looks) points in the file; who made it.
 */
interface PropFile { length: number; front: '+x' | '-x' | '+z' | '-z'; credit?: string }

interface Kind {
  /** Drawn in boxes, its front at -z, standing on y = 0: until the model is there. */
  draw(): THREE.Group;
  /** Solid so far around its middle (half-width, height, half-length), or not solid. */
  solid?: { halfWidth: number; height: number; halfLength: number };
  hold?: Hold;
}

const SEAT = 0.47;

const KINDS: Record<PropKind, Kind> = {
  'mover-van': { draw: drawVan, solid: { halfWidth: 1.0, height: 2.4, halfLength: 2.7 } },
  'dining-chair': {
    draw: drawChair,
    // Held by the sides of its seat near the back, at the belly, clear of the body (a big man's too), tipped back a little.
    hold: { ahead: 0.72, up: -0.36, tilt: 0.1, grips: [new THREE.Vector3(-0.24, SEAT - 0.03, 0.2), new THREE.Vector3(0.24, SEAT - 0.03, 0.2)], pace: 1.05 },
  },
};

function part(g: THREE.Group, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(box, m);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.rotation.y = turn;
  mesh.castShadow = mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}

/** A white panel van, nose at -z, its two back doors swung wide: boxes, until the model is made. */
function drawVan(): THREE.Group {
  const g = new THREE.Group(), white = paint('#e9e9e4', 0.5), dark = paint('#1c1d20', 0.6), floor = paint('#8a6f4c', 0.9), glass = paint('#27323a', 0.2);
  const W = 2.0, L = 5.4, H = 2.4, CAB = 1.5, UNDER = 0.45;
  // The load space: floor, roof, two sides, the wall behind the cab; open at the back.
  part(g, floor, W, 0.06, L - CAB, 0, UNDER + 0.12, CAB / 2);
  part(g, white, W, 0.06, L - CAB, 0, H, CAB / 2);
  for (const s of [-1, 1]) part(g, white, 0.06, H - UNDER, L - CAB, s * (W / 2 - 0.03), (H + UNDER) / 2, CAB / 2);
  part(g, white, W, H - UNDER, 0.06, 0, (H + UNDER) / 2, -L / 2 + CAB);
  // The cab, lower in front, with its glass.
  part(g, white, W, 1.25, CAB, 0, UNDER + 0.62, -L / 2 + CAB / 2);
  part(g, glass, W - 0.1, 0.75, 0.9, 0, UNDER + 1.55, -L / 2 + CAB - 0.45);
  part(g, dark, W + 0.04, 0.3, L, 0, UNDER, 0);
  for (const s of [-1, 1]) for (const z of [-L / 2 + 0.95, L / 2 - 1.15]) part(g, dark, 0.26, 0.7, 0.7, s * (W / 2 - 0.1), 0.35, z);
  // The doors, open past the sides.
  for (const s of [-1, 1]) part(g, white, 0.05, H - UNDER - 0.1, W / 2 - 0.04, s * (W / 2 + 0.2), (H + UNDER) / 2, L / 2 + 0.42, s * -0.45);
  return g;
}

/** A dining chair of dark wood with a green seat, the sitter looking to -z: boxes, until the model is made. */
function drawChair(): THREE.Group {
  const g = new THREE.Group(), wood = paint('#4a2c1c', 0.6), cloth = paint('#6f7040', 0.9);
  for (const sx of [-0.2, 0.2]) {
    part(g, wood, 0.045, SEAT - 0.04, 0.045, sx, (SEAT - 0.04) / 2, -0.19);
    part(g, wood, 0.045, 0.98, 0.045, sx, 0.49, 0.2);
  }
  part(g, wood, 0.46, 0.07, 0.46, 0, SEAT - 0.075, 0);
  part(g, cloth, 0.44, 0.07, 0.44, 0, SEAT - 0.01, 0);
  part(g, cloth, 0.36, 0.36, 0.035, 0, 0.72, 0.2);
  part(g, wood, 0.4, 0.09, 0.045, 0, 0.95, 0.2);
  return g;
}

interface Prop { kind: PropKind; object: THREE.Group; collider: Collider | null; /** Where it is to stand, once the ground there has loaded. */ at: { x: number; y: number; heading: number; up: number } | null }

export class Props {
  /** Told of each model's maker as it loads, for the credits line. */
  onCredit: ((credit: string) => void) | null = null;
  private readonly props = new Map<string, Prop>();
  private readonly models = new Map<PropKind, Promise<THREE.Object3D | null>>();
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly physics: Physics;
  private readonly reflections: THREE.Texture | null;

  constructor(scene: THREE.Scene, world: World, physics: Physics, reflections: THREE.Texture | null) {
    this.scene = scene;
    this.world = world;
    this.physics = physics;
    this.reflections = reflections;
  }

  /** The model of a kind, its front turned to -z, its middle over the origin, standing on y = 0; null when it has none. */
  private model(kind: PropKind): Promise<THREE.Object3D | null> {
    let m = this.models.get(kind);
    if (!m) {
      m = (async (): Promise<THREE.Object3D | null> => {
        const res = await fetch(`/props/${kind}/prop.json`);
        if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return null;
        const file = (await res.json()) as PropFile;
        const body = (await new GLTFLoader().loadAsync(`/props/${kind}/${kind}.glb`)).scene;
        body.rotation.y = { '-z': 0, '+z': Math.PI, '-x': -Math.PI / 2, '+x': Math.PI / 2 }[file.front];
        body.updateMatrixWorld(true);
        const size = new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3());
        body.scale.setScalar(file.length / size.z);
        body.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(body), mid = b.getCenter(new THREE.Vector3());
        body.position.set(-mid.x, -b.min.y, -mid.z);
        body.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          // As with the other Meshy models: its own picture, lit by the game's sun and lamps, the street reflected in it.
          const old = mesh.material as THREE.MeshStandardMaterial, n = new THREE.MeshStandardNodeMaterial();
          n.map = old.map; n.roughnessMap = old.roughnessMap; n.metalnessMap = old.metalnessMap; n.normalMap = old.normalMap;
          n.roughness = old.roughness; n.metalness = old.metalness;
          if (this.reflections) n.envMap = this.reflections;
          const colour: Node = old.map ? texture(old.map, uv()).rgb : null;
          mesh.material = colour ? lit(n, colour) : n;
          mesh.castShadow = mesh.receiveShadow = true;
        });
        if (file.credit) this.onCredit?.(file.credit);
        return body;
      })().catch((e) => { console.warn(`The prop ${kind} could not be loaded.`, e); return null; });
      this.models.set(kind, m);
    }
    return m;
  }

  /** Brings a prop (or moves the one of that name) to stand at a spot, `up` metres above the ground there, its front to `heading` (radians). */
  put(id: string, kind: PropKind, x: number, y: number, heading: number, up = 0): THREE.Object3D {
    let p = this.props.get(id);
    if (!p) {
      const object = new THREE.Group(), drawn = KINDS[kind].draw();
      object.add(drawn);
      object.visible = false;
      this.scene.add(object);
      this.props.set(id, (p = { kind, object, collider: null, at: null }));
      const made = p;
      void this.model(kind).then((m) => { if (m && this.props.get(id) === made) { object.remove(drawn); object.add(m.clone()); } });
    }
    this.lift(p);
    p.at = { x, y, heading, up };
    return p.object;
  }

  /** Stands a prop that is already there somewhere else. */
  move(id: string, x: number, y: number, heading: number, up = 0): void {
    const p = this.props.get(id);
    if (p) this.put(id, p.kind, x, y, heading, up);
  }

  /** A prop is taken from where it stood (carried off): no longer solid there, and nothing puts it back. */
  free(id: string): void {
    const p = this.props.get(id);
    if (p) { this.lift(p); p.at = null; }
  }

  /** Seen no more (carried out of sight), until it is put somewhere again. */
  hide(id: string): void {
    const p = this.props.get(id);
    if (p) { this.lift(p); p.at = null; p.object.visible = false; }
  }

  get(id: string): THREE.Object3D | null {
    return this.props.get(id)?.object ?? null;
  }

  /** How one carries a prop of that name; undefined for a kind nobody can carry. */
  hold(id: string): Hold | undefined {
    const p = this.props.get(id);
    return p ? KINDS[p.kind].hold : undefined;
  }

  private lift(p: Prop): void {
    if (p.collider) this.physics.remove(p.collider);
    p.collider = null;
  }

  /** The mission is over: its props are gone. */
  clear(): void {
    for (const p of this.props.values()) { this.lift(p); this.scene.remove(p.object); }
    this.props.clear();
  }

  /** Each frame: stands each prop that waits for its ground. */
  update(): void {
    for (const p of this.props.values()) {
      const at = p.at;
      if (!at || this.world.groundState(at.x, -at.y) !== 'ready') continue;
      p.at = null;
      const top = this.world.heightAt(at.x, -at.y) + 3, hit = this.physics.raycast(at.x, top, -at.y, 0, -1, 0, 8, undefined, true);
      const ground = hit === null ? top - 3 : top - hit;
      p.object.position.set(at.x, ground + at.up, -at.y);
      p.object.rotation.set(0, -at.heading, 0);
      p.object.visible = true;
      const s = KINDS[p.kind].solid;
      if (s) p.collider = this.physics.addBox(at.x, ground + s.height / 2, -at.y, s.halfWidth, s.height / 2, s.halfLength, -at.heading);
    }
  }
}
