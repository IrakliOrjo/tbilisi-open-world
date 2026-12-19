// Untracked test helper for step S5.4: one street hail by teleport. answers: replies at the window in turn; o.most: what they will pay (share of the meter's price); o.runner; o.chase: 'catch' | 'wait'.
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const until = async (f, s) => { const t = performance.now(); while (!f() && performance.now() - t < s * 1000) await sleep(0.1); return f(); };
const go = (x, y, h) => { const g = window.game, z = -y; g.driving.place(x, g.world.heightAt(x, z) + 0.4, z, h); };
export async function run(answers = [0], o = {}) {
  const g = window.game, R = g.rides, K = g.talk, H = g.hails, out = { answers, steps: [] }, t0 = performance.now(), note = (s) => out.steps.push(`${((performance.now() - t0) / 1000).toFixed(0)}s ${s}`);
  const msgs = []; const was = g.words.message.bind(g.words); g.words.message = (f, t, s) => { msgs.push(`${f}: ${t}`); return was(f, t, s); };
  R.setOnline(false); K.forceKind = 'plain'; g.events.force = null;
  H.forceRunner = !!o.runner; H.forceMost = o.most ?? null;
  try {
    await until(() => R.stage === 'free' && !R.held, 20);
    const from = K.log.length, money = g.money.amount ?? g.money.value ?? null, before = { ratings: R.ratings.length, paid: R.paid, lost: R.lost };
    out.moves = 0;
    for (let round = 0; round < 8 && !H.waving; round++) {
      for (let i = 0; i < 150 && !H.waving; i++) { const p = g.taxi.object.position; await H.wave(p.x, -p.z, g.taxi.heading); await sleep(0.02); }
      if (!H.waving) { const p = g.taxi.object.position, ln = g.router.lane(p.x + (Math.random() - 0.5) * 500, -p.z + (Math.random() - 0.5) * 500, 300); if (ln) { go(ln.x, ln.y, ln.heading); out.moves++; await sleep(4); } }
    }
    if (!H.waving) return { ...out, error: 'nobody waved' };
    const W = H.waving, q = W.q, P = q.pickup; out.who = `${q.id} ${q.name}`; out.offer = q.estimate; out.trip = Math.round(q.trip); out.to = q.destination.street; out.ka = q.destination.ka;
    out.ahead = Math.round(Math.hypot(P.laneX - g.taxi.object.position.x, P.laneY + g.taxi.object.position.z)); out.gesture = W.who.gestures.playing;
    note('waving');
    go(P.laneX - Math.sin(P.heading) * 4, P.laneY - Math.cos(P.heading) * 4, P.heading);
    let asked = 0; out.asked = [];
    const answering = (async () => { while (H.waving) { await sleep(0.2); const el = document.getElementById('reply'); if (!el.hidden) { await sleep(0.5); out.asked.push(el.textContent); K.answer(answers[asked++] ?? -1); await sleep(0.5); } } })();
    await until(() => !H.waving, 60); await answering;
    note('talk over: ' + R.stage);
    if (R.stage !== 'pickup' && R.stage !== 'boarding' && R.stage !== 'riding') { await sleep(1); return { ...out, taken: false, lines: K.log.slice(from), msgs, count: { ...H.count }, stage: R.stage, held: R.held }; }
    if (!await until(() => R.stage === 'riding', 30)) return { ...out, error: 'never boarded ' + R.stage };
    out.objective = g.words.objectiveText; out.fareText = document.getElementById('fare').textContent; note('riding');
    await sleep(2);
    const D = R.destination, ln = g.router.lane(D.x, D.y, 20); go(D.x, D.y, ln ? ln.heading : 0);
    if (o.runner) {
      if (!await until(() => H.chase, 20)) return { ...out, error: 'no chase', stage: R.stage };
      note('running'); out.chaseObjective = g.words.objectiveText;
      if (o.chase === 'catch') {
        g.driving.toggle(); await until(() => g.driving.stage === 'foot', 8); note('on foot');
        await sleep(2); const c = H.chase; out.runnerFar = c ? Math.round(Math.hypot(c.who.x - g.character.position.x, c.who.y + g.character.position.z)) : null; out.runnerWalking = c && c.who.walking;
        if (c) g.place(c.who.x + 1, c.who.y, 0);
        await until(() => !H.chase, 8); note('chase over'); await sleep(1);
        out.leashOff = true;
      } else { await until(() => !H.chase, 45); note('chase over'); }
    } else await until(() => R.stage === 'free', 30);
    await sleep(1.5);
    const h = R.history[0];
    out.last = { name: h.name, end: h.end, fare: h.fare, net: h.net, commission: h.commission, tip: h.tip, stars: h.stars, hail: h.hail, xp: h.xp };
    out.after = { ratings: R.ratings.length - before.ratings, paid: R.paid - before.paid, lost: R.lost - before.lost, held: R.held, stage: R.stage };
    out.lines = K.log.slice(from); out.msgs = msgs; out.count = { ...H.count };
    return out;
  } finally { g.words.message = was; K.forceKind = null; H.forceMost = null; }
}
