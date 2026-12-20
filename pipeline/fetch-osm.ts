// Step 0.3: download a dated OpenStreetMap snapshot for a district.
// Usage: node pipeline/fetch-osm.ts [districtId] [--api] [--keep]
//
// --keep: the box has grown (a district added beside it). The new download is merged into the district's newest
// snapshot, and every element that snapshot already has keeps its old version, so the streets and buildings already
// corrected by hand do not change under their overrides; only what lies in the new part arrives.
//
// Tries the Overpass API first (one request). Public Overpass servers are often
// overloaded, so it falls back to the main OSM API, which is fetched in small
// boxes and merged. Both give the same element format:
//   node {id, lat, lon, tags?}, way {id, nodes[], tags?}, relation {id, members[], tags?}
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { districtArg, loadDistrict, osmSnapshotPath, rawDir } from './lib/config.ts';

const UA = 'open-world-map-pipeline/0.1';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const OSM_API = 'https://api.openstreetmap.org/api/0.6/map.json';

interface Element { type: 'node' | 'way' | 'relation'; id: number; [k: string]: unknown }
interface Snapshot { source: string; fetchedAt: string; dataAsOf: string | null; bbox: number[]; elements: Element[] }

const district = loadDistrict(districtArg());
const [s, w, n, e] = district.fetchBBox;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fromOverpass(): Promise<Snapshot> {
  // Ways and tagged nodes in the box, every node those ways use, and the
  // relations that tie them together (members outside the box are not followed).
  const query = `
[out:json][timeout:240][maxsize:1073741824][bbox:${s},${w},${n},${e}];
way->.w;
( node(if:count_tags() > 0); .w; );
out body;
node(w.w);
out skel qt;
relation["type"~"^(multipolygon|building|route|site)$"];
out body;
`;
  let lastError: unknown;
  for (const url of OVERPASS) {
    try {
      console.log(`Overpass: ${url} …`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.startsWith('{')) throw new Error('server returned an error page');
      const json = JSON.parse(text);
      if (json.remark) throw new Error(`remark: ${json.remark}`);
      if (!Array.isArray(json.elements) || json.elements.length === 0) throw new Error('empty result');
      return {
        source: url,
        fetchedAt: new Date().toISOString(),
        dataAsOf: json.osm3s?.timestamp_osm_base ?? null,
        bbox: district.fetchBBox,
        elements: json.elements,
      };
    } catch (err) {
      lastError = err;
      console.warn(`  failed: ${String(err)}`);
    }
  }
  throw lastError;
}

async function apiBox(box: [number, number, number, number], depth: number, out: Map<string, Element>): Promise<void> {
  const [bs, bw, bn, be] = box;
  const url = `${OSM_API}?bbox=${bw},${bs},${be},${bn}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (res.ok) {
      const json = (await res.json()) as { elements: Element[] };
      for (const el of json.elements) out.set(el.type + el.id, el);
      console.log(`  box ${box.map((v) => v.toFixed(4)).join(',')}: ${json.elements.length} elements`);
      await sleep(1000);
      return;
    }
    const body = await res.text();
    // Too many nodes in one request: split the box into four and recurse.
    if (res.status === 400 && /too many nodes/i.test(body) && depth < 6) {
      const ms = (bs + bn) / 2, mw = (bw + be) / 2;
      for (const sub of [[bs, bw, ms, mw], [bs, mw, ms, be], [ms, bw, bn, mw], [ms, mw, bn, be]] as const) {
        await apiBox([...sub], depth + 1, out);
      }
      return;
    }
    if (attempt >= 3) throw new Error(`OSM API HTTP ${res.status}: ${body.slice(0, 200)}`);
    await sleep(5000 * (attempt + 1));
  }
}

async function fromOsmApi(): Promise<Snapshot> {
  console.log('OSM API: fetching in boxes …');
  const out = new Map<string, Element>();
  const cols = 4, rows = 3;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      await apiBox(
        [s + ((n - s) * r) / rows, w + ((e - w) * c) / cols, s + ((n - s) * (r + 1)) / rows, w + ((e - w) * (c + 1)) / cols],
        0,
        out,
      );
    }
  }
  return {
    source: OSM_API,
    fetchedAt: new Date().toISOString(),
    dataAsOf: new Date().toISOString(),
    bbox: district.fetchBBox,
    elements: [...out.values()],
  };
}

let snapshot: Snapshot;
if (process.argv.includes('--api')) {
  snapshot = await fromOsmApi();
} else {
  try {
    snapshot = await fromOverpass();
  } catch {
    console.warn('Overpass unavailable, falling back to the OSM API.');
    snapshot = await fromOsmApi();
  }
}

const dir = rawDir(district.id);
mkdirSync(dir, { recursive: true });
if (process.argv.includes('--keep')) {
  const old = JSON.parse(gunzipSync(readFileSync(osmSnapshotPath(district))).toString()) as Snapshot;
  const have = new Set(old.elements.map((el) => el.type + el.id));
  const added = snapshot.elements.filter((el) => !have.has(el.type + el.id));
  console.log(`Kept ${old.elements.length} elements of ${old.fetchedAt.slice(0, 10)}, added ${added.length} new ones.`);
  snapshot = { ...snapshot, dataAsOf: old.dataAsOf, kept: old.fetchedAt, elements: [...old.elements, ...added] } as Snapshot;
}
const file = resolve(dir, `osm-${snapshot.fetchedAt.slice(0, 10)}.json.gz`);
const text = JSON.stringify(snapshot);
writeFileSync(file, gzipSync(text, { level: 9 }));
const counts: Record<string, number> = {};
for (const el of snapshot.elements) counts[el.type] = (counts[el.type] ?? 0) + 1;
console.log(`Saved ${file} (${(text.length / 1e6).toFixed(1)} MB raw)`, counts);
