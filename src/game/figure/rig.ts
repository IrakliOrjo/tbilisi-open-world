// Step 5.1, the part that makes any model fit the game: whatever size it was
// made at and whichever way it faces in its file, it comes out standing on
// the origin, in metres, facing -z, in the pose it was modelled in.
import * as THREE from 'three/webgpu';
import { FigureError, findHumanoid, listBones } from './humanoid.ts';
import type { BoneKey, Humanoid } from './humanoid.ts';

export interface Rig {
  /** Feet at the origin, facing -z, in metres. This is what gets moved around the world. */
  readonly object: THREE.Group;
  /** The file's own scene, somewhere inside `object`. */
  readonly model: THREE.Object3D;
  readonly meshes: THREE.SkinnedMesh[];
  /** The body parts, when they could be worked out. Needed only to borrow animations from another skeleton. */
  readonly humanoid: Humanoid | null;
  /** Why the body parts could not be worked out. */
  readonly humanoidProblem: string | null;
  /** Standing height in metres, after scaling. */
  readonly height: number;
  /** How much the file was scaled to get there. */
  readonly scale: number;
  readonly triangles: number;
  /** Puts every bone back in the pose the model was made in. */
  rest(): void;
}

export interface RigOptions {
  /** Height in metres to scale the model to. Left out: kept as it is if it is the size of a person, else made 1.75 m. */
  height?: number;
  bones?: Partial<Record<BoneKey, string>>;
}

const position = (o: THREE.Object3D, out = new THREE.Vector3()): THREE.Vector3 => out.setFromMatrixPosition(o.matrixWorld);

/**
 * Puts the bones in the pose the mesh was attached to them in. Files are
 * sometimes saved in the middle of an animation; the attachment data always
 * records the true starting pose.
 */
function toBindPose(meshes: THREE.SkinnedMesh[]): void {
  const done = new Set<THREE.Bone>();
  const m = new THREE.Matrix4(), inv = new THREE.Matrix4();
  for (const mesh of meshes) {
    const { bones, boneInverses } = mesh.skeleton;
    const index = new Map(bones.map((b, i) => [b as THREE.Object3D, i]));
    bones.forEach((bone, i) => {
      const parent = bone.parent ? index.get(bone.parent) : undefined;
      // The topmost bone stays where the file put it.
      if (parent === undefined || done.has(bone)) return;
      done.add(bone);
      m.copy(boneInverses[parent]).multiply(inv.copy(boneInverses[i]).invert());
      m.decompose(bone.position, bone.quaternion, bone.scale);
    });
  }
}

export function buildRig(model: THREE.Object3D, options: RigOptions = {}): Rig {
  const meshes: THREE.SkinnedMesh[] = [];
  let triangles = 0;
  model.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
    const g = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry : null;
    if (g) triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  toBindPose(meshes);
  model.updateMatrixWorld(true);

  let humanoid: Humanoid | null = null, humanoidProblem: string | null = null;
  try {
    humanoid = findHumanoid(model, options.bones);
  } catch (e) {
    if (!(e instanceof FigureError)) throw e;
    humanoidProblem = e.message;
  }

  // How big the model is, standing in its starting pose.
  const box = new THREE.Box3();
  let measured = false;
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!(mesh as THREE.Mesh).isMesh) return;
    if (mesh.isSkinnedMesh) {
      mesh.skeleton.update();
      mesh.computeBoundingBox();
    } else if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const b = (mesh.isSkinnedMesh ? mesh.boundingBox : mesh.geometry.boundingBox)!.clone().applyMatrix4(mesh.matrixWorld);
    if (!b.isEmpty()) { box.union(b); measured = true; }
  });
  const bones = [...listBones(model).keys()];
  if (!measured) {
    // A file of animations only: a skeleton with no body. The bones stop a little short of the top of the head.
    for (const b of bones) box.expandByPoint(position(b));
    box.max.y += (box.max.y - box.min.y) * 0.08;
  }
  const raw = box.max.y - box.min.y;
  if (!(raw > 0)) throw new FigureError('The model is empty: there is nothing in it to measure.');
  const scale = options.height ? options.height / raw : raw > 1.2 && raw < 2.3 ? 1 : 1.75 / raw;

  // Which way it faces: forward is at right angles to the line between the shoulders.
  let turn = Math.PI; // files normally face +z
  let centre = box.getCenter(new THREE.Vector3());
  if (humanoid) {
    const across = position(humanoid.left.upperArm).sub(position(humanoid.right.upperArm));
    const forward = new THREE.Vector3(-across.z, 0, across.x); // across × up
    if (forward.lengthSq() > 1e-10) turn = Math.PI - Math.atan2(forward.x, forward.z);
    centre = position(humanoid.hips);
  }

  const pivot = new THREE.Group();
  pivot.scale.setScalar(scale);
  pivot.rotation.y = turn;
  pivot.position.set(centre.x, box.min.y, centre.z).applyEuler(pivot.rotation).multiplyScalar(-scale);
  pivot.add(model);
  const object = new THREE.Group();
  object.add(pivot);
  object.updateMatrixWorld(true);

  const saved = bones.map((b) => ({ b, p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }));
  const rest = (): void => {
    for (const { b, p, q, s } of saved) { b.position.copy(p); b.quaternion.copy(q); b.scale.copy(s); }
    object.updateMatrixWorld(true);
  };
  return { object, model, meshes, humanoid, humanoidProblem, height: raw * scale, scale, triangles: Math.round(triangles), rest };
}
