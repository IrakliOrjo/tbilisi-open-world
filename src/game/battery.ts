// Step S1.4: the taxi is electric. Its battery falls with every metre driven; a gauge by the car's bar shows it.
// Chargers stand at set places by the kerb (a green mark on the map): stop beside one and E charges, which takes
// time and costs money by how much went in. Empty, the motor gives nothing and the car rolls to a stop; whoever is
// riding gets out without paying, and a tow truck (E) brings the car to the nearest charger for a price.
import * as THREE from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { lit, nightAmount } from './light.ts';
import type { Markers } from './markers.ts';
import { lari } from './money.ts';
import type { Money } from './money.ts';
import type { Physics } from './physics.ts';
import type { Action, Actions } from './spots.ts';
import type { Vehicle } from './vehicle.ts';
import type { Words } from './words.ts';
import type { World } from './world.ts';

/**
 * How far a full battery goes, metres (a measured day is some 6 km, so a charge lasts two days and a bit); what a
 * full charge costs, lari; how fast it fills, share a second (full in 40 s); below what share the driver is warned;
 * what the tow truck costs and how much charge it leaves the car with.
 */
export const BATTERY = { range: 15000, full: 3, rate: 1 / 40, low: 0.15, tow: 6, towLeaves: 0.1 };

export interface Charger {
  /** Where the post stands on the pavement, and the spot in the lane beside it, map metres; the way the lane runs, degrees. */
  x: number;
  y: number;
  laneX: number;
  laneY: number;
  heading: number;
  street: string;
}

/** Picked on 14 Dec 2026 with the search that finds a passenger's kerb: pavement beside the lane, no parked car between. */
export const CHARGERS: Charger[] = [
  { x: -4039.4, y: 2034.1, laneX: -4038.6, laneY: 2041.6, heading: 98, street: 'Ilia Chavchavadze Avenue' },
  { x: -3112.5, y: 1878.7, laneX: -3113.3, laneY: 1871.3, heading: -81, street: 'Ilia Chavchavadze Avenue' },
  { x: -2963.3, y: 1579.9, laneX: -2962.6, laneY: 1586.8, heading: 96, street: 'Irakli Abashidze Street' },
  { x: -2272, y: 1745.8, laneX: -2270.2, laneY: 1739.8, heading: -108, street: 'Ilia Chavchavadze Avenue' },
];

/** How near the lane spot the taxi must stand to charge, metres, and how slow, m/s. */
const REACH = 9, STILL = 1;

export class Battery {
  /** How full, 0 to 1. */
  level = 1;
  /** Charging now, and what this charge has cost so far, lari. */
  charging = false;
  cost = 0;
  /** Charges finished, tows called, and times the car ran empty: for the checks. */
  charges = 0;
  tows = 0;
  emptied = 0;
  /** Called when the battery runs empty with the car at a stand (once each time). */
  onEmpty: (() => void) | null = null;
  /** Called by the tow truck: put the taxi here (map metres, heading in degrees). */
  onTow: ((x: number, y: number, heading: number) => void) | null = null;
  /** Called when something worth saving has changed. */
  onChange: (() => void) | null = null;

  private readonly scene: THREE.Scene;
  private readonly physics: Physics;
  private readonly world: World;
  private readonly money: Money;
  private readonly words: Words;
  private readonly placed = new Set<Charger>();
  private readonly last = { x: 0, z: 0, set: false };
  private readonly gauge: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly note: HTMLElement;
  private shown = '';
  private warned = false;
  private told = false;
  private taxi: Vehicle | null = null;
  private atWheel = false;
  private readonly towAction: Action;

  constructor(scene: THREE.Scene, physics: Physics, world: World, markers: Markers, actions: Actions, money: Money, words: Words) {
    this.scene = scene;
    this.physics = physics;
    this.world = world;
    this.money = money;
    this.words = words;
    this.gauge = Object.assign(document.createElement('div'), { id: 'battery', hidden: true, title: 'The battery' });
    const bar = Object.assign(document.createElement('div'), { className: 'bar' });
    this.fill = document.createElement('div');
    this.note = document.createElement('span');
    bar.append(this.fill);
    this.gauge.append(Object.assign(document.createElement('span'), { className: 'label', textContent: 'Battery' }), bar, this.note);
    document.body.append(this.gauge);
    for (const c of CHARGERS) {
      markers.add({ x: c.laneX, y: c.laneY, colour: '#3ecf6a', letter: 'C', low: true });
      const a = actions.add({ x: c.laneX, y: c.laneY, reach: REACH, inCar: true, label: 'charge the battery', when: () => {
        a.label = this.charging ? 'stop charging' : `charge the battery (${lari(this.priceToFull)} to full)`;
        return this.ready && (this.charging || this.level < 0.995);
      }, act: () => this.toggle() });
    }
    // Empty, anywhere: the tow truck. The action stands where the taxi is.
    this.towAction = actions.add({ x: 0, y: 0, reach: 6, inCar: true, label: `call a tow truck to the nearest charger (${lari(BATTERY.tow)})`, when: () => this.ready && this.level <= 0 && !this.near(), act: () => this.tow() });
  }

  /** What filling it from here would cost, lari. */
  get priceToFull(): number {
    return Math.max(0.1, Math.round((1 - this.level) * BATTERY.full * 10) / 10);
  }

  /** At the wheel of the taxi, standing. */
  private get ready(): boolean {
    return this.atWheel && !!this.taxi && Math.abs(this.taxi.speed) < STILL;
  }

  /** The charger the taxi stands at, if any. */
  private near(): Charger | null {
    const o = this.taxi?.object.position;
    if (!o) return null;
    return CHARGERS.find((c) => Math.hypot(c.laneX - o.x, c.laneY + o.z) <= REACH) ?? null;
  }

  /** The charger nearest a spot, map metres. */
  nearest(x: number, y: number): Charger {
    return CHARGERS.reduce((a, c) => (Math.hypot(c.laneX - x, c.laneY - y) < Math.hypot(a.laneX - x, a.laneY - y) ? c : a));
  }

  /** Starts charging at the charger the taxi stands by, or stops and pays. */
  toggle(): void {
    if (this.charging) { this.stop(); return; }
    if (!this.ready || !this.near() || this.level >= 0.995) return;
    if (this.money.value < 0.1) { this.words.message('Taxi', 'The charger wants paying, and you have nothing on you.'); return; }
    this.charging = true;
    this.cost = 0;
  }

  /** Ends the charge and pays for what went in. */
  private stop(): void {
    if (!this.charging) return;
    this.charging = false;
    const cost = Math.min(this.money.value, Math.round(this.cost * 10) / 10);
    if (cost > 0) this.money.spend(cost, 'Charging');
    this.charges++;
    this.warned = this.level <= BATTERY.low;
    this.told = false;
    this.onChange?.();
  }

  /** The tow truck: the taxi is set down at the nearest charger with a little charge, and the bill is owed if it cannot be paid. */
  tow(): void {
    const o = this.taxi?.object.position;
    if (!o || this.level > 0) return;
    const c = this.nearest(o.x, -o.z);
    this.money.charge(BATTERY.tow, 'Tow truck');
    this.level = BATTERY.towLeaves;
    this.tows++;
    this.told = false;
    this.onTow?.(c.laneX, c.laneY, c.heading);
    this.last.set = false;
    this.words.message('Taxi', `The tow truck left you at the charger on ${c.street}.`);
    this.onChange?.();
  }

  /** Puts the level back as it was saved (a save from before has none: full). */
  restore(level: number | undefined): void {
    this.level = Math.min(1, Math.max(0, level ?? 1));
    this.charging = false;
    this.warned = this.level <= BATTERY.low;
    this.told = this.level <= 0;
    this.last.set = false;
  }

  /** Call every frame, after the rides. `atWheel`: the player is driving the taxi. `visible`: the screen's panels show. */
  update(dt: number, taxi: Vehicle | null, atWheel: boolean, visible: boolean): void {
    this.taxi = taxi;
    this.atWheel = atWheel;
    for (const c of CHARGERS) {
      if (this.placed.has(c) || this.world.groundState(c.x, -c.y) !== 'ready') continue;
      this.placed.add(c);
      this.build(c);
    }
    if (taxi) {
      const o = taxi.object.position;
      this.towAction.x = o.x;
      this.towAction.y = -o.z;
      // Every metre driven takes its share. (A jump is no driving: being put somewhere else takes nothing.)
      const step = this.last.set ? Math.hypot(o.x - this.last.x, o.z - this.last.z) : 0;
      if (atWheel && step < 5 && this.level > 0) {
        this.level = Math.max(0, this.level - step / BATTERY.range);
        if (!this.warned && this.level <= BATTERY.low) {
          this.warned = true;
          this.words.message('Taxi', `The battery is at ${Math.round(BATTERY.low * 100)}%. Chargers are the green marks on the map.`);
        }
        if (this.level <= 0) this.emptied++;
      }
      this.last.x = o.x; this.last.z = o.z; this.last.set = true;
      taxi.noPower = this.level <= 0;
      if (this.level <= 0 && !this.told && atWheel && Math.abs(taxi.speed) < STILL) {
        this.told = true;
        this.onEmpty?.();
        this.onChange?.();
      }
      if (this.charging) {
        // Until it is full, the money runs out, or the driver leaves the wheel or the charger.
        const most = Math.min(1, this.level + ((this.money.value - this.cost) / BATTERY.full));
        const add = Math.min(BATTERY.rate * dt, Math.max(0, most - this.level));
        this.level += add;
        this.cost += add * BATTERY.full;
        if (!atWheel || !this.near() || this.level >= 0.9995 || add <= 0) { if (this.level >= 0.9995) this.level = 1; this.stop(); }
      }
    }
    const pct = Math.round(this.level * 100);
    const text = !taxi || !atWheel || !visible ? '' : this.charging ? `${pct}|charging ${pct}% · ${lari(Math.round(this.cost * 10) / 10)}` : `${pct}|${this.level <= 0 ? 'empty' : `${pct}%`}`;
    if (text === this.shown) return;
    this.shown = text;
    this.gauge.hidden = !text;
    if (!text) return;
    this.fill.style.width = `${Math.max(2, pct)}%`;
    this.fill.className = this.charging ? 'charging' : this.level <= BATTERY.low ? 'bad' : this.level <= 0.3 ? 'worn' : '';
    this.note.textContent = text.split('|')[1];
  }

  private build(c: Charger): void {
    const top = this.world.heightAt(c.x, -c.y) + 3;
    const hit = this.physics.raycast(c.x, top, -c.y, 0, -1, 0, 8, undefined, true);
    const ground = hit === null ? top - 3 : top - hit;
    // Its face to the road.
    const turn = -Math.atan2(c.laneX - c.x, c.laneY - c.y);
    this.physics.addBox(c.x, ground + 0.8, -c.y, 0.24, 0.8, 0.16, turn);
    const post = charger();
    post.position.set(c.x, ground, -c.y);
    post.rotation.y = turn;
    this.scene.add(post);
  }
}

const box = new THREE.BoxGeometry(1, 1, 1);

function paint(hex: string, roughness = 0.6): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness: 0 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c: any = vec3(...new THREE.Color(hex).toArray());
  m.colorNode = c;
  return lit(m, c);
}

/** A charging post, its face to -z (forward, once turned): a white cabinet on a dark foot, a green band that glows at night, a dark screen and a cable. */
function charger(): THREE.Group {
  const g = new THREE.Group();
  const part = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): void => {
    const mesh = new THREE.Mesh(box, m);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  };
  part(paint('#3a3d42', 0.8), 0.5, 0.12, 0.36, 0, 0.06, 0);
  part(paint('#f1f3f4', 0.45), 0.44, 1.42, 0.28, 0, 0.83, 0);
  part(paint('#25282c', 0.3), 0.3, 0.2, 0.02, 0, 1.25, -0.145);
  const band = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
  band.colorNode = vec3(0.16, 0.72, 0.36);
  band.emissiveNode = vec3(0.2, 1, 0.45).mul(float(nightAmount).mul(1.4).add(0.12));
  part(band, 0.46, 0.07, 0.3, 0, 1.5, 0);
  part(band, 0.3, 0.03, 0.02, 0, 1.08, -0.145);
  // The plug in its holder and the cable hanging from it.
  part(paint('#1d1f22', 0.7), 0.09, 0.2, 0.1, 0.27, 0.95, 0);
  part(paint('#1d1f22', 0.7), 0.035, 0.6, 0.035, 0.27, 0.58, 0);
  return g;
}
