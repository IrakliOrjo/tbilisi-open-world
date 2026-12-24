// Pets, the drawing: every dog of one kind for the cost of two draw calls,
// the way crowd.ts draws people. The poses are worked out once at the start
// and written into a picture; each dog is then only a few numbers.
//
// The beagle Meshy made sits. Its file has a walk, a run and an idle, but
// they were made for a dog standing up: played on this one they lean it
// forward and slide its front paws out. So only the idle's small movements
// of the head, the ears and the tail are kept, laid over the sitting pose,
// and turning the head is added on top. Four rows of poses are baked: the
// idle looking ahead, looking to its left, looking to its right, and cowering
// with its head down. A dog looking part way round is a mix of two of them.
import * as THREE from 'three/webgpu';
import { attribute, floor, int, ivec2, mix, mod, normalLocal, normalize, positionLocal, step, texture, textureLoad, transformNormalToView, uv, varying, vec3, vec4 } from 'three/tsl';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { loadAnimal } from './animal.ts';
import { breath } from './arrivals.ts';
import { Pool, ia, ib, turned } from './instancing.ts';
import { lit } from './light.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Frames baked of each loop, and how far the head turns to look aside or bows to cower (radians). */
const FRAMES = 48, TURN = 0.75, BOW = 0.55, SLEEP = 0.85, PROUD = -0.35, GAPE = 0.4;
export const AHEAD = 0, LEFT = 1, RIGHT = 2, COWER = 3, ASLEEP = 4, BARK = 5, WALK = 6, RUN = 7, RUN_BARK = 8;
const LOOPS = 9;
/** How big the ear tag is (radius of the patch, metres on an animal of the usual size), and its colour. */
const TAG = 0.035, TAG_COLOUR = '#f2c200';
/** Animals nearer than this get the fuller model and cast shadows; none are drawn beyond RANGE. */
const NEAR = 22;
export const RANGE = 140;
/** Bones whose idle movement is kept: the rest stay as the model sits. */
const MOVING = /^(head|neck|jaw|tail)/i;
/** Fur shades: the picture's colours times one of these. The first is the model as made. */
const TINTS = ['#ffffff', '#e8d2b0', '#b9a58c', '#8f8476', '#f2e6d6', '#c49a6c', '#6e6258', '#d8c8b8'];

/**
 * One animal as the drawing needs it. Map metres; `heading` clockwise from north; `look` -1…1 to its right…left; `bow`,
 * `sleep`, `bark` 0…1; `gait` 0 still, 1 walking, 2 running; `cycle` 0…1 how far through its stride.
 */
export interface Posed { x: number; y: number; z: number; heading: number; phase: number; look: number; bow: number; looks: number; gait: number; cycle: number; sleep: number; bark: number }

export class Pack {
  private readonly near: Pool;
  private readonly far: Pool;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 0.9);
  /** How long the idle takes, seconds. */
  readonly loop: number;
  readonly triangles: [number, number];
  shown: [number, number] = [0, 0];

  private constructor(scene: THREE.Scene, near: THREE.BufferGeometry, far: THREE.BufferGeometry, material: THREE.Material, loop: number) {
    this.near = new Pool(near, material, 32, true);
    this.far = new Pool(far, material, 96, false);
    this.loop = loop;
    this.triangles = [near.index!.count / 3, far.index!.count / 3];
    scene.add(this.near.mesh, this.far.mesh);
  }

  static async create(scene: THREE.Scene, id: string): Promise<Pack> {
    const animal = await loadAnimal(id);
    await MeshoptSimplifier.ready;
    await breath();
    const { root, mesh } = animal, skeleton = mesh.skeleton, bones = skeleton.bones;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.set(1, 1, 1);
    skeleton.pose();
    root.updateMatrixWorld(true);
    const restQ = bones.map((b) => b.quaternion.clone()), restP = bones.map((b) => b.position.clone()), restS = bones.map((b) => b.scale.clone());

    // ---- the idle, sampled, and each moving bone's average turn over it
    const clip = animal.idle ?? animal.walk!, mixer = new THREE.AnimationMixer(root), action = mixer.clipAction(clip).play();
    const frames: THREE.Quaternion[][] = [];
    for (let f = 0; f < FRAMES; f++) {
      mixer.setTime((f / FRAMES) * clip.duration * 0.9999);
      frames.push(bones.map((b) => b.quaternion.clone()));
    }
    action.stop();
    const moving = bones.map((b) => MOVING.test(b.name));
    const mean = bones.map((_, j) => {
      const sum = new THREE.Vector4(), first = frames[0][j];
      for (const f of frames) { const q = f[j], s = q.dot(first) < 0 ? -1 : 1; sum.x += q.x * s; sum.y += q.y * s; sum.z += q.z * s; sum.w += q.w * s; }
      return new THREE.Quaternion(sum.x, sum.y, sum.z, sum.w).normalize().invert();
    });
    const neck = bones.find((b) => /^neck1$/i.test(b.name)) ?? bones.find((b) => /neck/i.test(b.name)) ?? bones.find((b) => /head/i.test(b.name)) ?? null;
    const jaw = bones.find((b) => /jaw|mouth/i.test(b.name)) ?? null;
    // The walk and the run, whole (every bone), sampled the same way.
    const sample = (c: THREE.AnimationClip | null): THREE.Quaternion[][] | null => {
      if (!c) return null;
      const out: THREE.Quaternion[][] = [], a = mixer.clipAction(c).play();
      for (let f = 0; f < FRAMES; f++) {
        mixer.setTime((f / FRAMES) * c.duration * 0.9999);
        out.push(bones.map((b) => b.quaternion.clone()));
      }
      a.stop();
      return out;
    };
    const walking = sample(animal.walk), running = sample(animal.run) ?? walking;
    mixer.uncacheRoot(root);

    // The animal at rest: which way its nose points, how big it is and where its feet are, so it can be turned to
    // face -z (as everything in the game does), sized, and stood on the ground.
    const head = bones.find((b) => /^head$/i.test(b.name)) ?? neck;
    const box = new THREE.Box3().setFromObject(mesh, true), size = box.getSize(new THREE.Vector3());
    const nose = head ? new THREE.Vector3().setFromMatrixPosition(head.matrixWorld) : new THREE.Vector3(0, 0, 1);
    const centre = box.getCenter(new THREE.Vector3());
    const alongZ = size.z >= size.x, ahead = alongZ ? Math.sign(nose.z - centre.z) || 1 : Math.sign(nose.x - centre.x) || 1;
    // The turn that brings the nose round to -z.
    const yaw = alongZ ? (ahead > 0 ? Math.PI : 0) : ahead > 0 ? Math.PI / 2 : -Math.PI / 2;
    const scale = animal.config.length / Math.max(size.x, size.z);
    const fit = new THREE.Matrix4().makeRotationY(yaw).premultiply(new THREE.Matrix4().makeScale(scale, scale, scale));
    fit.premultiply(new THREE.Matrix4().makeTranslation(0, -box.min.y * scale, 0));
    const unfit = fit.clone().invert();

    // ---- the poses, one row of the picture each
    const width = bones.length * 3, rows = 1 + LOOPS * FRAMES, data = new Float32Array(width * rows * 4);
    const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4();
    // Its own left, as the file has it: up × forward.
    const up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3().crossVectors(up, alongZ ? new THREE.Vector3(0, 0, ahead) : new THREE.Vector3(ahead, 0, 0));
    const pw = new THREE.Quaternion(), turn = new THREE.Quaternion(), bow = new THREE.Quaternion();
    const write = (row: number): void => {
      root.updateMatrixWorld(true);
      bones.forEach((bone, slot) => {
        const e = m.multiplyMatrices(rootInverse, bone.matrixWorld).multiply(skeleton.boneInverses[slot]).premultiply(fit).multiply(unfit).elements;
        for (let k = 0; k < 3; k++) data.set([e[k], e[4 + k], e[8 + k], e[12 + k]], (row * width + slot * 3 + k) * 4);
      });
    };
    const pose = (f: number, lookLeft: number, down: number, gape = 0, gait: THREE.Quaternion[][] | null = null): void => {
      bones.forEach((b, j) => {
        b.position.copy(restP[j]);
        b.scale.copy(restS[j]);
        b.quaternion.copy(restQ[j]);
        if (gait) b.quaternion.copy(gait[f][j]);
        else if (moving[j]) b.quaternion.multiply(mean[j]).multiply(frames[f][j]);
      });
      if (jaw && gape) {
        root.updateMatrixWorld(true);
        jaw.parent!.getWorldQuaternion(pw);
        jaw.quaternion.premultiply(pw).premultiply(bow.setFromAxisAngle(side, gape)).premultiply(pw.invert());
      }
      if (neck && (lookLeft || down)) {
        // Turned about the world's up (a positive turn is to its left), bowed about its own left-right line (nose down).
        root.updateMatrixWorld(true);
        neck.parent!.getWorldQuaternion(pw);
        turn.setFromAxisAngle(up, lookLeft).multiply(bow.setFromAxisAngle(side, down));
        neck.quaternion.premultiply(pw).premultiply(turn).premultiply(pw.invert());
      }
    };
    skeleton.pose();
    write(0);
    // Still: ahead, looking aside, cowering, asleep with its head down, barking with it up (the mouth opening and
    // shutting through the loop). Moving: walking, running, running and barking.
    const loops: [number, number, number, number, THREE.Quaternion[][] | null][] = [
      [AHEAD, 0, 0, 0, null], [LEFT, TURN, 0, 0, null], [RIGHT, -TURN, 0, 0, null], [COWER, 0, BOW, 0, null], [ASLEEP, 0, SLEEP, 0, null],
      [BARK, 0, PROUD, GAPE, null], [WALK, 0, 0, 0, walking], [RUN, 0, 0, 0, running], [RUN_BARK, 0, PROUD * 0.6, GAPE, running],
    ];
    for (const [loop, lookLeft, down, gape, gait] of loops) {
      for (let f = 0; f < FRAMES; f++) {
        // (A bark is two snaps of the jaw a loop.)
        pose(f, lookLeft, down, gape * Math.max(0, Math.sin((f / FRAMES) * Math.PI * 4)), gait);
        write(1 + loop * FRAMES + f);
      }
    }
    skeleton.pose();
    const picture = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.FloatType);
    picture.minFilter = picture.magFilter = THREE.NearestFilter;
    picture.needsUpdate = true;

    // ---- one mesh, each corner tied to its two strongest bones, fitted the same way as the poses
    const g = mesh.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), J = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight');
    const pos = new Float32Array(P.count * 3), nor = new Float32Array(P.count * 3), uvs = new Float32Array(P.count * 2), bone = new Float32Array(P.count * 2), weight = new Float32Array(P.count);
    const v = new THREE.Vector3(), turnOnly = new THREE.Matrix4().makeRotationY(yaw);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(fit);
      pos.set([v.x, v.y, v.z], i * 3);
      if (N) v.fromBufferAttribute(N, i).transformDirection(mesh.bindMatrix).transformDirection(turnOnly); else v.set(0, 1, 0);
      nor.set([v.x, v.y, v.z], i * 3);
      if (U) uvs.set([U.getX(i), U.getY(i)], i * 2);
      const w = [W.getX(i), W.getY(i), W.getZ(i), W.getW(i)], j = [J.getX(i), J.getY(i), J.getZ(i), J.getW(i)];
      let a = 0;
      for (let k = 1; k < 4; k++) if (w[k] > w[a]) a = k;
      let b = a === 0 ? 1 : 0;
      for (let k = 0; k < 4; k++) if (k !== a && w[k] > w[b]) b = k;
      bone.set([j[a], w[b] > 0 ? j[b] : j[a]], i * 2);
      weight[i] = w[a] / (w[a] + w[b] || 1);
    }
    // The ear tag (step 14.5): a patch round the outermost point of the head on the animal's left (-x, facing -z),
    // which on a dog is the outside of its ear. Painted on the animals whose looks say so.
    const headBone = bones.map((b) => /head|jaw/i.test(b.name));
    let tagAt = -1;
    for (let i = 0; i < P.count; i++) if (headBone[bone[i * 2]] && (tagAt < 0 || pos[i * 3] < pos[tagAt * 3])) tagAt = i;
    const tag = new Float32Array(P.count);
    if (tagAt >= 0) for (let i = 0; i < P.count; i++) {
      if (!headBone[bone[i * 2]]) continue;
      const d = Math.hypot(pos[i * 3] - pos[tagAt * 3], pos[i * 3 + 1] - pos[tagAt * 3 + 1], pos[i * 3 + 2] - pos[tagAt * 3 + 2]);
      if (d < TAG) tag[i] = 1;
    }
    const full = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: P.count }, (_, i) => i);
    const lod = (triangles: number, error: number): Uint32Array => (full.length / 3 <= triangles ? full : MeshoptSimplifier.simplify(full, pos, 3, triangles * 3, error)[0]);
    const make = (indices: Uint32Array): THREE.BufferGeometry => {
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      out.setAttribute('bone', new THREE.BufferAttribute(bone, 2));
      out.setAttribute('weight', new THREE.BufferAttribute(weight, 1));
      out.setAttribute('tag', new THREE.BufferAttribute(tag, 1));
      out.setIndex(new THREE.BufferAttribute(indices, 1));
      return out;
    };
    const near = make(lod(3500, 0.02)), far = make(lod(700, 0.08));
    console.info(`Pets (${id}): ${bones.length} bones, ${rows} poses, ${(size.y * scale).toFixed(2)} m tall; the model has ${full.length / 3} triangles, drawn with ${near.index!.count / 3} nearby and ${far.index!.count / 3} further off.`);
    return new Pack(scene, near, far, packMaterial(picture, animal.map), clip.duration);
  }

  /** The row of a loop for now: by the time for a still pose, by how far through its stride for a moving one. */
  private row(loop: number, a: Posed, time: number): number {
    const t = loop >= WALK ? a.cycle : (time + a.phase) / this.loop;
    return 1 + loop * FRAMES + Math.min(FRAMES - 1, Math.floor((t - Math.floor(t)) * FRAMES));
  }

  /** Draws the animals where they are this frame (those `mine` says wear this model). `time` is seconds since the game began. */
  draw(animals: readonly Posed[], camera: THREE.PerspectiveCamera, time: number, mine: (a: Posed) => boolean = () => true): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const eye = camera.position;
    this.near.clear();
    this.far.clear();
    for (const a of animals) {
      const dx = a.x - eye.x, dz = -a.y - eye.z, d = Math.hypot(dx, dz);
      if (d > RANGE || !mine(a)) continue;
      this.sphere.center.set(a.x, a.z + 0.4, -a.y);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      // Two poses and how much of the second: the shader mixes them.
      let rowA = this.row(AHEAD, a, time), rowB = rowA, amount = 0;
      if (a.gait > 1.02) { rowA = this.row(RUN, a, time); rowB = this.row(a.bark > 0.02 ? RUN_BARK : WALK, a, time); amount = a.bark > 0.02 ? a.bark : Math.max(0, 2 - a.gait); }
      else if (a.gait > 0.02) { rowB = this.row(WALK, a, time); amount = Math.min(1, a.gait); }
      else if (a.bark > 0.02) { rowB = this.row(BARK, a, time); amount = Math.min(1, a.bark); }
      else if (a.sleep > 0.02) { rowB = this.row(ASLEEP, a, time); amount = Math.min(1, a.sleep); }
      else if (a.bow > 0.02) { rowB = this.row(COWER, a, time); amount = Math.min(1, a.bow); }
      else if (Math.abs(a.look) > 0.02) { rowB = this.row(a.look > 0 ? LEFT : RIGHT, a, time); amount = Math.min(1, Math.abs(a.look)); }
      (d < NEAR ? this.near : this.far).add(a.x, a.z, -a.y, -a.heading, rowA, rowB, amount, a.looks);
    }
    this.near.commit();
    this.far.commit();
    this.shown = [this.near.count, this.far.count];
  }
}

/**
 * Per animal: ia = x, y, z, turn; ib = pose A, pose B, how much of B, looks.
 * The looks are one whole number: size (8 steps, 0.85 to 1.27 times the usual) + 8 × fur shade (8) + 64 × ear tag (0 or 1)
 * + 128 × which model (breed) it wears, which is not read here: each model is a Pack of its own (strays.ts `breedOf`).
 */
function packMaterial(picture: THREE.DataTexture, map: THREE.Texture | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.9 });
  const bone: Node = attribute('bone', 'vec2'), weight: Node = attribute('weight', 'float');
  const look: Node = ib.w.add(0.5).floor();
  const field = (from: number, size: number): Node => mod(floor(look.div(from)), size);
  const scale: Node = field(1, 8).mul(0.06).add(0.85);
  const pose = (row: Node): [Node, Node] => {
    const p: Node = vec4(positionLocal, 1);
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
  const tints = TINTS.map((c) => new THREE.Color(c));
  const shade: Node = field(8, 8);
  let tint: Node = vec3(0, 0, 0);
  for (let k = 0; k < tints.length; k++) tint = tint.add(vec3(tints[k].r, tints[k].g, tints[k].b).mul(step(k - 0.5, shade).mul(step(shade, k + 0.5))));
  const fur: Node = map ? (texture(map, uv()) as Node).rgb : vec3(0.45, 0.35, 0.25);
  const tagged: Node = field(64, 2).mul(attribute('tag', 'float'));
  const yellow = new THREE.Color(TAG_COLOUR);
  const tint3: Node = varying(tint), tag1: Node = varying(tagged);
  const color: Node = mix(fur.mul(tint3), vec3(yellow.r, yellow.g, yellow.b), tag1);
  m.colorNode = color;
  return lit(m, color);
}
