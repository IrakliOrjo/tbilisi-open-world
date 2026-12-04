// Phase 0 viewer: fly over the grey-box district to check streets, slopes and building masses.
import { createEngine, rendererKindFromUrl } from '../src/engine/renderer.ts';
import { FlyCamera } from '../src/engine/flyCamera.ts';
import { buildGreyboxScene } from '../src/world/greyboxScene.ts';
import type { ColorMode } from '../src/world/greyboxScene.ts';
import { StreetIndex, loadGreybox, toLonLat } from '../src/world/loadGreybox.ts';
import { SOURCE_COLORS, SOURCE_LABELS } from '../src/world/palette.ts';
import type { HeightSource } from '../src/shared/greybox.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const msg = $('msg');

async function start(): Promise<void> {
  const districtId = new URLSearchParams(location.search).get('district') ?? 'vake';
  msg.hidden = false;
  msg.textContent = 'Loading map data…';
  const canvas = $<HTMLCanvasElement>('view');
  const [{ data, hf }, engine] = await Promise.all([loadGreybox(districtId), createEngine(rendererKindFromUrl(), canvas)]);
  const { THREE, renderer } = engine;
  msg.textContent = 'Building the scene…';
  await new Promise((r) => requestAnimationFrame(r));

  const world = buildGreyboxScene(THREE, data, hf);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 14000);
  const fly = new FlyCamera(camera, { ground: (x, z) => hf.sample(x, -z), domElement: canvas });
  const streets = new StreetIndex(data);
  renderer.shadowMap.enabled = true;

  const resize = (): void => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  // ---- viewpoints and toggles
  const goTo = (i: number): void => {
    const v = data.viewpoints[i];
    if (!v) return;
    fly.walk = false;
    fly.place(v.x, v.y, v.height, v.heading, v.pitch);
  };
  const views = $('views');
  data.viewpoints.forEach((v, i) => {
    const b = document.createElement('button');
    b.textContent = `${i + 1} ${v.name}`;
    b.addEventListener('click', () => goTo(i));
    views.append(b);
  });
  const legend = $('legend');
  legend.innerHTML = (Object.keys(SOURCE_COLORS) as HeightSource[])
    .map((k) => `<span class="sw" style="background:${SOURCE_COLORS[k]}"></span>${SOURCE_LABELS[k]}`)
    .join('');
  // Scale reference: a 1.75 m person and a 4.5 m car, dropped in front of the camera with P.
  const scaleRef = new THREE.Group();
  const person = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.25, 4, 12), new THREE.MeshLambertMaterial({ color: 0xe8206a }));
  person.position.y = 0.875;
  const car = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.5), new THREE.MeshLambertMaterial({ color: 0x2f6fd0 }));
  car.position.set(2.4, 0.725, 0);
  person.castShadow = car.castShadow = true;
  scaleRef.add(person, car);
  scaleRef.visible = false;
  world.scene.add(scaleRef);
  const dropScaleRef = (): void => {
    const h = (fly.heading * Math.PI) / 180;
    // 8 m ahead when looking level; where the view meets the ground when looking down.
    const above = camera.position.y - hf.sample(camera.position.x, -camera.position.z);
    const ahead = fly.pitch < -15 ? Math.min(40, Math.max(4, above / Math.tan((-fly.pitch * Math.PI) / 180))) : 8;
    const x = camera.position.x + Math.sin(h) * ahead, z = camera.position.z - Math.cos(h) * ahead;
    scaleRef.position.set(x, hf.sample(x, -z) + 0.4, z);
    scaleRef.rotation.y = -h;
    scaleRef.visible = true;
  };

  let mode: ColorMode = 'plain';
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyH') {
      mode = mode === 'plain' ? 'source' : 'plain';
      world.setColorMode(mode);
      legend.hidden = mode === 'plain';
    } else if (e.code === 'KeyL') world.labels.visible = !world.labels.visible;
    else if (e.code === 'KeyO') world.sun.castShadow = !world.sun.castShadow;
    else if (e.code === 'KeyG') {
      fly.walk = !fly.walk;
      if (fly.walk && fly.pitch < -10) fly.pitch = -5; // look ahead, not at your feet
    }
    else if (e.code === 'KeyP') dropScaleRef();
    else if (/^Digit[1-9]$/.test(e.code)) goTo(Number(e.code.slice(5)) - 1);
  });

  $('district').textContent = `${data.district.name.ka} · ${data.district.name.en}`;
  goTo(0);
  msg.hidden = true;

  // ---- frame loop
  const where = $('where'), posEl = $('pos'), perf = $('perf');
  let last = performance.now(), hudAt = 0, frames = 0, frameMsSum = 0;
  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    frameMsSum += now - last;
    last = now;
    frames++;
    fly.update(dt);
    const p = camera.position;
    // Aim the shadow area at the ground the camera is looking at, and widen it with distance.
    const above = p.y - hf.sample(p.x, -p.z);
    const pitchRad = (fly.pitch * Math.PI) / 180, headRad = (fly.heading * Math.PI) / 180;
    const reach = Math.min(1800, fly.pitch < -3 ? above / Math.tan(-pitchRad) : 250);
    const fx = p.x + Math.sin(headRad) * reach, fz = p.z - Math.cos(headRad) * reach;
    world.focusShadows(fx, hf.sample(fx, -fz), fz, Math.min(1800, Math.max(450, Math.hypot(reach, above) * 0.9)));
    world.updateLabels(p);
    renderer.render(world.scene, camera);
    if (now - hudAt > 300) {
      const [lon, lat] = toLonLat(data, p.x, -p.z);
      const near = streets.nearest(p.x, -p.z);
      where.textContent = near && near.dist < 120 ? `${near.name}${near.nameEn ? ' · ' + near.nameEn : ''}` : '';
      posEl.textContent =
        `${lat.toFixed(5)}, ${lon.toFixed(5)} · ground ${hf.sample(p.x, -p.z).toFixed(0)} m · ` +
        `${fly.walk ? 'walking' : above.toFixed(0) + ' m up'} · heading ${fly.heading.toFixed(0)}°`;
      const info = engine.frameInfo();
      const ms = frameMsSum / frames;
      perf.textContent = `${engine.label} · ${(1000 / ms).toFixed(0)} fps · ${(info.triangles / 1e6).toFixed(2)}M triangles · ${info.calls} draw calls`;
      hudAt = now;
      frames = 0;
      frameMsSum = 0;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

start().catch((err) => {
  console.error(err);
  msg.hidden = false;
  msg.textContent = `Could not start: ${err instanceof Error ? err.message : String(err)}`;
});
