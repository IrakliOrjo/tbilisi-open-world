// Step 5.4: the check page for a character. It loads one the same way the
// game does and puts it on a moving floor, so you can see at a glance whether
// the size is right, the bones were recognised, each state has an animation,
// and the feet keep up with the ground.
// Open /tools/character.html?character=<folder name>.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CharacterState } from '../src/game/character.ts';
import { STATES } from '../src/game/figure/animator.ts';
import type { StateName } from '../src/game/figure/animator.ts';
import { preparePictures } from '../src/game/pictures.ts';
import { defaultCharacter, loadFigure } from '../src/game/figure/load.ts';
import type { Figure } from '../src/game/figure/load.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

/** A floor of metre squares, every fifth line heavier. */
function floorTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 500;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8f9aa6';
  g.fillRect(0, 0, 500, 500);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    g.fillStyle = (i + j) % 2 ? '#98a3ae' : '#8a95a1';
    g.fillRect(i * 100 + 1, j * 100 + 1, 98, 98);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8); // the floor is 40 m across: one picture covers 5 m
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const STATE_LABEL: Record<StateName, string> = {
  idle: 'Standing', walk: 'Walk', run: 'Run', sprint: 'Sprint', jump: 'Jump', fall: 'In the air', land: 'Landing',
  enterCar: 'Sitting down (car)', exitCar: 'Getting up (car)', drive: 'Driving',
  pistolIdle: 'Pistol in hand', aim: 'Aiming', aimUp: 'Aiming up', aimDown: 'Aiming down', shoot: 'Firing', reload: 'Reloading',
  guard: 'Fists up', jab: 'Punch (jab)', cross: 'Punch (cross)', hitChest: 'Hit in the chest', hitHead: 'Hit in the head',
  die: 'Falling down', crouch: 'Crouching',
};

function showReport(figure: Figure): void {
  const r = figure.report;
  $('name').textContent = r.name;
  const box = $('report');
  box.replaceChildren();
  box.append(el('div', `${r.model} · ${r.height.toFixed(2)} m tall${r.scale === 1 ? '' : ` (file scaled ×${r.scale.toPrecision(3)})`} · ${r.triangles.toLocaleString('en')} triangles · ${r.boneCount} bones`, 'row'));
  for (const note of r.notes) box.append(el('div', note, 'note'));

  const table = el('table');
  const head = el('tr');
  for (const h of ['State', 'Clip', 'From', 'Length', 'Drawn for']) head.append(el('th', h));
  table.append(head);
  for (const state of STATES) {
    const s = r.states[state];
    const row = el('tr');
    row.append(el('td', STATE_LABEL[state]), el('td', s ? s.clip : 'none'), el('td', s ? s.from : ''), el('td', s ? `${s.seconds.toFixed(2)} s` : '', 'num'), el('td', s?.speed ? `${s.speed.toFixed(2)} m/s` : '', 'num'));
    if (!s) row.className = 'dim';
    table.append(row);
  }
  box.append(table);

  const bones = el('details');
  bones.append(el('summary', r.bones ? `Body parts recognised: ${r.bones.length}` : 'Body parts: not recognised'));
  if (r.bones) {
    const t = el('table');
    for (const [part, bone] of r.bones) { const row = el('tr'); row.append(el('td', part), el('td', bone, 'mono')); t.append(row); }
    bones.append(t);
  }
  box.append(bones);
}

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const id = params.get('character') ?? (await defaultCharacter());
  $('id').textContent = id;
  // The walk chooser: ?walk=<name> tries one of the walks on this character, whatever its character.json says.
  const WALKS: Record<string, { label: string; change: Parameters<typeof loadFigure>[1] }> = {
    own: { label: '1. Meshy default', change: { animationFiles: [], animations: { walk: id } } },
    plain: { label: '2. Old one (game walk)', change: { animationFiles: ['../standin/model.glb'], animations: { walk: 'Walk_Loop' } } },
    quick: { label: '3. Quick Walk', change: { animationFiles: ['../../walks/quick-walk.glb'], animations: { walk: 'quick-walk' } } },
    'quick-steady': { label: '4. Quick Walk, hips steadied', change: { animationFiles: ['../../walks/quick-walk.glb'], animations: { walk: { clip: 'quick-walk', sway: 0.35 } } } },
    'walking-2': { label: '5. Walking 2', change: { animationFiles: ['../../walks/walking-2.glb'], animations: { walk: 'walking-2' } } },
    casual: { label: '6. Casual Walk', change: { animationFiles: ['../../walks/casual-walk.glb'], animations: { walk: 'casual-walk' } } },
    stylish: { label: '7. Stylish Walk', change: { animationFiles: ['../../walks/stylish-walk.glb'], animations: { walk: 'stylish-walk' } } },
  };
  // The same for the run: ?run=<name>. The sprint takes the same clip, so that nothing else is mixed into it.
  const both = (file: string, clip: string): Parameters<typeof loadFigure>[1] => ({ animationFiles: [file], animations: { walk: id, run: clip, sprint: clip } });
  const RUNS: Record<string, { label: string; change: Parameters<typeof loadFigure>[1] }> = {
    old: { label: 'A. Old one (game run)', change: { animations: { walk: id } } },
    meshy: { label: 'B. Meshy default', change: both('../gizha/gizha.glb', 'Running') },
    'run-2': { label: 'C. Run 2', change: both('../../walks/run-2.glb', 'run-2') },
    'run-3': { label: 'D. Run 3', change: both('../../walks/run-3.glb', 'run-3') },
    'run-fast': { label: 'E. Run Fast', change: both('../../walks/run-fast.glb', 'run-fast') },
  };
  const run = params.get('run');
  const walk = run ? null : params.get('walk');
  const bar = el('div');
  bar.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);display:flex;gap:6px;flex-wrap:wrap;justify-content:center;z-index:5';
  for (const [key, w] of Object.entries(WALKS)) {
    const a = el('a', w.label);
    a.href = `?character=${id}&walk=${key}`;
    a.style.cssText = `padding:6px 10px;border-radius:6px;font:600 13px system-ui;text-decoration:none;color:#fff;background:${key === walk ? '#d9622b' : 'rgba(20,28,36,0.8)'}`;
    bar.append(a);
  }
  bar.append(Object.assign(el('div'), { style: 'flex-basis:100%;height:0' }));
  for (const [key, r] of Object.entries(RUNS)) {
    const a = el('a', r.label);
    a.href = `?character=${id}&run=${key}`;
    a.style.cssText = `padding:6px 10px;border-radius:6px;font:600 13px system-ui;text-decoration:none;color:#fff;background:${key === run ? '#d9622b' : 'rgba(20,28,36,0.8)'}`;
    bar.append(a);
  }
  document.body.append(bar);
  const canvas = $<HTMLCanvasElement>('view');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  preparePictures(renderer);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xaebccb);
  scene.fog = new THREE.Fog(0xaebccb, 14, 22);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(2.6, 1.5, -3.6);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, 0.95, 0);
  orbit.maxPolarAngle = Math.PI / 2 - 0.02;
  orbit.minDistance = 1;
  orbit.maxDistance = 12;
  orbit.update();

  scene.add(new THREE.HemisphereLight(0xcfe0f5, 0x77705f, 1.3));
  const sun = new THREE.DirectionalLight(0xfff2dd, 3);
  sun.position.set(-3, 6, -4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 20 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const texture = floorTexture();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardNodeMaterial({ map: texture, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // A 1.75 m post to judge height against.
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.75, 0.03), new THREE.MeshStandardNodeMaterial({ color: 0xd9a441 }));
  post.position.set(0.9, 0.875, 0);
  scene.add(post);

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  let figure: Figure;
  try {
    figure = await loadFigure(id, run && RUNS[run] ? RUNS[run].change : walk && WALKS[walk] ? WALKS[walk].change : undefined);
  } catch (e) {
    $('status').replaceWith(el('div', e instanceof Error ? e.message : String(e), 'note bad'));
    renderer.setAnimationLoop(() => renderer.render(scene, camera));
    throw e;
  }
  $('status').remove();
  showReport(figure);
  scene.add(figure.object);
  const skeleton = new THREE.SkeletonHelper(figure.rig.model);
  skeleton.visible = false;
  scene.add(skeleton);

  // What the game would be telling the character.
  const state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };
  let wanted = 0, air = 0, hover = false, held: StateName | null = null;
  const speedEl = $<HTMLInputElement>('speed');
  const setSpeed = (v: number): void => { wanted = v; speedEl.value = String(v); };
  const release = (): void => { hover = false; if (held) { figure.animator.hold(null); held = null; } };
  const moves: [string, () => void][] = [
    ['Stand', () => { release(); setSpeed(0); }],
    ['Walk 1.6 m/s', () => { release(); setSpeed(1.6); }],
    ['Run 5.6 m/s', () => { release(); setSpeed(5.6); }],
    ['Jump', () => { release(); if (state.grounded) { state.grounded = false; state.verticalSpeed = 4.6; air = 0; } }],
    ['Stay in the air', () => { release(); hover = true; state.grounded = false; state.verticalSpeed = -3; }],
  ];
  for (const s of ['enterCar', 'drive', 'exitCar', 'pistolIdle', 'aim', 'aimUp', 'aimDown', 'shoot', 'reload', 'guard', 'jab', 'cross', 'hitChest', 'hitHead', 'die', 'crouch'] as const) {
    if (figure.animator.has(s)) moves.push([STATE_LABEL[s], () => { hover = false; state.grounded = true; setSpeed(0); held = s; figure.animator.hold(s); }]);
  }
  $('moves').replaceChildren(...moves.map(([label, run]) => { const b = el('button', label); b.onclick = run; return b; }));
  speedEl.oninput = () => { release(); wanted = Number(speedEl.value); };
  $<HTMLInputElement>('bones').onchange = (e) => (skeleton.visible = (e.target as HTMLInputElement).checked);
  const pose = $<HTMLInputElement>('pose'), slow = $<HTMLInputElement>('slow');

  // (A walk being tried is shown walking at once.)
  if (walk) setSpeed(1.6);
  if (run) setSpeed(5.6);
  Object.assign(window, { check: { figure, state, scene, camera, renderer, orbit, setSpeed, moves } });
  const timer = new THREE.Timer();
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 1 / 20) * (slow.checked ? 0.2 : 1);
    // The same pick-up of speed as in the game.
    state.speed += (wanted - state.speed) * Math.min(1, (14 * dt) / Math.max(1, wanted));
    state.running = wanted > 3;
    if (!state.grounded && !hover) {
      // The game's jump: 4.6 m/s up against 14 m/s² of gravity.
      air += dt;
      state.verticalSpeed -= 14 * dt;
      figure.object.position.y = Math.max(0, 4.6 * air - 7 * air * air);
      if (air > 0.1 && figure.object.position.y <= 0) { state.grounded = true; state.verticalSpeed = 0; }
    } else figure.object.position.y += ((hover ? 0.6 : 0) - figure.object.position.y) * Math.min(1, 8 * dt);
    if (pose.checked) figure.rig.rest();
    else figure.update(dt, state);
    // The character faces -z; the floor slides the other way under it.
    texture.offset.y = (texture.offset.y + (state.speed * dt) / 5) % 1;
    $('speed-out').textContent = `${state.speed.toFixed(1)} m/s`;
    $('playing').textContent = pose.checked ? 'Starting pose, as modelled' : `Playing: ${figure.animator.describe() || 'nothing'}`;
    renderer.render(scene, camera);
  });
}

start().catch((err) => console.error(err));
