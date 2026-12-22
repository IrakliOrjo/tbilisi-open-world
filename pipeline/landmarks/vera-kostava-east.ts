// The east side of Merab Kostava Street between Melikishvili Avenue and Heroes' Square: the Technical Library's front of
// concrete fins, the Hilton while it is being built (scaffolding, and a hoarding along the pavement), and the Gulf filling
// station with the stone-piered fence north of it. Read from Google's street photographs of April 2025, the library's
// north end from October 2022 and the fence from 2018; sizes are estimates.
import { MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { box, hex, shade } from '../lib/buildings.ts';
import type { BuildingMeshes } from '../lib/buildings.ts';
import { PANE_UV, faceOf, outward, p3, paneCode, plainCode, solidIn, wallQuad } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const SEED = 97;
const CONCRETE = hex('#c4b49b'), DARK = hex('#5b4a40'), STEEL = hex('#8d9092'), PLANK = hex('#a08c6c');

/** The library's outline along the street, north end to south end, and round its north end. */
const LIB_N: Pt = [-1404, 1865], LIB_S: Pt = [-1360, 1789], LIB_NE: Pt = [-1388, 1874], LIB_SE: Pt = [-1348, 1796];

export const library: Landmark = (_f, env, out, generate) => {
  generate({ tidy: true });
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  const g = Math.max(H(LIB_N), H(LIB_S), H([-1382, 1827])), code = plainCode(SEED, MAT.panel);
  const { f: fr, len } = faceOf(LIB_N, LIB_S);
  // Three deep beams with two tall storeys of fins between them, all standing out over the shops.
  const OUT = 2, beams: [number, number][] = [[7.2, 8.5], [12.3, 13.3], [17, 18.2]];
  for (const [y0, y1] of beams) box(out.walls, fr, 0, len, -0.2, OUT, g + y0, g + y1, CONCRETE);
  for (let s = 0; s < 2; s++) {
    const y0 = g + beams[s][1], y1 = g + beams[s + 1][0], n = Math.round(len / 1.9);
    // The storey itself, set back in shadow behind the fins.
    wallQuad(out.walls, fr, 0, len, y0, y1, 0.06, DARK, code, [0, len / 3, 0, 1.2]);
    for (let i = 0; i <= n; i++) {
      // Each fin is wide at one end and narrow at the other, turned about from one storey to the next.
      const x = 0.3 + ((len - 0.6) * i) / n, deep = [OUT, 0.9], lo = deep[s], hi = deep[1 - s], c = shade(CONCRETE, i % 3 ? 1.04 : 0.95);
      for (const e of [-0.14, 0.14]) {
        const k = Math.sign(e);
        out.walls.quad(p3(fr, x + e, 0, y0), p3(fr, x + e, lo, y0), p3(fr, x + e, hi, y1), p3(fr, x + e, 0, y1), [k * fr.tx, 0, -k * fr.ty], shade(c, 0.9));
      }
      out.walls.quad(p3(fr, x - 0.14, lo, y0), p3(fr, x + 0.14, lo, y0), p3(fr, x + 0.14, hi, y1), p3(fr, x - 0.14, hi, y1), outward(fr), c);
    }
  }
  // Under them a dark strip, and at the pavement a row of shops between the kiosk at the north end and the low white building.
  wallQuad(out.walls, fr, 0, len, g + 3.9, g + 7.2, 0.06, DARK, code, [0, len / 3, 0, 1]);
  const FASCIA = ['#b5332c', '#2d5f8a', '#e0ddd4', '#3a3a3a', '#2f6b45', '#c9a227', '#b5332c'].map(hex);
  for (let i = 0; i < 7; i++) {
    const x0 = 14 + i * 4.6, x1 = x0 + 4.6, low = Math.min(H(p3(fr, x0, 1, 0).slice(0, 2) as Pt), H(p3(fr, x1, 1, 0).slice(0, 2) as Pt)) - 0.3;
    wallQuad(out.walls, fr, x0 + 0.3, x1 - 0.3, low + 0.6, g + 3.2, 0.1, hex('#59656b'), paneCode(SEED + i, 4, 16), PANE_UV);
    box(out.walls, fr, x0 + 0.3, x1 - 0.3, 0, 0.16, low - 0.5, low + 0.6, shade(CONCRETE, 0.6));
    box(out.walls, fr, x0 - 0.3, x0 + 0.3, 0, 0.3, low - 0.5, g + 3.9, shade(CONCRETE, 0.85));
    box(out.walls, fr, x0 + 0.3, x1 - 0.3, 0, 0.3, g + 3.2, g + 3.9, FASCIA[i]);
  }
  // Heavy ribs down the north half, every fourth bay.
  for (let x = 3; x < len * 0.5; x += 7.6) box(out.walls, fr, x, x + 0.9, 0, OUT + 0.35, g + 4.4, g + 17, shade(CONCRETE, 1.05));
  // The two ends: blank concrete, with the big round opening at the north one.
  for (const [a, b, hole] of [[LIB_NE, LIB_N, true], [LIB_S, LIB_SE, false]] as [Pt, Pt, boolean][]) {
    const { f: e, len: l } = faceOf(a, b), x0 = hole ? 0 : -OUT, x1 = hole ? l + OUT : l;
    box(out.walls, e, x0, x1, -0.2, 0.5, g + 7.2, g + 18.2, shade(CONCRETE, 0.94));
    if (!hole) continue;
    const c = l * 0.52, r = 2.3, y = g + 13, n = 20;
    for (let i = 0; i < n; i++) {
      const P = (t: number, q: number, d: number): ReturnType<typeof p3> => p3(e, c + Math.cos(t) * q, d, y + Math.sin(t) * q);
      const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
      out.walls.tri(P(0, 0, 0.53), P(t0, r, 0.53), P(t1, r, 0.53), outward(e), hex('#3a2d28'));
      out.walls.quad(P(t0, r, 0.56), P(t1, r, 0.56), P(t1, r + 0.35, 0.56), P(t0, r + 0.35, 0.56), outward(e), shade(CONCRETE, 0.8));
    }
  }
};

/** Scaffolding on one wall: standards, ledgers and plank decks, `top` metres high. */
const scaffold = (out: BuildingMeshes, a: Pt, b: Pt, g: number, top: number): void => {
  const { f: fr, len } = faceOf(a, b), n = Math.max(1, Math.round(len / 2.5));
  if (!out.detail) return;
  for (let i = 0; i <= n; i++) for (const d of [0.5, 1.5]) box(out.detail, fr, (len * i) / n - 0.04, (len * i) / n + 0.04, d - 0.04, d + 0.04, g - 1, g + top, STEEL, false);
  for (let y = 2.4; y < top; y += 2.2) {
    box(out.detail, fr, 0, len, 0.5, 1.5, g + y, g + y + 0.06, PLANK);
    box(out.detail, fr, 0, len, 1.47, 1.53, g + y + 1, g + y + 1.06, STEEL);
  }
};

export const hilton: Landmark = (_f, env, out, generate) => {
  generate({ tidy: true });
  const walls: Pt[] = [[-1369, 1959], [-1435, 1933], [-1430, 1921], [-1432, 1920], [-1418, 1891], [-1415, 1886], [-1408, 1886]];
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  const g = Math.min(...walls.map(H));
  for (const [i, j] of [[0, 1], [3, 4]]) scaffold(out, walls[i], walls[j], g, 26);
  // The hoarding: printed panels, blue sky over a green wood, under a tin roof on posts over the pavement.
  const line: Pt[] = [[-1438.5, 1935], [-1435.5, 1920], [-1421.5, 1889], [-1417.5, 1882.5]];
  for (let k = 1; k < line.length; k++) {
    const { f: fr, len } = faceOf(line[k - 1], line[k]), n = Math.max(1, Math.round(len / 2.5));
    for (let i = 0; i < n; i++) {
      const x0 = (len * i) / n, x1 = (len * (i + 1)) / n, y = H(p3(fr, (x0 + x1) / 2, 0.3, 0).slice(0, 2) as Pt);
      box(out.walls, fr, x0, x1, -0.08, 0, y - 0.6, y + 2.5, hex('#8fb4c9'));
      box(out.walls, fr, x0, x1, 0, 0.02, y - 0.4, y + 0.9, shade(hex('#4f7a3a'), i % 2 ? 1 : 0.9));
      solidIn(out.solids, fr, x0, x1, -0.1, 0.05, y - 0.6, y + 2.5);
    }
    if (out.signs && len > 12) for (const x of [len * 0.25, len * 0.72]) {
      const p = p3(fr, x, 0.06, 0);
      out.signs.push({ id: -610000 - k * 10 - (x > len / 2 ? 1 : 0), dist: 0, x: p[0], y: p[1], h: H([p[0], p[1]]) + 1.75, w: 4.4, height: 1, nx: fr.nx, ny: fr.ny, name: 'Hilton', sub: '', kind: 5, colors: ['#8fb4c9', '#23303c'] });
    }
  }
};

/** The canopy's street edge, north to south. */
const GULF_N: Pt = [-1454, 1975], GULF_S: Pt = [-1446, 1958];
export const gulf: Landmark = (_f, env, out) => {
  const { f: fr, len } = faceOf(GULF_N, GULF_S), H = (x: number, d: number): number => env.ground(...(p3(fr, x, d, 0).slice(0, 2) as Pt));
  const g = Math.max(H(0, 0), H(len, 0), H(0, -8), H(len, -8)), y = g + 4.6;
  const BLUE = hex('#24408e'), ORANGE = hex('#e2601f'), WHITE = hex('#e3e4e2');
  box(out.walls, fr, -0.5, len + 0.5, -8.3, 0.5, y, y + 1, BLUE);
  box(out.walls, fr, -0.52, len + 0.52, -8.32, 0.53, y + 0.08, y + 0.26, ORANGE);
  for (const x of [2.5, len / 2, len - 2.5]) {
    const low = Math.min(H(x, -1.5), H(x, -2.5)) - 0.5;
    box(out.walls, fr, x - 0.35, x + 0.35, -2.4, -1.6, low, y, WHITE, false);
    solidIn(out.solids, fr, x - 0.35, x + 0.35, -2.4, -1.6, low, y);
    // A pump beside each pillar.
    const f0 = H(x + 1.3, -2);
    box(out.walls, fr, x + 0.9, x + 1.7, -2.3, -1.7, f0 - 0.3, f0 + 1.7, ORANGE, false);
    box(out.walls, fr, x + 1, x + 1.6, -1.7, -1.66, f0 + 0.9, f0 + 1.5, hex('#1f2224'));
    solidIn(out.solids, fr, x + 0.9, x + 1.7, -2.3, -1.7, f0 - 0.3, f0 + 1.7);
  }
  // The price board by the street, south of the drive in.
  const px = len + 2.2, pg = H(px, 0.6);
  box(out.walls, fr, px - 0.9, px + 0.9, 0.35, 0.8, pg - 0.4, pg + 6, BLUE);
  box(out.walls, fr, px - 0.92, px + 0.92, 0.33, 0.83, pg + 3.9, pg + 4.15, ORANGE);
  for (let k = 0; k < 6; k++) box(out.walls, fr, px - 0.7, px + 0.7, 0.8, 0.83, pg + 1.2 + k * 0.43, pg + 1.5 + k * 0.43, hex('#23272b'));
  solidIn(out.solids, fr, px - 0.9, px + 0.9, 0.35, 0.8, pg - 0.4, pg + 6);
  if (out.signs) {
    const at = (x: number, d: number, h: number, w: number, height: number, id: number): void => {
      const p = p3(fr, x, d, 0);
      out.signs!.push({ id, dist: 0, x: p[0], y: p[1], h, w, height, nx: fr.nx, ny: fr.ny, name: 'Gulf', sub: '', kind: 5, colors: ['#24408e', '#f0f0ee'] });
    };
    at(len / 2, 0.56, y + 0.63, 3, 0.7, -610101);
    at(px, 0.86, pg + 5, 1.6, 0.9, -610102);
  }
  // Stone piers of the fence that runs on north beside the pavement (the iron between them is in props.json).
  for (let k = 1; k < GULF_FENCE.length; k++) {
    const { f: e, len: l } = faceOf(GULF_FENCE[k], GULF_FENCE[k - 1]), n = Math.round(l / 5);
    for (let i = k === GULF_FENCE.length - 1 ? 0 : 1; i <= n; i++) {
      const x = (l * i) / n, p = p3(e, x, 0, 0), y0 = env.ground(p[0], p[1]);
      box(out.walls, e, x - 0.32, x + 0.32, -0.32, 0.32, y0 - 0.5, y0 + 1.75, hex('#8f887c'), false);
      box(out.walls, e, x + 0.32, x - 0.32, 0.32, -0.32, y0 - 0.5, y0 + 1.75, hex('#8f887c'), false);
      box(out.walls, e, x - 0.4, x + 0.4, -0.4, 0.4, y0 + 1.75, y0 + 1.9, hex('#a29b8e'));
      solidIn(out.solids, e, x - 0.32, x + 0.32, -0.32, 0.32, y0 - 0.5, y0 + 1.9);
    }
  }
};
const GULF_FENCE: Pt[] = [[-1461, 1983], [-1464.4, 1989.2], [-1473.7, 2006.3], [-1481.7, 2020]];
/** The kiosk is mapped as a part of its own: it stands under the canopy, plain and white. */
export const gulfKiosk: Landmark = (_f, _env, _out, generate) => generate({ tidy: true });
