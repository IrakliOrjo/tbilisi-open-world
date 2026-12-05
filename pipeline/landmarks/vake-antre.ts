// 13 Otar Taktakishvili Street, on the corner of Irakli Abashidze Street: the house with the café
// Antre (Entrée) on its ground floor, and the gate into its yard. Built from Street View photographs
// (June 2025) sent by the owner of the project; sizes are read off the photographs, so they are estimates.
//
// A grey rusticated stone ground storey with a frieze of running waves and a ledge over it; big
// shop windows under dark awnings; on Abashidze Street the glass porch of Entrée with its gold
// sign, an arched house door and a glassed-in terrace. Above, four storeys of grey plaster with
// tall small-paned windows between louvred grey shutters, a few iron balconies and one with stone
// balusters, a deep cornice and a tin roof.
import earcut from 'earcut';
import { FINISH, FLOOR, GROUND, MAT, STYLE, bayCode, columnPattern } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { at, block, box, hex, hipRoof, level, linear, railQuad, shade, upright } from '../lib/buildings.ts';
import type { Frame, Surroundings } from '../lib/buildings.ts';
import { chance } from '../lib/archetypes.ts';
import { ringRegion } from '../lib/clip.ts';
import type { Footprint } from '../lib/features.ts';
import type { Solid } from '../lib/furniture.ts';
import { faceOf, outward, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Code, Face, Landmark } from '../lib/landmarks.ts';
import type { Mesh, P3 } from '../lib/mesh.ts';

// ---- heights above the pavement, metres
const PLINTH_TOP = 0.6; // the smooth dark foot of the wall
const SILL = 0.7, HEAD = 3.05; // shop windows
const FRIEZE0 = 3.7, FRIEZE1 = 4.1, LEDGE = 4.3; // frieze band, then the ledge the upper storeys stand on
const STOREY = 3.25, UPPER = 4;

// ---- colours (sRGB; the roof takes linear light)
const PLASTER = hex('#aca79d'), STONE = hex('#8d8c87'), FOOT = hex('#7b7973'), LEDGE_C = hex('#9d9b95');
const CORNICE = hex('#bab5ab'), SHUTTER = hex('#868b8f'), AWNING = hex('#3b3c3e'), FRAME_DARK = hex('#2a2b2d');
const DOOR = hex('#8d9296'), FANLIGHT = hex('#22272b'), PIPE = hex('#6b6d6e'), ALU = hex('#b8bbbc'), GOLD = hex('#a8893a');
const STEEL = hex('#1f2021'), CANVAS = hex('#3b3938'), DECK = hex('#5a4a3c'), POT = hex('#3a3936'), LEAVES = hex('#3d5a2e');
const SLAB = hex('#a9a59c'), IRON = hex('#2e2d2c'), GATE = hex('#c9cbc7'), GATE_RAIL = hex('#b3b6b2'), STUCCO = hex('#cfc8b8');
const HEDGE = hex('#4a6b35');

const SEED = 131;
const ANTRE_NODE = 4921659222;
const bayOf = (metres: number): number => 1.5 + (bayCode(metres) * 6) / 255;
const BAY3 = bayOf(3);

const plain = (material: number, finish: number): Code => plainCode(SEED, material, finish);
const STONE_WALL = plain(MAT.stone, FINISH.ashlar);
const FRIEZE = plain(MAT.stone, FINISH.frieze);
const LOUVRE = plain(MAT.flat, FINISH.louvre);
/** A single pane of glass filling the face, drawn like a window. */
const pane = (width: number, frames: number = FINISH.dark): Code => paneCode(SEED, width, frames);
const game = outward;

// ---------------------------------------------------------------- the ground storey of a street front
interface Opening {
  s0: number; s1: number;
  kind: 'shop' | 'porch' | 'arch' | 'door' | 'small';
  awning?: boolean;
  /** Height of the pavement in front, filled in when the front is built. */
  street?: number;
}
/**
 * The streets slope (Abashidze climbs to the west, Taktakishvili falls to the north) while the frieze
 * runs level, so the heads of the openings and the awnings keep one line above the building's ground
 * level `g`, and their feet follow the pavement: shop windows grow taller downhill, sitting on a
 * taller stone base where they would otherwise be too tall, and shorter uphill.
 */
const openingTop = (o: Opening, g: number): number => g + (o.kind === 'arch' ? 2.55 : o.kind === 'door' ? 2.75 : o.kind === 'small' ? 2.9 : HEAD);
function openingBottom(o: Opening, g: number): number {
  const street = o.street ?? g, top = openingTop(o, g);
  if (o.kind === 'shop') return Math.max(street + 0.3, Math.min(Math.max(street + SILL, top - 2.9), top - 1.9));
  if (o.kind === 'small') return Math.max(street + 0.8, top - 1.45);
  return street + 0.02;
}
const DEPTH: Record<Opening['kind'], number> = { shop: 0.28, porch: 0.3, arch: 0.32, door: 0.3, small: 0.25 };

/** The outline of an opening in the wall plane (along, height), counter-clockwise; an arched door gets its round head. */
function openingRing(o: Opening, g: number): Pt[] {
  const y0 = openingBottom(o, g), y1 = openingTop(o, g);
  if (o.kind !== 'arch') return [[o.s0, y0], [o.s1, y0], [o.s1, y1], [o.s0, y1]];
  const r = (o.s1 - o.s0) / 2, c = (o.s0 + o.s1) / 2, ring: Pt[] = [[o.s0, y0], [o.s1, y0]];
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI;
    ring.push([c + Math.cos(a) * r, y1 + Math.sin(a) * r]);
  }
  return ring;
}

function streetFront(face: Face, openings: Opening[], g: number, low: number, env: Surroundings, out: Parameters<Landmark>[2]): void {
  const { f, len } = face, walls = out.walls, detail = out.detail, glaze = out.glaze;
  const vOf = (y: number): number => (y - g - 0.8) / FLOOR;
  const streetAt = (s: number): number => {
    const p = at(f, s, 0.6);
    return env.ground(p[0], p[1]);
  };
  for (const o of openings) o.street = streetAt((o.s0 + o.s1) / 2);
  // Without the detailed meshes there is nothing to fill a hole with, so far away the wall stays whole.
  const cut = detail && glaze ? openings : [];
  const flat: number[] = [0, low, len, low, len, g + FRIEZE0, 0, g + FRIEZE0], holes: number[] = [];
  for (const o of cut) {
    holes.push(flat.length / 2);
    for (const [s, y] of openingRing(o, g)) flat.push(s, y);
  }
  const tris = earcut(flat, holes);
  const first = walls.pos.length / 3;
  for (let i = 0; i < flat.length; i += 2) {
    const p = at(f, flat[i], 0);
    walls.vertex(p[0], p[1], flat[i + 1], game(f), STONE, { u: flat[i] / BAY3, v: vOf(flat[i + 1]), a: STONE_WALL.a, b: STONE_WALL.b });
  }
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    // Seen from outside, along runs to the right and height up: counter-clockwise faces out.
    const ccw = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1]) > 0;
    if (ccw) walls.idx.push(first + a, first + b, first + c);
    else walls.idx.push(first + a, first + c, first + b);
  }

  // Frieze band and the ledge above it, across the whole front.
  wallQuad(walls, f, 0, len, g + FRIEZE0, g + FRIEZE1, 0.06, STONE, FRIEZE, [0, len / BAY3, 0, 1]);
  if (!detail || !glaze) return;
  box(detail, f, 0, len, 0, 0.055, g + FRIEZE0, g + FRIEZE1, shade(STONE, 0.95));
  box(detail, f, -0.2, len, 0, 0.2, g + FRIEZE1, g + LEDGE, LEDGE_C);
  // The smooth foot of the wall, following the pavement and broken by the doors.
  const foot = (a: number, b: number): void => {
    const n = Math.max(1, Math.ceil((b - a) / 1.5));
    for (let k = 0; k < n; k++) {
      const s0 = a + ((b - a) * k) / n, s1 = a + ((b - a) * (k + 1)) / n, y0 = streetAt(s0) + PLINTH_TOP, y1 = streetAt(s1) + PLINTH_TOP;
      detail.quad(p3(f, s0, 0.05, low + 0.5), p3(f, s1, 0.05, low + 0.5), p3(f, s1, 0.05, y1), p3(f, s0, 0.05, y0), game(f), FOOT);
      detail.quad(p3(f, s0, 0, y0), p3(f, s1, 0, y1), p3(f, s1, 0.05, y1), p3(f, s0, 0.05, y0), [0, 1, 0], shade(FOOT, 1.12));
    }
    detail.quad(p3(f, a, 0, low + 0.5), p3(f, a, 0.05, low + 0.5), p3(f, a, 0.05, streetAt(a) + PLINTH_TOP), p3(f, a, 0, streetAt(a) + PLINTH_TOP), [-f.tx, 0, f.ty], FOOT);
    detail.quad(p3(f, b, 0.05, low + 0.5), p3(f, b, 0, low + 0.5), p3(f, b, 0, streetAt(b) + PLINTH_TOP), p3(f, b, 0.05, streetAt(b) + PLINTH_TOP), [f.tx, 0, -f.ty], FOOT);
  };
  let s = 0;
  for (const o of [...openings].sort((a, b) => a.s0 - b.s0)) {
    if (openingBottom(o, g) > (o.street ?? g) + PLINTH_TOP) continue;
    if (o.s0 - s > 0.05) foot(s, o.s0);
    s = o.s1;
  }
  if (len - s > 0.05) foot(s, len);

  for (const o of openings) {
    const D = DEPTH[o.kind], ring = openingRing(o, g), w = o.s1 - o.s0;
    const y0 = openingBottom(o, g), y1 = openingTop(o, g);
    // Reveals: the stone returning into the wall all round the opening.
    for (let i = 0; i < ring.length; i++) {
      const [sa, ya] = ring[i], [sb, yb] = ring[(i + 1) % ring.length];
      // Facing into the opening: the left of travel, as seen from outside, is the inside of a counter-clockwise ring.
      const nx = -(yb - ya), ny = sb - sa, l = Math.hypot(nx, ny) || 1;
      const inward: [number, number, number] = [(f.tx * nx) / l, ny / l, -(f.ty * nx) / l];
      detail.quad(p3(f, sa, 0, ya), p3(f, sb, 0, yb), p3(f, sb, -D, yb), p3(f, sa, -D, ya), inward, shade(STONE, 0.82));
    }
    if (o.kind === 'shop' || o.kind === 'small') {
      wallQuad(glaze, f, o.s0, o.s1, y0, y1, -D, FRAME_DARK, pane(w), [0, 1, 1, 2]);
      if (o.kind === 'small') {
        // Iron bars.
        for (let k = 1; k < 5; k++) box(detail, f, o.s0 + (w * k) / 5 - 0.012, o.s0 + (w * k) / 5 + 0.012, -0.1, -0.07, y0, y1, IRON);
      }
    } else if (o.kind === 'porch') {
      wallQuad(glaze, f, o.s0, o.s1, y0, y1, -D, ALU, pane(w, 0), [0, 1, 1, 2]);
    } else if (o.kind === 'door') {
      // Two painted leaves under a glazed transom.
      wallQuad(detail, f, o.s0, o.s1, y0, y1 - 0.6, -D, shade(DOOR, 0.8), plain(0, 0), [0, 0, 0, 0]);
      box(detail, f, (o.s0 + o.s1) / 2 - 0.02, (o.s0 + o.s1) / 2 + 0.02, -D, -D + 0.03, y0, y1 - 0.6, FRAME_DARK);
      wallQuad(glaze, f, o.s0, o.s1, y1 - 0.6, y1, -D, FRAME_DARK, pane(w), [0, 1, 1, 2]);
    } else {
      // The arched house door: grey metal leaves, a fanlight with radiating bars, a moulded stone surround.
      const c = (o.s0 + o.s1) / 2, r = w / 2;
      wallQuad(detail, f, o.s0, o.s1, y0, y1, -D, DOOR, plain(0, 0), [0, 0, 0, 0]);
      box(detail, f, c - 0.02, c + 0.02, -D, -D + 0.03, y0, y1, shade(DOOR, 0.7));
      box(detail, f, o.s0, o.s1, -D, -D + 0.04, y1 - 0.06, y1, shade(DOOR, 0.75));
      const back = -D + 0.01;
      for (let k = 0; k < 12; k++) {
        const a0 = (k / 12) * Math.PI, a1 = ((k + 1) / 12) * Math.PI;
        detail.tri(p3(f, c, back, y1), p3(f, c + Math.cos(a0) * r, back, y1 + Math.sin(a0) * r), p3(f, c + Math.cos(a1) * r, back, y1 + Math.sin(a1) * r), game(f), FANLIGHT);
      }
      for (let k = 1; k < 6; k++) {
        // A thin bar from the centre of the fanlight to its rim.
        const a = (k / 6) * Math.PI, ex = c + Math.cos(a) * r, ey = y1 + Math.sin(a) * r, d = back + 0.02;
        detail.quad(p3(f, c, d, y1), p3(f, ex, d, ey), p3(f, ex + 0.03, d, ey), p3(f, c + 0.03, d, y1), game(f), IRON);
      }
      // The surround: a raised band up both sides and round the head.
      box(detail, f, o.s0 - 0.24, o.s0, 0, 0.07, g, y1, shade(STONE, 1.08));
      box(detail, f, o.s1, o.s1 + 0.24, 0, 0.07, g, y1, shade(STONE, 1.08));
      for (let k = 0; k < 10; k++) {
        const a0 = (k / 10) * Math.PI, a1 = ((k + 1) / 10) * Math.PI, R0 = r, R1 = r + 0.24;
        const q = (a: number, R: number, d: number): P3 => p3(f, c + Math.cos(a) * R, d, y1 + Math.sin(a) * R);
        detail.quad(q(a1, R0, 0.07), q(a0, R0, 0.07), q(a0, R1, 0.07), q(a1, R1, 0.07), game(f), shade(STONE, 1.08));
        detail.quad(q(a0, R1, 0), q(a1, R1, 0), q(a1, R1, 0.07), q(a0, R1, 0.07), [0, 1, 0], shade(STONE, 0.95));
      }
    }
    if (o.awning) awning(detail, f, o.s0 - 0.12, o.s1 + 0.12, g + HEAD + 0.28);
  }
}

/** A retractable awning: a sloping sheet out from the wall over a window, with a short front flap. */
function awning(detail: Mesh, f: Frame, x0: number, x1: number, y: number): void {
  const reach = 1.15, drop = 0.42, flap = 0.24, outY = y - drop;
  const up: [number, number, number] = [f.nx * drop, reach, -f.ny * drop];
  detail.quad(p3(f, x0, 0.02, y), p3(f, x1, 0.02, y), p3(f, x1, reach, outY), p3(f, x0, reach, outY), up, AWNING);
  detail.quad(p3(f, x0, 0.02, y), p3(f, x1, 0.02, y), p3(f, x1, reach, outY), p3(f, x0, reach, outY), [-up[0], -up[1], -up[2]], shade(AWNING, 0.7));
  box(detail, f, x0, x1, reach - 0.02, reach + 0.02, outY - flap, outY + 0.02, AWNING);
  for (const [x, side] of [[x0, -1], [x1, 1]] as const) {
    const n: [number, number, number] = [f.tx * side, 0, -f.ty * side];
    detail.tri(p3(f, x, 0.02, y), p3(f, x, reach, outY), p3(f, x, 0.02, outY), n, shade(AWNING, 0.85));
    detail.tri(p3(f, x, 0.02, y), p3(f, x, 0.02, outY), p3(f, x, reach, outY), [-n[0], -n[1], -n[2]], shade(AWNING, 0.85));
    // The folding arm.
    box(detail, f, x - 0.02, x + 0.02, 0, reach, outY - 0.03, outY + 0.01, ALU);
  }
  box(detail, f, x0, x1, 0, 0.12, y - 0.05, y + 0.12, shade(AWNING, 0.9));
}

// ---------------------------------------------------------------- upper storeys of a street front
interface Balcony { bay: number; storey: number; stone?: boolean }

function upperFront(face: Face, bays: number, balconies: Balcony[], g: number, top: number, out: Parameters<Landmark>[2], salt: number): void {
  const { f, len } = face, bayW = len / bays, base = g + LEDGE;
  const win = { w: 0.4, h: 0.6, sill: 0.27 }; // the avenue window, as the shader draws it
  for (let i = 0; i < bays; i++) {
    for (let j = 0; j < UPPER; j++) {
      const y0 = base + j * STOREY, y1 = j === UPPER - 1 ? top : y0 + STOREY;
      const bal = balconies.find((b) => b.bay === i && b.storey === j);
      const code: Code = { a: [STYLE.avenue + 16 * GROUND.homes, SEED, bal ? columnPattern(1, 0) : 0, 0], b: [UPPER + 1, bayCode(bayW), MAT.plaster, FINISH.lattice] };
      wallQuad(out.walls, f, i * bayW, (i + 1) * bayW, y0, y1, 0, PLASTER, code, [i, i + 1, 1 + j, 1 + j + (y1 - y0) / STOREY]);
      if (!out.detail || !out.glaze || !out.rail) continue;
      const c = (i + 0.5) * bayW, fr: Frame = { ...f, o: at(f, c, 0) };
      if (bal) {
        const w = Math.min(bayW * 0.7, 2.3), depth = bal.stone ? 0.85 : 0.7;
        box(out.detail, fr, -w / 2, w / 2, 0, depth, y0 - (bal.stone ? 0.22 : 0.15), y0, bal.stone ? CORNICE : SLAB);
        const kind = bal.stone ? 1 : 0, col = bal.stone ? CORNICE : IRON, h = bal.stone ? 0.95 : 1.0;
        railQuad(out.rail, fr, w / 2, depth - 0.04, -w / 2, depth - 0.04, y0, y0 + h, col, kind);
        railQuad(out.rail, fr, -w / 2 + 0.02, depth - 0.04, -w / 2 + 0.02, 0, y0, y0 + h, col, kind);
        railQuad(out.rail, fr, w / 2 - 0.02, 0, w / 2 - 0.02, depth - 0.04, y0, y0 + h, col, kind);
        if (bal.stone) box(out.detail, fr, -w / 2, w / 2, depth - 0.12, depth + 0.02, y0 + h - 0.08, y0 + h, CORNICE);
        continue;
      }
      // Louvred shutters folded back either side of most windows.
      if (chance(salt + i, j) > 0.85) continue;
      const half = (win.w * bayW) / 2, sw = Math.min(half * 0.95, bayW / 2 - half - 0.12);
      const sy0 = y0 + win.sill * STOREY, sy1 = y0 + (win.sill + win.h) * STOREY;
      for (const side of [-1, 1]) {
        const xa = side < 0 ? -half - sw - 0.02 : half + 0.02, xb = xa + sw;
        wallQuad(out.glaze, fr, xa, xb, sy0, sy1, 0.04, SHUTTER, LOUVRE, [0, 1, 0, 1]);
      }
    }
  }
}

// ---------------------------------------------------------------- the glass porch of Entrée
function porch(detail: Mesh, glaze: Mesh, f: Frame, s0: number, s1: number, street: number, g: number, solids: Solid[] | undefined): void {
  const x0 = s0 - 0.1, x1 = s1 + 0.1, D = 1.15, y0 = street + 0.02, yGlass = g + 2.75, yTop = g + 3.3;
  box(detail, f, x0, x1, 0, D, street - 0.3, y0 + 0.1, ALU); // sill
  // Glass on three sides.
  const front: Frame = { ...f, o: at(f, 0, D) };
  wallQuad(glaze, front, x0 + 0.05, x1 - 0.05, y0 + 0.1, yGlass, 0, ALU, pane(x1 - x0), [0, 1, 1, 2]);
  for (const [x, side] of [[x0, -1], [x1, 1]] as const) {
    // Seen from outside, the far end of a side pane is the one by the wall on the left side and the front on the right.
    const [da, db] = side < 0 ? [0, D] : [D, 0];
    glaze.quad(p3(f, x, da, y0 + 0.1), p3(f, x, db, y0 + 0.1), p3(f, x, db, yGlass), p3(f, x, da, yGlass), [f.tx * side, 0, -f.ty * side], ALU,
      { uv: [[0, 1], [1, 1], [1, 2], [0, 2]], ...pane(1.5) });
  }
  // Frame: corner posts, the door in the middle of the front, and the gold sign box on top.
  const posts = [x0, x1 - 0.07], mid = (x0 + x1) / 2;
  for (const x of posts) box(detail, f, x, x + 0.07, D - 0.07, D, y0, yGlass, ALU);
  for (const x of [mid - 0.5, mid + 0.43]) box(detail, f, x, x + 0.07, D - 0.05, D + 0.01, y0, yGlass, ALU);
  box(detail, f, mid - 0.5, mid + 0.5, D - 0.05, D + 0.01, y0 + 2.15, y0 + 2.22, ALU);
  box(detail, f, mid + 0.25, mid + 0.29, D, D + 0.06, y0 + 0.9, y0 + 1.3, ALU); // handle
  box(detail, f, x0 - 0.03, x1 + 0.03, 0, D + 0.03, yGlass, yTop, GOLD);
  level(detail, f, x0 - 0.03, x1 + 0.03, 0, D + 0.03, yTop, true, shade(GOLD, 0.8));
  solidIn(solids, f, x0, x1, 0, D, street, yTop);
}

// ---------------------------------------------------------------- the glassed-in terrace
function terrace(detail: Mesh, glaze: Mesh, f: Frame, s0: number, s1: number, top: number, env: Surroundings, solids: Solid[] | undefined): void {
  // The deck is level at the height of the pavement's uphill end; the roof hangs from the wall at a fixed height.
  const D = 2.7, yWall = top + 2.95, yFront = top + 2.55;
  let g = -Infinity;
  for (const s of [s0, s1]) for (const d of [0.3, D]) g = Math.max(g, env.ground(...at(f, s, d)));
  level(detail, f, s0, s1, 0, D, g + 0.08, true, DECK);
  upright(detail, f, s1, D, s0, D, g - 0.2, g + 0.08, shade(DECK, 0.8));
  const n = Math.max(2, Math.round((s1 - s0) / 1.9));
  for (let k = 0; k <= n; k++) {
    const x = s0 + ((s1 - s0) * k) / n - 0.04;
    block(detail, f, x, x + 0.08, D - 0.08, D, g, yFront, STEEL);
  }
  for (const x of [s0, s1 - 0.08]) block(detail, f, x, x + 0.08, 0.02, 0.1, g, yWall, STEEL);
  // The canvas roof, sloping out from the wall, with a deep front valance.
  const up: [number, number, number] = [f.nx * (yWall - yFront), D, -f.ny * (yWall - yFront)];
  detail.quad(p3(f, s0 - 0.1, 0.02, yWall), p3(f, s1 + 0.1, 0.02, yWall), p3(f, s1 + 0.1, D + 0.1, yFront), p3(f, s0 - 0.1, D + 0.1, yFront), up, CANVAS);
  detail.quad(p3(f, s0 - 0.1, 0.02, yWall), p3(f, s1 + 0.1, 0.02, yWall), p3(f, s1 + 0.1, D + 0.1, yFront), p3(f, s0 - 0.1, D + 0.1, yFront), [-up[0], -up[1], -up[2]], shade(CANVAS, 0.7));
  box(detail, f, s0 - 0.1, s1 + 0.1, D + 0.06, D + 0.1, yFront - 0.22, yFront + 0.02, CANVAS);
  for (const x of [s0 - 0.1, s1 + 0.1]) box(detail, f, x - 0.02, x + 0.02, 0.02, D + 0.1, yFront - 0.22, yFront, CANVAS);
  // Glazed all round, one pane between each pair of posts, with a rail at table height.
  const yGlass = yFront - 0.22, front: Frame = { ...f, o: at(f, 0, D - 0.04) };
  for (let k = 0; k < n; k++) {
    const a = s0 + ((s1 - s0) * k) / n + 0.04, b = s0 + ((s1 - s0) * (k + 1)) / n - 0.04;
    wallQuad(glaze, front, a, b, g + 0.1, yGlass, 0, STEEL, pane(b - a), [0, 1, 1, 2]);
  }
  for (const [x, side] of [[s0 + 0.04, -1], [s1 - 0.04, 1]] as const) {
    const [da, db] = side < 0 ? [0.1, D - 0.08] : [D - 0.08, 0.1];
    glaze.quad(p3(f, x, da, g + 0.1), p3(f, x, db, g + 0.1), p3(f, x, db, yGlass), p3(f, x, da, yGlass), [f.tx * side, 0, -f.ty * side], STEEL,
      { uv: [[0, 1], [1, 1], [1, 2], [0, 2]], ...pane(D - 0.18) });
  }
  box(detail, f, s0, s1, D - 0.02, D + 0.02, g + 0.95, g + 1.0, STEEL);
  // Box shrubs in pots at the front corners.
  for (const x of [s0 - 0.55, s1 + 0.55]) {
    block(detail, f, x - 0.25, x + 0.25, D - 0.5, D, g, g + 0.45, POT);
    block(detail, f, x - 0.36, x + 0.36, D - 0.62, D + 0.12, g + 0.45, g + 1.2, LEAVES);
    block(detail, f, x - 0.24, x + 0.24, D - 0.5, D, g + 1.2, g + 1.45, shade(LEAVES, 1.1));
  }
  solidIn(solids, f, s0, s1, D - 0.1, D, g, yFront);
  solidIn(solids, f, s0, s0 + 0.1, 0, D, g, yFront);
  solidIn(solids, f, s1 - 0.1, s1, 0, D, g, yFront);
}

// ---------------------------------------------------------------- the yard gate
/**
 * Sheet-metal double gate into the yard, in line with the Taktakishvili front from the corner of the
 * house to the next building, with a pier and a short wall under greenery beyond it. The leaf
 * against the house stands open, swung into the yard.
 */
function yardGate(f: Frame, self: Footprint, env: Surroundings, out: Parameters<Landmark>[2]): void {
  const detail = out.detail;
  if (!detail) return;
  // How far it is to the next building along the line of the front.
  let span = 6;
  for (let x = 0.3; x < 12; x += 0.05) {
    if (env.neighbour(at(f, x, 0.3), self) > 0) { span = x; break; }
  }
  const mid = at(f, span / 2, 0), g = env.ground(mid[0], mid[1]);
  const leaf = 2.15, gap = 0.04, H = 2.1, pier0 = 2 * leaf + 2 * gap + 0.08;
  const pier1 = Math.min(span, pier0 + 0.45);

  /** One leaf: a light grey sheet in a frame of flat bars, with a middle rail. `fr` runs along the leaf from its hinge. */
  const sheet = (fr: Frame, len: number): void => {
    box(detail, fr, 0, len, -0.02, 0.02, g + 0.06, g + H, GATE, true);
    upright(detail, fr, 0, -0.02, len, -0.02, g + 0.06, g + H, shade(GATE, 0.9));
    for (const d of [0.02, -0.06]) {
      const d0 = d, d1 = d + 0.04;
      box(detail, fr, 0, 0.08, d0, d1, g + 0.06, g + H, GATE_RAIL);
      box(detail, fr, len - 0.08, len, d0, d1, g + 0.06, g + H, GATE_RAIL);
      box(detail, fr, 0, len, d0, d1, g + H - 0.08, g + H, GATE_RAIL);
      box(detail, fr, 0, len, d0, d1, g + 0.06, g + 0.14, GATE_RAIL);
      box(detail, fr, 0, len, d0, d1, g + 1.0, g + 1.07, GATE_RAIL);
      for (let k = 1; k < 4; k++) box(detail, fr, (len * k) / 4 - 0.02, (len * k) / 4 + 0.02, d0, d1, g + 0.14, g + H - 0.08, GATE_RAIL);
    }
  };
  // Hinge post against the house, and the open leaf swung into the yard.
  box(detail, f, 0, 0.08, -0.05, 0.05, g - 0.1, g + H + 0.1, IRON);
  const swing = (78 * Math.PI) / 180, ca = Math.cos(swing), sa = Math.sin(swing);
  const dir: Pt = [f.tx * ca - f.nx * sa, f.ty * ca - f.ny * sa];
  const open: Frame = { o: at(f, 0.08 + gap, 0), tx: dir[0], ty: dir[1], nx: dir[1], ny: -dir[0] };
  sheet(open, leaf);
  solidIn(out.solids, open, 0, leaf, -0.05, 0.05, g, g + H);
  // The shut leaf, and the post it closes against.
  const shut: Frame = { ...f, o: at(f, 0.08 + 2 * gap + leaf, 0) };
  sheet(shut, leaf);
  solidIn(out.solids, shut, 0, leaf, -0.05, 0.05, g, g + H);
  // Pier, then a stretch of wall under a hedge as far as the next house.
  if (pier1 > pier0) {
    box(detail, f, pier0, pier1, -0.25, 0.25, g - 0.2, g + 2.45, STUCCO);
    box(detail, f, pier0 - 0.04, pier1 + 0.04, -0.29, 0.29, g + 2.45, g + 2.55, shade(STUCCO, 1.06));
    solidIn(out.solids, f, pier0, pier1, -0.25, 0.25, g, g + 2.55);
  }
  if (span - pier1 > 0.1) {
    box(detail, f, pier1, span, -0.15, 0.15, g - 0.2, g + 2.25, shade(STUCCO, 0.95));
    block(detail, f, pier1 - 0.1, span, -0.5, 0.35, g + 2.25, g + 2.85, HEDGE);
    block(detail, f, pier1 + 0.2, span - 0.2, -0.45, 0.25, g + 2.85, g + 3.15, shade(HEDGE, 1.12));
    solidIn(out.solids, f, pier1, span, -0.15, 0.15, g, g + 2.25);
  }
  // Greenery from the yard hanging over the top of the gate.
  block(detail, f, pier0 - 1.4, pier0 + 0.2, -0.9, -0.1, g + H + 0.05, g + H + 0.6, HEDGE);
}

// ---------------------------------------------------------------- the house
export const antreHouse: Landmark = (fp, env, out) => {
  const corner = (dx: number, dy: number): Pt => fp.outer.reduce((best, p) => (p[0] * dx + p[1] * dy > best[0] * dx + best[1] * dy ? p : best));
  const NE = corner(1, 1), SE = corner(1, -1), SW = corner(-1, -1), NW = corner(-1, 1);
  const south = faceOf(SW, SE), east = faceOf(SE, NE), north = faceOf(NE, NW), west = faceOf(NW, SW);
  let sum = 0, low = Infinity;
  for (const p of fp.outer) {
    const h = env.ground(p[0], p[1]);
    sum += h;
    low = Math.min(low, h);
  }
  const g = sum / fp.outer.length, top = g + LEDGE + UPPER * STOREY;
  low -= 1;

  // ---- Abashidze Street, laid out from the street corner going west (metres from the corner).
  const L = south.len, fromCorner = (e0: number, e1: number, kind: Opening['kind'], awn = false): Opening => ({ s0: L - e1, s1: L - e0, kind, awning: awn });
  const southOpenings: Opening[] = [
    fromCorner(1.5, 4.3, 'shop', true), // Antre's window
    fromCorner(5.5, 7.7, 'porch'), // the way into Entrée, through its glass porch
    fromCorner(8.7, 10.2, 'arch'), // the house door
    fromCorner(11.0, 12.1, 'small'),
    fromCorner(13.2, 15.8, 'shop'), // behind the terrace
    fromCorner(17.0, 19.6, 'shop'),
    fromCorner(21.2, 23.8, 'shop'),
    fromCorner(25.0, 27.6, 'shop'),
    fromCorner(29.6, 30.9, 'door'),
    fromCorner(32.2, 34.8, 'shop'),
    fromCorner(35.9, 37.1, 'small'),
  ].filter((o) => o.s0 > 0.4);
  const E = east.len;
  const eastOpenings = ([
    { s0: 1.6, s1: 4.35, kind: 'shop', awning: true },
    { s0: 6.1, s1: 8.85, kind: 'shop', awning: true },
    { s0: 10.6, s1: 13.35, kind: 'shop', awning: true },
  ] as Opening[]).filter((o) => o.s1 < E - 0.4);
  streetFront(south, southOpenings, g, low, env, out);
  streetFront(east, eastOpenings, g, low, env, out);
  wallQuad(out.walls, south.f, 0, L, g + FRIEZE1, g + LEDGE, 0, STONE, STONE_WALL, [0, L / BAY3, 0, 0]);
  wallQuad(out.walls, east.f, 0, E, g + FRIEZE1, g + LEDGE, 0, STONE, STONE_WALL, [0, E / BAY3, 0, 0]);

  // ---- upper storeys of the two street fronts
  const southBays = Math.round(L / 3.45), eastBays = Math.round(E / 3.75);
  upperFront(south, southBays, [
    { bay: southBays - 3, storey: 1 }, { bay: southBays - 3, storey: 2 }, { bay: southBays - 3, storey: 3 },
    { bay: 4, storey: 1 }, { bay: 6, storey: 3 }, { bay: 1, storey: 2 },
  ], g, top, out, 500);
  upperFront(east, eastBays, [{ bay: eastBays - 1, storey: 3, stone: true }, { bay: eastBays - 1, storey: 1 }], g, top, out, 700);

  // ---- the yard and the side: plain plastered walls with ordinary windows, or blind against a neighbour
  for (const face of [north, west]) {
    const { f, len } = face;
    let covered = 0, samples = 0;
    for (let s = Math.min(1.2, len / 2); s < len; s += 2.5) {
      samples++;
      if (env.neighbour(at(f, s, 0.6), fp) >= 9) covered++;
    }
    const blind = samples > 0 && covered / samples >= 0.6;
    const bays = Math.max(1, Math.round(len / 3.4)), bayW = len / bays;
    const code = (ground: number): Code => blind
      ? { a: [STYLE.plain + 16 * GROUND.blank, SEED, 0, 0], b: [0, bayCode(bayW), MAT.weathered, 0] }
      : { a: [STYLE.avenue + 16 * ground, SEED, 0, 0], b: [UPPER + 1, bayCode(bayW), MAT.plaster, 0] };
    const vLow = -(g + 0.8 - low) / (LEDGE - 0.8);
    wallQuad(out.walls, f, 0, len, low, g + LEDGE, 0, PLASTER, code(GROUND.homes), [0, bays, vLow, 1]);
    wallQuad(out.walls, f, 0, len, g + LEDGE, top, 0, PLASTER, code(GROUND.homes), [0, bays, 1, 1 + UPPER]);
  }

  // ---- roof and cornice
  const region = ringRegion(oriented([SW, SE, NE, NW], true));
  hipRoof(out.roofs, out.detail, region, top, { pitch: 0.48, maxRise: 3.6, overhang: 0.5, color: linear(hex('#6f6a64')), trim: CORNICE });
  if (!out.detail || !out.glaze || !out.rail) return;
  const detail = out.detail;
  for (const { f, len } of [south, east, north, west]) {
    box(detail, f, -0.45, len + 0.45, 0, 0.45, top - 0.22, top, CORNICE);
    box(detail, f, -0.3, len + 0.3, 0, 0.3, top - 0.45, top - 0.22, shade(CORNICE, 0.94));
    box(detail, f, -0.15, len + 0.15, 0, 0.15, top - 0.62, top - 0.45, shade(CORNICE, 0.9));
  }
  // Rain pipes down the street fronts.
  for (const [f, s] of [[south.f, L - 8.2], [south.f, L - 28.4], [east.f, E - 0.35]] as const) {
    box(detail, f, s - 0.06, s + 0.06, 0.04, 0.16, g, top - 0.6, PIPE);
  }

  // ---- in front of the house
  const porchO = southOpenings[1];
  porch(detail, out.glaze, south.f, porchO.s0, porchO.s1, porchO.street ?? g, g, out.solids);
  terrace(detail, out.glaze, south.f, L - 20.4, L - 12.6, g, env, out.solids);
  // Two air conditioners on the pavement by the porch.
  const acG = env.ground(...at(south.f, L - 5, 0.3));
  for (const x of [L - 5.4, L - 4.5]) {
    box(detail, south.f, x - 0.4, x + 0.4, 0.05, 0.35, acG - 0.05, acG + 0.62, hex('#e4e3df'));
    upright(detail, south.f, x + 0.28, 0.355, x - 0.28, 0.355, acG + 0.08, acG + 0.54, hex('#3a3c3d'));
  }
  solidIn(out.solids, south.f, L - 5.8, L - 4.1, 0.05, 0.35, acG, acG + 0.62);
  yardGate({ ...east.f, o: NE }, fp, env, out);

  // ---- sign boards: Entrée's gold box over its porch, the other shops over their windows
  if (out.signs) {
    const front = at(south.f, (porchO.s0 + porchO.s1) / 2, 1.2);
    out.signs.push({
      id: ANTRE_NODE, dist: 0, x: front[0], y: front[1], h: g + 3.02, w: porchO.s1 - porchO.s0, height: 0.46,
      nx: south.f.nx, ny: south.f.ny, name: 'Entrée', kind: 1, colors: ['#a8893a', '#f6f0dc'],
    });
    const free = southOpenings.filter((o) => o.kind === 'shop' && !o.awning && o.s1 < L - 20.4);
    for (const shop of env.shopNames?.(SW, SE) ?? []) {
      if (shop.id === ANTRE_NODE || !free.length) continue;
      const s = (shop.p[0] - SW[0]) * south.f.tx + (shop.p[1] - SW[1]) * south.f.ty;
      free.sort((a, b) => Math.abs((a.s0 + a.s1) / 2 - s) - Math.abs((b.s0 + b.s1) / 2 - s));
      const o = free.shift()!;
      const p = at(south.f, (o.s0 + o.s1) / 2, 0.07);
      out.signs.push({ id: shop.id, dist: 0, x: p[0], y: p[1], h: g + 3.38, w: o.s1 - o.s0, height: 0.42, nx: south.f.nx, ny: south.f.ny, name: shop.name, sub: shop.sub, kind: shop.kind });
    }
  }
};
