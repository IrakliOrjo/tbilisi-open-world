// The yard's fence and gate (the chairs story, 12 Dec 2026). A low fence of green iron bars runs from the corner of
// the garages past the two trees to the road along the south of the yard, between the dirt where the cars stand and
// the yard itself; in its middle is a gate one leaf wide. The fence is solid; the leaf is not: it swings away from
// the player as he walks up to it and falls to behind him. A scene may hold it open or shut (`held`).
import * as THREE from 'three/webgpu';
import { box, paint } from './bench.ts';
import type { Physics } from './physics.ts';
import type { World } from './world.ts';

/**
 * The fence's line, map metres (measured 12 Dec 2026 in the game): from the garages' south-east corner to the trunk
 * of the first tree, then on to the second; the gate's opening lies `from` to `to` metres along the second stretch,
 * hinged at its north post.
 */
const LINE = [{ x: -2969.2, y: 1638.0 }, { x: -2967.55, y: 1636.75 }, { x: -2966.72, y: 1630.35 }];
const GATE = { from: 2.6, to: 3.8 };
const HEIGHT = 1.12, BAR = 0.11, POSTS = 1.5;
/** The player opens it from this near its middle, m; how far it swings, radians, and how fast, radians a second. */
const NEAR = 1.9, SWING = 1.75, SPEED = 2.6;

const along = (a: { x: number; y: number }, b: { x: number; y: number }, s: number): { x: number; y: number } => {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: a.x + ((b.x - a.x) * s) / d, y: a.y + ((b.y - a.y) * s) / d };
};

/** The gate's hinge and latch posts and its middle, map metres: marks for the scenes that pass through it. */
export const YARD_GATE = { hinge: along(LINE[1], LINE[2], GATE.from), latch: along(LINE[1], LINE[2], GATE.to), middle: along(LINE[1], LINE[2], (GATE.from + GATE.to) / 2) };

export class YardGate {
  /** A scene holds it open (true) or shut (false); null: it minds the player. */
  held: boolean | null = null;
  /** How far open it is, radians: negative to the west (the cars' side), positive into the yard. */
  angle = 0;
  private side = -1;
  private leaf: THREE.Group | null = null;
  private base = 0;
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly physics: Physics;

  constructor(scene: THREE.Scene, world: World, physics: Physics) {
    this.scene = scene;
    this.world = world;
    this.physics = physics;
  }

  /** Whether it stands open (all but). */
  get open(): boolean {
    return Math.abs(this.angle) > SWING - 0.1;
  }

  private ground(x: number, y: number): number {
    const top = this.world.heightAt(x, -y) + 3, hit = this.physics.raycast(x, top, -y, 0, -1, 0, 8, undefined, true);
    return hit === null ? top - 3 : top - hit;
  }

  /** Bars between two points (map metres), each end standing on its own ground: posts, two rails, the bars. Along the group's +x. */
  private panel(a: { x: number; y: number }, b: { x: number; y: number }, iron: THREE.Material, posts: boolean): THREE.Group {
    const g = new THREE.Group(), length = Math.hypot(b.x - a.x, b.y - a.y), ga = this.ground(a.x, a.y), gb = this.ground(b.x, b.y);
    const add = (w: number, h: number, d: number, x: number, y: number): void => {
      const m = new THREE.Mesh(box, iron);
      m.scale.set(w, h, d);
      m.position.set(x, y, 0);
      m.castShadow = true;
      g.add(m);
    };
    if (posts) for (const x of [0, length]) add(0.06, HEIGHT + 0.08, 0.06, x, (HEIGHT + 0.08) / 2);
    for (const y of [0.16, HEIGHT - 0.06]) add(length, 0.035, 0.035, length / 2, y);
    const n = Math.max(1, Math.round(length / BAR));
    for (let i = 1; i < n; i++) add(0.018, HEIGHT - 0.1, 0.018, (i * length) / n, HEIGHT / 2 + 0.03);
    g.position.set(a.x, ga, -a.y);
    // (The group's +x lies along the panel: east is +x, north is -z; it leans with the ground.)
    g.rotation.set(0, Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(gb - ga, length), 'YZX');
    return g;
  }

  private build(): boolean {
    if (LINE.some((p) => this.world.groundState(p.x, -p.y) !== 'ready')) return false;
    const iron = paint('#2f4a35', 0.55, 0.3);
    const stretch = (a: { x: number; y: number }, b: { x: number; y: number }): void => {
      const length = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(length / POSTS));
      for (let i = 0; i < n; i++) this.scene.add(this.panel(along(a, b, (i * length) / n), along(a, b, ((i + 1) * length) / n), iron, true));
      const mid = along(a, b, length / 2), ground = this.ground(mid.x, mid.y);
      this.physics.addBox(mid.x, ground + HEIGHT / 2, -mid.y, length / 2, HEIGHT / 2, 0.04, Math.atan2(b.y - a.y, b.x - a.x));
    };
    stretch(LINE[0], LINE[1]);
    stretch(LINE[1], YARD_GATE.hinge);
    stretch(YARD_GATE.latch, LINE[2]);
    // The leaf: hung on the hinge post, a hand's breadth short of the latch post.
    const h = YARD_GATE.hinge, l = along(h, YARD_GATE.latch, GATE.to - GATE.from - 0.07);
    this.leaf = this.panel(along(h, l, 0.05), l, iron, false);
    this.leaf.position.set(h.x, this.ground(h.x, h.y) + 0.04, -h.y);
    this.base = this.leaf.rotation.y;
    this.scene.add(this.leaf);
    return true;
  }

  /** Each frame. `player`: where he is, map metres, and whether on foot; `others`: the story's people on foot. */
  update(dt: number, player: { x: number; y: number; onFoot: boolean }, others: Iterable<{ x: number; y: number }> = []): void {
    if (!this.leaf && !this.build()) return;
    const m = YARD_GATE.middle, h = YARD_GATE.hinge, l = YARD_GATE.latch;
    // Shut, it takes the side to open to: away from the player (the side of the line he is not on).
    if (Math.abs(this.angle) < 0.02) this.side = (l.x - h.x) * (player.y - h.y) - (l.y - h.y) * (player.x - h.x) > 0 ? -1 : 1;
    // (It opens for the people of the story too, when they walk through it by themselves.)
    let near = player.onFoot && Math.hypot(player.x - m.x, player.y - m.y) < NEAR;
    if (!near) for (const o of others) if (Math.hypot(o.x - m.x, o.y - m.y) < NEAR * 0.7) { near = true; break; }
    const open = this.held ?? near;
    // (A scene's gate is pulled open towards the player; left to itself it swings away from him.)
    const want = open ? (this.held ? -this.side : this.side) * SWING : 0;
    this.angle += Math.sign(want - this.angle) * Math.min(Math.abs(want - this.angle), SPEED * dt);
    this.leaf!.rotation.y = this.base + this.angle;
  }
}
