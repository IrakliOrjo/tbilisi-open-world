// Step 8.2: the pistol. Drawing it, aiming over the shoulder, firing, the
// marks the bullets leave and the magazine. What a bullet does to people and
// to traffic comes in later steps; they listen through `onShot`.
import * as THREE from 'three/webgpu';
import type { Character } from './character.ts';
import { Figure } from './figure/load.ts';
import type { FollowCamera } from './followCamera.ts';
import type { Limbs } from './figure/humanoid.ts';
import type { Collider, Physics } from './physics.ts';

export const MAGAZINE = 12;
/** Seconds between two shots: as fast as a finger pulls a trigger. */
const BETWEEN_SHOTS = 0.16;
const RANGE = 400;
const MARKS = 256;
/** How far a shot may stray, radians: aimed, and fired without raising the pistol to the eye first. */
const SPREAD_AIMED = 0.002, SPREAD_HIP = 0.02;

export interface Shot {
  /** Where the bullet left the pistol and where it stopped. */
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** The way it flew. */
  direction: THREE.Vector3;
  /** What it struck, if anything within range. */
  hit: { collider: Collider; normal: THREE.Vector3 } | null;
  /** It struck a person (Phase S: which sound it makes where it lands). */
  body: boolean;
  /** It struck a car's glass, and stopped there or went through it. */
  glass: boolean;
}

/** A plain pistol with no maker's marks: a slide and a grip. Its barrel points along -z, the grip hangs down. */
export function pistolModel(): THREE.Group {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.45, metalness: 0.5 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x241f1b, roughness: 0.8, metalness: 0 });
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.033, 0.185), steel);
  slide.position.set(0, 0.018, -0.045);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.016, 0.12), steel);
  frame.position.set(0, -0.004, -0.03);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.105, 0.042), grip);
  handle.position.set(0, -0.058, 0.03);
  handle.rotation.x = 0.24;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.006, 0.05), steel);
  guard.position.set(0, -0.04, -0.03);
  g.add(slide, frame, handle, guard);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

export class Pistol {
  /** In the hand, as opposed to put away. */
  drawn = false;
  /** The player has one at all (step 13.6: the police take it at an arrest, and Vano hands one back). */
  owned = true;
  /** Rounds left in the magazine. */
  rounds = MAGAZINE;
  readonly magazine = MAGAZINE;
  /** Rounds carried outside the pistol (step 10.1): reloading takes from them, and Vano sells more. */
  spare = 3 * MAGAZINE;
  /** The player is holding the aim button. */
  wantAim = false;
  /** Called for every shot fired, after its mark is made. */
  onShot: ((shot: Shot) => void) | null = null;
  /** Phase S: a reload begins (its length in seconds), the trigger is pulled with nothing left, the pistol comes out or goes away. */
  onReload: ((seconds: number) => void) | null = null;
  onEmpty: (() => void) | null = null;
  onDraw: ((out: boolean) => void) | null = null;
  /**
   * Set by the game: a solid box that stands for a car is not what the eye sees. Given such a box, this tells where
   * the bullet's line meets the car as drawn, or null when it passes the car by. Undefined for anything that is not a car.
   */
  surface: ((collider: Collider, from: THREE.Vector3, direction: THREE.Vector3, reach: number) => { distance: number; normal: THREE.Vector3 } | null | undefined) | null = null;
  /**
   * Set by the game (step 12.5): a bullet has struck this collider at `at`, on a face turned to `normal` (game space). If that is
   * a real car's glass, how far beyond it the bullet may still find someone sitting inside; else 0.
   */
  glass: ((collider: Collider, at: THREE.Vector3, normal: THREE.Vector3) => number) | null = null;
  /** Set by the game: does a bullet from `from` along `direction` meet a person within `reach` metres? If so, how far off. */
  flesh: ((from: THREE.Vector3, direction: THREE.Vector3, reach: number) => number | null) | null = null;
  /** Shots fired since the game began. */
  fired = 0;

  private readonly model = pistolModel();
  private readonly figure: Figure | null;
  private cooldown = 0;
  private reloadLeft = 0;
  /** Seconds the pistol stays raised after a shot fired without aiming. */
  private raised = 0;

  private readonly marks: THREE.InstancedMesh;
  private nextMark = 0;
  /** Marks on things that move (cars): where they sit on the body they were made on. */
  private readonly riding = new Map<number, { body: number; local: THREE.Matrix4 }>();
  private readonly tracer: THREE.Mesh;
  private readonly flash: THREE.Mesh;
  private tracerLeft = 0;

  private readonly physics: Physics;
  private readonly character: Character;
  private readonly follow: FollowCamera;

  constructor(scene: THREE.Scene, physics: Physics, character: Character, follow: FollowCamera) {
    this.physics = physics;
    this.character = character;
    this.follow = follow;
    this.figure = character.visual instanceof Figure ? character.visual : null;
    this.model.visible = false;
    scene.add(this.model);

    const dark = new THREE.MeshBasicMaterial({ color: 0x0c0c0d, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.marks = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10), dark, MARKS);
    this.marks.count = 0;
    this.marks.frustumCulled = false;
    scene.add(this.marks);

    const bright = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.2), transparent: true, opacity: 0.7, depthWrite: false });
    this.tracer = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), bright);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), bright);
    this.tracer.visible = this.flash.visible = false;
    this.tracer.frustumCulled = false;
    scene.add(this.tracer, this.flash);
  }

  get reloading(): boolean {
    return this.reloadLeft > 0;
  }

  /** Raised to the eye: the aim button is held, or a shot was just fired from the hip. */
  get aiming(): boolean {
    return this.drawn && (this.wantAim || this.raised > 0);
  }

  /** Draws the pistol, or puts it away. */
  toggle(): void {
    const was = this.drawn;
    this.drawn = this.owned && !this.drawn;
    if (!this.drawn) this.putAway();
    if (this.drawn !== was) this.onDraw?.(this.drawn);
  }

  putAway(): void {
    this.drawn = false;
    this.raised = 0;
    this.reloadLeft = 0;
  }

  reload(): void {
    if (!this.drawn || this.reloadLeft > 0 || this.rounds === MAGAZINE || this.spare === 0) return;
    this.reloadLeft = this.figure?.animator.reload() ?? 1.2;
    this.onReload?.(this.reloadLeft);
  }

  /** The trigger is pulled. `camera` is the view the player aims through. */
  trigger(camera: THREE.Camera): void {
    if (!this.drawn || this.cooldown > 0 || this.reloadLeft > 0) return;
    if (this.rounds === 0) {
      // Nothing to reload with: the hammer falls on nothing.
      if (this.spare === 0) { this.cooldown = BETWEEN_SHOTS; this.onEmpty?.(); }
      this.reload();
      return;
    }
    this.rounds--;
    this.fired++;
    this.cooldown = BETWEEN_SHOTS;
    this.raised = 0.7;
    this.figure?.animator.fire();

    // The bullet goes where the middle of the screen points, starting level with the character so that
    // nothing between the camera and the character's back can stop it.
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const spread = this.wantAim ? SPREAD_AIMED : SPREAD_HIP;
    const up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3().crossVectors(dir, up).normalize();
    up.crossVectors(right, dir);
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
    dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
    const origin = camera.position.clone().addScaledVector(dir, this.follow.reach);
    const { to, hit, normal, pane, body, glass } = this.cast(origin, dir, this.character.collider);
    if (hit && normal) this.mark(to, normal, hit.collider);
    if (pane) this.mark(pane.to, pane.normal, pane.collider);

    // The streak and the flash, seen for a moment.
    const from = this.muzzle();
    const length = from.distanceTo(to);
    // The streak starts a little way out, so it does not fill the view of a camera just behind the pistol.
    const start = from.clone().lerp(to, Math.min(0.5, 1.5 / Math.max(length, 0.01)));
    this.tracer.position.copy(start).lerp(to, 0.5);
    this.tracer.lookAt(to);
    this.tracer.scale.set(0.007, 0.007, start.distanceTo(to));
    this.flash.position.copy(from);
    this.tracer.visible = this.flash.visible = true;
    this.tracerLeft = 0.04;

    // The kick.
    this.follow.rotate((Math.random() - 0.5) * 0.006, -0.011);
    this.onShot?.({ from, to, direction: dir, hit: hit && normal ? { collider: hit.collider, normal } : null, body, glass });
  }

  /**
   * Where a bullet from `origin` along `dir` stops: on a wall, a car as drawn (not the plain box round it), or a
   * person (`flesh`, which hits them). `exclude` is the shooter's own collider. Used for others' shots too (step 12.2).
   */
  cast(origin: THREE.Vector3, dir: THREE.Vector3, exclude: Collider | undefined, flesh = this.flesh): { to: THREE.Vector3; hit: { distance: number; collider: Collider } | null; normal: THREE.Vector3 | null; body: boolean; pane: { to: THREE.Vector3; normal: THREE.Vector3; collider: Collider } | null; glass: boolean } {
    // A car's solid box is bigger than the car: the bullet stops on the bonnet, the glass or the door it would
    // really meet, and flies on past a box whose car it misses (over the bonnet, past a corner).
    const passed = new Set<number>();
    let hit: { distance: number; collider: Collider } | null = null, normal: THREE.Vector3 | null = null;
    for (let k = 0; k < 6; k++) {
      const h = this.physics.raycastHit(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, RANGE, exclude, passed.size ? (c) => !passed.has(c.handle) : undefined);
      if (!h) break;
      const on = this.surface?.(h.collider, origin, dir, RANGE);
      if (on === null) { passed.add(h.collider.handle); continue; }
      hit = { distance: on ? on.distance : h.distance, collider: h.collider };
      normal = on ? on.normal : new THREE.Vector3(h.normal.x, h.normal.y, h.normal.z);
      break;
    }
    // Somebody in the way stops it before the wall behind them; through a car's glass, somebody sitting behind it.
    let through = 0;
    if (hit && normal && this.glass) through = this.glass(hit.collider, origin.clone().addScaledVector(dir, hit.distance), normal);
    const body = flesh?.(origin, dir, hit ? hit.distance + through : RANGE) ?? null;
    // The glass it went through keeps a hole.
    const pane = body !== null && hit && normal && body > hit.distance ? { to: origin.clone().addScaledVector(dir, hit.distance), normal, collider: hit.collider } : null;
    if (body !== null) hit = normal = null;
    return { to: origin.clone().addScaledVector(dir, body ?? (hit ? hit.distance : RANGE)), hit, normal, body: body !== null, pane, glass: through > 0 };
  }

  /** Each frame, after the character has moved. `onFoot` is false in a car or getting into one. */
  update(dt: number, onFoot: boolean): void {
    if (!onFoot && this.drawn) this.putAway();
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.raised = Math.max(0, this.raised - dt);
    if (this.reloadLeft > 0) {
      this.reloadLeft -= dt;
      if (this.reloadLeft <= 0) {
        this.reloadLeft = 0;
        const taken = Math.min(MAGAZINE - this.rounds, this.spare);
        this.rounds += taken;
        this.spare -= taken;
      }
    }
    const aiming = this.aiming;
    this.follow.aiming = this.drawn && this.wantAim;
    this.character.aimHeading = aiming ? this.follow.heading : null;
    const animator = this.figure?.animator;
    if (animator) {
      animator.armed = this.drawn;
      animator.aiming = aiming;
      // The camera looks down on the character from above its eye line: tilt up is aim down.
      animator.pitch = Math.max(-1, Math.min(1, -(this.follow.tilt - 0.08) / 0.8));
    }
    this.hold();

    if (this.tracerLeft > 0) {
      this.tracerLeft -= dt;
      if (this.tracerLeft <= 0) this.tracer.visible = this.flash.visible = false;
    }
    // Marks on cars go where the cars go.
    if (this.riding.size > 0) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      for (const [index, mark] of this.riding) {
        const body = this.physics.world.getRigidBody(mark.body);
        if (!body) { this.marks.setMatrixAt(index, m.makeScale(0, 0, 0)); this.riding.delete(index); continue; }
        const t = body.translation(), r = body.rotation();
        m.compose(p.set(t.x, t.y, t.z), q.set(r.x, r.y, r.z, r.w), one).multiply(mark.local);
        this.marks.setMatrixAt(index, m);
      }
      this.marks.instanceMatrix.needsUpdate = true;
    }
  }

  /** Where the bullet leaves the barrel. */
  private muzzle(): THREE.Vector3 {
    if (this.model.visible) return this.model.localToWorld(new THREE.Vector3(0, 0.018, -0.15));
    const p = this.character.position, f = this.character.facing;
    return new THREE.Vector3(p.x + Math.sin(f) * 0.5, p.y + this.character.eyeHeight * 0.85, p.z - Math.cos(f) * 0.5);
  }

  /** Puts the pistol in the character's right hand. */
  private hold(): void {
    const hand = this.figure?.rig.humanoid?.right;
    this.model.visible = this.drawn && !!hand;
    if (!this.model.visible || !hand) return;
    this.figure!.object.updateMatrixWorld(true);
    // Aimed, the barrel points where the shot will go, whatever the wrist is doing.
    const k = this.follow.aim, ch = Math.cos(this.follow.heading), sh = Math.sin(this.follow.heading), ct = Math.cos(this.follow.tilt), st = Math.sin(this.follow.tilt);
    placeInHand(this.model, hand, k > 0.01 ? new THREE.Vector3(sh * ct, -st, -ch * ct) : null, k);
  }

  /** Takes away the marks that ride on a body: it no longer stands for the car they were made on. */
  dropMarks(body: number): void {
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [index, mark] of this.riding) {
      if (mark.body !== body) continue;
      this.marks.setMatrixAt(index, none);
      this.riding.delete(index);
      this.marks.instanceMatrix.needsUpdate = true;
    }
  }

  /** The marks that ride on one body are handed to another that now stands in the same place (a car of the traffic made real). */
  rebase(from: number, to: number): void {
    const a = this.physics.world.getRigidBody(from), b = this.physics.world.getRigidBody(to);
    if (!a || !b) return;
    const pose = (body: typeof a): THREE.Matrix4 => {
      const t = body.translation(), r = body.rotation();
      return new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion(r.x, r.y, r.z, r.w), new THREE.Vector3(1, 1, 1));
    };
    const was = pose(a), into = pose(b).invert();
    for (const mark of this.riding.values()) {
      if (mark.body !== from) continue;
      mark.local.premultiply(was).premultiply(into);
      mark.body = to;
    }
  }

  /** A bullet mark where a shot struck a surface; it rides along on anything that moves. */
  mark(at: THREE.Vector3, normal: THREE.Vector3, collider: Collider): void {
    const index = this.nextMark;
    this.nextMark = (this.nextMark + 1) % MARKS;
    this.marks.count = Math.max(this.marks.count, index + 1);
    this.riding.delete(index);
    const size = 0.028 + Math.random() * 0.014;
    const m = new THREE.Matrix4().compose(
      at.clone().addScaledVector(normal, 0.006),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal),
      new THREE.Vector3(size, size, size),
    );
    const body = collider.parent();
    if (body && !body.isFixed()) {
      const t = body.translation(), r = body.rotation();
      const inverse = new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion(r.x, r.y, r.z, r.w), new THREE.Vector3(1, 1, 1)).invert();
      this.riding.set(index, { body: body.handle, local: inverse.multiply(m) });
    }
    this.marks.setMatrixAt(index, m);
    this.marks.instanceMatrix.needsUpdate = true;
  }
}

/**
 * Puts a pistol model in a hand (game space). `aim`, if given, is where the barrel should point, `k` (0–1) how far
 * towards it from the way the hand happens to point.
 */
export function placeInHand(model: THREE.Object3D, hand: Limbs, aim: THREE.Vector3 | null, k = 1): void {
  const at = (b: THREE.Object3D): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
  const wrist = at(hand.hand);
  const first = hand.fingers.index?.[0] ?? hand.fingers.middle?.[0], last = hand.fingers.little?.[0] ?? hand.fingers.ring?.[0];
  let forward: THREE.Vector3, down: THREE.Vector3, rise = 0.025, ahead = 0.07, size = 1.15;
  if (first && last && first !== last) {
    // The knuckles: the barrel runs the way the hand does, the grip down across the palm.
    const a = at(first), b = at(last);
    down = b.clone().sub(a).normalize();
    forward = a.add(b).multiplyScalar(0.5).sub(wrist).normalize();
  } else {
    // A hand with no finger bones cannot close: the pistol is set upright against the flat palm.
    forward = wrist.clone().sub(at(hand.lowerArm)).normalize();
    down = new THREE.Vector3(0, -1, 0);
    // The open fingers hide a pistol of true size, so it is larger and stands above and ahead of them.
    rise = 0.065; ahead = 0.1; size = 1.3;
  }
  if (aim && k > 0.01) forward.lerp(aim, k).normalize();
  down.addScaledVector(forward, -down.dot(forward)).normalize();
  const z = forward.clone().negate(), y = down.clone().negate(), x = new THREE.Vector3().crossVectors(y, z);
  model.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  // The web of the thumb sits at the top of the grip.
  model.position.copy(wrist).addScaledVector(forward, ahead).addScaledVector(y, rise).addScaledVector(x, -0.03);
  model.scale.setScalar(size);
  model.updateMatrixWorld(true);
}

/** The streaks and flashes of other people's shots (step 12.2): a few at once, each seen for a moment. */
export class Streaks {
  private readonly items: { tracer: THREE.Mesh; flash: THREE.Mesh; left: number }[] = [];
  private next = 0;

  constructor(scene: THREE.Scene, count = 6) {
    const bright = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.2), transparent: true, opacity: 0.7, depthWrite: false });
    const box = new THREE.BoxGeometry(1, 1, 1), ball = new THREE.SphereGeometry(0.03, 8, 6);
    for (let i = 0; i < count; i++) {
      const tracer = new THREE.Mesh(box, bright), flash = new THREE.Mesh(ball, bright);
      tracer.visible = flash.visible = false;
      tracer.frustumCulled = false;
      scene.add(tracer, flash);
      this.items.push({ tracer, flash, left: 0 });
    }
  }

  show(from: THREE.Vector3, to: THREE.Vector3): void {
    const it = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    const start = from.clone().lerp(to, Math.min(0.5, 0.6 / Math.max(from.distanceTo(to), 0.01)));
    it.tracer.position.copy(start).lerp(to, 0.5);
    it.tracer.lookAt(to);
    it.tracer.scale.set(0.008, 0.008, start.distanceTo(to));
    it.flash.position.copy(from);
    it.tracer.visible = it.flash.visible = true;
    it.left = 0.05;
  }

  update(dt: number): void {
    for (const it of this.items) if (it.left > 0 && (it.left -= dt) <= 0) it.tracer.visible = it.flash.visible = false;
  }
}
