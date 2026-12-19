// Untracked test helper for step S5.3: one ride by teleport with an event forced.
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const until = async (f, s) => { const t = performance.now(); while (!f() && performance.now() - t < s * 1000) await sleep(0.1); return f(); };
const go = (x, y, h) => { const g = window.game, z = -y; g.driving.place(x, g.world.heightAt(x, z) + 0.4, z, h); };
// kind: the event; answers: replies to questions in turn; o.id: who asks; o.leave: drive off during the errand; o.phone: true/false answer.
export async function run(kind, answers = [], o = {}) {
  const g = window.game, R = g.rides, K = g.talk, E = g.events, out = { kind, steps: [] }, note = (s) => out.steps.push(`${((performance.now() - t0) / 1000).toFixed(0)}s ${s}`);
  const t0 = performance.now();
  R.forceLate = 'no'; R.wait = 0; R.forceId = o.id ?? null; E.force = kind; K.forceKind = 'plain';
  const msgs = []; const was = g.words.message.bind(g.words); g.words.message = (f, t, s) => { msgs.push(t); return was(f, t, s); };
  try {
    if (!await until(() => R.stage === 'request', 25)) return { ...out, error: 'no request' };
    const q = R.request, from = K.log.length; out.who = `${q.id} ${q.name}`; out.to = q.destination.street; out.trip = Math.round(q.trip);
    R.accept();
    await until(() => R.stage === 'pickup', 8);
    await sleep(1.5);
    out.plan = E.plan; out.companion = R.companion && R.companion.id;
    const P = R.pickup; go(P.laneX - Math.sin(P.heading) * 4, P.laneY - Math.cos(P.heading) * 4, P.heading);
    if (!await until(() => R.stage === 'riding', 40)) return { ...out, error: 'never boarded: ' + R.stage };
    note('riding'); out.seats = [R.passenger.riding && R.passenger.riding.seat, R.companion && R.companion.riding && R.companion.riding.seat];
    let asked = 0;
    const answering = (async () => { while (R.stage !== 'free' && R.stage !== 'request') { await sleep(0.2); if (!document.getElementById('reply').hidden) { await sleep(0.6); note('asked: ' + document.querySelector('#reply .question').textContent.slice(0, 30)); K.answer(answers[asked++] ?? -1); } } })();
    if (kind === 'redirect' || kind === 'wait') {
      // Drive: pretend the metres.
      R.metres = q.trip * 0.6;
      await until(() => asked > 0, 15); await sleep(3);
      if (kind === 'redirect') { await until(() => R.request.destination.street !== out.to, 8); out.newTo = R.request.destination.street; out.newTrip = R.request.trip; note('redirected'); }
      else if (answers[0] === 0) {
        out.objective = g.words.objectiveText;
        if (!await until(() => R.stage === 'errand', 10)) return { ...out, error: 'no errand', stage: R.stage };
        note('errand'); const seen = new Set();
        const t = performance.now();
        while (R.stage === 'errand' && performance.now() - t < 120000) { seen.add(R.away); await sleep(0.2); if (o.leave && R.away === 'gone') { const D = R.destination; go(D.x + 80, D.y + 80, 0); await sleep(1); } }
        out.phases = [...seen]; out.fareText = document.getElementById('fare').textContent; note('errand over: ' + R.stage); out.extra = R.extra;
      }
    }
    if (kind === 'couple') { await until(() => K.finished, 150); note('argued'); }
    if (R.stage === 'riding') {
      const D = R.destination, ln = g.router.lane(D.x, D.y, 20); go(D.x, D.y, ln ? ln.heading : 0);
      note('at destination');
      if (kind === 'wallet') {
        await until(() => R.stage !== 'riding', 30); note('after wallet: ' + R.stage + ' ' + R.away);
        const seen = new Set(), t = performance.now();
        while (R.stage === 'errand' && performance.now() - t < 90000) { seen.add(R.away); await sleep(0.2); if (o.leave && R.away === 'gone') { go(D.x + 80, D.y + 80, 0); await sleep(1); } }
        out.phases = [...seen];
      }
      await until(() => R.stage === 'free', 30);
    }
    note('free'); await sleep(1.5);
    if (kind === 'phone') {
      out.held = R.held;
      await until(() => E.phone && E.phone.phase === 'card', 25); note('card'); out.card = document.getElementById('errand').textContent;
      const A = E.phone.q.destination;
      if (o.phone !== false) { const ln = g.router.lane(A.laneX + 150, A.laneY + 100, 200); go(ln.x, ln.y, ln.heading); await sleep(1); }
      E.answer(o.phone !== false);
      if (o.phone !== false) {
        await until(() => E.phone && E.phone.phase === 'return', 8); out.objective = g.words.objectiveText; out.marker = !!E.phone.marker; await sleep(3); out.stillThere = !!E.phone;
        go(A.laneX, A.laneY, A.heading); await until(() => !E.phone, 10);
      }
      await sleep(1); out.heldAfter = R.held;
    }
    if (kind === 'wallet' && E.debts.length) { out.debt = { pays: E.debts[0].pays, left: Math.round(E.debts[0].left) }; E.debts[0].left = 1; await sleep(2.5); }
    await answering;
    const h = R.history[0];
    out.last = { name: h.name, end: h.end, fare: h.fare, net: h.net, tip: h.tip, stars: h.stars, review: h.review, to: h.to };
    out.mood = K.mood; out.lines = K.log.slice(from); out.msgs = msgs; out.happened = { ...E.happened }; out.lost = R.lost; out.stage = R.stage;
    return out;
  } finally { g.words.message = was; K.forceKind = null; R.forceId = null; }
}
export function start(name, f) { window.T = window.T || {}; window.T[name] = 'running'; f().then((r) => { window.T[name] = r; }, (e) => { window.T[name] = { error: String(e && e.stack || e) }; }); }
