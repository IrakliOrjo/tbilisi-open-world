// Step 3.6: light from street lamps at night.
//
// Hundreds of real lights would be far too slow, so the lamps are drawn into
// one small picture of the ground around the player: how much lamp light
// falls on each spot, and how high the lamps there hang. Every material adds
// that light to itself, so streets, walls, cars and trees all sit in pools of
// lamp light for the cost of one texture read.
import * as THREE from 'three/webgpu';
import { abs, dot, float, max, mix, normalWorldGeometry, positionWorld, smoothstep, sqrt, texture, uniform, uniformArray, vec2, vec3 } from 'three/tsl';
import type { PlacedIndex } from './types.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** 0 by day, 1 at night. Set by the sky. */
export const nightAmount = uniform(0);

const CELLS = 256, CELL = 2, SPAN = CELLS * CELL; // the picture covers 512 m
const STEP = 32; // it is redrawn when the player has moved this far
const pixels = new Uint16Array(CELLS * CELLS * 4);
const picture = new THREE.DataTexture(pixels, CELLS, CELLS, THREE.RGBAFormat, THREE.HalfFloatType);
picture.magFilter = picture.minFilter = THREE.LinearFilter;
picture.wrapS = picture.wrapT = THREE.ClampToEdgeWrapping;
picture.needsUpdate = true;
/** World x and z of the picture's corner. */
const corner = uniform(new THREE.Vector2(1e9, 1e9));
const LAMP_COLOR = vec3(1, 0.8, 0.55);

/** The lamp light a surface of this colour gives back, to add to a material's glow. */
export function lampGlow(albedo: Node): Node {
  const uv: Node = vec2(positionWorld.x, positionWorld.z).sub(corner).div(SPAN);
  const s: Node = texture(picture, uv);
  // Height of the lamps here, weighted by how much each contributes.
  const lampHeight: Node = s.g.div(max(s.r, 1e-4));
  const below: Node = lampHeight.sub(positionWorld.y);
  // Lamps shine down: nothing above them is lit, and the light is spent well before the valley floor.
  const reach: Node = smoothstep(-1, 1.5, below).mul(smoothstep(22, 12, below));
  const edge: Node = smoothstep(0.5, 0.44, max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5))));
  const facing: Node = mix(0.35, 1, smoothstep(-0.6, 0.5, (normalWorldGeometry as Node).y));
  return vec3(albedo).mul(LAMP_COLOR).mul(s.r.mul(reach).mul(edge).mul(facing).mul(nightAmount).mul(1.5));
}

// ---- headlamps (step 8.7)
//
// The cars nearest the camera each throw a pool of light on the road ahead of them. Like the street lamps this is
// worked out by every material for itself, from a short list of where the lamps are and which way they point.

/** How many cars' headlamps light the road at once. */
export const BEAMS = 6;
/** Where each pair of headlamps is (x, y, z) and how bright (0 when unused); the way it points. */
const beamAt = Array.from({ length: BEAMS }, () => new THREE.Vector4(0, -1e4, 0, 0));
const beamTo = Array.from({ length: BEAMS }, () => new THREE.Vector4(0, 0, -1, 0));
const beamAtNode: Node = uniformArray(beamAt), beamToNode: Node = uniformArray(beamTo);
const BEAM_COLOR = vec3(1, 0.94, 0.82);

/** Sets headlamp `i`: the middle of the car's nose in the world, the way the car points (a unit vector), and how bright (1 is full). */
export function setBeam(i: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, strength: number): void {
  if (i < 0 || i >= BEAMS) return;
  beamAt[i].set(x, y, z, strength);
  beamTo[i].set(dx, dy, dz, 0);
}

/** The headlamp light a surface of this colour gives back. */
function beamGlow(albedo: Node): Node {
  let sum: Node = float(0);
  for (let i = 0; i < BEAMS; i++) {
    const at: Node = beamAtNode.element(i), to: Node = beamToNode.element(i);
    const v: Node = positionWorld.sub(at.xyz), along: Node = dot(v, to.xyz);
    // How far off the middle of the beam, sideways and (counted more than double: dipped lamps) up or down.
    const aside: Node = v.x.mul(to.z).sub(v.z.mul(to.x)), up: Node = v.y.sub(along.mul(to.y)).mul(2.4);
    const off: Node = sqrt(aside.mul(aside).add(up.mul(up))).div(along.mul(0.42).add(0.9));
    const far: Node = along.div(12);
    sum = sum.add(at.w.mul(smoothstep(1, 0.25, off)).mul(smoothstep(-0.2, 1.2, along)).div(far.mul(far).add(1)));
  }
  return vec3(albedo).mul(BEAM_COLOR).mul(sum.mul(1.5));
}

/** Makes a material answer to lamp light. `albedo` is the colour it shows by day. */
export function lit<T extends THREE.MeshStandardNodeMaterial>(material: T, albedo: Node): T {
  const glow = lampGlow(albedo).add(beamGlow(albedo));
  material.emissiveNode = material.emissiveNode ? (material.emissiveNode as Node).add(glow) : glow;
  return material;
}

export class LampField {
  private readonly lamps: Float32Array;
  private readonly index: PlacedIndex;
  private readonly tileSize: number;
  private cx = 1e9;
  private cz = 1e9;
  private readonly light = new Float32Array(CELLS * CELLS);
  private readonly height = new Float32Array(CELLS * CELLS);
  /** A redraw under way: the lamps still to be drawn, as [first, count] runs, and how far along it is. */
  private job: { x0: number; z0: number; runs: [number, number][]; run: number; lamp: number } | null = null;

  constructor(lamps: Float32Array, index: PlacedIndex, tileSize: number) {
    this.lamps = lamps;
    this.index = index;
    this.tileSize = tileSize;
  }

  /**
   * Call every frame with the player's position. The picture is redrawn when
   * they have moved far enough, a millisecond or two per frame until it is
   * done: all at once it took longer than a frame, which showed as a stutter
   * every few seconds of driving. By day nobody looks at it, so it is left.
   */
  update(x: number, z: number): void {
    if (this.job) return this.work();
    if ((nightAmount.value as number) <= 0) return;
    if (Math.abs(x - this.cx) < STEP && Math.abs(z - this.cz) < STEP) return;
    this.cx = Math.round(x / STEP) * STEP;
    this.cz = Math.round(z / STEP) * STEP;
    const x0 = this.cx - SPAN / 2, z0 = this.cz - SPAN / 2, T = this.tileSize;
    const runs: [number, number][] = [];
    // Map y is -z.
    for (let ix = Math.floor((x0 - 30) / T); ix <= Math.floor((x0 + SPAN + 30) / T); ix++) {
      for (let iy = Math.floor((-(z0 + SPAN) - 30) / T); iy <= Math.floor((-z0 + 30) / T); iy++) {
        const range = this.index.tiles[`${ix}_${iy}`];
        if (range && range[1] > 0) runs.push([range[0], range[1]]);
      }
    }
    this.light.fill(0);
    this.height.fill(0);
    this.job = { x0, z0, runs, run: 0, lamp: 0 };
    this.work();
  }

  private work(): void {
    const job = this.job!, { x0, z0 } = job, light = this.light, height = this.height;
    const until = performance.now() + 1.5;
    while (job.run < job.runs.length) {
      const [first, count] = job.runs[job.run];
      for (; job.lamp < count; job.lamp++) {
        if ((job.lamp & 7) === 7 && performance.now() > until) return;
        const n = first + job.lamp;
        const lx = this.lamps[n * 5], ly = this.lamps[n * 5 + 1], g = this.lamps[n * 5 + 2], heading = this.lamps[n * 5 + 3], h = this.lamps[n * 5 + 4];
        const lantern = h < 5;
        // The light hangs at the end of the arm.
        const arm = lantern ? 0 : 1.7;
        const px = lx + Math.sin(heading) * arm, pz = -(ly + Math.cos(heading) * arm);
        const radius = lantern ? 5.5 : h * 0.85, power = lantern ? 0.75 : 1, far = radius * 3.2;
        const i0 = Math.max(0, Math.floor((px - far - x0) / CELL)), i1 = Math.min(CELLS - 1, Math.ceil((px + far - x0) / CELL));
        const j0 = Math.max(0, Math.floor((pz - far - z0) / CELL)), j1 = Math.min(CELLS - 1, Math.ceil((pz + far - z0) / CELL));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const dx = x0 + (i + 0.5) * CELL - px, dz = z0 + (j + 0.5) * CELL - pz;
            const q = (dx * dx + dz * dz) / (radius * radius);
            if (q > 10.5) continue;
            const v = power / ((1 + q) * (1 + q));
            light[j * CELLS + i] += v;
            height[j * CELLS + i] += v * (g + h);
          }
        }
      }
      job.run++;
      job.lamp = 0;
    }
    // Every lamp is in: hand the picture over in a frame of its own.
    if (performance.now() > until) return;
    for (let k = 0; k < CELLS * CELLS; k++) {
      pixels[k * 4] = THREE.DataUtils.toHalfFloat(Math.min(light[k], 1.6));
      pixels[k * 4 + 1] = THREE.DataUtils.toHalfFloat(light[k] > 1e-4 ? (height[k] / light[k]) * Math.min(light[k], 1.6) : 0);
      pixels[k * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
    }
    picture.needsUpdate = true;
    (corner.value as THREE.Vector2).set(x0, z0);
    this.job = null;
  }
}
