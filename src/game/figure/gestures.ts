// Step 15.4: gestures. One set of actions (talking with the hands, a shrug, a wave, sitting, a phone at
// the ear …) is shared by every character: public/gestures/gestures.glb holds one skeleton and every
// action, put there by `npm run add:gestures`. The first time a character plays an action it is fitted
// to that character's own skeleton (retarget.ts) and kept. A nod and a shake of the head are not
// actions at all: the head is turned here, over whatever else is playing.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Figure } from './load.ts';
import { buildRig } from './rig.ts';
import type { Rig } from './rig.ts';
import { retargeter } from './retarget.ts';
import type { Retargeter } from './retarget.ts';

export const GESTURES = '/gestures';

export interface GestureInfo {
  id: string;
  /** As Meshy calls it. */
  name: string;
  seconds: number;
  /** Goes round and round, where the rest play once. */
  loop: boolean;
}

export interface GestureSet {
  list: GestureInfo[];
  credit: string;
  rig: Rig;
  clips: Map<string, THREE.AnimationClip>;
}

let set: Promise<GestureSet> | null = null;

/** The shared set, loaded once. With no set in public/gestures it is empty and nothing plays. */
export function gestureSet(): Promise<GestureSet> {
  set ??= (async (): Promise<GestureSet> => {
    const res = await fetch(`${GESTURES}/gestures.json`);
    if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) throw new Error('no set');
    const file = (await res.json()) as { credit?: string; gestures: GestureInfo[] };
    const g = await new GLTFLoader().loadAsync(`${GESTURES}/gestures.glb`);
    const rig = buildRig(g.scene);
    const clips = new Map(g.animations.map((c) => [c.name, c]));
    return { list: file.gestures.filter((x) => clips.has(x.id)), credit: file.credit ?? '', rig, clips };
  })().catch((e) => {
    if (!(e instanceof Error && e.message === 'no set')) console.warn('The gestures could not be loaded.', e);
    return { list: [], credit: '', rig: null as unknown as Rig, clips: new Map() };
  });
  return set;
}

export interface PlayOptions {
  /** Round and round, or once: left out, as the set says. */
  loop?: boolean;
  /** Played once, stay in its last pose (hands up, say) where otherwise they go back to standing. */
  stay?: boolean;
  /** Seconds to blend in. */
  fade?: number;
  /** Cut short after this many seconds (one wave out of a clip that waves several times). */
  seconds?: number;
}

const NOD = { hz: 2.1, angle: 0.2 }, SHAKE = { hz: 1.9, angle: 0.34 };

/** Plays gestures on one character. Call update() each frame after the figure's own. */
export class Gesturer {
  /** What is playing, or null. */
  playing: string | null = null;
  /** Why the last gesture asked for could not be played, for the check page. */
  problem: string | null = null;
  private fit: Retargeter | null = null;
  private readonly fitted = new Map<string, THREE.AnimationClip>();
  private stay = false;
  /** Seconds left of a gesture that is cut short; 0 when it plays to its end. */
  private cut = 0;
  /** They are speaking: the head moves a little, as a talking head does. */
  talking = false;
  private talk = 0;
  private talkT = Math.random() * 20;
  private head: { kind: 'nod' | 'shake'; t: number; length: number } | null = null;
  private readonly lastIn = new THREE.Quaternion();
  private readonly lastOut = new THREE.Quaternion(0, 0, 0, 0);
  private readonly q = new THREE.Quaternion();
  private readonly w = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();

  readonly figure: Figure;
  readonly set: GestureSet;

  constructor(figure: Figure, set: GestureSet) {
    this.figure = figure;
    this.set = set;
  }

  static async for(figure: Figure): Promise<Gesturer> {
    return new Gesturer(figure, await gestureSet());
  }

  /** A gesture's clip, fitted to this character; null when there is none of that name or it cannot be fitted. */
  clip(id: string): THREE.AnimationClip | null {
    const have = this.fitted.get(id);
    if (have) return have;
    const source = this.set.clips.get(id);
    if (!source) { this.problem = `There is no gesture "${id}".`; return null; }
    try {
      if (!this.fit) {
        // The two skeletons are compared standing at the origin, facing the way a model faces: the character is
        // lifted out of wherever the game has put it for the moment of measuring.
        const o = this.figure.object, parent = o.parent, at = o.position.clone(), turn = o.quaternion.clone(), size = o.scale.clone();
        parent?.remove(o);
        o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
        o.updateMatrixWorld(true);
        try {
          this.fit = retargeter(this.set.rig, this.figure.rig);
        } finally {
          o.position.copy(at); o.quaternion.copy(turn); o.scale.copy(size);
          parent?.add(o);
          o.updateMatrixWorld(true);
        }
      }
      const clip = this.fit.convert(source);
      this.fitted.set(id, clip);
      return clip;
    } catch (e) {
      this.problem = e instanceof Error ? e.message : String(e);
      return null;
    }
  }

  /** Starts a gesture. Returns how long it lasts, in seconds; 0 when it cannot be played. */
  play(id: string, options: PlayOptions = {}): number {
    const clip = this.clip(id);
    if (!clip) return 0;
    const loop = options.loop ?? this.set.list.find((g) => g.id === id)?.loop ?? false;
    this.figure.animator.play(clip, loop, options.fade ?? 0.3);
    this.playing = id;
    this.stay = loop || !!options.stay;
    this.cut = options.seconds && options.seconds < clip.duration ? options.seconds : 0;
    return this.cut || clip.duration;
  }

  /** Back to standing (or to whatever they were held in: sitting, driving). */
  stop(fade = 0.35): void {
    if (!this.playing) return;
    this.figure.animator.play(null, true, fade);
    this.playing = null;
    this.cut = 0;
  }

  /** Nods: `times` dips of the head. */
  nod(times = 2): void {
    this.head = { kind: 'nod', t: 0, length: times / NOD.hz };
  }

  /** Shakes the head: `times` there and back. */
  shake(times = 2): void {
    this.head = { kind: 'shake', t: 0, length: times / SHAKE.hz };
  }

  get nodding(): boolean {
    return this.head !== null;
  }

  update(dt: number): void {
    if (this.playing && !this.stay && this.figure.animator.playedOut) this.stop();
    if (this.playing && this.cut > 0 && (this.cut -= dt) <= 0) this.stop(0.5);
    const bone = this.figure.rig.humanoid?.head;
    if (!bone) { this.head = null; return; }
    let m = this.head;
    if (m && (m.t += dt) >= m.length) m = this.head = null;
    // Talking comes and goes over a quarter of a second.
    this.talk = Math.min(1, Math.max(0, this.talk + (this.talking ? dt : -dt) / 0.25));
    if (!m && this.talk <= 0) return;
    // If nothing has moved the head since the last frame, what was added then is taken off first.
    if (Math.abs(bone.quaternion.dot(this.lastOut)) > 0.9999999) bone.quaternion.copy(this.lastIn);
    this.lastIn.copy(bone.quaternion);
    // Down (a nod dips forward from level and comes back) and to the side (a shake goes both ways).
    let down = 0, side = 0;
    if (m) {
      const swell = Math.sin(Math.PI * (m.t / m.length)) ** 0.6;
      if (m.kind === 'nod') down = NOD.angle * swell * (0.5 - 0.5 * Math.cos(2 * Math.PI * NOD.hz * m.t));
      else side = SHAKE.angle * swell * Math.sin(2 * Math.PI * SHAKE.hz * m.t);
    }
    if (this.talk > 0) {
      // Small, uneven: two slow waves each way, never quite repeating.
      const t = (this.talkT += dt), k = this.talk * this.talk * (3 - 2 * this.talk);
      down += k * (0.045 * Math.sin(2 * Math.PI * 0.85 * t) + 0.03 * Math.sin(2 * Math.PI * 2.1 * t + 1.3) + 0.02);
      side += k * (0.05 * Math.sin(2 * Math.PI * 0.47 * t + 2) + 0.02 * Math.sin(2 * Math.PI * 1.55 * t));
    }
    // Turned in the world (about the figure's own side-to-side or upright line), whatever the bone's axes are.
    const o = this.figure.object;
    bone.updateWorldMatrix(true, false);
    for (const [x, y, angle] of [[1, 0, -down], [0, 1, side]] as const) {
      if (!angle) continue;
      this.axis.set(x, y, 0).applyQuaternion(o.getWorldQuaternion(this.w));
      bone.getWorldQuaternion(this.w);
      // (The figure faces -z: turning about +x by a negative angle tips the face down.)
      this.q.setFromAxisAngle(this.axis, angle);
      bone.quaternion.multiply(this.w.clone().invert()).multiply(this.q).multiply(this.w).normalize();
      bone.updateWorldMatrix(false, false);
    }
    this.lastOut.copy(bone.quaternion);
  }
}
