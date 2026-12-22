// Heroes' Square: the Heroes Memorial in the middle of the roundabout, and the domed house on the hill above it.
// The memorial is a 51 m tower of ribbed pale plates in overlapping tiers, each tier turned a little on the one below,
// with a crown of thin blades, on a round white bed with beams running out from its foot. Heights from the map; the rest
// read from Google's street photographs of October 2026 and June 2025, sizes estimated.
import { MAT } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { hex, shade } from '../lib/buildings.ts';
import { faceOf, plainCode, solidIn } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';
import type { P3 } from '../lib/mesh.ts';

const SEED = 41, PLATE = hex('#cbc8bd'), GAP = hex('#5d5b55'), BED = hex('#dcd9cf'), BEAM = hex('#cfc6b2');
const C: Pt = [-1582, 2191];

export const heroesMemorial: Landmark = (_f, env, out) => {
  const g = env.ground(C[0], C[1]), code = plainCode(SEED, MAT.ribbed), TOP = 49.5, TIERS = 16, SIDES = 6;
  const P = (r: number, t: number, h: number): P3 => [C[0] + Math.sin(t) * r, C[1] + Math.cos(t) * r, h];
  const face = (t: number, up = 0): [number, number, number] => [Math.sin(t), up, -Math.cos(t)];
  const radius = (h: number): number => 2.3 + 2.1 * Math.pow(1 - h / TOP, 1.25);
  const turn = (h: number): number => 0.35 + (h / TOP) * 1.05;
  // The dark core that shows in the joints.
  for (let i = 0; i < TIERS; i++) {
    const h0 = (TOP * i) / TIERS, h1 = (TOP * (i + 1)) / TIERS, a = turn(h0);
    for (let s = 0; s < SIDES; s++) {
      const t0 = a + (s / SIDES) * Math.PI * 2, t1 = a + ((s + 1) / SIDES) * Math.PI * 2, tm = (t0 + t1) / 2;
      const r0 = radius(h0), r1 = radius(h1);
      out.walls.quad(P(r0 - 0.12, t0, g + h0 - 0.4), P(r0 - 0.12, t1, g + h0 - 0.4), P(r1 - 0.12, t1, g + h1), P(r1 - 0.12, t0, g + h1), face(tm), GAP);
      // Two plates a side, the foot of each standing proud over the tier below; the joint moves from tier to tier.
      const j = 0.38 + 0.24 * (((i * 5 + s * 3) % 7) / 6);
      const L0 = P(r0 + 0.22, t0, 0), R0 = P(r0 + 0.22, t1, 0), L1 = P(r1 + 0.02, t0, 0), R1 = P(r1 + 0.02, t1, 0);
      const mix = (p: P3, q: P3, k: number, h: number): P3 => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, h];
      for (const [k0, k1, n] of [[0, j - 0.012, 0], [j + 0.012, 1, 1]] as const) {
        const low = g + h0 - 0.25 + 0.3 * (((i + s * 2 + n) % 3) / 2), high = g + h1 - 0.06, w = (r0 * (k1 - k0)) / 3;
        out.walls.quad(mix(L0, R0, k0, low), mix(L0, R0, k1, low), mix(L1, R1, k1, high), mix(L1, R1, k0, high), face(tm, 0.05),
          shade(PLATE, 0.94 + 0.1 * (((i * 3 + s + n * 2) % 4) / 3)), { uv: [[0, 0], [w, 0], [w, 1], [0, 1]], a: code.a, b: code.b });
      }
    }
  }
  // The crown of blades, seen from both sides.
  const rt = radius(TOP), a = turn(TOP);
  for (let i = 0; i < 36; i++) {
    const t = a + (i / 36) * Math.PI * 2, d = 0.05, h = 0.9 + 0.8 * (((i * 7) % 5) / 4);
    for (const k of [1, -1]) out.walls.quad(P(rt, t - d, g + TOP - 0.3), P(rt, t + d, g + TOP - 0.3), P(rt, t + d, g + TOP + h), P(rt, t - d, g + TOP + h), [k * Math.sin(t), 0, -k * Math.cos(t)], shade(PLATE, 1.08));
  }
  for (let s = 1; s + 1 < SIDES; s++) out.roofs.tri(P(rt, a, g + TOP - 0.3), P(rt, a + (s / SIDES) * Math.PI * 2, g + TOP - 0.3), P(rt, a + ((s + 1) / SIDES) * Math.PI * 2, g + TOP - 0.3), [0, 1, 0], GAP);
  // The round bed, level at the ground's highest point under it.
  const R = 13.5, N = 48;
  let y = g;
  for (let i = 0; i < 16; i++) { const p = P(R, (i / 16) * Math.PI * 2, 0); y = Math.max(y, env.ground(p[0], p[1])); }
  y += 0.12;
  for (let i = 0; i < N; i++) {
    const t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2;
    out.walls.tri(P(0, 0, y), P(R, t0, y), P(R, t1, y), [0, 1, 0], BED);
    out.walls.quad(P(R, t0, y - 1.6), P(R, t1, y - 1.6), P(R, t1, y), P(R, t0, y), face((t0 + t1) / 2), shade(BED, 0.86));
  }
  // Beams from the foot of the tower out to the edge of the bed, sinking as they go.
  for (let i = 0; i < 28; i++) {
    const t = ((i + 0.5) / 28) * Math.PI * 2, w = 0.16, r0 = 4.4, r1 = 11.8 - 1.2 * (i % 2), h0 = y + 2.1, h1 = y + 0.35;
    const o = (r: number, k: number, h: number): P3 => [C[0] + Math.sin(t) * r + Math.cos(t) * k, C[1] + Math.cos(t) * r - Math.sin(t) * k, h];
    out.walls.quad(o(r0, -w, h0), o(r1, -w, h1), o(r1, w, h1), o(r0, w, h0), [0, 1, 0], BEAM);
    for (const k of [w, -w]) out.walls.quad(o(r0, k, h0 - 0.35), o(r1, k, h1 - 0.35), o(r1, k, h1), o(r0, k, h0), [Math.sign(k) * Math.cos(t), 0, Math.sign(k) * Math.sin(t)], shade(BEAM, 0.88));
    out.walls.quad(o(r1, -w, y - 0.1), o(r1, w, y - 0.1), o(r1, w, h1), o(r1, -w, h1), face(t), shade(BEAM, 0.92));
  }
  const { f: fr } = faceOf([C[0] - 1, C[1]], [C[0] + 1, C[1]]);
  solidIn(out.solids, fr, -3, 5, -4, 4, g - 1, g + TOP);
};
/** The map's other fourteen tiers of the memorial: all drawn by the one above. */
const nothing: Landmark = () => {};
export const heroes: Record<string, Landmark> = { w1234731669: heroesMemorial };
for (let id = 1234731655; id < 1234731669; id++) heroes[`w${id}`] = nothing;

/** 6 Makharadze Street: the cream house whose round tower with a dome looks down on the square. */
export const domedHouse: Landmark = (f, env, out, generate) => {
  generate();
  const c: Pt = [-1574.5, 2068], r = 4.6, N = 16;
  const base = f.outer.reduce((s, p) => s + env.ground(p[0], p[1]), 0) / f.outer.length + f.b.h, wall = hex('#d8ccb0'), dome = hex('#a9aca6');
  const P = (q: number, t: number, h: number): P3 => [c[0] + Math.sin(t) * q, c[1] + Math.cos(t) * q, h];
  for (let i = 0; i < N; i++) {
    const t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2, tm = (t0 + t1) / 2, n: [number, number, number] = [Math.sin(tm), 0, -Math.cos(tm)];
    out.walls.quad(P(r, t0, base - 1.5), P(r, t1, base - 1.5), P(r, t1, base + 5), P(r, t0, base + 5), n, wall);
    // A tall window in every other face, and the cornice under the dome.
    if (i % 2) out.walls.quad(P(r + 0.04, t0 + 0.08, base + 1), P(r + 0.04, t1 - 0.08, base + 1), P(r + 0.04, t1 - 0.08, base + 4), P(r + 0.04, t0 + 0.08, base + 4), n, hex('#4a545a'));
    out.walls.quad(P(r + 0.5, t0, base + 4.7), P(r + 0.5, t1, base + 4.7), P(r + 0.5, t1, base + 5.2), P(r + 0.5, t0, base + 5.2), n, shade(wall, 1.08));
    out.walls.quad(P(r + 0.5, t0, base + 5.2), P(r + 0.5, t1, base + 5.2), P(r - 0.6, t1, base + 5.2), P(r - 0.6, t0, base + 5.2), [0, 1, 0], shade(wall, 1.05));
    for (let k = 0; k < 6; k++) {
      const u0 = (k / 6) * Math.PI / 2, u1 = ((k + 1) / 6) * Math.PI / 2, q = r - 0.2, um = (u0 + u1) / 2;
      out.walls.quad(P(Math.cos(u0) * q, t0, base + 5.2 + Math.sin(u0) * q), P(Math.cos(u0) * q, t1, base + 5.2 + Math.sin(u0) * q), P(Math.cos(u1) * q, t1, base + 5.2 + Math.sin(u1) * q), P(Math.cos(u1) * q, t0, base + 5.2 + Math.sin(u1) * q),
        [Math.sin(tm) * Math.cos(um), Math.sin(um), -Math.cos(tm) * Math.cos(um)], dome);
    }
  }
};
