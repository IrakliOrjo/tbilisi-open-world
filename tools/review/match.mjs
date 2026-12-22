// Pictures of the game from the places a street review looks at, framed as Google Street View frames them, so that
// the two can be laid side by side. The game must be running (npm run dev -- --port 5183); Chrome is started by itself,
// without a window and with its own empty profile, and closed again.
// Usage: node tools/review/match.mjs [options] <view> [<view> …]
//   a view is one of
//     V1.1-03            a stop of the stop list, every way it looks (V1.1-03:N only that one; V1.1 the whole step)
//     <Google link>      a Street View link from the browser's address bar (…/@41.70,44.78,3a,75y,115h,95t/…, in quotes): the same
//                        spot, heading, tilt and field of view. The best match: Google's car was not quite at our stop.
//     <name>=x,y,height,heading,pitch,fov   any camera: map metres, metres above the ground, degrees (fov is up and down)
//   --out <folder>   where the pictures go (.review/shots); --url <game> (http://localhost:5183); --size 1600x900
//   --hour 13        time of day; --near 300 metres of detailed streets (more for a view from above)
//   --views <file> --set <name>   takes a list of views from a JSON file: { "<name>": [{ "view", "name" }] }
//   --part 1/3       only every third of the views: three of these side by side finish sooner
// Google's own pictures are only looked at in the browser, never saved here.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import proj4 from 'proj4';

const ROOT = resolve(import.meta.dirname, '../..');
const opt = { out: join(ROOT, '.review/shots'), url: 'http://localhost:5183', size: '1600x900', hour: '13', near: '300', views: '', set: 'street', part: '1/1', area: 'vera', district: 'vake' };
const asked = [];
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    if (!(a.slice(2) in opt) || process.argv[i + 1] === undefined) throw new Error(`Unknown option, or no value for it: ${a}`);
    opt[a.slice(2)] = process.argv[++i];
  } else asked.push({ view: a });
}
if (opt.views) asked.push(...(JSON.parse(readFileSync(opt.views, 'utf8'))[opt.set] ?? []));
if (!asked.length) throw new Error('No view given. See the top of this file.');
const [width, height] = opt.size.split('x').map(Number);

/** How high Street View's camera stands above the road, metres. */
const CAR = 2.5;
const { origin } = JSON.parse(readFileSync(join(ROOT, 'districts/world.json'), 'utf8'));
const toLocal = (lon, lat) => proj4('WGS84', `+proj=tmerc +lat_0=${origin.lat} +lon_0=${origin.lon} +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs`, [lon, lat]);
const { steps } = JSON.parse(readFileSync(join(ROOT, 'districts', opt.district, 'review', `${opt.area}-stops.json`), 'utf8'));
/** The field of view of the stop list's links, degrees. Google Maps in the browser takes it as the one up and down, as three.js does. */
const FOV = 75;

function cameras({ view, name }) {
  const google = /@(-?[\d.]+),(-?[\d.]+),[\d.]+a,([\d.]+)y(?:,([\d.]+)h)?(?:,([\d.]+)t)?/.exec(view);
  if (google) {
    const [, lat, lon, fov, h = 0, t = 90] = google.map(Number), [x, y] = toLocal(lon, lat || 0);
    return [{ name: name ?? `google-${google[1]}-${google[2]}-${Math.round(Number(google[4] ?? 0))}`, x, y, up: CAR, heading: Number.isNaN(h) ? 0 : h, pitch: (Number.isNaN(t) ? 90 : t) - 90, fov }];
  }
  const free = /^([^=]+)=(.+)$/.exec(/^-?[\d.]+,/.test(view) ? `${name}=${view}` : view);
  if (free && !view.includes('://')) {
    const n = free[2].split(',').map(Number);
    if (n.length !== 6 || n.some(Number.isNaN)) throw new Error(`Six numbers wanted, x,y,height,heading,pitch,fov: ${view}`);
    return [{ name: free[1], x: n[0], y: n[1], up: n[2], heading: n[3], pitch: n[4], fov: n[5] }];
  }
  const [id, way] = view.split(':');
  const stops = steps.flatMap((s) => (s.id === id ? s.stops : s.stops.filter((p) => p.id === id)));
  const found = stops.flatMap((s) => s.looks.filter((l) => !way || l.way === way).map((l) => ({ name: name ?? `${s.id}-${l.way}`, x: s.x, y: s.y, up: CAR, heading: l.heading, pitch: 5, fov: FOV })));
  if (!found.length) throw new Error(`No such stop or way to look: ${view}`);
  return found;
}
const [part, parts] = opt.part.split('/').map(Number);
const shots = asked.flatMap(cameras).filter((_, i) => i % parts === part - 1);
if (!shots.length) throw new Error('This part has no views.');

const chromePath = process.env.CHROME ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => existsSync(p));
if (!chromePath) throw new Error('Chrome was not found: give its path in CHROME.');
await fetch(opt.url).catch(() => { throw new Error(`The game is not running at ${opt.url}: npm run dev -- --port 5183 --strictPort`); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'review-chrome-'));
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--enable-unsafe-webgpu', '--mute-audio', '--no-first-run', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
let ws;
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(200);
  await sleep(300);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((yes, no) => { const n = ++id; waiting.set(n, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : yes(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const first = shots[0];
  await send('Page.navigate', { url: `${opt.url}/?traffic=0&people=0&dogs=0&quality=high&debug&t=${opt.hour}&near=${opt.near}&x=${first.x}&y=${first.y}` });
  for (let i = 0; !(await evaluate('!!window.game')); i++) {
    if (i > 180) throw new Error(`The game did not start: ${await evaluate(`document.getElementById('msg')?.textContent`)}`);
    await sleep(1000);
  }
  // Only the picture: no panels, no start screen, nobody standing in it. The game goes on placing its own camera
  // each frame; ours is put in its stead at that moment, before the sky and the street life look where it is.
  await evaluate(`(() => {
    const g = window.game, css = document.createElement('style');
    css.textContent = 'body > *:not(#view) { display: none !important; }';
    document.head.append(css);
    g.character.visual.object.visible = false;
    g.markers.clear?.();
    g.follow.update = () => {
      const s = window.shot, c = g.camera;
      if (!s) return;
      g.character.visual.object.visible = false;
      if (c.fov !== s.fov) { c.fov = s.fov; c.updateProjectionMatrix(); }
      c.position.set(s.x, s.ground + s.up, -s.y);
      c.rotation.set(s.pitch * Math.PI / 180, -s.heading * Math.PI / 180, 0, 'YXZ');
    };
  })()`);
  mkdirSync(opt.out, { recursive: true });
  for (const s of shots) {
    await evaluate(`(() => { const s = ${JSON.stringify(s)}, g = window.game; s.ground = g.world.heightAt(s.x, -s.y); window.shot = s; g.place(s.x, s.y, s.heading); })()`);
    // Until the streets round about are there and have stopped arriving.
    let same = 0, before = -1, ready = false;
    for (let i = 0; i < 120 && same < 6; i++) {
      await sleep(500);
      const now = await evaluate(`(() => { const g = window.game, s = window.shot; return { n: g.world.loadedTiles, state: g.world.groundState(s.x, -s.y) }; })()`);
      ready = now.state !== 'pending';
      same = ready && now.n === before ? same + 1 : 0;
      before = now.n;
    }
    if (same < 6) console.log(`  ${s.name}: the streets were still loading after a minute`);
    // The road under the camera, from a ray down on to it: the height map is a 10 m grid and knows no bridges.
    await evaluate(`(() => { const g = window.game, s = window.shot, y = s.ground + 6, hit = g.physics.raycast(s.x, y, -s.y, 0, -1, 0, 14, g.character.collider, true); if (hit !== null) s.ground = y - hit; })()`);
    await sleep(1500);
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
    writeFileSync(join(opt.out, `${s.name}.jpg`), Buffer.from(data, 'base64'));
    console.log(`${s.name}  x ${s.x.toFixed(1)}, y ${s.y.toFixed(1)}, facing ${Math.round(s.heading)}°, ${before} tiles, ground ${(await evaluate('window.shot.ground')).toFixed(1)} m`);
  }
  console.log(`${shots.length} pictures in ${opt.out}`);
  await send('Browser.close').catch(() => {});
} finally {
  ws?.close();
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Chrome still holds a file: the temp folder is cleared some day */ }
}
