// Step 16.1: makes a character downloaded from Meshy small enough for the game. Meshy's file is about 40 MB because
// of its 4096-pixel pictures; here the colour picture is cut to 1024 pixels and the others to 512, all packed
// (lib/pictures.ts), which leaves 2 to 3 MB. The mesh, the skeleton and the clips are not touched.
// Usage: npm run shrink:character -- <downloaded.glb> <out.glb>
//   then: npm run add:character -- <out.glb> --name <id> --keep
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { statSync } from 'node:fs';
import { basename } from 'node:path';
import { packModel } from './lib/pictures.ts';

const [input, output] = process.argv.slice(2);
if (!input || !output) { console.error('Usage: npm run shrink:character -- <downloaded.glb> <out.glb>'); process.exit(1); }
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
await packModel(doc, { colour: 1024, rest: 512 });
await io.write(output, doc);
let triangles = 0;
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) triangles += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3;
console.log(`${basename(output)}: ${(statSync(input).size / 1e6).toFixed(0)} MB → ${(statSync(output).size / 1e6).toFixed(1)} MB, ${Math.round(triangles).toLocaleString('en')} triangles, ${root.listSkins()[0]?.listJoints().length ?? 0} bones, clips: ${root.listAnimations().map((x) => x.getName()).join(', ') || 'none'}`);
