// Untracked helper: records a ride as a 9:16 video for a reel. The picture is the game's canvas, the sound is the
// game's own mix (taken after the limiter), the subtitles and the reply choices are drawn into the picture.
// The taxi is driven by a simple follow-the-route pilot (pursuit of a point ahead on router.find's way).
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const until = async (f, s) => { const t = performance.now(); while (!f() && performance.now() - t < s * 1000) await sleep(0.1); return f(); };
const W = 1080, H = 1920;
export const marks = [];
let rec = null, t0 = 0;
const mark = (what) => { marks.push({ t: +((performance.now() - t0) / 1000).toFixed(2), what }); };

// ---- the pilot ----
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const pose = () => {
  const v = window.game.taxi, p = v.body.translation(), l = v.body.linvel(), h = v.heading;
  return { x: p.x, y: -p.z, h, speed: l.x * Math.sin(h) - l.z * Math.cos(h) };
};
export const pilot = { on: false, cruise: 9, log: [] };
export async function drive(tx, ty, o = {}) {
  const g = window.game, a = g.auto, cruise = o.cruise ?? pilot.cruise;
  let P = pose();
  const way = g.router.find(P.x, P.y, tx, ty, true, P.h);
  if (!way) return 'no way';
  const pts = [];
  for (let i = 0; i < way.pts.length; i += 3) pts.push([way.pts[i], way.pts[i + 1]]);
  pts.push([tx, ty]);
  // Metres along the way at each point.
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  let total = along[along.length - 1];
  const at = (s) => { let i = 1; while (i < pts.length - 1 && along[i] < s) i++; const k = (s - along[i - 1]) / Math.max(1e-6, along[i] - along[i - 1]); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * Math.min(1, k), pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * Math.min(1, k)]; };
  let s = 0;
  pilot.on = true;
  const stopIn = o.stopIn ?? 0;
  const tStart = performance.now();
  while (pilot.on) {
    await sleep(0.03);
    P = pose();
    // Progress: the nearest point of the way a little ahead of the last.
    let best = s, bd = Infinity;
    for (let q = s; q <= Math.min(total, s + 25); q += 0.5) { const [x, y] = at(q); const d = Math.hypot(x - P.x, y - P.y); if (d < bd) { bd = d; best = q; } }
    s = best;
    if (o.shorten && o.shorten()) { o.shorten = null; total = Math.min(total, s + (o.shortTo ?? 70)); const [ex, ey] = at(total); o.onShorten?.(ex, ey); }
    const left = total - stopIn - s;
    if (left < 1.2 && Math.abs(P.speed) < 0.4) break;
    if (performance.now() - tStart > (o.limit ?? 300) * 1000) break;
    const look = 5 + Math.max(0, P.speed) * 0.9;
    const [lx, ly] = at(s + look);
    const err = wrap(Math.atan2(lx - P.x, ly - P.y) - P.h);
    a.right = Math.max(-1, Math.min(1, err * 2.2));
    // Slow for bends ahead: the turn between here and 25 m on.
    let bend = 0;
    for (let q = 6; q <= 26; q += 4) { const [ax, ay] = at(s + q - 4), [bx, by] = at(s + q), [cx, cy] = at(s + q + 4); bend = Math.max(bend, Math.abs(wrap(Math.atan2(cx - bx, cy - by) - Math.atan2(bx - ax, by - ay)))); }
    let target = Math.min(cruise, Math.max(3.5, cruise * (1 - bend * 1.6)), Math.abs(err) > 0.5 ? 4 : 99);
    target = Math.min(target, Math.sqrt(2 * 1.6 * Math.max(0, left)));
    // Cars ahead in the lane: keep back from them.
    for (const c of window.game.population?.traffic?.cars ?? []) {
      const dx = c.x - P.x, dy = c.y - P.y, f = dx * Math.sin(P.h) + dy * Math.cos(P.h), side = Math.abs(dx * Math.cos(P.h) - dy * Math.sin(P.h));
      if (f > 0 && f < 22 && side < 2.4) target = Math.min(target, Math.max(0, (f - 8) * 0.7));
    }
    const dv = target - P.speed;
    a.forward = dv > 0 ? Math.min(1, dv * 0.35) : Math.max(-1, dv * 0.6);
    if (left < 0.8) a.forward = P.speed > 0.2 ? -0.6 : 0;
  }
  a.forward = 0; a.right = 0; pilot.on = false;
  return 'arrived';
}

// ---- the recorder ----
const wrapText = (ctx, text, max) => {
  const words = text.split(' '), lines = [];
  let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > max && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
};
function drawSub(ctx) {
  const sub = document.getElementById('subtitle');
  if (sub && !sub.hidden) {
    const who = sub.querySelector('.who')?.textContent ?? '';
    const text = sub.textContent.slice(who.length).trim();
    ctx.textAlign = 'center';
    ctx.font = '800 62px "Noto Sans Georgian", "Helvetica Neue", sans-serif';
    const lines = wrapText(ctx, text, W - 140);
    const lh = 80, top = H * 0.36 - (lines.length * lh) / 2;
    if (who) {
      ctx.font = '800 46px "Noto Sans Georgian", "Helvetica Neue", sans-serif';
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineJoin = 'round';
      ctx.strokeText(who, W / 2, top - 30); ctx.fillStyle = '#f2c14e'; ctx.fillText(who, W / 2, top - 30);
    }
    ctx.font = '800 62px "Noto Sans Georgian", "Helvetica Neue", sans-serif';
    lines.forEach((l, i) => {
      const y = top + 50 + i * lh;
      ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.lineJoin = 'round';
      ctx.strokeText(l, W / 2, y); ctx.fillStyle = '#fff'; ctx.fillText(l, W / 2, y);
    });
  }
  const rep = document.getElementById('reply');
  if (rep && !rep.hidden) {
    const q = rep.querySelector('.question')?.textContent ?? '';
    const opts = [...rep.children].slice(1).map((c) => c.textContent.trim());
    ctx.textAlign = 'left';
    ctx.font = '700 44px "Noto Sans Georgian", "Helvetica Neue", sans-serif';
    const x = 90, w = W - 180, h = 70 + opts.length * 66 + (q ? 60 : 0), y = H * 0.12;
    ctx.fillStyle = 'rgba(12,16,22,0.78)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 28); ctx.fill();
    let yy = y + 66;
    if (q) { ctx.fillStyle = '#f2c14e'; ctx.fillText(q, x + 36, yy); yy += 62; }
    opts.forEach((o) => { ctx.fillStyle = '#fff'; ctx.fillText(o, x + 36, yy); yy += 66; });
  }
}
export const title = { text: ['ბებომ ტაქსისტს', 'საცოლე უპოვა'], from: 0.3, to: 5.5 };
function drawTitle(ctx, t) {
  if (t < title.from || t > title.to) return;
  const a = Math.min(1, (t - title.from) / 0.3, (title.to - t) / 0.4);
  ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center';
  ctx.font = '900 92px "Noto Sans Georgian", "Helvetica Neue", sans-serif';
  title.text.forEach((l, i) => {
    const y = H * 0.24 + i * 112;
    const w = ctx.measureText(l).width + 60;
    ctx.fillStyle = '#f2c14e'; ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, y - 86, w, 112, 18); ctx.fill();
    ctx.fillStyle = '#14181f'; ctx.fillText(l, W / 2, y);
  });
  ctx.restore();
}
export function start() {
  const g = window.game, src = g.renderer.domElement;
  const out = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = out.getContext('2d');
  const draw = () => {
    if (!rec) return;
    const k = Math.max(W / src.width, H / src.height), dw = src.width * k, dh = src.height * k;
    ctx.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
    drawSub(ctx);
    drawTitle(ctx, (performance.now() - t0) / 1000);
    requestAnimationFrame(draw);
  };
  const ac = g.sound.ctx, dest = ac.createMediaStreamDestination();
  g.sound.analyser.connect(dest);
  const stream = new MediaStream([...out.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const chunks = [];
  const mr = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 14e6, audioBitsPerSecond: 192000 });
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec = { mr, chunks, dest };
  t0 = performance.now(); marks.length = 0;
  mr.start(1000);
  requestAnimationFrame(draw);
  return { audio: ac.state, src: `${src.width}x${src.height}` };
}
let blob = null;
export async function stop() {
  const r = rec; rec = null;
  await new Promise((res) => { r.mr.onstop = res; r.mr.stop(); });
  window.game.sound.analyser.disconnect(r.dest);
  blob = new Blob(r.chunks, { type: 'video/webm' });
  return blob.size;
}
export async function piece(i, size = 8 << 20) {
  const b = blob.slice(i * size, (i + 1) * size);
  if (!b.size) return '';
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let j = 0; j < buf.length; j += 0x8000) s += String.fromCharCode(...buf.subarray(j, j + 0x8000));
  return btoa(s);
}

// ---- the ride ----
export async function ride(answers = [0, 0]) {
  const g = window.game, R = g.rides, K = g.talk;
  R.forceLate = 'no'; R.wait = 0;
  if (!await until(() => R.stage === 'request', 30)) return { error: 'no request: ' + R.stage };
  // (No event on this ride: the roll that picks one is made on accepting, and a high roll picks none.)
  const roll = Math.random; Math.random = () => 0.9999; try { R.accept(); } finally { Math.random = roll; }
  g.events.plan = null;
  await until(() => R.stage === 'pickup', 5);
  g.events.plan = null;
  const Pk = R.pickup;
  // Start some 70 m back along the kerb lane, and drive up to her.
  const back = 70, sx = Pk.laneX - Math.sin(Pk.heading) * back, sy = Pk.laneY - Math.cos(Pk.heading) * back;
  const ln = g.router.lane(sx, sy, 30) ?? { x: sx, y: sy, heading: Pk.heading };
  g.driving.place(ln.x, g.world.heightAt(ln.x, -ln.y) + 0.4, -ln.y, ln.heading);
  await sleep(5);
  start(); mark('start');
  await sleep(1);
  mark('drive to pickup');
  await drive(Pk.laneX, Pk.laneY, { cruise: 8 });
  mark('at pickup');
  if (!await until(() => R.stage === 'riding', 40)) { mark('never boarded ' + R.stage); return { error: 'never boarded', marks }; }
  mark('riding: ' + (K.story && K.story.id));
  let asked = 0, busy = false;
  const answer = setInterval(() => { if (!document.getElementById('reply').hidden && !busy) { busy = true; setTimeout(() => { mark('answer ' + answers[asked]); K.answer(answers[asked++] ?? 0); busy = false; }, 1800); } }, 100);
  const D = R.destination;
  // When the story is told, the ride ends some 70 m on, wherever that is.
  const driving = drive(D.x, D.y, { cruise: 9, limit: 400, shorten: () => K.finished, shortTo: 80, onShorten: (x, y) => { R.destination = { x, y, street: D.street }; mark('shortened'); } });
  const told = until(() => K.finished, 400).then(() => mark('story told'));
  await driving;
  mark('at destination');
  await until(() => R.stage === 'free', 30);
  mark('free');
  await sleep(1);
  await until(() => document.getElementById('subtitle').hidden, 15);
  await sleep(1.5);
  clearInterval(answer);
  const size = await stop();
  return { size, marks, log: K.log.slice(-40) };
}
