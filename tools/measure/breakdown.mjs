// What holds the memory (step O0.2), standing at the start: each part is left out in turn (?off=…, src/game/off.ts)
// and the difference read, and every picture on the graphics chip is listed with its size.
//   node tools/measure/breakdown.mjs [--level medium] [--dir <built game>] [--parts voices,cars,…] [--json <file>]
// Parts joined with + are left out together (cars+tiles), for those that hold some of the same.
// Two at a time when there is memory to spare: only memory is read, so they do not disturb each other.
import { writeFileSync } from 'node:fs';
import { MB, atOnce, chrome, raw, serve, sleep } from './lib.mjs';
import { build, stand, total } from './measure.mjs';

const arg = (name, usual) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? usual : process.argv[i + 1]; };
const level = arg('level', 'medium'), n = (v, w = 7, d = 0) => v.toFixed(d).padStart(w);
const parts = arg('parts', 'voices,sounds,cars,traffic,people,animals,trees,far,farground,tiles,shadows').split(',').filter(Boolean);

/** In the page: every texture on the chip, with the name of what uses it where the scene tells. */
const PICTURES = `(() => {
  const g = window.game, M = window.__measure, names = new Map(), backend = g.renderer.backend;
  const say = (t, by) => { if (!t?.isTexture) return; const n = backend.get(t)?.texture?.__n; if (n) { if (!names.has(n)) names.set(n, new Set()); names.get(n).add(by + (t.name ? ' ' + t.name : '')); } };
  const seen = new Set();
  const walk = (v, by, depth) => { if (!v || typeof v !== 'object' || depth > 7 || seen.has(v)) return; seen.add(v); if (v.isTexture) { say(v, by); return; } if (v.isObject3D || v.isBufferGeometry || ArrayBuffer.isView(v) || v instanceof Node) return; for (const k in v) { let x; try { x = v[k]; } catch { continue; } walk(x, by, depth + 1); } };
  g.scene.traverse((o) => { for (const m of [o.material].flat()) if (m) walk(m, o.name || o.parent?.name || m.name || o.type, 0); if (o.isSkinnedMesh && o.skeleton?.boneTexture) say(o.skeleton.boneTexture, 'bones'); });
  // What the scene does not name: the renderer's own list of textures says at least the kind and the file.
  for (const ref of g.renderer._textures?._tracked ?? []) { const t = ref.deref(); if (!t?.isTexture) continue; const i = t.image ?? {}, n = backend.get(t)?.texture?.__n; if (n && !names.has(n)) say(t, [i.src ? new URL(i.src).pathname : '', t.isCanvasTexture || i instanceof HTMLCanvasElement ? 'drawn in the page' : '', t.isRenderTargetTexture ? 'render target' : ''].join(' ').trim()); }
  return [...M.textures.values()].map((t) => ({ ...t, by: [...(names.get(t.n) ?? [])].slice(0, 3).join(', ') })).sort((a, b) => b.bytes - a.bytes);
})()`;
/** In the page: the buffers on the chip, by what they are for. */
const BUFFERS = `(() => { const out = {}; for (const b of window.__measure.buffers.values()) { const u = b.usage, k = u & 16 ? 'corner order' : u & 32 ? 'corners' : u & 128 ? 'storage' : u & 64 ? 'uniforms' : 'other'; (out[k] ??= { count: 0, bytes: 0 }).count++; out[k].bytes += b.bytes; } return out; })()`;

/** An empty page with a graphics chip asked for: what Chrome itself takes. */
async function empty(base) {
  const c = await chrome();
  try {
    const page = await c.open();
    await page.send('Page.navigate', { url: `${base}vehicles/vehicles.json` });
    await sleep(1500);
    await page.run('navigator.gpu.requestAdapter().then((a) => a.requestDevice()).then((d) => { window.d = d; })');
    await sleep(2000);
    const m = await raw(c.browser);
    return { page: m.page.total, chipProcess: m.chip.total };
  } finally { await c.close(); }
}

const site = await serve(arg('dir') ?? build());
try {
  const out = { level, runs: {}, empty: await empty(site.url) };
  const queue = ['', '', ...parts], work = async () => {
    for (let off; (off = queue.shift()) !== undefined; ) {
      const whole = off === '' && !out.runs.whole, name = off || (whole ? 'whole' : 'again');
      out.runs[name] = {};
      out.runs[name] = await stand(site.url, level, { off: off.replaceAll('+', ','), frames: 0, keep: name === 'whole' ? async (page) => ({ pictures: await page.run(PICTURES), buffers: await page.run(BUFFERS) }) : undefined });
    }
  };
  await Promise.all(Array.from({ length: atOnce() }, work));
  const all = out.runs.whole.memory, again = out.runs.again.memory;
  console.log(`An empty page: ${n(MB(total(out.empty)), 0)} MB\nThe whole game, ${level}: ${n(MB(total(all)), 0)} MB, and once more ${n(MB(total(again)), 0)} MB`);
  console.log('\nLeft out    saves in all    page  graphics | textures  buffers  objects  arrays  physics');
  const mean = (f) => (f(all) + f(again)) / 2;
  for (const p of parts) {
    const m = out.runs[p].memory, d = (f) => n(MB(mean(f) - f(m)), 8, 0);
    console.log(`${p.padEnd(Math.max(11, ...parts.map((x) => x.length)))} ${d(total)}     ${d((x) => x.page)} ${d((x) => x.chipProcess)}  | ${d((x) => x.textures)} ${d((x) => x.buffers)} ${d((x) => x.objects)} ${d((x) => x.arrays)} ${d((x) => x.wasm)}${out.runs[p].errors.length ? `  ERRORS: ${out.runs[p].errors[0].slice(0, 90)}` : ''}`);
  }
  const { pictures, buffers } = out.runs.whole.kept;
  console.log('\nOn the graphics chip, largest first (MB, points, format, used by)');
  for (const t of pictures.filter((t) => t.bytes > 1048576)) console.log(`${n(MB(t.bytes), 6, 1)}  ${t.w}×${t.h}${t.layers > 1 ? `×${t.layers}` : ''}${t.samples > 1 ? ` ${t.samples} samples` : ''}${t.mips > 1 ? ' +smaller' : ''}  ${t.format}${t.drawn ? ' drawn into' : ''}  ${t.by || t.label}`);
  console.log(`\nBuffers: ${Object.entries(buffers).map(([k, b]) => `${k} ${MB(b.bytes).toFixed(1)} MB in ${b.count}`).join(', ')}`);
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify(out, null, 1));
} finally { site.close(); }
