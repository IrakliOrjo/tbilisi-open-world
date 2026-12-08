// Step 12.4: food kiosks on Chavchavadze, where 5 ₾ buys back 40 health.
//
// Each is a small booth on the far side of the sidewalk from the road, its
// window to the road, with a striped awning and a sign. It is solid. It is
// set down once the ground under it has loaded, since the sidewalk there can
// stand higher than the height map says.
import * as THREE from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { lit, nightAmount } from './light.ts';
import type { Physics } from './physics.ts';
import type { World } from './world.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export interface Kiosk {
  /** Map metres; the way the window faces, degrees clockwise from north. */
  x: number;
  y: number;
  heading: number;
  /** What it sells, in Georgian on the sign and in English in the list. */
  sign: string;
  food: string;
  /** The colours of the awning's stripes and of the sign. */
  colour: string;
}

/**
 * Picked on 7 Dec 2026 by a search along the avenue for a spot beside a sidewalk with nothing solid within 1.4 m:
 * by the start (west), in the middle, and near the courtyard (east). Each keeps at least 0.3 m between the booth and
 * the furthest a walker can stray from its walkway (its width, 0.3 m more for stepping round someone, and the walker's
 * own breadth).
 */
export const KIOSKS: Kiosk[] = [
  { x: -4363.9, y: 2046.9, heading: 173, sign: 'ხაჭაპური', food: 'Khachapuri', colour: '#c0392b' },
  { x: -3426.8, y: 1937.1, heading: -169, sign: 'შაურმა', food: 'Shawarma', colour: '#2e7d32' },
  { x: -2559.6, y: 1742.7, heading: 13, sign: 'ლობიანი', food: 'Lobiani', colour: '#1f5fa8' },
];

/** What a bite gives back, health; and what it costs, ₾. */
export const FOOD = 40, FOOD_PRICE = 5;
/** Step 14.5: what something for a dog costs at a kiosk, ₾. */
export const DOG_FOOD_PRICE = 2;

/** Half the booth's width and depth, and its height, metres. */
const HALF_W = 1.1, HALF_D = 0.7, HEIGHT = 2.5;

/** Where to stand to buy, map metres: in front of the window. */
export function counter(k: Kiosk): { x: number; y: number } {
  const h = (k.heading * Math.PI) / 180;
  return { x: k.x + Math.sin(h) * (HALF_D + 0.8), y: k.y + Math.cos(h) * (HALF_D + 0.8) };
}

export class Kiosks {
  private readonly scene: THREE.Scene;
  private readonly physics: Physics;
  private readonly world: World;
  private readonly placed = new Set<Kiosk>();

  constructor(scene: THREE.Scene, physics: Physics, world: World) {
    this.scene = scene;
    this.physics = physics;
    this.world = world;
  }

  /** Each frame (cheap): sets down any kiosk whose ground has just loaded. */
  update(): void {
    if (this.placed.size === KIOSKS.length) return;
    for (const k of KIOSKS) {
      if (this.placed.has(k) || this.world.groundState(k.x, -k.y) !== 'ready') continue;
      this.placed.add(k);
      this.build(k);
    }
  }

  private build(k: Kiosk): void {
    const top = this.world.heightAt(k.x, -k.y) + 3;
    const hit = this.physics.raycast(k.x, top, -k.y, 0, -1, 0, 8, undefined, true);
    const ground = hit === null ? top - 3 : top - hit;
    const turn = -(k.heading * Math.PI) / 180;
    this.physics.addBox(k.x, ground + HEIGHT / 2, -k.y, HALF_W, HEIGHT / 2, HALF_D, turn);
    const group = booth(k);
    group.position.set(k.x, ground, -k.y);
    group.rotation.y = turn;
    this.scene.add(group);
  }
}

const box = new THREE.BoxGeometry(1, 1, 1);

function paint(hex: string, roughness = 0.8): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness: 0 });
  const c: Node = vec3(...new THREE.Color(hex).toArray());
  m.colorNode = c;
  return lit(m, c);
}

/** The booth, its window facing -z (forward, once turned). */
function booth(k: Kiosk): THREE.Group {
  const g = new THREE.Group();
  const part = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(box, m);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  const wall = paint('#e9e2d0'), base = paint('#6b6b6b'), trim = paint(k.colour, 0.6);
  // Walls below and beside the window, the window's back and the roof.
  part(base, HALF_W * 2, 0.15, HALF_D * 2, 0, 0.075, 0);
  part(wall, HALF_W * 2, 0.85, HALF_D * 2, 0, 0.575, 0);
  part(wall, 0.3, 0.95, HALF_D * 2, -HALF_W + 0.15, 1.475, 0);
  part(wall, 0.3, 0.95, HALF_D * 2, HALF_W - 0.15, 1.475, 0);
  part(wall, HALF_W * 2, 0.95, 0.1, 0, 1.475, HALF_D - 0.05);
  part(wall, HALF_W * 2, 0.55, HALF_D * 2, 0, 2.225, 0);
  part(trim, HALF_W * 2 + 0.2, 0.08, HALF_D * 2 + 0.2, 0, HEIGHT + 0.04, 0);
  // The inside, warm-lit at night.
  const inside = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  inside.colorNode = vec3(0.35, 0.27, 0.2);
  inside.emissiveNode = vec3(1, 0.78, 0.5).mul(float(nightAmount).mul(1.6).add(0.08));
  part(inside, HALF_W * 2 - 0.6, 0.9, 0.05, 0, 1.47, HALF_D - 0.12);
  // The counter, out under the window.
  part(paint('#8a6a4a', 0.7), HALF_W * 2 - 0.4, 0.05, 0.4, 0, 1.02, -HALF_D - 0.1);
  // A striped awning, sloping out over the window.
  const stripes = 6, white = paint('#f4f1ea');
  for (let i = 0; i < stripes; i++) {
    const w = (HALF_W * 2 + 0.2) / stripes;
    const s = part(i % 2 ? white : trim, w, 0.04, 0.8, -HALF_W - 0.1 + w * (i + 0.5), 2.05, -HALF_D - 0.32);
    s.rotation.x = -0.35;
  }
  // The sign over it.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, 0.42), signMaterial(k));
  sign.position.set(0, 2.28, -HALF_D - 0.012);
  sign.rotation.y = Math.PI;
  g.add(sign);
  return g;
}

function signMaterial(k: Kiosk): THREE.MeshStandardNodeMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 98;
  const c = canvas.getContext('2d')!;
  c.fillStyle = k.colour;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#fff';
  c.font = '600 58px "Noto Sans Georgian", "BPG Glaho", system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(k.sign, canvas.width / 2, canvas.height / 2 + 3);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const m = new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.6, metalness: 0 });
  m.emissiveNode = vec3(1, 1, 1).mul(float(nightAmount).mul(0.25));
  return m;
}
