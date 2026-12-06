// Step 5.1: download the stand-in character and its animations.
// The figure and the clips are Quaternius's Universal Animation Library (CC0).
// Of its 46 clips, the ones the game has a use for are kept (23 since step 8.1).
// Usage: node pipeline/fetch-character.ts [--force] [--list]   (--list only prints the library's clips)
// Output: public/characters/standin/{model.glb,character.json}
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import type { Accessor } from '@gltf-transform/core';
import { ROOT } from './lib/config.ts';

const UA = 'open-world-map-pipeline/0.1';
const PAGE = 'https://opengameart.org/content/universal-animation-library';
const ZIP = 'https://opengameart.org/sites/default/files/universal_animation_librarystandard.zip';
const ENTRY = /Godot\/.*\.glb$/;
/** State in the game → clip in the library. */
const KEEP = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop',
  jump: 'Jump_Start', fall: 'Jump_Loop', land: 'Jump_Land',
  enterCar: 'Sitting_Enter', exitCar: 'Sitting_Exit', drive: 'Driving_Loop',
  // Step 8.1: fighting. The three aiming clips are single poses, mixed by how high the pistol points.
  pistolIdle: 'Pistol_Idle_Loop', aim: 'Pistol_Aim_Neutral', aimUp: 'Pistol_Aim_Up', aimDown: 'Pistol_Aim_Down',
  shoot: 'Pistol_Shoot', reload: 'Pistol_Reload',
  guard: 'Punch_Enter', jab: 'Punch_Jab', cross: 'Punch_Cross',
  hitChest: 'Hit_Chest', hitHead: 'Hit_Head', die: 'Death01', crouch: 'Crouch_Idle_Loop',
};

/** Pulls one file out of a zip archive held in memory. */
function unzipOne(zip: Buffer, want: RegExp): { name: string; data: Buffer } {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip archive.');
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const method = zip.readUInt16LE(at + 10), packed = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28), extraLen = zip.readUInt16LE(at + 30), noteLen = zip.readUInt16LE(at + 32), local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLen);
    if (want.test(name)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(start, start + packed);
      if (method !== 0 && method !== 8) throw new Error(`${name}: packed in a way this script cannot read (method ${method}).`);
      return { name, data: method === 0 ? Buffer.from(body) : inflateRawSync(body) };
    }
    at += 46 + nameLen + extraLen + noteLen;
  }
  throw new Error(`No file matching ${want} in the archive.`);
}

const dir = resolve(ROOT, 'public/characters/standin');
const out = resolve(dir, 'model.glb');
const listOnly = process.argv.includes('--list');
if (existsSync(out) && !listOnly && !process.argv.includes('--force')) {
  console.log(`${out} is already there (use --force to download it again).`);
  process.exit(0);
}
mkdirSync(dir, { recursive: true });
console.log(`Downloading ${ZIP}`);
const res = await fetch(ZIP, { headers: { 'User-Agent': UA } });
if (!res.ok) throw new Error(`${ZIP}: HTTP ${res.status}`);
const entry = unzipOne(Buffer.from(await res.arrayBuffer()), ENTRY);

const io = new NodeIO();
const doc = await io.readBinary(new Uint8Array(entry.data));
const root = doc.getRoot();
const wanted = new Set<string>(Object.values(KEEP));
if (listOnly) {
  // Every clip in the library, with its length and whether the game keeps it.
  for (const a of root.listAnimations()) {
    let length = 0;
    for (const sampler of a.listSamplers()) length = Math.max(length, sampler.getInput()?.getMax([])[0] ?? 0);
    console.log(`${wanted.has(a.getName()) ? 'kept' : '    '}  ${a.getName().padEnd(28)} ${length.toFixed(2)} s`);
  }
  process.exit(0);
}
const dropIfUnused = (a: Accessor | null): void => { if (a && a.listParents().every((p) => p === root)) a.dispose(); };
let tracks = 0, still = 0;
for (const animation of root.listAnimations()) {
  const drop = !wanted.has(animation.getName());
  for (const channel of animation.listChannels()) {
    const sampler = channel.getSampler(), node = channel.getTargetNode(), path = channel.getTargetPath();
    const values = sampler?.getOutput();
    // Most tracks hold a bone where it already is (bones do not stretch or slide): they only add weight.
    let idle = false;
    if (!drop && values && node && path && path !== 'weights') {
      const rest = path === 'translation' ? node.getTranslation() : path === 'rotation' ? node.getRotation() : node.getScale();
      idle = true;
      const v: number[] = [];
      for (let i = 0; i < values.getCount() && idle; i++) {
        values.getElement(i, v);
        idle = rest.every((r, k) => Math.abs(r - v[k]) < 1e-5);
      }
    }
    if (drop || idle) {
      if (idle) still++;
      channel.dispose();
      if (sampler && sampler.listParents().every((p) => p === animation)) {
        const input = sampler.getInput(), output = sampler.getOutput();
        sampler.dispose();
        dropIfUnused(input);
        dropIfUnused(output);
      }
    } else tracks++;
  }
  if (drop) animation.dispose();
}
// The library's figure is bright orange with purple joints. Stood in a street it should not draw the eye.
const PAINT: Record<string, [number, number, number, number]> = { M_Main: [0.2, 0.23, 0.27, 1], M_Joints: [0.05, 0.055, 0.06, 1] };
for (const material of root.listMaterials()) {
  const paint = PAINT[material.getName()];
  if (paint) material.setBaseColorFactor(paint).setRoughnessFactor(0.7).setMetallicFactor(0);
}
const missing = [...wanted].filter((name) => !root.listAnimations().some((a) => a.getName() === name));
if (missing.length) throw new Error(`The library no longer has: ${missing.join(', ')}`);
const glb = await io.writeBinary(doc);
writeFileSync(out, glb);
writeFileSync(resolve(dir, 'character.json'), `${JSON.stringify({
  name: 'Stand-in',
  model: 'model.glb',
  height: 1.78,
  animations: KEEP,
  credit: `Universal Animation Library by Quaternius, CC0 1.0. ${PAGE}`,
}, null, 2)}\n`);
console.log(`${entry.name}\n→ ${out}  ${(glb.byteLength / 1e6).toFixed(2)} MB, ${root.listAnimations().length} clips, ${tracks} tracks kept, ${still} that never move dropped`);
