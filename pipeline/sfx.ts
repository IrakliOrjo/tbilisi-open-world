// Makes sounds from a description with ElevenLabs' Sound Effects (text to sound), for sounds nobody has recorded:
// the street's background, a laugh, a busker. The takes are only kept, not put into the game: listen to them,
// then bring the good ones in with npm run add:sound (they are files like any recording).
//
// Usage:
//   npm run sfx -- <name> "<description>" [--seconds 30] [--loop] [--influence 0.5] [--takes 1]
//
// --seconds: 0.5 to 30 (left out, ElevenLabs chooses). --loop: made to go round without a seam. --influence:
// 0 to 1, how closely the description is followed (higher: closer, less varied). --takes: how many to make.
// Takes go to data/raw/sounds/generated/<name>/<n>.mp3 (not in git), each with a .json saying how it was asked
// for. The key is read from ELEVENLABS_API_KEY in .env. A take with --seconds costs credits by its length.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/config.ts';

const MODEL = 'eleven_text_to_sound_v2';
const fail = (why: string): never => { console.error(why); process.exit(1); };

const args = process.argv.slice(2);
const option = (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const [name, text] = args;
if (!name || !/^[a-z0-9-]+$/.test(name) || !text) fail('Usage: npm run sfx -- <name> "<description>" [--seconds 30] [--loop] [--influence 0.5] [--takes 1]');
const seconds = option('--seconds') ? Number(option('--seconds')) : undefined;
if (seconds !== undefined && !(seconds >= 0.5 && seconds <= 30)) fail('--seconds is 0.5 to 30.');
const influence = Number(option('--influence') ?? 0.5);
const takes = Number(option('--takes') ?? 1);
const loop = args.includes('--loop');

function key(): string {
  const env = join(ROOT, '.env');
  const found = process.env.ELEVENLABS_API_KEY ?? (existsSync(env) ? /^ELEVENLABS_API_KEY=(.+)$/m.exec(readFileSync(env, 'utf8'))?.[1].trim() : undefined);
  return found ?? fail('No ELEVENLABS_API_KEY in .env.');
}

const dir = join(ROOT, 'data', 'raw', 'sounds', 'generated', name);
mkdirSync(dir, { recursive: true });
for (let k = 0; k < takes; k++) {
  const body: Record<string, unknown> = { text, model_id: MODEL, prompt_influence: influence, loop };
  if (seconds !== undefined) body.duration_seconds = seconds;
  const r = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_192', {
    method: 'POST',
    headers: { 'xi-api-key': key(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) fail(`ElevenLabs refused ${name} (${r.status}): ${(await r.text()).slice(0, 500)}`);
  const n = 1 + Math.max(0, ...readdirSync(dir).map((f) => Number(/^(\d+)\.mp3$/.exec(f)?.[1] ?? 0)));
  writeFileSync(join(dir, `${n}.mp3`), Buffer.from(await r.arrayBuffer()));
  writeFileSync(join(dir, `${n}.json`), JSON.stringify({ model: MODEL, made: new Date().toISOString(), text, seconds, loop, influence, charged: r.headers.get('character-cost') ?? r.headers.get('x-character-count') }, null, 2) + '\n');
  console.log(`${name}: take ${n} → ${join(dir, `${n}.mp3`)}`);
}
