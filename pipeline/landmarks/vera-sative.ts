// Sative Street and the embankment below it: the VeraNda tower, the Vere Basketball Palace, the Portal filling station under
// the cliff and Meama's container beside it. The tower and the palace are read from a visitor's round photograph of 2017 and
// one from the air of June 2024, the embankment from Google's street photographs of May 2026; sizes are estimates.
import { MAT } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, cap, hex, linear, shade } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { PANE_UV, faceOf, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const SEED = 211;

/** VeraNda's corners: north-west, south-west, south-east. */
const VN: Pt = [-1287, 1847.7], VS: Pt = [-1285.6, 1823.1], VE: Pt = [-1272.9, 1823.8];
export const veranda: Landmark = (f, env, out, generate) => {
  // The lot falls away behind: the ground floor is level with the street before it, not with the middle of the lot.
  const lot = f.outer.reduce((s, p) => s + env.ground(p[0], p[1]), 0) / f.outer.length;
  const street = env.ground(-1280, 1817), mean = Math.max(lot, street - 0.6);
  generate({ sink: lot - mean });
  const BEIGE = hex('#d5c8a9'), GREY = hex('#c9cbd0'), TEAL = hex('#2f7f80'), DARK = hex('#4a4552');
  const top = mean + f.b.h + 0.55;
  const west = faceOf(VN, VS), south = faceOf(VS, VE);
  // The clinic's teal glass round the foot of the street corner.
  for (const [w, x0, x1] of [[west, west.len - 11, west.len], [south, 0, south.len]] as const) {
    const n = Math.round((x1 - x0) / 2.6), low = mean - 0.2;
    box(out.walls, w.f, x0, x1, 0, 0.18, lot - 2, low + 0.5, shade(BEIGE, 0.8));
    for (let i = 0; i < n; i++) wallQuad(out.walls, w.f, x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n, low + 0.5, low + 3.5, 0.17, TEAL, paneCode(SEED + i, 3, 0), PANE_UV);
    box(out.walls, w.f, x0, x1, 0, 0.45, low + 3.5, low + 3.85, shade(BEIGE, 0.95));
  }
  // From the sixth storey the corner steps out over the lower ones: a ledge, and piers up the edges.
  const step = mean + 18.6;
  box(out.walls, west.f, west.len - 11, west.len + 0.3, 0, 0.45, step, step + 0.5, BEIGE);
  box(out.walls, south.f, -0.45, south.len - 3.4, 0, 0.45, step, step + 0.5, BEIGE);
  box(out.walls, west.f, west.len - 0.9, west.len + 0.45, 0, 0.45, step + 0.5, top, BEIGE);
  box(out.walls, south.f, -0.45, 0.9, 0, 0.45, step + 0.5, top, BEIGE);
  box(out.walls, west.f, west.len - 11, west.len - 10.1, 0, 0.45, step + 0.5, top, BEIGE);
  // The rounded pale pier that runs the whole height of the front.
  for (let k = 0; k < 5; k++) {
    const d = 0.35 + 0.5 * Math.sin(((k + 0.5) / 5) * Math.PI), x = south.len - 3.4 + (k * 2.6) / 5;
    box(out.walls, south.f, x, x + 2.6 / 5, 0, d, lot - 1, top + 1.4, GREY);
  }
  // The open gallery on the roof: dark posts under a pale slab, stepped back.
  box(out.walls, south.f, 0.6, south.len - 0.6, -9, -0.8, top + 2.6, top + 3, BEIGE);
  for (let x = 1; x < south.len - 0.6; x += 2.6) for (const d of [-8.4, -1.4]) box(out.walls, south.f, x - 0.2, x + 0.2, d - 0.2, d + 0.2, top - 0.6, top + 2.6, shade(BEIGE, 0.9), false);
  box(out.walls, south.f, 1.2, south.len - 1.2, -8, -2.6, top - 0.6, top + 2.6, DARK);
};

export const palace: Landmark = (f, env, out) => {
  const ring = oriented(f.outer, true), H = (p: Pt): number => env.ground(p[0], p[1]), hs = ring.map(H);
  const lo = Math.min(...hs), g = hs.reduce((a, b) => a + b, 0) / hs.length, EAVE = g + 10.5;
  const WALL = hex('#99949b'), LOW = hex('#a69f90'), FRAME = hex('#7a5340'), GLASS = hex('#4f6f97'), rough = plainCode(SEED, MAT.weathered);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], { f: fr, len } = faceOf(a, b);
    if (len < 0.1) return;
    wallQuad(out.walls, fr, 0, len, lo - 1, EAVE, 0, WALL, rough, [0, len / 3, 0, 3.8]);
    const c = Math.floor(len / 5);
    if (fr.ny > 0.8 && len > 20) {
      // Along Sative Street: big windows in brown frames high in the wall.
      for (let k = 0; k < c; k++) {
        const x0 = (len * k) / c, x1 = (len * (k + 1)) / c;
        box(out.walls, fr, x0, x0 + 0.5, 0, 0.35, lo - 0.5, EAVE - 0.6, FRAME);
        wallQuad(out.walls, fr, x0 + 0.5, x1, g + 4.2, EAVE - 1.2, 0.08, GLASS, paneCode(SEED + k, 3, 0), PANE_UV);
        box(out.walls, fr, x0 + 0.5, x1, 0, 0.12, lo - 0.5, g + 4.2, LOW);
      }
      box(out.walls, fr, 0, len, 0, 0.5, EAVE - 0.7, EAVE + 0.3, WALL);
    } else if (fr.nx < -0.8 && len > 20) {
      // The west side: the hall hangs out over the pavement on brackets, with a row of low rooms under it.
      wallQuad(out.walls, fr, 0, len, g + 4, EAVE + 0.5, 3, WALL, rough, [0, len / 3, 0, 2.2]);
      box(out.walls, fr, 0, len, 0, 2.98, g + 3.95, EAVE + 0.45, WALL);
      box(out.walls, fr, 2, len - 6, 0, 2.2, lo - 0.5, g + 2.9, LOW);
      solidIn(out.solids, fr, 2, len - 6, 0, 2.2, lo - 0.5, g + 2.9);
      for (let x = 5; x < len - 8; x += 5) wallQuad(out.walls, fr, x, x + 1.8, g + 1.5, g + 2.3, 2.24, GLASS, paneCode(SEED + x, 2, 32), PANE_UV);
      for (let x = 1; x < len; x += 6) box(out.walls, fr, x, x + 0.3, 0, 2.6, g + 3.4, g + 4, shade(LOW, 0.85));
    }
  });
  // The roof: a flat rim, and over the court a low cone of sheet metal rising to a round cap.
  const METAL = hex('#a9aeac'), C: Pt = [-1270.5, 1782], R = 21, N = 36;
  cap(out.roofs, ringRegion(ring), EAVE, true, linear(shade(METAL, 0.92)));
  const at = (r: number, k: number, y: number): [number, number, number] => [C[0] + Math.cos((k / N) * Math.PI * 2) * r, C[1] + Math.sin((k / N) * Math.PI * 2) * r, y];
  for (let k = 0; k < N; k++) {
    const t = ((k + 0.5) / N) * Math.PI * 2, n: [number, number, number] = [Math.cos(t) * 0.17, 0.98, -Math.sin(t) * 0.17], c = linear(shade(METAL, k === 27 || k === 28 || k === 29 ? 0.8 : k % 2 ? 1 : 1.05));
    out.roofs.tri(at(R, k, EAVE + 0.05), at(R, k + 1, EAVE + 0.05), at(0, 0, EAVE + 3.7), n, c);
    out.roofs.tri(at(1.6, k, EAVE + 3.95), at(1.6, k + 1, EAVE + 3.95), at(0, 0, EAVE + 4.15), [0, 1, 0], linear(hex('#c9d3d8')));
    const o: [number, number, number] = [Math.cos(t), 0, -Math.sin(t)];
    out.walls.quad(at(1.6, k, EAVE + 3.2), at(1.6, k + 1, EAVE + 3.2), at(1.6, k + 1, EAVE + 3.95), at(1.6, k, EAVE + 3.95), o, shade(METAL, 0.9));
  }
};

/** The Portal canopy's edge along the embankment, south to north. */
const PS: Pt = [-1005.9, 1802.2], PN: Pt = [-1012.2, 1819.8];
export const portal: Landmark = (_f, env, out) => {
  const { f: fr, len } = faceOf(PS, PN), H = (x: number, d: number): number => env.ground(...(p3(fr, x, d, 0).slice(0, 2) as Pt));
  const g = Math.max(H(0, 0), H(len, 0), H(len / 2, -4)), y = g + 4.7;
  const WHITE = hex('#e8e8e6'), RED = hex('#c8322c'), BLACK = hex('#26282a'), GREY = hex('#b9bdbf');
  // The canopy: a white edge with a red line along its foot.
  box(out.walls, fr, -2.5, len + 2.5, -7.8, 0.6, y, y + 1.15, WHITE);
  box(out.walls, fr, -2.53, len + 2.53, -7.83, 0.64, y + 0.22, y + 0.42, RED);
  [2, len / 2, len - 2].forEach((x) => {
    // Two pale posts with a board of prices between them, and a red pump at their foot.
    const low = Math.min(H(x - 1.2, -2), H(x + 1.2, -2)) - 0.4;
    for (const e of [-1.2, 1.2]) {
      box(out.walls, fr, x + e - 0.22, x + e + 0.22, -2.25, -1.75, low, y, WHITE, false);
      box(out.walls, fr, x + e + 0.22, x + e - 0.22, -1.75, -2.25, low, y, WHITE, false);
      solidIn(out.solids, fr, x + e - 0.22, x + e + 0.22, -2.25, -1.75, low, y);
    }
    box(out.walls, fr, x - 1.45, x + 1.45, -2.35, -1.62, y - 1.75, y, BLACK);
    box(out.walls, fr, x - 1.47, x + 1.47, -2.37, -1.6, y - 0.32, y, RED);
    for (let k = 0; k < 4; k++) box(out.walls, fr, x - 1.2, x + 1.2, -1.62, -1.59, y - 1.6 + k * 0.32, y - 1.42 + k * 0.32, hex('#a8402f'));
    const f0 = H(x, -2);
    box(out.walls, fr, x - 0.45, x + 0.45, -2.3, -1.7, f0 - 0.3, f0 + 1.9, RED, false);
    box(out.walls, fr, x + 0.45, x - 0.45, -1.7, -2.3, f0 - 0.3, f0 + 1.9, RED, false);
    box(out.walls, fr, x - 0.32, x + 0.32, -1.7, -1.67, f0 + 1, f0 + 1.65, BLACK);
    solidIn(out.solids, fr, x - 0.45, x + 0.45, -2.3, -1.7, f0 - 0.3, f0 + 1.9);
  });
  // The station's grey back wall, against the hill.
  box(out.walls, fr, 0, len + 1.5, -7.9, -7.4, Math.min(H(0, -7.6), H(len, -7.6)) - 1, y, GREY);
  solidIn(out.solids, fr, 0, len + 1.5, -7.9, -7.4, g - 1, y);
  for (let i = 0; i < 4; i++) wallQuad(out.walls, fr, len * 0.45 + i * 1.7, len * 0.45 + i * 1.7 + 1.5, g + 1.5, g + 2.9, -7.36, hex('#7f8b92'), paneCode(SEED + i, 2, 32), PANE_UV);
  // The tall board of prices south of the drive.
  const px = -1.2, pg = H(px, 2.2);
  box(out.walls, fr, px - 0.2, px + 0.2, 2.1, 2.4, pg - 0.4, pg + 3, BLACK, false);
  box(out.walls, fr, px + 0.2, px - 0.2, 2.4, 2.1, pg - 0.4, pg + 3, BLACK, false);
  for (const s of [1, -1]) {
    const [x0, x1] = s > 0 ? [px - 0.8, px + 0.8] : [px + 0.8, px - 0.8], [d0, d1] = s > 0 ? [2, 2.5] : [2.5, 2];
    box(out.walls, fr, x0, x1, d0, d1, pg + 3, pg + 8, RED);
    for (let k = 0; k < 6; k++) box(out.walls, fr, x0 + s * 0.12, x1 - s * 0.12, d0, d1 + s * 0.03, pg + 3.2 + k * 0.78, pg + 3.85 + k * 0.78, BLACK);
  }
  solidIn(out.solids, fr, px - 0.8, px + 0.8, 2, 2.5, pg - 0.4, pg + 8);
  if (out.signs) for (const [x, name, id] of [[len - 1.4, 'Portal', -620101], [1.4, 'პორტალი', -620102]] as const) {
    const p = p3(fr, x, 0.67, 0);
    out.signs.push({ id, dist: 0, x: p[0], y: p[1], h: y + 0.76, w: 3.4, height: 0.62, nx: fr.nx, ny: fr.ny, name, sub: '', kind: 5, colors: ['#e8e8e6', '#2a4b9b'] });
  }
};

/** Meama: a black kiosk with a pale ribbed container laid across its roof. */
const MS: Pt = [-1025.7, 1831], MN: Pt = [-1027.3, 1836.6];
export const meama: Landmark = (_f, env, out) => {
  const { f: fr, len } = faceOf(MS, MN), g = Math.min(env.ground(...MS), env.ground(...MN)), BLACK = hex('#25272a'), IVORY = hex('#dcd8c4');
  for (const [x0, x1, d0, d1, y0, y1, c] of [[0.3, len - 0.3, -2.8, 0, g - 0.4, g + 2.7, BLACK], [-0.6, len + 0.6, -2.9, 0.5, g + 2.7, g + 5.1, IVORY]] as const) {
    box(out.walls, fr, x0, x1, d0, d1, y0, y1, c);
    box(out.walls, fr, x1, x0, d1, d0, y0, y1, c);
  }
  wallQuad(out.walls, fr, 1, len - 1, g + 0.9, g + 2.3, 0.04, hex('#5b6468'), paneCode(SEED, 3, 16), PANE_UV);
  if (out.detail) for (let x = -0.4; x < len + 0.6; x += 0.4) box(out.detail, fr, x, x + 0.1, 0.5, 0.54, g + 2.8, g + 5, shade(IVORY, 0.9));
  solidIn(out.solids, fr, 0, len, -2.8, 0.1, g - 0.4, g + 5.1);
  if (out.signs) {
    const p = p3(fr, len / 2, 0.58, 0);
    out.signs.push({ id: -620103, dist: 0, x: p[0], y: p[1], h: g + 3.9, w: 4.2, height: 0.95, nx: fr.nx, ny: fr.ny, name: 'MEAMA', sub: '', kind: 5, colors: ['#dcd8c4', '#23282a'] });
  }
};
