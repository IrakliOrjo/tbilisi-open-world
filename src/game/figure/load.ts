// Step 5.1: loading a character from public/characters/<id>/.
//
// Reads character.json, loads the model, fits it to the game (size, facing,
// feet on the ground), decides which clip plays for which state, borrows the
// states it has no clip for from the stand-in's animation set, and hands back
// something the game can move around.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { CharacterState, CharacterVisual } from '../character.ts';
import { Animator, STATES } from './animator.ts';
import type { Motions, StateName } from './animator.ts';
import { cut, freeze, keepLevel, measureGait, measureLeap, walkOnTheSpot, watcher } from './clips.ts';
import { guessStates } from './config.ts';
import type { CharacterConfig } from './config.ts';
import { FigureError, fileName, listBones, namedBones } from './humanoid.ts';
import { buildRig } from './rig.ts';
import type { Rig } from './rig.ts';
import { retargeter } from './retarget.ts';
import { dress } from './skin.ts';
import { fitPictures } from '../pictures.ts';

export const CHARACTERS = '/characters';
/** The character whose animations are lent to others. */
export const STAND_IN = 'standin';

export interface StateReport { clip: string; from: string; seconds: number; speed?: number }
/** What was found in a character's files, for the check page and the console. */
export interface FigureReport {
  id: string;
  name: string;
  model: string;
  /** Metres, after scaling. */
  height: number;
  scale: number;
  triangles: number;
  /** Body part → bone name, or null when the skeleton could not be read. */
  bones: [string, string][] | null;
  boneCount: number;
  states: Partial<Record<StateName, StateReport>>;
  missing: StateName[];
  /** Things worth knowing that did not stop the character loading. */
  notes: string[];
  /** Who made it, from character.json, for the credits line. */
  credit?: string;
  /** Set for a named person who wears the stand-in's body until a model of their own arrives (people.ts). */
  standIn?: boolean;
}

export class Figure implements CharacterVisual {
  readonly object: THREE.Object3D;
  readonly animator: Animator;
  readonly report: FigureReport;
  readonly height: number;
  readonly capsule: { radius: number; height: number };
  readonly rig: Rig;

  constructor(rig: Rig, animator: Animator, report: FigureReport, capsule: { radius: number; height: number }) {
    this.rig = rig;
    this.object = rig.object;
    this.animator = animator;
    this.report = report;
    this.height = rig.height;
    this.capsule = capsule;
  }

  update(dt: number, state: CharacterState): void {
    this.animator.update(dt, state);
  }
}

interface Loaded { scene: THREE.Object3D; clips: THREE.AnimationClip[] }

async function grab(url: string): Promise<Response> {
  const res = await fetch(url);
  // The development server answers a missing file with the game's own page.
  if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) throw new FigureError(`There is no file at ${url}.`);
  return res;
}

async function loadFile(url: string): Promise<Loaded> {
  const data = await (await grab(url)).arrayBuffer();
  const dir = url.slice(0, url.lastIndexOf('/') + 1);
  const kind = url.split('.').pop()!.toLowerCase();
  try {
    if (kind === 'glb' || kind === 'gltf') {
      const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, dir);
      await fitPictures(g.scene);
      return { scene: g.scene, clips: g.animations };
    }
    if (kind === 'fbx') {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      const o = new FBXLoader().parse(data, dir);
      return { scene: o, clips: o.animations };
    }
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (/draco/i.test(why)) throw new FigureError(`${url} is packed with Draco compression, which is not set up here. Export it again without compression.`);
    throw new FigureError(`${url} could not be read: ${why}`);
  }
  throw new FigureError(`${url}: only .glb, .gltf and .fbx files can be loaded.`);
}

async function readConfig(id: string): Promise<CharacterConfig> {
  const url = `${CHARACTERS}/${id}/character.json`;
  let cfg: CharacterConfig;
  try {
    cfg = (await (await grab(url)).json()) as CharacterConfig;
  } catch (e) {
    if (e instanceof FigureError) throw e;
    throw new FigureError(`${url} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof cfg.model !== 'string') throw new FigureError(`${url} must name the model file, for example { "model": "model.glb" }.`);
  return cfg;
}

/** Whether there is a character in public/characters/<id>. */
export function hasCharacter(id: string): Promise<boolean> {
  return grab(`${CHARACTERS}/${id}/character.json`).then(() => true, () => false);
}

/** Which character the game uses when the address does not say: "use" in public/characters/characters.json. */
export async function defaultCharacter(): Promise<string> {
  try {
    const list = (await (await grab(`${CHARACTERS}/characters.json`)).json()) as { use?: string };
    return typeof list.use === 'string' ? list.use : STAND_IN;
  } catch {
    return STAND_IN;
  }
}

/** Names that export tools give a clip when nobody named it. */
const NAMELESS = /^(|mixamo\.com|.*\|.*|take[ _]?\d*|scene|animation|default|unreal take|layer[ _]?\d*|anim(ation)?[ _]?\d*|armatureaction(\.\d+)?)$/i;
const baseName = (file: string): string => file.split('/').pop()!.replace(/\.[^.]+$/, '');

/** Gives every clip a name that is its own; a nameless clip takes its file's. */
function nameClips(clips: THREE.AnimationClip[], file: string, taken: Set<string>): void {
  for (const clip of clips) {
    let name = NAMELESS.test(clip.name) || clips.length === 1 ? baseName(file) : clip.name;
    if (taken.has(name)) name = `${baseName(file)}: ${clip.name}`;
    for (let n = 2; taken.has(name); n++) name = `${baseName(file)} ${n}`;
    clip.name = name;
    taken.add(name);
  }
}

/** Whether clips made on another copy of a skeleton can be played on this one as they are. */
function sameSkeleton(file: Loaded, rig: Rig): boolean {
  const names = new Set([...listBones(rig.model).keys()].map((b) => b.name));
  let all = 0, found = 0;
  for (const clip of file.clips) for (const t of clip.tracks) { all++; if (names.has(t.name.slice(0, t.name.lastIndexOf('.')))) found++; }
  if (all === 0 || found / all < 0.9) return false;
  // Same names but different units (centimetres against metres) would throw the hips a hundred times too far.
  const hips = rig.humanoid?.hips, theirs = hips ? file.scene.getObjectByName(hips.name) : undefined;
  if (hips && theirs) {
    rig.rest();
    const a = hips.position.length(), b = theirs.position.length();
    if (a > 1e-6 && b > 1e-6 && (a / b < 0.8 || a / b > 1.25)) return false;
  }
  return true;
}

interface Library { rig: Rig; clips: Map<string, THREE.AnimationClip>; states: Partial<Record<StateName, { clip: string; speed?: number; sway?: number }>> }

/**
 * Makes a walk plainer: the turning of the named bones (the hips and the back) keeps only the share `keep` of how far
 * it swings from its middle. The legs hang from the hips, so the feet follow by a little.
 */
function steady(clip: THREE.AnimationClip, bones: string[], keep: number): void {
  const mid = new THREE.Quaternion(), q = new THREE.Quaternion();
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    if (track.name.slice(dot + 1) !== 'quaternion' || !bones.includes(track.name.slice(0, dot))) continue;
    const v = track.values, n = v.length / 4;
    // The middle of the swing: the mean of the keys, all taken on one side of the sphere.
    const m = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const s = v[i * 4] * v[0] + v[i * 4 + 1] * v[1] + v[i * 4 + 2] * v[2] + v[i * 4 + 3] * v[3] < 0 ? -1 : 1;
      for (let k = 0; k < 4; k++) m[k] += s * v[i * 4 + k];
    }
    mid.set(m[0], m[1], m[2], m[3]).normalize();
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4);
      q.copy(mid.clone().slerp(q, keep)).toArray(v, i * 4);
    }
  }
}
const libraries = new Map<string, Promise<Library>>();

function chosenStates(cfg: CharacterConfig, clipNames: string[]): Library['states'] {
  const out: Library['states'] = {};
  for (const [state, clip] of Object.entries(guessStates(clipNames))) out[state as StateName] = { clip };
  for (const [state, pick] of Object.entries(cfg.animations ?? {})) out[state as StateName] = typeof pick === 'string' ? { clip: pick } : pick;
  return out;
}

/** A character loaded only to lend its animations. */
function library(id: string): Promise<Library> {
  let lib = libraries.get(id);
  if (!lib) {
    lib = (async () => {
      const cfg = await readConfig(id);
      const file = await loadFile(`${CHARACTERS}/${id}/${cfg.model}`);
      nameClips(file.clips, cfg.model, new Set());
      const rig = buildRig(file.scene, { height: cfg.height, bones: cfg.bones });
      return { rig, clips: new Map(file.clips.map((c) => [c.name, c])), states: chosenStates(cfg, file.clips.map((c) => c.name)) };
    })();
    libraries.set(id, lib);
    lib.catch(() => libraries.delete(id));
  }
  return lib;
}

const GAITS: StateName[] = ['walk', 'run', 'sprint'];
/** Used only when a skeleton cannot be read, so the clip cannot be measured. */
const USUAL_SPEED: Partial<Record<StateName, number>> = { walk: 1.4, run: 4.5, sprint: 7 };

/** `change` is laid over what character.json says (the walk chooser of the check page tries walks this way). */
export async function loadFigure(id: string, change?: Partial<CharacterConfig>): Promise<Figure> {
  const cfg = { ...(await readConfig(id)), ...change };
  const dir = `${CHARACTERS}/${id}/`;
  const main = await loadFile(dir + cfg.model);
  const rig = buildRig(main.scene, { height: cfg.height, bones: cfg.bones });
  if (rig.meshes.length === 0) throw new FigureError(`${cfg.model} has no skeleton attached to its mesh, so it cannot be animated. Rig it first (mixamo.com does this for free) and export it again.`);
  const notes: string[] = [];
  if (rig.humanoidProblem) notes.push(rig.humanoidProblem);
  if (rig.triangles > 100_000) notes.push(`The model has ${rig.triangles.toLocaleString('en')} triangles. Under about 50,000 is the aim for one character.`);
  if (!cfg.height && rig.scale !== 1) notes.push(`The file is ${(rig.height / rig.scale).toFixed(2)} units tall, which is not a person's height in metres, so it was scaled to 1.75 m. Set "height" in character.json to choose.`);

  // Every clip on offer, and where it came from.
  const clips = new Map<string, { clip: THREE.AnimationClip; from: string }>();
  const taken = new Set<string>();
  nameClips(main.clips, cfg.model, taken);
  for (const clip of main.clips) clips.set(clip.name, { clip, from: cfg.model });
  for (const name of cfg.animationFiles ?? []) {
    try {
      const file = await loadFile(dir + name);
      nameClips(file.clips, name, taken);
      if (sameSkeleton(file, rig)) {
        for (const clip of file.clips) clips.set(clip.name, { clip, from: name });
      } else {
        // A different skeleton: the clips are fitted to this one.
        const fit = retargeter(buildRig(file.scene), rig);
        for (const clip of file.clips) clips.set(clip.name, { clip: fit.convert(clip), from: `${name}, fitted to this skeleton` });
      }
    } catch (e) {
      if (!(e instanceof FigureError)) throw e;
      notes.push(`${name} was left out. ${e.message}`);
    }
  }

  // Which clip for which state: what character.json says, else a guess from the names.
  const states = chosenStates(cfg, [...clips.keys()]);
  const picked = new Map<StateName, { clip: THREE.AnimationClip; from: string; speed?: number }>();
  for (const state of STATES) {
    const want = states[state];
    if (!want) continue;
    const have = clips.get(want.clip);
    if (!have) { notes.push(`character.json gives "${want.clip}" for ${state}, but there is no clip of that name. The clips are: ${[...clips.keys()].join(', ')}.`); continue; }
    // Clips are adjusted below; work on a copy so one clip can serve two states.
    const clip = have.clip.clone();
    if (want.sway !== undefined && want.sway < 1 && rig.humanoid) steady(clip, [rig.humanoid.hips.name, ...rig.humanoid.spine.map((b) => b.name)], Math.max(0, want.sway));
    picked.set(state, { clip, from: want.sway !== undefined && want.sway < 1 ? `${have.from}, hips and back steadied to ${Math.round(want.sway * 100)} %` : have.from, speed: want.speed });
  }

  // States still empty are borrowed.
  const lender = cfg.borrow === false ? null : cfg.borrow ?? STAND_IN;
  const empty = STATES.filter((s) => !picked.has(s));
  if (lender && lender !== id && empty.length > 0) {
    try {
      const lib = await library(lender);
      const fit = retargeter(lib.rig, rig);
      for (const state of empty) {
        const theirs = lib.states[state], clip = theirs && lib.clips.get(theirs.clip);
        if (clip) picked.set(state, { clip: fit.convert(clip), from: `borrowed from ${lender}` });
      }
    } catch (e) {
      if (!(e instanceof FigureError)) throw e;
      notes.push(`Nothing could be borrowed from "${lender}" for ${empty.join(', ')}${e.message === rig.humanoidProblem ? ', because the skeleton could not be read (see above).' : `. ${e.message}`}`);
    }
  }

  // Measure and adjust the clips for the animator.
  const motions: Motions = {};
  const report: FigureReport['states'] = {};
  const eye = rig.humanoid ? watcher(rig) : null;
  const put = (state: StateName, clip: THREE.AnimationClip, from: string, speed?: number, phase?: number): void => {
    motions[state] = { clip, speed, phase };
    report[state] = { clip: clip.name, from, seconds: clip.duration, speed };
  };
  for (const [state, m] of picked) {
    if (GAITS.includes(state)) {
      let speed = m.speed, phase = 0;
      if (eye) {
        let trace = eye.watch(m.clip);
        const travelled = walkOnTheSpot(m.clip, rig, trace);
        if (travelled !== null) trace = eye.watch(m.clip);
        const gait = measureGait(trace);
        speed ??= travelled ?? gait.speed;
        phase = gait.phase;
      } else speed ??= USUAL_SPEED[state];
      if (!speed || speed < 0.05) { notes.push(`"${m.clip.name}" does not look like a ${state}: the feet do not move over the ground. Give its speed in character.json if it is one.`); continue; }
      put(state, m.clip, m.from, speed, phase);
    } else if (state === 'jump' && eye) {
      const trace = eye.watch(m.clip);
      const leap = measureLeap(trace, eye.standing);
      if (leap.rise > 0.15) keepLevel(m.clip, rig, trace, eye.standing);
      if (leap.takeoff !== null && leap.top !== null && leap.landing !== null) {
        // The whole jump in one clip: the push-off, a held pose at the top, and the landing.
        put('jump', cut(m.clip, m.clip.name, Math.max(0, leap.takeoff - 0.1), leap.top), m.from);
        if (!picked.has('fall') || picked.get('fall')!.from.startsWith('borrowed')) put('fall', freeze(m.clip, `${m.clip.name} (top)`, leap.top), m.from);
        if (!picked.has('land') || picked.get('land')!.from.startsWith('borrowed')) put('land', cut(m.clip, `${m.clip.name} (landing)`, leap.landing, m.clip.duration), m.from);
      } else if (leap.takeoff !== null && leap.takeoff > 0.12) {
        // The game leaves the ground at once: skip the crouch before the push.
        put('jump', cut(m.clip, m.clip.name, leap.takeoff - 0.1, m.clip.duration), m.from);
      } else put('jump', m.clip, m.from);
    } else if (state === 'fall' && eye) {
      if (motions.fall) continue; // already made from the jump
      const trace = eye.watch(m.clip);
      if (Math.max(...trace.pelvis.map((p) => p.y)) - eye.standing.pelvis > 0.15) keepLevel(m.clip, rig, trace, eye.standing);
      put('fall', m.clip, m.from);
    } else if (!motions[state]) put(state, m.clip, m.from);
  }
  rig.rest();

  dress(rig.model);
  const bones = rig.humanoid ? [...namedBones(rig.humanoid)].map(([part, b]): [string, string] => [part, fileName(b)]) : null;
  const capsule = { radius: cfg.capsule?.radius ?? 0.3, height: cfg.capsule?.height ?? Math.min(2.1, Math.max(1.2, rig.height * 0.97)) };
  // The bones from the waist up, for motions that take only the arms (holding and aiming a pistol).
  let upper: Set<string> | undefined;
  if (rig.humanoid) {
    upper = new Set();
    rig.humanoid.spine[0]?.traverse((o) => upper!.add(o.name));
  }
  return new Figure(rig, new Animator(rig.object, motions, upper), {
    id, name: cfg.name ?? id, model: cfg.model, height: rig.height, scale: rig.scale, triangles: rig.triangles,
    bones, boneCount: listBones(rig.model).size, states: report, missing: STATES.filter((s) => !motions[s]), notes, credit: cfg.credit,
  }, capsule);
}
