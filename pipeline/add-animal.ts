// Pets: put a dog or cat model where the game looks for it.
// Usage: npm run add:animal -- <model.glb> [more.glb …] --kind dog|cat [--name <id>] [--length <metres>] [--credit "<text>"]
//   The model must be a .glb with its skeleton (Meshy: Animate → Rigging → Quadruped). Its animations, and
//   those of any further files of the same rigged model (Meshy gives each animation as its own download),
//   are kept together: walk, run, idle and whatever else there is.
//   --kind    dog or cat
//   --name    folder name under public/animals (default: the model's file name)
//   --length  nose to tail tip, metres, before each animal's own size is applied (default 1.0 for a dog, 0.75 for a cat)
//   --credit  who made it and under what licence, kept in animal.json
// Output: public/animals/<id>/{model.glb,animal.json}, and the animal listed in public/animals/animals.json.
//
// The files Meshy gives are large (a 4096-pixel colour picture, a 4096-pixel bump picture and a shine
// picture: 38 MB for one beagle). An animal on the sidewalk is a few hundred pixels tall at most, so only
// the colour is kept, at 1024 pixels, as a JPEG. The resizing is done by macOS's own `sips`.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import type { Accessor, AnimationSampler } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ROOT } from './lib/config.ts';

const PICTURE = 1024;
const args = process.argv.slice(2);
const files: string[] = [];
const options: Record<string, string> = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) options[args[i].slice(2)] = args[++i] ?? '';
  else files.push(args[i]);
}
const [model, ...extra] = files;
const kind = options.kind;
if (!model || (kind !== 'dog' && kind !== 'cat')) {
  console.error('Give the model and what it is: npm run add:animal -- path/to/model.glb --kind dog [--name beagle] [--length 1.0]');
  process.exit(1);
}
for (const f of files) {
  if (!existsSync(f)) { console.error(`There is no file at ${f}`); process.exit(1); }
  if (extname(f).toLowerCase() !== '.glb') { console.error(`${f}: only a .glb file can be used (it keeps the pictures and the animations in the one file).`); process.exit(1); }
}
const length = Number(options.length ?? (kind === 'dog' ? 1.0 : 0.75));
if (!(length > 0.2 && length < 3)) { console.error('--length is in metres, nose to tail tip, for example 1.0'); process.exit(1); }
const id = String(options.name ?? basename(model, extname(model))).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || kind;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(model);
const root = doc.getRoot();
if (root.listSkins().length === 0) { console.error(`${model} has no skeleton: rig it first (Meshy: Animate → Rigging → Quadruped).`); process.exit(1); }

// ---- the animations of the other files, moved onto this model's bones (found by name)
const bones = new Map(root.listNodes().map((n) => [n.getName(), n]));
for (const f of extra) {
  const other = (await io.read(f)).getRoot();
  for (const a of other.listAnimations()) {
    if (root.listAnimations().some((b) => b.getName() === a.getName())) { console.log(`${f}: "${a.getName()}" is already there; left out.`); continue; }
    const copy = doc.createAnimation(a.getName());
    const samplers = new Map<AnimationSampler, AnimationSampler>();
    const accessor = (x: Accessor): Accessor => doc.createAccessor().setBuffer(root.listBuffers()[0]).setType(x.getType()).setArray(x.getArray()!.slice()).setNormalized(x.getNormalized());
    let missing = 0;
    for (const c of a.listChannels()) {
      const target = bones.get(c.getTargetNode()?.getName() ?? '');
      const s = c.getSampler();
      if (!target || !s) { missing++; continue; }
      let mine = samplers.get(s);
      if (!mine) {
        mine = doc.createAnimationSampler().setInput(accessor(s.getInput()!)).setOutput(accessor(s.getOutput()!)).setInterpolation(s.getInterpolation());
        samplers.set(s, mine);
        copy.addSampler(mine);
      }
      copy.addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(c.getTargetPath()!).setSampler(mine));
    }
    if (missing) console.log(`${f}: ${missing} parts of "${a.getName()}" move bones this model does not have; left out.`);
  }
}
const clips = root.listAnimations().map((a) => a.getName());
if (clips.length === 0) { console.error(`${model} has no animations: add at least a walk or an idle in Meshy.`); process.exit(1); }

// ---- only the colour picture, smaller
const scratch = mkdtempSync(join(tmpdir(), 'animal-'));
try {
  const done = new Set<unknown>();
  for (const material of root.listMaterials()) {
    const color = material.getBaseColorTexture();
    if (color && !done.has(color)) {
      done.add(color);
      const input = join(scratch, `in${done.size}${color.getMimeType() === 'image/jpeg' ? '.jpg' : '.png'}`), output = join(scratch, `out${done.size}.jpg`);
      writeFileSync(input, color.getImage()!);
      execFileSync('sips', ['-Z', String(PICTURE), '-s', 'format', 'jpeg', '-s', 'formatOptions', '85', input, '--out', output], { stdio: 'ignore' });
      color.setImage(new Uint8Array(readFileSync(output))).setMimeType('image/jpeg').setURI('');
    }
    material.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
    material.setMetallicFactor(0).setRoughnessFactor(0.9);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
for (const t of root.listTextures()) if (t.listParents().every((p) => p === root)) t.dispose();
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  const tangent = p.getAttribute('TANGENT');
  if (tangent) { p.setAttribute('TANGENT', null); if (tangent.listParents().every((x) => x === root)) tangent.dispose(); }
}

const dir = resolve(ROOT, 'public/animals', id);
mkdirSync(dir, { recursive: true });
const bytes = await io.writeBinary(doc);
writeFileSync(resolve(dir, 'model.glb'), bytes);
const config = { name: String(options.name ?? basename(model, extname(model))), kind, model: 'model.glb', length, clips, credit: options.credit ?? '' };
writeFileSync(resolve(dir, 'animal.json'), `${JSON.stringify(config, null, 2)}\n`);

const listFile = resolve(ROOT, 'public/animals/animals.json');
const list: Record<string, string[]> = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : {};
list[kind] = [...new Set([...(list[kind] ?? []), id])];
writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`);
console.log(`Added the ${kind} "${id}" in ${dir}: ${(bytes.byteLength / 1e6).toFixed(1)} MB (was ${(readFileSync(model).byteLength / 1e6).toFixed(1)} MB), clips ${clips.join(', ')}.`);
console.log(`Look at it: http://localhost:5173/tools/animal.html?animal=${id}`);
