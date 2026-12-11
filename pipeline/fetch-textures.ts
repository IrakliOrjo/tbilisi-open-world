// Steps 1.5 and 2.5: download the ground and wall textures (CC0, from Poly Haven) at 1k.
// Usage: node pipeline/fetch-textures.ts
// Output: public/textures/<name>/{color,normal}.jpg and public/textures/credits.json
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './lib/config.ts';

const UA = 'open-world-map-pipeline/0.1';
const API = 'https://api.polyhaven.com';
/** Poly Haven asset ids. The game's material list (src/game/materials.ts) refers to these names. */
const TEXTURES = ['clean_asphalt', 'concrete_pavers', 'rectangular_paving', 'park_dirt', 'sparse_grass', 'forest_floor', 'rough_concrete'];
/** Wall textures need only their colour. */
const COLOR_ONLY = ['painted_plaster_wall', 'grey_plaster', 'yellow_brick', 'white_sandstone_blocks_02'];
// Roughness maps are left out to keep the download small; materials use one roughness value each.
const MAPS: Record<string, string[]> = { color: ['Diffuse', 'diff'], normal: ['nor_gl'] };

const outRoot = resolve(ROOT, 'public/textures');
const credits: Record<string, string> = {};
for (const id of [...TEXTURES, ...COLOR_ONLY]) {
  const dir = resolve(outRoot, id);
  mkdirSync(dir, { recursive: true });
  const res = await fetch(`${API}/files/${id}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${id}: HTTP ${res.status}`);
  const files = (await res.json()) as Record<string, Record<string, Record<string, { url: string; size: number }>>>;
  for (const [name, keys] of Object.entries(MAPS)) {
    if (name !== 'color' && COLOR_ONLY.includes(id)) continue;
    const file = resolve(dir, `${name}.jpg`);
    if (existsSync(file)) continue;
    const entry = keys.map((k) => files[k]?.['1k']?.jpg).find(Boolean);
    if (!entry) throw new Error(`${id}: no 1k jpg for ${name} (have ${Object.keys(files).join(', ')})`);
    const img = await fetch(entry.url, { headers: { 'User-Agent': UA } });
    if (!img.ok) throw new Error(`${entry.url}: HTTP ${img.status}`);
    writeFileSync(file, Buffer.from(await img.arrayBuffer()));
    console.log(`${id}/${name}.jpg  ${(entry.size / 1024).toFixed(0)} KB`);
  }
  credits[id] = `https://polyhaven.com/a/${id} (CC0)`;
}
writeFileSync(resolve(outRoot, 'credits.json'), JSON.stringify(credits, null, 2));
console.log(`Textures ready in ${outRoot}`);
