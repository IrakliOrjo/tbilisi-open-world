// Step 3.1: trees. Four kinds, each modelled here in code: the plane trees of
// the avenues, a rounder broadleaf, the tall bare-trunked pines of Tbilisi's
// hills, and columnar cypresses and poplars.
//
// Every tree is drawn at one of three levels of detail by distance:
//   near  — trunk, limbs and leafy cards you can look up into
//   mid   — a trunk and a few lumps of crown
//   far   — one lump, so the wooded hills stay wooded to the horizon
import * as THREE from 'three/webgpu';
import {
  abs, clamp, cos, float, max, mix, mx_noise_float, normalLocal, normalize, positionLocal, positionWorld, sin, smoothstep, step, texture, time,
  transformNormalToView, uniformArray, uv, varying, vec3,
} from 'three/tsl';
import { Pool, Shape, farness, ia, ib, paint, randomStream, rgb, turned } from './instancing.ts';
import type { Rgba, V3 } from './instancing.ts';
import { lit, nightAmount } from './light.ts';
import { off } from './off.ts';
import type { PlacedIndex } from './types.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Trees nearer than this are drawn in full; in woods, where they stand thick, only the very nearest. */
const NEAR = 95, NEAR_WOOD = 42;
/** Beyond this a tree is a single lump. */
const MID = 340;
const SPECIES = 4;

interface Spec {
  /** The height the model is built at; each tree is scaled from it. */
  height: number;
  leaf: string;
  bark: string;
  trunk: { p: V3; r: number }[];
  /** Lumps of crown: centre and radii. */
  crown: { c: V3; r: V3 }[];
  limbs: boolean;
  cards: number;
  cardSize: [number, number];
  /** Which leaf picture the cards use. */
  cell: number;
  /** Plane trees shed bark in patches. */
  mottled: boolean;
  /** Crown radius and where it starts, as shares of the height, for the far lump. */
  far: [number, number];
}

const SPECS: Spec[] = [
  { // plane
    height: 15, leaf: '#638236', bark: '#7d786a', limbs: true, cards: 74, cardSize: [3.0, 4.3], cell: 0, mottled: true, far: [0.33, 0.3],
    trunk: [{ p: [0, -0.4, 0], r: 0.4 }, { p: [0.05, 1.2, 0], r: 0.31 }, { p: [0.1, 3, 0.05], r: 0.27 }, { p: [0.15, 5.2, 0.1], r: 0.23 }],
    crown: [
      { c: [0, 10.2, 0], r: [4.4, 3.6, 4.4] }, { c: [2.9, 8.6, 1.0], r: [3.2, 2.7, 3.2] }, { c: [-2.6, 9.0, -1.6], r: [3.1, 2.7, 3.1] },
      { c: [0.5, 12.6, -0.7], r: [3.0, 2.5, 3.0] }, { c: [-0.9, 8.3, 2.8], r: [2.8, 2.4, 2.8] },
    ],
  },
  { // broadleaf
    height: 8, leaf: '#4c6a2c', bark: '#5a4a3c', limbs: true, cards: 46, cardSize: [1.9, 2.7], cell: 1, mottled: false, far: [0.36, 0.3],
    trunk: [{ p: [0, -0.3, 0], r: 0.24 }, { p: [0.04, 1.2, 0], r: 0.19 }, { p: [0.08, 2.7, 0.03], r: 0.16 }],
    crown: [
      { c: [0, 5.2, 0], r: [2.6, 2.3, 2.6] }, { c: [1.4, 4.4, 0.6], r: [1.7, 1.5, 1.7] }, { c: [-1.3, 4.7, -0.8], r: [1.8, 1.6, 1.8] },
      { c: [0.2, 6.5, -0.3], r: [1.7, 1.5, 1.7] },
    ],
  },
  { // pine
    height: 12, leaf: '#3d5330', bark: '#6b4a38', limbs: true, cards: 40, cardSize: [1.7, 2.5], cell: 2, mottled: false, far: [0.22, 0.55],
    trunk: [{ p: [0, -0.4, 0], r: 0.24 }, { p: [0.1, 3, 0.05], r: 0.2 }, { p: [0.25, 6.5, 0], r: 0.16 }, { p: [0.3, 9.6, 0.05], r: 0.1 }],
    crown: [
      { c: [0.3, 9.7, 0], r: [2.6, 1.4, 2.6] }, { c: [-0.9, 8.2, 0.9], r: [2.0, 1.1, 2.0] }, { c: [1.0, 7.5, -1.0], r: [1.7, 0.9, 1.7] },
      { c: [0.1, 10.9, 0.1], r: [1.6, 1.0, 1.6] },
    ],
  },
  { // cypress and poplar
    height: 12, leaf: '#33492c', bark: '#5b4b3e', limbs: false, cards: 44, cardSize: [1.1, 1.6], cell: 3, mottled: false, far: [0.09, 0.08],
    trunk: [{ p: [0, -0.3, 0], r: 0.17 }, { p: [0, 1.4, 0], r: 0.14 }],
    crown: [{ c: [0, 3.2, 0], r: [1.0, 2.6, 1.0] }, { c: [0, 6.6, 0], r: [0.95, 3.2, 0.95] }, { c: [0, 9.6, 0], r: [0.7, 2.5, 0.7] }],
  },
];
/** How thick the trunk is at chest height, for the thing you bump into. */
export const trunkRadius = (species: number, height: number): number => (SPECS[species].trunk[1].r * height) / SPECS[species].height;

// The twenty-sided ball every lump of crown starts from.
const BALL = new THREE.IcosahedronGeometry(1, 0).getAttribute('position');

/** Bark corners are marked by uv.x = -1 (uv.y = 1 on plane trees); crown lumps by -2; leaf cards have real texture corners. */
function model(spec: Spec, detail: 'near' | 'mid', seed: number): THREE.BufferGeometry {
  const rand = randomStream(seed), s = new Shape();
  const leaf = rgb(spec.leaf), bark = rgb(spec.bark);
  const near = detail === 'near';
  s.tube(spec.trunk, near ? 8 : 4, bark, -1, spec.mottled ? 1 : 0);
  const top = spec.trunk[spec.trunk.length - 1];
  let y0 = Infinity, y1 = -Infinity;
  const centre: V3 = [0, 0, 0];
  for (const b of spec.crown) {
    y0 = Math.min(y0, b.c[1] - b.r[1]); y1 = Math.max(y1, b.c[1] + b.r[1]);
    centre[0] += b.c[0] / spec.crown.length; centre[1] += b.c[1] / spec.crown.length; centre[2] += b.c[2] / spec.crown.length;
  }
  /** Crowns are darker underneath and inside. */
  const shade = (y: number, k = 1): Rgba => {
    const t = 0.52 + 0.48 * Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
    return [leaf[0] * t * k, leaf[1] * t * k, leaf[2] * t * k, 0];
  };
  const outward = (p: V3, own: V3, blend: number): V3 => {
    const a: V3 = [p[0] - centre[0], (p[1] - centre[1]) * 1.2 + 0.4, p[2] - centre[2]], la = Math.hypot(...a) || 1;
    const n: V3 = [own[0] * (1 - blend) + (a[0] / la) * blend, own[1] * (1 - blend) + (a[1] / la) * blend, own[2] * (1 - blend) + (a[2] / la) * blend];
    const ln = Math.hypot(...n) || 1;
    return [n[0] / ln, n[1] / ln, n[2] / ln];
  };

  if (spec.limbs && near) {
    for (const b of spec.crown) {
      const mid: V3 = [(top.p[0] + b.c[0]) / 2 + (rand() - 0.5) * 0.6, top.p[1] + (b.c[1] - top.p[1]) * 0.45, (top.p[2] + b.c[2]) / 2 + (rand() - 0.5) * 0.6];
      s.tube([{ p: [top.p[0], top.p[1] - 0.5, top.p[2]], r: top.r * 0.7 }, { p: mid, r: top.r * 0.45 }, { p: b.c, r: top.r * 0.18 }], 5, bark, -1, spec.mottled ? 1 : 0);
    }
  }
  // Lumps of crown. Up close they are a dark core behind the leaves, so you cannot see straight through.
  const lumps = near ? spec.crown : spec.crown.slice(0, spec.limbs ? 4 : 3);
  for (const b of lumps) {
    const k = near ? 0.72 : 1;
    const bumps = new Map<string, number>();
    const corners: number[] = [];
    for (let i = 0; i < BALL.count; i++) {
      const v: V3 = [BALL.getX(i), BALL.getY(i), BALL.getZ(i)];
      const id = v.map((n) => Math.round(n * 100)).join(',');
      let bump = bumps.get(id);
      if (bump === undefined) bumps.set(id, (bump = 0.82 + rand() * 0.36));
      const p: V3 = [b.c[0] + v[0] * b.r[0] * k * bump, b.c[1] + v[1] * b.r[1] * k * bump, b.c[2] + v[2] * b.r[2] * k * bump];
      corners.push(s.vert(p, outward(p, v, 0.45), shade(p[1], near ? 0.6 : 1), -2, 0));
    }
    for (let i = 0; i < corners.length; i += 3) s.tri(corners[i], corners[i + 1], corners[i + 2]);
  }
  if (near) {
    // Leaves: flat cards carrying a picture of a spray of leaves, scattered over the crown.
    const u0 = spec.cell / SPECIES + 0.004, u1 = (spec.cell + 1) / SPECIES - 0.004;
    for (let i = 0; i < spec.cards; i++) {
      const b = spec.crown[Math.floor(rand() * spec.crown.length)];
      const yy = -0.45 + rand() * 1.45, ring = Math.sqrt(Math.max(0, 1 - Math.min(1, yy) ** 2)), ang = rand() * Math.PI * 2;
      const dir: V3 = [Math.cos(ang) * ring, Math.min(1, yy), Math.sin(ang) * ring];
      const reach = 0.72 + rand() * 0.3;
      const p: V3 = [b.c[0] + dir[0] * b.r[0] * reach, b.c[1] + dir[1] * b.r[1] * reach, b.c[2] + dir[2] * b.r[2] * reach];
      // The card faces partly outward, partly anywhere.
      const f: V3 = [dir[0] + (rand() - 0.5) * 1.6, dir[1] + (rand() - 0.5) * 1.6, dir[2] + (rand() - 0.5) * 1.6], fl = Math.hypot(...f) || 1;
      f[0] /= fl; f[1] /= fl; f[2] /= fl;
      const q: V3 = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
      let ax: V3 = [f[1] * q[2] - f[2] * q[1], f[2] * q[0] - f[0] * q[2], f[0] * q[1] - f[1] * q[0]];
      const al = Math.hypot(...ax) || 1;
      ax = [ax[0] / al, ax[1] / al, ax[2] / al];
      const bx: V3 = [f[1] * ax[2] - f[2] * ax[1], f[2] * ax[0] - f[0] * ax[2], f[0] * ax[1] - f[1] * ax[0]];
      const half = (spec.cardSize[0] + rand() * (spec.cardSize[1] - spec.cardSize[0])) / 2;
      const corner = (sa: number, sb: number, u: number, v: number): number => {
        const c: V3 = [p[0] + (ax[0] * sa + bx[0] * sb) * half, p[1] + (ax[1] * sa + bx[1] * sb) * half, p[2] + (ax[2] * sa + bx[2] * sb) * half];
        return s.vert(c, outward(c, f, 0.8), shade(c[1], 0.9 + rand() * 0.2), u, v);
      };
      const a = corner(-1, -1, u0, 0.01), b2 = corner(1, -1, u1, 0.01), c = corner(1, 1, u1, 0.99), d = corner(-1, 1, u0, 0.99);
      s.tri(a, b2, c);
      s.tri(a, c, d);
    }
  }
  return s.build();
}

/** The far lump: a five-sided bud, shaped per tree by the shader. */
function farModel(): THREE.BufferGeometry {
  const s = new Shape(), white: Rgba = [1, 1, 1, 0];
  const top = s.vert([0, 1, 0], [0, 1, 0], white);
  const mid: number[] = [], low: number[] = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    mid.push(s.vert([c * 0.95, 0.52, sn * 0.95], [c * 0.9, 0.44, sn * 0.9], [0.8, 0.8, 0.8, 0]));
    low.push(s.vert([c * 0.5, 0.02, sn * 0.5], [c * 0.8, -0.6, sn * 0.8], [0.5, 0.5, 0.5, 0]));
  }
  for (let k = 0; k < 5; k++) {
    const n = (k + 1) % 5;
    s.tri(top, mid[n], mid[k]);
    s.tri(mid[k], mid[n], low[n]);
    s.tri(mid[k], low[n], low[k]);
  }
  return s.build();
}

/** Pictures of sprays of leaves, one square per kind of tree, with the gaps between leaves see-through. */
function leafPicture(): THREE.DataTexture {
  const S = 256, W = S * SPECIES;
  const make = (): CanvasRenderingContext2D => {
    const c = document.createElement('canvas');
    c.width = W; c.height = S;
    return c.getContext('2d', { willReadFrequently: true })!;
  };
  // Colour and outline are painted separately, so leaf edges do not pick up a dark fringe.
  const colour = make(), mask = make();
  colour.fillStyle = 'rgb(150, 160, 130)';
  colour.fillRect(0, 0, W, S);
  mask.fillStyle = '#000';
  mask.fillRect(0, 0, W, S);
  const rand = randomStream(77);
  /** Leaves are near-white shades: the tree's own colour is multiplied in. */
  const tone = (lift: number): string => {
    const l = 120 + lift * 110 + rand() * 25;
    return `rgb(${Math.round(l * (0.92 + rand() * 0.12))}, ${Math.round(l)}, ${Math.round(l * (0.72 + rand() * 0.2))})`;
  };
  const draw = (path: (c: CanvasRenderingContext2D) => void, style: string, stroke = 0): void => {
    for (const [c, s] of [[colour, style], [mask, '#fff']] as const) {
      c.beginPath();
      path(c);
      if (stroke) { c.strokeStyle = s; c.lineWidth = stroke; c.lineCap = 'round'; c.stroke(); } else { c.fillStyle = s; c.fill(); }
    }
  };
  /** A point inside a ragged disc in the middle of a square. */
  const spot = (cell: number, spread: number): [number, number] => {
    for (;;) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * spread;
      if (r < spread * (0.8 + 0.2 * Math.sin(a * 5 + cell))) return [cell * S + S / 2 + Math.cos(a) * r * S, S / 2 + Math.sin(a) * r * S];
    }
  };
  // Plane: broad five-pointed leaves.
  for (let i = 0; i < 150; i++) {
    const [x, y] = spot(0, 0.43), size = 13 + rand() * 9, turn = rand() * Math.PI * 2;
    draw((c) => {
      for (let k = 0; k < 10; k++) {
        const a = turn + (k / 10) * Math.PI * 2, r = k % 2 ? size * 0.55 : size;
        c[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      c.closePath();
    }, tone(i / 150));
  }
  // Broadleaf: small oval leaves.
  for (let i = 0; i < 260; i++) {
    const [x, y] = spot(1, 0.43), size = 7 + rand() * 6, turn = rand() * Math.PI;
    draw((c) => c.ellipse(x, y, size, size * 0.55, turn, 0, Math.PI * 2), tone(i / 260));
  }
  // Pine: tufts of needles.
  for (let i = 0; i < 34; i++) {
    const [x, y] = spot(2, 0.36), turn = rand() * Math.PI * 2;
    for (let k = 0; k < 16; k++) {
      const a = turn + (rand() - 0.5) * 2.6, len = 24 + rand() * 20;
      draw((c) => { c.moveTo(x, y); c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); }, tone(i / 34), 2.6);
    }
  }
  // Cypress: dense upright scales.
  for (let i = 0; i < 520; i++) {
    const [x, y] = spot(3, 0.42);
    draw((c) => c.ellipse(x, y, 4 + rand() * 3, 8 + rand() * 5, (rand() - 0.5) * 0.7, 0, Math.PI * 2), tone(i / 520));
  }
  const rgbData = colour.getImageData(0, 0, W, S).data, alpha = mask.getImageData(0, 0, W, S).data;
  const data = new Uint8Array(W * S * 4);
  for (let i = 0; i < W * S; i++) {
    data[i * 4] = rgbData[i * 4]; data[i * 4 + 1] = rgbData[i * 4 + 1]; data[i * 4 + 2] = rgbData[i * 4 + 2];
    data[i * 4 + 3] = alpha[i * 4];
  }
  const t = new THREE.DataTexture(data, W, S, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Per tree: ia = x, y, z, scale; ib = turn, width, tint (plus 2 in woods), a random number. */
function treeMaterial(detail: 'near' | 'mid', leaves?: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const near = detail === 'near';
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: near ? THREE.DoubleSide : THREE.FrontSide });
  const inWood: Node = step(1.5, ib.z), tint: Node = ib.z.sub(inWood.mul(2)), seed: Node = ib.w;
  const d: Node = farness(), swap: Node = mix(float(NEAR), float(NEAR_WOOD), inWood);
  const shown: Node = near ? step(d, swap) : step(swap, d).mul(step(d, MID));
  let p: Node = positionLocal.mul(vec3(ib.y, 1, ib.y)).mul(ia.w);
  if (near) {
    // Crowns lean and settle in a light wind; the higher, the more.
    const up: Node = clamp(positionLocal.y.div(12), 0, 1.4), bend: Node = up.mul(up).mul(ia.w);
    p = p.add(vec3(sin(time.mul(1.1).add(seed.mul(40))).mul(0.07), 0, cos(time.mul(0.83).add(seed.mul(31))).mul(0.055)).mul(bend));
    const leafy: Node = step(0, uv().x);
    p = p.add(vec3(sin(time.mul(2.7).add(positionLocal.x.mul(1.9)).add(positionLocal.y.mul(2.3))).mul(0.035), 0, 0).mul(leafy));
  }
  m.positionNode = ia.xyz.add(turned(p, ib.x).mul(shown));
  m.normalNode = transformNormalToView(normalize(varying(turned(normalLocal, ib.x))));

  const isBark: Node = step(abs(uv().x.add(1)), 0.25);
  // Each tree is a little lighter, darker or yellower than its neighbour.
  const own: Node = mix(vec3(1), vec3(mix(0.8, 1.2, tint)).mul(mix(vec3(1), vec3(1.14, 1.03, 0.72), seed.mul(0.6))), isBark.oneMinus());
  let color: Node = paint.rgb.mul(own);
  if (near && leaves) {
    const isCard: Node = step(0, uv().x), leaf: Node = texture(leaves, uv());
    color = mix(color, color.mul(leaf.rgb).mul(1.9), isCard);
    // Plane bark peels in patches of cream and olive.
    const patch: Node = mx_noise_float((positionWorld as Node).mul(vec3(6.5, 2.6, 6.5)));
    const peeled: Node = mix(mix(color, vec3(0.4, 0.38, 0.29), smoothstep(0.12, 0.24, patch).mul(0.75)), vec3(0.17, 0.18, 0.13), smoothstep(-0.18, -0.32, patch).mul(0.55));
    color = mix(color, peeled, isBark.mul(step(0.5, uv().y)));
    // Far cards are let through more easily, or thin crowns would fade to nothing.
    m.maskNode = isCard.lessThan(0.5).or(leaf.a.greaterThan(mix(0.45, 0.22, smoothstep(25, 90, d))));
  } else {
    const grain: Node = mx_noise_float((positionWorld as Node).mul(0.55));
    color = color.mul(mix(float(1), grain.mul(0.5).add(1), isBark.oneMinus()));
  }
  m.colorNode = color;
  // Leaves let some daylight through, so a crown seen from underneath is not black.
  m.emissiveNode = color.mul(isBark.oneMinus()).mul((nightAmount as Node).oneMinus()).mul(near ? 0.2 : 0.08);
  return lit(m, color);
}

/** Per tree: ia = x, y, z, height; ib = kind, crown radius, tint, where the crown starts. */
function farMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  const shown: Node = step(MID, farness());
  const local: Node = positionLocal, rise: Node = mix(ib.w, float(1), local.y);
  const p: Node = (vec3 as Node)(local.x.mul(ib.y), rise, local.z.mul(ib.y)).mul(ia.w);
  m.positionNode = ia.xyz.add(p.mul(shown));
  const leafColors = uniformArray(SPECS.map((s) => new THREE.Color(s.leaf)));
  const color: Node = (leafColors as Node).element(ib.x.toInt()).mul(paint.rgb).mul(mix(0.8, 1.2, ib.z)).mul(max(0.75, (mx_noise_float((positionWorld as Node).mul(0.02)) as Node).mul(0.4).add(1)));
  m.colorNode = color;
  return m;
}

export class Trees {
  private readonly data: Float32Array;
  private readonly index: PlacedIndex;
  private readonly tileSize: number;
  private readonly near: Pool[] = [];
  private readonly mid: Pool[] = [];
  private nearAt = new THREE.Vector2(1e9, 1e9);
  private midAt = new THREE.Vector2(1e9, 1e9);

  constructor(scene: THREE.Scene, data: Float32Array, index: PlacedIndex, tileSize: number) {
    this.data = data;
    this.index = index;
    this.tileSize = tileSize;
    if (off('trees')) return; // (the trunks stay solid)
    const nearMaterial = treeMaterial('near', leafPicture()), midMaterial = treeMaterial('mid');
    SPECS.forEach((spec, i) => {
      this.near.push(new Pool(model(spec, 'near', 11 + i), nearMaterial, 700, true));
      this.mid.push(new Pool(model(spec, 'mid', 11 + i), midMaterial, 18000, true));
      scene.add(this.near[i].mesh, this.mid[i].mesh);
    });
    // Every tree in the district as a far lump, in blocks about a kilometre across so blocks out of view are skipped.
    const BLOCK = 8, blocks = new Map<string, number[]>();
    for (const [id, [start, count]] of Object.entries(index.tiles)) {
      const [ix, iy] = id.split('_').map(Number), k = `${Math.floor(ix / BLOCK)}_${Math.floor(iy / BLOCK)}`;
      let list = blocks.get(k);
      if (!list) blocks.set(k, (list = []));
      for (let n = start; n < start + count; n++) list.push(n);
    }
    const lump = farModel(), lumpMaterial = farMaterial();
    for (const list of blocks.values()) {
      const far = new Pool(lump, lumpMaterial, list.length, false), box = new THREE.Box3();
      for (const n of list) {
        const t = this.read(n), spec = SPECS[t.species];
        far.add(t.x, t.g, t.z, t.h, t.species, spec.far[0] * t.width, t.tint, spec.far[1]);
        box.expandByPoint(new THREE.Vector3(t.x, t.g, t.z)).expandByPoint(new THREE.Vector3(t.x, t.g + t.h, t.z));
      }
      far.commit();
      far.mesh.geometry.boundingSphere = box.expandByScalar(8).getBoundingSphere(new THREE.Sphere());
      far.mesh.frustumCulled = true;
      scene.add(far.mesh);
    }
  }

  private read(n: number): { x: number; z: number; g: number; h: number; species: number; wood: boolean; seed: number; width: number; tint: number } {
    const d = this.data, i = n * 5, code = d[i + 4], whole = Math.floor(code + 1e-4), seed = Math.max(0, code - whole);
    return {
      x: d[i], z: -d[i + 1], g: d[i + 2], h: d[i + 3], species: whole & 3, wood: whole >= 4, seed,
      width: 0.88 + 0.24 * ((seed * 13.7) % 1), tint: (seed * 7.3) % 1,
    };
  }

  /** The rows of the trees standing in a tile. */
  inTile(id: string): [number, number] {
    return this.index.tiles[id] ?? [0, 0];
  }

  /** x, map y, ground height, tree height and kind of tree number n. */
  trunk(n: number): { x: number; z: number; g: number; h: number; species: number } {
    return this.read(n);
  }

  private fill(pools: Pool[], x: number, z: number, radius: number, woodRadius: number): void {
    for (const p of pools) p.clear();
    const T = this.tileSize;
    for (let ix = Math.floor((x - radius) / T); ix <= Math.floor((x + radius) / T); ix++) {
      for (let iy = Math.floor((-z - radius) / T); iy <= Math.floor((-z + radius) / T); iy++) {
        const range = this.index.tiles[`${ix}_${iy}`];
        if (!range) continue;
        for (let n = range[0]; n < range[0] + range[1]; n++) {
          const t = this.read(n);
          if (Math.hypot(t.x - x, t.z - z) > (t.wood ? woodRadius : radius)) continue;
          pools[t.species].add(t.x, t.g, t.z, t.h / SPECS[t.species].height, t.seed * 61, t.width, t.tint + (t.wood ? 2 : 0), t.seed);
        }
      }
    }
    for (const p of pools) p.commit();
  }

  /** Call every frame with the camera position: refills the pools when it has moved far enough. */
  update(x: number, z: number): void {
    if (!this.near.length) return;
    if (Math.hypot(x - this.nearAt.x, z - this.nearAt.y) > 10) {
      this.nearAt.set(x, z);
      this.fill(this.near, x, z, NEAR + 12, NEAR_WOOD + 12);
    }
    if (Math.hypot(x - this.midAt.x, z - this.midAt.y) > 40) {
      this.midAt.set(x, z);
      this.fill(this.mid, x, z, MID + 44, MID + 44);
    }
  }

  get shown(): { near: number; mid: number } {
    return { near: this.near.reduce((n, p) => n + p.count, 0), mid: this.mid.reduce((n, p) => n + p.count, 0) };
  }
}
