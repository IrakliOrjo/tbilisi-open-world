// Phase S, step S.2: put recordings into the game as sounds.
//
// Usage:
//   npm run add:sound -- <name> <file or folder> [more …] --source "<where it came from>" --licence "<licence>"
//       [--loop] [--try] [--replace] [--level <dB>] [--split] [--max <seconds>]
//   npm run add:sound -- --pick <name> <letter> [more letters]   (those candidates become the sound's takes)
//   npm run add:sound -- --drop <name>               (takes the recordings away: the sound made in code is heard again)
//   npm run add:sound -- --list
//
// <name> is a sound of src/game/sounds.ts (the game asks for sounds by name only). Each file given
// becomes one take of it; the game picks a take at random each time it plays. With --try they become
// candidates instead (A, B, C …), heard only on the listening page (/tools/sounds.html), until one is
// picked with --pick. --replace takes away the sound's earlier takes first.
//
// What is done to each file (any format ffmpeg reads: a phone's .m4a, .wav, .mp3, .flac, .ogg …):
//   made mono at 48 kHz; for a sound played once, the quiet before and after it is cut off (below
//   −50 dB), with a 2 ms fade in and a 10 ms fade out so it does not click; its loudest point is set
//   to −1 dB (or --level). With --loop, nothing is cut: the end is blended over 0.5 s into the start
//   (less for a short loop) so that it goes round without a seam, and it is levelled by its average
//   loudness (−20 dB) rather than its loudest point. Saved as AAC in .m4a, 96 kbit/s, which Chrome and
//   Safari both read, and which Chrome decodes to the sample (checked 9 Dec).
//
// --split cuts a file holding several sounds one after another (a recording of three shots) into one take
// each: a new one begins where the sound leaps up to within 12 dB of the loudest point after half a second
// below −30 dB. --max cuts each take to at most so many seconds, fading out over its last quarter.
//
// Output: public/sounds/<name>/<n>.m4a (or candidates/<name>/<letter>.m4a) and public/sounds/sounds.json,
// which says for each sound its takes, its candidates, and where each came from and under what licence.
// The originals are copied to data/raw/sounds/<name>/ (not kept in git), so a sound can be made again.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import { ROOT } from './lib/config.ts';

const RATE = 48000;
const OUT = join(ROOT, 'public', 'sounds');
const LIST = join(OUT, 'sounds.json');
const RAW = join(ROOT, 'data', 'raw', 'sounds');
const AUDIO = new Set(['.wav', '.aif', '.aiff', '.flac', '.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.webm', '.caf', '.mp4', '.mov']);

export interface Take {
  file: string;
  /** Its length in samples at 48 kHz. */
  samples: number;
  /** Samples in the file before it begins (LEAD): the game plays only [lead, lead + samples). */
  lead: number;
  source: string;
  licence: string;
  /** The file it was made from. */
  from: string;
  /** Candidates only: its letter. */
  letter?: string;
}
export interface Entry { loop?: boolean; takes: Take[]; candidates: Take[] }
export interface SoundList { sounds: Record<string, Entry> }

const readList = (): SoundList => (existsSync(LIST) ? (JSON.parse(readFileSync(LIST, 'utf8')) as SoundList) : { sounds: {} });
const writeList = (l: SoundList): void => {
  mkdirSync(OUT, { recursive: true });
  const sorted: SoundList = { sounds: Object.fromEntries(Object.entries(l.sounds).sort(([a], [b]) => a.localeCompare(b))) };
  writeFileSync(LIST, JSON.stringify(sorted, null, 2) + '\n');
};

/** The names the game knows (read from sounds.ts, so a typing slip is caught here and not in the game). */
function knownNames(): Set<string> {
  const src = readFileSync(join(ROOT, 'src', 'game', 'sounds.ts'), 'utf8');
  const body = src.slice(src.indexOf('export const SOUNDS'));
  return new Set([...body.matchAll(/^\s+'([a-z0-9-]+)':\s*\{/gm)].map((m) => m[1]));
}

const fail = (why: string): never => { console.error(why); process.exit(1); };

/** Reads any audio file as mono 32-bit samples at 48 kHz. */
function decode(file: string): Float32Array {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) fail(`ffmpeg could not read ${file}: ${r.stderr.toString().trim()}`);
  const b = r.stdout as Buffer;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

/**
 * Samples added at each end of a file. AAC decodes its first few milliseconds poorly, and Chrome drops up
 * to 32 samples from the end (both measured 9 Dec), so each sound is stored with this much to spare on
 * either side and the game cuts out the middle. For a sound played once the spare is silence; for a loop
 * it is the loop's own end before it and its start after it, so the middle cut goes round seamlessly.
 */
const LEAD = 2048;

/** The sound with LEAD samples to spare at each end, as stored. */
function padded(d: Float32Array, isLoop: boolean): Float32Array {
  const out = new Float32Array(d.length + 2 * LEAD);
  out.set(d, LEAD);
  if (isLoop) for (let i = 0; i < LEAD; i++) {
    out[i] = d[(d.length - LEAD + i + d.length * LEAD) % d.length];
    out[LEAD + d.length + i] = d[i % d.length];
  }
  return out;
}

/** Writes samples as AAC in .m4a, with ffmpeg's own encoder. */
function encode(data: Float32Array, file: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', file], { input: Buffer.from(data.buffer, data.byteOffset, data.byteLength) });
  if (r.status !== 0) fail(`ffmpeg could not write ${file}: ${r.stderr.toString().trim()}`);
}

const db = (v: number): number => 20 * Math.log10(Math.max(v, 1e-9));
const peakOf = (d: Float32Array): number => { let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); return p; };
const rmsOf = (d: Float32Array): number => { let s = 0; for (const v of d) s += v * v; return Math.sqrt(s / Math.max(1, d.length)); };

/** A sound played once: the silence round it cut off, short fades at the ends, the loudest point at `level` dB. */
function oneShot(d: Float32Array, level: number): Float32Array {
  // Quiet means 50 dB below the loudest point of the recording.
  const threshold = 10 ** (-50 / 20) * Math.max(peakOf(d), 1e-9);
  let a = 0, b = d.length - 1;
  while (a < b && Math.abs(d[a]) < threshold) a++;
  while (b > a && Math.abs(d[b]) < threshold) b--;
  // A little room after the last audible sample, for the tail to die away.
  const out = d.slice(Math.max(0, a - Math.round(0.002 * RATE)), Math.min(d.length, b + Math.round(0.03 * RATE)));
  const fadeIn = Math.min(out.length, Math.round(0.002 * RATE)), fadeOut = Math.min(out.length, Math.round(0.01 * RATE));
  for (let i = 0; i < fadeIn; i++) out[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) out[out.length - 1 - i] *= i / fadeOut;
  const k = 10 ** (level / 20) / Math.max(peakOf(out), 1e-9);
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

/** A loop: its end blended into its start so it goes round without a seam, levelled by average loudness. */
function loop(d: Float32Array, level: number): Float32Array {
  const blend = Math.min(Math.round(0.5 * RATE), Math.floor(d.length / 4));
  if (blend < 32) fail('Too short to loop.');
  const n = d.length - blend, out = d.slice(0, n);
  // Equal-power: the start fades in while the end (which comes just before it, going round) fades out.
  for (let i = 0; i < blend; i++) {
    const t = (i + 0.5) / blend;
    out[i] = d[i] * Math.sin((t * Math.PI) / 2) + d[n + i] * Math.cos((t * Math.PI) / 2);
  }
  let k = 10 ** (level / 20) / Math.max(rmsOf(out), 1e-9);
  // Never over −1 dB at the loudest point.
  k = Math.min(k, 10 ** (-1 / 20) / Math.max(peakOf(out), 1e-9));
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

const args = process.argv.slice(2);
const list = readList();

if (args[0] === '--list') {
  for (const [name, e] of Object.entries(list.sounds)) {
    console.log(`${name}${e.loop ? ' (loop)' : ''}: ${e.takes.length} take(s)${e.candidates.length ? `, candidates ${e.candidates.map((c) => c.letter).join(' ')}` : ''}`);
    for (const t of [...e.takes, ...e.candidates]) console.log(`   ${t.letter ?? '·'} ${(t.samples / RATE).toFixed(2)} s  ${t.source} (${t.licence})  from ${t.from}`);
  }
  process.exit(0);
}

if (args[0] === '--pick') {
  const [, name, ...letters] = args;
  const e = list.sounds[name] ?? fail(`No sound "${name}" in ${relative(ROOT, LIST)}.`);
  if (!letters.length) fail('Say which candidates: --pick <name> A [B …].');
  const chosen = letters.map((l) => e.candidates.find((x) => x.letter === l.toUpperCase()) ?? fail(`"${name}" has no candidate ${l}. It has: ${e.candidates.map((x) => x.letter).join(' ') || 'none'}.`));
  for (const t of e.takes) rmSync(join(OUT, t.file), { force: true });
  rmSync(join(OUT, name), { recursive: true, force: true });
  mkdirSync(join(OUT, name), { recursive: true });
  e.takes = chosen.map((c, i) => {
    const file = `${name}/${i + 1}${extname(c.file)}`;
    copyFileSync(join(OUT, c.file), join(OUT, file));
    const { letter: _letter, ...rest } = c;
    return { ...rest, file };
  });
  for (const x of e.candidates) rmSync(join(OUT, x.file), { force: true });
  rmSync(join(OUT, 'candidates', name), { recursive: true, force: true });
  e.candidates = [];
  writeList(list);
  console.log(`"${name}" is now candidate${chosen.length > 1 ? 's' : ''} ${chosen.map((c) => c.letter).join(' ')} (${[...new Set(chosen.map((c) => c.source))].join('; ')}). The other candidates are gone.`);
  process.exit(0);
}

if (args[0] === '--drop') {
  const name = args[1];
  if (!list.sounds[name]) fail(`No sound "${name}" in ${relative(ROOT, LIST)}.`);
  rmSync(join(OUT, name), { recursive: true, force: true });
  rmSync(join(OUT, 'candidates', name), { recursive: true, force: true });
  delete list.sounds[name];
  writeList(list);
  console.log(`"${name}" has no recordings now.`);
  process.exit(0);
}

// Adding.
const given: string[] = [];
let source = '', licence = '', asLoop = false, tryOut = false, replace = false, level: number | null = null, split = false, max = 0;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--source') source = args[++i] ?? '';
  else if (a === '--licence' || a === '--license') licence = args[++i] ?? '';
  else if (a === '--loop') asLoop = true;
  else if (a === '--try') tryOut = true;
  else if (a === '--replace') replace = true;
  else if (a === '--level') level = Number(args[++i]);
  else if (a === '--split') split = true;
  else if (a === '--max') max = Number(args[++i]);
  else given.push(a);
}
const [name, ...paths] = given;
if (!name || !paths.length) fail('Usage: npm run add:sound -- <name> <file or folder> [more] --source "<where from>" --licence "<licence>" [--loop] [--try] [--replace] [--level <dB>]');
const known = knownNames();
if (!known.has(name)) fail(`"${name}" is not a sound of the game. Known: ${[...known].join(', ')}.\nAdd it to src/game/sounds.ts first.`);
if (!source) fail('Say where the recording came from: --source "own recording, Chavchavadze Ave" or "Kenney Impact Sounds".');
if (!licence) fail('Say its licence: --licence "own recording", "CC0", "CC BY 4.0 (name)", …');
if (level !== null && !Number.isFinite(level)) fail('--level takes a number of dB, such as -3.');

const files: string[] = [];
for (const p of paths) {
  if (!existsSync(p)) fail(`There is nothing at ${p}`);
  if (statSync(p).isDirectory()) files.push(...readdirSync(p).filter((f) => AUDIO.has(extname(f).toLowerCase())).sort().map((f) => join(p, f)));
  else files.push(p);
}
if (!files.length) fail('No sound files found there.');

const e: Entry = list.sounds[name] ?? { takes: [], candidates: [] };
list.sounds[name] = e;
if (asLoop) e.loop = true;
if (replace) {
  for (const t of tryOut ? e.candidates : e.takes) rmSync(join(OUT, t.file), { force: true });
  if (tryOut) e.candidates = []; else e.takes = [];
}
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** Where each sound of a recording of several begins (see --split), as sample positions. */
function onsets(d: Float32Array): number[] {
  const win = Math.round(0.01 * RATE), lv: number[] = [];
  for (let i = 0; i < d.length; i += win) { let p = 0; for (let j = i; j < Math.min(d.length, i + win); j++) p = Math.max(p, Math.abs(d[j])); lv.push(p); }
  const peak = Math.max(...lv), loud = peak * 10 ** (-12 / 20), quiet = peak * 10 ** (-30 / 20), gap = Math.round(0.5 / 0.01);
  const out: number[] = [];
  let quietFor = gap;
  for (let i = 0; i < lv.length; i++) {
    if (lv[i] >= loud && quietFor >= gap) out.push(i * win);
    quietFor = lv[i] < quiet ? quietFor + 1 : 0;
  }
  return out;
}

/** Cuts a take to `seconds`, fading out over its last quarter. */
function shorten(d: Float32Array, seconds: number): Float32Array {
  const n = Math.round(seconds * RATE);
  if (d.length <= n) return d;
  const out = d.slice(0, n), fade = Math.round(n / 4);
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= (i / fade) ** 2;
  return out;
}

if (max && !(max > 0)) fail('--max takes a number of seconds, such as 2.');
for (const f of files) {
  const raw = decode(f);
  if (raw.length < RATE * 0.005) fail(`${f} is empty or shorter than 5 ms.`);
  const starts = split ? onsets(raw) : [0];
  if (split) console.log(`${basename(f)}: ${starts.length} sound(s), at ${starts.map((s) => (s / RATE).toFixed(2)).join(', ')} s`);
  starts.forEach((at, k) => {
  const piece = split ? raw.slice(Math.max(0, at - Math.round(0.02 * RATE)), k + 1 < starts.length ? starts[k + 1] - Math.round(0.05 * RATE) : raw.length) : raw;
  let made = e.loop ? loop(piece, level ?? -20) : oneShot(piece, level ?? -1);
  if (max) made = shorten(made, max);
  let file: string, letter: string | undefined;
  if (tryOut) {
    letter = LETTERS[e.candidates.length] ?? fail('Too many candidates: pick one first.');
    file = `candidates/${name}/${letter}.m4a`;
  } else {
    let n = 1;
    while (e.takes.some((t) => t.file === `${name}/${n}.m4a`)) n++;
    file = `${name}/${n}.m4a`;
  }
  encode(padded(made, !!e.loop), join(OUT, file));
  const keep = join(RAW, name);
  mkdirSync(keep, { recursive: true });
  copyFileSync(f, join(keep, basename(f)));
  const take: Take = { file, samples: made.length, lead: LEAD, source, licence, from: basename(f) + (starts.length > 1 ? ` #${k + 1}` : ''), ...(letter ? { letter } : {}) };
  (tryOut ? e.candidates : e.takes).push(take);
  console.log(`${letter ? `candidate ${letter}` : 'take'} ${file}: ${(made.length / RATE).toFixed(2)} s (of ${(piece.length / RATE).toFixed(2)} s), peak ${db(peakOf(made)).toFixed(1)} dB, average ${db(rmsOf(made)).toFixed(1)} dB`);
  });
}
writeList(list);
console.log(`"${name}": ${e.takes.length} take(s), ${e.candidates.length} candidate(s). Listen at /tools/sounds.html${tryOut ? `, then: npm run add:sound -- --pick ${name} <letter>` : ''}.`);
