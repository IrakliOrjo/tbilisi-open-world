// Step 16.1: makes a character downloaded from Meshy small enough for the game. Meshy's file is about 40 MB because
// of its 4096-pixel pictures; here the colour picture is cut to 1024 pixels and the others to 512, all as JPEG
// (resized by macOS's own `sips`), which leaves 2 to 3 MB. The mesh, the skeleton and the clips are not touched.
// Usage: npm run shrink:character -- <downloaded.glb> <out.glb>
//   then: npm run add:character -- <out.glb> --name <id> --keep
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const [input, output] = process.argv.slice(2);
if (!input || !output) { console.error('Usage: npm run shrink:character -- <downloaded.glb> <out.glb>'); process.exit(1); }
const scratch = mkdtempSync(join(tmpdir(), 'shrink-'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
const colour = new Set(root.listMaterials().flatMap((m) => [m.getBaseColorTexture(), m.getEmissiveTexture()]));
let n = 0;
for (const t of root.listTextures()) {
  const picture = t.getImage();
  if (!picture) continue;
  const a = join(scratch, `in${n}${t.getMimeType() === 'image/jpeg' ? '.jpg' : '.png'}`), b = join(scratch, `out${n++}.jpg`);
  writeFileSync(a, picture);
  execFileSync('sips', ['-Z', colour.has(t) ? '1024' : '512', '-s', 'format', 'jpeg', '-s', 'formatOptions', '85', a, '--out', b], { stdio: 'ignore' });
  t.setImage(new Uint8Array(readFileSync(b))).setMimeType('image/jpeg').setURI('');
}
await io.write(output, doc);
rmSync(scratch, { recursive: true, force: true });
let triangles = 0;
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) triangles += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3;
console.log(`${basename(output)}: ${(statSync(input).size / 1e6).toFixed(0)} MB → ${(statSync(output).size / 1e6).toFixed(1)} MB, ${Math.round(triangles).toLocaleString('en')} triangles, ${root.listSkins()[0]?.listJoints().length ?? 0} bones, clips: ${root.listAnimations().map((x) => x.getName()).join(', ') || 'none'}`);
