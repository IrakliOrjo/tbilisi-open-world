// Packs the pictures inside model files that still carry JPEG or PNG ones (see lib/pictures.ts), in place. The steps
// that add a car, a person or an animal do this themselves; this is for files made before they did, or by hand.
// Usage: npm run pack:pictures -- <model.glb> [<model.glb> …] [--colour 2048] [--rest 1024]
//   --colour, --rest: the most points a side for the colour pictures, and for the others (bumps, shine)
import { statSync } from 'node:fs';
import { packFile } from './lib/pictures.ts';

const files: string[] = [], most = { colour: 2048, rest: 1024 };
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--colour') most.colour = Number(args[++i]);
  else if (args[i] === '--rest') most.rest = Number(args[++i]);
  else files.push(args[i]);
}
if (!files.length || !(most.colour >= 4) || !(most.rest >= 4)) { console.error('Usage: npm run pack:pictures -- <model.glb> [<model.glb> …] [--colour 2048] [--rest 1024]'); process.exit(1); }
for (const file of files) {
  const before = statSync(file).size, n = await packFile(file, most);
  console.log(`${file}: ${n ? `${n} pictures packed, ${(before / 1e6).toFixed(2)} → ${(statSync(file).size / 1e6).toFixed(2)} MB` : 'nothing to pack'}`);
}
