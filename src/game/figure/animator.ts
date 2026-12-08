// Step 5.2: which animation plays, and how one turns into the next.
//
// On the ground the character is always some mix of standing, walking and
// running, chosen by how fast it is actually moving, with the stride kept in
// time with the ground so the feet do not slide. Leaving the ground switches
// to the jump, then to a held falling pose; touching down plays a landing
// whose depth depends on how hard the fall was. Nothing ever cuts: every
// change is a blend over a fraction of a second.
import * as THREE from 'three/webgpu';
import type { CharacterState } from '../character.ts';

export const STATES = [
  'idle', 'walk', 'run', 'sprint', 'jump', 'fall', 'land', 'enterCar', 'exitCar', 'drive',
  // Fighting (Phase 8).
  'pistolIdle', 'aim', 'aimUp', 'aimDown', 'shoot', 'reload', 'guard', 'jab', 'cross', 'hitChest', 'hitHead', 'die', 'crouch',
] as const;
/** Played through once and held on the last pose, where the rest go round and round. */
const ONCE = new Set<string>(['jump', 'land', 'enterCar', 'exitCar', 'shoot', 'reload', 'guard', 'jab', 'cross', 'hitChest', 'hitHead', 'die']);
export type StateName = (typeof STATES)[number];
/** Played on the body from the waist up only, over whatever the legs are doing. */
const UPPER = ['pistolIdle', 'aim', 'aimUp', 'aimDown', 'shoot', 'reload'] as const;
type UpperName = (typeof UPPER)[number];

export interface Motion {
  clip: THREE.AnimationClip;
  /** For walk, run and sprint: the ground speed the clip is drawn for, m/s. */
  speed?: number;
  /** For walk, run and sprint: where in the clip (0–1) the left foot passes under the body. */
  phase?: number;
}
export type Motions = Partial<Record<StateName, Motion>>;

interface GaitAction { name: StateName; action: THREE.AnimationAction; speed: number; cycle: number; phase: number }
type Mode = 'ground' | 'jump' | 'fall' | 'land' | 'held';

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => { const t = clamp01(v); return t * t * (3 - 2 * t); };

export class Animator {
  readonly mixer: THREE.AnimationMixer;
  /** The clips this was made from. */
  readonly motions: Motions;
  /** What the character is doing, for showing on screen while checking a model. */
  mode: Mode = 'ground';
  private readonly actions = new Map<StateName, THREE.AnimationAction>();
  private readonly gaits: GaitAction[] = [];
  private readonly weight = new Map<THREE.AnimationAction, number>();
  private readonly want = new Map<THREE.AnimationAction, number>();
  private stride = 0;
  private modeTime = 0;
  private airTime = 0;
  private fallSpeed = 0;
  private landStrength = 0;
  private landLength = 0;
  private held: StateName | null = null;
  private heldFade = 0.25;
  /** A clip of its own, played in place of any state (a gesture). */
  private extra: THREE.AnimationAction | null = null;
  private readonly extras = new Map<THREE.AnimationClip, THREE.AnimationAction>();
  /** Pistol in hand (the arms carry it while the legs stand, walk or run). */
  armed = false;
  /** Pistol raised to the eye. */
  aiming = false;
  /** How high the pistol points: -1 straight down, 0 level, 1 straight up. */
  pitch = 0;
  private readonly upper = new Map<UpperName, THREE.AnimationAction>();
  private armedNow = 0;
  private aimNow = 0;
  private shotLeft = 0;
  private reloadLeft = 0;
  private reloadLength = 0;

  /** `upperBones` names the bones from the waist up; without it the pistol motions cannot be laid over walking. */
  constructor(root: THREE.Object3D, motions: Motions, upperBones?: Set<string>) {
    this.mixer = new THREE.AnimationMixer(root);
    this.motions = motions;
    if (upperBones) for (const name of UPPER) {
      const m = motions[name];
      if (!m) continue;
      const tracks = m.clip.tracks.filter((t) => upperBones.has(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
      if (tracks.length === 0) continue;
      const action = this.mixer.clipAction(new THREE.AnimationClip(`${m.clip.name} (arms)`, m.clip.duration, tracks));
      if (ONCE.has(name)) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
      action.play();
      action.setEffectiveWeight(0);
      this.upper.set(name, action);
    }
    for (const name of STATES) {
      const m = motions[name];
      if (!m) continue;
      const action = this.mixer.clipAction(m.clip);
      if (ONCE.has(name)) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
      action.play();
      action.setEffectiveWeight(0);
      this.actions.set(name, action);
      this.weight.set(action, 0);
      if ((name === 'walk' || name === 'run' || name === 'sprint') && m.speed && m.speed > 0.05 && m.clip.duration > 0) {
        // The animator sets the time of these itself, to keep the gaits in step.
        action.timeScale = 0;
        this.gaits.push({ name, action, speed: m.speed, cycle: m.clip.duration, phase: m.phase ?? 0 });
      }
    }
    this.gaits.sort((a, b) => a.speed - b.speed);
    const first = this.actions.get('idle') ?? this.gaits[0]?.action ?? [...this.actions.values()][0];
    if (first) this.weight.set(first, 1);
    this.apply();
  }

  has(name: StateName): boolean {
    return this.actions.has(name);
  }

  /** How long a state's clip lasts, in seconds; 0 when the character has no clip for it. */
  length(name: StateName): number {
    return this.actions.get(name)?.getClip().duration ?? 0;
  }

  /**
   * Takes the character out of the hands of walking and jumping and plays
   * one state (sitting down into a car, driving) until released with null.
   */
  hold(name: StateName | null, fade = 0.25): void {
    if (name && !this.actions.has(name)) return;
    this.held = name;
    this.heldFade = Math.max(0.01, fade);
    if (name) {
      this.actions.get(name)!.reset().play();
      this.enter('held');
    } else if (this.mode === 'held' && !this.extra) this.enter('ground');
  }

  /**
   * Plays a clip that belongs to no state (a gesture), over everything else, until play(null). A clip played once
   * stays on its last pose. Afterwards the character is back in whatever state it was held in, or on its feet.
   */
  play(clip: THREE.AnimationClip | null, loop = true, fade = 0.3): void {
    this.heldFade = Math.max(0.01, fade);
    if (!clip) {
      this.extra = null;
      if (this.mode === 'held' && !this.held) this.enter('ground');
      return;
    }
    let action = this.extras.get(clip);
    if (!action) {
      action = this.mixer.clipAction(clip);
      action.play();
      action.setEffectiveWeight(0);
      this.extras.set(clip, action);
      this.weight.set(action, 0);
    }
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.reset().play();
    this.extra = action;
    this.enter('held');
  }

  /** Whether a clip played once with play() has reached its end. */
  get playedOut(): boolean {
    const a = this.extra;
    return !!a && a.loop === THREE.LoopOnce && a.time >= a.getClip().duration - 1e-3;
  }

  /** Whether the pistol motions can be played over walking. */
  get canArm(): boolean {
    return this.upper.has('aim') || this.upper.has('pistolIdle');
  }

  /** The kick of a shot. */
  fire(): void {
    const a = this.upper.get('shoot');
    if (!a) return;
    a.reset().play();
    this.shotLeft = Math.min(0.3, a.getClip().duration);
  }

  /** Plays the reload; returns how long it takes, in seconds. */
  reload(): number {
    const a = this.upper.get('reload');
    if (!a) return 1.2;
    a.reset().play();
    this.reloadLength = this.reloadLeft = a.getClip().duration;
    return this.reloadLength;
  }

  update(dt: number, s: CharacterState): void {
    this.modeTime += dt;
    if (s.grounded) this.airTime = 0;
    else { this.airTime += dt; this.fallSpeed = Math.max(0, -s.verticalSpeed); }
    const jump = this.actions.get('jump'), fall = this.actions.get('fall'), land = this.actions.get('land');

    if (this.mode === 'ground' || this.mode === 'land') {
      if (!s.grounded) {
        // A jump leaves the ground going up. Walking off a kerb does not count until the drop has lasted a moment.
        if (s.verticalSpeed > 1.5 && (jump || fall)) {
          if (jump) { jump.reset().play(); this.enter('jump'); } else this.enter('fall');
        } else if (this.airTime > 0.18 && (fall || jump)) {
          if (fall) this.enter('fall');
          else { jump!.reset().play(); jump!.time = jump!.getClip().duration; this.enter('jump'); }
        }
      } else if (this.mode === 'land' && this.modeTime >= this.landLength) this.enter('ground');
    } else if (this.mode === 'jump' || this.mode === 'fall') {
      if (s.grounded && this.modeTime > 0.08) {
        const long = this.modeTime > 0.3 || this.mode === 'fall';
        if (land && long) {
          this.landStrength = Math.min(1, Math.max(0.3, this.fallSpeed / 11));
          land.reset().play();
          land.timeScale = 1.3;
          // Running on, the landing is brushed off quickly.
          this.landLength = Math.min(land.getClip().duration / 1.3, s.speed > 1 ? 0.3 : 0.75);
          this.enter('land');
        } else this.enter('ground');
      } else if (this.mode === 'jump' && fall && jump && (jump.time >= jump.getClip().duration - 0.05 || this.modeTime > 0.6)) this.enter('fall');
    }

    // How much of each action is wanted.
    this.want.clear();
    let rate = 12;
    if (this.mode === 'held' && (this.extra || this.held)) {
      this.want.set(this.extra ?? this.actions.get(this.held!)!, 1);
      rate = 3 / this.heldFade;
    } else if (this.mode === 'jump') {
      this.want.set(jump!, 1);
      rate = 18;
    } else if (this.mode === 'fall') {
      this.want.set(fall!, 1);
      rate = 9;
    } else {
      let share = 1;
      if (this.mode === 'land') {
        // Full at the moment of landing, then let go.
        const k = this.landStrength * (1 - smooth((this.modeTime / this.landLength - 0.35) / 0.65));
        this.want.set(land!, k);
        share = 1 - k;
        rate = 22;
      }
      this.ground(dt, s.speed, share);
    }

    const k = 1 - Math.exp(-rate * dt);
    for (const [action, w] of this.weight) this.weight.set(action, w + ((this.want.get(action) ?? 0) - w) * k);
    this.apply();
    this.arms(dt);
    this.mixer.update(dt);
  }

  /** The pistol: how much of the body above the waist each of its motions gets. */
  private arms(dt: number): void {
    if (this.upper.size === 0) return;
    const on = this.mode !== 'held';
    this.armedNow += ((this.armed && on ? 1 : 0) - this.armedNow) * Math.min(1, 10 * dt);
    this.aimNow += ((this.aiming && on ? 1 : 0) - this.aimNow) * Math.min(1, 14 * dt);
    this.shotLeft = Math.max(0, this.shotLeft - dt);
    this.reloadLeft = Math.max(0, this.reloadLeft - dt);
    const share = new Map<UpperName, number>();
    let left = 1;
    const give = (name: UpperName, part: number): void => {
      if (!this.upper.has(name) || part <= 0) return;
      share.set(name, (share.get(name) ?? 0) + left * part);
      left *= 1 - part;
    };
    if (this.reloadLeft > 0) give('reload', smooth((this.reloadLength - this.reloadLeft) / 0.15) * smooth(this.reloadLeft / 0.2));
    // The shot clip is drawn for a level pistol: pointing high or low it gets less, or the arms would jump level.
    if (this.shotLeft > 0) give('shoot', smooth(this.shotLeft / 0.12) * (1 - 0.7 * Math.abs(this.pitch)));
    const rest = left, up = Math.max(0, this.pitch), down = Math.max(0, -this.pitch);
    const tilt = (name: UpperName, part: number): void => {
      if (part <= 0) return;
      const to = this.upper.has(name) ? name : 'aim';
      if (this.upper.has(to)) share.set(to, (share.get(to) ?? 0) + rest * this.aimNow * part);
    };
    if (this.upper.has('aim')) {
      tilt('aimUp', up);
      tilt('aimDown', down);
      tilt('aim', 1 - up - down);
      left = rest * (1 - this.aimNow);
    }
    if (this.upper.has('pistolIdle')) share.set('pistolIdle', left);
    // The mixer shares each bone out by weight. For the arms to take nearly all of theirs, they outweigh the rest.
    const all = 0.97 * this.armedNow, scale = all < 1e-3 ? 0 : all / (1 - all);
    for (const [name, action] of this.upper) action.setEffectiveWeight(scale * (share.get(name) ?? 0));
  }

  /** In words, what is playing: "walk 70% + run 30%". */
  describe(): string {
    const parts: string[] = [];
    for (const [name, action] of this.actions) {
      const w = this.weight.get(action)!;
      if (w > 0.02) parts.push(`${name} ${Math.round(w * 100)}%`);
    }
    for (const [clip, action] of this.extras) {
      const w = this.weight.get(action)!;
      if (w > 0.02) parts.push(`${clip.name} ${Math.round(w * 100)}%`);
    }
    return parts.join(' + ');
  }

  private enter(mode: Mode): void {
    this.mode = mode;
    this.modeTime = 0;
  }

  /** Standing, walking and running, mixed by speed. `share` is how much of the whole they get. */
  private ground(dt: number, speed: number, share: number): void {
    const idle = this.actions.get('idle'), g = this.gaits;
    if (g.length === 0) {
      if (idle) this.want.set(idle, share);
      return;
    }
    // Standing gives way to walking by half walking pace.
    const moving = idle ? clamp01(speed / (g[0].speed * 0.5)) : 1;
    if (idle) this.want.set(idle, share * (1 - moving));
    // Each gait covers the speeds near its own by stepping faster or slower; between two gaits they are mixed.
    let i = 0, mix = 0;
    for (; i < g.length - 1; i++) {
      let lo = g[i].speed * 1.5, hi = g[i + 1].speed * 0.8;
      if (lo >= hi) { lo = g[i].speed; hi = g[i + 1].speed; }
      if (speed <= lo) break;
      if (speed < hi) { mix = smooth((speed - lo) / (hi - lo)); break; }
    }
    const a = g[Math.min(i, g.length - 1)], b = mix > 0 ? g[i + 1] : null;
    const steps = (x: GaitAction): number => Math.min(1.7, Math.max(0.6, speed / x.speed)) / x.cycle;
    this.stride = (this.stride + dt * (b ? steps(a) * (1 - mix) + steps(b) * mix : steps(a))) % 1;
    this.want.set(a.action, (this.want.get(a.action) ?? 0) + share * moving * (1 - mix));
    if (b) this.want.set(b.action, share * moving * mix);
    for (const x of g) x.action.time = ((this.stride + x.phase) % 1) * x.cycle;
  }

  private apply(): void {
    for (const [action, w] of this.weight) action.setEffectiveWeight(w < 1e-4 ? 0 : w);
  }
}
