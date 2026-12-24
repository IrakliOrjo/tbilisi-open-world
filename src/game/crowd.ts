// Step 7.1, the drawing: a street full of walking people for the cost of two
// draw calls.
//
// A character normally has a skeleton that the processor moves every frame,
// which is fine for one player and far too slow for a crowd. Here the poses
// are worked out once, when the game starts: every frame of the walk, the
// stand and the jog is played on one figure and the place of every bone is
// written into a picture. After that each person in the crowd is only a few
// numbers (where, which way, which frame, which clothes), and the graphics
// card bends the body into the pose by reading the picture.
//
// The figure is the stand-in mannequin with its surface painted as clothes,
// skin and hair. Two versions with fewer triangles are made from it at
// start-up: one for people nearby, a much lighter one for those further off.
import * as THREE from 'three/webgpu';
import { attribute, floor, int, ivec2, max, mix, mod, normalLocal, normalize, positionLocal, step, texture, textureLoad, transformNormalToView, uniform, uniformArray, uv, varying, vec3, vec4 } from 'three/tsl';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { STAND_IN, loadFigure } from './figure/load.ts';
import type { Figure } from './figure/load.ts';
import { PEOPLE, arrive, breath } from './arrivals.ts';
import type { Humanoid } from './figure/humanoid.ts';
import { Pool, ia, ib, turned } from './instancing.ts';
import { lit } from './light.ts';
import { DOWN, FLOORED, HURT } from './peopleSim.ts';
import type { BodyPart, Walker } from './peopleSim.ts';
import { PASSERSBY, kindOf } from './passersby.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Poses kept per second of animation. */
const RATE = 30;
/** People nearer than this get the fuller model and cast shadows. */
const NEAR = 24, RANGE = 170;
export const SKIN = 0, SHIRT = 1, TROUSERS = 2, SHOES = 3, HAIR = 4, FOREARM = 5;

export const SHIRTS = ['#e8e6e0', '#1d1f24', '#2b3a55', '#7b1f24', '#49614a', '#c8b48a', '#8a8f98', '#d9cfc0', '#3d5a80', '#b56b3a', '#55505c', '#a33b4a', '#e0c35c', '#6f8f9b', '#2f2f33', '#c9d4dc'];
export const TROUSER_COLOURS = ['#23262d', '#2e3b55', '#3a3d42', '#5b5347', '#1b1b1d', '#4a5a73', '#6b6f76', '#3b3228', '#27364a', '#52575f', '#2a2a2e', '#7a6f5d', '#39424e', '#1f2733', '#444037', '#5f6b7a'];
export const SKINS = ['#e6c0a3', '#d2a37f', '#c08e68', '#a8744f'];
/** Step 13.2: an officer on patrol. Added to a look, it dresses the person in the uniform: dark blue, long sleeves, and a cap where the hair is. */
export const OFFICER_LOOK = 524288;
export const UNIFORM = { shirt: '#1b2c52', trousers: '#12151d', cap: '#0f1830' };
export const HAIRS = ['#17120e', '#2a1c12', '#3b2a1c', '#5a3d25', '#1f1f21', '#77705f', '#9a9588', '#231712'];

interface Clip { first: number; frames: number; seconds: number; stride: number }
/** A length of the body a bullet can strike: from `a` to `b` (where they are with the figure at rest), `r` thick, moving with one bone. */
interface Segment { slot: number; a: THREE.Vector3; b: THREE.Vector3; r: number; part: BodyPart }
/** Everything worked out once at the start that is needed later to tell where on a body a bullet lands. */
interface Poses { data: Float32Array; width: number; segments: Segment[]; hips: number; hipsAt: THREE.Vector3 }
export interface Strike { distance: number; part: BodyPart; wound: number[] }
/** Seconds over which a walk turns into a stagger or a fall. */
const INTO = 0.12;
/** How tall the smallest of the eight builds is drawn, and how much taller each next one is: the mannequin, and a passer-by (already the height its character.json gives). */
const MANNEQUIN_SIZES: [number, number] = [0.9, 0.022], OWN_SIZES: [number, number] = [0.96, 0.012];

/** One body the crowd can wear: its model at two levels of detail, its poses and its clips. */
interface Body {
  near: Pool;
  far: Pool;
  idle: Clip;
  walk: Clip;
  jog: Clip;
  /** Staggering from a hit, and falling: null when the figure has no such motion (people then just stop). */
  hurt: Clip | null;
  fall: Clip | null;
  poses: Poses;
  sizes: [number, number];
  triangles: [number, number];
}

export class Crowd {
  /** The mannequin first, then the passers-by (passersby.ts), each null until its model has loaded. */
  private readonly bodies: (Body | null)[];
  /** Kinds whose model could not be loaded: those people wear the mannequin rather than not being seen. */
  private readonly failed = new Set<number>();
  /** Kinds whose model has been asked for (step O3): that happens when somebody who wears it is near enough to be drawn. */
  private readonly asked = new Set<number>();
  /** Who made the passers-by that have loaded. (The models they were made from are not kept: the crowd has its own.) */
  private readonly makers = new Set<string>();
  private makerListener: ((credit: string) => void) | null = null;
  private readonly scene: THREE.Scene;
  private rowA = 0;
  private rowB = 0;
  private mix = 0;
  private readonly m4 = new THREE.Matrix4();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly v4 = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  /** Triangles in the mannequin's near and far models, and how many people were drawn near and far last frame. */
  readonly triangles: [number, number];
  shown: [number, number] = [0, 0];

  private constructor(scene: THREE.Scene, mannequin: Body) {
    this.scene = scene;
    this.bodies = [mannequin, ...PASSERSBY.map(() => null)];
    this.triangles = mannequin.triangles;
    scene.add(mannequin.near.mesh, mannequin.far.mesh);
  }

  static async create(scene: THREE.Scene): Promise<Crowd> {
    const figure = await loadFigure(STAND_IN);
    await MeshoptSimplifier.ready;
    const crowd = new Crowd(scene, bake(figure, false, MANNEQUIN_SIZES));
    return crowd;
  }

  /** Asks for the model of one kind of passer-by, once: until it is there, those who are to wear it are not drawn. */
  private ask(kind: number): void {
    this.asked.add(kind);
    const id = PASSERSBY[kind - 1].id;
    arrive(PEOPLE, async () => {
      try {
        const figure = await loadFigure(id), credit = figure.report.credit;
        await breath();
        const body = bake(figure, true, OWN_SIZES);
        await breath();
        this.bodies[kind] = body;
        this.scene.add(body.near.mesh, body.far.mesh);
        if (credit && !this.makers.has(credit)) { this.makers.add(credit); this.makerListener?.(credit); }
      } catch (e) {
        this.failed.add(kind);
        console.warn(`The passer-by ${id} could not be loaded; the mannequin walks in their place.`, e);
      }
    });
  }

  /** Calls `fn` with the maker of every passer-by whose model has loaded, and of each one that loads later. */
  eachMaker(fn: (credit: string) => void): void {
    this.makerListener = fn;
    for (const c of this.makers) fn(c);
  }

  /** Who made the passers-by that have loaded, for the credits line (one entry when they share it). */
  get credits(): string[] {
    return [...this.makers];
  }

  private body(w: Walker): Body {
    return this.bodies[kindOf(w.look)] ?? this.bodies[0]!;
  }

  /** The body to draw a walker with; null while their own model is still loading. */
  private drawn(w: Walker): Body | null {
    const k = kindOf(w.look);
    return this.bodies[k] ?? (k === 0 || this.failed.has(k) ? this.bodies[0] : null);
  }

  /** Works out the pose of a walker: two rows of the picture and how much of the second. Left in rowA, rowB and mix. */
  private pose(b: Body, w: Walker, time: number): void {
    const frame = (c: Clip, cycles: number): number => c.first + Math.floor((cycles - Math.floor(cycles)) * c.frames);
    const stand = frame(b.idle, (time + w.id * 0.37) / b.idle.seconds);
    const gait = w.hurry > 0 ? b.jog : b.walk, step = frame(gait, w.walked / gait.stride);
    const once = w.state === DOWN || w.state === FLOORED ? b.fall : w.state === HURT ? b.hurt : null;
    if (once) {
      // Played once from its start; a fall then holds its last pose. The first moment leads in from the walk.
      const lasts = w.state === HURT ? this.stagger : once.seconds;
      // (Getting up is the fall played backwards: the library has no motion for it.)
      const through = w.state === FLOORED && w.timer < w.rise ? w.timer / w.rise : w.since / lasts;
      const at = once.first + Math.max(0, Math.min(once.frames - 1, Math.floor(through * (once.frames - 1))));
      this.rowA = w.moving > 0.5 ? step : stand;
      this.rowB = at;
      this.mix = Math.min(1, w.since / INTO);
      if (this.mix >= 1) { this.rowA = at; this.mix = 0; }
      return;
    }
    const moving = w.moving > 0.97 ? 1 : w.moving < 0.03 ? 0 : w.moving;
    this.rowA = moving === 1 ? step : stand;
    this.rowB = moving === 0 ? stand : step;
    this.mix = moving === 1 ? 0 : moving;
  }

  /** How long the fall to the ground lasts, seconds. */
  get fallTime(): number {
    const fall = this.bodies[0]!.fall;
    return fall ? fall.seconds : 1.6;
  }

  /** How long the stagger after a hit lasts, seconds. */
  get stagger(): number {
    // (The flinch in the library is over in a third of a second; it is played slower, as a stagger.)
    const hurt = this.bodies[0]!.hurt;
    return hurt ? Math.max(0.8, hurt.seconds) : 0.6;
  }

  /** Where one bone is in one pose, as a matrix that carries points from the figure at rest. */
  private bone(b: Body, row: number, slot: number): THREE.Matrix4 {
    const d = b.poses.data, i = (row * b.poses.width + slot * 3) * 4;
    return this.m4.set(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6], d[i + 7], d[i + 8], d[i + 9], d[i + 10], d[i + 11], 0, 0, 0, 1);
  }

  private static size(b: Body, w: Walker): number {
    return (Math.floor(w.look / 8192) % 8) * b.sizes[1] + b.sizes[0];
  }

  /**
   * Where a bullet's line (game space) first meets this walker's body as it is posed now, within `reach` metres.
   * `wound` is what to keep to find the same spot on the body later, whatever it does (see `woundAt`).
   */
  strike(w: Walker, time: number, from: THREE.Vector3, direction: THREE.Vector3, reach: number): Strike | null {
    const body = this.body(w);
    this.pose(body, w, time);
    const row = this.mix > 0.5 ? this.rowB : this.rowA, size = Crowd.size(body, w);
    // Into the figure's own space: it stands at its feet, faces -z, and is its drawn size.
    const c = Math.cos(w.heading), s = Math.sin(w.heading);
    const turn = (v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.set(v.x * c + v.z * s, v.y, v.z * c - v.x * s);
    const o = turn(this.v1.set(from.x - w.x, from.y - (w.z + w.lift), from.z + w.y), this.v1).divideScalar(size), u = turn(direction, this.v2);
    let best = Infinity, hit: Segment | null = null;
    const a = this.v3, b = this.v4, onAxis = new THREE.Vector3();
    for (const seg of body.poses.segments) {
      const m = this.bone(body, row, seg.slot);
      a.copy(seg.a).applyMatrix4(m);
      b.copy(seg.b).applyMatrix4(m);
      // The nearest the line comes to this length of the body.
      const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z, wx = o.x - a.x, wy = o.y - a.y, wz = o.z - a.z;
      const B = u.x * vx + u.y * vy + u.z * vz, C = vx * vx + vy * vy + vz * vz, D = u.x * wx + u.y * wy + u.z * wz, E = vx * wx + vy * wy + vz * wz;
      const den = C - B * B;
      const k = Math.max(0, Math.min(1, den > 1e-9 ? (E - B * D) / den : 0));
      const t = (k * vx - wx) * u.x + (k * vy - wy) * u.y + (k * vz - wz) * u.z;
      if (t <= 0) continue;
      const qx = a.x + k * vx, qy = a.y + k * vy, qz = a.z + k * vz;
      const d2 = (o.x + u.x * t - qx) ** 2 + (o.y + u.y * t - qy) ** 2 + (o.z + u.z * t - qz) ** 2;
      if (d2 >= seg.r * seg.r) continue;
      const at = Math.max(0, t - Math.sqrt(seg.r * seg.r - d2));
      if (at < best) { best = at; hit = seg; onAxis.set(qx, qy, qz); }
    }
    if (!hit || best * size > reach) return null;
    // The spot and the way its surface faces, as they would be with the figure at rest.
    const back = this.bone(body, row, hit.slot).clone().invert();
    const p = new THREE.Vector3(o.x + u.x * best, o.y + u.y * best, o.z + u.z * best);
    const n = p.clone().sub(onAxis).normalize().transformDirection(back);
    p.applyMatrix4(back);
    return { distance: best * size, part: hit.part, wound: [hit.slot, p.x, p.y, p.z, n.x, n.y, n.z] };
  }

  /** Where wound `i` of a walker is now, and which way it faces (game space). */
  woundAt(w: Walker, time: number, i: number, at: THREE.Vector3, facing: THREE.Vector3): void {
    const body = this.body(w);
    this.pose(body, w, time);
    const k = i * 7, q = w.wounds;
    // (A wound made while the walker wore the mannequin, before their own model loaded, is on a bone it may not have.)
    const slot = Math.min(q[k], body.poses.width / 3 - 1), m = this.bone(body, this.mix > 0.5 ? this.rowB : this.rowA, slot);
    at.set(q[k + 1], q[k + 2], q[k + 3]).applyMatrix4(m);
    facing.set(q[k + 4], q[k + 5], q[k + 6]).transformDirection(m);
    this.out(body, w, at, true);
    this.out(body, w, facing, false);
  }

  /** Where the hips of a walker are now (game space): the middle of a body lying on the ground. */
  hipsAt(w: Walker, time: number, at: THREE.Vector3): void {
    const body = this.body(w);
    this.pose(body, w, time);
    at.copy(body.poses.hipsAt).applyMatrix4(this.bone(body, this.mix > 0.5 ? this.rowB : this.rowA, body.poses.hips));
    this.out(body, w, at, true);
  }

  /** From the figure's own space out into the game's. */
  private out(b: Body, w: Walker, v: THREE.Vector3, point: boolean): void {
    const c = Math.cos(w.heading), s = Math.sin(w.heading), x = v.x, z = v.z;
    v.x = x * c - z * s;
    v.z = z * c + x * s;
    if (point) v.multiplyScalar(Crowd.size(b, w)).add(this.v1.set(w.x, w.z + w.lift, -w.y));
  }

  /** Draws the walkers where they are this frame. `time` is seconds since the game began. */
  draw(walkers: readonly Walker[], camera: THREE.PerspectiveCamera, time: number): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const eye = camera.position, sphere = this.sphere;
    for (const b of this.bodies) if (b) { b.near.clear(); b.far.clear(); }
    let near = 0, far = 0;
    for (const w of walkers) {
      const y = w.z + w.lift, dx = w.x - eye.x, dz = -w.y - eye.z, d = Math.hypot(dx, dz);
      if (d > RANGE) continue;
      const kind = kindOf(w.look);
      if (kind && !this.bodies[kind] && !this.asked.has(kind)) this.ask(kind);
      sphere.center.set(w.x, y + 1, -w.y);
      if (!this.frustum.intersectsSphere(sphere)) continue;
      const b = this.drawn(w);
      if (!b) continue;
      this.pose(b, w, time);
      const pool = d < NEAR ? b.near : b.far;
      if (!pool.add(w.x, y, -w.y, -w.heading, this.rowA, this.rowB, this.mix, w.look)) continue;
      if (d < NEAR) near++; else far++;
    }
    for (const b of this.bodies) if (b) { b.near.commit(); b.far.commit(); }
    this.shown = [near, far];
  }
}

/**
 * Works out a body for the crowd from a loaded figure: every frame of its standing, walking, jogging, staggering and
 * falling written into a picture, and its mesh with each corner tied to its two strongest bones, at two levels of
 * detail. `textured`: it keeps the colour picture of its own model (a passer-by); else it is dressed by the look number.
 */
function bake(figure: Figure, textured: boolean, sizes: [number, number]): Body {
  const rig = figure.rig, root = rig.object, motions = figure.animator.motions;
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  // ---- one slot per bone of each skeleton
  const slots = new Map<string, number>();
  const bones: { bone: THREE.Bone; inverse: THREE.Matrix4 }[] = [];
  for (const mesh of rig.meshes) {
    mesh.skeleton.bones.forEach((bone, i) => {
      const key = `${mesh.skeleton.uuid}:${i}`;
      if (!slots.has(key)) { slots.set(key, bones.length); bones.push({ bone, inverse: mesh.skeleton.boneInverses[i] }); }
    });
  }

  // ---- the poses, one row of the picture each
  const idleMotion = motions.idle, walkMotion = motions.walk, jogMotion = motions.run ?? motions.walk;
  if (!idleMotion || !walkMotion || !jogMotion) throw new Error(`${figure.report.id} has no standing or walking animation, so it cannot walk in the crowd.`);
  const hurtMotion = motions.hitChest ?? motions.hitHead, fallMotion = motions.die;
  const plan = [idleMotion, walkMotion, jogMotion, ...(hurtMotion ? [hurtMotion] : []), ...(fallMotion ? [fallMotion] : [])].map((m) => ({ m, frames: Math.max(2, Math.min(150, Math.round(m.clip.duration * RATE))) }));
  const rows = 1 + plan.reduce((n, p) => n + p.frames, 0), width = bones.length * 3;
  const data = new Float32Array(width * rows * 4);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4();
  const write = (row: number): void => {
    root.updateMatrixWorld(true);
    bones.forEach(({ bone, inverse }, slot) => {
      const e = m.multiplyMatrices(rootInverse, bone.matrixWorld).multiply(inverse).elements;
      // Three texels per bone: the three rows of its matrix.
      for (let k = 0; k < 3; k++) data.set([e[k], e[4 + k], e[8 + k], e[12 + k]], (row * width + slot * 3 + k) * 4);
    });
  };
  rig.rest();
  write(0);
  const rest = data.slice(0, width * 4);
  const mixer = new THREE.AnimationMixer(root);
  let row = 1;
  const baked: Clip[] = [];
  for (const { m: motion, frames } of plan) {
    const action = mixer.clipAction(motion.clip);
    action.reset().play();
    action.setEffectiveWeight(1);
    for (let f = 0; f < frames; f++) {
      // A motion that goes round is cut so that its last pose leads into its first; one played once runs to its end.
      mixer.setTime((f / (motion === hurtMotion || motion === fallMotion ? frames - 1 : frames)) * motion.clip.duration * 0.9999);
      write(row + f);
    }
    action.stop();
    mixer.uncacheAction(motion.clip);
    baked.push({ first: row, frames, seconds: motion.clip.duration, stride: (motion.speed ?? 1.4) * motion.clip.duration });
    row += frames;
  }
  rig.rest();
  root.updateMatrixWorld(true);

  // ---- the lengths of the body a bullet can strike
  const slotOf = new Map<THREE.Object3D, number>();
  bones.forEach(({ bone }, slot) => { if (!slotOf.has(bone)) slotOf.set(bone, slot); });
  const segments: Segment[] = [];
  const where = (b: THREE.Object3D): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInverse);
  const length = (from: THREE.Object3D | undefined, to: THREE.Object3D | undefined, r: number, part: BodyPart): void => {
    const slot = from ? slotOf.get(from) : undefined;
    if (from && to && slot !== undefined) segments.push({ slot, a: where(from), b: where(to), r, part });
  };
  const H = rig.humanoid;
  let hips = 0;
  const hipsAt = new THREE.Vector3(0, 0.95, 0);
  if (H) {
    hips = slotOf.get(H.hips) ?? 0;
    hipsAt.copy(where(H.hips));
    const trunk = [H.hips, ...H.spine, H.neck[0] ?? H.head];
    for (let i = 1; i < trunk.length; i++) length(trunk[i - 1], trunk[i], 0.16, 'torso');
    const headSlot = slotOf.get(H.head), headAt = where(H.head);
    if (headSlot !== undefined) segments.push({ slot: headSlot, a: headAt.clone().add(new THREE.Vector3(0, 0.05, 0)), b: headAt.clone().add(new THREE.Vector3(0, 0.13, 0)), r: 0.105, part: 'head' });
    const hipSlot = slotOf.get(H.hips);
    if (hipSlot !== undefined) segments.push({ slot: hipSlot, a: where(H.left.upperLeg), b: where(H.right.upperLeg), r: 0.12, part: 'torso' });
    for (const limb of [H.left, H.right]) {
      length(limb.upperArm, limb.lowerArm, 0.055, 'arm');
      length(limb.lowerArm, limb.hand, 0.045, 'arm');
      length(limb.upperLeg, limb.lowerLeg, 0.085, 'leg');
      length(limb.lowerLeg, limb.foot, 0.06, 'leg');
    }
  }
  const picture = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.FloatType);
  picture.minFilter = picture.magFilter = THREE.NearestFilter;
  picture.needsUpdate = true;

  // ---- one mesh out of the model's parts, each corner tied to its two strongest bones
  const partOf = bodyParts(rig.humanoid);
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], bone: number[] = [], weight: number[] = [], part: number[] = [], index: number[] = [];
  const v = new THREE.Vector3(), restAt = new THREE.Vector3();
  let top = 0, map: THREE.Texture | null = null;
  const heads: number[] = [];
  for (const mesh of rig.meshes) {
    const g = mesh.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), J = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight'), U = g.getAttribute('uv');
    if (textured) {
      const own = ((Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial).map ?? null;
      if (!map) map = own;
      else if (own && own !== map) console.warn(`${figure.report.id}: the crowd draws a body with one colour picture; a second is left out.`);
    }
    const base = pos.length / 3;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(mesh.bindMatrix);
      pos.push(v.x, v.y, v.z);
      if (N) v.fromBufferAttribute(N, i).transformDirection(mesh.bindMatrix); else v.set(0, 1, 0);
      nor.push(v.x, v.y, v.z);
      uvs.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
      const w = [W.getX(i), W.getY(i), W.getZ(i), W.getW(i)], j = [J.getX(i), J.getY(i), J.getZ(i), J.getW(i)];
      let a = 0;
      for (let k = 1; k < 4; k++) if (w[k] > w[a]) a = k;
      let b = a === 0 ? 1 : 0;
      for (let k = 0; k < 4; k++) if (k !== a && w[k] > w[b]) b = k;
      const sa = slots.get(`${mesh.skeleton.uuid}:${j[a]}`)!, sb = w[b] > 0 ? slots.get(`${mesh.skeleton.uuid}:${j[b]}`)! : sa;
      bone.push(sa, sb);
      weight.push(w[a] / (w[a] + w[b] || 1));
      // Where the corner is with the figure standing at rest, for telling hair from face.
      const e = rest.subarray(sa * 12, sa * 12 + 12), x = pos[pos.length - 3], y = pos[pos.length - 2], z = pos[pos.length - 1];
      restAt.set(e[0] * x + e[1] * y + e[2] * z + e[3], e[4] * x + e[5] * y + e[6] * z + e[7], e[8] * x + e[9] * y + e[10] * z + e[11]);
      top = Math.max(top, restAt.y);
      const what = partOf(bones[sa].bone);
      part.push(what);
      if (what === HAIR) heads.push(part.length - 1, restAt.y, restAt.z);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) index.push(base + i);
  }
  // The head is all "hair" so far: below the hairline it is skin.
  if (rig.humanoid) {
    const headY = new THREE.Vector3().setFromMatrixPosition(rig.humanoid.head.matrixWorld).y, headZ = new THREE.Vector3().setFromMatrixPosition(rig.humanoid.head.matrixWorld).z;
    for (let i = 0; i < heads.length; i += 3) {
      const up = (heads[i + 1] - headY) / Math.max(0.05, top - headY), back = heads[i + 2] - headZ;
      // Hair covers the crown, and comes lower at the back (the figure faces -z).
      if (!(up > 0.66 || (back > 0.01 && up > 0.3))) part[heads[i]] = SKIN;
    }
  }
  if (textured && !map) console.warn(`${figure.report.id} has no colour picture: the crowd draws it grey.`);

  const full = Uint32Array.from(index), positions = Float32Array.from(pos);
  const lod = (triangles: number, error: number): Uint32Array => (full.length / 3 <= triangles ? full : MeshoptSimplifier.simplify(full, positions, 3, triangles * 3, error)[0]);
  const make = (indices: Uint32Array): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (textured) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('bone', new THREE.Float32BufferAttribute(bone, 2));
    g.setAttribute('weight', new THREE.Float32BufferAttribute(weight, 1));
    g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
    g.setIndex(new THREE.BufferAttribute(indices, 1));
    return g;
  };
  // A passer-by's colours are in its picture, so its far model may lose fewer corners before it looks wrong.
  const near = make(lod(textured ? 5000 : 4200, 0.02)), far = make(lod(textured ? 1200 : 900, 0.1));
  console.info(`Crowd, ${figure.report.id}: ${bones.length} bones, ${rows} poses; the model has ${full.length / 3} triangles, drawn with ${near.index!.count / 3} nearby and ${far.index!.count / 3} further off.`);
  const hurt = hurtMotion ? baked[3] : null, fall = fallMotion ? baked[hurtMotion ? 4 : 3] : null;
  const material = crowdMaterial(picture, hipsAt.y, sizes, textured ? map : null);
  return {
    near: new Pool(near, material, 64, true),
    far: new Pool(far, material, 256, false),
    idle: baked[0], walk: baked[1], jog: baked[2], hurt, fall,
    poses: { data, width, segments, hips, hipsAt },
    sizes,
    triangles: [near.index!.count / 3, far.index!.count / 3],
  };
}

/** Says which part of the body a bone belongs to: its own if it is a named one, else that of the nearest named bone above it. */
export function bodyParts(h: Humanoid | null): (bone: THREE.Bone) => number {
  const named = new Map<THREE.Object3D, number>();
  if (h) {
    named.set(h.hips, TROUSERS);
    for (const b of h.spine) named.set(b, SHIRT);
    for (const b of h.neck) named.set(b, SKIN);
    named.set(h.head, HAIR);
    for (const limb of [h.left, h.right]) {
      if (limb.shoulder) named.set(limb.shoulder, SHIRT);
      named.set(limb.upperArm, SHIRT);
      named.set(limb.lowerArm, FOREARM);
      named.set(limb.hand, SKIN);
      named.set(limb.upperLeg, TROUSERS);
      named.set(limb.lowerLeg, TROUSERS);
      named.set(limb.foot, SHOES);
    }
  }
  return (bone) => {
    for (let o: THREE.Object3D | null = bone; o; o = o.parent) {
      const p = named.get(o);
      if (p !== undefined) return p;
    }
    return SHIRT;
  };
}

/**
 * Per person: ia = x, y, z, turn; ib = pose A, pose B, how much of B, looks.
 * The looks are one whole number: shirt (16 colours) + 16 × trousers (16) +
 * 256 × skin (4) + 1024 × hair (8) + 8192 × build (8 sizes) + 65536 × short sleeves
 * + 131072 × shape (0 as the model is, 1 heavy, 2 slight: step 8.10) + 524288 × officer (step 13.2: the uniform).
 * 1048576 × kind says which body is worn (passersby.ts); it is read before drawing, as each body is drawn apart.
 * `hipsY` is how high the hips of the figure at rest are, for placing the belly. `sizes`: how tall the smallest build
 * is drawn, and how much each next one adds. (What differs between two passers-by goes in beside the shader, not into it, so that they share one.) `map`: a passer-by's own colour picture, worn in place of the colours.
 */
function crowdMaterial(picture: THREE.DataTexture, hipsY: number, sizes: [number, number], map: THREE.Texture | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85 });
  const bone: Node = attribute('bone', 'vec2'), weight: Node = attribute('weight', 'float'), part: Node = attribute('part', 'float');
  const look: Node = ib.w.add(0.5).floor();
  const field = (from: number, size: number): Node => mod(floor(look.div(from)), size);
  const scale: Node = field(8192, 8).mul(sizes[1]).add(sizes[0]);
  const is = (k: number): Node => step(k - 0.5, part).mul(step(part, k + 0.5));

  // The two other shapes are the one model reshaped before it is bent into its pose: every corner is moved straight
  // out from the body (or in), by an amount that depends on which part it belongs to. A heavy person is thicker all
  // over, most of all round the middle, with a belly out in front (the figure faces -z); a slight one is narrower.
  const shape: Node = field(131072, 4), heavy: Node = step(0.5, shape).mul(step(shape, 1.5)), slight: Node = step(1.5, shape).mul(step(shape, 2.5));
  const outward: Node = vec3(normalLocal.x, 0, normalLocal.z);
  const middle: Node = positionLocal.y.sub(uniform(hipsY + 0.14)).div(0.21), belly: Node = max(0, middle.mul(middle).oneMinus()).mul(is(SHIRT).add(is(TROUSERS)));
  const thick: Node = is(SHIRT).mul(0.03).add(is(TROUSERS).mul(0.024)).add(is(FOREARM).mul(0.01)).add(is(SKIN).add(is(HAIR)).mul(0.007));
  const thin: Node = is(SHIRT).mul(0.016).add(is(TROUSERS).mul(0.012)).add(is(FOREARM).mul(0.004));
  const shaped: Node = positionLocal
    .add(outward.mul(heavy.mul(thick.add(belly.mul(0.03))).sub(slight.mul(thin))))
    .add(vec3(0, 0, -1).mul(heavy.mul(belly).mul(max(0, normalLocal.z.negate())).mul(0.075)));

  // The body bent into a pose: each corner follows its two bones.
  const pose = (row: Node): [Node, Node] => {
    const p: Node = vec4(shaped, 1);
    const one = (slot: Node): [Node, Node] => {
      const x: Node = int(slot.add(0.5)).mul(3);
      const r0: Node = textureLoad(picture, ivec2(x, row)), r1: Node = textureLoad(picture, ivec2(x.add(1), row)), r2: Node = textureLoad(picture, ivec2(x.add(2), row));
      return [vec3(r0.dot(p), r1.dot(p), r2.dot(p)), vec3(r0.xyz.dot(normalLocal), r1.xyz.dot(normalLocal), r2.xyz.dot(normalLocal))];
    };
    const a = one(bone.x), b = one(bone.y);
    return [mix(b[0], a[0], weight), mix(b[1], a[1], weight)];
  };
  const A = pose(int(ib.x.add(0.5))), B = pose(int(ib.y.add(0.5)));
  const at: Node = mix(A[0], B[0], ib.z), facing: Node = mix(A[1], B[1], ib.z);
  m.positionNode = ia.xyz.add(turned(at.mul(scale), ia.w));
  m.normalNode = transformNormalToView(normalize(varying(turned(facing, ia.w))));

  if (map) {
    const own: Node = (texture(map, uv()) as Node).rgb;
    m.colorNode = own;
    return lit(m, own);
  }
  const rgb = (hex: string): Node => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };
  const officer: Node = step(0.5, field(OFFICER_LOOK, 2));
  const shirt: Node = mix((uniformArray(SHIRTS.map((c) => new THREE.Color(c))) as Node).element(int(field(1, 16))), rgb(UNIFORM.shirt), officer);
  const trousers: Node = mix((uniformArray(TROUSER_COLOURS.map((c) => new THREE.Color(c))) as Node).element(int(field(16, 16))), rgb(UNIFORM.trousers), officer);
  const skin: Node = (uniformArray(SKINS.map((c) => new THREE.Color(c))) as Node).element(int(field(256, 4)));
  const hair: Node = mix((uniformArray(HAIRS.map((c) => new THREE.Color(c))) as Node).element(int(field(1024, 8))), rgb(UNIFORM.cap), officer);
  const shortSleeves: Node = step(0.5, field(65536, 2)).mul(officer.oneMinus());
  // The colour is the same across each triangle's corner, so it is worked out per corner and carried over.
  const color: Node = varying(
    skin.mul(is(SKIN)).add(shirt.mul(is(SHIRT))).add(trousers.mul(is(TROUSERS))).add(vec3(0.05, 0.045, 0.04).mul(is(SHOES))).add(hair.mul(is(HAIR)))
      .add(mix(shirt, skin, shortSleeves).mul(is(FOREARM))),
  );
  m.colorNode = color;
  return lit(m, color);
}
