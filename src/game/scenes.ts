// Step 15.5: scenes. While one plays the picture is letterboxed, the player's keys do nothing, the camera is
// placed by the scene's shots (cut to, or moved over a few seconds), and the people in it — the player among
// them — walk to their marks, turn to each other and gesture as the scene's beats say (missions/steps.ts plays
// the beats). Enter skips to the end, or to the next question if one is still to be asked.
import * as THREE from 'three/webgpu';
import type { Character, MoveInput } from './character.ts';
import type { Gesturer, PlayOptions } from './figure/gestures.ts';
import type { Performer, ShotSpec, Subject } from './missions/types.ts';

export interface Standing { x: number; y: number; z: number; facing: number }

const smooth = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };

export class Scenes {
  active = false;
  /** Enter was pressed: the beats are being run through to the end. */
  skipping = false;
  /** A question is up: the wait for the answer is not counted in the scene's length. */
  asking = false;
  /** How long the scene has run (or the last one ran), seconds. */
  seconds = 0;
  /** Where somebody is: set by the game. */
  where: (who: Subject) => Standing | null = () => null;
  onSkip: (() => void) | null = null;
  onBegin: (() => void) | null = null;
  onEnd: (() => void) | null = null;
  /** How each scene went, for the checks. */
  readonly log: string[] = [];
  private id = '';
  private skipped = false;
  private shotNow: { spec: ShotSpec; t: number; heading: number } | null = null;
  private fov = 0;
  private readonly at = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly bars: HTMLElement;

  constructor(root: HTMLElement) {
    this.bars = Object.assign(document.createElement('div'), { id: 'bars' });
    this.bars.append(document.createElement('i'), Object.assign(document.createElement('i'), { textContent: 'Enter  skip' }));
    root.append(this.bars);
  }

  begin(id: string): void {
    if (this.active) return;
    this.active = true;
    this.skipping = this.skipped = false;
    this.seconds = 0;
    this.id = id;
    this.shotNow = null;
    document.body.classList.add('scene');
    if (document.pointerLockElement) document.exitPointerLock();
    this.onBegin?.();
  }

  end(): void {
    if (!this.active) return;
    this.active = this.skipping = false;
    this.shotNow = null;
    document.body.classList.remove('scene');
    this.log.push(`${this.id}: ${this.seconds.toFixed(1)} s${this.skipped ? ', skipped' : ''}`);
    this.onEnd?.();
  }

  /** Cuts to a shot. */
  shot(spec: ShotSpec): void {
    const about = this.where(spec.about ?? spec.look);
    this.shotNow = { spec, t: 0, heading: about?.facing ?? 0 };
  }

  skip(): void {
    if (!this.active || this.skipping) return;
    this.skipping = this.skipped = true;
    this.onSkip?.();
  }

  /** A key pressed during a scene. True when the scene used it (it takes them all). */
  key(e: KeyboardEvent): boolean {
    if (!this.active) return false;
    if (e.code === 'Enter' && !e.repeat) this.skip();
    return true;
  }

  /** Each frame. Places the camera when a shot is up; false when the game's own camera should go on. */
  update(dt: number, camera: THREE.PerspectiveCamera): boolean {
    if (!this.active) {
      if (this.fov) { camera.fov = this.fov; camera.updateProjectionMatrix(); this.fov = 0; }
      return false;
    }
    if (!this.asking) this.seconds += dt;
    const s = this.shotNow;
    if (!s) return false;
    s.t += dt;
    const spec = s.spec, look = this.where(spec.look), about = this.where(spec.about ?? spec.look);
    if (!look || !about) return false;
    const k = spec.to && spec.seconds ? smooth(s.t / spec.seconds) : 0;
    const mix = (a: number | undefined, b: number | undefined, usual: number): number => { const from = a ?? usual; return from + ((b ?? from) - from) * k; };
    const front = mix(spec.front, spec.to?.front, 2.5), side = mix(spec.side, spec.to?.side, 0), up = mix(spec.up, spec.to?.up, 1.55);
    const sin = Math.sin(s.heading), cos = Math.cos(s.heading);
    // (Map metres: ahead of a heading is (sin, cos), to its right (cos, -sin). The game's z is south.)
    this.at.set(about.x + sin * front + cos * side, about.z + up, -(about.y + cos * front - sin * side));
    this.to.set(look.x, look.z + (spec.height ?? 1.4), -look.y);
    camera.position.copy(this.at);
    camera.lookAt(this.to);
    const fov = spec.fov ?? 38;
    if (!this.fov) this.fov = camera.fov;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    return true;
  }
}

const WALK_REACH = 0.3;

/** The player as one of a scene's people: walks to a mark, turns to someone, gestures. */
export class Hero implements Performer {
  /** The player's gestures, once the set has loaded (none for the built-in figure). */
  gesturer: Gesturer | null = null;
  private goal: { x: number; y: number; run: boolean; then: (() => void) | null; from: number; best: number; since: number } | null = null;
  private look: (() => { x: number; y: number } | null) | null = null;
  /** The others on foot (the cast), to step round on the way to a mark: set by the game. */
  others: (() => Iterable<{ id: string; x: number; y: number }>) | null = null;
  private readonly character: Character;
  private readonly put: (x: number, y: number, heading: number) => void;

  /** `put` stands the player somewhere at once (heading in radians). */
  constructor(character: Character, put: (x: number, y: number, heading: number) => void) {
    this.character = character;
    this.put = put;
  }

  get gestures(): { nod(times?: number): void; shake(times?: number): void } {
    return this.gesturer ?? { nod: () => {}, shake: () => {} };
  }

  get x(): number { return this.character.position.x; }
  get y(): number { return -this.character.position.z; }
  get facing(): number { return this.character.facing; }
  get walking(): boolean { return this.goal !== null; }

  walkTo(x: number, y: number, pace = 1.6, then: (() => void) | null = null): boolean {
    this.gesturer?.stop(0.2);
    this.goal = { x, y, run: pace > 2.5, then, from: Math.hypot(x - this.x, y - this.y), best: Infinity, since: 0 };
    return true;
  }

  face(at: { x: number; y: number } | (() => { x: number; y: number } | null) | null): void {
    this.look = at === null ? null : typeof at === 'function' ? at : () => at;
  }

  place(x: number, y: number, heading: number): void {
    this.goal = null;
    this.put(x, y, heading);
  }

  gesture(id: string | null, options: PlayOptions = {}): number {
    if (!this.gesturer) return 0;
    if (id === null) { this.gesturer.stop(); return 0; }
    return this.goal ? 0 : this.gesturer.play(id, options);
  }

  /** The scene is over: the player is the player's again. */
  release(): void {
    this.goal = null;
    this.look = null;
    this.gesturer?.stop();
  }

  /** What the player's legs are told this frame, in place of the keys. */
  steer(cameraHeading: number, input: MoveInput): void {
    input.forward = input.right = 0;
    input.run = input.jump = false;
    const g = this.goal;
    if (!g) return;
    const dx = g.x - this.x, dy = g.y - this.y, d = Math.hypot(dx, dy);
    if (d < WALK_REACH) return;
    // Round whoever stands in the way (nearer than the mark): a turn to the side of them that is nearer.
    let ux = dx / d, uy = dy / d, bend = 0, nearest = Math.min(d - 0.3, 1.8);
    if (this.others) for (const o of this.others()) {
      if (o.id === '~player') continue;
      const ox = o.x - this.x, oy = o.y - this.y, f = ox * ux + oy * uy, r = ox * uy - oy * ux;
      if (f > 0 && f < nearest && Math.abs(r) < 0.7) { nearest = f; bend = r >= 0 ? -1 : 1; }
    }
    if (bend) { const bx = ux + uy * bend, by = uy - ux * bend, b = Math.hypot(bx, by); ux = bx / b; uy = by / b; }
    const turn = Math.atan2(ux, uy) - cameraHeading;
    input.forward = Math.cos(turn);
    input.right = Math.sin(turn);
    input.run = g.run && d > 2.5;
  }

  /** Each frame, after the player has moved. */
  update(dt: number): void {
    const g = this.goal;
    if (g) {
      const d = Math.hypot(g.x - this.x, g.y - this.y);
      // Held up by something (a bench, a parked car) for two seconds: they are stood on the mark.
      if (d < g.best - 0.05) { g.best = d; g.since = 0; } else g.since += dt;
      if (d < WALK_REACH || g.since > 2) {
        this.goal = null;
        if (d >= WALK_REACH) this.put(g.x, g.y, this.character.facing);
        g.then?.();
      }
    } else if (this.look && this.character.state.speed < 0.3) {
      const at = this.look();
      if (at && Math.hypot(at.x - this.x, at.y - this.y) > 0.3) {
        const want = Math.atan2(at.x - this.x, at.y - this.y);
        const off = Math.atan2(Math.sin(want - this.character.facing), Math.cos(want - this.character.facing));
        this.character.facing += Math.sign(off) * Math.min(Math.abs(off), 5 * dt);
      }
    }
    this.gesturer?.update(dt);
  }
}
