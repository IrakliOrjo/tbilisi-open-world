// Step 3.2: the shapes of street furniture. Each piece is a few boxes, built
// straight into the tile it stands in, so it costs nothing extra to draw.
// Every piece also reports the box the player bumps into.
import type { Pt } from '../../src/shared/geom.ts';
import { at, box, hex, railQuad, shade, upright } from './buildings.ts';
import { PLAIN } from './mesh.ts';
import type { Frame } from './buildings.ts';
import type { Mesh, P3, Rgb } from './mesh.ts';
import type { Furniture } from './streetlife.ts';

/** A solid box for physics: centre on the map, bottom and top heights, half-sizes along and across, and the heading it faces. */
export type Solid = [x: number, y: number, y0: number, y1: number, halfAlong: number, halfAcross: number, heading: number];

const WOOD = hex('#7a5a3a'), IRON = hex('#2b2d2e'), GREEN = hex('#2f4a3c'), STONE = hex('#b9ae98'), STEEL = hex('#50555a');
const GLASS = hex('#8fa3ab'), BLUE = hex('#1f5fa8'), GREY = hex('#8d8f8c'), WHITE = hex('#e8e6e0');

/** Adds a triangle between three points already in the mesh, wound to face the way their normals point. */
function smoothTri(mesh: Mesh, a: number, b: number, c: number): void {
  const p = mesh.pos, n = mesh.nrm;
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
  if (fx * fx + fy * fy + fz * fz < 1e-12) return;
  const nx = n[a * 3] + n[b * 3] + n[c * 3], ny = n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1], nz = n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2];
  if (fx * nx + fy * ny + fz * nz >= 0) mesh.idx.push(a, b, c);
  else mesh.idx.push(a, c, b);
}

/**
 * A round shape with smooth sides, turned about an upright axis at a map point: `profile` lists [radius, height]
 * from the bottom up. `rx` and `ry` stretch it along the frame (1 for a true circle); `tint` shades each point.
 */
function lathe(mesh: Mesh, f: Frame, x: number, d: number, profile: [number, number][], segs: number, color: Rgb, o: { rx?: number; ry?: number; tint?: (ring: number, seg: number) => number } = {}): void {
  const c = at(f, x, d), rx = o.rx ?? 1, ry = o.ry ?? 1;
  const rows: number[][] = [];
  for (let j = 0; j < profile.length; j++) {
    const [r, h] = profile[j];
    const before = profile[Math.max(0, j - 1)], after = profile[Math.min(profile.length - 1, j + 1)];
    // The side's normal leans by the slope of the profile.
    let nr = after[1] - before[1], nh = -(after[0] - before[0]);
    const nl = Math.hypot(nr, nh) || 1;
    nr /= nl; nh /= nl;
    const row: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const ox = f.tx * ca * rx + f.nx * sa * ry, oy = f.ty * ca * rx + f.ny * sa * ry;
      const mx = (f.tx * ca) / rx + (f.nx * sa) / ry, my = (f.ty * ca) / rx + (f.ny * sa) / ry, ml = Math.hypot(mx, my) || 1;
      const k = o.tint ? o.tint(j, i) : 1;
      row.push(mesh.vertex(c[0] + ox * r, c[1] + oy * r, h, [(mx / ml) * nr, nh, -(my / ml) * nr], shade(color, k)));
    }
    rows.push(row);
  }
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i < segs; i++) {
      const a = rows[j][i], b = rows[j][(i + 1) % segs], c2 = rows[j + 1][(i + 1) % segs], d2 = rows[j + 1][i];
      smoothTri(mesh, a, b, c2);
      smoothTri(mesh, a, c2, d2);
    }
  }
}

/** The profile of a dome of leaves standing on the ground: radius r, height h, from height y0. */
const dome = (r: number, h: number, y0: number, rings = 3): [number, number][] => {
  const out: [number, number][] = [];
  for (let j = 0; j <= rings; j++) {
    const t = (j / rings) * (Math.PI / 2);
    out.push([Math.max(0.02, r * Math.cos(t)), y0 + h * Math.sin(t)]);
  }
  return out;
};

const LEAVES = ['#3f6f2a', '#4a7d2e', '#447428', '#52852f', '#3a6627'].map(hex);

/** A square bar between two points in space (map x, map y, height), `t` thick. */
export function bar(mesh: Mesh, a: P3, b: P3, t: number, color: Rgb): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dh = b[2] - a[2], L = Math.hypot(dx, dy, dh) || 1;
  const dir = [dx / L, dy / L, dh / L], flat = Math.hypot(dir[0], dir[1]);
  const u = flat > 1e-3 ? [-dir[1] / flat, dir[0] / flat, 0] : [1, 0, 0];
  const v = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]];
  const h = t / 2;
  const sides: [number[], number[]][] = [[u, v], [v, u.map((c) => -c)], [u.map((c) => -c), v.map((c) => -c)], [v.map((c) => -c), u]];
  sides.forEach(([n, w], i) => {
    const p = (o: P3, s: number): P3 => [o[0] + (n[0] + w[0] * s) * h, o[1] + (n[1] + w[1] * s) * h, o[2] + (n[2] + w[2] * s) * h];
    mesh.quad(p(a, -1), p(a, 1), p(b, 1), p(b, -1), [n[0], n[2], -n[1]], shade(color, i % 2 ? 0.86 : 1));
  });
}

/** A closed box: four sides, top and bottom. `x` runs along the piece, `d` the way it faces. */
function solid(mesh: Mesh, f: Frame, x0: number, x1: number, d0: number, d1: number, y0: number, y1: number, color: Rgb): void {
  box(mesh, f, x0, x1, d0, d1, y0, y1, color);
  upright(mesh, f, x0, d0, x1, d0, y0, y1, shade(color, 0.92));
}

export function bakeFurniture(item: Furniture, ground: (x: number, y: number) => number, detail: Mesh, rail: Mesh, solids: Solid[]): void {
  const nx = Math.sin(item.heading), ny = Math.cos(item.heading);
  const f: Frame = { o: [item.x, item.y], tx: -ny, ty: nx, nx, ny };
  const g = ground(item.x, item.y) + (item.lift ?? 0);
  const hit = (x: number, d: number, y0: number, y1: number, hx: number, hd: number): void => {
    const c: Pt = at(f, x, d);
    solids.push([c[0], c[1], y0, y1, hx, hd, item.heading]);
  };

  if (item.kind === 'bench') {
    // Wooden slats on cast-iron ends.
    const slats = item.color ? hex(item.color) : WOOD;
    solid(detail, f, -0.9, 0.9, -0.22, 0.22, g + 0.4, g + 0.46, slats);
    solid(detail, f, -0.9, 0.9, -0.3, -0.24, g + 0.52, g + 0.92, slats);
    for (const x of [-0.82, 0.76]) solid(detail, f, x, x + 0.06, -0.3, 0.2, g - 0.15, g + 0.4, IRON);
    hit(0, -0.04, g, g + 0.9, 0.9, 0.28);
  } else if (item.kind === 'bin') {
    solid(detail, f, -0.2, 0.2, -0.2, 0.2, g - 0.1, g + 0.82, GREEN);
    solid(detail, f, -0.23, 0.23, -0.23, 0.23, g + 0.82, g + 0.87, shade(GREEN, 0.7));
    hit(0, 0, g, g + 0.87, 0.23, 0.23);
  } else if (item.kind === 'fountain') {
    // The small stone drinking fountains that stand all over Tbilisi.
    solid(detail, f, -0.3, 0.3, -0.3, 0.3, g - 0.15, g + 0.12, shade(STONE, 0.85));
    solid(detail, f, -0.16, 0.16, -0.16, 0.16, g + 0.12, g + 0.8, STONE);
    solid(detail, f, -0.28, 0.28, -0.28, 0.28, g + 0.8, g + 0.92, shade(STONE, 1.08));
    solid(detail, f, -0.03, 0.03, -0.03, 0.03, g + 0.92, g + 1.02, STEEL);
    hit(0, 0, g, g + 0.95, 0.3, 0.3);
  } else if (item.kind === 'shelter') {
    // Open toward the street: a roof on four posts, a glass back, a bench.
    for (const x of [-2.05, 1.97]) {
      for (const d of [-0.75, 0.67]) solid(detail, f, x, x + 0.08, d, d + 0.08, g - 0.15, g + 2.4, STEEL);
    }
    solid(detail, f, -2.25, 2.25, -0.9, 0.95, g + 2.4, g + 2.5, shade(STEEL, 0.85));
    railQuad(rail, f, 2.0, -0.71, -2.0, -0.71, g + 0.25, g + 2.3, GLASS, 4);
    railQuad(rail, f, 2.01, -0.7, 2.01, 0.6, g + 0.25, g + 2.3, GLASS, 4);
    solid(detail, f, -1.5, 0.9, -0.62, -0.28, g + 0.42, g + 0.48, GREY);
    for (const x of [-1.4, 0.74]) solid(detail, f, x, x + 0.06, -0.6, -0.3, g - 0.1, g + 0.42, STEEL);
    // Timetable board at one end, and the stop sign on its own pole.
    solid(detail, f, -2.0, -1.62, -0.7, -0.64, g + 0.7, g + 2.0, WHITE);
    solid(detail, f, 2.5, 2.56, 0.5, 0.56, g - 0.15, g + 2.7, STEEL);
    solid(detail, f, 2.28, 2.78, 0.5, 0.53, g + 2.15, g + 2.65, BLUE);
    hit(0, -0.72, g, g + 2.4, 2.05, 0.06);
    hit(-0.3, -0.45, g, g + 0.5, 1.2, 0.2);
    hit(2.53, 0.53, g, g + 2.7, 0.06, 0.06);
  } else if (item.kind === 'island') {
    // The shelter of a stop in the middle of the avenue, on its raised island: a roof on four posts, a glass
    // screen down the middle, a bench on each side. `d` runs across the island, `x` along it.
    const y = g + 0.15;
    for (const x of [-2.05, 1.97]) for (const d of [-0.62, 0.54]) solid(detail, f, x, x + 0.08, d, d + 0.08, y - 0.1, y + 2.4, STEEL);
    solid(detail, f, -2.3, 2.3, -0.85, 0.85, y + 2.4, y + 2.5, shade(STEEL, 0.85));
    railQuad(rail, f, 1.7, 0, -1.7, 0, y + 0.3, y + 2.25, GLASS, 4);
    for (const side of [-1, 1]) {
      solid(detail, f, -1.4, 1.4, side * 0.12, side * 0.42, y + 0.42, y + 0.48, GREY);
      for (const x of [-1.3, 1.24]) solid(detail, f, x, x + 0.06, Math.min(side * 0.14, side * 0.4), Math.max(side * 0.14, side * 0.4), y, y + 0.42, STEEL);
    }
    // The timetable at one end, the stop sign on its pole at the other.
    solid(detail, f, -2.02, -1.96, -0.35, 0.35, y + 0.7, y + 2.0, WHITE);
    solid(detail, f, 2.6, 2.66, -0.03, 0.03, y - 0.1, y + 2.7, STEEL);
    solid(detail, f, 2.38, 2.88, -0.015, 0.015, y + 2.15, y + 2.65, BLUE);
    hit(0, 0, y, y + 2.3, 1.7, 0.05);
    hit(0, 0, y, y + 0.5, 1.4, 0.42);
    hit(2.63, 0, y, y + 2.7, 0.06, 0.06);
  } else if (item.kind === 'awning') {
    // A café awning against the wall behind it (d = 0): a sloping sheet with a front flap, on folding arms.
    const w = (item.width ?? 4) / 2, reach = item.depth ?? 1.5, y = g + (item.height ?? 3.1);
    const drop = Math.min(0.5, reach * 0.3), flap = 0.34, low = y - drop;
    const a = item.color ? hex(item.color) : IRON, b = item.color2 ? hex(item.color2) : null;
    // Stripes about 30 cm wide when there is a second colour.
    const n = b ? Math.max(2, Math.round((2 * w) / 0.3)) : 1;
    const up: [number, number, number] = [nx * drop, reach, -ny * drop];
    for (let i = 0; i < n; i++) {
      const x0 = -w + (2 * w * i) / n, x1 = -w + (2 * w * (i + 1)) / n, c = b && i % 2 ? b : a;
      const p0 = at(f, x0, 0.02), p1 = at(f, x1, 0.02), p2 = at(f, x1, reach), p3 = at(f, x0, reach);
      detail.quad([p0[0], p0[1], y], [p1[0], p1[1], y], [p2[0], p2[1], low], [p3[0], p3[1], low], up, c);
      detail.quad([p0[0], p0[1], y], [p1[0], p1[1], y], [p2[0], p2[1], low], [p3[0], p3[1], low], [-up[0], -up[1], -up[2]], shade(c, 0.6));
      box(detail, f, x0, x1, reach - 0.02, reach + 0.02, low - flap, low + 0.02, c);
    }
    for (const x of [-w, w]) {
      // The side cheeks and the folding arms.
      const q0 = at(f, x, 0.02), q1 = at(f, x, reach);
      const side: [number, number, number] = [-ny * Math.sign(x), 0, -nx * Math.sign(x)];
      detail.tri([q0[0], q0[1], y], [q1[0], q1[1], low], [q0[0], q0[1], low], side, shade(a, 0.85));
      detail.tri([q0[0], q0[1], y], [q0[0], q0[1], low], [q1[0], q1[1], low], [-side[0], -side[1], -side[2]], shade(a, 0.85));
      solid(detail, f, x - 0.02, x + 0.02, 0, reach, low - 0.04, low, STEEL);
    }
    solid(detail, f, -w, w, 0, 0.14, y - 0.06, y + 0.12, shade(a, 0.85));
  } else if (item.kind === 'table') {
    // A small café table on one leg, with chairs on the wall side and the street side (and at the ends for four).
    const top = item.color2 ? hex(item.color2) : WOOD, chair = item.color ? hex(item.color) : IRON;
    solid(detail, f, -0.34, 0.34, -0.34, 0.34, g + 0.72, g + 0.76, top);
    solid(detail, f, -0.03, 0.03, -0.03, 0.03, g, g + 0.72, STEEL);
    solid(detail, f, -0.22, 0.22, -0.22, 0.22, g, g + 0.03, STEEL);
    const seats: [number, number, number][] = [[0, -0.62, 1], [0, 0.62, -1]];
    if ((item.seats ?? 2) >= 4) seats.push([-0.62, 0, 2], [0.62, 0, -2]);
    for (const [x, d, back] of seats) {
      // Seat, back on the far side from the table, and four legs.
      const hx = 0.21, hd = 0.21;
      solid(detail, f, x - hx, x + hx, d - hd, d + hd, g + 0.43, g + 0.47, chair);
      if (Math.abs(back) === 1) solid(detail, f, x - hx, x + hx, d - back * hd - 0.02, d - back * hd + 0.02, g + 0.47, g + 0.86, chair);
      else { const bx = x - Math.sign(back) * hx; solid(detail, f, bx - 0.02, bx + 0.02, d - hd, d + hd, g + 0.47, g + 0.86, chair); }
      for (const lx of [x - hx + 0.03, x + hx - 0.03]) for (const ld of [d - hd + 0.03, d + hd - 0.03]) solid(detail, f, lx - 0.015, lx + 0.015, ld - 0.015, ld + 0.015, g, g + 0.43, shade(chair, 0.8));
    }
    hit(0, 0, g, g + 0.76, 0.36, 0.36);
  } else if (item.kind === 'planter') {
    // A planter box with shrubs and flowers spilling over the top.
    const w = (item.width ?? 1.2) / 2, dd = (item.depth ?? 0.5) / 2, h = item.height ?? 0.55;
    const body = item.color ? hex(item.color) : GREY;
    solid(detail, f, -w, w, -dd, dd, g - 0.1, g + h, body);
    solid(detail, f, -w + 0.04, w - 0.04, -dd + 0.04, dd - 0.04, g + h, g + h + 0.02, hex('#3b2f25'));
    let seed = Math.abs(Math.floor(item.x * 73.1 + item.y * 37.7)) % 997;
    const rnd = (): number => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    // Many small clumps of leaves at different heights, so the top reads as a shrub rather than a block.
    const greens = ['#46602f', '#55703a', '#3a5029', '#62803f', '#4b6a35'].map(hex);
    const tufts = Math.max(4, Math.round(w * 9));
    for (let i = 0; i < tufts; i++) {
      const cx = -w + 0.08 + (2 * w - 0.16) * rnd(), cd = (rnd() - 0.5) * (2 * dd - 0.1);
      const r = 0.06 + rnd() * 0.09, tall = 0.12 + rnd() * 0.42, lift = rnd() * 0.12;
      const c = rnd() < 0.12 ? hex(['#d9d3e8', '#eee8d6', '#c7586b', '#e0b24a'][Math.floor(rnd() * 4)]) : greens[Math.floor(rnd() * greens.length)];
      solid(detail, f, cx - r, cx + r, cd - r, cd + r, g + h - 0.02 + lift, g + h + tall, c);
    }
    hit(0, 0, g, g + h + 0.3, w, dd);
  } else if (item.kind === 'umbrella') {
    // A square market umbrella on a pole.
    const r = (item.width ?? 2.3) / 2, c = item.color ? hex(item.color) : hex('#c0392b');
    const top = g + 2.55, rim = g + 2.15;
    solid(detail, f, -0.025, 0.025, -0.025, 0.025, g, top + 0.08, WHITE);
    solid(detail, f, -0.25, 0.25, -0.25, 0.25, g, g + 0.08, STEEL);
    const apex = at(f, 0, 0), corners: Pt[] = [at(f, -r, -r), at(f, r, -r), at(f, r, r), at(f, -r, r)];
    for (let i = 0; i < 4; i++) {
      const p = corners[i], q = corners[(i + 1) % 4];
      const mx = (p[0] + q[0]) / 2 - apex[0], my = (p[1] + q[1]) / 2 - apex[1], ml = Math.hypot(mx, my);
      const nrm: [number, number, number] = [(mx / ml) * 0.4, 1, -(my / ml) * 0.4];
      detail.tri([apex[0], apex[1], top], [p[0], p[1], rim], [q[0], q[1], rim], nrm, c);
      detail.tri([apex[0], apex[1], top], [q[0], q[1], rim], [p[0], p[1], rim], [-nrm[0], -nrm[1], -nrm[2]], shade(c, 0.55));
    }
    for (const [x0, d0, x1, d1] of [[-r, -r, r, -r], [r, -r, r, r], [r, r, -r, r], [-r, r, -r, -r]] as const) {
      upright(detail, f, x0, d0, x1, d1, rim - 0.18, rim, shade(c, 0.9));
      upright(detail, f, x1, d1, x0, d0, rim - 0.18, rim, shade(c, 0.7));
    }
    hit(0, 0, g, g + 2.2, 0.08, 0.08);
  } else if (item.kind === 'wastepoint') {
    // The intake columns of an underground rubbish container: a row of brushed-steel drums on a steel plate,
    // each with a domed top and a dark flap on the side people walk past.
    const n = Math.max(1, Math.min(8, item.count ?? 5)), gap = 0.95, steel = hex(item.color ?? '#c3c7c9');
    const x0 = (-(n - 1) * gap) / 2;
    solid(detail, f, x0 - 0.55, -x0 + 0.55, -0.6, 0.6, g - 0.1, g + 0.02, hex('#6f7375'));
    for (let i = 0; i < n; i++) {
      const x = x0 + i * gap, r = 0.23;
      lathe(detail, f, x, 0, [[r + 0.03, g], [r + 0.03, g + 0.07], [r, g + 0.08], [r, g + 0.9], [r * 0.93, g + 0.98], [r * 0.7, g + 1.04], [r * 0.3, g + 1.07], [0.01, g + 1.075]], 12, steel,
        { tint: (j, k) => (j < 2 ? 0.7 : 0.8 + 0.38 * Math.abs(Math.cos((k / 12) * Math.PI * 2 + 0.6)) ** 3) });
      // The flap and its handle, and a coloured label above it.
      solid(detail, f, x - 0.13, x + 0.13, r - 0.03, r + 0.025, g + 0.52, g + 0.82, hex('#5d6164'));
      solid(detail, f, x - 0.07, x + 0.07, r + 0.025, r + 0.05, g + 0.6, g + 0.63, hex('#2c2e30'));
      solid(detail, f, x - 0.09, x + 0.09, r - 0.03, r + 0.012, g + 0.85, g + 0.9, hex(['#2f7d4a', '#2f7d4a', '#3a6fb0', '#d0a534', '#2f7d4a'][i % 5]));
    }
    hit(0, 0, g, g + 1.05, -x0 + 0.26, 0.26);
  } else if (item.kind === 'bistro') {
    // A folding café set: a small slatted table on crossed legs, and folding chairs with slatted seats and backs.
    const wood = hex(item.color ?? '#5b3d27'), frame = hex(item.color2 ?? '#2a2a2b');
    const slats = (x0: number, x1: number, d0: number, d1: number, y: number, n: number, alongX: boolean): void => {
      for (let k = 0; k < n; k++) {
        const a = k / n, b = (k + 0.78) / n;
        if (alongX) solid(detail, f, x0, x1, d0 + (d1 - d0) * a, d0 + (d1 - d0) * b, y, y + 0.022, wood);
        else solid(detail, f, x0 + (x1 - x0) * a, x0 + (x1 - x0) * b, d0, d1, y, y + 0.022, wood);
      }
    };
    /** Two crossed flat bars seen from the side, between heights y0 and y1, at offset `x` along. */
    const cross = (x: number, d0: number, d1: number, y0: number, y1: number): void => {
      for (const [da, db] of [[d0, d1], [d1, d0]]) {
        const p = at(f, x - 0.012, da), q = at(f, x - 0.012, db), p2 = at(f, x + 0.012, da), q2 = at(f, x + 0.012, db);
        const side: [number, number, number] = [-f.tx, 0, f.ty];
        detail.quad([p[0], p[1], y0], [q[0], q[1], y1], [q[0], q[1], y1 + 0.04], [p[0], p[1], y0 + 0.04], side, frame);
        detail.quad([p2[0], p2[1], y0], [q2[0], q2[1], y1], [q2[0], q2[1], y1 + 0.04], [p2[0], p2[1], y0 + 0.04], [-side[0], 0, -side[2]], frame);
      }
    };
    const T = 0.3;
    slats(-T, T, -T, T, g + 0.72, 6, true);
    solid(detail, f, -T, T, -T, -T + 0.03, g + 0.7, g + 0.72, frame);
    solid(detail, f, -T, T, T - 0.03, T, g + 0.7, g + 0.72, frame);
    for (const x of [-T + 0.04, T - 0.04]) cross(x, -T + 0.03, T - 0.03, g, g + 0.68);
    const n = Math.max(1, Math.min(4, item.seats ?? 2));
    const seats: [number, number, number][] = [[0, -0.62, 1], [0, 0.62, -1], [-0.62, 0, 2], [0.62, 0, -2]];
    for (const [x, d, back] of seats.slice(0, n)) {
      const h = 0.19;
      if (Math.abs(back) === 1) {
        // The chair faces the table along d; its back is on the far side.
        slats(x - h, x + h, d - h, d + h, g + 0.44, 5, true);
        const bd = d - back * (h + 0.02);
        for (const y of [g + 0.66, g + 0.78]) solid(detail, f, x - h, x + h, bd - 0.012, bd + 0.012, y, y + 0.07, wood);
        for (const lx of [x - h, x + h]) {
          solid(detail, f, lx - 0.012, lx + 0.012, bd - 0.012, bd + 0.012, g + 0.44, g + 0.86, frame);
          cross(lx, d - h, d + h, g, g + 0.42);
        }
      } else {
        slats(x - h, x + h, d - h, d + h, g + 0.44, 5, false);
        const bx = x - Math.sign(back) * (h + 0.02);
        for (const y of [g + 0.66, g + 0.78]) solid(detail, f, bx - 0.012, bx + 0.012, d - h, d + h, y, y + 0.07, wood);
        for (const ld of [d - h, d + h]) {
          solid(detail, f, bx - 0.012, bx + 0.012, ld - 0.012, ld + 0.012, g + 0.44, g + 0.86, frame);
          for (const lx of [x - h + 0.02, x + h - 0.02]) solid(detail, f, lx - 0.012, lx + 0.012, ld - 0.012, ld + 0.012, g, g + 0.44, frame);
        }
      }
    }
    hit(0, 0, g, g + 0.74, T + 0.02, T + 0.02);
  } else if (item.kind === 'hedge') {
    // A bed of clipped shrubs inside a low stone edging: mounds of leaves grown into one another.
    const w = (item.width ?? 6) / 2, dd = (item.depth ?? 1.3) / 2, h = item.height ?? 0.75;
    const edge = hex('#a9a59c');
    solid(detail, f, -w, w, -dd, dd, g - 0.12, g + 0.1, edge);
    solid(detail, f, -w + 0.1, w - 0.1, -dd + 0.1, dd - 0.1, g + 0.1, g + 0.115, hex('#3a2f24'));
    let seed = Math.abs(Math.floor(item.x * 31.7 + item.y * 17.3)) % 9973 + 1;
    const rnd = (): number => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const cols = Math.max(1, Math.round((2 * w - 0.3) / 0.62)), rows = Math.max(1, Math.round((2 * dd - 0.3) / 0.6));
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = -w + 0.15 + ((2 * w - 0.3) * (i + 0.5)) / cols + (rnd() - 0.5) * 0.18;
        const d = -dd + 0.15 + ((2 * dd - 0.3) * (j + 0.5)) / rows + (rnd() - 0.5) * 0.14;
        const r = 0.46 + rnd() * 0.12, tall = h * (0.86 + rnd() * 0.22);
        const leaf = LEAVES[Math.floor(rnd() * LEAVES.length)], turn = rnd();
        // Kept inside the edging, so the mounds at the rim are squeezed rather than spilling over the paving.
        const rx = Math.min(r, w - Math.abs(x) + 0.06) / r, ry = Math.min(r, dd - Math.abs(d) + 0.06) / r;
        lathe(detail, f, x, d, dome(r, tall, g + 0.08), 7, leaf, { rx: Math.max(0.5, rx), ry: Math.max(0.5, ry), tint: (ring, k) => 0.62 + 0.14 * ring + 0.1 * Math.sin((k + turn * 7) * 2.3 + ring) });
      }
    }
    hit(0, 0, g, g + h, w, dd);
  } else if (item.kind === 'bed') {
    // A planting bed between kerb stones: bark and earth, a hand above the paving, for trees and shrubs to stand in.
    // It may taper: `depth` is how deep it is at its right-hand end (seen from in front), `depth2` at its left-hand end.
    // The front edge is straight; every corner sits on the ground under it, so a long bed follows the street's fall.
    const w = (item.width ?? 6) / 2, dR = item.depth ?? 2, dL = item.depth2 ?? dR, front = Math.max(dR, dL) / 2;
    const kerb = hex(item.color2 ?? '#7d7772'), earth = hex(item.color ?? '#57463a'), lift = item.lift ?? 0;
    const ring = (inset: number, rise: number): P3[] => ([[-w + inset, front - inset], [w - inset, front - inset], [w - inset, front - dR + inset], [-w + inset, front - dL + inset]] as Pt[])
      .map(([x, d]) => { const q = at(f, x, d); return [q[0], q[1], ground(q[0], q[1]) + lift + rise] as P3; });
    const outer = ring(0, 0.14), foot = ring(0, -0.25), inner = ring(0.13, 0.14), soil = ring(0.13, 0.1);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      // Which way is out: from the middle of the bed to the middle of this side, in game space.
      const n: [number, number, number] = [(outer[i][0] + outer[j][0]) / 2 - item.x, 0, -((outer[i][1] + outer[j][1]) / 2 - item.y)];
      detail.quad(foot[i], foot[j], outer[j], outer[i], n, shade(kerb, i % 2 ? 0.9 : 1));
      detail.quad(outer[i], outer[j], inner[j], inner[i], [0, 1, 0], kerb);
      detail.quad(inner[i], inner[j], soil[j], soil[i], [-n[0], 0, -n[2]], shade(kerb, 0.8));
    }
    detail.quad(soil[0], soil[1], soil[2], soil[3], [0, 1, 0], earth);
    // A scatter of darker and lighter patches, so the earth is not one flat colour.
    let seed = Math.abs(Math.floor(item.x * 19.3 + item.y * 43.1)) % 9973 + 1;
    const rnd = (): number => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const patches = Math.round(w * 2 * Math.min(dR, dL) * 0.9);
    for (let i = 0; i < patches; i++) {
      const x = -w + 0.4 + (2 * w - 0.8) * rnd(), t = (x + w) / (2 * w), deep = dL + (dR - dL) * t;
      const d = front - 0.35 - (deep - 0.7) * rnd(), r = 0.14 + rnd() * 0.22;
      const q = at(f, x, d), y = ground(q[0], q[1]) + lift + 0.104;
      const tone = rnd() < 0.3 ? hex('#4c6a2f') : shade(earth, 0.78 + rnd() * 0.5);
      detail.quad([q[0] - r, q[1] - r * 0.7, y], [q[0] + r, q[1] - r * 0.7, y], [q[0] + r * 0.8, q[1] + r, y], [q[0] - r * 0.9, q[1] + r * 0.8, y], [0, 1, 0], tone);
    }
  } else if (item.kind === 'shrub') {
    // One clipped ball of box on the grass.
    const r = (item.width ?? 1.1) / 2, h = item.height ?? r * 1.7;
    let seed = Math.abs(Math.floor(item.x * 13.1 + item.y * 71.9)) % 9973 + 1;
    const rnd = (): number => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const leaf = item.color ? hex(item.color) : LEAVES[Math.floor(rnd() * LEAVES.length)], turn = rnd();
    // Much taller than wide, it is a young conifer: a spire, widest near the ground.
    const profile: [number, number][] = h > r * 3
      ? [[r * 0.35, g - 0.05], [r, g + h * 0.16], [r * 0.82, g + h * 0.38], [r * 0.56, g + h * 0.62], [r * 0.3, g + h * 0.83], [0.03, g + h]]
      : [[r * 0.55, g - 0.05], [r * 0.9, g + h * 0.2], [r, g + h * 0.45], [r * 0.88, g + h * 0.72], [r * 0.55, g + h * 0.93], [0.02, g + h]];
    lathe(detail, f, 0, 0, profile, 9, leaf, { tint: (ring, k) => 0.6 + 0.09 * ring + 0.08 * Math.sin((k + turn * 9) * 1.9 + ring * 1.3) });
    hit(0, 0, g, g + h * 0.8, r * 0.6, r * 0.6);
  } else if (item.kind === 'statue') {
    // A standing figure in grey stone on a block pedestal, in the manner of the 1970s monuments: a long coat
    // falling straight from the shoulders, arms at the sides, a plain head. `height` is the figure's own.
    const stone = hex(item.color ?? '#8f8c86'), dark = shade(stone, 0.82);
    const fh = item.height ?? 3.4, k = fh / 3.4, base = g + 0.25, ped = base + 1.1;
    solid(detail, f, -1.25, 1.25, -1.1, 1.1, g - 0.2, base, shade(stone, 0.9));
    solid(detail, f, -0.85, 0.85, -0.75, 0.75, base, ped, stone);
    solid(detail, f, -0.92, 0.92, -0.82, 0.82, ped - 0.12, ped, shade(stone, 1.06));
    const shadeAt = (_ring: number, seg: number): number => 0.86 + 0.14 * Math.cos((seg / 12) * Math.PI * 2 - 1.2);
    // The coat: wider than deep, a little narrower at the hem, widest at the shoulders.
    lathe(detail, f, 0, 0, [[0.5 * k, ped], [0.5 * k, ped + 0.9 * k], [0.53 * k, ped + 1.9 * k], [0.6 * k, ped + 2.55 * k], [0.58 * k, ped + 2.78 * k], [0.34 * k, ped + 2.9 * k], [0.17 * k, ped + 2.94 * k]], 12, stone, { rx: 1, ry: 0.62, tint: shadeAt });
    // Arms hanging at the sides.
    for (const side of [-1, 1]) lathe(detail, f, side * 0.6 * k, 0.02, [[0.13 * k, ped + 1.35 * k], [0.15 * k, ped + 1.6 * k], [0.17 * k, ped + 2.4 * k], [0.15 * k, ped + 2.72 * k], [0.05 * k, ped + 2.8 * k]], 8, dark, { ry: 1.15, tint: shadeAt });
    // Neck and head.
    lathe(detail, f, 0, 0.02, [[0.15 * k, ped + 2.9 * k], [0.14 * k, ped + 3.02 * k], [0.2 * k, ped + 3.08 * k], [0.225 * k, ped + 3.2 * k], [0.2 * k, ped + 3.32 * k], [0.1 * k, ped + 3.39 * k], [0.01 * k, ped + 3.4 * k]], 10, stone, { ry: 1.12, tint: shadeAt });
    // The name plate on the front of the pedestal.
    solid(detail, f, -0.5, 0.5, 0.75, 0.77, base + 0.45, base + 0.8, hex('#4a4844'));
    hit(0, 0, g, ped, 0.92, 0.82);
    hit(0, 0, ped, ped + 3.3 * k, 0.5 * k, 0.35 * k);
  } else if (item.kind === 'bust') {
    // The scholars' busts in the university garden: a bronze head and shoulders on a tall plinth of polished black
    // granite, standing on a low slab of the same stone. `color` is the bronze.
    const granite = hex('#252423'), slab = hex('#3a3835'), bronze = hex(item.color ?? '#4f4a3c');
    solid(detail, f, -0.8, 0.8, -0.6, 0.6, g - 0.15, g + 0.1, slab);
    solid(detail, f, -0.28, 0.28, -0.22, 0.22, g + 0.1, g + 1.6, granite);
    solid(detail, f, -0.31, 0.31, -0.25, 0.25, g + 1.6, g + 1.68, shade(granite, 1.25));
    const t = g + 1.68, lit = (_ring: number, seg: number): number => 0.8 + 0.2 * Math.cos((seg / 10) * Math.PI * 2 - 1.3);
    lathe(detail, f, 0, 0, [[0.08, t], [0.3, t + 0.02], [0.32, t + 0.14], [0.27, t + 0.3], [0.14, t + 0.38], [0.07, t + 0.4]], 10, bronze, { ry: 0.55, tint: lit });
    lathe(detail, f, 0, 0.02, [[0.07, t + 0.38], [0.1, t + 0.45], [0.12, t + 0.54], [0.115, t + 0.64], [0.08, t + 0.71], [0.01, t + 0.73]], 10, bronze, { ry: 1.15, tint: lit });
    hit(0, 0, g, g + 0.1, 0.8, 0.6);
    hit(0, 0, g, t + 0.7, 0.32, 0.25);
  } else if (item.kind === 'monument') {
    // A seated bronze figure in an armchair on a block of rough grey granite (Ivane Javakhishvili before the
    // university). `height` is the seated figure's, about 1.75 m; `color` the bronze, `color2` the granite.
    const granite = hex(item.color2 ?? '#85827b'), bronze = hex(item.color ?? '#4d4738'), k = (item.height ?? 1.75) / 1.75;
    solid(detail, f, -1.5, 1.5, -1.3, 1.3, g - 0.25, g + 0.3, shade(granite, 1.08));
    // The block in three rough courses, each stone a slightly different grey.
    [[0.3, 1.0, 0.95], [1.0, 1.65, 1.04], [1.65, 2.3, 0.9]].forEach(([a, b, tone]) => solid(detail, f, -1.2, 1.2, -1.0, 1.0, g + a, g + b - 0.015, shade(granite, tone)));
    solid(detail, f, -1.28, 1.28, -1.08, 1.08, g + 2.3, g + 2.45, shade(granite, 1.1));
    const T = g + 2.45, S = T + 0.5 * k, lit = (_ring: number, seg: number): number => 0.8 + 0.2 * Math.cos((seg / 12) * Math.PI * 2 - 1.3);
    // The armchair: a heavy base, a high back, two arms.
    solid(detail, f, -0.5 * k, 0.5 * k, -0.42 * k, 0.42 * k, T, S, shade(bronze, 0.9));
    solid(detail, f, -0.5 * k, 0.5 * k, -0.5 * k, -0.34 * k, S, S + 0.95 * k, shade(bronze, 0.85));
    for (const s of [-1, 1]) solid(detail, f, s > 0 ? 0.4 * k : -0.55 * k, s > 0 ? 0.55 * k : -0.4 * k, -0.42 * k, 0.4 * k, S, S + 0.3 * k, shade(bronze, 0.92));
    // The figure: body and head leaning back into the chair, thighs forward, the shins down to the block.
    lathe(detail, f, 0, -0.14 * k, [[0.22 * k, S], [0.24 * k, S + 0.3 * k], [0.27 * k, S + 0.56 * k], [0.2 * k, S + 0.66 * k], [0.07 * k, S + 0.7 * k]], 12, bronze, { ry: 0.68, tint: lit });
    lathe(detail, f, 0, -0.1 * k, [[0.07 * k, S + 0.68 * k], [0.1 * k, S + 0.74 * k], [0.115 * k, S + 0.83 * k], [0.11 * k, S + 0.92 * k], [0.06 * k, S + 0.99 * k], [0.01 * k, S + 1.01 * k]], 10, bronze, { ry: 1.12, tint: lit });
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? 0.03 * k : -0.21 * k, x1 = s > 0 ? 0.21 * k : -0.03 * k;
      solid(detail, f, x0, x1, -0.15 * k, 0.58 * k, S, S + 0.18 * k, bronze);
      solid(detail, f, x0, x1, 0.42 * k, 0.58 * k, T + 0.08 * k, S, shade(bronze, 0.9));
      solid(detail, f, x0 - 0.01, x1 + 0.01, 0.4 * k, 0.72 * k, T, T + 0.1 * k, shade(bronze, 0.8));
      // An arm from the shoulder down to the forearm lying on the chair's arm.
      const P = (x: number, d: number, h: number): P3 => [...at(f, x * k, d * k), h];
      bar(detail, P(s * 0.27, -0.14, S + 0.58 * k), P(s * 0.44, -0.08, S + 0.33 * k), 0.13 * k, bronze);
      bar(detail, P(s * 0.46, -0.1, S + 0.35 * k), P(s * 0.46, 0.3, S + 0.36 * k), 0.12 * k, bronze);
    }
    hit(0, 0, g, T, 1.3, 1.1);
    hit(0, 0, T, S + 1.0 * k, 0.55 * k, 0.5 * k);
  } else if (item.kind === 'fence') {
    // An iron park fence on a low granite base, in bays between square posts, each bay set to the ground under it.
    // `width` is its length, `height` the iron's (2 unless given), `color` the iron, `color2` the granite.
    const len = item.width ?? 4, hh = item.height ?? 2, iron = hex(item.color ?? '#1f2122'), granite = hex(item.color2 ?? '#77746d');
    const bays = Math.max(1, Math.round(len / 2.5));
    for (let i = 0; i < bays; i++) {
      const x0 = -len / 2 + (len * i) / bays, x1 = -len / 2 + (len * (i + 1)) / bays;
      const gy = ground(...at(f, (x0 + x1) / 2, 0)) + (item.lift ?? 0), top = gy + 0.4;
      solid(detail, f, x0, x1, -0.2, 0.2, gy - 0.35, top, shade(granite, i % 2 ? 0.96 : 1.03));
      solid(detail, f, x0 - 0.01, x1 + 0.01, -0.23, 0.23, top - 0.05, top, shade(granite, 1.1));
      // The bars: the railing pattern stretched to the full height (its v runs 0 to 1, so the rails sit at the foot and top).
      const bl = x1 - x0;
      upright(rail, f, x1, 0, x0, 0, top, top + hh, iron, { uv: [[0, 0], [bl, 0], [bl, 1], [0, 1]], a: [0, 0, 0, 0], b: PLAIN.b });
      solid(detail, f, x0 - 0.06, x0 + 0.06, -0.06, 0.06, top, top + hh + 0.12, iron);
      if (i === bays - 1) solid(detail, f, x1 - 0.06, x1 + 0.06, -0.06, 0.06, top, top + hh + 0.12, iron);
      hit((x0 + x1) / 2, 0, gy - 0.3, top + hh, bl / 2, 0.2);
    }
  } else if (item.kind === 'pitch') {
    // A small football pitch of artificial turf behind a tall ball-stop fence, with a low concrete stand along its
    // front side (the way it faces). `width` is its whole length, `depth` its whole breadth, the stand included;
    // `height` the fence's (4 unless given). It lies flat at the ground under its middle: level the land under it.
    const L = (item.width ?? 30) / 2, B = (item.depth ?? 16) / 2, fh = item.height ?? 4;
    const turf = hex(item.color ?? '#3c8a3c'), white = hex('#eef0ea'), net = hex('#1f2a25'), concrete = hex('#a8a59d');
    const standD = 2, fenceD = B - standD - 0.1, d0 = -B + 0.1, dm = (d0 + fenceD) / 2, x0 = -L + 0.1, x1 = L - 0.1;
    // The turf in mown-looking bands across its length.
    const bands = 10;
    for (let i = 0; i < bands; i++) {
      const a = x0 + ((x1 - x0) * i) / bands, b = x0 + ((x1 - x0) * (i + 1)) / bands;
      solid(detail, f, a, b, d0, fenceD, g - 0.3, g + 0.04, shade(turf, i % 2 ? 0.9 : 1.02));
    }
    // The white lines: the touchlines and goal lines, the halfway line, the centre circle and the two penalty boxes.
    const y = g + 0.045, lw = 0.06, ix = x1 - 0.6, top = fenceD - 0.6, bot = d0 + 0.6;
    const line = (a: number, b: number, c: number, d: number): void => solid(detail, f, Math.min(a, b), Math.max(a, b), Math.min(c, d), Math.max(c, d), g + 0.04, y, white);
    line(-ix, ix, top - lw, top + lw); line(-ix, ix, bot - lw, bot + lw);
    line(-ix - lw, -ix + lw, bot, top); line(ix - lw, ix + lw, bot, top);
    line(-lw, lw, bot, top);
    const box = Math.min(9, (top - bot) * 0.6) / 2;
    for (const s of [-1, 1]) {
      line(s * ix, s * (ix - 5), dm - box - lw, dm - box + lw); line(s * ix, s * (ix - 5), dm + box - lw, dm + box + lw);
      line(s * (ix - 5) - lw, s * (ix - 5) + lw, dm - box, dm + box);
    }
    const r = 2.6, segs = 28;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2, b = ((i + 1) / segs) * Math.PI * 2;
      const P = (t: number, rr: number): P3 => [...at(f, Math.cos(t) * rr, dm + Math.sin(t) * rr), y];
      detail.quad(P(a, r - lw), P(b, r - lw), P(b, r + lw), P(a, r + lw), [0, 1, 0], white);
    }
    // The goals: white posts and bar, a net hung back to the fence.
    for (const s of [-1, 1]) {
      const gx = s * ix, back = s * (ix + 0.6), gw = 1.5, gh = 2;
      for (const d of [dm - gw, dm + gw]) {
        solid(detail, f, gx - 0.05, gx + 0.05, d - 0.05, d + 0.05, g, g + gh, white);
        hit(gx, d, g, g + gh, 0.06, 0.06);
      }
      solid(detail, f, gx - 0.05, gx + 0.05, dm - gw - 0.05, dm + gw + 0.05, g + gh - 0.1, g + gh, white);
      upright(rail, f, back, dm - gw, back, dm + gw, g, g + gh * 0.8, white, { uv: [[0, 0], [gw * 2, 0], [gw * 2, 1], [0, 1]], a: [0, 0, 0, 0], b: PLAIN.b });
      for (const d of [dm - gw, dm + gw]) upright(rail, f, gx, d, back, d, g, g + gh * 0.9, white, { uv: [[0, 0], [0.6, 0], [0.6, 1], [0, 1]], a: [0, 0, 0, 0], b: PLAIN.b });
    }
    // The ball-stop fence: netting between posts all round, with a door near one corner of the back side.
    const side = (ax: number, ad: number, bx: number, bd: number): void => {
      const len = Math.hypot(bx - ax, bd - ad), n = Math.max(1, Math.round(len / 3));
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n;
        const px = ax + (bx - ax) * t0, pd = ad + (bd - ad) * t0, qx = ax + (bx - ax) * t1, qd = ad + (bd - ad) * t1, l = len / n;
        upright(rail, f, qx, qd, px, pd, g, g + fh, net, { uv: [[0, 0], [l, 0], [l, 1], [0, 1]], a: [0, 0, 0, 0], b: PLAIN.b });
        solid(detail, f, px - 0.05, px + 0.05, pd - 0.05, pd + 0.05, g - 0.2, g + fh + 0.05, net);
        hit((px + qx) / 2, (pd + qd) / 2, g, g + fh, Math.max(Math.abs(qx - px) / 2, 0.08), Math.max(Math.abs(qd - pd) / 2, 0.08));
      }
      solid(detail, f, bx - 0.05, bx + 0.05, bd - 0.05, bd + 0.05, g - 0.2, g + fh + 0.05, net);
    };
    const door = -L + 2.2;
    side(x0, d0, door, d0); side(door + 1.2, d0, x1, d0);
    side(x1, d0, x1, fenceD); side(x1, fenceD, x0, fenceD); side(x0, fenceD, x0, d0);
    // The stand: two concrete steps to sit on, outside the fence along the front.
    const sl = L * 0.72;
    solid(detail, f, -sl, sl, fenceD + 0.1, fenceD + 1.05, g - 0.2, g + 0.45, concrete);
    solid(detail, f, -sl, sl, fenceD + 1.05, B, g - 0.2, g + 0.9, shade(concrete, 0.94));
    hit(0, fenceD + 0.575, g, g + 0.45, sl, 0.475);
    hit(0, (fenceD + 1.05 + B) / 2, g, g + 0.9, sl, (B - fenceD - 1.05) / 2);
  } else if (item.kind === 'cube') {
    // A painted cube to sit on, tagged on one face. `width` is its side, `color` the paint, `color2` the tag.
    const s = (item.width ?? 0.55) / 2, h = item.height ?? 0.45, paint = hex(item.color ?? '#e8e4da');
    solid(detail, f, -s, s, -s, s, g - 0.05, g + h, paint);
    if (item.color2) solid(detail, f, -s * 0.7, s * 0.55, s, s + 0.006, g + h * 0.25, g + h * 0.7, hex(item.color2));
    hit(0, 0, g, g + h, s, s);
  } else if (item.kind === 'cone') {
    const orange = hex('#e2542a'), white = hex('#ece9e2');
    solid(detail, f, -0.19, 0.19, -0.19, 0.19, g, g + 0.035, shade(orange, 0.85));
    lathe(detail, f, 0, 0, [[0.14, g + 0.035], [0.105, g + 0.25]], 8, orange);
    lathe(detail, f, 0, 0, [[0.105, g + 0.25], [0.08, g + 0.4]], 8, white);
    lathe(detail, f, 0, 0, [[0.08, g + 0.4], [0.055, g + 0.55]], 8, orange);
    lathe(detail, f, 0, 0, [[0.055, g + 0.55], [0.03, g + 0.7], [0.005, g + 0.71]], 8, white);
    hit(0, 0, g, g + 0.6, 0.12, 0.12);
  } else if (item.kind === 'wall') {
    // A low wall of grey setts in courses, each stone a little different, under flat coping stones. It follows the ground.
    const len = item.width ?? 4, th = (item.depth ?? 0.45) / 2, h = item.height ?? 0.5, base = hex(item.color ?? '#8d8b85');
    const stones = Math.max(1, Math.round(len / 0.32)), courses = Math.max(1, Math.round((h - 0.07) / 0.14)), rise = (h - 0.07) / courses;
    let seed = Math.abs(Math.floor(item.x * 23.3 + item.y * 41.7)) % 9973 + 1;
    const rnd = (): number => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < stones; i++) {
      const x0 = -len / 2 + (len * i) / stones, x1 = -len / 2 + (len * (i + 1)) / stones;
      const gy = ground(...at(f, (x0 + x1) / 2, 0)) + (item.lift ?? 0);
      for (let c = 0; c < courses; c++) {
        // Every other course is shifted half a stone, by drawing its stones in two tones.
        const tone = 0.84 + rnd() * 0.3, y0 = c === 0 ? gy - 0.35 : gy + c * rise;
        solid(detail, f, x0 + 0.008, x1 - 0.008, -th, th, y0, gy + (c + 1) * rise - 0.012, shade(base, tone));
      }
      solid(detail, f, x0, x1, -th - 0.03, th + 0.03, gy + h - 0.07, gy + h, shade(base, 1.02 + rnd() * 0.1));
    }
    const mid = ground(item.x, item.y) + (item.lift ?? 0);
    hit(0, 0, mid - 0.3, mid + h, len / 2, th);
  } else if (item.kind === 'truss') {
    // A lattice girder of painted steel carried on round posts: four chords, uprights and diagonals on both sides,
    // cross-pieces above and below. `lift` is the clear height under it at its middle.
    const len = item.width ?? 12, w = (item.depth ?? 1.2) / 2, hh = item.height ?? 1.2, red = hex(item.color ?? '#8c3a2c'), post = hex(item.color2 ?? '#9aa3a8');
    const y0 = ground(item.x, item.y) + (item.lift ?? 3), y1 = y0 + hh, bays = Math.max(2, Math.round(len / 1.3)), t = 0.07;
    const P = (x: number, d: number, y: number): P3 => [...at(f, x, d), y];
    for (const d of [-w, w]) {
      bar(detail, P(-len / 2, d, y0), P(len / 2, d, y0), t * 1.3, red);
      bar(detail, P(-len / 2, d, y1), P(len / 2, d, y1), t * 1.3, red);
      for (let i = 0; i <= bays; i++) {
        const x = -len / 2 + (len * i) / bays;
        bar(detail, P(x, d, y0), P(x, d, y1), t, red);
        if (i < bays) {
          const xn = -len / 2 + (len * (i + 1)) / bays;
          bar(detail, i % 2 ? P(x, d, y1) : P(x, d, y0), i % 2 ? P(xn, d, y0) : P(xn, d, y1), t * 0.8, shade(red, 0.92));
        }
      }
    }
    for (let i = 0; i <= bays; i++) {
      const x = -len / 2 + (len * i) / bays;
      bar(detail, P(x, -w, y0), P(x, w, y0), t, red);
      bar(detail, P(x, -w, y1), P(x, w, y1), t, red);
      if (i < bays) bar(detail, P(x, -w, y1), P(-len / 2 + (len * (i + 1)) / bays, w, y1), t * 0.7, shade(red, 0.9));
    }
    // Posts: a pair at each end and one pair in the middle, down into the ground wherever it lies.
    for (const x of [-len / 2 + 0.6, 0, len / 2 - 0.6]) {
      for (const d of [-w, w]) {
        const [px, py] = at(f, x, d), g0 = ground(px, py);
        lathe(detail, f, x, d, [[0.075, g0 - 0.3], [0.075, y0]], 8, post);
        solids.push([px, py, g0, y0, 0.09, 0.09, item.heading]);
      }
    }
  } else if (item.kind === 'paving') {
    // A terrace of stone slabs laid on the grass, a step above it.
    const w = (item.width ?? 4) / 2, dd = (item.depth ?? 3) / 2, c = hex(item.color ?? '#b7b0a3');
    let low = Infinity;
    for (const [x, d] of [[-w, -dd], [w, -dd], [w, dd], [-w, dd]]) low = Math.min(low, ground(...at(f, x, d)));
    solid(detail, f, -w, w, -dd, dd, low - 0.3, g + 0.02, c);
  } else if (item.kind === 'stop') {
    solid(detail, f, -0.03, 0.03, -0.03, 0.03, g - 0.15, g + 2.7, STEEL);
    solid(detail, f, -0.25, 0.25, -0.015, 0.015, g + 2.15, g + 2.65, BLUE);
    hit(0, 0, g, g + 2.7, 0.06, 0.06);
  } else if (item.kind === 'gate') {
    // Placeholder park entrance: two stone piers carrying a beam, over a paved way in.
    // `d` runs the way you walk in, so the piers stand just before the line, on the street side.
    const half = (item.width ?? 8) / 2, deep = item.depth ?? 0;
    const base = Math.min(ground(...at(f, -half - 0.8, -0.5)), ground(...at(f, half + 0.8, -0.5))) - 0.4;
    for (const side of [-1, 1]) {
      const x0 = side * (half + 0.8);
      solid(detail, f, x0 - 0.8, x0 + 0.8, -1.4, 0.2, base, base + 5.9, STONE);
      solid(detail, f, x0 - 0.95, x0 + 0.95, -1.55, 0.35, base + 5.9, base + 6.2, shade(STONE, 1.08));
      hit(x0, -0.6, base, base + 6.2, 0.8, 0.8);
    }
    solid(detail, f, -half, half, -1.2, 0, base + 4.9, base + 5.7, shade(STONE, 0.96));
    solid(detail, f, -half, half, -1.3, 0.1, base + 5.7, base + 5.9, shade(STONE, 1.06));
    // The paved way through.
    if (deep > 0) {
      let top = -Infinity;
      for (const d of [-1.4, deep / 2, deep]) for (const x of [-half, half]) top = Math.max(top, ground(...at(f, x, d)));
      solid(detail, f, -half, half, -1.4, deep, top - 0.6, top + 0.04, shade(STONE, 0.8));
    }
  }
}
