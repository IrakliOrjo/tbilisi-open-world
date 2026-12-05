// Step 3.2: the shapes of street furniture. Each piece is a few boxes, built
// straight into the tile it stands in, so it costs nothing extra to draw.
// Every piece also reports the box the player bumps into.
import type { Pt } from '../../src/shared/geom.ts';
import { at, box, hex, railQuad, shade, upright } from './buildings.ts';
import type { Frame } from './buildings.ts';
import type { Mesh, Rgb } from './mesh.ts';
import type { Furniture } from './streetlife.ts';

/** A solid box for physics: centre on the map, bottom and top heights, half-sizes along and across, and the heading it faces. */
export type Solid = [x: number, y: number, y0: number, y1: number, halfAlong: number, halfAcross: number, heading: number];

const WOOD = hex('#7a5a3a'), IRON = hex('#2b2d2e'), GREEN = hex('#2f4a3c'), STONE = hex('#b9ae98'), STEEL = hex('#50555a');
const GLASS = hex('#8fa3ab'), BLUE = hex('#1f5fa8'), GREY = hex('#8d8f8c'), WHITE = hex('#e8e6e0');

/** A closed box: four sides, top and bottom. `x` runs along the piece, `d` the way it faces. */
function solid(mesh: Mesh, f: Frame, x0: number, x1: number, d0: number, d1: number, y0: number, y1: number, color: Rgb): void {
  box(mesh, f, x0, x1, d0, d1, y0, y1, color);
  upright(mesh, f, x0, d0, x1, d0, y0, y1, shade(color, 0.92));
}

export function bakeFurniture(item: Furniture, ground: (x: number, y: number) => number, detail: Mesh, rail: Mesh, solids: Solid[]): void {
  const nx = Math.sin(item.heading), ny = Math.cos(item.heading);
  const f: Frame = { o: [item.x, item.y], tx: -ny, ty: nx, nx, ny };
  const g = ground(item.x, item.y);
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
