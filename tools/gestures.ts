// Step 15.4: the check page for the shared gestures. Every character in public/characters stands in a
// row, and a click plays one action on all of them at once, each fitted to its own skeleton as in the
// game: a wrong fit (hands through the body, a twisted arm, feet off the floor) shows at a glance.
// Open /tools/gestures.html (?characters=tako,lasha to choose, ?gesture=shrug to start with one).
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CharacterState } from '../src/game/character.ts';
import { Gesturer, gestureSet } from '../src/game/figure/gestures.ts';
import { loadFigure } from '../src/game/figure/load.ts';
import type { Figure } from '../src/game/figure/load.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const GAP = 1.15;

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const canvas = $<HTMLCanvasElement>('view');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xaebccb);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  const orbit = new OrbitControls(camera, canvas);
  orbit.maxPolarAngle = Math.PI / 2 - 0.02;
  scene.add(new THREE.HemisphereLight(0xcfe0f5, 0x77705f, 1.3));
  const sun = new THREE.DirectionalLight(0xfff2dd, 3);
  sun.position.set(-3, 6, -5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 4, bottom: -4, near: 1, far: 20 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardNodeMaterial({ color: 0x8f9aa6, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const set = await gestureSet();
  const notes = $('notes');
  if (set.list.length === 0) notes.append(el('div', 'There is no gesture set yet. Make it with: npm run add:gestures -- <folder of downloaded actions>', 'note bad'));
  // (Add a new character's folder name here, or give ?characters=a,b in the address.)
  const ids = params.get('characters')?.split(',').filter(Boolean) ?? ['georgian', 'tako', 'lasha', 'gizha', 'nika', 'temo', 'standin'];
  const cast: { id: string; figure: Figure; gestures: Gesturer; label: HTMLElement }[] = [];
  for (const id of ids) {
    try {
      const figure = await loadFigure(id);
      const x = cast.length;
      figure.object.position.x = x * GAP;
      // The figures face -z, towards the camera.
      figure.object.traverse((o) => { o.castShadow = true; });
      scene.add(figure.object);
      const label = el('div', figure.report.name, 'tagline');
      $('names').append(label);
      cast.push({ id, figure, gestures: new Gesturer(figure, set), label });
    } catch (e) {
      notes.append(el('div', `${id}: ${e instanceof Error ? e.message : String(e)}`, 'note bad'));
    }
  }
  const mid = ((cast.length - 1) * GAP) / 2;
  for (const c of cast) c.figure.object.position.x -= mid;
  camera.position.set(0, 1.5, -Math.max(5, cast.length * 1.25));
  orbit.target.set(0, 0.95, 0);
  orbit.update();
  $('status').textContent = `${set.list.length} gestures · ${cast.length} characters`;

  let current: string | null = null;
  const buttons = new Map<string, HTMLButtonElement>();
  const stay = $<HTMLInputElement>('stay');
  const mark = (): void => { for (const [id, b] of buttons) b.classList.toggle('on', id === current); };
  /** Plays one gesture on everyone. Returns, for each character, whether it could be played. */
  const play = (id: string | null): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const c of cast) {
      if (id === null) { c.gestures.stop(); out[c.id] = 'standing'; continue; }
      c.gestures.problem = null;
      out[c.id] = c.gestures.play(id, { stay: stay.checked }) > 0 ? 'ok' : c.gestures.problem ?? 'could not be played';
    }
    current = id;
    mark();
    notes.querySelectorAll('.fit').forEach((n) => n.remove());
    for (const [who, what] of Object.entries(out)) if (what !== 'ok' && what !== 'standing') notes.append(el('div', `${who}: ${what}`, 'note bad fit'));
    return out;
  };
  for (const g of set.list) {
    const b = el('button', g.id);
    b.append(el('span', `${g.seconds.toFixed(1)} s${g.loop ? ' ↻' : ''}`, 'len'));
    b.onclick = () => play(g.id);
    buttons.set(g.id, b);
    $('list').append(b);
  }
  $('stand').onclick = () => play(null);
  $('nod').onclick = () => cast.forEach((c) => c.gestures.nod());
  $('shake').onclick = () => cast.forEach((c) => c.gestures.shake());
  const first = params.get('gesture');
  if (first) play(first);

  /** Where each character's hands, feet and head are, from its own feet, in metres: for comparing the fits in numbers. */
  const measure = (): Record<string, Record<string, number[]>> => {
    const out: Record<string, Record<string, number[]>> = {};
    const v = new THREE.Vector3();
    for (const c of cast) {
      const h = c.figure.rig.humanoid;
      if (!h) continue;
      c.figure.object.updateMatrixWorld(true);
      const p = (b: THREE.Object3D): number[] => { c.figure.object.worldToLocal(v.setFromMatrixPosition(b.matrixWorld)); return [v.x, v.y, v.z].map((n) => +(n / c.figure.height).toFixed(3)); };
      out[c.id] = { leftHand: p(h.left.hand), rightHand: p(h.right.hand), leftFoot: p(h.left.foot), rightFoot: p(h.right.foot), head: p(h.head) };
    }
    return out;
  };
  /** Steps everyone `seconds` on at once (the page may be asleep under automation). */
  const advance = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 1 / 30) for (const c of cast) { c.figure.update(1 / 30, state); c.gestures.update(1 / 30); }
  };
  const state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };
  Object.assign(window, { check: { cast, set, play, measure, advance, scene, camera, orbit, renderer } });

  const slow = $<HTMLInputElement>('slow'), pause = $<HTMLInputElement>('pause');
  const timer = new THREE.Timer();
  const at = new THREE.Vector3();
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = pause.checked ? 0 : Math.min(timer.getDelta(), 1 / 20) * (slow.checked ? 0.25 : 1);
    for (const c of cast) {
      if (dt > 0) { c.figure.update(dt, state); c.gestures.update(dt); }
      at.copy(c.figure.object.position).setY(-0.05).project(camera);
      c.label.style.left = `${(at.x * 0.5 + 0.5) * window.innerWidth}px`;
      c.label.style.top = `${(-at.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
    $('playing').textContent = cast[0] ? `${cast[0].figure.report.name}: ${cast[0].figure.animator.describe() || 'nothing'}` : '';
    renderer.render(scene, camera);
  });
}

start().catch((err) => console.error(err));
