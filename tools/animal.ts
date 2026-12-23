// Pets: the check page for a dog or cat. On the left the model as its file
// has it, playing whichever animation is chosen; on the right the same animal
// as the street draws it (pack.ts), close up and further off, so a fault in
// the fitting or the baked poses shows at once.
// Open /tools/animal.html?animal=<folder name>.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { preparePictures } from '../src/game/pictures.ts';
import { listAnimals, loadAnimal } from '../src/game/animal.ts';
import { Pack } from '../src/game/pack.ts';
import type { Posed } from '../src/game/pack.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const list = await listAnimals();
  const id = params.get('animal') ?? list.dog?.[0] ?? list.cat?.[0];
  if (!id) { $('status').textContent = 'No animals yet: npm run add:animal -- model.glb --kind dog'; return; }
  $('id').textContent = id;
  const canvas = $<HTMLCanvasElement>('view');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  preparePictures(renderer);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xaebccb);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
  camera.position.set(2.2, 1.2, 2.6);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, 0.3, 0);
  orbit.update();
  scene.add(new THREE.HemisphereLight(0xcfe0f5, 0x77705f, 1.3));
  const sun = new THREE.DirectionalLight(0xfff2dd, 3);
  sun.position.set(-3, 6, 4);
  scene.add(sun);
  scene.add(new THREE.GridHelper(10, 20, 0x556070, 0x7f8b98));
  scene.add(new THREE.AxesHelper(1));
  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const animal = await loadAnimal(id);
  $('status').remove();
  $('name').textContent = animal.config.name;
  const box = new THREE.Box3().setFromObject(animal.root);
  const size = box.getSize(new THREE.Vector3());
  $('report').append(el('div', `${animal.config.kind} · file size ${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)} (x, y, z) · ${animal.mesh.skeleton.bones.length} bones · clips ${animal.config.clips.join(', ')}`, 'row'));
  if (animal.config.credit) $('report').append(el('div', animal.config.credit, 'row dim'));
  scene.add(animal.root);
  const skeleton = new THREE.SkeletonHelper(animal.root);
  skeleton.visible = false;
  scene.add(skeleton);
  const mixer = new THREE.AnimationMixer(animal.root);
  let playing: THREE.AnimationAction | null = null;
  const play = (clip: THREE.AnimationClip | null): void => {
    playing?.stop();
    playing = clip ? mixer.clipAction(clip).play() : null;
    if (!clip) animal.mesh.skeleton.pose();
  };
  const moves: [string, () => void][] = [['Rest pose', () => play(null)]];
  for (const [label, clip] of [['Idle', animal.idle], ['Walk', animal.walk], ['Run', animal.run]] as const) if (clip) moves.push([label, () => play(clip)]);
  $('moves').replaceChildren(...moves.map(([label, run]) => { const b = el('button', label); b.onclick = run; return b; }));
  $<HTMLInputElement>('bones').onchange = (e) => (skeleton.visible = (e.target as HTMLInputElement).checked);
  const slow = $<HTMLInputElement>('slow');

  // ---- on the right, as the street draws them: in a row, each doing something else, and a few further off
  const pack = await Pack.create(scene, id);
  const posed: Posed[] = [];
  const row: [string, number][] = [['looks about', 0], ['looks left', 1], ['looks right', 2], ['cowers', 3], ['asleep', 6], ['barks', 7], ['walks', 8], ['runs', 9], ['runs barking', 10], ['bigger, darker', 4], ['smaller, lighter', 5]];
  const still = { gait: 0, cycle: 0, sleep: 0, bark: 0 };
  row.forEach(([, k], i) => posed.push({ x: 2 + i * 1.1, y: 0, z: 0, heading: Math.PI / 2, phase: i * 0.37, look: 0, bow: 0, looks: k === 4 ? 7 + 8 * 6 : k === 5 ? 0 + 8 * 4 : 3, ...still }));
  for (let i = 0; i < 8; i++) posed.push({ x: 4 + i * 1.5, y: 26 + (i % 3) * 2, z: 0, heading: i * 0.8, phase: i, look: 0, bow: 0, looks: i * 9, ...still });
  $('report').append(el('div', `On the street: ${pack.triangles[0]} triangles near, ${pack.triangles[1]} far · idle ${pack.loop.toFixed(2)} s · right of the model, left to right: ${row.map(([label]) => label).join(', ')}`, 'row'));

  Object.assign(window, { check: { animal, scene, camera, renderer, orbit, play, mixer, pack, posed } });
  const timer = new THREE.Timer();
  let time = 0;
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 1 / 20) * (slow.checked ? 0.2 : 1);
    time += dt;
    mixer.update(dt);
    posed[0].look = Math.sin(time * 0.6);
    posed[1].look = 1;
    posed[2].look = -1;
    posed[3].bow = 1;
    posed[4].sleep = 1;
    posed[5].bark = 1;
    // Walking at 1.1 m/s, running at 5.4 (strides of 0.9 and 1.6 m, as strays.ts counts them).
    posed[6].gait = 1;
    posed[6].cycle = (time * 1.1 / 0.9) % 1;
    posed[7].gait = posed[8].gait = 2;
    posed[7].cycle = posed[8].cycle = (time * 5.4 / 1.6) % 1;
    posed[8].bark = 1;
    pack.draw(posed, camera, time);
    renderer.render(scene, camera);
  });
}

start().catch((err) => { console.error(err); $('status').textContent = String(err); });
