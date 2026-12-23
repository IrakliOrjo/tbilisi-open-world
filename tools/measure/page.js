// Runs in the game's page before anything of the game does: counts what is made on the graphics chip, and makes
// chance repeat itself, so that two runs have the same cars and people.
(() => {
  let seed = 7;
  Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const M = (window.__measure = { textures: new Map(), buffers: new Map(), wasm: [], peak: 0, frames: null });
  // ---- the physics engine's own memory
  const keep = (r) => { for (const v of Object.values((r.instance ?? r).exports ?? {})) if (v instanceof WebAssembly.Memory) M.wasm.push(v); return r; };
  const a = WebAssembly.instantiate, b = WebAssembly.instantiateStreaming;
  WebAssembly.instantiate = (...x) => a.apply(WebAssembly, x).then(keep);
  if (b) WebAssembly.instantiateStreaming = (...x) => b.apply(WebAssembly, x).then(keep);
  // ---- textures and buffers on the graphics chip: each counted from its making to its end (destroyed, or let go by the page)
  const PER = { r8unorm: 1, rg8unorm: 2, r16float: 2, r32float: 4, r32uint: 4, rgba8unorm: 4, 'rgba8unorm-srgb': 4, bgra8unorm: 4, 'bgra8unorm-srgb': 4, rgb10a2unorm: 4, rg11b10ufloat: 4, rg16float: 4, rgb9e5ufloat: 4, rgba16float: 8, rg32float: 8, rgba32float: 16, depth16unorm: 2, depth24plus: 4, 'depth24plus-stencil8': 4, depth32float: 4 };
  const PACKED = { 'bc1-rgba-unorm': 0.5, 'bc4-r-unorm': 0.5, 'bc5-rg-unorm': 1, 'bc7-rgba-unorm': 1, 'bc3-rgba-unorm': 1, 'etc2-rgb8unorm': 0.5, 'etc2-rgba8unorm': 1, 'astc-4x4-unorm': 1 };
  let next = 0;
  const gone = new FinalizationRegistry(([map, n]) => map.delete(n));
  const count = (map, object, record) => {
    const n = ++next;
    record.n = n;
    map.set(n, record);
    object.__n = n;
    gone.register(object, [map, n]);
    const destroy = object.destroy;
    object.destroy = function () { map.delete(n); return destroy.call(this); };
    return object;
  };
  const Device = window.GPUDevice?.prototype;
  if (Device) {
    const createTexture = Device.createTexture, createBuffer = Device.createBuffer;
    Device.createTexture = function (d) {
      const s = d.size, w = s.width ?? s[0], h = s.height ?? s[1] ?? 1, layers = s.depthOrArrayLayers ?? s[2] ?? 1, mips = d.mipLevelCount ?? 1, samples = d.sampleCount ?? 1;
      const per = PER[d.format] ?? PACKED[d.format.replace('-srgb', '')] ?? (M.unknown = d.format, 4);
      let points = 0;
      for (let m = 0; m < mips; m++) points += Math.max(1, w >> m) * Math.max(1, h >> m);
      return count(M.textures, createTexture.call(this, d), { w, h, layers, mips, samples, format: d.format, label: d.label ?? '', drawn: !!(d.usage & 16), bytes: points * layers * samples * per });
    };
    Device.createBuffer = function (d) { return count(M.buffers, createBuffer.call(this, d), { bytes: d.size, usage: d.usage, label: d.label ?? '' }); };
  }
  const sum = (map) => { let n = 0; for (const r of map.values()) n += r.bytes; return n; };
  M.chip = () => ({ textures: sum(M.textures), textureCount: M.textures.size, buffers: sum(M.buffers), bufferCount: M.buffers.size });
  // ---- frames: the time from one to the next, the processor's share, and what was drawn
  M.watch = () => {
    const g = window.game, F = (M.frames = { whole: [], busy: [], triangles: 0, draws: 0 }), id = (M.watching = {});
    let last = 0;
    const tick = (now) => {
      if (M.watching !== id) return;
      if (last) { F.whole.push(now - last); F.triangles += g.renderer.info.render.triangles; F.draws += g.renderer.info.render.drawCalls; }
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  M.read = () => {
    M.watching = null;
    const F = M.frames, w = [...F.whole].sort((x, y) => x - y), n = w.length;
    return { frames: n, mean: w.reduce((x, y) => x + y, 0) / n, median: w[n >> 1], slow: w[Math.floor(n * 0.95)], worst: w[n - 1], triangles: F.triangles / n, draws: F.draws / n };
  };
})();
