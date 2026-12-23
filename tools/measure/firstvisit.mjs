// The first visit (step O0.3): an empty cache and a slowed line, until the player sits at the wheel on loaded streets.
//   node tools/measure/firstvisit.mjs [--speeds 20,5] [--level high] [--dir <built game>] [--json <file>]
// The lines are measured at the same time when there is memory to spare, each in a Chrome of its own: the wait is for the line, not the processor.
import { writeFileSync } from 'node:fs';
import { MB, atOnce, chrome, serve, sleep } from './lib.mjs';
import { address, build } from './measure.mjs';

const arg = (name, usual) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? usual : process.argv[i + 1]; };
const KIND = [[/\/assets\//, 'code'], [/\/voices\//, 'voices'], [/\/sounds\//, 'sounds'], [/\/vehicles\//, 'cars'], [/\/(characters|walks|gestures)\//, 'people'], [/\/animals\//, 'animals'], [/\/textures\//, 'ground and wall pictures'], [/\/world\/.*\/tiles\//, 'street tiles'], [/\/world\/.*far\.glb/, 'far view'], [/\/world\//, 'whole-district lists'], [/\/props\//, 'sculptures']];
const kindOf = (path) => KIND.find(([r]) => r.test(path))?.[1] ?? 'other';

async function visit(base, mbit) {
  const c = await chrome();
  try {
    const page = await c.open(), files = new Map();
    let bytes = 0, open = true;
    page.on((m) => {
      if (!open) return;
      const f = files.get(m.params?.requestId);
      if (m.method === 'Network.requestWillBeSent') files.set(m.params.requestId, { path: new URL(m.params.request.url).pathname, bytes: 0, done: false });
      else if (m.method === 'Network.dataReceived' && f) { f.bytes += m.params.encodedDataLength; bytes += m.params.encodedDataLength; }
      else if (m.method === 'Network.loadingFinished' && f) { bytes += m.params.encodedDataLength - f.bytes; f.bytes = m.params.encodedDataLength; f.done = true; }
    });
    await page.send('Network.enable');
    await page.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 30, downloadThroughput: (mbit * 1e6) / 8, uploadThroughput: 5e6 / 8 });
    const from = Date.now(), marks = {};
    await page.send('Page.navigate', { url: address(base, arg('level', 'high')) });
    for (;;) {
      await sleep(200);
      const s = await page.run(`(() => { const g = window.game; if (!g) return ''; const p = g.character.position; return g.taxi && g.driving.stage === 'driving' && g.world.groundState(p.x, p.z) === 'ready' ? 'drive' : 'picture'; })()`);
      if (s && !marks.picture) marks.picture = { seconds: (Date.now() - from) / 1000, bytes };
      if (s === 'drive') { marks.drive = { seconds: (Date.now() - from) / 1000, bytes }; break; }
      if (Date.now() - from > 420000) throw new Error('the game did not start in 7 minutes');
    }
    open = false;
    return { mbit, ...marks, files: [...files.values()].filter((f) => f.bytes).sort((a, b) => b.bytes - a.bytes) };
  } finally { await c.close(); }
}

const site = await serve(arg('dir') ?? build());
try {
  const queue = arg('speeds', '20,5').split(',').map(Number), runs = [];
  await Promise.all(Array.from({ length: atOnce() }, async () => { for (let s; (s = queue.shift()); ) runs.push(await visit(site.url, s)); }));
  runs.sort((a, b) => b.mbit - a.mbit);
  for (const r of runs) {
    console.log(`\nAt ${r.mbit} Mbit/s: the first picture after ${r.picture.seconds.toFixed(0)} s (${MB(r.picture.bytes).toFixed(1)} MB), at the wheel after ${r.drive.seconds.toFixed(0)} s, ${MB(r.drive.bytes).toFixed(1)} MB in ${r.files.length} files`);
    const kinds = {};
    for (const f of r.files) { const k = (kinds[kindOf(f.path)] ??= { bytes: 0, count: 0 }); k.bytes += f.bytes; k.count++; }
    for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1].bytes - a[1].bytes)) console.log(`${MB(v.bytes).toFixed(1).padStart(7)} MB  ${k} (${v.count})`);
  }
  console.log('\nThe largest files:');
  for (const f of runs[0].files.slice(0, 25)) console.log(`${MB(f.bytes).toFixed(2).padStart(7)} MB  ${f.path}${f.done ? '' : ' (part)'}`);
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify(runs, null, 1));
} finally { site.close(); }
