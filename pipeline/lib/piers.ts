// Timber piers and landing stages on a lake: the map's man_made=pier outlines (or lines, given a width), built as a
// deck of boards a little above the water on posts, with a railing along every side that stands over the water.
import type { Polygon } from './osm.ts';
import type { Pt, Ring } from '../../src/shared/geom.ts';
import { pointInRing, signedArea } from '../../src/shared/geom.ts';
import { hex, shade } from './buildings.ts';
import { surface, walls } from './mesh.ts';
import type { Mesh } from './mesh.ts';
import { bar } from './furniture.ts';
import type { Solid } from './furniture.ts';

const BOARDS = hex('#7b5b3e'), POSTS = hex('#4a3a2c'), RAIL = hex('#2c2f30');
/** The deck stands this far above the water; its posts go this far below it. */
export const PIER_ABOVE = 0.55;
const POSTS_BELOW = 1.5, DECK = 0.22, RAIL_HEIGHT = 1.0, POST_STEP = 2.6;

export interface Pier { id: number; outline: Ring; water: number; lake: Ring }

/** A pier drawn on the map as a line: a walkway `width` metres wide along it. */
export function lineOutline(line: Pt[], width: number): Ring {
  const left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    left.push([line[i][0] + nx * width / 2, line[i][1] + ny * width / 2]);
    right.push([line[i][0] - nx * width / 2, line[i][1] - ny * width / 2]);
  }
  return [...left, ...right.reverse()];
}

/** The smallest rectangle round a ring, as a solid box: centre, half sizes and heading (radians clockwise from north). */
function boxAround(ring: Ring): { x: number; y: number; along: number; across: number; heading: number } {
  let best = { x: 0, y: 0, along: 0, across: 0, heading: 0 }, area = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length], len = Math.hypot(bx - ax, by - ay);
    if (len < 0.3) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of ring) {
      const u = x * ux + y * uy, v = -x * uy + y * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    if ((u1 - u0) * (v1 - v0) >= area) continue;
    area = (u1 - u0) * (v1 - v0);
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
    // The box's "along" runs across the heading (the frame's x), so the heading is the edge direction turned a quarter.
    best = { x: cu * ux - cv * uy, y: cu * uy + cv * ux, along: (u1 - u0) / 2, across: (v1 - v0) / 2, heading: Math.atan2(-uy, ux) };
  }
  return best;
}

export function bakePier(p: Pier, detail: Mesh, solids: Solid[]): void {
  const ring = signedArea(p.outline) > 0 ? p.outline : [...p.outline].reverse();
  const top = p.water + PIER_ABOVE, poly: Polygon = { outer: ring, holes: [] };
  surface(detail, poly, { height: () => top, normal: () => [0, 1, 0], maxEdge: 1e9, color: () => BOARDS });
  walls(detail, poly, { top: () => top, bottom: () => top - DECK, color: shade(BOARDS, 0.7) });
  const over = (x: number, y: number): boolean => pointInRing([x, y], p.lake);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / POST_STEP));
    // Posts under the deck along every edge; a railing where the edge stands over the water.
    const rail = len > 0.8 && over((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    for (let k = 0; k <= n; k++) {
      if (k === n && i < ring.length - 1) continue;
      const x = a[0] + ((b[0] - a[0]) * k) / n, y = a[1] + ((b[1] - a[1]) * k) / n;
      bar(detail, [x, y, p.water - POSTS_BELOW], [x, y, top - DECK], 0.2, POSTS);
      if (rail) bar(detail, [x, y, top], [x, y, top + RAIL_HEIGHT], 0.07, RAIL);
    }
    if (!rail) continue;
    bar(detail, [a[0], a[1], top + RAIL_HEIGHT], [b[0], b[1], top + RAIL_HEIGHT], 0.06, RAIL);
    bar(detail, [a[0], a[1], top + RAIL_HEIGHT / 2], [b[0], b[1], top + RAIL_HEIGHT / 2], 0.03, RAIL);
    const heading = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    solids.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, top, top + RAIL_HEIGHT, len / 2, 0.05, heading]);
  }
  const box = boxAround(ring);
  solids.push([box.x, box.y, top - DECK - 2, top, box.along, box.across, box.heading]);
}
