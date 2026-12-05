// Step 7.4: the platforms in the middle of an avenue where buses stop.
//
// On Chavchavadze Avenue the buses run in the two middle lanes and stop at
// islands between them. The map draws each island as an outline; here those
// outlines are found, so the ground can be raised there like a sidewalk and
// the stop's shelter can stand on it.
import type { Pt, Ring } from '../../src/shared/geom.ts';
import type { Osm } from './osm.ts';
import type { Projection } from './projection.ts';
import { offsetLine } from './streets.ts';
import type { Street } from './streets.ts';

export interface Island {
  ring: Ring;
  /** The two ends of the line down its middle, and half its width. */
  a: Pt;
  b: Pt;
  half: number;
}

const distToSegment = (p: Pt, a: Pt, b: Pt): number => {
  const ex = b[0] - a[0], ey = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
  return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t);
};

/** Platforms the map outlines that lie on a carriageway: islands. Those beside the road are part of the sidewalk already. */
export function findIslands(osm: Osm, proj: Projection, streets: Street[]): Island[] {
  const roads = streets.filter((s) => s.kind === 'drive' && !s.bridge).map((s) => ({ line: offsetLine(s.pts, (s.halfL - s.halfR) / 2), half: (s.halfL + s.halfR) / 2 }));
  const onRoad = (p: Pt): boolean => roads.some((r) => r.line.some((q, i) => i > 0 && distToSegment(p, r.line[i - 1], q) < r.half + 0.3));
  const out: Island[] = [];
  for (const w of osm.ways.values()) {
    const t = w.tags;
    if (!t || w.nodes.length < 4 || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
    if (t.highway !== 'platform' && t.public_transport !== 'platform' && !(t.highway === 'bus_stop' && t.area === 'yes')) continue;
    const ring: Ring = [];
    for (const id of w.nodes.slice(0, -1)) {
      const n = osm.nodes.get(id);
      if (n) ring.push(proj.toLocal(n.lon, n.lat));
    }
    if (ring.length < 3) continue;
    // The line down the middle runs between the two corners farthest apart.
    let a = ring[0], b = ring[1], far = 0;
    for (const p of ring) for (const q of ring) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > far) { far = d; a = p; b = q; } }
    if (far < 8) continue;
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!onRoad(mid)) continue;
    let half = 0;
    for (const p of ring) half = Math.max(half, distToSegment(p, a, b));
    // An island is a narrow strip; anything broader is a square or a terminus.
    if (half > 4) continue;
    out.push({ ring, a, b, half });
  }
  return out;
}

/** The island a point is on or beside, and the nearest point on the line down its middle. */
export function islandAt(islands: Island[], x: number, y: number, reach = 2): { island: Island; x: number; y: number } | null {
  for (const island of islands) {
    const { a, b } = island, ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey);
    const along = ((x - a[0]) * ex + (y - a[1]) * ey) / len, across = Math.abs((x - a[0]) * ey - (y - a[1]) * ex) / len;
    if (along < -reach || along > len + reach || across > island.half + reach) continue;
    // Not at the pointed ends, where there is no room to stand.
    const t = Math.max(4, Math.min(len - 4, along));
    return { island, x: a[0] + (ex / len) * t, y: a[1] + (ey / len) * t };
  }
  return null;
}
