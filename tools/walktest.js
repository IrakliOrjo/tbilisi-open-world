// Test helper (not part of the game): how Sandro's walk measures in the running game.
export function sample(seconds = 5) {
  const g = window.game, h = g.character.visual.rig.humanoid, V = h.hips.position.constructor;
  const a = new V(), c = new V(), S = [], t0 = performance.now();
  g.auto.forward = 1;
  return new Promise((done) => {
    const tick = () => {
      h.left.foot.getWorldPosition(a); h.hips.getWorldPosition(c);
      const f = g.character.facing, p = g.character.position;
      S.push([(performance.now() - t0) / 1000, (a.x - c.x) * Math.sin(f) - (a.z - c.z) * Math.cos(f), c.y - p.y, Math.hypot(c.x - p.x, c.z - p.z)]);
      if (performance.now() - t0 < seconds * 1000) return requestAnimationFrame(tick);
      const s = S.filter((r) => r[0] > 1.2);
      let cycles = 0;
      for (let i = 1; i < s.length; i++) if (s[i - 1][1] < 0 && s[i][1] >= 0) cycles++;
      const span = s[s.length - 1][0] - s[0][0], L = s.map((r) => r[1]), H = s.map((r) => r[2]), D = s.map((r) => r[3]);
      const st = g.character.visual.report.states.walk;
      done({ clip: st.clip, seconds: +st.seconds.toFixed(2), clipSpeed: +st.speed.toFixed(2), stepsPerSecond: +((2 * cycles) / span).toFixed(2), reach: [+Math.min(...L).toFixed(2), +Math.max(...L).toFixed(2)], hipsBob: +(Math.max(...H) - Math.min(...H)).toFixed(3), hipsDrift: +Math.max(...D).toFixed(2), speed: +g.character.state.speed.toFixed(2) });
    };
    requestAnimationFrame(tick);
  });
}
