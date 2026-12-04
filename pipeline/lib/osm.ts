// Loads an OSM snapshot and turns ways and multipolygon relations into rings
// and lines in local metres.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Pt, Ring } from '../../src/shared/geom.ts';
import { pointInRing, signedArea } from '../../src/shared/geom.ts';
import type { Projection } from './projection.ts';

export type Tags = Record<string, string>;
export interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: Tags }
export interface OsmWay { type: 'way'; id: number; nodes: number[]; tags?: Tags }
export interface OsmMember { type: 'node' | 'way' | 'relation'; ref: number; role: string }
export interface OsmRelation { type: 'relation'; id: number; members: OsmMember[]; tags?: Tags }

export interface Polygon { outer: Ring; holes: Ring[] }

export interface Osm {
  dataAsOf: string | null;
  nodes: Map<number, OsmNode>;
  ways: Map<number, OsmWay>;
  relations: OsmRelation[];
  /** Local-metre position of a node, or null when the snapshot does not contain it. */
  pos(nodeId: number): Pt | null;
  /** Local-metre points of a way (nodes missing from the snapshot are skipped). */
  line(way: OsmWay): Pt[];
  /** Closed way as a ring without the repeated last point, or null if it is not closed. */
  ring(way: OsmWay): Ring | null;
  /** Polygons of a multipolygon relation. Rings that cannot be closed are dropped. */
  polygons(rel: OsmRelation): Polygon[];
}

export function loadOsm(path: string, proj: Projection): Osm {
  const snap = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
  const nodes = new Map<number, OsmNode>();
  const ways = new Map<number, OsmWay>();
  const relations: OsmRelation[] = [];
  for (const el of snap.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way') ways.set(el.id, el);
    else if (el.type === 'relation') relations.push(el);
  }
  const cache = new Map<number, Pt>();
  const pos = (id: number): Pt | null => {
    let p = cache.get(id);
    if (p) return p;
    const n = nodes.get(id);
    if (!n) return null;
    p = proj.toLocal(n.lon, n.lat);
    cache.set(id, p);
    return p;
  };
  const idsToRing = (ids: number[]): Ring | null => {
    if (ids.length < 4 || ids[0] !== ids[ids.length - 1]) return null;
    const ring: Ring = [];
    for (let i = 0; i < ids.length - 1; i++) {
      const p = pos(ids[i]);
      if (!p) return null;
      ring.push(p);
    }
    return ring.length >= 3 && Math.abs(signedArea(ring)) > 0.01 ? ring : null;
  };

  // Joins way fragments end to end until they close.
  const stitch = (parts: number[][]): number[][] => {
    const open = parts.filter((p) => p.length >= 2).map((p) => [...p]);
    const closed: number[][] = [];
    while (open.length) {
      let cur = open.pop()!;
      let grew = true;
      while (cur[0] !== cur[cur.length - 1] && grew) {
        grew = false;
        for (let i = 0; i < open.length; i++) {
          const o = open[i];
          const tail = cur[cur.length - 1];
          if (o[0] === tail) cur = cur.concat(o.slice(1));
          else if (o[o.length - 1] === tail) cur = cur.concat([...o].reverse().slice(1));
          else if (o[o.length - 1] === cur[0]) cur = o.concat(cur.slice(1));
          else if (o[0] === cur[0]) cur = [...o].reverse().concat(cur.slice(1));
          else continue;
          open.splice(i, 1);
          grew = true;
          break;
        }
      }
      if (cur[0] === cur[cur.length - 1]) closed.push(cur);
    }
    return closed;
  };

  return {
    dataAsOf: snap.dataAsOf ?? null,
    nodes,
    ways,
    relations,
    pos,
    line(way) {
      const out: Pt[] = [];
      for (const id of way.nodes) {
        const p = pos(id);
        if (p) out.push(p);
      }
      return out;
    },
    ring: (way) => idsToRing(way.nodes),
    polygons(rel) {
      const collect = (role: string): Ring[] => {
        const parts: number[][] = [];
        for (const m of rel.members) {
          if (m.type !== 'way' || (m.role || 'outer') !== role) continue;
          const w = ways.get(m.ref);
          if (w) parts.push(w.nodes);
        }
        return stitch(parts).map(idsToRing).filter((r): r is Ring => r !== null);
      };
      const outers = collect('outer');
      const inners = collect('inner');
      const polys: Polygon[] = outers.map((outer) => ({ outer, holes: [] }));
      for (const inner of inners) {
        const host = polys.find((p) => pointInRing(inner[0], p.outer));
        if (host) host.holes.push(inner);
      }
      return polys;
    },
  };
}
