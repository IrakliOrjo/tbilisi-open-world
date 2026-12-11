// Step 15.3: the named people of the story and what each does when no mission
// needs them. Tako stands beside the mark in her garage's yard and looks at the
// player when he comes near; Nika walks the length of Chavchavadze Avenue and
// back; Temo dzia sits on his bench in the courtyard; Vano stands by his marker
// at the end of Dariali Lane (step 16.1). All are the same kind of actor
// (actor.ts), and anybody on the list in people.ts can be taken by name: those
// with no model yet come as a stand-in under their name. A mission takes one by name, tells them what to do,
// and gives them back when it is over.
import type * as THREE from 'three/webgpu';
import { Actor } from './actor.ts';
import type { Other, Streets } from './actor.ts';
import { SEAT, buildBench, buildChair } from './bench.ts';
import type { Physics } from './physics.ts';
import { CHAIR_SPACE, storyPlace } from './spots.ts';
import { buildVanoCar } from './vanoCar.ts';
import type { World } from './world.ts';

/** Where Tako stands, map metres from the garage's mark (x east, y north), clear of a car driven onto it; she looks at the player from this close. */
export const TAKO_FROM_MARK = { x: 0, y: -3.6 };
const TAKO_LOOKS = 14;
/** Step 16.1: where Vano stands, map metres from his marker: at the corner of his car's open boot (vanoCar.ts), out of the way of whoever comes up to it. */
export const VANO_FROM_MARK = { x: -1.1, y: 1.7 };
/** The two ends of Nika's walk, map metres, and how long he stands at each, s. */
export const NIKA_FROM = { x: -2784, y: 1827 };
export const NIKA_TO = { x: -1986, y: 1799 };
const NIKA_REST = 4;
/** The bench's middle stands this far behind the courtyard's resting spot and faces it; Temo sits this far from its middle (to his left). */
const BENCH_BACK = 1.7, TEMO_PLACE = 0.42;

/** What somebody does when left to themselves: `begin` puts them where they belong, `update` runs each frame. */
interface Routine { begin(a: Actor): void; update?(a: Actor, dt: number): void }

export class Cast {
  readonly actors = new Map<string, Actor>();
  /** Told of each actor's maker as they load, for the credits line. */
  onCredit: ((credit: string) => void) | null = null;
  private readonly loading = new Map<string, Promise<Actor | null>>();
  private readonly routines = new Map<string, Routine>();
  /** Those a mission has taken: their routine waits. */
  private readonly taken = new Set<string>();
  private bench: THREE.Group | null = null;
  private chair: THREE.Group | null = null;
  private vanoCar: THREE.Group | null = null;
  /** What Vano's car reflects (streetEnvironment.ts), given by main.ts before the car is built. */
  reflections: THREE.Texture | null = null;
  /** Everybody on foot just now, the player among them: whoever walks steps round the rest (Actor.others). */
  readonly afoot: Other[] = [];
  /** Those of the cast standing still, for the people of the street to step round. */
  readonly standing: { x: number; y: number; z: number }[] = [];
  private readonly player = { id: '~player', x: 0, y: 0, walking: true };

  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly physics: Physics;
  private readonly streets: Streets;

  constructor(scene: THREE.Scene, world: World, physics: Physics, streets: Streets) {
    this.scene = scene;
    this.world = world;
    this.physics = physics;
    this.streets = streets;
    const mark = storyPlace('tako'), yard = storyPlace('courtyard');
    const tx = mark.x + TAKO_FROM_MARK.x, ty = mark.y + TAKO_FROM_MARK.y;
    this.routines.set('tako', {
      begin: (a) => {
        a.place(tx, ty, Math.atan2(mark.x - tx, mark.y - ty));
        a.face(() => { const p = streets.player(); return Math.hypot(p.x - a.x, p.y - a.y) < TAKO_LOOKS ? p : null; });
      },
    });
    const boot = storyPlace('vano'), vx = boot.x + VANO_FROM_MARK.x, vy = boot.y + VANO_FROM_MARK.y;
    this.routines.set('vano', {
      begin: (a) => {
        a.place(vx, vy, Math.atan2(boot.x - vx, boot.y - vy));
        a.face(() => { const p = streets.player(); return Math.hypot(p.x - a.x, p.y - a.y) < TAKO_LOOKS ? p : null; });
      },
      // His car is built with him, once its model and its ground have loaded.
      update: () => { this.vanoCar ??= buildVanoCar(scene, world, physics, this.reflections); },
    });
    let nikaTo = NIKA_TO;
    this.routines.set('nika', {
      begin: (a) => { a.place(NIKA_FROM.x, NIKA_FROM.y, 0); a.face(null); nikaTo = NIKA_TO; a.walkTo(nikaTo.x, nikaTo.y); },
      update: (a) => {
        if (a.walking || a.idle < NIKA_REST) return;
        nikaTo = nikaTo === NIKA_TO ? NIKA_FROM : NIKA_TO;
        a.walkTo(nikaTo.x, nikaTo.y);
      },
    });
    const bh = (yard.heading * Math.PI) / 180, bx = yard.x - Math.sin(bh) * BENCH_BACK, by = yard.y - Math.cos(bh) * BENCH_BACK;
    this.routines.set('temo', {
      begin: () => {},
      update: (a) => {
        // The bench is built with him, once its ground has loaded; then he sits.
        this.bench ??= buildBench(scene, world, physics, bx, by, bh);
        if (this.bench && !a.sitting) { a.sit(this.bench, TEMO_PLACE, SEAT); a.face(null); }
      },
    });
    for (const id of this.routines.keys()) void this.get(id);
  }

  /** The actor of that name, loading them the first time; null if they cannot be loaded. */
  get(id: string): Promise<Actor | null> {
    let p = this.loading.get(id);
    if (!p) {
      p = Actor.load(id, this.scene, this.world, this.physics, this.streets).then((a) => {
        this.actors.set(id, a);
        a.others = () => this.afoot;
        if (a.credit) this.onCredit?.(a.credit);
        this.routines.get(id)?.begin(a);
        // Taken by a mission before they had loaded: they stand where their day begins, until the mission moves them.
        if (this.taken.has(id)) { a.place(a.x, a.y, a.facing); a.face(null); }
        return a;
      }, (e) => { console.warn(`${id} could not be loaded.`, e); return null; });
      this.loading.set(id, p);
    }
    return p;
  }

  /** A mission takes somebody: their routine waits until `release`. */
  take(id: string): void {
    this.taken.add(id);
    void this.get(id);
  }

  /** The mission is over: everybody goes back to what they do. */
  release(): void {
    for (const id of this.taken) {
      const a = this.actors.get(id), r = this.routines.get(id);
      if (!a) continue;
      // (Somebody with no routine of their own is seen no more.)
      if (r) r.begin(a); else { a.place(a.x, a.y, a.facing); a.object.visible = false; }
    }
    this.taken.clear();
  }

  /** The player is getting in at the wheel of a car: whoever of the cast sits there gets out. */
  makeRoom(car: Parameters<Actor['makeRoom']>[0]): void {
    for (const a of this.actors.values()) a.makeRoom(car, 0);
  }

  update(dt: number): void {
    // The chair that keeps the parking space in the yard (mission 1), once its ground has loaded.
    if (!this.chair) {
      const c = CHAIR_SPACE, h = (c.heading * Math.PI) / 180;
      this.chair = buildChair(this.scene, this.world, this.physics, c.x + Math.sin(h) * c.chairAhead, c.y + Math.cos(h) * c.chairAhead, h);
    }
    this.afoot.length = this.standing.length = 0;
    const p = this.streets.player();
    if (p.onFoot) { this.player.x = p.x; this.player.y = p.y; this.afoot.push(this.player); }
    for (const a of this.actors.values()) {
      if (!a.object.visible || a.riding || a.sitting) continue;
      this.afoot.push(a);
      if (!a.walking) this.standing.push(a);
    }
    for (const [id, a] of this.actors) {
      if (!this.taken.has(id)) this.routines.get(id)?.update?.(a, dt);
      a.update(dt);
    }
  }
}
