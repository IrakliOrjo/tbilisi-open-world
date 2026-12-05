// Step 5.2, the measuring half: what the animator needs to know about each
// clip before it can blend them. How fast is this walk meant to move over the
// ground? When does the left foot come down? Where in this jump do the feet
// leave the ground? All of it is read off the clip by playing it on the
// skeleton and watching the hips and the ankles.
import * as THREE from 'three/webgpu';
import type { Rig } from './rig.ts';

const RATE = 60;

/** Where the pelvis and the ankles are through a clip, in metres, with the model facing -z. */
export interface Trace {
  times: number[];
  pelvis: THREE.Vector3[];
  left: THREE.Vector3[];
  right: THREE.Vector3[];
}

export interface Watcher {
  watch(clip: THREE.AnimationClip): Trace;
  /** Height of the pelvis and of the ankles when standing in the starting pose. */
  readonly standing: { pelvis: number; ankle: number };
}

const at = (o: THREE.Object3D): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);

/** Needs the body parts of the rig to be known. */
export function watcher(rig: Rig): Watcher {
  const h = rig.humanoid!;
  const mixer = new THREE.AnimationMixer(rig.object);
  const pelvis = (): THREE.Vector3 => at(h.left.upperLeg).add(at(h.right.upperLeg)).multiplyScalar(0.5);
  rig.rest();
  const standing = { pelvis: pelvis().y, ankle: (at(h.left.foot).y + at(h.right.foot).y) / 2 };
  return {
    standing,
    watch(clip) {
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      const trace: Trace = { times: [], pelvis: [], left: [], right: [] };
      const n = Math.max(2, Math.ceil(clip.duration * RATE));
      for (let k = 0; k <= n; k++) {
        const t = (clip.duration * k) / n;
        mixer.setTime(t);
        rig.object.updateMatrixWorld(true);
        trace.times.push(t);
        trace.pelvis.push(pelvis());
        trace.left.push(at(h.left.foot));
        trace.right.push(at(h.right.foot));
      }
      action.stop();
      mixer.uncacheAction(clip);
      mixer.uncacheClip(clip);
      rig.rest();
      return trace;
    },
  };
}

/**
 * Some walks and runs travel: the hips move forward through the clip and
 * snap back when it repeats. The game moves the character itself, so the
 * travel is taken out and the clip walks on the spot. Returns the speed the
 * clip travelled at, or null if it was on the spot already.
 */
export function walkOnTheSpot(clip: THREE.AnimationClip, rig: Rig, trace: Trace): number | null {
  const first = trace.pelvis[0], last = trace.pelvis.at(-1)!;
  const travelled = Math.hypot(last.x - first.x, last.z - first.z);
  if (travelled < 0.25 || clip.duration <= 0) return null;
  // The travel may sit on the hips or on a bone above them.
  for (let b: THREE.Object3D | null = rig.humanoid!.hips; b && b !== rig.object; b = b.parent) {
    const track = clip.tracks.find((t) => t.name === `${b!.name}.position` || t.name === `${b!.uuid}.position`);
    if (!track) continue;
    const v = track.values, n = track.times.length, end = track.times[n - 1] || 1;
    const d = [v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 1] - v[1], v[(n - 1) * 3 + 2] - v[2]];
    for (let k = 0; k < n; k++) for (let a = 0; a < 3; a++) v[k * 3 + a] -= (track.times[k] / end) * d[a];
  }
  return travelled / clip.duration;
}

export interface Gait {
  /** Ground speed the clip is drawn for, m/s: the speed at which the feet do not slide. */
  speed: number;
  /** Where in the clip (0–1) the left foot passes under the body on its way back. Lines different gaits up with each other. */
  phase: number;
}

/** Reads the ground speed and the footfall timing off a walk or run that stays on the spot. */
export function measureGait(trace: Trace): Gait {
  const n = trace.times.length;
  let lo = Infinity, hi = -Infinity;
  for (const foot of [trace.left, trace.right]) for (const p of foot) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
  // A foot on the ground is carried backwards (towards +z) at the speed the body would be moving forwards.
  const planted = lo + (hi - lo) * 0.25;
  const speeds: number[] = [];
  for (const foot of [trace.left, trace.right]) {
    for (let k = 1; k < n; k++) {
      const dt = trace.times[k] - trace.times[k - 1], dz = foot[k].z - foot[k - 1].z;
      if (dt > 0 && dz > 0 && foot[k].y < planted && foot[k - 1].y < planted) speeds.push(dz / dt);
    }
  }
  speeds.sort((a, b) => a - b);
  const speed = speeds.length ? speeds[Math.floor(speeds.length * 0.6)] : 0;
  // The left foot passing under the pelvis while low.
  let phase = 0, lowest = Infinity;
  for (let k = 1; k < n; k++) {
    const a = trace.left[k - 1].z - trace.pelvis[k - 1].z, b = trace.left[k].z - trace.pelvis[k].z;
    if (a < 0 && b >= 0 && trace.left[k].y < lowest) {
      lowest = trace.left[k].y;
      phase = (k - 1 + a / (a - b)) / (n - 1);
    }
  }
  return { speed, phase };
}

export interface Leap {
  /** When both feet have left the ground, or null if they never do. */
  takeoff: number | null;
  /** When a foot is back on it, or null if the clip ends in the air. */
  landing: number | null;
  /** When the body is highest, between the two. */
  top: number | null;
  /** How far the pelvis rises above standing height, metres. */
  rise: number;
}

/** Finds the parts of a jump. */
export function measureLeap(trace: Trace, standing: Watcher['standing']): Leap {
  const n = trace.times.length;
  const off = (k: number): boolean => trace.left[k].y > standing.ankle + 0.05 && trace.right[k].y > standing.ankle + 0.05;
  let a = -1, b = -1;
  for (let k = 0; k < n && a < 0; k++) if (off(k) && (k + 1 >= n || off(k + 1))) a = k;
  if (a < 0) return { takeoff: null, landing: null, top: null, rise: 0 };
  for (let k = a + 1; k < n && b < 0; k++) if (!off(k) && (k + 1 >= n || !off(k + 1))) b = k;
  let top = a, rise = 0;
  for (let k = a; k < (b < 0 ? n : b); k++) {
    const r = trace.pelvis[k].y - standing.pelvis;
    if (r > rise) { rise = r; top = k; }
  }
  return { takeoff: trace.times[a], landing: b < 0 ? null : trace.times[b], top: rise > 0.1 ? trace.times[top] : null, rise };
}

/**
 * Takes the rise out of a jump. The game lifts the character itself; a clip
 * that also lifts the hips would make every jump twice as high.
 */
export function keepLevel(clip: THREE.AnimationClip, rig: Rig, trace: Trace, standing: Watcher['standing']): void {
  const hips = rig.humanoid!.hips;
  const track = clip.tracks.find((t) => t.name === `${hips.name}.position` || t.name === `${hips.uuid}.position`);
  if (!track || !hips.parent) return;
  // One metre up in the world, in the units and axes the hips bone is moved in.
  const up = new THREE.Vector3(0, 1, 0).transformDirection(hips.parent.matrixWorld.clone().invert());
  const perMetre = 1 / new THREE.Vector3().setFromMatrixScale(hips.parent.matrixWorld).y;
  const v = track.values;
  for (let k = 0; k < track.times.length; k++) {
    // The trace is evenly spaced: read the pelvis height at this key's time.
    const f = Math.min(trace.times.length - 1, Math.max(0, (track.times[k] / (clip.duration || 1)) * (trace.times.length - 1)));
    const i = Math.floor(f), j = Math.min(trace.times.length - 1, i + 1);
    const y = trace.pelvis[i].y + (trace.pelvis[j].y - trace.pelvis[i].y) * (f - i);
    const excess = Math.max(0, y - standing.pelvis) * perMetre;
    v[k * 3] -= up.x * excess; v[k * 3 + 1] -= up.y * excess; v[k * 3 + 2] -= up.z * excess;
  }
}

/** The stretch of a clip between two times, as a clip of its own starting at zero. */
export function cut(clip: THREE.AnimationClip, name: string, from: number, to: number): THREE.AnimationClip {
  const out = THREE.AnimationUtils.subclip(clip, name, Math.round(from * RATE), Math.max(Math.round(from * RATE) + 2, Math.round(to * RATE) + 1), RATE);
  out.resetDuration();
  return out;
}

/** One moment of a clip, held still. */
export function freeze(clip: THREE.AnimationClip, name: string, time: number): THREE.AnimationClip {
  const tracks = clip.tracks.map((track) => {
    const value = Array.from((track as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant().evaluate(time) as ArrayLike<number>);
    const Track = track.constructor as new (name: string, times: number[], values: number[]) => THREE.KeyframeTrack;
    return new Track(track.name, [0, 1], [...value, ...value]);
  });
  return new THREE.AnimationClip(name, 1, tracks);
}
