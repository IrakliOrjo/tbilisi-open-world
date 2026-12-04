// Step 0.4a: download the elevation tiles that cover a district.
// Usage: node pipeline/fetch-dem.ts [districtId]
//
// Source: SRTM 1 arc-second (about 30 m) from the AWS Open Data "Terrain Tiles"
// set. The Copernicus GLO-30 tile for Tbilisi is not public (the 30 m release
// withholds tiles near Armenia and Azerbaijan), so SRTM is the best free option.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { demDir, districtArg, loadDistrict } from './lib/config.ts';
import { demTilesFor } from './lib/dem.ts';

const district = loadDistrict(districtArg());
mkdirSync(demDir(), { recursive: true });
for (const t of demTilesFor(district.fetchBBox)) {
  const file = resolve(demDir(), `${t.name}.hgt.gz`);
  if (existsSync(file)) {
    console.log(`Already have ${t.name}.hgt.gz`);
    continue;
  }
  const url = `https://elevation-tiles-prod.s3.amazonaws.com/skadi/${t.name.slice(0, 3)}/${t.name}.hgt.gz`;
  console.log(`Downloading ${url} …`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  // Keep the bytes exactly as served (fetch would otherwise gunzip transparently only
  // when Content-Encoding is set; this object is a plain .gz file).
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, buf);
  console.log(`  saved ${(buf.length / 1e6).toFixed(1)} MB`);
}
