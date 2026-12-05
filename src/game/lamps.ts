// Step 3.2 and 3.6: street lamps and park lanterns. The posts are drawn near
// the player; at night every lamp in the district also shows as a point of
// warm light, so the city glitters across the valley.
import * as THREE from 'three/webgpu';
import { cameraPosition, cross, exp, length, max, mix, normalLocal, normalize, positionLocal, smoothstep, step, transformNormalToView, uv, varying, vec3 } from 'three/tsl';
import { Pool, Shape, farness, ia, ib, paint, rgb, turned } from './instancing.ts';
import { lit, nightAmount } from './light.ts';
import type { PlacedIndex } from './types.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const RANGE = 420;
/** Street lamps are modelled this tall and scaled to fit; the arm reaches toward -z. */
const STREET = 9, LANTERN = 4;
const WARM: [number, number, number] = [1, 0.74, 0.42];

/** Lamp glass is marked by uv.x = 2. */
function streetLamp(): THREE.BufferGeometry {
  const s = new Shape(), post = rgb('#3d4346'), glass = rgb('#fff1d0');
  s.tube([{ p: [0, -0.3, 0], r: 0.13 }, { p: [0, 0.9, 0], r: 0.11 }, { p: [0, 4.5, 0], r: 0.085 }, { p: [0, 8.55, 0], r: 0.06 }], 6, post);
  s.tube([{ p: [0, 8.5, 0], r: 0.05 }, { p: [0, 8.95, -0.45], r: 0.045 }, { p: [0, 9.06, -1.35], r: 0.04 }], 5, post);
  s.box(-0.15, 0.15, 8.97, 9.1, -2.05, -1.3, post);
  // The light shines from underneath.
  const u: [number, number][] = [[2, 0], [2, 0], [2, 0], [2, 0]];
  s.face([-0.12, 8.965, -2.0], [0.12, 8.965, -2.0], [0.12, 8.965, -1.38], [-0.12, 8.965, -1.38], glass, u);
  return s.build();
}

function lantern(): THREE.BufferGeometry {
  const s = new Shape(), post = rgb('#22302b'), glass = rgb('#fff1d0');
  s.tube([{ p: [0, -0.3, 0], r: 0.09 }, { p: [0, 0.5, 0], r: 0.07 }, { p: [0, 3.45, 0], r: 0.05 }], 6, post);
  s.box(-0.13, 0.13, 3.45, 3.5, -0.13, 0.13, post, true);
  const u: [number, number][] = [[2, 0], [2, 0], [2, 0], [2, 0]];
  const a = 0.11, y0 = 3.5, y1 = 3.9;
  s.face([-a, y0, a], [a, y0, a], [a, y1, a], [-a, y1, a], glass, u);
  s.face([a, y0, -a], [-a, y0, -a], [-a, y1, -a], [a, y1, -a], glass, u);
  s.face([a, y0, a], [a, y0, -a], [a, y1, -a], [a, y1, a], glass, u);
  s.face([-a, y0, -a], [-a, y0, a], [-a, y1, a], [-a, y1, -a], glass, u);
  s.box(-0.17, 0.17, 3.9, 3.96, -0.17, 0.17, post, true);
  s.tube([{ p: [0, 3.96, 0], r: 0.1 }, { p: [0, 4.1, 0], r: 0.02 }], 4, post);
  return s.build();
}

/** Per lamp: ia = x, y, z, scale; ib = turn. */
function lampMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
  m.positionNode = ia.xyz.add(turned(positionLocal.mul(ia.w), ib.x).mul(step(farness(), RANGE)));
  m.normalNode = transformNormalToView(normalize(varying(turned(normalLocal, ib.x))));
  const isGlass: Node = step(1.5, uv().x);
  m.colorNode = paint.rgb;
  m.emissiveNode = vec3(...WARM).mul(isGlass).mul(nightAmount).mul(5);
  return lit(m, paint.rgb.mul(isGlass.oneMinus()));
}

/** A soft dot of light that always faces the camera. ia = x, y, z, strength. */
function glowMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const toCamera: Node = cameraPosition.sub(ia.xyz), d: Node = length(toCamera), look: Node = normalize(toCamera);
  const right: Node = normalize(cross(vec3(0, 1, 0), look)), up: Node = cross(look, right);
  // Far lamps are kept a few pixels wide so they do not flicker out.
  const size: Node = max(0.8, d.mul(0.0045));
  m.positionNode = ia.xyz.add(right.mul(positionLocal.x.mul(size))).add(up.mul(positionLocal.y.mul(size)));
  const q: Node = uv().mul(2).sub(1), r: Node = length(q);
  const dot: Node = exp(r.mul(r).mul(-9)).add(max(r.oneMinus(), 0).pow(2).mul(0.16));
  m.colorNode = vec3(...WARM).mul(dot).mul(ia.w).mul(nightAmount).mul(mix(0.35, 1, smoothstep(10, 60, d)));
  return m;
}

export class Lamps {
  private readonly data: Float32Array;
  private readonly index: PlacedIndex;
  private readonly tileSize: number;
  private readonly street: Pool;
  private readonly lantern: Pool;
  private readonly glow: THREE.Mesh;
  private at = new THREE.Vector2(1e9, 1e9);

  constructor(scene: THREE.Scene, data: Float32Array, index: PlacedIndex, tileSize: number) {
    this.data = data;
    this.index = index;
    this.tileSize = tileSize;
    const material = lampMaterial();
    this.street = new Pool(streetLamp(), material, 1500, true);
    this.lantern = new Pool(lantern(), material, 600, true);

    const quad = new Shape();
    quad.face([-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [1, 1, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    const dots = new Pool(quad.build(), glowMaterial(), index.count, false);
    for (let n = 0; n < index.count; n++) {
      const l = this.read(n), park = l.h < 5, arm = park ? 0 : 1.65 * (l.h / STREET);
      dots.add(l.x + Math.sin(l.heading) * arm, l.g + (park ? 3.7 : l.h - 0.05), l.z - Math.cos(l.heading) * arm, park ? 0.55 : 1, 0, 0, 0, 0);
    }
    dots.commit();
    this.glow = dots.mesh;
    this.glow.receiveShadow = false;
    this.glow.renderOrder = 5;
    scene.add(this.street.mesh, this.lantern.mesh, this.glow);
  }

  private read(n: number): { x: number; z: number; g: number; heading: number; h: number } {
    const d = this.data, i = n * 5;
    return { x: d[i], z: -d[i + 1], g: d[i + 2], heading: d[i + 3], h: d[i + 4] };
  }

  inTile(id: string): [number, number] {
    return this.index.tiles[id] ?? [0, 0];
  }

  post(n: number): { x: number; z: number; g: number; h: number } {
    return this.read(n);
  }

  update(x: number, z: number): void {
    this.glow.visible = (nightAmount.value as number) > 0.02;
    if (Math.hypot(x - this.at.x, z - this.at.y) < 40) return;
    this.at.set(x, z);
    this.street.clear();
    this.lantern.clear();
    const T = this.tileSize, radius = RANGE + 44;
    for (let ix = Math.floor((x - radius) / T); ix <= Math.floor((x + radius) / T); ix++) {
      for (let iy = Math.floor((-z - radius) / T); iy <= Math.floor((-z + radius) / T); iy++) {
        const range = this.index.tiles[`${ix}_${iy}`];
        if (!range) continue;
        for (let n = range[0]; n < range[0] + range[1]; n++) {
          const l = this.read(n);
          if (Math.hypot(l.x - x, l.z - z) > radius) continue;
          // The model's arm points to -z; turning by minus the heading swings it to the lamp's own direction.
          if (l.h < 5) this.lantern.add(l.x, l.g, l.z, l.h / LANTERN, -l.heading, 0, 0, 0);
          else this.street.add(l.x, l.g, l.z, l.h / STREET, -l.heading, 0, 0, 0);
        }
      }
    }
    this.street.commit();
    this.lantern.commit();
  }
}
