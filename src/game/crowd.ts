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
import { attribute, floor, int, ivec2, max, mix, mod, normalLocal, normalize, positionLocal, step, textureLoad, transformNormalToView, uniformArray, varying, vec3, vec4 } from 'three/tsl';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { STAND_IN, loadFigure } from './figure/load.ts';
import type { Humanoid } from './figure/humanoid.ts';
import { Pool, ia, ib, turned } from './instancing.ts';
import { lit } from './light.ts';
import { DOWN, FLOORED, HURT } from './peopleSim.ts';
import type { BodyPart, Walker } from './peopleSim.ts';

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

export class Crowd {
  private readonly near: Pool;
  private readonly far: Pool;
  private readonly idle: Clip;
  private readonly walk: Clip;
  private readonly jog: Clip;
  /** Staggering from a hit, and falling: null when the figure has no such motion (people then just stop). */
  private readonly hurt: Clip | null;
  private readonly fall: Clip | null;
  private readonly poses: Poses;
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
  /** Triangles in the near and far models, and how many people each drew last frame. */
  readonly triangles: [number, number];
  shown: [number, number] = [0, 0];

  private constructor(scene: THREE.Scene, near: THREE.BufferGeometry, far: THREE.BufferGeometry, material: THREE.Material, clips: { idle: Clip; walk: Clip; jog: Clip; hurt: Clip | null; fall: Clip | null }, poses: Poses) {
    this.hurt = clips.hurt;
    this.fall = clips.fall;
    this.poses = poses;
    this.near = new Pool(near, material, 64, true);
    this.far = new Pool(far, material, 256, false);
    this.idle = clips.idle;
    this.walk = clips.walk;
    this.jog = clips.jog;
    this.triangles = [near.index!.count / 3, far.index!.count / 3];
    scene.add(this.near.mesh, this.far.mesh);
  }

  static async create(scene: THREE.Scene): Promise<Crowd> {
    const figure = await loadFigure(STAND_IN);
    await MeshoptSimplifier.ready;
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
    if (!idleMotion || !walkMotion || !jogMotion) throw new Error('The stand-in character has no standing or walking animation, so there can be no crowd.');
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
    const pos: number[] = [], nor: number[] = [], bone: number[] = [], weight: number[] = [], part: number[] = [], index: number[] = [];
    const v = new THREE.Vector3(), restAt = new THREE.Vector3();
    let top = 0;
    const heads: number[] = [];
    for (const mesh of rig.meshes) {
      const g = mesh.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), J = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight');
      const base = pos.length / 3;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(mesh.bindMatrix);
        pos.push(v.x, v.y, v.z);
        if (N) v.fromBufferAttribute(N, i).transformDirection(mesh.bindMatrix); else v.set(0, 1, 0);
        nor.push(v.x, v.y, v.z);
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

    const full = Uint32Array.from(index), positions = Float32Array.from(pos);
    const lod = (triangles: number, error: number): Uint32Array => (full.length / 3 <= triangles ? full : MeshoptSimplifier.simplify(full, positions, 3, triangles * 3, error)[0]);
    const make = (indices: Uint32Array): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('bone', new THREE.Float32BufferAttribute(bone, 2));
      g.setAttribute('weight', new THREE.Float32BufferAttribute(weight, 1));
      g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
      g.setIndex(new THREE.BufferAttribute(indices, 1));
      return g;
    };
    const near = make(lod(4200, 0.02)), far = make(lod(900, 0.1));
    console.info(`Crowd: ${bones.length} bones, ${rows} poses; the model has ${full.length / 3} triangles, drawn with ${near.index!.count / 3} nearby and ${far.index!.count / 3} further off.`);
    const hurt = hurtMotion ? baked[3] : null, fall = fallMotion ? baked[hurtMotion ? 4 : 3] : null;
    return new Crowd(scene, near, far, crowdMaterial(picture, hipsAt.y), { idle: baked[0], walk: baked[1], jog: baked[2], hurt, fall }, { data, width, segments, hips, hipsAt });
  }

  /** Works out the pose of a walker: two rows of the picture and how much of the second. Left in rowA, rowB and mix. */
  private pose(w: Walker, time: number): void {
    const frame = (c: Clip, cycles: number): number => c.first + Math.floor((cycles - Math.floor(cycles)) * c.frames);
    const stand = frame(this.idle, (time + w.id * 0.37) / this.idle.seconds);
    const gait = w.hurry > 0 ? this.jog : this.walk, step = frame(gait, w.walked / gait.stride);
    const once = w.state === DOWN || w.state === FLOORED ? this.fall : w.state === HURT ? this.hurt : null;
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
    return this.fall ? this.fall.seconds : 1.6;
  }

  /** How long the stagger after a hit lasts, seconds. */
  get stagger(): number {
    // (The flinch in the library is over in a third of a second; it is played slower, as a stagger.)
    return this.hurt ? Math.max(0.8, this.hurt.seconds) : 0.6;
  }

  /** Where one bone is in one pose, as a matrix that carries points from the figure at rest. */
  private bone(row: number, slot: number): THREE.Matrix4 {
    const d = this.poses.data, i = (row * this.poses.width + slot * 3) * 4;
    return this.m4.set(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6], d[i + 7], d[i + 8], d[i + 9], d[i + 10], d[i + 11], 0, 0, 0, 1);
  }

  private static size(w: Walker): number {
    return (Math.floor(w.look / 8192) % 8) * 0.022 + 0.9;
  }

  /**
   * Where a bullet's line (game space) first meets this walker's body as it is posed now, within `reach` metres.
   * `wound` is what to keep to find the same spot on the body later, whatever it does (see `woundAt`).
   */
  strike(w: Walker, time: number, from: THREE.Vector3, direction: THREE.Vector3, reach: number): Strike | null {
    this.pose(w, time);
    const row = this.mix > 0.5 ? this.rowB : this.rowA, size = Crowd.size(w);
    // Into the figure's own space: it stands at its feet, faces -z, and is its drawn size.
    const c = Math.cos(w.heading), s = Math.sin(w.heading);
    const turn = (v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.set(v.x * c + v.z * s, v.y, v.z * c - v.x * s);
    const o = turn(this.v1.set(from.x - w.x, from.y - (w.z + w.lift), from.z + w.y), this.v1).divideScalar(size), u = turn(direction, this.v2);
    let best = Infinity, hit: Segment | null = null;
    const a = this.v3, b = this.v4, onAxis = new THREE.Vector3();
    for (const seg of this.poses.segments) {
      const m = this.bone(row, seg.slot);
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
    const back = this.bone(row, hit.slot).clone().invert();
    const p = new THREE.Vector3(o.x + u.x * best, o.y + u.y * best, o.z + u.z * best);
    const n = p.clone().sub(onAxis).normalize().transformDirection(back);
    p.applyMatrix4(back);
    return { distance: best * size, part: hit.part, wound: [hit.slot, p.x, p.y, p.z, n.x, n.y, n.z] };
  }

  /** Where wound `i` of a walker is now, and which way it faces (game space). */
  woundAt(w: Walker, time: number, i: number, at: THREE.Vector3, facing: THREE.Vector3): void {
    this.pose(w, time);
    const k = i * 7, q = w.wounds, m = this.bone(this.mix > 0.5 ? this.rowB : this.rowA, q[k]);
    at.set(q[k + 1], q[k + 2], q[k + 3]).applyMatrix4(m);
    facing.set(q[k + 4], q[k + 5], q[k + 6]).transformDirection(m);
    this.out(w, at, true);
    this.out(w, facing, false);
  }

  /** Where the hips of a walker are now (game space): the middle of a body lying on the ground. */
  hipsAt(w: Walker, time: number, at: THREE.Vector3): void {
    this.pose(w, time);
    at.copy(this.poses.hipsAt).applyMatrix4(this.bone(this.mix > 0.5 ? this.rowB : this.rowA, this.poses.hips));
    this.out(w, at, true);
  }

  /** From the figure's own space out into the game's. */
  private out(w: Walker, v: THREE.Vector3, point: boolean): void {
    const c = Math.cos(w.heading), s = Math.sin(w.heading), x = v.x, z = v.z;
    v.x = x * c - z * s;
    v.z = z * c + x * s;
    if (point) v.multiplyScalar(Crowd.size(w)).add(this.v1.set(w.x, w.z + w.lift, -w.y));
  }

  /** Draws the walkers where they are this frame. `time` is seconds since the game began. */
  draw(walkers: readonly Walker[], camera: THREE.PerspectiveCamera, time: number): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const eye = camera.position, sphere = this.sphere;
    this.near.clear();
    this.far.clear();
    for (const w of walkers) {
      const y = w.z + w.lift, dx = w.x - eye.x, dz = -w.y - eye.z, d = Math.hypot(dx, dz);
      if (d > RANGE) continue;
      sphere.center.set(w.x, y + 1, -w.y);
      if (!this.frustum.intersectsSphere(sphere)) continue;
      this.pose(w, time);
      (d < NEAR ? this.near : this.far).add(w.x, y, -w.y, -w.heading, this.rowA, this.rowB, this.mix, w.look);
    }
    this.near.commit();
    this.far.commit();
    this.shown = [this.near.count, this.far.count];
  }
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
 * `hipsY` is how high the hips of the figure at rest are, for placing the belly.
 */
function crowdMaterial(picture: THREE.DataTexture, hipsY: number): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85 });
  const bone: Node = attribute('bone', 'vec2'), weight: Node = attribute('weight', 'float'), part: Node = attribute('part', 'float');
  const look: Node = ib.w.add(0.5).floor();
  const field = (from: number, size: number): Node => mod(floor(look.div(from)), size);
  const scale: Node = field(8192, 8).mul(0.022).add(0.9);
  const is = (k: number): Node => step(k - 0.5, part).mul(step(part, k + 0.5));

  // The two other shapes are the one model reshaped before it is bent into its pose: every corner is moved straight
  // out from the body (or in), by an amount that depends on which part it belongs to. A heavy person is thicker all
  // over, most of all round the middle, with a belly out in front (the figure faces -z); a slight one is narrower.
  const shape: Node = field(131072, 4), heavy: Node = step(0.5, shape).mul(step(shape, 1.5)), slight: Node = step(1.5, shape).mul(step(shape, 2.5));
  const outward: Node = vec3(normalLocal.x, 0, normalLocal.z);
  const middle: Node = positionLocal.y.sub(hipsY + 0.14).div(0.21), belly: Node = max(0, middle.mul(middle).oneMinus()).mul(is(SHIRT).add(is(TROUSERS)));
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
