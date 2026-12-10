// Gestures: put downloaded Meshy actions into the one set every character shares.
// Usage: npm run add:gestures -- <folder or file.glb> [more …] [--replace] [--credit "<text>"]
//   Each file is one action, downloaded from Meshy as a whole model with its skeleton (about 46 MB).
//   Only the skeleton and the movement are kept: the body and its pictures are thrown away, the
//   movement is kept at 30 frames a second, and all the actions go into one file. An action that is
//   already in the set is left alone (so the same folder can be given again after new downloads),
//   unless --replace is given.
//   The name of an action comes from its file: "tako_Talk_with_Hands_Open_313.glb" → "talk-with-hands-open".
// Output: public/gestures/gestures.glb (the skeleton and every action) and public/gestures/gestures.json
//   (the list: name, length, and whether it goes round and round or plays once; "loop" may be changed by hand).
//
// Every file must be of the same rigged model: the game fits the actions to each character from this
// one skeleton (src/game/figure/retarget.ts), so the characters themselves need no files of their own.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import type { Document, Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ROOT } from './lib/config.ts';

const FPS = 30;
// (--out <folder under public> makes a set of its own: a walk for one character, say, in public/walks/<name>.)
const outAt = process.argv.indexOf('--out');
const OUT = join(ROOT, 'public', outAt > 0 ? process.argv[outAt + 1] : 'gestures');
const SET = join(OUT, 'gestures.glb'), LIST = join(OUT, 'gestures.json');

interface Entry { id: string; name: string; seconds: number; loop: boolean; from: string }
interface List { credit?: string; gestures: Entry[] }

const args = process.argv.slice(2);
const given: string[] = [];
let replace = false, credit: string | undefined;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--replace') replace = true;
  else if (args[i] === '--credit') credit = args[++i];
  else if (args[i] === '--out') i++;
  else given.push(args[i]);
}
const files: string[] = [];
for (const g of given) {
  if (!existsSync(g)) { console.error(`There is nothing at ${g}`); process.exit(1); }
  if (statSync(g).isDirectory()) files.push(...readdirSync(g).filter((f) => extname(f).toLowerCase() === '.glb').sort().map((f) => join(g, f)));
  else if (extname(g).toLowerCase() === '.glb') files.push(g);
  else { console.error(`${g}: only .glb files can be used.`); process.exit(1); }
}
if (files.length === 0) { console.error('Give the folder of downloaded actions: npm run add:gestures -- ~/Downloads/meshy-motions'); process.exit(1); }

/** "tako_TEXT_Point_At_Person_v2.glb" → ["point-at-person-v2", "Point At Person v2"]. */
function nameOf(file: string): [string, string] {
  const words = basename(file, extname(file)).replace(/^[a-z0-9]+_(?=[A-Z])/, '').replace(/^TEXT_/, '').replace(/_\d+$/, '').replace(/_/g, ' ').trim();
  return [words.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), words];
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const jointsOf = (doc: Document): Node[] => doc.getRoot().listSkins()[0]?.listJoints() ?? [];
/** Throws away whatever nothing uses any more. */
function sweep(doc: Document): void {
  const root = doc.getRoot();
  for (let again = true; again; ) {
    again = false;
    for (const p of [...root.listMaterials(), ...root.listTextures(), ...root.listAccessors()]) {
      if (p.listParents().every((x) => x === root)) { p.dispose(); again = true; }
    }
  }
}

// ---- the set so far, or a new one made from the first file: its skeleton, and a single triangle for a body
let list: List = { gestures: [] };
let doc: Document;
if (existsSync(SET) && existsSync(LIST)) {
  doc = await io.read(SET);
  list = JSON.parse(readFileSync(LIST, 'utf8')) as List;
} else {
  doc = await io.read(files[0]);
  const root = doc.getRoot();
  if (root.listSkins().length === 0) { console.error(`${files[0]} has no skeleton.`); process.exit(1); }
  for (const a of root.listAnimations()) a.dispose();
  const buffer = root.listBuffers()[0];
  // The body is replaced by one triangle as tall and as wide as it was, so the game can still measure the figure.
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION');
    if (!pos) continue;
    const a = pos.getMin([]), b = pos.getMax([]);
    lo = lo.map((v, i) => Math.min(v, a[i])); hi = hi.map((v, i) => Math.max(v, b[i]));
  }
  const meshes = root.listMeshes();
  for (const m of meshes) for (const p of m.listPrimitives()) p.dispose();
  for (const m of meshes.slice(1)) m.dispose();
  const mid = (lo[2] + hi[2]) / 2;
  meshes[0].addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setBuffer(buffer).setType('VEC3').setArray(new Float32Array([lo[0], lo[1], mid, hi[0], lo[1], mid, (lo[0] + hi[0]) / 2, hi[1], mid])))
    .setAttribute('JOINTS_0', doc.createAccessor().setBuffer(buffer).setType('VEC4').setArray(new Uint8Array(12)))
    .setAttribute('WEIGHTS_0', doc.createAccessor().setBuffer(buffer).setType('VEC4').setArray(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]))));
  sweep(doc);
}
if (credit) list.credit = credit;
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const bones = new Map(jointsOf(doc).map((j) => [j.getName(), j]));
const hipsName = [...bones.keys()].find((n) => /hips/i.test(n)) ?? [...bones.keys()][0];

const nlerp = (a: ArrayLike<number>, i: number, j: number, k: number, out: number[]): void => {
  let dot = 0;
  for (let c = 0; c < 4; c++) dot += a[i * 4 + c] * a[j * 4 + c];
  const s = dot < 0 ? -1 : 1;
  let len = 0;
  const v = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) { v[c] = a[i * 4 + c] * (1 - k) + a[j * 4 + c] * k * s; len += v[c] * v[c]; }
  len = Math.sqrt(len) || 1;
  out.push(v[0] / len, v[1] / len, v[2] / len, v[3] / len);
};

let added = 0, skipped = 0;
for (const file of files) {
  const [id, name] = nameOf(file);
  const at = list.gestures.findIndex((g) => g.id === id);
  if (at >= 0 && !replace) { skipped++; continue; }
  const other = await io.read(file);
  // The same rigged model? Same bones, standing the same way.
  const theirs = jointsOf(other);
  let off = theirs.length === bones.size ? 0 : Infinity;
  for (const j of theirs) {
    const mine = bones.get(j.getName());
    if (!mine) { off = Infinity; break; }
    const a = [...mine.getTranslation(), ...mine.getRotation()], b = [...j.getTranslation(), ...j.getRotation()];
    for (let i = 0; i < 7; i++) off = Math.max(off, Math.abs(a[i] - b[i]));
  }
  if (off > 1e-3) { console.log(`${basename(file)}: left out. It is of another rigged model than the set's (${theirs.length} bones against ${bones.size}); the set takes one model's actions only.`); continue; }
  const anim = other.getRoot().listAnimations()[0];
  if (!anim) { console.log(`${basename(file)}: left out. It has no animation.`); continue; }

  let seconds = 0;
  for (const c of anim.listChannels()) seconds = Math.max(seconds, c.getSampler()!.getInput()!.getMax([])[0]);
  const frames = Math.max(1, Math.round(seconds * FPS));
  const times = new Float32Array(frames + 1).map((_, k) => Math.min(seconds, k / FPS));
  const timeAcc = doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(times);
  if (at >= 0) root.listAnimations().find((a) => a.getName() === id)?.dispose();
  const copy = doc.createAnimation(id);
  let turn = 0, drift = 0, moved = 0;
  for (const c of anim.listChannels()) {
    const bone = bones.get(c.getTargetNode()?.getName() ?? ''), s = c.getSampler()!, path = c.getTargetPath();
    if (!bone || (path !== 'rotation' && path !== 'translation')) continue;
    const t = s.getInput()!.getArray()!, v = s.getOutput()!.getArray()!, size = path === 'rotation' ? 4 : 3;
    if (path === 'translation' && bone.getName() !== hipsName) {
      // Only the hips travel; the other bones keep their length. (Said aloud if a file disagrees.)
      for (let k = 0; k < t.length; k++) for (let i = 0; i < 3; i++) moved = Math.max(moved, Math.abs(v[k * 3 + i] - v[i]));
      continue;
    }
    const out: number[] = [];
    let k = 0;
    for (const time of times) {
      while (k < t.length - 2 && t[k + 1] < time) k++;
      const j = Math.min(k + 1, t.length - 1), span = t[j] - t[k], f = span > 0 ? Math.min(1, Math.max(0, (time - t[k]) / span)) : 0;
      if (size === 4) nlerp(v, k, j, f, out);
      else for (let i = 0; i < 3; i++) out.push(v[k * 3 + i] * (1 - f) + v[j * 3 + i] * f);
    }
    // Does it end as it began? Then it can go round and round.
    const n = out.length - size;
    if (size === 4) { let dot = 0; for (let i = 0; i < 4; i++) dot += out[i] * out[n + i]; turn = Math.max(turn, 2 * Math.acos(Math.min(1, Math.abs(dot)))); }
    else drift = Math.hypot(out[0] - out[n], out[1] - out[n + 1], out[2] - out[n + 2]);
    const sampler = doc.createAnimationSampler().setInput(timeAcc).setOutput(doc.createAccessor().setBuffer(buffer).setType(size === 4 ? 'VEC4' : 'VEC3').setArray(new Float32Array(out))).setInterpolation('LINEAR');
    copy.addSampler(sampler);
    copy.addChannel(doc.createAnimationChannel().setTargetNode(bone).setTargetPath(path).setSampler(sampler));
  }
  if (moved > 0.002) console.log(`${basename(file)}: bones other than the hips change length by up to ${(moved * 100).toFixed(1)} cm; that part is not kept.`);
  const entry: Entry = { id, name, seconds: +seconds.toFixed(2), loop: turn < 0.21 && drift < 0.05, from: basename(file) };
  if (at >= 0) list.gestures[at] = { ...entry, loop: list.gestures[at].loop };
  else list.gestures.push(entry);
  added++;
  console.log(`${id.padEnd(34)} ${seconds.toFixed(2).padStart(6)} s  ${entry.loop ? 'goes round' : 'plays once'}  (ends ${(turn * 57.3).toFixed(0)}° and ${(drift * 100).toFixed(0)} cm from where it began)`);
}

sweep(doc);
mkdirSync(OUT, { recursive: true });
list.gestures.sort((a, b) => a.id.localeCompare(b.id));
await io.write(SET, doc);
writeFileSync(LIST, JSON.stringify(list, null, 2) + '\n');
console.log(`${added} added, ${skipped} already there. The set has ${list.gestures.length} actions, ${(statSync(SET).size / 1e6).toFixed(1)} MB: ${SET}`);
