// Putting a hand somewhere: the two bones of an arm are turned so the hand comes to a point in the world, over
// whatever the body is playing (a walk), with the elbow kept towards a side. For hands that hold a thing carried
// (a chair): call it each frame after the figure's own update.
import * as THREE from 'three/webgpu';
import type { Limbs } from './humanoid.ts';

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
const ab = new THREE.Vector3(), ac = new THREE.Vector3(), at = new THREE.Vector3(), cb = new THREE.Vector3();
const axis0 = new THREE.Vector3(), axis1 = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3();
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), q = new THREE.Quaternion(), r = new THREE.Quaternion();

const angle = (x: THREE.Vector3, y: THREE.Vector3): number => Math.acos(Math.min(1, Math.max(-1, x.dot(y) / (x.length() * y.length() || 1))));

/** Turns a bone about a line of the world through its own joint. */
function turn(bone: THREE.Object3D, about: THREE.Vector3, by: number): void {
  if (Math.abs(by) < 1e-5) return;
  bone.getWorldQuaternion(q);
  // (The line as the bone sees it: turned so, the bone turns about the line in the world.)
  v.copy(about).applyQuaternion(q.invert()).normalize();
  bone.quaternion.multiply(r.setFromAxisAngle(v, by));
  bone.updateWorldMatrix(false, true);
}

/**
 * Brings the hand of an arm to `target` (the world), as near as the arm is long, bending at the elbow; the elbow is
 * swung towards `elbow`, a direction of the world (down and out, for arms that carry).
 */
export function reach(limb: Limbs, target: THREE.Vector3, elbow: THREE.Vector3): void {
  const upper = limb.upperArm, lower = limb.lowerArm, hand = limb.hand;
  upper.updateWorldMatrix(true, true);
  a.setFromMatrixPosition(upper.matrixWorld);
  b.setFromMatrixPosition(lower.matrixWorld);
  c.setFromMatrixPosition(hand.matrixWorld);
  const lab = a.distanceTo(b), lcb = b.distanceTo(c);
  at.subVectors(target, a);
  const lat = Math.min(Math.max(at.length(), Math.abs(lab - lcb) + 0.01), lab + lcb - 0.005);
  ab.subVectors(b, a); ac.subVectors(c, a); cb.subVectors(b, c);
  // The angles at the shoulder and the elbow as they are, and as a triangle with the third side `lat` long has them.
  const shoulderNow = angle(ac, ab), elbowNow = angle(v.subVectors(a, b), w.subVectors(c, b));
  const shoulderThen = Math.acos(Math.min(1, Math.max(-1, (lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat))));
  const elbowThen = Math.acos(Math.min(1, Math.max(-1, (lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb))));
  // The line the arm bends about: across the arm as it is bent now (an arm quite straight bends towards the elbow's side).
  axis0.crossVectors(ac, ab);
  if (axis0.lengthSq() < 1e-8) axis0.crossVectors(ac, elbow);
  axis0.normalize();
  upper.getWorldQuaternion(qa);
  lower.getWorldQuaternion(qb);
  turn(upper, axis0, shoulderThen - shoulderNow);
  turn(lower, axis0, elbowThen - elbowNow);
  // Then the whole arm is swung so the hand lies towards the target.
  c.setFromMatrixPosition(hand.matrixWorld);
  ac.subVectors(c, a);
  axis1.crossVectors(ac, at);
  if (axis1.lengthSq() > 1e-10) turn(upper, axis1.normalize(), angle(ac, at));
  // And about the line from shoulder to hand, so the elbow points the way asked.
  b.setFromMatrixPosition(lower.matrixWorld);
  c.setFromMatrixPosition(hand.matrixWorld);
  ac.subVectors(c, a).normalize();
  v.subVectors(b, a); v.addScaledVector(ac, -v.dot(ac));
  w.copy(elbow); w.addScaledVector(ac, -w.dot(ac));
  if (v.lengthSq() > 1e-8 && w.lengthSq() > 1e-8) {
    const swing = Math.atan2(axis0.crossVectors(v, w).dot(ac), v.dot(w));
    turn(upper, ac, swing);
  }
}
