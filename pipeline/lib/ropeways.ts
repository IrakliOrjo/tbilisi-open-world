// Aerial tramways (aerialway=cable_car): the route of the two track ropes in the air, worked out from the map's line.
// The line's end nodes are the stations, the nodes between them the towers. The ropes come into each station at
// STATION_ROPE metres above its ground (higher, up to STATION_MAX, where the slope needs it); each tower is made just tall enough that the ropes, sagging between their
// supports, keep CLEARANCE metres above the ground (trees included). The game draws the ropes, the towers and two
// cabins that shuttle to and fro, one up while the other comes down.
import type { Osm } from './osm.ts';
import type { Pt } from '../../src/shared/geom.ts';

export interface Ropeway {
  name: string;
  /** Seconds for one trip, from the map's aerialway:duration (minutes), 6 minutes unless given. */
  duration: number;
  /** The two track ropes, each a flat list of x, y (map metres) and height, from the upper station down. */
  tracks: number[][];
  towers: { x: number; y: number; g: number; h: number; heading: number }[];
}

/** Near a station the ropes come down to it, so the ground there is not counted. */
const STATION_APPROACH = 60;
const STATION_ROPE = 9, STATION_MAX = 18, CLEARANCE = 12, SAG = 0.025, GAUGE = 3.5, STEP = 8, TOWER_MIN = 18, TOWER_MAX = 40;

export function findRopeways(osm: Osm, H: (x: number, y: number) => number, keep: (p: Pt) => boolean): { ropeways: Ropeway[]; report: string[] } {
  const ropeways: Ropeway[] = [], report: string[] = [];
  for (const way of osm.ways.values()) {
    if (way.tags?.aerialway !== 'cable_car') continue;
    let pts = osm.line(way);
    if (pts.length < 2 || !pts.every(keep)) continue;
    // Upper station first.
    if (H(...pts[0]) < H(...pts[pts.length - 1])) pts = [...pts].reverse();
    const ground = pts.map(([x, y]) => H(x, y));
    const z = ground.map((g, i) => (i === 0 || i === pts.length - 1 ? g + STATION_ROPE : g + TOWER_MIN));
    const sagAt = (i: number, t: number): number => {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], span = Math.hypot(bx - ax, by - ay);
      return z[i] + (z[i + 1] - z[i]) * t - SAG * span * 4 * t * (1 - t);
    };
    // Raise the towers until every span clears the ground.
    let worst = Infinity;
    for (let round = 0; round < 60; round++) {
      worst = Infinity;
      let low = -1;
      for (let i = 0; i + 1 < pts.length; i++) {
        const span = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
        for (let s = STEP; s < span; s += STEP) {
          if ((i === 0 && s < STATION_APPROACH) || (i === pts.length - 2 && span - s < STATION_APPROACH)) continue;
          const t = s / span, x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
          const c = sagAt(i, t) - H(x, y);
          if (c < worst) { worst = c; low = i; }
        }
      }
      if (worst >= CLEARANCE) break;
      // Lift the ends of the lowest span: a tower up to TOWER_MAX, a station (its ropes come in higher up the building) up to STATION_MAX.
      const towers = [low, low + 1].filter((j) => z[j] - ground[j] < (j > 0 && j < pts.length - 1 ? TOWER_MAX : STATION_MAX));
      if (!towers.length) break;
      for (const j of towers) z[j] += 1;
    }
    const tracks: number[][] = [[], []];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], span = Math.hypot(bx - ax, by - ay);
      const nx = -(by - ay) / span, ny = (bx - ax) / span, n = Math.max(1, Math.round(span / STEP));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const t = k / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, h = sagAt(i, t);
        tracks[0].push(r2(x + nx * GAUGE), r2(y + ny * GAUGE), r2(h));
        tracks[1].push(r2(x - nx * GAUGE), r2(y - ny * GAUGE), r2(h));
      }
    }
    const towers = pts.slice(1, -1).map(([x, y], j) => {
      const i = j + 1, [px, py] = pts[i - 1], [qx, qy] = pts[i + 1];
      return { x: r2(x), y: r2(y), g: r2(ground[i]), h: r2(z[i] - ground[i]), heading: r2(Math.atan2(qx - px, qy - py)) };
    });
    const name = way.tags['name:en'] ?? way.tags.name ?? String(way.id);
    ropeways.push({ name, duration: (Number(way.tags['aerialway:duration']) || 6) * 60, tracks, towers });
    report.push(`${name}: ${Math.round(ground[0] - ground[ground.length - 1])} m drop, ropes ${Math.round(z[0] - ground[0])} m up at the top station and ${Math.round(z[z.length - 1] - ground[ground.length - 1])} m at the bottom, towers ${towers.map((t) => `${Math.round(t.h)} m`).join(', ') || 'none'}, lowest clearance ${worst.toFixed(1)} m`);
  }
  return { ropeways, report };
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
