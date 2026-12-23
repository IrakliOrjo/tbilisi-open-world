// The check page for a car made from a model file (npm run add:vehicle): its body with the wheels
// the import cut free, put back where the game puts them, rolling and steering, so a wheel cut too
// much or too little, or a wheel that wobbles off its hub, shows at once.
// Open /tools/vehicle.html?vehicle=<folder name>.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAR_SHAPES, Cars } from '../src/game/cars.ts';
import { STAND_IN, loadFigure } from '../src/game/figure/load.ts';
import type { Figure } from '../src/game/figure/load.ts';
import { tuckLegs } from '../src/game/figure/humanoid.ts';
import { StreetEnvironment } from '../src/game/streetEnvironment.ts';
import { preparePictures } from '../src/game/pictures.ts';
import { loadVehicles } from '../src/game/vehicles.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const canvas = $<HTMLCanvasElement>('view');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  preparePictures(renderer);
  const all = await loadVehicles();
  const v = all.find((m) => m.id === params.get('vehicle')) ?? all[0];
  if (!v) { $('status').textContent = 'No cars yet: npm run add:vehicle -- model.glb --length 4.8'; return; }
  $('id').textContent = v.id;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xaebccb);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
  camera.position.set(5.5, 2.4, -5);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, 0.8, 0);
  orbit.update();
  const sky = new THREE.HemisphereLight(0xcfe0f5, 0x77705f, 1.3);
  scene.add(sky);
  const sun = new THREE.DirectionalLight(0xfff2dd, 3);
  sun.position.set(-3, 6, 4);
  scene.add(sun);
  scene.add(new THREE.GridHelper(20, 40, 0x556070, 0x7f8b98));
  scene.add(new THREE.AxesHelper(3));
  const person = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.36), new THREE.MeshStandardMaterial({ color: 0x8a6d55 }));
  person.position.set(-1.6, 0.9, 0);
  scene.add(person);
  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  // As the game draws the car you drive: the same materials (gloss, sky in the paint, lamps) and its drawn wheels.
  // In the light of a street at three in the afternoon, as the game shows it.
  const sunDirection = new THREE.Vector3(-0.5, 0.75, 0.45).normalize();
  sun.position.copy(sunDirection).multiplyScalar(8);
  const environment = new StreetEnvironment(renderer, { hours: 15, sunDirection, sun: { color: new THREE.Color(1, 0.95, 0.9) } });
  const cars = new Cars(scene, all, environment.texture), c = v.config, parts = cars.makeLive(v.body, 0, 0);
  scene.add(parts.body);
  // Front left, front right, back left, back right, as the driving has them.
  const wheels = parts.wheels.map((w, i) => {
    w.userData.at = new THREE.Vector3((i % 2 ? 1 : -1) * c.track, c.wheel, c.axles[i < 2 ? 0 : 1]);
    scene.add(w);
    return w;
  });
  $('status').remove();
  $('name').textContent = c.name;
  const tri = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  const line = (text: string, dim = false): void => { const d = document.createElement('div'); d.className = dim ? 'row dim' : 'row'; d.textContent = text; $('report').append(d); };
  line(`${c.length} × ${(2 * c.halfWidth).toFixed(2)} × ${c.height.toFixed(2)} m · wheelbase ${(c.axles[1] - c.axles[0]).toFixed(2)} m · tyres ${(2 * c.wheel).toFixed(2)} m · track ${(2 * c.track).toFixed(2)} m · ${c.mass} kg`);
  line(`${tri(v.shell)} triangles in the body, ${tri(wheels[0].geometry)} in a drawn wheel · one car in ${Math.round(1 / Math.max(c.share, 1e-6))} in the street`);
  if (c.credit) line(c.credit, true);

  const roll = $<HTMLInputElement>('roll'), steer = $<HTMLInputElement>('steer'), apart = $<HTMLInputElement>('apart');
  // At night: the street dark, the lamps lit, and the brake lights when asked for.
  const night = $<HTMLInputElement>('night'), brake = $<HTMLInputElement>('brake'), day = scene.background.clone();
  const lamps = (): void => {
    const dark = night.checked;
    sky.intensity = dark ? 0.12 : 1.3;
    sun.intensity = dark ? 0.08 : 3;
    (scene.background as THREE.Color).copy(dark ? new THREE.Color(0x0b1018) : day);
    cars.setLamps(parts, dark, brake.checked);
  };
  night.addEventListener('change', lamps);
  brake.addEventListener('change', lamps);
  // Step 12.5: people in the seats, seen through the glass: the driver, the front passenger and, where there are rear seats, two behind.
  const shape = CAR_SHAPES[v.body], seated: Figure[] = [];
  const seats = $<HTMLInputElement>('seats');
  const sit = async (): Promise<void> => {
    if (seated.length) { for (const f of seated) f.object.visible = seats.checked; return; }
    const places: [number, number][] = [[-0.36, shape.seat], [0.36, shape.seat]];
    if (shape.rear !== null) places.push([-0.36, shape.rear], [0.36, shape.rear]);
    for (const [x, z] of places) {
      const f = await loadFigure(STAND_IN);
      f.object.position.set(x, shape.sit, z);
      f.animator.hold('drive', 0);
      scene.add(f.object);
      seated.push(f);
    }
  };
  seats.addEventListener('change', () => { void sit(); });
  if (seats.checked) void sit();
  Object.assign(window, { check: { v, scene, camera, renderer, orbit, wheels, shape, seated } });
  const timer = new THREE.Timer();
  let time = 0, turned = 0;
  const q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 1 / 20);
    time += dt;
    // Rolling forward at 2 m/s: towards −z, so the tops of the wheels go forward.
    if (roll.checked) turned += (2 * dt) / c.wheel;
    const lock = steer.checked ? Math.sin(time * 0.8) * 0.5 : 0;
    wheels.forEach((w, i) => {
      w.position.copy(w.userData.at as THREE.Vector3);
      if (apart.checked) w.position.x += (i % 2 ? 1 : -1) * 1.2;
      w.quaternion.setFromAxisAngle(Y, i < 2 ? -lock : 0).multiply(q.setFromAxisAngle(X, -turned));
    });
    for (const f of seated) { f.animator.update(dt, { speed: 0, running: false, grounded: true, verticalSpeed: 0 }); tuckLegs(f.rig.humanoid, true); }
    renderer.render(scene, camera);
  });
}

start().catch((err) => { console.error(err); $('status').textContent = String(err); });
