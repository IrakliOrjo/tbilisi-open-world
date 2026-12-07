// What a glossy car reflects (and is lit by, softly, from all round): a picture of a street at the time of day.
// The game draws no reflections of its own, and a Meshy car's paint and chrome are made to be seen in one
// (Meshy's viewer puts them in a studio); without it they are a flat black. Only the cars made from model
// files use it (vehicles.ts); the rest of the game is lit as before.
//
// The picture is a small scene, never drawn on screen: a sky dome that is the sky's colour overhead, paler at the
// horizon and the street's grey below, a ring of house fronts round the horizon, the sun, and by night the street
// lamps. It is turned into a reflection map (PMREM) again whenever the clock has moved on.
import * as THREE from 'three/webgpu';
import { facadeLight } from './facade.ts';
import { nightAmount } from './light.ts';

const RADIUS = 40;

/** What the picture needs to know of the sky (the game's Atmosphere has it). */
export interface Daylight { hours: number; sunDirection: THREE.Vector3; sun: { color: THREE.Color } }

export class StreetEnvironment {
  /** The reflection map; the same texture throughout, redrawn in place. */
  get texture(): THREE.Texture {
    return this.target.texture;
  }

  private readonly scene = new THREE.Scene();
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly target: THREE.RenderTarget;
  private readonly dome: THREE.Mesh;
  private readonly houses: THREE.MeshBasicMaterial;
  private readonly sun: THREE.Mesh;
  private readonly lamps: THREE.MeshBasicMaterial;
  private readonly atmosphere: Daylight;
  private hours = -1;
  private last = -Infinity;

  constructor(renderer: THREE.WebGPURenderer, atmosphere: Daylight) {
    this.atmosphere = atmosphere;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // A first, empty picture gives the target its size; every later one is drawn into it.
    this.target = this.pmrem.fromScene(this.scene, 0, 0.1, 100, { size: 128 });
    const dome = new THREE.SphereGeometry(RADIUS, 32, 16);
    dome.setAttribute('color', new THREE.BufferAttribute(new Float32Array(dome.getAttribute('position').count * 3), 3));
    this.dome = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
    this.houses = new THREE.MeshBasicMaterial();
    this.lamps = new THREE.MeshBasicMaterial();
    this.sun = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshBasicMaterial());
    this.scene.add(this.dome, this.sun);
    // House fronts all round, of uneven height, with gaps of sky between: what a car in a street sees beside it.
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2, h = 9 + ((k * 7) % 5) * 3.5, r = RADIUS * 0.6;
      const box = new THREE.Mesh(new THREE.BoxGeometry(12, h, 3), this.houses);
      box.position.set(Math.sin(a) * r, h / 2 - 1.2, Math.cos(a) * r);
      box.lookAt(0, h / 2 - 1.2, 0);
      this.scene.add(box);
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3, lamp = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), this.lamps);
      lamp.position.set(Math.sin(a) * 9, 5, Math.cos(a) * 9);
      this.scene.add(lamp);
    }
    this.update(true);
  }

  /** Call every frame: the picture is drawn again when the clock has moved on (at most once a second). */
  update(force = false): void {
    const now = performance.now(), h = this.atmosphere.hours;
    if (!force && (Math.abs(h - this.hours) < 0.05 || now - this.last < 1000)) return;
    this.hours = h;
    this.last = now;
    const night = facadeLight.night.value as number, day = 1 - night;
    const sky = facadeLight.sky.value as THREE.Color;
    const horizon = sky.clone().lerp(new THREE.Color(1, 1, 1), 0.35 * day);
    const ground = new THREE.Color(0.16, 0.16, 0.15).multiplyScalar(day).addScalar(0.008);
    const pos = this.dome.geometry.getAttribute('position'), col = this.dome.geometry.getAttribute('color'), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / RADIUS;
      if (y >= 0) c.copy(horizon).lerp(sky, Math.min(1, y * 1.6)); else c.copy(ground).lerp(horizon, Math.max(0, 1 + y * 8) * 0.5);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    this.houses.color.setRGB(0.55, 0.5, 0.42).multiplyScalar(0.05 + 0.85 * day);
    const sunUp = this.atmosphere.sunDirection.y > -0.02 && day > 0.2;
    this.sun.visible = sunUp;
    this.sun.position.copy(this.atmosphere.sunDirection).multiplyScalar(RADIUS * 0.9);
    (this.sun.material as THREE.MeshBasicMaterial).color.copy(this.atmosphere.sun.color).multiplyScalar(30 * day);
    const lampsOn = nightAmount.value as number;
    this.lamps.color.setRGB(1, 0.72, 0.42).multiplyScalar(12 * lampsOn);
    this.scene.children.forEach((o) => { if ((o as THREE.Mesh).material === this.lamps) o.visible = lampsOn > 0.05; });
    this.pmrem.fromScene(this.scene, 0, 0.1, 100, { size: 128, renderTarget: this.target as THREE.CubeRenderTarget });
  }
}
