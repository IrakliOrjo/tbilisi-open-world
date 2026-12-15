// Spoken lines: a scene's dialogue, recorded in one take (ElevenLabs' Text to Dialogue, or your own
// recording), cut into one clip per line for the game to play under each subtitle.
//
// Usage:
//   npm run add:voice -- <file> <mission>/<scene>
//       Lists the pieces of speech in the file, with the pauses between them and how high each voice is
//       (a man about 85–160 Hz, a woman about 165–280 Hz), so you can see where one line ends. Writes nothing.
//   npm run add:voice -- <file> <mission>/<scene> --cuts <s>,<s>,… [--source "<who made it>"] [--licence "<terms>"]
//       Cuts the file at those seconds (each cut in a pause between two lines) into <scene>-1, <scene>-2, …
//       (--cuts none: the file is one line.)
//   npm run add:voice -- --list
//
// What is done: made mono at 48 kHz; the whole take is brought to one loudness (the speech at −20 dB on
// average, the loudest point at most −1 dB), so a line said quietly stays quieter than one said loud; each
// clip keeps 60 ms before its first sound and 150 ms after its last, with short fades so it does not click.
// Saved as AAC in .m4a, 64 kbit/s.
//
// Output: public/voices/<mission>/<scene>-<n>.m4a, and public/voices/voices.json, which says for each clip its
// length and where it came from. A line in a mission names its clip as voice: '<mission>/<scene>-<n>'.
// The original is copied to data/raw/voices/<mission>/ (not kept in git), so the clips can be cut again.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { ROOT } from './lib/config.ts';

const RATE = 48000;
const OUT = join(ROOT, 'public', 'voices');
const LIST = join(OUT, 'voices.json');
const RAW = join(ROOT, 'data', 'raw', 'voices');

export interface VoiceClip { seconds: number; source: string; licence: string; from: string }
export interface VoiceList { voices: Record<string, VoiceClip> }

const fail = (why: string): never => { console.error(why); process.exit(1); };
const readList = (): VoiceList => (existsSync(LIST) ? (JSON.parse(readFileSync(LIST, 'utf8')) as VoiceList) : { voices: {} });
const writeList = (l: VoiceList): void => {
  mkdirSync(OUT, { recursive: true });
  const sorted = Object.entries(l.voices).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
  writeFileSync(LIST, JSON.stringify({ voices: Object.fromEntries(sorted) }, null, 2) + '\n');
};

function decode(file: string, rate: number): Float32Array {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) fail(`ffmpeg could not read ${file}: ${r.stderr.toString().trim()}`);
  const b = r.stdout as Buffer;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

function encode(data: Float32Array, file: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', file], { input: Buffer.from(data.buffer, data.byteOffset, data.byteLength) });
  if (r.status !== 0) fail(`ffmpeg could not write ${file}: ${r.stderr.toString().trim()}`);
}

const db = (v: number): number => 20 * Math.log10(Math.max(v, 1e-9));
/** 10 ms frames: is each one sound (above −40 dB)? */
const FRAME = RATE / 100;
function loudFrames(d: Float32Array): boolean[] {
  const out: boolean[] = [];
  for (let i = 0; i + FRAME <= d.length; i += FRAME) {
    let s = 0;
    for (let j = i; j < i + FRAME; j++) s += d[j] * d[j];
    out.push(db(Math.sqrt(s / FRAME)) > -40);
  }
  return out;
}

/** Stretches of sound, in seconds, with gaps under 0.25 s closed. */
function pieces(d: Float32Array): [number, number][] {
  const f = loudFrames(d), out: [number, number][] = [];
  for (let i = 0; i < f.length; i++) {
    if (!f[i]) continue;
    let j = i;
    while (j < f.length && f[j]) j++;
    const last = out[out.length - 1];
    if (last && i / 100 - last[1] < 0.25) last[1] = j / 100; else out.push([i / 100, j / 100]);
    i = j;
  }
  return out.filter(([a, b]) => b - a >= 0.08);
}

/** The middle pitch of a stretch, Hz (autocorrelation on 40 ms windows at 16 kHz), or 0 when unvoiced. */
function pitch(d16: Float32Array, a: number, b: number): number {
  const sr = 16000, s = d16.subarray(Math.floor(a * sr), Math.floor(b * sr)), found: number[] = [];
  for (let i = 0; i + 640 < s.length; i += 320) {
    let m = 0;
    for (let j = 0; j < 640; j++) m += s[i + j];
    m /= 640;
    let e = 0;
    for (let j = 0; j < 640; j++) e += (s[i + j] - m) ** 2;
    if (db(Math.sqrt(e / 640)) < -35) continue;
    let best = -Infinity, lag = 0;
    for (let k = 40; k <= 228; k++) {
      let c = 0;
      for (let j = 0; j + k < 640; j++) c += (s[i + j] - m) * (s[i + j + k] - m);
      if (c > best) { best = c; lag = k; }
    }
    if (best > 0.4 * e) found.push(sr / lag);
  }
  found.sort((x, y) => x - y);
  return found.length ? Math.round(found[found.length >> 1]) : 0;
}

const args = process.argv.slice(2);
const option = (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

if (args[0] === '--list') {
  for (const [id, c] of Object.entries(readList().voices)) console.log(`${id.padEnd(28)} ${c.seconds.toFixed(2).padStart(6)} s   ${c.source}`);
  process.exit(0);
}

const [file, target] = args;
if (!file || !target || !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(target)) fail('Usage: npm run add:voice -- <file> <mission>/<scene> [--cuts <s>,<s>,…] [--source "…"] [--licence "…"]');
if (!existsSync(file)) fail(`No such file: ${file}`);
const data = decode(file, RATE);
const found = pieces(data);

const cutsText = option('--cuts');
if (!cutsText) {
  const d16 = decode(file, 16000);
  console.log(`${basename(file)}: ${(data.length / RATE).toFixed(2)} s, ${found.length} pieces of speech\n`);
  console.log('   from      to    pitch   pause after');
  found.forEach(([a, b], i) => {
    const next = found[i + 1];
    console.log(`${a.toFixed(2).padStart(7)} ${b.toFixed(2).padStart(7)} ${String(pitch(d16, a, b) || '-').padStart(6)} Hz ${next ? (next[0] - b).toFixed(2).padStart(8) + ' s' : ''}`);
  });
  console.log('\nGive the cuts (in the pauses between lines) with --cuts.');
  process.exit(0);
}

const cuts = cutsText === 'none' ? [] : cutsText.split(',').map(Number);
if (cuts.some((c) => !Number.isFinite(c))) fail(`Not a list of seconds: ${cutsText}`);
// A cut may fall in a short gap that the listing joins over (two people answering quickly), but not on sound.
const quiet = loudFrames(data);
for (const c of cuts) for (let i = Math.round(c * 100) - 2; i <= Math.round(c * 100) + 2; i++) if (quiet[i]) fail(`The cut at ${c} s falls on speech: put it in a pause.`);

// One loudness for the whole take.
let sum = 0, n = 0, peak = 0;
const f = loudFrames(data);
for (let i = 0; i < f.length; i++) if (f[i]) for (let j = i * FRAME; j < (i + 1) * FRAME; j++) { sum += data[j] * data[j]; n++; }
for (const v of data) peak = Math.max(peak, Math.abs(v));
const gain = Math.min(10 ** (-20 / 20) / Math.sqrt(sum / Math.max(1, n)), 10 ** (-1 / 20) / Math.max(peak, 1e-9));

const [mission, scene] = target.split('/');
const list = readList();
const source = option('--source') ?? 'ElevenLabs (Eleven v4)';
const licence = option('--licence') ?? 'ElevenLabs terms';
// (Only this scene's own clips, <scene>-<n>: not those of a scene whose name begins the same, such as pot-home after pot.)
for (const id of Object.keys(list.voices)) if (id.startsWith(`${target}-`) && /^\d+$/.test(id.slice(target.length + 1))) delete list.voices[id];
const bounds = [0, ...cuts, data.length / RATE];
for (let k = 0; k + 1 < bounds.length; k++) {
  const loud: number[] = [];
  for (let i = Math.ceil(bounds[k] * 100); i < Math.min(quiet.length, Math.floor(bounds[k + 1] * 100)); i++) if (quiet[i]) loud.push(i);
  if (!loud.length) fail(`No speech between ${bounds[k]} s and ${bounds[k + 1]} s.`);
  const from = Math.max(bounds[k], loud[0] / 100 - 0.06), to = Math.min(bounds[k + 1], (loud[loud.length - 1] + 1) / 100 + 0.15);
  const clip = data.slice(Math.round(from * RATE), Math.round(to * RATE));
  const fadeIn = Math.round(0.01 * RATE), fadeOut = Math.round(0.04 * RATE);
  for (let i = 0; i < clip.length; i++) clip[i] *= gain * Math.min(1, i / fadeIn, (clip.length - 1 - i) / fadeOut);
  const id = `${target}-${k + 1}`;
  encode(clip, join(OUT, mission, `${scene}-${k + 1}.m4a`));
  list.voices[id] = { seconds: Math.round((clip.length / RATE) * 100) / 100, source, licence, from: basename(file) };
  console.log(`${id.padEnd(28)} ${from.toFixed(2).padStart(6)} – ${to.toFixed(2).padStart(6)} s  (${(to - from).toFixed(2)} s)`);
}
writeList(list);
mkdirSync(join(RAW, mission), { recursive: true });
copyFileSync(file, join(RAW, mission, `${scene}${extname(file)}`));
console.log(`\n${bounds.length - 1} clips in public/voices/${mission}/, gain ${db(gain).toFixed(1)} dB.`);
