// Step 3.4: boards with words on them. Shop signs carry the real names from
// the map, in Georgian with the Latin name underneath where the map has both;
// street name plates hang on the walls near corners. The words of each tile
// are painted onto one picture, and all its boards are drawn from that.
import * as THREE from 'three/webgpu';
import { attribute, userData } from 'three/tsl';
import { forget } from './forget.ts';
import { releaseCanvas } from './pictures.ts';
import { lit, nightAmount } from './light.ts';
import type { TileProps } from './types.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const CELL_W = 384, CELL_H = 64, COLUMNS = 2;
const FONT = '"Noto Sans Georgian", "BPG Nino Mtavruli", "Helvetica Neue", Helvetica, Arial, sans-serif';
/** Background and lettering by trade: food, cafés, health, banks and offices, clothes and beauty, the rest. */
const STYLES: [string, string][][] = [
  [['#c62828', '#ffffff'], ['#2e7d32', '#ffffff'], ['#f4c20d', '#1b1b1b'], ['#ffffff', '#c62828']],
  [['#1c1a18', '#f1e3c6'], ['#3e2723', '#ffecb3'], ['#f5f0e6', '#2b2b2b'], ['#7b1e1e', '#fbe9d0']],
  [['#ffffff', '#1b8f4d'], ['#1b8f4d', '#ffffff'], ['#e8f4ff', '#0d5aa7']],
  [['#0f2a4d', '#ffffff'], ['#ffffff', '#0f2a4d'], ['#8a1538', '#ffffff'], ['#f37021', '#ffffff']],
  [['#111111', '#ffffff'], ['#ffffff', '#111111'], ['#e9d8d0', '#5a2a3a']],
  [['#263238', '#ffffff'], ['#1565c0', '#ffffff'], ['#eeeeee', '#222222'], ['#5d4037', '#fff3e0'], ['#00695c', '#ffffff']],
];
/** The kind of board that is a street name plate, not a shop sign. */
export const PLATE = 9;

function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

type Board = TileProps['boards'][number];

/** Paints one board into its cell. It is drawn at the board's true proportions and stretched to the cell. */
function paintBoard(g: CanvasRenderingContext2D, b: Board, x: number, y: number): void {
  const wide = Math.max(40, CELL_H * (b.w / b.ht));
  g.save();
  g.translate(x, y);
  g.scale(CELL_W / wide, 1);
  const plate = b.k === PLATE;
  const styles = STYLES[Math.min(b.k, STYLES.length - 1)], [bg, fg] = plate ? ['#1d4f9c', '#ffffff'] : b.c ?? styles[hashOf(b.t) % styles.length];
  g.fillStyle = bg;
  g.fillRect(0, 0, wide, CELL_H);
  if (plate) {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.5;
    g.strokeRect(3.5, 3.5, wide - 7, CELL_H - 7);
  }
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (text: string, size: number, weight: number, cy: number): void => {
    let px = size;
    g.font = `${weight} ${px}px ${FONT}`;
    const room = wide - (plate ? 18 : 14), w = g.measureText(text).width;
    if (w > room) {
      px = Math.max(9, (px * room) / w);
      g.font = `${weight} ${px}px ${FONT}`;
    }
    g.fillText(text, wide / 2, cy, room);
  };
  if (b.s) {
    fit(b.t, plate ? 22 : 28, 700, CELL_H * 0.37);
    fit(b.s, plate ? 13 : 15, 500, CELL_H * 0.75);
  } else fit(b.t, plate ? 24 : 34, 700, CELL_H * 0.52);
  g.restore();
}

let shared: THREE.MeshStandardNodeMaterial | null = null;
/** One material for every tile's boards; each mesh brings its own picture, so nothing is rebuilt when a tile arrives. */
function boardMaterial(): THREE.MeshStandardNodeMaterial {
  if (shared) return shared;
  shared = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0 });
  const color: Node = (userData('picture', 'texture') as Node).rgb;
  shared.colorNode = color;
  shared.emissiveNode = color.mul(attribute('glow', 'float')).mul(nightAmount).mul(0.9);
  return lit(shared, color);
}

/** All the boards of one tile as a single mesh with its own picture. */
export function makeBoards(boards: Board[], anisotropy: number): THREE.Mesh | null {
  if (!boards.length) return null;
  const rows = Math.ceil(boards.length / COLUMNS);
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLUMNS;
  canvas.height = CELL_H * rows;
  const g = canvas.getContext('2d')!;
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], glow: number[] = [], idx: number[] = [];
  boards.forEach((b, i) => {
    const col = i % COLUMNS, row = Math.floor(i / COLUMNS);
    paintBoard(g, b, col * CELL_W, row * CELL_H);
    // The board faces along its heading; its right-hand end is to the right of someone reading it.
    const nx = Math.sin(b.a), nz = -Math.cos(b.a), rx = nz, rz = -nx;
    const cx = b.x, cy = b.h, cz = -b.y, hw = b.w / 2, hh = b.ht / 2;
    // A sliver in from the cell edges, so neighbours do not bleed in.
    const u0 = (col + 0.004) / COLUMNS, u1 = (col + 0.996) / COLUMNS, v0 = 1 - (row + 0.97) / rows, v1 = 1 - (row + 0.03) / rows;
    const first = pos.length / 3;
    for (const [sx, sy, u, v] of [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]]) {
      pos.push(cx + rx * hw * sx, cy + hh * sy, cz + rz * hw * sx);
      nor.push(nx, 0, nz);
      uvs.push(u, v);
      // Shop signs are lit at night; street plates are not.
      glow.push(b.k === PLATE ? 0 : 1);
    }
    idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
  });
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = anisotropy;
  releaseCanvas(picture);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  geometry.setIndex(idx);
  const mesh = new THREE.Mesh(geometry, boardMaterial());
  mesh.receiveShadow = true;
  mesh.userData.picture = picture;
  return mesh;
}

export function disposeBoards(mesh: THREE.Mesh): void {
  forget(mesh);
  mesh.geometry.dispose();
  (mesh.userData.picture as THREE.Texture).dispose();
}
