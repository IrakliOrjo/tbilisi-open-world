// Step 5.3, first half: finding out which bone is which.
//
// Every modelling tool names the bones of a human skeleton differently
// ("mixamorig:LeftForeArm", "lowerarm_l", "DEF-forearm.L", "Bip01 L Forearm").
// To play one skeleton's animation on another, both have to be read as the
// same list of body parts. Only five bones are looked up by name: the head,
// the two hands and the two feet. The rest follow from how the skeleton is
// wired: the hips are where the legs and the spine meet, the arm is whatever
// lies between the spine and the hand, and so on.
import * as THREE from 'three/webgpu';

export type Side = 'left' | 'right';
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;
export type Finger = (typeof FINGERS)[number];

export interface Limbs {
  /** Collar bone. Not every skeleton has one. */
  shoulder?: THREE.Bone;
  upperArm: THREE.Bone;
  lowerArm: THREE.Bone;
  hand: THREE.Bone;
  upperLeg: THREE.Bone;
  lowerLeg: THREE.Bone;
  foot: THREE.Bone;
  toes?: THREE.Bone;
  /** Up to three joints per finger, knuckle first. */
  fingers: Partial<Record<Finger, THREE.Bone[]>>;
}

export interface Humanoid {
  hips: THREE.Bone;
  /** Bones between the hips and the neck, lowest first. */
  spine: THREE.Bone[];
  neck: THREE.Bone[];
  head: THREE.Bone;
  left: Limbs;
  right: Limbs;
}

/** The names accepted under "bones" in character.json. */
/**
 * Step 12.5: someone sitting in a car. The seated motion holds the shins straight down, as on a chair; in a car the floor
 * is higher, so the feet would show under it. Through the windows the legs are out of sight anyway: while seated, the
 * shins and feet are folded away to nothing. Call after the motion has posed the figure, each frame; `false` undoes it.
 */
export function tuckLegs(h: Humanoid | null, tucked: boolean): void {
  if (!h) return;
  const s = tucked ? 0.001 : 1;
  for (const l of [h.left, h.right]) if (l.lowerLeg.scale.x !== s) l.lowerLeg.scale.setScalar(s);
}

export const NAMEABLE = [
  'hips', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
] as const;
export type BoneKey = (typeof NAMEABLE)[number];

/** Thrown with a message meant to be read by the person adding a character. */
export class FigureError extends Error {}

/** The name a bone had in its file. The loader replaces some characters; the original is kept beside it. */
export const fileName = (o: THREE.Object3D): string => (typeof o.userData.name === 'string' ? o.userData.name : o.name);

/** Splits "mixamorig:LeftForeArm", "DEF-upper_arm.L" or "Bip01 L Thigh" into lower-case words. */
export function words(name: string): string[] {
  return name
    .replace(/(left|right)/gi, ' $1 ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Words that say nothing about which body part a bone is. */
const NOISE = new Set(['mixamorig', 'def', 'bip', 'cc', 'base', 'j', 'c', 'b', 'valvebiped', 'armature', 'rig', 'bone', 'joint', 'jnt', 'skeleton', 'sk', 'bn', 'character']);
const FINGER_WORDS: Record<string, Finger> = { thumb: 'thumb', index: 'index', middle: 'middle', mid: 'middle', ring: 'ring', pinky: 'little', little: 'little' };
/** Helper bones that drive or follow the real ones and must not be mistaken for them. */
const HELPER = /^(ik|fk|ctrl|control|pole|target|twist|roll|mch|org|helper|aim|socket|attach|weapon|prop)$/;

interface Named { bone: THREE.Bone; words: string[]; side: Side | null; core: string; depth: number }

function describe(bone: THREE.Bone, depth: number): Named {
  const w = words(fileName(bone));
  const side: Side | null = w.includes('left') || w.includes('l') ? 'left' : w.includes('right') || w.includes('r') ? 'right' : null;
  const core = w.filter((x) => !NOISE.has(x) && !/^\d+$/.test(x) && !['left', 'right', 'l', 'r'].includes(x)).join(' ');
  return { bone, words: w, side, core, depth };
}

/** All bones under a model, in order from the root down, with how deep each sits. */
export function listBones(model: THREE.Object3D): Map<THREE.Bone, number> {
  const out = new Map<THREE.Bone, number>();
  const visit = (o: THREE.Object3D, depth: number): void => {
    if ((o as THREE.Bone).isBone) out.set(o as THREE.Bone, depth);
    for (const c of o.children) visit(c, depth + 1);
  };
  visit(model, 0);
  return out;
}

const boneChildren = (b: THREE.Object3D): THREE.Bone[] => b.children.filter((c): c is THREE.Bone => (c as THREE.Bone).isBone);
const isAncestor = (a: THREE.Object3D, b: THREE.Object3D): boolean => {
  for (let p: THREE.Object3D | null = b; p; p = p.parent) if (p === a) return true;
  return false;
};

/**
 * Works out the body parts of a skeleton. `given` holds bones named by hand
 * in character.json; they are used as they are.
 */
export function findHumanoid(model: THREE.Object3D, given: Partial<Record<BoneKey, string>> = {}): Humanoid {
  const depths = listBones(model);
  if (depths.size === 0) throw new FigureError('The model has no skeleton, so it cannot be animated. Rig it first (mixamo.com does this for free) and export it again.');
  const all = [...depths].map(([bone, depth]) => describe(bone, depth));
  const byName = (key: BoneKey): THREE.Bone | undefined => {
    const want = given[key];
    if (!want) return undefined;
    const hit = all.find((n) => fileName(n.bone) === want || n.bone.name === want);
    if (!hit) throw new FigureError(`"bones" names "${want}" for ${key}, but the skeleton has no bone called that. It has: ${all.map((n) => fileName(n.bone)).join(', ')}`);
    return hit.bone;
  };

  /** The bone best called `exact` (or one of `also`), on one side or in the middle. Shallowest wins. */
  const anchor = (exact: string, also: string[], side: Side | null): THREE.Bone | undefined => {
    const fits = all.filter((n) => n.side === side && [exact, ...also].some((w) => n.words.includes(w))
      && !n.words.some((w) => HELPER.test(w) || w in FINGER_WORDS || ['toe', 'ball', 'top', 'end', 'nub', 'front'].includes(w)));
    fits.sort((a, b) => Number(b.core === exact) - Number(a.core === exact) || a.depth - b.depth);
    return fits[0]?.bone;
  };

  const head = byName('head') ?? anchor('head', [], null);
  const hands = { left: byName('leftHand') ?? anchor('hand', ['wrist', 'fist', 'palm'], 'left'), right: byName('rightHand') ?? anchor('hand', ['wrist', 'fist', 'palm'], 'right') };
  const feet = { left: byName('leftFoot') ?? anchor('foot', ['ankle'], 'left'), right: byName('rightFoot') ?? anchor('foot', ['ankle'], 'right') };
  const missing = [!head && 'head', !hands.left && 'leftHand', !hands.right && 'rightHand', !feet.left && 'leftFoot', !feet.right && 'rightFoot'].filter(Boolean);
  if (!head || !hands.left || !hands.right || !feet.left || !feet.right) {
    throw new FigureError(`Could not tell which bone is the ${missing.join(', ')}. Name them under "bones" in character.json. The skeleton's bones are: ${all.map((n) => fileName(n.bone)).join(', ')}`);
  }

  // The hips: the lowest bone that carries both legs and the head.
  let hips = byName('hips');
  if (!hips) {
    for (let p: THREE.Object3D | null = feet.left; p; p = p.parent) {
      if ((p as THREE.Bone).isBone && isAncestor(p, feet.right) && isAncestor(p, head)) { hips = p as THREE.Bone; break; }
    }
  }
  if (!hips) throw new FigureError('Could not find the hips: no bone carries both legs and the head. Name it as "hips" under "bones" in character.json.');
  const root = hips;

  /** Bones from just below `top` down to just above `bottom`. */
  const between = (top: THREE.Object3D, bottom: THREE.Bone): THREE.Bone[] => {
    const chain: THREE.Bone[] = [];
    for (let p = bottom.parent; p && p !== top; p = p.parent) if ((p as THREE.Bone).isBone) chain.unshift(p as THREE.Bone);
    return chain;
  };
  const trunk = between(root, head);
  const firstNeck = trunk.findIndex((b) => words(fileName(b)).includes('neck'));
  // With no bone called "neck", the last one before the head is taken for it.
  const split = firstNeck >= 0 ? firstNeck : trunk.length >= 3 ? trunk.length - 1 : trunk.length;
  const spine = trunk.slice(0, split), neck = trunk.slice(split);
  const onTrunk = new Set<THREE.Object3D>([root, ...trunk]);

  /**
   * The bones of an arm or leg above its hand or foot, as segments: bones
   * that share a name apart from a number ("forearm", "forearm.001") are one
   * segment split in two, and the first of them is the one to turn.
   */
  const segments = (end: THREE.Bone): THREE.Bone[] => {
    const chain: THREE.Bone[] = [];
    for (let p = end.parent; p && !onTrunk.has(p); p = p.parent) if ((p as THREE.Bone).isBone) chain.unshift(p as THREE.Bone);
    const out: THREE.Bone[] = [];
    let last = '';
    for (const b of chain) {
      const d = describe(b, 0);
      if (d.words.some((w) => HELPER.test(w))) continue;
      if (d.core !== last || d.core === '') out.push(b);
      last = d.core;
    }
    return out;
  };

  const limbs = (side: Side): Limbs => {
    const hand = hands[side]!, foot = feet[side]!;
    const key = (part: string): BoneKey => `${side}${part}` as BoneKey;
    const arm = segments(hand), leg = segments(foot);
    const upperArm = byName(key('UpperArm')) ?? arm.at(-2), lowerArm = byName(key('LowerArm')) ?? arm.at(-1);
    const upperLeg = byName(key('UpperLeg')) ?? leg.at(-2), lowerLeg = byName(key('LowerLeg')) ?? leg.at(-1);
    if (!upperArm || !lowerArm) throw new FigureError(`The ${side} arm has fewer than two bones between the body and the hand. Name them as ${key('UpperArm')} and ${key('LowerArm')} under "bones" in character.json.`);
    if (!upperLeg || !lowerLeg) throw new FigureError(`The ${side} leg has fewer than two bones between the hips and the foot. Name them as ${key('UpperLeg')} and ${key('LowerLeg')} under "bones" in character.json.`);
    const shoulder = byName(key('Shoulder')) ?? (arm.length >= 3 ? arm.at(-3) : undefined);
    const kids = boneChildren(foot).filter((c) => !words(fileName(c)).some((w) => HELPER.test(w)));
    const toes = byName(key('Toes')) ?? kids.find((c) => words(fileName(c)).some((w) => w === 'toe' || w === 'toes' || w === 'ball')) ?? (kids.length === 1 && boneChildren(kids[0]).length > 0 ? kids[0] : undefined);

    const fingers: Limbs['fingers'] = {};
    const under: Named[] = [];
    const collect = (b: THREE.Bone, depth: number): void => { for (const c of boneChildren(b)) { under.push(describe(c, depth)); collect(c, depth + 1); } };
    collect(hand, 0);
    for (const n of under.sort((a, b) => a.depth - b.depth)) {
      const finger = n.words.map((w) => FINGER_WORDS[w]).find(Boolean);
      // The bone inside the palm is not part of the finger that bends.
      if (!finger || fingers[finger] || n.words.includes('metacarpal') || n.words.some((w) => HELPER.test(w))) continue;
      const chain = [n.bone];
      while (chain.length < 3) {
        const next = boneChildren(chain.at(-1)!)[0];
        if (!next || boneChildren(next).length === 0 && /end|nub|tip/.test(describe(next, 0).core)) break;
        chain.push(next);
      }
      fingers[finger] = chain;
    }
    return { shoulder, upperArm, lowerArm, hand, upperLeg, lowerLeg, foot, toes, fingers };
  };

  return { hips: root, spine, neck, head, left: limbs('left'), right: limbs('right') };
}

/** Every body part that was found, under a fixed name, for showing and for pairing two skeletons. */
export function namedBones(h: Humanoid): Map<string, THREE.Bone> {
  const out = new Map<string, THREE.Bone>();
  out.set('hips', h.hips);
  h.spine.forEach((b, i) => out.set(`spine${i + 1}`, b));
  h.neck.forEach((b, i) => out.set(`neck${i + 1}`, b));
  out.set('head', h.head);
  for (const side of ['left', 'right'] as const) {
    const l = h[side];
    const put = (part: string, b?: THREE.Bone): void => { if (b) out.set(`${side}${part}`, b); };
    put('Shoulder', l.shoulder); put('UpperArm', l.upperArm); put('LowerArm', l.lowerArm); put('Hand', l.hand);
    put('UpperLeg', l.upperLeg); put('LowerLeg', l.lowerLeg); put('Foot', l.foot); put('Toes', l.toes);
    for (const f of FINGERS) l.fingers[f]?.forEach((b, i) => put(`${f[0].toUpperCase()}${f.slice(1)}${i + 1}`, b));
  }
  return out;
}
