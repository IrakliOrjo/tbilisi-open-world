// Builds the Phase 0 grey-box scene: terrain, road strips, extruded buildings,
// tree-row markers and street-name labels. Takes the Three.js module as an
// argument so the same scene can run on any of the renderers being compared.
import type * as THREE_NS from 'three';
import type { Three } from '../engine/renderer.ts';
import type { GbData, HeightSource } from '../shared/greybox.ts';
import type { Heightfield } from '../shared/heightfield.ts';
import { MeshBuilder, extrudeFootprint, ribbon, terrainMesh } from '../shared/meshing.ts';
import type { Rgb } from '../shared/meshing.ts';
import { AREA_COLORS, GROUND_COLOR, SOURCE_COLORS, roadStyle } from './palette.ts';

export type ColorMode = 'plain' | 'source';

export interface GreyboxScene {
  scene: THREE_NS.Scene;
  sun: THREE_NS.DirectionalLight;
  labels: THREE_NS.Group;
  setColorMode(mode: ColorMode): void;
  /** Centres the shadow area on a point and sizes it to cover `halfExtent` metres around it. */
  focusShadows(x: number, y: number, z: number, halfExtent: number): void;
  /** Keeps labels readable: roughly constant size on screen, whatever the distance. */
  updateLabels(camera: THREE_NS.Vector3): void;
  counts: { buildingTriangles: number; roadTriangles: number; terrainTriangles: number; trees: number };
}

const SKY = 0xbcd3e6;
const SHADOW_HALF = 450; // metres covered by shadows around the focus point when close to the ground

export function buildGreyboxScene(THREE: Three, data: GbData, hf: Heightfield): GreyboxScene {
  const rgb = (hex: string | number): Rgb => {
    const c = new THREE.Color(hex);
    return [c.r, c.g, c.b];
  };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 2500, 9000);

  scene.add(new THREE.HemisphereLight(0xdfeaf5, 0x8a8478, 1.15));
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.left = -SHADOW_HALF;
  sun.shadow.camera.right = SHADOW_HALF;
  sun.shadow.camera.top = SHADOW_HALF;
  sun.shadow.camera.bottom = -SHADOW_HALF;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 3000;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  // Afternoon sun from the south-west, 42° above the horizon.
  const sunDir = new THREE.Vector3(-0.55, Math.tan((42 * Math.PI) / 180), 0.62).normalize();

  // ---- terrain, textured with land cover and the district outlines
  const t = terrainMesh(hf);
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(t.positions, 3));
  terrainGeo.setAttribute('normal', new THREE.BufferAttribute(t.normals, 3));
  terrainGeo.setAttribute('uv', new THREE.BufferAttribute(t.uvs, 2));
  terrainGeo.setIndex(new THREE.BufferAttribute(t.indices, 1));
  const groundTex = new THREE.CanvasTexture(paintGround(data));
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = 8;
  const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ map: groundTex }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // ---- roads
  const roadMb = new MeshBuilder();
  const sorted = [...data.roads].sort((a, b) => roadStyle(a.cls).order - roadStyle(b.cls).order);
  for (const r of sorted) {
    if (r.tunnel) continue;
    const s = roadStyle(r.cls);
    ribbon(roadMb, r.pts, r.width, hf, s.lift, rgb(s.color));
  }
  const roadArrays = roadMb.build();
  const roads = new THREE.Mesh(
    toGeometry(THREE, roadArrays),
    new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  roads.receiveShadow = true;
  scene.add(roads);

  // ---- buildings: one merged mesh, with a second colour set showing where each height came from
  const bMb = new MeshBuilder();
  const spans: { first: number; count: number; src: HeightSource }[] = [];
  for (const b of data.buildings) {
    if (b.replaced) continue;
    // A stable, slightly different grey per building so neighbours read as separate masses.
    const shade = 0.78 + ((((b.id % 9973) * 37) % 1000) / 1000) * 0.16;
    const wc = new THREE.Color().setRGB(shade, shade * 0.985, shade * 0.96, THREE.SRGBColorSpace);
    const wall: Rgb = [wc.r, wc.g, wc.b];
    const roof: Rgb = [wall[0] * 0.72, wall[1] * 0.72, wall[2] * 0.74];
    const raised = b.minH > 0;
    const bottom = raised ? b.ground + b.minH : b.groundMin - 1;
    const span = extrudeFootprint(bMb, b.outer, b.holes, bottom, b.ground + b.h, wall, roof, raised);
    spans.push({ ...span, src: b.src });
  }
  const bArrays = bMb.build();
  const plainColors = bArrays.colors;
  const sourceColors = new Float32Array(plainColors.length);
  for (const s of spans) {
    const c = rgb(SOURCE_COLORS[s.src]);
    for (let v = s.first; v < s.first + s.count; v++) {
      // Keep the roof darker than the walls, as in the plain colouring.
      const isRoof = bArrays.normals[v * 3 + 1] > 0.5;
      const k = isRoof ? 0.75 : 1;
      sourceColors[v * 3] = c[0] * k;
      sourceColors[v * 3 + 1] = c[1] * k;
      sourceColors[v * 3 + 2] = c[2] * k;
    }
  }
  const buildingGeo = toGeometry(THREE, bArrays);
  const colorAttr = new THREE.BufferAttribute(new Float32Array(plainColors), 3);
  buildingGeo.setAttribute('color', colorAttr);
  const buildings = new THREE.Mesh(buildingGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  scene.add(buildings);

  // ---- trees: mapped single trees plus one every 9 m along mapped tree rows
  const treeSpots: [number, number][] = [];
  for (let i = 0; i < data.trees.length; i += 2) treeSpots.push([data.trees[i], data.trees[i + 1]]);
  for (const line of data.lines) {
    if (line.kind !== 'tree_row') continue;
    let carry = 0;
    for (let i = 2; i < line.pts.length; i += 2) {
      const ax = line.pts[i - 2], ay = line.pts[i - 1], bx = line.pts[i], by = line.pts[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      let d = carry;
      for (; d <= len; d += 9) treeSpots.push([ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len]);
      carry = d - len;
    }
  }
  const crown = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0x6f9a55 }),
    treeSpots.length,
  );
  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.25, 0.35, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0x7a6a58 }),
    treeSpots.length,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  treeSpots.forEach(([x, y], i) => {
    const g = hf.sample(x, y);
    const size = 0.85 + ((i * 7919) % 100) / 100 * 0.4;
    m.compose(new THREE.Vector3(x, g + 8.5 * size, -y), q, new THREE.Vector3(3.3 * size, 4.5 * size, 3.3 * size));
    crown.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(x, g + 2.5 * size, -y), q, new THREE.Vector3(1, 5 * size, 1));
    trunk.setMatrixAt(i, m);
  });
  crown.castShadow = true;
  trunk.castShadow = true;
  scene.add(crown, trunk);

  // ---- labels for main streets and big parks
  const labels = new THREE.Group();
  for (const l of data.labels) {
    if (l.rank > 1) continue;
    const big = l.rank === 0;
    const sprite = makeLabel(THREE, l.text, l.textEn, l.kind === 'park' ? '#1f5a2a' : '#1c2733');
    sprite.userData.big = big;
    sprite.position.set(l.x, hf.sample(l.x, l.y) + (big ? 60 : 40), -l.y);
    labels.add(sprite);
  }
  scene.add(labels);

  return {
    scene, sun, labels,
    setColorMode(mode) {
      (colorAttr.array as Float32Array).set(mode === 'source' ? sourceColors : plainColors);
      colorAttr.needsUpdate = true;
    },
    updateLabels(cam) {
      for (const sprite of labels.children) {
        const d = sprite.position.distanceTo(cam);
        const big = sprite.userData.big as boolean;
        // Height in metres that keeps the label a steady size on screen, within limits.
        const h = Math.min(big ? 260 : 120, Math.max(big ? 9 : 6, d * (big ? 0.03 : 0.022)));
        sprite.scale.set(h * (sprite.userData.aspect as number), h, 1);
        sprite.visible = d < (big ? 9000 : 2500);
      }
    },
    focusShadows(x, y, z, halfExtent) {
      const cam = sun.shadow.camera;
      if (Math.abs(cam.right - halfExtent) > halfExtent * 0.08) {
        cam.left = -halfExtent;
        cam.right = halfExtent;
        cam.top = halfExtent;
        cam.bottom = -halfExtent;
        cam.updateProjectionMatrix();
      }
      sun.target.position.set(x, y, z);
      sun.position.set(x + sunDir.x * 1500, y + sunDir.y * 1500, z + sunDir.z * 1500);
      sun.target.updateMatrixWorld();
    },
    counts: {
      buildingTriangles: bArrays.indices.length / 3,
      roadTriangles: roadArrays.indices.length / 3,
      terrainTriangles: t.indices.length / 3,
      trees: treeSpots.length,
    },
  };
}

function toGeometry(THREE: Three, a: { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }): THREE_NS.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(a.colors, 3));
  g.setIndex(new THREE.BufferAttribute(a.indices, 1));
  return g;
}

/** Paints land cover and the district and core outlines into one texture for the terrain. */
function paintGround(data: GbData): HTMLCanvasElement {
  const t = data.terrain;
  const wM = (t.cols - 1) * t.cell, hM = (t.rows - 1) * t.cell;
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = Math.round((4096 * hM) / wM);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = GROUND_COLOR;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const s = canvas.width / wM;
  // Map metres to pixels with north at the top.
  ctx.setTransform(s, 0, 0, -s, -t.originX * s, (t.originY + hM) * s);
  const trace = (f: number[]): void => {
    ctx.moveTo(f[0], f[1]);
    for (let i = 2; i < f.length; i += 2) ctx.lineTo(f[i], f[i + 1]);
    ctx.closePath();
  };
  for (const a of data.areas) {
    ctx.beginPath();
    trace(a.outer);
    for (const h of a.holes ?? []) trace(h);
    ctx.fillStyle = AREA_COLORS[a.kind];
    ctx.fill('evenodd');
  }
  ctx.lineJoin = 'round';
  ctx.beginPath();
  trace(data.core);
  ctx.strokeStyle = 'rgba(230, 170, 20, 0.9)';
  ctx.lineWidth = 5;
  ctx.setLineDash([24, 16]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  trace(data.boundary);
  ctx.strokeStyle = 'rgba(200, 40, 40, 0.85)';
  ctx.lineWidth = 6;
  ctx.stroke();
  return canvas;
}

function makeLabel(THREE: Three, text: string, sub: string | undefined, color: string): THREE_NS.Sprite {
  const pad = 14, big = 44, small = 26;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const fontBig = `600 ${big}px "Noto Sans Georgian", "Helvetica Neue", system-ui, sans-serif`;
  const fontSmall = `400 ${small}px "Helvetica Neue", system-ui, sans-serif`;
  ctx.font = fontBig;
  let w = ctx.measureText(text).width;
  if (sub) {
    ctx.font = fontSmall;
    w = Math.max(w, ctx.measureText(sub).width);
  }
  canvas.width = Math.ceil(w + pad * 2);
  canvas.height = pad * 2 + big + (sub ? small + 8 : 0);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 12);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = fontBig;
  ctx.fillText(text, canvas.width / 2, pad);
  if (sub) {
    ctx.font = fontSmall;
    ctx.fillStyle = '#4a5560';
    ctx.fillText(sub, canvas.width / 2, pad + big + 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, fog: false }));
  sprite.renderOrder = 10;
  sprite.userData.aspect = canvas.width / canvas.height;
  return sprite;
}
