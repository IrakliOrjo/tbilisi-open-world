// Untracked test helper: one whole ride by teleport. answers: what to answer each question (index, or -1); stay: seconds to ride before going to the end (or 'story': until the story is told).
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const until = async (f, s) => { const t = performance.now(); while (!f() && performance.now() - t < s * 1000) await sleep(0.1); return f(); };
const go = (x, y, h) => { const g = window.game, z = -y; g.driving.place(x, g.world.heightAt(x, z) + 0.4, z, h); };
export async function ride(answers = [], stay = 3, before = null) {
  const g = window.game, R = g.rides, K = g.talk;
  R.forceLate = 'no'; R.wait = 0;
  if (!await until(() => R.stage === 'request', 20)) return { error: 'no request' };
  const q = R.request, out = { id: q.id, name: q.name, known: !!q.known }, from = K.log.length;
  R.accept();
  await until(() => R.stage === 'pickup', 5);
  const P = R.pickup; go(P.laneX - Math.sin(P.heading) * 4, P.laneY - Math.cos(P.heading) * 4, P.heading);
  if (!await until(() => R.stage === 'riding', 30)) return { ...out, error: 'never boarded: ' + R.stage };
  out.story = K.story && K.story.id;
  const t0 = performance.now(); let asked = 0;
  while (stay === 'story' ? !K.finished && performance.now() - t0 < 150000 : performance.now() - t0 < stay * 1000) {
    await sleep(0.1);
    if (!document.getElementById('reply').hidden) { await sleep(0.8); K.answer(answers[asked++] ?? -1); }
  }
  out.finished = K.finished;
  if (before) await before();
  const D = R.destination, ln = g.router.lane(D.x, D.y, 20); go(D.x, D.y, ln ? ln.heading : 0);
  await until(() => R.stage === 'free', 25);
  await sleep(1);
  out.end = R.stage; out.mood = K.mood; out.since = K.since; out.lines = K.log.slice(from); out.rated = K.last; out.rating = +R.rating.toFixed(2);
  return out;
}
