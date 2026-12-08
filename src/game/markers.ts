// Step 10.4: markers and the route line. A marker is a column of light standing
// where something starts or ends, with the same spot on the minimap. One
// marker at a time can be the target: a line then runs along the streets from
// the player to it, on the ground and on the minimap, and is found again
// whenever the player leaves it or gets into a car or out of one.
import * as THREE from 'three/webgpu';
import type { Blip, Minimap } from './minimap.ts';
import type { Router, Way } from './route.ts';

/** How tall a column is and how wide, metres. Small ones are for shops: they show only near by. */
const TALL = 60, LOW = 2.4, RADIUS = 1.1;
/** How far the line runs ahead on the ground, metres; the minimap shows all of it. */
const AHEAD = 450;
/** Straying further than this from the line (metres) finds it again: at the wheel, on foot. */
const STRAY_CAR = 22, STRAY_FOOT = 14;
/** The ground line: how wide and how high above the road, metres. */
const LINE_WIDTH = 0.9, LINE_LIFT = 0.18;

export interface MarkerOptions {
  x: number;
  y: number;
  /** CSS colour of the column and the map mark. */
  colour?: string;
  /** A letter in the map mark, e.g. "T" for Tako. */
  letter?: string;
  /** A low column, seen only within 80 m: for shops and such. */
  low?: boolean;
  /** Only the ring on the ground, no column: for a spot with something of its own to see (a kiosk, step 12.4). */
  flat?: boolean;
  /** Called once when the player comes within `reach` metres. */
  onReach?: () => void;
  reach?: number;
}

export interface Marker extends MarkerOptions {
  readonly object: THREE.Object3D;
  readonly blip: Blip;
}

/** A soft column of light: bright at the foot, fading upward. Additive, so it glows at night and stays faint by day. */
function columnMaterial(colour: THREE.Color, height: number): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  // Row 0 is the top of the column. Tall columns fade fast at first and keep a faint glow far up.
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(height > 10 ? 0.55 : 0.3, 'rgba(255,255,255,0.18)');
  g.addColorStop(height > 10 ? 0.96 : 0.85, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0.95)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ color: colour, alphaMap: map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
}

export class Markers {
  readonly list: Marker[] = [];
  /** The marker the line leads to, or null. */
  private target: Marker | null = null;
  private way: Way | null = null;
  /** How the player was moving when the line was found: a change finds it again. */
  private wayDriving = false;
  private lastSearch = -Infinity;
  private clock = 0;
  private readonly line: THREE.Mesh;
  /** How far along the way the player was when the ground line was last built, metres. */
  private builtAt = -Infinity;
  /** Ways found since the game began: for the checks. */
  found = 0;

  private readonly scene: THREE.Scene;
  private readonly minimap: Minimap;
  private readonly router: Router | null;
  private readonly heightAt: (x: number, z: number) => number;

  constructor(scene: THREE.Scene, minimap: Minimap, router: Router | null, heightAt: (x: number, z: number) => number) {
    this.scene = scene;
    this.minimap = minimap;
    this.router = router;
    this.heightAt = heightAt;
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f2c14e'), transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), m);
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.line.renderOrder = 2;
    scene.add(this.line);
  }

  add(o: MarkerOptions): Marker {
    const colour = new THREE.Color(o.colour ?? '#f2c14e');
    const height = o.low ? LOW : TALL;
    const group = new THREE.Group();
    const column = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS, RADIUS, height, 28, 1, true), columnMaterial(colour, height));
    column.position.y = height / 2;
    // A ring on the ground marks the spot to stand on.
    const ring = new THREE.Mesh(new THREE.RingGeometry(RADIUS * 0.82, RADIUS * 1.05, 40), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    column.visible = !o.flat;
    group.add(column, ring);
    group.position.set(o.x, this.heightAt(o.x, -o.y), -o.y);
    group.renderOrder = 3;
    this.scene.add(group);
    const blip: Blip = { x: o.x, y: o.y, colour: o.colour ?? '#f2c14e', letter: o.letter, edge: false };
    this.minimap.blips.push(blip);
    const marker: Marker = { ...o, object: group, blip };
    this.list.push(marker);
    return marker;
  }

  remove(m: Marker): void {
    const i = this.list.indexOf(m);
    if (i < 0) return;
    this.list.splice(i, 1);
    this.scene.remove(m.object);
    m.object.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    const b = this.minimap.blips.indexOf(m.blip);
    if (b >= 0) this.minimap.blips.splice(b, 1);
    if (this.target === m) this.lead(null);
  }

  /** Moves a marker (one that keeps over somebody: step 15.8). */
  move(m: Marker, x: number, y: number, height = this.heightAt(x, -y)): void {
    m.x = m.blip.x = x;
    m.y = m.blip.y = y;
    m.object.position.set(x, height, -y);
  }

  /** Leads the line to a marker, or (null) takes it away. The target's map mark stays on the rim when off the map. */
  lead(m: Marker | null): void {
    if (this.target) this.target.blip.edge = false;
    this.target = m;
    if (m) m.blip.edge = true;
    this.way = null;
    this.lastSearch = -Infinity;
    this.minimap.route = null;
    this.line.visible = false;
  }

  get leading(): Marker | null {
    return this.target;
  }

  /** The way being shown, for the checks. */
  get route(): Way | null {
    return this.way;
  }

  /** Each frame. (x, y) is the player in map metres; `heading` the way the car points, when driving. */
  update(dt: number, x: number, y: number, driving: boolean, heading: number): void {
    this.clock += dt;
    // Columns breathe a little, and a low one shows only near by.
    for (const m of this.list) {
      const d = Math.hypot(m.x - x, m.y - y);
      m.object.visible = !m.low || d < 80 || m === this.target;
      const pulse = 1 + 0.06 * Math.sin(this.clock * 3);
      m.object.scale.set(pulse, 1, pulse);
      if (m.onReach && d <= (m.reach ?? 2.2)) {
        const f = m.onReach;
        m.onReach = undefined;
        f();
      }
    }
    const t = this.target;
    if (!t || !this.router) return;

    // Find the way again when there is none, when the player has left it, or when they get in or out of a car.
    let along = 0, off = Infinity;
    if (this.way) ({ along, off } = this.where(x, y));
    const stray = driving ? STRAY_CAR : STRAY_FOOT;
    if ((!this.way || off > stray || driving !== this.wayDriving) && this.clock - this.lastSearch > 1) {
      this.lastSearch = this.clock;
      this.wayDriving = driving;
      this.way = this.router.find(x, y, t.x, t.y, driving, heading);
      this.found++;
      this.builtAt = -Infinity;
      if (this.way) ({ along } = this.where(x, y));
    }
    if (!this.way) { this.minimap.route = null; this.line.visible = false; return; }
    if (Math.abs(along - this.builtAt) > 4) this.build(along);
  }

  /** How far along the way the nearest point to the player is, and how far off it they are. Looks only at the first 600 m. */
  private where(x: number, y: number): { along: number; off: number } {
    const p = this.way!.pts;
    let best = Infinity, at = 0, run = 0;
    for (let k = 3; k < p.length && run < 600; k += 3) {
      const ax = p[k - 3], ay = p[k - 2], bx = p[k], by = p[k + 1];
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      const u = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (len * len))) : 0;
      const d = Math.hypot(ax + dx * u - x, ay + dy * u - y);
      if (d < best) { best = d; at = run + u * len; }
      run += len;
    }
    return { along: at, off: best };
  }

  /** The ground line and the map line from `from` metres along the way onward. */
  private build(from: number): void {
    this.builtAt = from;
    const p = this.way!.pts;
    // The points still ahead, starting exactly where the player is along the way.
    const ahead: number[] = [];
    let run = 0;
    for (let k = 3; k < p.length; k += 3) {
      const len = Math.hypot(p[k] - p[k - 3], p[k + 1] - p[k - 2]);
      if (run + len >= from) {
        if (!ahead.length) {
          const u = len > 0 ? (from - run) / len : 0;
          ahead.push(p[k - 3] + (p[k] - p[k - 3]) * u, p[k - 2] + (p[k + 1] - p[k - 2]) * u, p[k - 1] + (p[k + 2] - p[k - 1]) * u);
        }
        ahead.push(p[k], p[k + 1], p[k + 2]);
      }
      run += len;
    }
    this.minimap.route = ahead.filter((_, i) => i % 3 !== 2);

    // On the ground: a flat band, its points every two metres or so, lifted over the road. Only the first AHEAD metres.
    const pos: number[] = [], idx: number[] = [];
    let done = 0;
    const put = (x: number, y: number, z: number, nx: number, ny: number): void => {
      const n = pos.length / 3;
      // Lanes carry their height; the last bit off the street sits on the ground.
      const h = Math.max(z, this.heightAt(x, -y)) + LINE_LIFT;
      pos.push(x + nx * LINE_WIDTH / 2, h, -(y + ny * LINE_WIDTH / 2), x - nx * LINE_WIDTH / 2, h, -(y - ny * LINE_WIDTH / 2));
      if (n >= 2) idx.push(n - 2, n - 1, n, n - 1, n + 1, n);
    };
    for (let k = 3; k < ahead.length && done < AHEAD; k += 3) {
      const ax = ahead[k - 3], ay = ahead[k - 2], az = ahead[k - 1], bx = ahead[k], by = ahead[k + 1], bz = ahead[k + 2];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.01) continue;
      const nx = -(by - ay) / len, ny = (bx - ax) / len;
      const steps = Math.max(1, Math.ceil(len / 2));
      // The band starts a couple of metres ahead of the player, not under their feet.
      for (let i = k === 3 ? 0 : 1; i <= steps; i++) {
        const u = i / steps;
        if (done + u * len < 2.5) continue;
        put(ax + (bx - ax) * u, ay + (by - ay) * u, az + (bz - az) * u, nx, ny);
      }
      done += len;
    }
    // A new shape each time (a few hundred points); the old one is let go.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.line.geometry.dispose();
    this.line.geometry = g;
    this.line.visible = idx.length > 0;
  }
}
