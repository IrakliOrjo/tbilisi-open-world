// What people wear when they wear the stand-in's body: colours for its shirt, trousers, skin and hair, and a build.
// Phase 12 dressed the fighters this way; Phase 16 uses it for the story's groups (step 16.2) and for the named
// people whose own models have not arrived yet (step 16.1, people.ts).
import * as THREE from 'three/webgpu';
import { attribute, mix, step, uniform } from 'three/tsl';
import { FOREARM, HAIR, HAIRS, OFFICER_LOOK, SHIRT, SHIRTS, SHOES, SKIN, SKINS, TROUSERS, TROUSER_COLOURS, UNIFORM, bodyParts } from './crowd.ts';
import type { Figure } from './figure/load.ts';
import { lit } from './light.ts';
import { passerbyOf } from './passersby.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/**
 * What someone wears, as colours; or, with `model`, a character of his own from public/characters (made in Meshy),
 * which keeps its own look, so the colours are not used. `size` is the height against the stand-in's 1.75 m, `wide`
 * the girth against its own (left out: 1), `shoes` their colour (left out: black).
 */
export interface Dress { shirt: string; trousers: string; skin: string; hair: string; shortSleeves: boolean; size: number; wide?: number; shoes?: string; model?: string }

/** Clothes and build from the crowd's packed look number (see crowd.ts), for someone off the street. */
export function dressFromLook(look: number): Dress {
  const field = (from: number, size: number): number => Math.floor(look / from) % size;
  // An officer (step 13.2): the uniform, and the cap where the hair is.
  if (field(OFFICER_LOOK, 2)) return { shirt: UNIFORM.shirt, trousers: UNIFORM.trousers, skin: SKINS[field(256, 4)], hair: UNIFORM.cap, shortSleeves: false, size: field(8192, 8) * 0.022 + 0.9, model: passerbyOf(look)?.id };
  // A passer-by with a body of their own keeps it, if the fighters have it (Fighters.adopt); the colours are for when they do not.
  return { shirt: SHIRTS[field(1, 16)], trousers: TROUSER_COLOURS[field(16, 16)], skin: SKINS[field(256, 4)], hair: HAIRS[field(1024, 8)], shortSleeves: field(65536, 2) === 1, size: field(8192, 8) * 0.022 + 0.9, model: passerbyOf(look)?.id };
}

/**
 * Gizha (story tab, the cast): Gio, 25, wiry. His own model (public/characters/gizha, Meshy); the colours, a football
 * shirt of no real club, are what he wears if it cannot be loaded.
 */
export const GIZHA: Dress = { shirt: '#2f6fd0', trousers: '#2a2d33', skin: SKINS[1], hair: HAIRS[0], shortSleeves: true, size: 0.97, model: 'gizha' };
/**
 * Lasha (story tab, the cast): 24, the clever one, slim, in a clean hoodie; no pistol. His own model
 * (public/characters/lasha, Meshy); the colours are what he wears if it cannot be loaded.
 */
export const LASHA: Dress = { shirt: '#5b6270', trousers: '#1f2a3a', skin: SKINS[0], hair: HAIRS[0], shortSleeves: false, size: 0.98, model: 'lasha' };

// ---------------------------------------------------------------- the groups with no names (step 16.2)

/** Rezo's men: tracksuits. The top and the trousers match. */
const TRACKSUITS = ['#15171b', '#1c2742', '#2c2e33', '#3b1d26', '#173328'];
/** Builders: the vest, and the helmet where the hair is. */
const VESTS = ['#e6d21f', '#f07a1a'], HELMETS = ['#f2f0e6', '#f0c419', '#e8651a'];
/** Otar's men: leather coats, and the hair of men past fifty. */
const LEATHER = ['#1d1714', '#2b1e16', '#141416', '#33261c'], GREYS = [HAIRS[5], HAIRS[6], HAIRS[4]];

/**
 * The models of the groups (made in Meshy, public/characters/<id>), two to a group, worn by turns. Fighters loads them
 * after it starts (Fighters.create); until then, or if one cannot be loaded, the colours below are worn on the stand-in.
 */
export const GROUP_MODELS = {
  police: ['officer-man', 'officer-woman'],
  rezo: ['rezo-bald', 'rezo-chain'],
  security: ['guard-big', 'guard-bald'],
  builders: ['builder-old', 'builder-young'],
  otar: ['otar-coat', 'otar-jacket'],
} as const;
const worn = (group: keyof typeof GROUP_MODELS, n: number): string => GROUP_MODELS[group][n % 2];

/** One of Rezo's men, picked by `n`. */
export function tracksuit(n: number): Dress {
  const suit = TRACKSUITS[n % TRACKSUITS.length];
  return { shirt: suit, trousers: suit, skin: SKINS[(n >> 2) % 3], hair: HAIRS[n % 2 ? 0 : 4], shortSleeves: false, size: 0.99 + ((n * 7) % 5) * 0.015, model: worn('rezo', n) };
}

export const GROUPS = {
  /** Patrol police: the dark uniform and the cap, as the officers of the street wear (step 13.2). */
  police: { name: 'Patrol police', dress: (n: number): Dress => ({ shirt: UNIFORM.shirt, trousers: UNIFORM.trousers, skin: SKINS[n % 4], hair: UNIFORM.cap, shortSleeves: false, size: 0.97 + ((n * 3) % 3) * 0.022, model: worn('police', n) }) },
  rezo: { name: "Rezo's men", dress: tracksuit },
  /** Zaza's security: black polo shirts, big men. (The earpiece is too small to show on this body.) */
  security: { name: "Zaza's security", dress: (n: number): Dress => ({ shirt: '#0e0f11', trousers: n % 2 ? '#1a1c20' : '#23262b', skin: SKINS[(n >> 1) % 3], hair: HAIRS[n % 3 === 2 ? 4 : 0], shortSleeves: true, size: 1.03 + ((n * 5) % 4) * 0.012, wide: 1.08, model: worn('security', n) }) },
  /** Builders: high-visibility vests over bare forearms, helmets, dusty boots. */
  builders: { name: 'Builders', dress: (n: number): Dress => ({ shirt: VESTS[n % VESTS.length], trousers: n % 3 ? '#4b4a45' : '#2f3a4d', skin: SKINS[1 + (n % 3)], hair: HELMETS[n % HELMETS.length], shortSleeves: true, size: 0.96 + ((n * 7) % 5) * 0.015, shoes: '#6b5a44', model: worn('builders', n) }) },
  /** Otar's men: older, in leather coats. */
  otar: { name: "Otar's men", dress: (n: number): Dress => ({ shirt: LEATHER[n % LEATHER.length], trousers: n % 2 ? '#1b1c1f' : '#26221f', skin: SKINS[n % 3], hair: GREYS[n % GREYS.length], shortSleeves: false, size: 0.97 + ((n * 3) % 4) * 0.012, wide: 1.06, model: worn('otar', n) }) },
} as const;
export type Group = keyof typeof GROUPS;

// ---------------------------------------------------------------- putting it on

/** Gives every corner of the model a `part` (skin, shirt, trousers…), as the crowd's model has, for `clothes` to colour. */
export function markParts(figure: Figure): void {
  const rig = figure.rig, partOf = bodyParts(rig.humanoid);
  rig.rest();
  rig.object.updateMatrixWorld(true);
  const headY = rig.humanoid ? new THREE.Vector3().setFromMatrixPosition(rig.humanoid.head.matrixWorld) : null;
  const v = new THREE.Vector3();
  let top = 0;
  const heads: { g: THREE.BufferAttribute; i: number; y: number; z: number }[] = [];
  for (const mesh of rig.meshes) {
    const g = mesh.geometry, P = g.getAttribute('position'), J = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight');
    const part = new THREE.Float32BufferAttribute(new Float32Array(P.count), 1);
    for (let i = 0; i < P.count; i++) {
      let a = 0;
      for (let k = 1; k < 4; k++) if (W.getComponent(i, k) > W.getComponent(i, a)) a = k;
      const what = partOf(mesh.skeleton.bones[J.getComponent(i, a)]);
      part.setX(i, what);
      v.fromBufferAttribute(P as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
      top = Math.max(top, v.y);
      if (what === HAIR) heads.push({ g: part, i, y: v.y, z: v.z });
    }
    g.setAttribute('part', part);
  }
  // The head is all "hair" so far: below the hairline it is skin. Hair covers the crown, and comes lower at the back (the figure faces -z).
  if (headY) for (const h of heads) {
    const up = (h.y - headY.y) / Math.max(0.05, top - headY.y), back = h.z - headY.z;
    if (!(up > 0.66 || (back > 0.01 && up > 0.3))) h.g.setX(h.i, SKIN);
  }
}

/** A material that colours the model's parts as `dress` says. */
export function clothes(dress: Dress): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85 });
  const part: Node = attribute('part', 'float');
  const is = (k: number): Node => step(k - 0.5, part).mul(step(part, k + 0.5));
  const c = (hex: string): Node => uniform(new THREE.Color(hex));
  const shirt = c(dress.shirt), skin = c(dress.skin);
  const color: Node = skin.mul(is(SKIN)).add(shirt.mul(is(SHIRT))).add(c(dress.trousers).mul(is(TROUSERS))).add(c(dress.shoes ?? '#0d0b0a').mul(is(SHOES)))
    .add(c(dress.hair).mul(is(HAIR))).add(mix(shirt, skin, dress.shortSleeves ? 1 : 0).mul(is(FOREARM)));
  m.colorNode = color;
  return lit(m, color);
}

/** Puts a dress on a copy of the stand-in's body whose corners are marked (`markParts`): its colours and its build. */
export function putOn(object: THREE.Object3D, dress: Dress): void {
  const material = clothes(dress);
  object.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry.getAttribute('part')) mesh.material = material;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });
  const wide = dress.size * (dress.wide ?? 1);
  object.scale.set(wide, dress.size, wide);
}
