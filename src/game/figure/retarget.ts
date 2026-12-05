// Step 5.3: playing one skeleton's animation on another.
//
// Copying bone angles across does not work: every skeleton has its own idea
// of which way a bone's axes point, and one may have been modelled with its
// arms straight out and the other with them hanging at 45°. So the work is
// done in the world instead. Both skeletons are first imagined in the same
// stance (arms straight out to the sides, legs straight down). For every
// frame, each bone of the source is compared with how it stood in that
// stance, and the matching bone of the target is turned by the same amount
// from its own. The hips are moved so that the legs, which may be longer or
// shorter, still reach the ground.
import * as THREE from 'three/webgpu';
import { FINGERS, FigureError } from './humanoid.ts';
import type { Humanoid, Limbs } from './humanoid.ts';
import type { Rig } from './rig.ts';

const FPS = 30;
const worldQuat = (o: THREE.Object3D, out = new THREE.Quaternion()): THREE.Quaternion => {
  o.matrixWorld.decompose(_p, out, _s);
  return out;
};
const worldPos = (o: THREE.Object3D, out = new THREE.Vector3()): THREE.Vector3 => out.setFromMatrixPosition(o.matrixWorld);
const _p = new THREE.Vector3(), _s = new THREE.Vector3();

/** What is measured once on a skeleton standing in its starting pose. */
interface Stance {
  /** Each body part's orientation in the shared stance. */
  ref: Map<THREE.Bone, THREE.Quaternion>;
  /** The point midway between the hip joints. */
  pelvis: THREE.Vector3;
  /** Height of the ankles above the ground. */
  ankle: number;
  /** Hip joint to ankle, along the bones. */
  leg: number;
}

const pelvisOf = (h: Humanoid, out = new THREE.Vector3()): THREE.Vector3 => worldPos(h.left.upperLeg, out).add(worldPos(h.right.upperLeg)).multiplyScalar(0.5);

/** Measures a skeleton. It must be standing in its starting pose (rig.rest()). */
function stanceOf(rig: Rig): Stance {
  const h = rig.humanoid!;
  const ref = new Map<THREE.Bone, THREE.Quaternion>();
  const keep = (b?: THREE.Bone): void => { if (b) ref.set(b, worldQuat(b)); };
  /** The turn that would point the line from `from` to `to` along `want`. */
  const straighten = (from: THREE.Object3D, to: THREE.Vector3, want: THREE.Vector3): THREE.Quaternion => {
    const dir = to.clone().sub(worldPos(from));
    return dir.lengthSq() < 1e-12 ? new THREE.Quaternion() : new THREE.Quaternion().setFromUnitVectors(dir.normalize(), want);
  };
  keep(h.hips); h.spine.forEach(keep); h.neck.forEach(keep); keep(h.head);
  const down = new THREE.Vector3(0, -1, 0);
  let leg = 0, ankle = 0;
  for (const side of ['left', 'right'] as const) {
    const l: Limbs = h[side];
    // The model faces -z, so its left arm points along -x.
    const out = new THREE.Vector3(side === 'left' ? -1 : 1, 0, 0);
    keep(l.shoulder);
    ref.set(l.upperArm, straighten(l.upperArm, worldPos(l.lowerArm), out).multiply(worldQuat(l.upperArm)));
    const fore = straighten(l.lowerArm, worldPos(l.hand), out);
    ref.set(l.lowerArm, fore.clone().multiply(worldQuat(l.lowerArm)));
    // The hand points at the knuckle of the middle finger; without fingers it goes with the forearm.
    const knuckle = l.fingers.middle?.[0] ?? l.fingers.index?.[0];
    const palm = knuckle ? straighten(l.hand, worldPos(knuckle), out) : fore;
    ref.set(l.hand, palm.clone().multiply(worldQuat(l.hand)));
    for (const f of FINGERS) for (const b of l.fingers[f] ?? []) ref.set(b, palm.clone().multiply(worldQuat(b)));
    ref.set(l.upperLeg, straighten(l.upperLeg, worldPos(l.lowerLeg), down).multiply(worldQuat(l.upperLeg)));
    ref.set(l.lowerLeg, straighten(l.lowerLeg, worldPos(l.foot), down).multiply(worldQuat(l.lowerLeg)));
    // Feet stay as they are: flat on the ground in both skeletons.
    keep(l.foot); keep(l.toes);
    leg += (worldPos(l.upperLeg).distanceTo(worldPos(l.lowerLeg)) + worldPos(l.lowerLeg).distanceTo(worldPos(l.foot))) / 2;
    ankle += worldPos(l.foot).y / 2;
  }
  return { ref, pelvis: pelvisOf(h), ankle, leg };
}

/** Which bone of the target follows which bone of the source. */
function pairUp(source: Humanoid, target: Humanoid): [THREE.Bone, THREE.Bone][] {
  const pairs: [THREE.Bone, THREE.Bone][] = [[source.hips, target.hips], [source.head, target.head]];
  // Spines differ in how many bones they have: each target bone follows the source bone at the same height along the back.
  const chain = (s: THREE.Bone[], t: THREE.Bone[]): void => {
    if (s.length === 0) return;
    t.forEach((b, i) => pairs.push([s[Math.max(0, Math.round(((i + 1) / t.length) * s.length) - 1)], b]));
  };
  chain(source.spine, target.spine);
  chain(source.neck, target.neck);
  for (const side of ['left', 'right'] as const) {
    const s = source[side], t = target[side];
    for (const part of ['shoulder', 'upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot', 'toes'] as const) {
      const a = s[part], b = t[part];
      if (a && b) pairs.push([a, b]);
    }
    for (const f of FINGERS) (t.fingers[f] ?? []).forEach((b, i) => { const a = s.fingers[f]?.[i]; if (a) pairs.push([a, b]); });
  }
  return pairs;
}

export interface Retargeter {
  /** Makes a copy of a source clip that plays on the target. */
  convert(clip: THREE.AnimationClip): THREE.AnimationClip;
}

/** Sets up the copying of animations from one skeleton to another. Both rigs must have their body parts worked out. */
export function retargeter(source: Rig, target: Rig): Retargeter {
  if (!source.humanoid) throw new FigureError(source.humanoidProblem ?? 'The animations are on a skeleton whose body parts could not be worked out.');
  if (!target.humanoid) throw new FigureError(target.humanoidProblem ?? 'The body parts of the skeleton could not be worked out.');
  const sh = source.humanoid, th = target.humanoid;
  source.rest();
  target.rest();
  const ss = stanceOf(source), ts = stanceOf(target);
  const ratio = ts.leg / ss.leg;

  // For each target bone that follows a source bone: the turn that carries the source's orientation over.
  const follow = new Map<THREE.Bone, { from: THREE.Bone; carry: THREE.Quaternion }>();
  for (const [s, t] of pairUp(sh, th)) follow.set(t, { from: s, carry: ss.ref.get(s)!.clone().invert().multiply(ts.ref.get(t)!) });

  // The target's bones from the hips down, parents before children.
  interface Node { bone: THREE.Bone; parent: number; restLocal: THREE.Quaternion; world: THREE.Quaternion; from?: THREE.Bone; carry?: THREE.Quaternion; values?: number[] }
  const nodes: Node[] = [];
  const add = (bone: THREE.Bone, parent: number): void => {
    const f = follow.get(bone);
    const at = nodes.push({ bone, parent, restLocal: bone.quaternion.clone(), world: new THREE.Quaternion(), from: f?.from, carry: f?.carry, values: f ? [] : undefined }) - 1;
    for (const c of bone.children) if ((c as THREE.Bone).isBone) add(c as THREE.Bone, at);
  };
  add(th.hips, -1);
  // A track finds its bone by name. Where two things in the model share a name, the bone's own id is used instead.
  const uses = new Map<string, number>();
  target.object.traverse((o) => uses.set(o.name, (uses.get(o.name) ?? 0) + 1));
  const address = (b: THREE.Bone): string => (b.name && uses.get(b.name) === 1 ? b.name : b.uuid);
  // Everything above the hips stays still.
  const aboveHips = worldQuat(th.hips.parent!);
  const toHipsParent = th.hips.parent!.matrixWorld.clone().invert();
  const hipsRestWorld = worldQuat(th.hips);
  /** From the hips bone to the pelvis point, in the hips bone's own axes. */
  const hipsToPelvis = ts.pelvis.clone().sub(worldPos(th.hips)).applyQuaternion(hipsRestWorld.clone().invert());

  const mixer = new THREE.AnimationMixer(source.object);
  const q = new THREE.Quaternion(), inv = new THREE.Quaternion(), last = new THREE.Quaternion(), p = new THREE.Vector3(), off = new THREE.Vector3();

  return {
    convert(clip) {
      source.rest();
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      const frames = Math.max(1, Math.ceil(clip.duration * FPS));
      const times: number[] = [], hips: number[] = [];
      for (const n of nodes) if (n.values) n.values.length = 0;
      for (let k = 0; k <= frames; k++) {
        const t = Math.min(clip.duration, k / FPS);
        times.push(t);
        mixer.setTime(t);
        source.object.updateMatrixWorld(true);
        for (const n of nodes) {
          const above = n.parent < 0 ? aboveHips : nodes[n.parent].world;
          if (!n.values) { n.world.copy(above).multiply(n.restLocal); continue; }
          n.world.copy(worldQuat(n.from!, q)).multiply(n.carry!);
          q.copy(inv.copy(above).invert()).multiply(n.world).normalize();
          // The same turn can be written two ways; keep to the one nearest the frame before, or the blend between frames spins the long way round.
          const v = n.values;
          if (v.length >= 4 && last.set(v.at(-4)!, v.at(-3)!, v.at(-2)!, v.at(-1)!).dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
          v.push(q.x, q.y, q.z, q.w);
        }
        // Where the pelvis goes: the source's, scaled by leg length, measured up from the ankles.
        pelvisOf(sh, p);
        p.set(ts.pelvis.x + (p.x - ss.pelvis.x) * ratio, ts.ankle + (p.y - ss.ankle) * ratio, ts.pelvis.z + (p.z - ss.pelvis.z) * ratio);
        p.sub(off.copy(hipsToPelvis).applyQuaternion(nodes[0].world)).applyMatrix4(toHipsParent);
        hips.push(p.x, p.y, p.z);
      }
      action.stop();
      mixer.uncacheAction(clip);
      mixer.uncacheClip(clip);
      source.rest();
      const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack(`${address(th.hips)}.position`, times, hips)];
      for (const n of nodes) if (n.values) tracks.push(new THREE.QuaternionKeyframeTrack(`${address(n.bone)}.quaternion`, times, n.values.slice()));
      return new THREE.AnimationClip(clip.name, clip.duration, tracks);
    },
  };
}
