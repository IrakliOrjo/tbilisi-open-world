// Phase 0, step 0.8: compare renderers on this machine.
// Scene: the grey-box district, then the same with a window-sized box on every
// storey of every wall, split into 256 m tiles — a stand-in for the facade kit
// that Phase 2 will add. The camera flies a fixed path so runs are comparable.
import { createEngine, rendererKindFromUrl } from '../src/engine/renderer.ts';
import { buildGreyboxScene } from '../src/world/greyboxScene.ts';
import { loadGreybox } from '../src/world/loadGreybox.ts';
import type { GbData } from '../src/shared/greybox.ts';

const WARMUP_S = 2, MEASURE_S = 8;
const TILE = 256;
const $ = (id: string): HTMLElement => document.getElementById(id)!;

interface Result { scene: string; fps: number; meanMs: number; p95Ms: number; cpuMs: number; triangles: number; calls: number }

/** One transform per window: [x, y, z, yaw]. Grouped by tile. */
function windowSpots(data: GbData): Map<string, number[]> {
  const tiles = new Map<string, number[]>();
  for (const b of data.buildings) {
    if (b.replaced || b.kind === 'part') continue;
    const f = b.outer;
    let area = 0;
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) area += f[j] * f[i + 1] - f[i] * f[j + 1];
    const sign = area >= 0 ? 1 : -1; // +1 when the ring runs counter-clockwise
    const floors = Math.max(1, Math.round((b.h - 0.8) / 3.1));
    for (let i = 0; i < f.length; i += 2) {
      const ax = f[i], ay = f[i + 1], j = (i + 2) % f.length;
      const dx = f[j] - ax, dy = f[j + 1] - ay;
      const len = Math.hypot(dx, dy);
      const n = Math.floor(len / 3.2);
      if (n < 1) continue;
      const nx = (dy / len) * sign, ny = (-dx / len) * sign; // outward, in map space
      const yaw = Math.atan2(dy, dx);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = ax + dx * t + nx * 0.06, y = ay + dy * t + ny * 0.06;
        const key = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
        let list = tiles.get(key);
        if (!list) tiles.set(key, (list = []));
        for (let s = 0; s < floors; s++) list.push(x, b.ground + 0.8 + (s + 0.55) * 3.1, -y, yaw);
      }
    }
  }
  return tiles;
}

async function run(): Promise<void> {
  const kind = rendererKindFromUrl();
  const canvas = $('view') as HTMLCanvasElement;
  const [{ data, hf }, engine] = await Promise.all([loadGreybox('vake'), createEngine(kind, canvas)]);
  const { THREE, renderer } = engine;
  $('kind').textContent = engine.label;
  const world = buildGreyboxScene(THREE, data, hf);
  world.labels.visible = false;
  renderer.shadowMap.enabled = true;
  const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 14000);
  // A fixed render size so results do not depend on the window.
  const W = 1600, H = 900;
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();

  // Windows, one instanced mesh per tile so off-screen tiles are culled as they will be in the game.
  const windows = new THREE.Group();
  const geo = new THREE.BoxGeometry(1.3, 1.6, 0.12);
  const mat = new THREE.MeshLambertMaterial({ color: 0x35475c });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  let windowCount = 0;
  for (const list of windowSpots(data).values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length / 4);
    for (let i = 0; i < list.length; i += 4) {
      q.setFromAxisAngle(up, list[i + 3]);
      m.compose(pos.set(list[i], list[i + 1], list[i + 2]), q, one);
      mesh.setMatrixAt(i / 4, m);
    }
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    windows.add(mesh);
    windowCount += list.length / 4;
  }
  windows.visible = false;
  world.scene.add(windows);

  // Camera path: a loop over the middle of the core area, alternating a high pass and a low pass.
  let cxm = 0, cym = 0;
  for (let i = 0; i < data.core.length; i += 2) { cxm += data.core[i] / (data.core.length / 2); cym += data.core[i + 1] / (data.core.length / 2); }
  const place = (t: number): void => {
    const a = t * 0.5;
    const radius = 650 + Math.sin(t * 0.37) * 250;
    const x = cxm + Math.cos(a) * radius, y = cym + Math.sin(a) * radius * 0.5;
    const height = 70 + (Math.sin(t * 0.8) * 0.5 + 0.5) * 260;
    camera.position.set(x, hf.sample(x, y) + height, -y);
    camera.lookAt(cxm, hf.sample(cxm, cym) + 15, -cym);
    world.focusShadows(cxm, hf.sample(cxm, cym), -cym, 900);
  };

  const measure = (label: string): Promise<Result> =>
    new Promise((resolveResult) => {
      const frames: number[] = [];
      let cpu = 0, start = 0, last = 0, tris = 0, calls = 0;
      const tick = (now: number): void => {
        if (!start) start = last = now;
        const t = (now - start) / 1000;
        place(t);
        const t0 = performance.now();
        renderer.render(world.scene, camera);
        const dt = performance.now() - t0;
        if (t > WARMUP_S) {
          frames.push(now - last);
          cpu += dt;
          const info = engine.frameInfo();
          tris = Math.max(tris, info.triangles);
          calls = Math.max(calls, info.calls);
        }
        last = now;
        $('status').textContent = `${label}: ${Math.max(0, WARMUP_S + MEASURE_S - t).toFixed(0)} s left`;
        if (t < WARMUP_S + MEASURE_S) requestAnimationFrame(tick);
        else {
          const sorted = [...frames].sort((a, b) => a - b);
          const mean = frames.reduce((a, b) => a + b, 0) / frames.length;
          resolveResult({
            scene: label, fps: 1000 / mean, meanMs: mean, p95Ms: sorted[Math.floor(sorted.length * 0.95)],
            cpuMs: cpu / frames.length, triangles: tris, calls,
          });
        }
      };
      requestAnimationFrame(tick);
    });

  const results: Result[] = [];
  results.push(await measure('Grey-box'));
  windows.visible = true;
  results.push(await measure(`Grey-box + ${(windowCount / 1000).toFixed(0)}k windows`));

  const table = $('results') as HTMLTableElement;
  table.innerHTML = '<tr><th>Scene</th><th>fps</th><th>mean ms</th><th>95% ms</th><th>CPU ms in render</th><th>triangles</th><th>draw calls</th></tr>';
  for (const r of results) {
    const tr = table.insertRow();
    for (const v of [r.scene, r.fps.toFixed(1), r.meanMs.toFixed(2), r.p95Ms.toFixed(2), r.cpuMs.toFixed(2), (r.triangles / 1e6).toFixed(2) + 'M', String(r.calls)]) {
      tr.insertCell().textContent = v;
    }
  }
  $('status').textContent = `Done at ${W}×${H}. The display caps fps at its refresh rate, so compare "CPU ms in render" and the 95% frame time.`;
  console.log('[bench] ' + JSON.stringify({ renderer: engine.label, windowCount, results }));
}

run().catch((err) => {
  console.error(err);
  $('status').textContent = `Benchmark failed: ${err instanceof Error ? err.message : String(err)}`;
  console.log('[bench] ' + JSON.stringify({ error: String(err) }));
});
