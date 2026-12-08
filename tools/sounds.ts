// Phase S, step S.2: the listening page. Lists every sound of the game by group, says what it is made
// of now (code, recordings, or nothing yet), and plays it as the game would, its takes one by one, and
// the candidates added with `npm run add:sound -- … --try`, with the command that picks one.
// Open /tools/sounds.html.
import { Sound, soundControls, type Where } from '../src/game/sound.ts';
import { BUSES, SOUNDS, type SoundName } from '../src/game/sounds.ts';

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
