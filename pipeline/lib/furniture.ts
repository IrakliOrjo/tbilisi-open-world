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
    solid(detail, f, -0.9, 0.9, -0.22, 0.22, g + 0.4, g + 0.46, WOOD);
    solid(detail, f, -0.9, 0.9, -0.3, -0.24, g + 0.52, g + 0.92, WOOD);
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
