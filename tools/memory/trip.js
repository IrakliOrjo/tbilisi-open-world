// Run in the game's page (tools/memory/trip.mjs and dump.mjs do): a trip through the district without a driver.
(() => {
  // Hops along the longest named streets, 120 m every 3 s, there and back: streets load and unload as on a drive.
  const g = window.game, streets = g.world.overview.streets.filter((s) => s.kind === 'drive' && s.name);
  const length = (s) => { let d = 0; for (let i = 2; i < s.pts.length; i += 2) d += Math.hypot(s.pts[i] - s.pts[i - 2], s.pts[i + 1] - s.pts[i - 1]); return d; };
  const long = streets.map((s) => [length(s), s]).sort((a, b) => b[0] - a[0]).slice(0, 12).map((x) => x[1]);
  const stops = [];
  for (const s of long) {
    let since = 1e9;
    for (let i = 0; i + 3 < s.pts.length; i += 2) {
      const dx = s.pts[i + 2] - s.pts[i], dy = s.pts[i + 3] - s.pts[i + 1], d = Math.hypot(dx, dy);
      since += d;
      if (since >= 120) { since = 0; stops.push([s.pts[i], s.pts[i + 1], (Math.atan2(dx, dy) * 180) / Math.PI]); }
    }
  }
  const usable = stops.filter(([x, y]) => g.world.groundState(x, -y) !== 'none');
  window.T = { hops: 0, stops: usable.length, heap: [], tiles: [], errors: 0 };
  window.addEventListener('error', () => window.T.errors++);
  let i = 0;
  setInterval(() => { const [x, y, h] = usable[i++ % usable.length]; g.place(x, y, h); window.T.hops++; }, 3000);
  setInterval(() => { window.T.heap.push(Math.round(performance.memory.usedJSHeapSize / 1048576)); window.T.tiles.push(g.world.loadedTiles); }, 15000);
  return `${usable.length} stops on ${long.length} streets`;
})()
