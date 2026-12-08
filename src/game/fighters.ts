// Phase 12: the bodies of the people who fight (what they do is decided in
// fightSim.ts). Each is the crowd's model, animated in full like the player
// (it can raise its guard, punch, reel and fall, which the crowd's prebaked
// poses cannot), dressed in its own colours, and moved through the physics
// world by the same walking code as the player, so it steps up kerbs and
// does not walk through walls or cars.
//
// Step 12.3: a friend gets into the car the player gets into, by the
// passenger door, and out again with them.
//
// Step 12.6: a bullet leaves a mark where it struck, which moves with that
// part of the body, and someone shot down bleeds on the ground, as people off
// the street do (blood.ts). A car that runs into a fighter knocks him about.
import * as THREE from 'three/webgpu';
import { attribute, mix, step, uniform } from 'three/tsl';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Character } from './character.ts';
import type { CharacterState, CharacterVisual, MoveInput } from './character.ts';
import { FOREARM, HAIR, HAIRS, OFFICER_LOOK, SHIRT, SHIRTS, SHOES, SKIN, SKINS, TROUSERS, TROUSER_COLOURS, UNIFORM, bodyParts } from './crowd.ts';
import { Animator } from './figure/animator.ts';
import type { StateName } from './figure/animator.ts';
import { tuckLegs } from './figure/humanoid.ts';
import type { Humanoid } from './figure/humanoid.ts';
import { STAND_IN, loadFigure } from './figure/load.ts';
import type { Figure } from './figure/load.ts';
import type { Stage } from './driving.ts';
import { AIM, CLOSE, FightSim, GUARD, OUT, REEL, WAIT } from './fightSim.ts';
import type { BodyPart, Fighter, Side } from './fightSim.ts';
import { RANGE, STAIN_AFTER, bloodMeshes, markSize, stainRadius } from './blood.ts';
import { lit } from './light.ts';
import type { Physics } from './physics.ts';
import type { Vehicle } from './vehicle.ts';
import { pistolModel, placeInHand } from './weapon.ts';
import type { World } from './world.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/**
 * What someone wears, as colours; or, with `model`, a character of his own from public/characters (made in Meshy),
 * which keeps its own look, so the colours are not used.
 */
export interface Dress { shirt: string; trousers: string; skin: string; hair: string; shortSleeves: boolean; size: number; model?: string }

/** Rezo's men: tracksuits (story tab, "Groups with no names"). The top and the trousers match. */
const TRACKSUITS = ['#15171b', '#1c2742', '#2c2e33', '#3b1d26', '#173328'];

/** Clothes and build from the crowd's packed look number (see crowd.ts), for someone off the street. */
export function dressFromLook(look: number): Dress {
  const field = (from: number, size: number): number => Math.floor(look / from) % size;
  // An officer (step 13.2): the uniform, and the cap where the hair is.
  if (field(OFFICER_LOOK, 2)) return { shirt: UNIFORM.shirt, trousers: UNIFORM.trousers, skin: SKINS[field(256, 4)], hair: UNIFORM.cap, shortSleeves: false, size: field(8192, 8) * 0.022 + 0.9 };
  return { shirt: SHIRTS[field(1, 16)], trousers: TROUSER_COLOURS[field(16, 16)], skin: SKINS[field(256, 4)], hair: HAIRS[field(1024, 8)], shortSleeves: field(65536, 2) === 1, size: field(8192, 8) * 0.022 + 0.9 };
}

/**
 * Gizha (story tab, the cast): Gio, 25, wiry. His own model (public/characters/gizha, Meshy); the colours, a football
 * shirt of no real club, are what he wears if it cannot be loaded.
 */
export const GIZHA: Dress = { shirt: '#2f6fd0', trousers: '#2a2d33', skin: SKINS[1], hair: HAIRS[0], shortSleeves: true, size: 0.97, model: 'gizha' };
/**
 * Lasha (story tab, the cast): 24, the clever one, slim, in a clean hoodie; no pistol. His own model
 * (public/characters/lasha, Meshy); the colours are what he wears if it cannot be loaded.
 */
export const LASHA: Dress = { shirt: '#5b6270', trousers: '#1f2a3a', skin: SKINS[0], hair: HAIRS[0], shortSleeves: false, size: 0.98, model: 'lasha' };
/** The characters with models of their own that fighters can be, loaded with the stand-in. */
const OWN_MODELS = ['gizha', 'lasha'];

/** One of Rezo's men, picked by `n`. */
export function tracksuit(n: number): Dress {
  const suit = TRACKSUITS[n % TRACKSUITS.length];
  return { shirt: suit, trousers: suit, skin: SKINS[(n >> 2) % 3], hair: HAIRS[n % 2 ? 0 : 4], shortSleeves: false, size: 0.99 + ((n * 7) % 5) * 0.015 };
}

/** The body of one fighter: the animated figure and the walking code that moves it. */
interface Body {
  fighter: Fighter;
  /** Who he is, when he is someone with a model of his own (Dress.model), whether or not it loaded. */
  who: string | undefined;
  object: THREE.Object3D;
  animator: Animator;
  humanoid: Humanoid | null;
  walker: Character;
  held: StateName | null;
  /** Lying down: no longer solid. */
  down: boolean;
  /** The pistol in its hand, for an armed fighter (step 12.2). */
  gun: THREE.Object3D | null;
  /**
   * In a car (step 12.3, a friend; step 12.5, anyone): which seat; getting in, sitting, or getting out; how long so far and how
   * long it takes; from where, to where. `alert` counts down to getting out (-1: sitting tight); `condition` and `health` are the
   * car's and the sitter's as last seen, so a knock or a wound is noticed.
   */
  ride: { car: Vehicle; seat: Seat; stage: 'in' | 'seated' | 'out'; t: number; length: number; from: THREE.Vector3; to: THREE.Vector3; alert: number; condition: number; health: number } | null;
  /** Seconds a friend has been making for the car door. */
  wait: number;
  /** Where bullets struck (step 12.6): the bone, and the spot and a point just outside it, in the bone's own space. */
  wounds: { bone: THREE.Object3D; at: THREE.Vector3; out: THREE.Vector3 }[];
  /** Thrown down (by a car): how fast he still slides along the ground, game space m/s. */
  slide: THREE.Vector3;
  /** Shot down: where the stain under him lies, once found (null: no ground for one). */
  stain: { at: THREE.Vector3; turn: THREE.Quaternion; size: number } | null | undefined;
}

/** Marks a fighter carries at most; marks and stains drawn at once. */
const WOUNDS = 4, MARKS = 48, STAINS = 12;

/** A car that has run into someone: how fast, which way (game space, length 1), and whether the player drives it. */
export interface CarHit { speed: number; dx: number; dz: number; player: boolean }

const smooth = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
/** A friend gets in from this close to the passenger door (metres); or from within GIVE_UP_NEAR once he has tried for GIVE_UP seconds. */
const DOOR = 0.8, GIVE_UP = 6, GIVE_UP_NEAR = 3;
/** A friend makes for the car from no further than this (metres), and only while it goes slower than CAR_WAITS (m/s). */
const BOARD_FROM = 35, CAR_WAITS = 3;

/** The seats of a car: 0 the driver's, 1 beside it, 2 and 3 behind it (left, right). */
export type Seat = 0 | 1 | 2 | 3;
/** A friend takes the first of these that is free. */
const FRIEND_SEATS: Seat[] = [1, 3, 2];
/** Step 12.5: those sitting in a car get out when the player comes this near (metres), or on a shot within HEAR metres, a knock or a wound; one after another, the driver first, this many seconds apart. */
const NOTICE = 12, HEAR = 30, ONE_BY_ONE = 0.45;
/** Where a seated figure's hips are, from its feet (the "drive" pose, measured). */
const HIP = new THREE.Vector3(0, 0.6, 0.26);
/** Out only once the car has slowed below this, m/s. */
const STOPPED = 2.5;

/** A length of the body a bullet can strike, between two bones (or a bone and a point beyond it), this thick. */
interface Segment { from: THREE.Object3D; to: THREE.Object3D | null; r: number; part: BodyPart }

const NO_INPUT: MoveInput = { forward: 0, right: 0, run: false, jump: false };

export class Fighters {
  readonly sim: FightSim;
  private readonly bodies: Body[] = [];
  private readonly scene: THREE.Scene;
  private readonly physics: Physics;
  private readonly world: World;
  private readonly source: Figure;
  /** Characters of their own, by id (OWN_MODELS that loaded). */
  private readonly own: Map<string, Figure>;
  private readonly input: MoveInput = { forward: 0, right: 0, run: false, jump: false };
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly blood: { marks: THREE.InstancedMesh; stains: THREE.InstancedMesh };
  /** Set by the game: is a moving car upon this spot (game space)? Step 12.6. */
  cars: ((x: number, z: number) => CarHit | null) | null = null;

  private constructor(scene: THREE.Scene, physics: Physics, world: World, source: Figure, own: Map<string, Figure>) {
    this.scene = scene;
    this.physics = physics;
    this.world = world;
    this.source = source;
    this.own = own;
    this.sim = new FightSim();
    this.blood = bloodMeshes(scene, MARKS, STAINS);
    // Which part of the body each corner of the model belongs to, for colouring the clothes: worked out once,
    // on the model the fighters are copied from (they share its shape).
    markParts(source);
  }

  static async create(scene: THREE.Scene, physics: Physics, world: World): Promise<Fighters> {
    const [source, ...own] = await Promise.all([loadFigure(STAND_IN), ...OWN_MODELS.map((id) => loadFigure(id).catch((e: unknown) => {
      console.warn(`Fighters: ${id} could not be loaded, so he wears the stand-in's body:`, e);
      return null;
    }))]);
    return new Fighters(scene, physics, world, source, new Map(OWN_MODELS.flatMap((id, i) => (own[i] ? [[id, own[i]!] as const] : []))));
  }

  /** Who made the models of their own that loaded, for the credits line. */
  get credits(): string[] {
    return [...this.own.values()].map((f) => f.report.credit).filter((c): c is string => !!c);
  }

  /** Someone with a model of his own (Gizha, Lasha) who is here, by id; null when he is not. */
  named(id: string): Fighter | null {
    return this.bodies.find((b) => b.who === id)?.fighter ?? null;
  }

  /** How many fighters there are, standing and down. */
  get count(): number {
    return this.bodies.length;
  }

  /** Puts a fighter at (x, map y), standing on the ground there, facing `heading` (clockwise from north). */
  spawn(side: Side, x: number, y: number, heading: number, dress: Dress, look = 0, armed = false): Fighter {
    const ground = this.physics.raycast(x, this.world.heightAt(x, -y) + 3, -y, 0, -1, 0, 8, undefined, true);
    const z = ground === null ? this.world.heightAt(x, -y) : this.world.heightAt(x, -y) + 3 - ground;
    const f = this.sim.add(side, x, y, z, heading, look);
    f.armed = armed;
    const ownModel = dress.model ? this.own.get(dress.model) : undefined, source = ownModel ?? this.source;
    const object = cloneSkinned(source.object);
    // The clone's bones, found by walking both trees side by side.
    const map = new Map<THREE.Object3D, THREE.Object3D>();
    const pair = (a: THREE.Object3D, b: THREE.Object3D): void => { map.set(a, b); a.children.forEach((c, i) => pair(c, b.children[i])); };
    pair(source.object, object);
    const h = source.rig.humanoid, bone = <T extends THREE.Object3D | undefined>(o: T): T => (o ? (map.get(o) as T) : o);
    const limbs = (l: Humanoid['left']): Humanoid['left'] => ({ shoulder: bone(l.shoulder), upperArm: bone(l.upperArm), lowerArm: bone(l.lowerArm), hand: bone(l.hand), upperLeg: bone(l.upperLeg), lowerLeg: bone(l.lowerLeg), foot: bone(l.foot), toes: bone(l.toes), fingers: Object.fromEntries(Object.entries(l.fingers).map(([k, v]) => [k, v.map(bone)])) });
    const humanoid: Humanoid | null = h ? { hips: bone(h.hips), spine: h.spine.map(bone), neck: h.neck.map(bone), head: bone(h.head), left: limbs(h.left), right: limbs(h.right) } : null;

    const material = clothes(dress);
    object.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry.getAttribute('part')) mesh.material = material;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    });
    // (A model of his own is already the height its character.json gives.)
    if (!ownModel) object.scale.setScalar(dress.size);
    // The upper body's bones, for the pistol motions laid over walking (step 12.2).
    let upper: Set<string> | undefined;
    if (humanoid) { upper = new Set(); humanoid.spine[0]?.traverse((o) => upper!.add(o.name)); }
    const animator = new Animator(object, source.animator.motions, upper);
    const visual: CharacterVisual = { object, update: (dt: number, s: CharacterState) => animator.update(dt, s) };
    const walker = new Character(this.physics, visual, source.capsule);
    this.physics.ghosts.add(walker.collider.handle);
    // A car is not stopped by a fighter as by a post: the solver leaves him out (step 12.6), and `cars` throws him instead.
    // His own walking still keeps him out of cars and walls.
    walker.collider.setSolverGroups(0);
    walker.teleport(x, z, -y, heading);
    this.scene.add(object);
    let gun: THREE.Object3D | null = null;
    if (armed) { gun = pistolModel(); gun.visible = false; this.scene.add(gun); }
    this.bodies.push({ fighter: f, who: dress.model, object, animator, humanoid, walker, held: null, down: false, gun, ride: null, wait: 0, wounds: [], stain: undefined, slide: new THREE.Vector3() });
    return f;
  }

  remove(f: Fighter): void {
    const i = this.bodies.findIndex((b) => b.fighter === f);
    if (i < 0) return;
    const body = this.bodies[i];
    this.scene.remove(body.object);
    if (body.gun) this.scene.remove(body.gun);
    this.physics.ghosts.delete(body.walker.collider.handle);
    body.walker.dispose(this.physics);
    body.animator.mixer.stopAllAction();
    this.bodies.splice(i, 1);
    this.sim.remove(f);
  }

  /** Each frame, before the physics step. */
  update(dt: number, px: number, pz: number): void {
    // ---- a car running into someone standing (step 12.6)
    if (this.cars) for (const body of this.bodies) {
      const f = body.fighter;
      if (f.state === OUT || body.ride || f.spared > 0) continue;
      const hit = this.cars(body.walker.position.x, body.walker.position.z);
      if (hit) this.sim.car(f, hit.speed, hit.dx, -hit.dz, hit.player ? 'player' : null);
    }
    this.sim.update(dt);
    for (const body of this.bodies) {
      const f = body.fighter, w = body.walker, a = body.animator;
      if (body.ride) { this.carry(body, dt, px, pz); continue; }
      // ---- a friend punched down gets up
      if (body.down && f.state !== OUT) {
        body.down = false;
        w.setCarried(false);
        w.teleport(w.position.x, w.position.y, w.position.z, w.facing);
        a.hold(null, 0.9);
        body.held = null;
      }
      // ---- what it is doing, as a motion
      if (f.motion) {
        const name = f.motion as StateName;
        if (a.has(name)) { a.hold(name, name === 'guard' ? 0.2 : name === 'die' ? 0.12 : 0.07); body.held = name; }
        f.motion = null;
      } else if (f.armed && f.drawn) {
        // A reel over: back to the pistol.
        if (body.held && body.held !== 'die' && !swinging(body.held, a)) { a.hold(null, 0.2); body.held = null; }
      } else if ((f.state === CLOSE || f.state === WAIT) && body.held && f.wantSpeed > 0.1) {
        // Off after someone: walking again.
        a.hold(null, 0.2);
        body.held = null;
      } else if ((f.state === GUARD || (f.state === WAIT && f.wantSpeed <= 0.1)) && body.held !== 'guard' && !swinging(body.held, a)) {
        if (a.has('guard')) { a.hold('guard', 0.25); body.held = 'guard'; }
      }
      // ---- where it goes
      const i = this.input;
      if ((f.shoveX || f.shoveY) && f.state !== OUT) { w.push(f.shoveX, -f.shoveY); f.shoveX = f.shoveY = 0; }
      if (f.state === OUT) {
        if (!body.down) { body.down = true; w.setCarried(true); }
        // A push that put him down (a car) throws him: he slides on along the ground, slowing, for a moment.
        if (f.shoveX || f.shoveY) { body.slide.set(f.shoveX, 0, -f.shoveY); f.shoveX = f.shoveY = 0; }
        const p = this.a.copy(w.position), sl = body.slide;
        if (sl.lengthSq() > 0.01) {
          // (Not through a wall, a tree or a car: he stops against it.)
          const speed = sl.length(), into = this.physics.raycast(p.x, p.y + 0.4, p.z, sl.x / speed, 0, sl.z / speed, speed * dt + 0.35, body.walker.collider);
          if (into !== null) sl.set(0, 0, 0);
          p.addScaledVector(sl, dt);
          sl.multiplyScalar(Math.exp(-3.5 * dt));
          const down = this.physics.raycast(p.x, p.y + 1, p.z, 0, -1, 0, 3, undefined, true);
          if (down !== null) p.y += 1 - down;
        }
        w.carry(dt, p.x, p.y, p.z, w.facing, 0);
      } else {
        i.forward = f.wantSpeed > 0.1 ? 1 : 0;
        i.run = f.running;
        w.aimHeading = f.face;
        w.update(dt, f.wantSpeed > 0.1 ? i : NO_INPUT, f.wantHeading, this.world);
      }
      f.x = w.position.x;
      f.y = -w.position.z;
      f.z = w.position.y;
      f.heading = w.facing;
      if (f.armed) this.arm(body);
    }
    // Those long down, far off, are cleared away; and anyone left in a car that has been taken away for good.
    for (let k = this.bodies.length - 1; k >= 0; k--) {
      const b = this.bodies[k], f = b.fighter;
      if ((f.state === OUT && !f.follows && f.since > 60 && Math.hypot(f.x - px, f.y + pz) > 60) || (b.ride && !b.ride.car.object.parent)) this.remove(f);
    }
    this.bleed(px, pz);
  }

  /** Puts the marks of the bullets on the bodies as they are posed now, and the stains under those shot down. */
  private bleed(px: number, pz: number): void {
    let marks = 0, stains = 0;
    const { marks: M, stains: S } = this.blood, a = this.a, b = this.b;
    for (const body of this.bodies) {
      const f = body.fighter, o = body.object;
      if (!o.visible || Math.abs(o.position.x - px) > RANGE || Math.abs(o.position.z - pz) > RANGE) continue;
      if (body.wounds.length) o.updateMatrixWorld(true);
      for (let i = 0; i < body.wounds.length && marks < MARKS; i++) {
        const w = body.wounds[i];
        w.bone.localToWorld(a.copy(w.at));
        w.bone.localToWorld(b.copy(w.out));
        b.sub(a).normalize();
        a.addScaledVector(b, 0.012);
        const size = markSize(f.id, i);
        M.setMatrixAt(marks++, this.m.compose(a, this.q.setFromUnitVectors(UP_Z, b), b.set(size, size, size)));
      }
      if (!f.shotDown || f.state !== OUT || body.ride || f.since < STAIN_AFTER || stains >= STAINS) continue;
      if (body.stain === undefined) {
        // Under the middle of the body, lying the way the ground does there.
        const hips = body.humanoid?.hips;
        if (hips) { o.updateMatrixWorld(true); a.setFromMatrixPosition(hips.matrixWorld); } else a.set(f.x, f.z + 0.2, -f.y);
        const hit = this.physics.raycastHit(a.x, a.y + 0.8, a.z, 0, -1, 0, 3);
        body.stain = hit && hit.normal.y > 0.5
          ? { at: new THREE.Vector3(a.x, a.y + 0.8 - hit.distance + 0.012, a.z), turn: new THREE.Quaternion().setFromUnitVectors(UP_Z, b.set(hit.normal.x, hit.normal.y, hit.normal.z)), size: 0.8 + ((f.id * 13) % 7) * 0.06 }
          : null;
      }
      const st = body.stain;
      if (!st) continue;
      const r = stainRadius(f.since, st.size);
      S.setMatrixAt(stains++, this.m.compose(st.at, st.turn, b.set(r, r * 0.86, r)));
    }
    M.count = marks;
    S.count = stains;
    M.instanceMatrix.needsUpdate = S.instanceMatrix.needsUpdate = true;
  }

  /**
   * Step 12.3: friends go with the player's car. Call each frame before `update`, with the player's stage and car
   * (see driving.ts). While the player gets in or sits at the wheel of a car going slower than walking pace, a friend
   * within 35 m makes for the passenger door and gets in; when the player gets out, so does he.
   */
  escort(dt: number, stage: Stage, car: Vehicle | null): void {
    for (const body of this.bodies) {
      const f = body.fighter, r = body.ride;
      if (!f.follows) continue;
      if (r) {
        if (r.stage !== 'out' && (r.car !== car || stage === 'out' || stage === 'foot')) this.alight(body);
        continue;
      }
      f.goal = null;
      const seat = car ? this.free(car, FRIEND_SEATS) : null;
      if (!car || seat === null || (stage !== 'in' && stage !== 'driving') || f.state === OUT || f.state === REEL) { body.wait = 0; continue; }
      const door = this.door(car, seat, this.a), d = Math.hypot(door.x - f.x, -door.z - f.y);
      if (d < DOOR || (d < GIVE_UP_NEAR && body.wait > GIVE_UP)) { this.board(body, car, seat); continue; }
      if (d < BOARD_FROM && Math.abs(car.speed) < CAR_WAITS) { f.goal = { x: door.x, y: -door.z }; body.wait += dt; } else body.wait = 0;
    }
  }

  /** Puts the friends (out of any car) a few steps behind the player at (x, map y), facing `heading`: the player has been put somewhere else. */
  bring(x: number, y: number, heading: number): void {
    let k = 0;
    for (const body of this.bodies) {
      const f = body.fighter;
      if (!f.follows) continue;
      if (body.ride) { body.ride = null; f.riding = false; body.object.visible = true; if (f.state !== OUT) body.walker.setCarried(false); body.held = null; body.animator.hold(null, 0); tuckLegs(body.humanoid, false); }
      f.goal = null;
      f.target = null;
      const side = (k++ % 2 ? 1 : -1) * 0.8, bx = x - Math.sin(heading) * 2.5 + Math.cos(heading) * side, by = y - Math.cos(heading) * 2.5 - Math.sin(heading) * side;
      const ground = this.physics.raycast(bx, this.world.heightAt(bx, -by) + 3, -by, 0, -1, 0, 8, undefined, true);
      const z = ground === null ? this.world.heightAt(bx, -by) : this.world.heightAt(bx, -by) + 3 - ground;
      body.walker.teleport(bx, z, -by, heading);
      f.x = bx; f.y = by; f.z = z; f.heading = heading;
    }
  }

  /** Puts a fighter who is on foot at (x, map y), on the ground there (step 13.2: an officer who cannot get round a wall). */
  move(f: Fighter, x: number, y: number): void {
    const body = this.bodies.find((b) => b.fighter === f);
    if (!body || body.ride) return;
    const ground = this.physics.raycast(x, this.world.heightAt(x, -y) + 3, -y, 0, -1, 0, 8, undefined, true);
    const z = ground === null ? this.world.heightAt(x, -y) : this.world.heightAt(x, -y) + 3 - ground;
    body.walker.teleport(x, z, -y, f.heading);
    f.x = x; f.y = y; f.z = z;
  }

  /** Friends sitting in a car take a knock: the car has crashed, losing this much from the player's health. */
  jolt(car: Vehicle, amount: number): void {
    for (const body of this.bodies) if (body.ride?.car === car && body.ride.stage === 'seated') this.sim.knock(body.fighter, amount);
  }

  /**
   * Step 12.5: puts a fighter in a seat of a car at once, sitting there (a mission's car with its people in it). It sits
   * tight until the player comes near, a shot is heard, or the car or the fighter is hurt; then an opponent gets out and fights.
   */
  seat(f: Fighter, car: Vehicle, seat: Seat): void {
    const body = this.bodies.find((b) => b.fighter === f);
    if (!body) return;
    this.board(body, car, seat);
    body.ride!.stage = 'seated';
    if (body.animator.has('drive')) { body.animator.hold('drive', 0); body.held = 'drive'; }
    this.carry(body, 0, Infinity, Infinity);
  }

  /** Step 13.3: a fighter sitting in a car gets out now (if the car has all but stopped); the answer is whether they did. */
  getOut(f: Fighter): boolean {
    const body = this.bodies.find((b) => b.fighter === f);
    if (!body?.ride || body.ride.stage !== 'seated' || f.state === OUT || Math.abs(body.ride.car.speed) > STOPPED) return false;
    this.alight(body);
    return true;
  }

  /** Step 13.3: a fighter standing by a car gets into this seat of it. */
  getIn(f: Fighter, car: Vehicle, seat: Seat): void {
    const body = this.bodies.find((b) => b.fighter === f);
    if (!body || body.ride || f.state === OUT) return;
    this.board(body, car, seat);
  }

  /** Where the door of a seat is, map x and y (step 13.3). */
  doorOf(car: Vehicle, seat: Seat): { x: number; y: number } {
    const d = this.door(car, seat, this.a);
    return { x: d.x, y: -d.z };
  }

  /** Who sits in a car: each fighter in it (getting in, sitting or getting out) and their seat. */
  inside(car: Vehicle): { fighter: Fighter; seat: Seat }[] {
    return this.bodies.filter((b) => b.ride?.car === car).map((b) => ({ fighter: b.fighter, seat: b.ride!.seat }));
  }

  /** The first of `seats` in the car that nobody is in. (The player's car: the driver's seat is the player's.) */
  private free(car: Vehicle, seats: Seat[]): Seat | null {
    for (const seat of seats) {
      if (seat >= 2 && car.shape.rear === null) continue;
      if (!this.bodies.some((b) => b.ride?.car === car && b.ride.seat === seat)) return seat;
    }
    return null;
  }

  /**
   * The player is getting in at the wheel (step 12.5): whoever sits there makes room. Someone down is put out on the
   * ground by the driver's door; anyone else gets out.
   */
  evict(car: Vehicle, seat: Seat = 0): void {
    for (const body of this.bodies) {
      const r = body.ride;
      if (!r || r.car !== car || r.seat !== seat || r.stage === 'out') continue;
      if (body.fighter.state !== OUT) { this.alight(body); continue; }
      // (A step further out than the door, where the player stands.)
      const spot = car.object.localToWorld(this.a.set((seat % 2 ? 1 : -1) * (car.shape.halfWidth + 1.25), 0, this.row(car, seat))), f = body.fighter, w = body.walker;
      const down = this.physics.raycast(spot.x, spot.y + 1.3, spot.z, 0, -1, 0, 4, car.collider);
      body.ride = null;
      f.riding = false;
      body.down = true;
      body.object.visible = true;
      w.carry(0, spot.x, down === null ? spot.y : spot.y + 1.3 - down, spot.z, car.heading + Math.PI / 2, 0);
      body.object.rotation.set(0, -w.facing, 0);
      tuckLegs(body.humanoid, false);
      if (body.animator.has('die')) { body.animator.hold('die', 0.1); body.held = 'die'; }
      f.x = w.position.x; f.y = -w.position.z; f.z = w.position.y;
    }
  }

  /** A shot was fired at (x, z), game space: anyone sitting in a car within earshot gets out. */
  heard(x: number, z: number): void {
    for (const body of this.bodies) {
      const r = body.ride;
      if (r?.stage === 'seated' && Math.hypot(body.fighter.x - x, body.fighter.y + z) < HEAR) this.alarm(body);
    }
  }

  /** An opponent sitting in a car makes ready to get out: the driver first, the others after. */
  private alarm(body: Body): void {
    const r = body.ride!;
    if (body.fighter.side !== 'foe' || body.fighter.state === OUT || r.alert >= 0) return;
    r.alert = 0.25 + ONE_BY_ONE * r.seat;
  }

  /** The spot on the ground beside the door of `seat` (on the left for 0 and 2, the right for 1 and 3), in the world. As in driving.ts. */
  private door(car: Vehicle, seat: Seat, out: THREE.Vector3, side = seat % 2 ? 1 : -1): THREE.Vector3 {
    return car.object.localToWorld(out.set(side * (car.shape.halfWidth + 0.5), 0, this.row(car, seat)));
  }

  /** How far back the row of a seat is. */
  private row(car: Vehicle, seat: Seat): number {
    return seat < 2 ? car.shape.seat : car.shape.rear ?? car.shape.seat;
  }

  /** Where someone sits in `seat`, in the world: the feet, as the seated figure has them. */
  private chair(car: Vehicle, seat: Seat, out: THREE.Vector3): THREE.Vector3 {
    return car.object.localToWorld(out.set((seat % 2 ? 1 : -1) * 0.36, car.shape.sit, this.row(car, seat)));
  }

  private board(body: Body, car: Vehicle, seat: Seat): void {
    const f = body.fighter, w = body.walker, a = body.animator;
    f.riding = true;
    f.goal = null;
    f.target = null;
    f.trailing = false;
    f.state = CLOSE;
    f.drawn = false;
    a.armed = a.aiming = false;
    if (body.gun) body.gun.visible = false;
    body.wait = 0;
    w.setCarried(true);
    body.ride = { car, seat, stage: 'in', t: 0, length: a.length('enterCar') || 0.6, from: w.position.clone(), to: new THREE.Vector3(), alert: -1, condition: car.condition, health: f.health };
    if (a.has('enterCar')) { a.hold('enterCar', 0.15); body.held = 'enterCar'; }
  }

  /** Out by the door of the seat, or the other side's when something stands there, or over the boot. */
  private alight(body: Body): void {
    const r = body.ride!, car = r.car, a = body.animator, own = r.seat % 2 ? 1 : -1;
    const clear = (side: number): boolean => {
      const o = car.object.localToWorld(this.a.set(0, 1, this.row(car, r.seat))), d = this.b.set(side, 0, 0).applyQuaternion(car.object.quaternion);
      return this.physics.raycast(o.x, o.y, o.z, d.x, d.y, d.z, car.shape.halfWidth + 1, car.collider) === null;
    };
    const side = clear(own) ? own : clear(-own) ? -own : 0;
    const spot = side ? this.door(car, r.seat, this.a, side) : car.object.localToWorld(this.a.set(own * 0.6, 0, car.shape.halfLength + 0.7));
    const down = this.physics.raycast(spot.x, spot.y + 1.3, spot.z, 0, -1, 0, 4, car.collider);
    r.to.set(spot.x, down === null ? spot.y : spot.y + 1.3 - down, spot.z);
    r.stage = 'out';
    r.t = 0;
    r.length = Math.min(1.3, a.length('exitCar') || 0.6);
    if (a.has('exitCar')) { a.hold('exitCar', 0.1); body.held = 'exitCar'; }
  }

  /**
   * Someone getting into a car, sitting in it, or getting out: carried along with it, seen through its glass (step 12.5).
   * An opponent sitting there watches for the player (at px, pz) and gets out to fight.
   */
  private carry(body: Body, dt: number, px: number, pz: number): void {
    const r = body.ride!, car = r.car, f = body.fighter, w = body.walker, a = body.animator;
    r.t += dt;
    const seat = this.chair(car, r.seat, this.b);
    const p = this.a;
    // Sitting, nobody plays a motion: a hit only costs health.
    if (r.stage !== 'out') f.motion = null;
    let upright = false;
    if (r.stage === 'in') {
      const k = smooth(r.t / r.length);
      p.copy(r.from).lerp(seat, k);
      // (The figure passes through the side of the car, which has no door to open: out of sight meanwhile.)
      body.object.visible = k < 0.55 || k > 0.92;
      upright = k <= 0.92;
      if (r.t >= r.length) { r.stage = 'seated'; body.object.visible = true; upright = false; if (a.has('drive')) { a.hold('drive', 0.2); body.held = 'drive'; } }
    } else if (r.stage === 'seated') {
      p.copy(seat);
      body.object.visible = true;
      if (f.side === 'foe' && !f.officer && f.state !== OUT) {
        if (car.condition < r.condition - 0.004 || f.health < r.health || Math.hypot(f.x - px, f.y + pz) < NOTICE) this.alarm(body);
        r.condition = car.condition;
        r.health = f.health;
        if (r.alert >= 0 && (r.alert -= dt) <= 0 && Math.abs(car.speed) < STOPPED) { this.alight(body); f.target = 'player'; }
      }
    } else {
      const k = smooth(r.t / r.length);
      p.copy(seat).lerp(r.to, k);
      body.object.visible = k < 0.08 || k > 0.45;
      upright = true;
      if (r.t >= r.length) {
        body.ride = null;
        f.riding = false;
        body.object.visible = true;
        if (f.state === OUT) {
          // Knocked out in the crash: he lies where he got out, from now.
          body.down = true;
          f.since = 0;
          w.carry(dt, r.to.x, r.to.y, r.to.z, car.heading, 0);
        } else {
          w.setCarried(false);
          w.teleport(r.to.x, r.to.y, r.to.z, car.heading);
          a.hold(null, 0.2);
          body.held = null;
        }
        f.x = w.position.x; f.y = -w.position.z; f.z = w.position.y; f.heading = w.facing;
        body.object.rotation.set(0, -w.facing, 0);
        tuckLegs(body.humanoid, false);
        return;
      }
    }
    w.carry(dt, p.x, p.y, p.z, car.heading, 0);
    tuckLegs(body.humanoid, !upright);
    if (upright) body.object.rotation.set(0, -w.facing, 0);
    else {
      // Seated, the figure leans and pitches with the car; one who is out slumps forward and towards the middle of the car,
      // turning about the hips, so that nothing of him comes out through the side.
      const o = body.object;
      o.quaternion.copy(car.object.quaternion);
      if (f.state === OUT) {
        const hip = this.b.copy(HIP).multiplyScalar(o.scale.y).applyQuaternion(o.quaternion);
        o.position.add(hip);
        o.rotateX(-0.3).rotateZ((r.seat % 2 ? 1 : -1) * 0.22);
        o.position.sub(hip.copy(HIP).multiplyScalar(o.scale.y).applyQuaternion(o.quaternion));
      }
    }
    f.x = w.position.x;
    f.y = -w.position.z;
    f.z = w.position.y;
    f.heading = w.facing;
  }

  /** The pistol of an armed fighter: in the hand, raised when it aims, the kick of a shot and the reload. */
  private arm(body: Body): void {
    const f = body.fighter, a = body.animator, gun = body.gun;
    const drawn = f.drawn && f.state !== OUT;
    a.armed = drawn;
    a.aiming = drawn && f.state === AIM && f.reloadLeft <= 0;
    a.pitch = 0;
    if (f.firedNow) { a.fire(); f.firedNow = false; }
    if (f.reloadNow) { a.reload(); f.reloadNow = false; }
    if (!gun) return;
    const hand = body.humanoid?.right;
    gun.visible = drawn && !!hand;
    if (!gun.visible || !hand) return;
    body.object.updateMatrixWorld(true);
    const aim = a.aiming ? this.a.set(Math.sin(f.heading), 0, -Math.cos(f.heading)) : null;
    placeInHand(gun, hand, aim, 1);
  }

  /** Where a fighter's bullet leaves its pistol (game space): the muzzle, or the chest when the pistol is not drawn. */
  muzzle(f: Fighter, out = new THREE.Vector3()): THREE.Vector3 {
    const gun = this.bodies.find((b) => b.fighter === f)?.gun;
    if (gun?.visible) return gun.localToWorld(out.set(0, 0.018, -0.16));
    return out.set(f.x + Math.sin(f.heading) * 0.4, f.z + 1.35, -f.y - Math.cos(f.heading) * 0.4);
  }

  /**
   * A bullet flies from `from` along `direction` and would stop after `reach` metres: does it meet a fighter first?
   * The answer is how far it got and the hit itself, which is not made until `strike` is called (so that someone
   * nearer on the line, off the street, can be hit instead).
   */
  bullet(from: THREE.Vector3, direction: THREE.Vector3, reach: number, by: Fighter | 'player' = 'player'): { distance: number; strike: () => void } | null {
    let best = reach, who: Body | null = null, part: BodyPart = 'torso', mark: Strike | null = null;
    for (const body of this.bodies) {
      const f = body.fighter;
      // (Someone sitting in a car is struck only through its glass: the game lets the bullet on into the car only there.)
      if (f === by || f.state === OUT || (f.riding && body.ride?.stage !== 'seated')) continue;
      const ox = f.x - from.x, oy = f.z + 0.9 - from.y, oz = -f.y - from.z;
      const along = ox * direction.x + oy * direction.y + oz * direction.z;
      if (along < -2.5 || along > best + 2.5 || ox * ox + oy * oy + oz * oz - along * along > 6.5) continue;
      body.object.updateMatrixWorld(true);
      const s = bodyStrike(body.humanoid, body.object.scale.y, from, direction, best);
      if (s) { best = s.distance; who = body; part = s.part; mark = s; }
    }
    if (!who) return null;
    const hit = who.fighter, wound = mark!;
    return {
      distance: best,
      strike: () => {
        this.sim.shot(hit, part, by);
        if (who!.wounds.length < WOUNDS) who!.wounds.push({ bone: wound.bone, at: wound.bone.worldToLocal(wound.point.clone()), out: wound.bone.worldToLocal(wound.point.clone().add(wound.normal)) });
      },
    };
  }

  /** Opponents standing within `reach` of (x, map y) and not more than 1.2 m above or below `z`: for the player's fists, which leave friends alone. */
  near(x: number, y: number, z: number, reach: number): Fighter[] {
    return this.sim.fighters.filter((f) => f.state !== OUT && f.side === 'foe' && !f.riding && Math.hypot(f.x - x, f.y - y) < reach && Math.abs(f.z - z) <= 1.2);
  }
}

/** Was the motion being held a punch or a reel that has not finished yet? Guard waits for it. */
function swinging(held: StateName | null, a: Animator): boolean {
  if (held !== 'jab' && held !== 'cross' && held !== 'hitHead' && held !== 'hitChest') return false;
  const action = a.mixer.existingAction(a.motions[held]!.clip);
  return !!action && action.time < action.getClip().duration * 0.92;
}

const sa = new THREE.Vector3(), sb = new THREE.Vector3();
const UP_Z = new THREE.Vector3(0, 0, 1);

/** Where a bullet met a body: how far along, which part, the bone of that length of the body, and the spot and the way out from it (game space). */
export interface Strike { distance: number; part: BodyPart; bone: THREE.Object3D; point: THREE.Vector3; normal: THREE.Vector3 }

/**
 * Where a bullet's line first meets a body posed as its bones are now (their world matrices must be up to date),
 * within `reach` metres: how far, and which part. `scale` is the figure's size. Used for the player too (step 12.2).
 */
export function bodyStrike(h: Humanoid | null, scale: number, from: THREE.Vector3, direction: THREE.Vector3, reach: number): Strike | null {
  let best = reach, hit: Segment | null = null;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const seg of segments(h)) {
    sa.setFromMatrixPosition(seg.from.matrixWorld);
    if (seg.to) sb.setFromMatrixPosition(seg.to.matrixWorld);
    // The head: from the bone up past the crown.
    else sb.set(0, 0.2 * scale, 0).add(sa);
    const d = rayCapsule(from, direction, sa, sb, seg.r * scale);
    if (d < best) { best = d; hit = seg; a.copy(sa); b.copy(sb); }
  }
  if (!hit) return null;
  // The way out from the body there: from the nearest point of the bone's line to where the bullet met it.
  const point = from.clone().addScaledVector(direction, best), ab = b.sub(a), k = Math.max(0, Math.min(1, point.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
  const normal = point.clone().sub(a.addScaledVector(ab, k));
  if (normal.lengthSq() < 1e-10) normal.copy(direction).negate();
  normal.normalize().multiplyScalar(0.05);
  return { distance: best, part: hit.part, bone: hit.from, point, normal };
}

const segmentCache = new WeakMap<Humanoid, Segment[]>();

/** The lengths of the body a bullet can strike, as in crowd.ts. */
function segments(h: Humanoid | null): Segment[] {
  if (!h) return [];
  let s = segmentCache.get(h);
  if (s) return s;
  s = [];
  const trunk = [h.hips, ...h.spine, h.neck[0] ?? h.head];
  for (let i = 1; i < trunk.length; i++) s.push({ from: trunk[i - 1], to: trunk[i], r: 0.16, part: 'torso' });
  s.push({ from: h.left.upperLeg, to: h.right.upperLeg, r: 0.12, part: 'torso' });
  s.push({ from: h.head, to: null, r: 0.105, part: 'head' });
  for (const l of [h.left, h.right]) {
    s.push({ from: l.upperArm, to: l.lowerArm, r: 0.055, part: 'arm' }, { from: l.lowerArm, to: l.hand, r: 0.045, part: 'arm' });
    s.push({ from: l.upperLeg, to: l.lowerLeg, r: 0.085, part: 'leg' }, { from: l.lowerLeg, to: l.foot, r: 0.06, part: 'leg' });
  }
  segmentCache.set(h, s);
  return s;
}

/** How far along a line (from `o`, the way `u` points, which is of length 1) it enters a capsule from `a` to `b` of radius `r`; Infinity if it misses. */
function rayCapsule(o: THREE.Vector3, u: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number): number {
  const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z, wx = o.x - a.x, wy = o.y - a.y, wz = o.z - a.z;
  const B = u.x * vx + u.y * vy + u.z * vz, C = vx * vx + vy * vy + vz * vz, D = u.x * wx + u.y * wy + u.z * wz, E = vx * wx + vy * wy + vz * wz;
  const den = C - B * B;
  const k = Math.max(0, Math.min(1, den > 1e-9 ? (E - B * D) / den : 0));
  const t = (k * vx - wx) * u.x + (k * vy - wy) * u.y + (k * vz - wz) * u.z;
  if (t <= 0) return Infinity;
  const qx = a.x + k * vx, qy = a.y + k * vy, qz = a.z + k * vz;
  const d2 = (o.x + u.x * t - qx) ** 2 + (o.y + u.y * t - qy) ** 2 + (o.z + u.z * t - qz) ** 2;
  if (d2 >= r * r) return Infinity;
  return Math.max(0, t - Math.sqrt(r * r - d2));
}

/** Gives every corner of the model a `part` (skin, shirt, trousers…), as the crowd's model has, for `clothes` to colour. */
function markParts(figure: Figure): void {
  const rig = figure.rig, partOf = bodyParts(rig.humanoid);
  rig.rest();
  rig.object.updateMatrixWorld(true);
  const headY = rig.humanoid ? new THREE.Vector3().setFromMatrixPosition(rig.humanoid.head.matrixWorld) : null;
  const v = new THREE.Vector3();
  let top = 0;
  const heads: { g: THREE.BufferAttribute; i: number; y: number; z: number }[] = [];
  for (const mesh of rig.meshes) {
    const g = mesh.geometry, P = g.getAttribute('position'), J = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight');
    const part = new THREE.Float32BufferAttribute(new Float32Array(P.count), 1);
    for (let i = 0; i < P.count; i++) {
      let a = 0;
      for (let k = 1; k < 4; k++) if (W.getComponent(i, k) > W.getComponent(i, a)) a = k;
      const what = partOf(mesh.skeleton.bones[J.getComponent(i, a)]);
      part.setX(i, what);
      v.fromBufferAttribute(P as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
      top = Math.max(top, v.y);
      if (what === HAIR) heads.push({ g: part, i, y: v.y, z: v.z });
    }
    g.setAttribute('part', part);
  }
  // The head is all "hair" so far: below the hairline it is skin. Hair covers the crown, and comes lower at the back (the figure faces -z).
  if (headY) for (const h of heads) {
    const up = (h.y - headY.y) / Math.max(0.05, top - headY.y), back = h.z - headY.z;
    if (!(up > 0.66 || (back > 0.01 && up > 0.3))) h.g.setX(h.i, SKIN);
  }
}

/** A material that colours the model's parts as `dress` says. */
function clothes(dress: Dress): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85 });
  const part: Node = attribute('part', 'float');
  const is = (k: number): Node => step(k - 0.5, part).mul(step(part, k + 0.5));
  const c = (hex: string): Node => uniform(new THREE.Color(hex));
  const shirt = c(dress.shirt), skin = c(dress.skin);
  const color: Node = skin.mul(is(SKIN)).add(shirt.mul(is(SHIRT))).add(c(dress.trousers).mul(is(TROUSERS))).add(c('#0d0b0a').mul(is(SHOES)))
    .add(c(dress.hair).mul(is(HAIR))).add(mix(shirt, skin, dress.shortSleeves ? 1 : 0).mul(is(FOREARM)));
  m.colorNode = color;
  return lit(m, color);
}
