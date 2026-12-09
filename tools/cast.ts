// Step 16.3: the cast check page. Everyone of the story side by side with their names: the named people in the
// front row (their own model where public/characters has one, else the stand-in in their colours), the groups with
// no names behind them (step 16.2), three of each. A click plays one motion or one gesture on all of them at once,
// so a wrong fit shows at a glance; "Try every gesture on everyone" lists whatever cannot be played.
// Open /tools/cast.html (?people=tako,rezo to choose, ?gesture=shrug to start with one).
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CharacterState } from '../src/game/character.ts';
import type { StateName } from '../src/game/figure/animator.ts';
import { Gesturer, gestureSet } from '../src/game/figure/gestures.ts';
import { STAND_IN, loadFigure } from '../src/game/figure/load.ts';
import type { Figure } from '../src/game/figure/load.ts';
import { GROUPS, markParts, putOn } from '../src/game/outfit.ts';
import type { Group } from '../src/game/outfit.ts';
import { PEOPLE, loadPerson } from '../src/game/people.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
/** Metres between neighbours, between the two rows, and how many of each group stand there. */
const GAP = 1.3, ROWS = 2.6, OF_EACH = 3;
/** The width of the list on the left, px. */
const PANEL = 350;
/** The motions of the game that the story's scenes and missions use, to try on everyone. */
const MOTIONS: [string, StateName | null, number][] = [
  ['Stand', null, 0], ['Walk', null, 1.4], ['Run', null, 4.5], ['Sit down', 'enterCar', 0], ['At the wheel', 'drive', 0],
  ['Guard', 'guard', 0], ['Jab', 'jab', 0], ['Hit', 'hitChest', 0], ['Aim', 'aim', 0], ['Cower', 'crouch', 0], ['Fall dead', 'die', 0],
];

interface Member { id: string; name: string; figure: Figure; gestures: Gesturer; label: HTMLElement; named: boolean }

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
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  const orbit = new OrbitControls(camera, canvas);
  orbit.maxPolarAngle = Math.PI / 2 - 0.02;
  scene.add(new THREE.HemisphereLight(0xcfe0f5, 0x77705f, 1.3));
  const sun = new THREE.DirectionalLight(0xfff2dd, 3);
  sun.position.set(-3, 8, -6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 6, bottom: -6, near: 1, far: 30 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardNodeMaterial({ color: 0x8f9aa6, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    // The picture is moved to the right, clear of the list on the left.
    camera.setViewOffset(window.innerWidth, window.innerHeight, -PANEL / 2, 0, window.innerWidth, window.innerHeight);
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const set = await gestureSet();
  const notes = $('notes');
  const cast: Member[] = [];
  const stand = (id: string, name: string, sub: string, figure: Figure, x: number, z: number, named: boolean): Member => {
    figure.object.position.set(x, 0, z);
    figure.object.traverse((o) => { o.castShadow = true; });
    scene.add(figure.object);
    const label = el('div', name, figure.report.standIn ? 'tagline standin' : 'tagline');
    if (sub) label.append(el('small', sub));
    $('names').append(label);
    const m = { id, name, figure, gestures: new Gesturer(figure, set), label, named };
    cast.push(m);
    return m;
  };

  // ---- the named people, in the order of the story tab's table
  const wanted = params.get('people')?.split(',').filter(Boolean);
  const people = PEOPLE.filter((p) => !wanted || wanted.includes(p.id));
  const loaded = await Promise.all(people.map((p) => loadPerson(p.id).catch((e: unknown) => {
    notes.append(el('div', `${p.name}: ${e instanceof Error ? e.message : String(e)}`, 'note bad'));
    return null;
  })));
  const front = loaded.filter((f) => f !== null).length;
  let k = 0;
  loaded.forEach((figure, i) => {
    if (!figure) return;
    const p = people[i], r = figure.report;
    const m = stand(p.id, p.name, r.standIn ? 'stand-in' : '', figure, ((front - 1) / 2 - k++) * GAP, 0, true);
    // What the model brings of its own, and what it has to borrow.
    const own = Object.entries(r.states).filter(([, s]) => !s.from.startsWith('borrowed')).map(([state]) => state);
    const b = el('button', `${p.name} · ${p.ka}`);
    b.append(el('small', r.standIn
      ? `No model yet: the stand-in's body, ${r.height.toFixed(2)} m. First seen in mission ${p.from}.`
      : `Own model: ${r.height.toFixed(2)} m, ${r.triangles.toLocaleString('en')} triangles. Own motions: ${own.join(', ') || 'none'}; the rest borrowed.${r.missing.length ? ` Missing: ${r.missing.join(', ')}.` : ''}`));
    b.onclick = () => look(m);
    $('people').append(b);
    if (!r.standIn) for (const note of r.notes) notes.append(el('div', `${p.name}: ${note}`, 'note'));
  });

  // ---- the groups, behind them
  if (!wanted) {
    const groups = Object.keys(GROUPS) as Group[], back = groups.length * OF_EACH + (groups.length - 1) * 0.6;
    let x = ((back - 1) / 2) * GAP;
    for (const g of groups) {
      for (let n = 0; n < OF_EACH; n++) {
        const figure = await loadFigure(STAND_IN);
        markParts(figure);
        putOn(figure.object, GROUPS[g].dress(n * 3 + 1));
        stand(`${g}-${n}`, n === 1 ? GROUPS[g].name : '', '', figure, x, ROWS, false);
        x -= GAP;
      }
      x -= 0.6 * GAP;
    }
  }
  for (const m of cast) if (!m.name) m.label.remove();

  const whole = (): void => {
    camera.position.set(0, 3.4, -Math.max(6, front * 1.25));
    orbit.target.set(0, 0.95, ROWS / 3);
    orbit.update();
  };
  const look = (m: Member): void => {
    const p = m.figure.object.position;
    camera.position.set(p.x + 0.9, 1.45, p.z - 3.4);
    orbit.target.set(p.x, 0.95, p.z);
    orbit.update();
  };
  whole();
  $('whole').onclick = whole;
  const standIns = cast.filter((m) => m.figure.report.standIn).length;
  $('status').textContent = `${front} named people (${front - standIns} with a model of their own, ${standIns} stand-ins) · ${cast.length - front} of the groups · ${set.list.length} gestures`;
  if (set.list.length === 0) notes.append(el('div', 'There is no gesture set yet. Make it with: npm run add:gestures -- <folder of downloaded actions>', 'note bad'));

  // ---- motions
  const state: CharacterState = { speed: 0, running: false, grounded: true, verticalSpeed: 0 };
  const buttons = new Map<string, HTMLButtonElement>();
  let current: string | null = 'Stand';
  const mark = (): void => { for (const [id, b] of buttons) b.classList.toggle('on', id === current); };
  /** Puts everyone in one of the game's motions. Returns who has no clip for it. */
  const move = (label: string): string[] => {
    const [, held, speed] = MOTIONS.find((m) => m[0] === label)!;
    const without: string[] = [];
    for (const c of cast) {
      c.gestures.stop(0.2);
      c.figure.animator.hold(null);
      if (held) { if (c.figure.animator.has(held)) c.figure.animator.hold(held); else without.push(c.id); }
    }
    state.speed = speed;
    state.running = speed > 3;
    current = label;
    mark();
    return without;
  };
  for (const [label] of MOTIONS) {
    const b = el('button', label);
    b.onclick = () => move(label);
    buttons.set(label, b);
    $('moves').append(b);
  }

  // ---- gestures
  const stay = $<HTMLInputElement>('stay');
  /** Plays one gesture on everyone. Returns, for each who could not play it, why. */
  const play = (id: string): Record<string, string> => {
    move('Stand');
    const out: Record<string, string> = {};
    for (const c of cast) {
      c.gestures.problem = null;
      if (!(c.gestures.play(id, { stay: stay.checked }) > 0)) out[c.id] = c.gestures.problem ?? 'could not be played';
    }
    current = id;
    mark();
    return out;
  };
  for (const g of set.list) {
    const b = el('button', g.id);
    b.append(el('span', `${g.seconds.toFixed(1)} s${g.loop ? ' ↻' : ''}`, 'len'));
    b.onclick = () => {
      notes.querySelectorAll('.fit').forEach((n) => n.remove());
      for (const [who, why] of Object.entries(play(g.id))) notes.append(el('div', `${who}: ${why}`, 'note bad fit'));
    };
    buttons.set(g.id, b);
    $('list').append(b);
  }
  /** Tries every gesture on everyone. Returns what failed: "gesture, who: why". */
  const tryAll = (): string[] => {
    const failed: string[] = [];
    for (const g of set.list) for (const [who, why] of Object.entries(play(g.id))) failed.push(`${g.id}, ${who}: ${why}`);
    move('Stand');
    notes.querySelectorAll('.fit').forEach((n) => n.remove());
    if (failed.length === 0) notes.append(el('div', `All ${set.list.length} gestures can be played by all ${cast.length}.`, 'note good fit'));
    for (const f of failed) notes.append(el('div', f, 'note bad fit'));
    return failed;
  };
  $('all').onclick = tryAll;
  $('nod').onclick = () => cast.forEach((c) => c.gestures.nod());
  $('shake').onclick = () => cast.forEach((c) => c.gestures.shake());
  mark();
  const first = params.get('gesture');
  if (first) play(first);

  /** Steps everyone `seconds` on at once (the page may be asleep under automation). */
  const advance = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 1 / 30) for (const c of cast) { c.figure.update(1 / 30, state); c.gestures.update(1 / 30); }
  };
  Object.assign(window, { check: { cast, set, play, move, tryAll, advance, look, whole, scene, camera, orbit, renderer } });

  const slow = $<HTMLInputElement>('slow'), pause = $<HTMLInputElement>('pause');
  const timer = new THREE.Timer();
  const at = new THREE.Vector3();
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = pause.checked ? 0 : Math.min(timer.getDelta(), 1 / 20) * (slow.checked ? 0.25 : 1);
    for (const c of cast) {
      if (dt > 0) { c.figure.update(dt, state); c.gestures.update(dt); }
      at.copy(c.figure.object.position).setY(-0.05).project(camera);
      const seen = at.z < 1;
      c.label.style.display = seen ? '' : 'none';
      c.label.style.left = `${(at.x * 0.5 + 0.5) * window.innerWidth}px`;
      c.label.style.top = `${(-at.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
    renderer.render(scene, camera);
  });
}

start().catch((err) => console.error(err));
