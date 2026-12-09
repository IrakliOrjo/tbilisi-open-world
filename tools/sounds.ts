// Phase S, step S.2: the listening page. Lists every sound of the game by group, says what it is made
// of now (code, recordings, or nothing yet), and plays it as the game would, its takes one by one, and
// the candidates added with `npm run add:sound -- … --try`, with the command that picks one.
// Open /tools/sounds.html.
import { Sound, soundControls, type Where } from '../src/game/sound.ts';
import { BUSES, SOUNDS, type SoundName } from '../src/game/sounds.ts';
import { Engine, ENGINE_RANGE, engineLoops, engineMix } from '../src/game/carSound.ts';
import { HANDLINGS, type EngineKind, type Vehicle } from '../src/game/vehicle.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const LABEL: Record<string, string> = { effects: 'Effects', background: 'Street', cars: 'Cars', phone: 'Phone and screen' };

const sound = new Sound();
$('controls').append(soundControls(sound));
// The listener stands at the origin looking along −z (an unturned camera).
const camera = { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } } as unknown as Parameters<Sound['update']>[0];
const tick = (): void => { sound.update(camera, { x: 0, y: 0, z: 0 }); $('state').textContent = sound.on ? `Sound is on · ${sound.playing} playing` : 'Click anywhere to let the page make sound.'; requestAnimationFrame(tick); };
tick();

const where = (): Where | undefined => {
  const v = (document.querySelector('input[name=at]:checked') as HTMLInputElement).value;
  return v === 'left' ? { x: -4, y: 0, z: 0 } : v === 'right' ? { x: 4, y: 0, z: 0 } : v === '20' ? { x: 0, y: 0, z: -20 } : v === '50' ? { x: 0, y: 0, z: -50 } : undefined;
};

const button = (text: string, cls: string, act: () => void): HTMLButtonElement => {
  const b = el('button', text, `s ${cls}`);
  b.onclick = act;
  return b;
};

async function draw(): Promise<void> {
  await sound.ready;
  const list = $('list');
  list.replaceChildren();
  for (const bus of BUSES) {
    const names = (Object.keys(SOUNDS) as SoundName[]).filter((n) => SOUNDS[n].bus === bus);
    if (!names.length) continue;
    list.append(el('h2', LABEL[bus] ?? bus));
    const table = el('table');
    for (const name of names) {
      const tr = el('tr'), rec = sound.recorded[name], made = sound.madeOf(name);
      const what = el('td', '', 'made');
      if (made === 'recorded' && rec) {
        what.append(el('b', `${rec.takes.length} recording${rec.takes.length > 1 ? 's' : ''}${rec.loop ? ', a loop' : ''}`));
        for (const s of new Set(rec.takes.map((t) => `${t.source} (${t.licence})`))) what.append(el('div', s));
      } else what.append(el('b', made === 'code' ? 'made in code' : 'nothing yet: silent'));
      const play = el('td');
      play.append(button('Play', 'play', () => sound.play(name, { at: where() })));
      rec?.takes.forEach((t, i) => play.append(button(String(i + 1), '', async () => { const b = await sound.buffer(t); if (b) sound.playBuffer(b, name, { at: where() }); })));
      if (rec?.candidates.length) {
        const row = el('div');
        for (const c of rec.candidates) {
          const b = button(c.letter ?? '?', 'cand', async () => { const buf = await sound.buffer(c); if (buf) sound.playBuffer(buf, name, { at: where() }); });
          b.title = `${c.source} (${c.licence}) · ${c.from} · ${(c.samples / 48000).toFixed(2)} s`;
          row.append(b);
        }
        row.append(el('div', `npm run add:sound -- --pick ${name} <letter>`, 'cmd'));
        play.append(row);
      }
      tr.append(el('td', name, 'name'), what, play);
      table.append(tr);
    }
    list.append(table);
  }
}
void draw();
// For checks from the console.
Object.assign(window, { sound });

// ---------------------------------------------------------------- the engine tester (step S.4)

/** Which car each engine is heard in. */
const ENGINE_CARS: Record<EngineKind, string> = {
  petrol4: 'small petrol four: saloons, hatchbacks, the police', old4: 'old four: the old boxy saloon', six: 'six: the German saloon, SUVs',
  v8: 'V8: the G-Class, the Land Cruiser, the pickup', hybrid: 'hybrid: the taxi (its petrol engine)', diesel4: 'diesel four: vans, marshrutkas', diesel6: 'diesel six: lorries, buses',
};
const HANDLING_OF: Record<EngineKind, string> = { petrol4: 'saloon', old4: 'old-saloon', six: 'german', v8: 'luxury', hybrid: 'taxi', diesel4: 'minibus', diesel6: 'truck' };
const kindSel = $<HTMLSelectElement>('engine-kind'), rpmIn = $<HTMLInputElement>('engine-rpm'), loadIn = $<HTMLInputElement>('engine-load');
for (const [k, label] of Object.entries(ENGINE_CARS)) { const o = el('option', label); o.value = k; kindSel.append(o); }
let loops: ReturnType<typeof engineLoops> | null = null, pull: number | null = null, pulled: Engine | null = null;
const kind = (): EngineKind => kindSel.value as EngineKind;
const stopAll = (): void => { loops?.forEach((l) => l?.stop(0.3)); loops = null; pulled?.stop(0.3); pulled = null; if (pull !== null) cancelAnimationFrame(pull); pull = null; };
const show = (): void => { $('engine-rpm-v').textContent = `${rpmIn.value} rpm`; $('engine-load-v').textContent = `${Math.round(Number(loadIn.value) * 100)} %`; };
const mix = (): void => {
  show();
  if (!loops) return;
  const m = engineMix(kind(), Number(rpmIn.value), Number(loadIn.value));
  loops[0]?.set({ volume: m.low, rate: m.lowRate, cutoff: m.cutoff });
  loops[1]?.set({ volume: m.high, rate: m.highRate, cutoff: m.cutoff });
};
rpmIn.oninput = loadIn.oninput = mix;
kindSel.onchange = () => { rpmIn.value = String(ENGINE_RANGE[kind()][0]); const was = !!loops; stopAll(); if (was) { loops = engineLoops(sound, kind()); } mix(); };
$('engine-run').onclick = () => { stopAll(); loops = engineLoops(sound, kind()); mix(); };
$('engine-stop').onclick = () => { stopAll(); $('engine-state').textContent = ''; };
$('engine-pull').onclick = () => {
  stopAll();
  // A pretend car: full pedal from rest to 100 km/h, then the foot off for five seconds.
  const h = HANDLINGS[HANDLING_OF[kind()]];
  const car = { speed: 0, throttle: 1, wheelsOnGround: 4, handbraking: false } as unknown as Vehicle;
  const engine = new Engine(sound, kind(), h.topSpeed);
  pulled = engine;
  let last = performance.now(), off = 0;
  const step = (): void => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const c = car as unknown as { speed: number; throttle: number };
    if (c.throttle > 0 && c.speed >= 100 / 3.6) c.throttle = 0;
    if (c.throttle > 0) c.speed += h.drive * Math.max(0, 1 - (c.speed / h.topSpeed) ** 2) * dt;
    else { c.speed = Math.max(0, c.speed - (0.3 + 0.0015 * c.speed * c.speed) * dt * 3); off += dt; }
    engine.update(dt, car, 1, { x: 0, y: 0, z: -3 });
    $('engine-state').textContent = `${Math.round(c.speed * 3.6)} km/h · gear ${engine.gear} · ${Math.round(engine.rpm)} rpm`;
    if (off > 5) { engine.stop(0.4); pulled = null; pull = null; return; }
    pull = requestAnimationFrame(step);
  };
  pull = requestAnimationFrame(step);
};
kindSel.onchange(new Event('change'));
