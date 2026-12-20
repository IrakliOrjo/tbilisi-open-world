// Voices a mission's scenes with ElevenLabs: one Text to Dialogue take per scene (so the speakers answer each
// other, not read one line at a time), cut into one clip per line by npm run add:voice, and named on the lines
// in the mission's file.
//
// Usage:
//   npm run voice -- <mission>                 every scene in pipeline/voices/<mission>.ts
//   npm run voice -- <mission>/<scene>         one scene (a new take: say this again when a take sounds wrong)
//   npm run voice -- <mission>/<scene> --take <n>   cut take n again, making nothing new
//   npm run voice -- <mission>[/<scene>] --check    have each clip written down again (speech to text) and set
//                                                   beside its line: finds a clip cut in the wrong place or misread
//   options: --model eleven_v4   --stability 0.5 (lower: freer, higher: steadier)   --seed <n>
//
// The script (pipeline/voices/<mission>.ts) gives each line as [who, words]; a note in square brackets says how
// it is said and is not spoken. Who speaks with which voice is in pipeline/voices/cast.ts. The words must be the
// ones in src/game/missions: a line that is not found there is reported and gets no clip named on it.
//
// Every take is kept in data/raw/voices/<mission>/takes/ (not in git) with the times ElevenLabs gave for each
// line. The key is read from ELEVENLABS_API_KEY in .env. Each take costs its length in characters.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './lib/config.ts';
import { VOICES, type Script, type ScriptLine } from './voices/cast.ts';

const RATE = 48000, FRAME = RATE / 100;
const MODELS: Record<string, string> = { eleven_v4: 'Eleven v4', eleven_v3: 'Eleven v3' };
const fail = (why: string): never => { console.error(why); process.exit(1); };

const args = process.argv.slice(2);
const option = (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const target = args[0];
if (!target || !/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(target)) fail('Usage: npm run voice -- <mission>[/<scene>] [--take <n>] [--model …] [--stability …] [--seed …]');
const [mission, only] = target.split('/');
const model = option('--model') ?? 'eleven_v4';
if (!MODELS[model]) fail(`Only ${Object.keys(MODELS).join(' and ')} speak Georgian.`);

const scriptFile = join(ROOT, 'pipeline', 'voices', `${mission}.ts`);
if (!existsSync(scriptFile)) fail(`No script: ${scriptFile}`);
const script = ((await import(pathToFileURL(scriptFile).href)) as { script: Script }).script;
if (only && !script[only]) fail(`No scene "${only}" in ${scriptFile} (there are: ${Object.keys(script).join(', ')}).`);

/** The words alone, without the notes on how they are said. */
const spoken = (text: string): string => text.replace(/\[[^\]]*\]\s*/g, '').trim();

/** The mission's own file: the one in src/game/missions that carries its id. */
const missionsDir = join(ROOT, 'src', 'game', 'missions');
const missionFile = (existsSync(missionsDir) ? readdirSync(missionsDir) : []).map((f) => join(missionsDir, f)).find((f) => f.endsWith('.ts') && readFileSync(f, 'utf8').includes(`id: '${mission}'`));
// (A taxi passenger's story, src/game/stories, or their ready remarks, 'talk', has no mission file: its clips are
// named on its lines by hand, as voice: '<story>/<scene>-<n>'; the remarks are found by their names alone.)
const storiesDir = join(ROOT, 'src', 'game', 'stories');
const isStory = mission === 'talk' || (existsSync(storiesDir) && readdirSync(storiesDir).some((f) => f.endsWith('.ts') && readFileSync(join(storiesDir, f), 'utf8').includes(`id: '${mission}'`)));
if (!missionFile && !isStory) fail(`No mission with id '${mission}' in ${missionsDir}, and no story in ${storiesDir}.`);

function key(): string {
  const env = join(ROOT, '.env');
  const found = process.env.ELEVENLABS_API_KEY ?? (existsSync(env) ? /^ELEVENLABS_API_KEY=(.+)$/m.exec(readFileSync(env, 'utf8'))?.[1].trim() : undefined);
  return found ?? fail('No ELEVENLABS_API_KEY in .env.');
}

interface Segment { start_time_seconds: number; end_time_seconds: number; dialogue_input_index: number }
interface Take { audio_base64: string; voice_segments: Segment[] }

/** Asks ElevenLabs for the scene in one take; gives the take's number. */
async function generate(scene: string, lines: ScriptLine[], dir: string): Promise<number> {
  const body: Record<string, unknown> = {
    model_id: model,
    language_code: 'ka',
    inputs: lines.map(([who, text]) => ({ voice_id: VOICES[who].id, text })),
  };
  const stability = option('--stability'), seed = option('--seed');
  if (stability) body.settings = { stability: Number(stability) };
  if (seed) body.seed = Number(seed);
  const r = await fetch('https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps?output_format=mp3_44100_192', {
    method: 'POST',
    headers: { 'xi-api-key': key(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) fail(`ElevenLabs refused ${mission}/${scene} (${r.status}): ${(await r.text()).slice(0, 500)}`);
  const take = (await r.json()) as Take;
  mkdirSync(dir, { recursive: true });
  const n = 1 + Math.max(0, ...readdirSync(dir).map((f) => Number(new RegExp(`^${scene}-(\\d+)\\.mp3$`).exec(f)?.[1] ?? 0)));
  writeFileSync(join(dir, `${scene}-${n}.mp3`), Buffer.from(take.audio_base64, 'base64'));
  writeFileSync(join(dir, `${scene}-${n}.json`), JSON.stringify({ model, made: new Date().toISOString(), lines, segments: take.voice_segments }, null, 2) + '\n');
  console.log(`${mission}/${scene}: take ${n}, ${lines.reduce((s, [, t]) => s + t.length, 0)} characters (${r.headers.get('x-character-count') ?? '?'} charged)`);
  return n;
}

/** Which 10 ms frames of the take are sound (above −40 dB): the same measure add:voice cuts by. */
function loudFrames(file: string): boolean[] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) fail(`ffmpeg could not read ${file}: ${r.stderr.toString().trim()}`);
  const b = r.stdout as Buffer, d = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), out: boolean[] = [];
  for (let i = 0; i + FRAME <= d.length; i += FRAME) {
    let s = 0;
    for (let j = i; j < i + FRAME; j++) s += d[j] * d[j];
    out.push(20 * Math.log10(Math.max(Math.sqrt(s / FRAME), 1e-9)) > -40);
  }
  return out;
}

/** Cuts a take into its lines: each cut in the longest pause about where one line's time ends and the next begins. */
function cut(scene: string, n: number, dir: string): boolean {
  const file = join(dir, `${scene}-${n}.mp3`), notes = join(dir, `${scene}-${n}.json`);
  if (!existsSync(file) || !existsSync(notes)) fail(`No take ${n} of ${mission}/${scene}.`);
  const { lines, segments, model: madeWith } = JSON.parse(readFileSync(notes, 'utf8')) as { lines: ScriptLine[]; segments: Segment[]; model: string };
  const span = lines.map((_, i) => {
    const mine = segments.filter((s) => s.dialogue_input_index === i);
    return mine.length ? [Math.min(...mine.map((s) => s.start_time_seconds)), Math.max(...mine.map((s) => s.end_time_seconds))] : null;
  });
  if (span.some((s) => !s)) { console.error(`${mission}/${scene} take ${n}: ElevenLabs gave no time for line ${span.findIndex((s) => !s) + 1}. Make another take.`); return false; }
  const loud = loudFrames(file), cuts: number[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    // Look a little either side of the gap the times give: they are good to about a tenth of a second.
    const a = Math.max(0, Math.round((span[i]![1] - 0.12) * 100)), b = Math.min(loud.length, Math.round((span[i + 1]![0] + 0.12) * 100));
    let best = [0, 0];
    for (let j = a; j < b; j++) {
      if (loud[j]) continue;
      let k = j;
      while (k < b && !loud[k]) k++;
      if (k - j > best[1] - best[0]) best = [j, k];
      j = k;
    }
    if (best[1] - best[0] < 6) {
      console.error(`${mission}/${scene} take ${n}: no pause between line ${i + 1} and line ${i + 2} (about ${span[i]![1].toFixed(2)} s). Make another take.`);
      return false;
    }
    cuts.push((best[0] + best[1]) / 200);
  }
  const r = spawnSync('node', [join(ROOT, 'pipeline', 'add-voice.ts'), file, `${mission}/${scene}`, '--cuts', cuts.length ? cuts.join(',') : 'none', '--source', `ElevenLabs (${MODELS[madeWith] ?? madeWith})`], { stdio: 'inherit' });
  if (r.status !== 0) return false;
  name(scene, lines);
  return true;
}

/** Names each clip on its line in the mission's file (voice: '<mission>/<scene>-<n>'). */
function name(scene: string, lines: ScriptLine[]): void {
  if (!missionFile) return;
  let source = readFileSync(missionFile!, 'utf8');
  lines.forEach(([, text], i) => {
    const words = `text: '${spoken(text).replace(/'/g, "\\'")}'`, id = `${mission}/${scene}-${i + 1}`;
    const at = source.indexOf(words);
    if (at < 0 || source.indexOf(words, at + 1) >= 0) { console.warn(`  line ${i + 1} ("${spoken(text)}") is ${at < 0 ? 'not' : 'more than once'} in ${missionFile}: name ${id} on it by hand.`); return; }
    const after = source.slice(at + words.length), old = /^, voice: '[^']*'/.exec(after)?.[0] ?? '';
    source = source.slice(0, at + words.length) + `, voice: '${id}'` + after.slice(old.length);
  });
  writeFileSync(missionFile!, source);
}

/** How unlike two strings are, 0 (the same) to 1: the fewest letters to change, over the longer one's length. */
function unlike(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length] / Math.max(1, a.length, b.length);
}

/** Has ElevenLabs' speech to text write down each clip, and sets that beside the line: a check for one who cannot listen. */
async function check(scene: string, lines: ScriptLine[]): Promise<number> {
  const letters = (t: string): string => t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let off = 0;
  for (let i = 0; i < lines.length; i++) {
    const id = `${mission}/${scene}-${i + 1}`, file = join(ROOT, 'public', 'voices', mission, `${scene}-${i + 1}.m4a`);
    if (!existsSync(file)) { console.log(`${id.padEnd(24)} no clip`); off++; continue; }
    const form = new FormData();
    form.set('model_id', 'scribe_v2');
    form.set('language_code', 'ka');
    form.set('tag_audio_events', 'false');
    form.set('file', new Blob([readFileSync(file)], { type: 'audio/mp4' }), `${scene}-${i + 1}.m4a`);
    const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key() }, body: form });
    if (!r.ok) fail(`ElevenLabs could not write down ${id} (${r.status}): ${(await r.text()).slice(0, 300)}`);
    const heard = ((await r.json()) as { text: string }).text.trim(), wanted = spoken(lines[i][1]);
    const d = unlike(letters(wanted), letters(heard));
    if (d > 0.15) off++;
    console.log(`${id.padEnd(24)} ${d > 0.15 ? 'DIFFERS' : d > 0 ? 'close  ' : 'same   '} ${VOICES[lines[i][0]].name.padEnd(10)} ${wanted}${d > 0 ? `\n${' '.repeat(44)}heard: ${heard}` : ''}`);
  }
  return off;
}

const dir = join(ROOT, 'data', 'raw', 'voices', mission, 'takes');
if (args.includes('--check')) {
  let off = 0;
  for (const scene of only ? [only] : Object.keys(script)) off += await check(scene, script[scene]);
  console.log(off ? `\n${off} line${off > 1 ? 's' : ''} to listen to.` : '\nEvery clip was heard as its line.');
  process.exit(0);
}
const again = option('--take');
let bad = 0;
for (const scene of only ? [only] : Object.keys(script)) {
  const n = again ? Number(again) : await generate(scene, script[scene], dir);
  if (!cut(scene, n, dir)) bad++;
}
if (bad) fail(`\n${bad} scene${bad > 1 ? 's' : ''} not cut: see above.`);
