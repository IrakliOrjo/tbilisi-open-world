// The stop list of a street review: walks every street named in districts/<id>/review/<area>-steps.json and writes
// where to stand and which way to look, for Google Street View and for the game's own pictures (tools/review/match.mjs).
// Usage: node pipeline/review-stops.ts [districtId] [area]
//   GOOGLE_MAPS_KEY (in the environment or in .env) also asks Google which stops it has photographed and when: the
//   Street View metadata service, which sends no picture and is not charged for. Without it `google` is null.
// Output: districts/<id>/review/<area>-stops.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, districtArg, loadDistrict, loadWorld, osmSnapshotPath } from './lib/config.ts';
import { loadOsm } from './lib/osm.ts';
import type { OsmWay } from './lib/osm.ts';
import { makeProjection } from './lib/projection.ts';
import { centroid, pointAlong, pointInRing, polylineLength } from '../src/shared/geom.ts';
import type { Pt, Ring } from '../src/shared/geom.ts';

type Side = 'N' | 'S' | 'E' | 'W';
interface Step {
  id: string; title: string; depth: 'full' | 'quick'; streets: string[]; side?: Side; spacing?: number;
  clip?: { west?: number; east?: number; south?: number; north?: number }; places?: string[]; insideWays?: number[];
}
interface StepFile { boundaryRelation: number; spacing: Record<Step['depth'], number>; steps: Step[] }
/** What Google has at a stop: its own car's picture (or a visitor's), when it was taken and how far from the stop. */
interface Google { covered: boolean; date?: string; byGoogle?: boolean; pano?: string; metres?: number }
interface Look { way: string; heading: number; url: string }
interface Stop { id: string; street: string; x: number; y: number; lat: number; lon: number; looks: Look[]; google: Google | null }

const world = loadWorld(), district = loadDistrict(districtArg()), area = process.argv[3] ?? 'vera';
const proj = makeProjection(world), osm = loadOsm(osmSnapshotPath(district), proj);
const folder = resolve(ROOT, 'districts', district.id, 'review');
const plan = JSON.parse(readFileSync(resolve(folder, `${area}-steps.json`), 'utf8')) as StepFile;

const boundaryRel = osm.relations.find((r) => r.id === plan.boundaryRelation);
if (!boundaryRel) throw new Error(`Boundary relation ${plan.boundaryRelation} is not in the snapshot`);
const boundary = osm.polygons(boundaryRel)[0].outer;
/** A street on the boundary itself runs partly outside it: this much beyond still counts. */
const EDGE = 15;
const inside = (p: Pt): boolean => pointInRing(p, boundary) || boundary.some((a, i) => toSegment(p, a, boundary[(i + 1) % boundary.length]).d < EDGE);

function toSegment(p: Pt, a: Pt, b: Pt): { d: number; at: Pt } {
  const ex = b[0] - a[0], ey = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
  const at: Pt = [a[0] + ex * t, a[1] + ey * t];
  return { d: Math.hypot(p[0] - at[0], p[1] - at[1]), at };
}
const headingOf = (a: Pt, b: Pt): number => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
const apart = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const byName = new Map<string, OsmWay[]>();
for (const w of osm.ways.values()) {
  const t = w.tags, name = t?.['name:en'] ?? t?.name;
  if (!t?.highway || t.highway === 'construction' || t.area === 'yes' || !name) continue;
  byName.set(name, [...(byName.get(name) ?? []), w]);
}

/** Ways joined end to end, so that stops are evenly spaced along a street however many pieces the map has it in. */
function chains(ways: OsmWay[]): Pt[][] {
  const left = ways.map((w) => [...w.nodes]), out: Pt[][] = [];
  while (left.length) {
    let cur = left.shift()!;
    for (let i = 0; i < left.length; i++) {
      const o = left[i];
      if (o[0] === cur.at(-1)) cur = cur.concat(o.slice(1));
      else if (o.at(-1) === cur[0]) cur = o.concat(cur.slice(1));
      else if (o.at(-1) === cur.at(-1)) cur = cur.concat([...o].reverse().slice(1));
      else if (o[0] === cur[0]) cur = [...o].reverse().concat(cur.slice(1));
      else continue;
      left.splice(i, 1);
      i = -1;
    }
    out.push(cur.map((id) => osm.pos(id)).filter((p): p is Pt => p !== null));
  }
  return out.filter((c) => c.length >= 2);
}

const FACING: Record<Side, Pt> = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };
const r1 = (v: number): number => Math.round(v * 10) / 10;
function lookAt(lat: number, lon: number, way: string, heading: number): Look {
  const h = Math.round(heading) % 360;
  return { way, heading: h, url: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}&heading=${h}&pitch=5&fov=75` };
}
function stopAt(p: Pt, street: string, ways: [string, number][]): Stop {
  const [lon, lat] = proj.toLonLat(p[0], p[1]);
  return { id: '', street, x: r1(p[0]), y: r1(p[1]), lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), looks: ways.map(([w, h]) => lookAt(lat, lon, w, h)), google: null };
}

/** Stops along lines, a step apart; where two lines of one street run side by side (a divided avenue) only one of each pair is kept. */
function along(lines: Pt[][], street: string, step: Step, spacing: number): Stop[] {
  const c = step.clip ?? {}, facing = step.side && FACING[step.side];
  let found: { p: Pt; dir: number }[] = [];
  for (const line of lines) {
    const len = polylineLength(line), n = Math.max(1, Math.round(len / spacing));
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5) * len) / n, p = pointAlong(line, s);
      if (!inside(p) || p[0] < (c.west ?? -Infinity) || p[0] > (c.east ?? Infinity) || p[1] < (c.south ?? -Infinity) || p[1] > (c.north ?? Infinity)) continue;
      found.push({ p, dir: headingOf(pointAlong(line, Math.max(0, s - 4)), pointAlong(line, Math.min(len, s + 4))) });
    }
  }
  // Of a pair, the one nearer the side being looked at: no traffic or trees of the other carriageway between.
  const order = new Map(found.map((f, i) => [f, i]));
  if (facing) found.sort((a, b) => b.p[0] * facing[0] + b.p[1] * facing[1] - (a.p[0] * facing[0] + a.p[1] * facing[1]));
  const kept: typeof found = [];
  for (const f of found) if (!kept.some((k) => apart(k.p, f.p) < spacing * 0.6)) kept.push(f);
  found = kept.sort((a, b) => order.get(a)! - order.get(b)!);
  return found.map(({ p, dir }) => {
    const left = (dir + 270) % 360, right = (dir + 90) % 360;
    if (!facing) return stopAt(p, street, [['along', dir], ['left', left], ['right', right]]);
    const toward = (h: number): number => Math.sin((h * Math.PI) / 180) * facing[0] + Math.cos((h * Math.PI) / 180) * facing[1];
    return stopAt(p, street, [['along', dir], [step.side!, toward(left) > toward(right) ? left : right]]);
  });
}

// Every street a camera can stand in, for looking at a landmark from.
const lines = [...osm.ways.values()].filter((w) => w.tags?.highway && !['construction', 'proposed', 'steps'].includes(w.tags.highway) && !w.tags.tunnel).map((w) => ({ pts: osm.line(w), foot: ['footway', 'path', 'track', 'cycleway', 'pedestrian'].includes(w.tags!.highway) }));
function placeStop(ref: string): Stop {
  const id = Number(ref.slice(1)), way = osm.ways.get(id), node = osm.nodes.get(id);
  const ring: Ring | null = ref[0] === 'w' && way ? osm.ring(way) : null;
  const centre = ring ? centroid(ring) : ref[0] === 'w' && way ? osm.line(way)[0] : osm.pos(id);
  const tags = ref[0] === 'w' ? way?.tags : node?.tags;
  if (!centre || !tags) throw new Error(`Place ${ref} is not in the snapshot`);
  const outline = ring ?? [centre];
  let best: { p: Pt; score: number } | null = null;
  for (const { pts, foot } of lines) for (let i = 1; i < pts.length; i++) {
    const { at } = toSegment(centre, pts[i - 1], pts[i]);
    if (ring && pointInRing(at, ring)) continue;
    // Far enough back to see the front; a street is better than a path, since Google's car went there.
    const d = Math.min(...outline.map((q) => apart(q, at))), score = apart(at, centre) + (d < 12 ? (12 - d) * 3 : 0) + (foot ? 40 : 0);
    if (!best || score < best.score) best = { p: at, score };
  }
  if (!best) throw new Error(`No street near ${ref}`);
  return stopAt(best.p, tags['name:en'] ?? tags.name ?? ref, [['at', headingOf(best.p, centre)]]);
}

const covered = new Set<string>();
const steps = plan.steps.map((step) => {
  const spacing = step.spacing ?? plan.spacing[step.depth], stops: Stop[] = [];
  for (const name of step.streets) {
    const ways = byName.get(name);
    if (!ways) throw new Error(`${step.id}: no street called "${name}" on the map`);
    covered.add(name);
    stops.push(...along(chains(ways), name, step, spacing));
  }
  for (const id of step.insideWays ?? []) {
    const outline = osm.ways.get(id), ring = outline && osm.ring(outline);
    if (!ring) throw new Error(`${step.id}: way ${id} is not an outline on the map`);
    const paths = [...osm.ways.values()].filter((w) => ['footway', 'path', 'pedestrian'].includes(w.tags?.highway ?? '') && w.tags!.area !== 'yes' && w.tags!.footway !== 'sidewalk' && osm.line(w).some((p) => pointInRing(p, ring)));
    stops.push(...along(chains(paths), outline.tags?.['name:en'] ?? outline.tags?.name ?? String(id), step, spacing).filter((s) => pointInRing([s.x, s.y], ring)));
  }
  for (const ref of step.places ?? []) stops.push(placeStop(ref));
  stops.forEach((s, i) => (s.id = `${step.id}-${String(i + 1).padStart(2, '0')}`));
  if (!stops.length) throw new Error(`${step.id} has no stops`);
  return { id: step.id, title: step.title, depth: step.depth, stops };
});

const all = steps.flatMap((s) => s.stops);
const envFile = resolve(ROOT, '.env');
const key = process.env.GOOGLE_MAPS_KEY ?? (existsSync(envFile) ? /^GOOGLE_MAPS_KEY=(.+)$/m.exec(readFileSync(envFile, 'utf8'))?.[1].trim() : undefined);
if (key) {
  const queue = [...all];
  const ask = async (): Promise<void> => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const q = new URLSearchParams({ location: `${s.lat},${s.lon}`, radius: '20', key });
      const a = (await (await fetch(`https://maps.googleapis.com/maps/api/streetview/metadata?${q}`)).json()) as { status: string; error_message?: string; date?: string; pano_id?: string; copyright?: string; location?: { lat: number; lng: number } };
      if (a.status === 'OK') s.google = { covered: true, date: a.date, byGoogle: /google/i.test(a.copyright ?? ''), pano: a.pano_id, metres: a.location && r1(apart(proj.toLocal(a.location.lng, a.location.lat), [s.x, s.y])) };
      else if (a.status === 'ZERO_RESULTS' || a.status === 'NOT_FOUND') s.google = { covered: false };
      else throw new Error(`Street View metadata: ${a.status} ${a.error_message ?? ''}`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, ask));
}

const out = resolve(folder, `${area}-stops.json`);
// One stop a line: short to read and easy to compare after a change.
const body = steps.map((s) => ` { "id": ${JSON.stringify(s.id)}, "title": ${JSON.stringify(s.title)}, "depth": "${s.depth}", "stops": [\n${s.stops.map((p) => `  ${JSON.stringify(p)}`).join(',\n')}\n ] }`).join(',\n');
writeFileSync(out, `{\n"comment": "Made by pipeline/review-stops.ts from ${area}-steps.json: do not edit. x, y are map metres, headings degrees clockwise from north.",\n"osmDataAsOf": ${JSON.stringify(osm.dataAsOf)},\n"steps": [\n${body}\n]\n}\n`);

for (const s of steps) {
  const g = s.stops.filter((p) => p.google), yes = g.filter((p) => p.google!.covered), dates = yes.map((p) => p.google!.date ?? '').filter(Boolean).sort();
  console.log(`${s.id}  ${String(s.stops.length).padStart(3)} stops  ${s.title}${g.length ? `  (Street View at ${yes.length}, ${dates[0] ?? '?'} to ${dates.at(-1) ?? '?'})` : ''}`);
}
console.log(`${all.length} stops, ${all.reduce((n, s) => n + s.looks.length, 0)} views -> ${out}`);
if (!key) console.log('No GOOGLE_MAPS_KEY: which stops Google photographed, and when, is left empty.');
// Streets with a good part inside the area that no step names.
const missed = [...byName].filter(([n]) => !covered.has(n)).map(([n, w]) => ({ n, m: Math.round(w.reduce((sum, x) => { const pts = osm.line(x).filter((p) => pointInRing(p, boundary)); return sum + (pts.length > 1 ? polylineLength(pts) : 0); }, 0)) })).filter((m) => m.m > 5);
console.log(missed.length ? `Named streets in no step: ${missed.map((m) => `${m.n} (${m.m} m)`).join(', ')}` : 'Every named street of the area is in a step.');
