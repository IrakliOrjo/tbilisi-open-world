// Step 1.8, first pass: sun, sky, shadows and haze for a given time of day.
import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { facadeLight } from './facade.ts';
import { nightAmount } from './light.ts';

// three.js keeps a colour picture beside each shadow's depth, for shadows of coloured glass, which this game has none of:
// it is never read, so it is made with one byte a point, not four (12 MB less for each shadow picture 2048 points wide).
type Target = { shadowMap: THREE.RenderTarget };
const shadowNode = THREE.ShadowNode.prototype as unknown as { setupRenderTarget(shadow: THREE.LightShadow, builder: unknown): Target };
const usualTarget = shadowNode.setupRenderTarget;
shadowNode.setupRenderTarget = function (shadow, builder): Target {
  const made = usualTarget.call(this, shadow, builder);
  made.shadowMap.texture.format = THREE.RedFormat;
  return made;
};

const RAD = Math.PI / 180;
const CLOUD = new THREE.Color(0.74, 0.78, 0.84);

export class Atmosphere {
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly ambient = new THREE.HemisphereLight(0xbfd4ee, 0x6b6558, 1);
  /** Unit vector pointing at the sun. */
  readonly sunDirection = new THREE.Vector3();
  hours = 15;
  /** Step S4.3: how much of the sky is cloud, 0 to 1 (rain): the sun is dimmed, the sky and the distance go grey. Takes effect at the next `setTime`. */
  overcast = 0;
  private readonly sky = new SkyMesh();
  private readonly scene: THREE.Scene;
  private readonly latitude: number;
  private readonly csm: CSMShadowNode | null = null;
  private readonly fog = new THREE.Fog(0xc9d6e2, 300, 9000);
  private readonly cloud = new THREE.Color();

  /** `shadows`: the size of each shadow picture, how many of them at growing distance, and how many metres from the camera get shadows; null for no shadows (see quality.ts). */
  constructor(scene: THREE.Scene, latitude: number, shadows: { size: number; cascades: number; distance: number } | null = { size: 2048, cascades: 3, distance: 320 }) {
    this.scene = scene;
    this.latitude = latitude;
    this.sky.scale.setScalar(9000);
    this.sky.turbidity.value = 5;
    this.sky.rayleigh.value = 1.4;
    this.sky.mieCoefficient.value = 0.004;
    this.sky.mieDirectionalG.value = 0.82;
    scene.add(this.sky, this.ambient, this.sun, this.sun.target);
    scene.fog = this.fog;

    const sun = this.sun;
    if (shadows) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(shadows.size, shadows.size);
      sun.shadow.camera.near = 1;
      sun.shadow.camera.far = 1600;
      sun.shadow.bias = -0.00015;
      sun.shadow.normalBias = 0.04;
      // Shadow maps at increasing distance, so shadows are sharp near the player.
      this.csm = new CSMShadowNode(sun, { cascades: shadows.cascades, maxFar: shadows.distance, mode: 'practical', lightMargin: 500 });
      this.csm.fade = true;
      sun.shadow.shadowNode = this.csm;
    }
    this.setTime(this.hours);
  }

  /** Local solar time in hours (0–24). The date is fixed at late spring. */
  setTime(hours: number): void {
    this.hours = ((hours % 24) + 24) % 24;
    const lat = this.latitude * RAD, dec = 15 * RAD, hourAngle = (this.hours - 12) * 15 * RAD;
    const sinEl = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
    const elevation = Math.asin(sinEl);
    // Azimuth clockwise from north.
    const azimuth = Math.atan2(-Math.sin(hourAngle) * Math.cos(dec), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(hourAngle));
    const d = this.sunDirection.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));
    this.sky.sunPosition.value.copy(d);

    const smooth = (a: number, b: number, v: number): number => {
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const el = elevation / RAD;
    const day = smooth(-6, 8, el); // 0 at night, 1 in full daylight
    const high = smooth(0, 30, el); // 0 with the sun on the horizon
    this.sun.intensity = 3.4 * smooth(-1, 10, el);
    this.sun.color.setRGB(1, 0.62 + 0.36 * high, 0.38 + 0.56 * high);
    this.ambient.intensity = 0.4 + 1.0 * day;
    this.ambient.color.setRGB(0.55 + 0.2 * day, 0.66 + 0.17 * day, 0.9);
    this.ambient.groundColor.setRGB(0.42, 0.4, 0.35);
    this.fog.color.setRGB(0.05 + 0.72 * day, 0.07 + 0.76 * day, 0.12 + 0.76 * day);
    // Windows: what they reflect, and how many are lit.
    facadeLight.night.value = 1 - day;
    // Street lamps come on as the light goes.
    nightAmount.value = smooth(0.35, 0.8, 1 - day);
    (facadeLight.sky.value as THREE.Color).setRGB(0.04 + 0.5 * day + 0.2 * (day - high) * day, 0.05 + 0.62 * day, 0.09 + 0.78 * day - 0.25 * (day - high) * day);
    const h = this.hours;
    facadeLight.lit.value = h >= 17 && h < 23 ? 0.5 : h >= 23 || h < 1 ? 0.28 : h < 5 ? 0.06 : h < 8 ? 0.22 : 0.12;
    // The moon stands in for the sun at night so the scene keeps a soft light.
    if (el < -1) {
      d.set(-d.x, Math.max(0.35, -d.y), -d.z).normalize();
      this.sun.intensity = 0.45;
      this.sun.color.setRGB(0.6, 0.7, 1);
    }
    // Step S4.3: under cloud the sun is mostly gone, the light is grey and even, and the far end of a street is lost in the rain.
    const o = this.overcast, grey = 0.08 + 0.5 * day;
    this.sun.intensity *= 1 - 0.8 * o;
    this.sun.color.lerp(CLOUD, o);
    this.ambient.intensity *= 1 - 0.2 * o;
    this.ambient.color.lerp(CLOUD, 0.6 * o);
    this.fog.color.lerp(this.cloud.setRGB(grey, grey * 1.04, grey * 1.09), o);
    this.fog.near = 300 - 240 * o;
    this.fog.far = 9000 - 7600 * o;
    this.sky.turbidity.value = 5 + 15 * o;
    this.sky.rayleigh.value = 1.4 - 1.1 * o;
    this.sky.mieCoefficient.value = 0.004 + 0.05 * o;
  }

  /** Keeps the sky and the light centred on the camera. */
  update(camera: THREE.Camera): void {
    this.sky.position.copy(camera.position);
    this.sun.target.position.copy(camera.position);
    this.sun.position.copy(camera.position).addScaledVector(this.sunDirection, 1000);
    this.sun.target.updateMatrixWorld();
  }

  /** Call when the view changes shape. */
  resize(): void {
    if (this.csm?.camera) this.csm.updateFrustums();
  }

  dispose(): void {
    this.scene.remove(this.sky, this.ambient, this.sun, this.sun.target);
  }
}
