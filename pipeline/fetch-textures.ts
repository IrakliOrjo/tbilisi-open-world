// Steps 1.5 and 2.5: download the ground and wall textures (CC0, from Poly Haven) at 1k.
// Usage: node pipeline/fetch-textures.ts
// Output: data/raw/textures/<name>/{color,normal}.jpg as downloaded, and made from them, packed for the graphics
// card (lib/pictures.ts), public/textures/<name>/{color,normal}.ktx2; with public/textures/textures.json, the average
// colour of each (a packed picture cannot be read in the page), and public/textures/credits.json
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { ROOT } from './lib/config.ts';
import { packPicture } from './lib/pictures.ts';

const UA = 'open-world-map-pipeline/0.1';
const API = 'https://api.polyhaven.com';
/** Poly Haven asset ids. The game's material list (src/game/materials.ts) refers to these names. */
const TEXTURES = ['clean_asphalt', 'concrete_pavers', 'rectangular_paving', 'park_dirt', 'sparse_grass', 'forest_floor', 'rough_concrete'];
/** Wall textures need only their colour. */
const COLOR_ONLY = ['painted_plaster_wall', 'grey_plaster', 'yellow_brick', 'white_sandstone_blocks_02'];
// Roughness maps are left out to keep the download small; materials use one roughness value each.
const MAPS: Record<string, string[]> = { color: ['Diffuse', 'diff'], normal: ['nor_gl'] };

const rawRoot = resolve(ROOT, 'data/raw/textures'), outRoot = resolve(ROOT, 'public/textures');
/** What Poly Haven says it has of a texture: map, size, file type. */
type Files = Record<string, Record<string, Record<string, { url: string; size: number }>>>;
/** The mean colour of each colour picture, red, green and blue as 0–255 sRGB. */
const averages: Record<string, number[]> = {};
const credits: Record<string, string> = {};
for (const id of [...TEXTURES, ...COLOR_ONLY]) {
  const dir = resolve(rawRoot, id), out = resolve(outRoot, id);
  mkdirSync(dir, { recursive: true });
  mkdirSync(out, { recursive: true });
  let files: Files | null = null;
  for (const [name, keys] of Object.entries(MAPS)) {
    if (name !== 'color' && COLOR_ONLY.includes(id)) continue;
    const file = resolve(dir, `${name}.jpg`);
    if (!existsSync(file)) {
      if (!files) {
        const res = await fetch(`${API}/files/${id}`, { headers: { 'User-Agent': UA } });
        if (!res.ok) throw new Error(`${id}: HTTP ${res.status}`);
        files = (await res.json()) as Files;
      }
      const have: Files = files, entry = keys.map((k) => have[k]?.['1k']?.jpg).find(Boolean);
      if (!entry) throw new Error(`${id}: no 1k jpg for ${name} (have ${Object.keys(have).join(', ')})`);
      const img = await fetch(entry.url, { headers: { 'User-Agent': UA } });
      if (!img.ok) throw new Error(`${entry.url}: HTTP ${img.status}`);
      writeFileSync(file, Buffer.from(await img.arrayBuffer()));
    }
    const picture = new Uint8Array(readFileSync(file));
    if (name === 'color') averages[id] = (await sharp(picture).stats()).channels.slice(0, 3).map((c) => Math.round(c.mean * 10) / 10);
    // (The game was given the JPEG itself once.)
    rmSync(resolve(out, `${name}.jpg`), { force: true });
    const packed = resolve(out, `${name}.ktx2`);
    if (existsSync(packed)) continue;
    writeFileSync(packed, await packPicture(picture, 1024, name === 'color', true));
    console.log(`${id}/${name}  ${(picture.length / 1024).toFixed(0)} KB, packed ${(readFileSync(packed).length / 1024).toFixed(0)} KB`);
  }
  credits[id] = `https://polyhaven.com/a/${id} (CC0)`;
}
writeFileSync(resolve(outRoot, 'textures.json'), JSON.stringify(averages));
writeFileSync(resolve(outRoot, 'credits.json'), JSON.stringify(credits, null, 2));
console.log(`Textures ready in ${outRoot}`);
