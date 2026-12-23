// Step 5.4: put a character model where the game looks for it.
// Usage: npm run add:character -- <model.glb|.fbx> [animation files…] [--name <id>] [--height <metres>] [--keep]
//   The first file is the model. Any further files are taken for animations only
//   (for example the walk, run and jump downloaded separately from Mixamo).
//   --name    folder name under public/characters (default: the model's file name)
//   --height  standing height in metres to scale the model to
//   --keep    do not make this the character the game starts with
// Output: public/characters/<id>/ with the files and a character.json
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { ROOT } from './lib/config.ts';
import { packFile } from './lib/pictures.ts';

const args = process.argv.slice(2);
const files: string[] = [];
const options: Record<string, string | true> = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--keep') options.keep = true;
  else if (args[i].startsWith('--')) options[args[i].slice(2)] = args[++i] ?? '';
  else files.push(args[i]);
}
if (files.length === 0) {
  console.error('Give the model file: npm run add:character -- path/to/model.glb [walk.fbx run.fbx …] [--name me] [--height 1.8]');
  process.exit(1);
}
for (const f of files) {
  if (!existsSync(f)) { console.error(`There is no file at ${f}`); process.exit(1); }
  if (!['.glb', '.gltf', '.fbx'].includes(extname(f).toLowerCase())) { console.error(`${f}: only .glb, .gltf and .fbx files can be used.`); process.exit(1); }
}
const [model, ...extra] = files;
const id = String(options.name ?? basename(model, extname(model))).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'character';
const dir = resolve(ROOT, 'public/characters', id);
mkdirSync(dir, { recursive: true });
for (const f of files) copyFileSync(f, resolve(dir, basename(f)));
// Its pictures packed, if shrink:character has not done it (lib/pictures.ts).
if (extname(model).toLowerCase() === '.glb') await packFile(resolve(dir, basename(model)), { colour: 2048, rest: 2048 });

// Settings already written by hand (bones, clip choices) are kept.
const configFile = resolve(dir, 'character.json');
const config: Record<string, unknown> = existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : { name: String(options.name ?? basename(model, extname(model))) };
config.model = basename(model);
if (extra.length) config.animationFiles = extra.map((f) => basename(f));
else delete config.animationFiles;
if (options.height) {
  const h = Number(options.height);
  if (!(h > 0.3 && h < 3)) { console.error('--height is in metres, for example 1.8'); process.exit(1); }
  config.height = h;
}
writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);

const listFile = resolve(ROOT, 'public/characters/characters.json');
if (!options.keep) writeFileSync(listFile, `${JSON.stringify({ use: id }, null, 2)}\n`);
if (extname(model).toLowerCase() === '.gltf') console.log('A .gltf file keeps its mesh data and pictures in separate files: copy those into the folder too.');
console.log(`Added "${id}" in ${dir}`);
console.log(`Check it:  http://localhost:5173/tools/character.html?character=${id}`);
console.log(options.keep ? `Play as it: http://localhost:5173/?character=${id}` : 'The game now starts with it. To go back to the stand-in, set "use" to "standin" in public/characters/characters.json.');
