// Step 12.5: car glass you can see through, and the people behind it.
//
// The cars of the street keep their dark glass. A real car (the one driven,
// those left about, a mission's) has glass you can see through and a dark
// inside, so whoever sits in it shows. A bullet that meets the glass goes on
// into the car and can strike them; one that meets the metal stops there.
//
// Where the glass is: a car drawn in code marks its glass in its colours. A car
// from a model file paints its windows into one picture with the rest, so its
// vehicle.json says where they are: the glasshouse seen from the side, the
// pillars between the side windows, and how far out the windscreen reaches.
import * as THREE from 'three/webgpu';
import { abs, float, frontFacing, normalGeometry, positionGeometry, step, varying, vec3 } from 'three/tsl';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Where a car's glass is, in the car's own space: metres, nose towards -z, x to the right, y up from the ground. */
export interface Glass {
  /** The glasshouse seen from the side: [z, y] points going round it, a shape with no dents. Windscreen and rear window lie in it. */
  outline: [number, number][];
  /** The side windows seen from the side, when they reach less far than the glasshouse (a long sloping windscreen pillar); else `outline`. */
  side?: [number, number][];
  /** Metal between the side windows, each from z to z. */
  pillars?: [number, number][];
  /** The windscreen and rear window are glass this far either side of the middle; beyond it are the corner pillars. */
  half: number;
}

/** The colour of a car's inside, seen through its glass. */
export const INTERIOR = new THREE.Color('#141416');
/** How much of what is behind the glass it lets through: a little tinted. */
const SEE = 0.65;

/** Which way round the outline goes: 1 or -1, so that "inside" is where every edge has the point on the same side. */
function turn(outline: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < outline.length; i++) {
    const [z0, y0] = outline[i], [z1, y1] = outline[(i + 1) % outline.length];
    area += z0 * y1 - z1 * y0;
  }
  return area >= 0 ? 1 : -1;
}

/** Is the point (z, y) inside the glasshouse seen from the side? */
function within(outline: [number, number][], z: number, y: number): boolean {
  const s = turn(outline);
  for (let i = 0; i < outline.length; i++) {
    const [z0, y0] = outline[i], [z1, y1] = outline[(i + 1) % outline.length];
    if (s * ((z1 - z0) * (y - y0) - (y1 - y0) * (z - z0)) < 0) return false;
  }
  return true;
}

/** Glass faces sideways when its normal leans this much towards x; a roof faces up this much. (Facing down is allowed: some models give their glass an inner face.) */
const SIDEWAYS = 0.55, ROOF = 0.93;

/** Is the point (x, y, z) of a car's surface, facing (nx, ny, nz), on its glass? All in the car's own space. */
export function onGlass(g: Glass, x: number, y: number, z: number, nx: number, ny: number): boolean {
  if (ny > ROOF) return false;
  if (Math.abs(nx) > SIDEWAYS) return within(g.side ?? g.outline, z, y) && !g.pillars?.some(([a, b]) => z > a && z < b);
  return within(g.outline, z, y) && Math.abs(x) < g.half;
}

/** The same as `onGlass`, for the shader: 1 on glass, 0 elsewhere. */
function glassNode(g: Glass): Node {
  const p: Node = varying(positionGeometry), n: Node = varying(normalGeometry);
  const inside = (outline: [number, number][]): Node => {
    const s = turn(outline);
    let all: Node = float(1);
    for (let i = 0; i < outline.length; i++) {
      const [z0, y0] = outline[i], [z1, y1] = outline[(i + 1) % outline.length];
      // s · ((z1 - z0)(y - y0) - (y1 - y0)(z - z0)) ≥ 0
      all = all.mul(step(0, p.y.sub(y0).mul(s * (z1 - z0)).sub(p.z.sub(z0).mul(s * (y1 - y0)))));
    }
    return all;
  };
  const sideways: Node = step(SIDEWAYS, abs(n.x));
  let pillar: Node = float(0);
  for (const [a, b] of g.pillars ?? []) pillar = pillar.add(step(a, p.z).mul(step(p.z, b)));
  const side: Node = sideways.mul(float(1).sub(pillar.min(1))).mul(inside(g.side ?? g.outline));
  const ends: Node = sideways.oneMinus().mul(step(abs(p.x), g.half)).mul(inside(g.outline));
  return step(n.y, ROOF).mul(side.add(ends));
}

/**
 * Makes the material of a real car show its inside where its glass is: the glass itself is left out (the glass layer
 * draws it), and the back of every face is the dark inside. `glass` is 1 on glass, as a node; or the car's `Glass`.
 */
export function openUp(m: THREE.MeshStandardNodeMaterial, glass: Node | Glass): Node {
  const mask: Node = isGlass(glass) ? glassNode(glass) : glass;
  const inside: Node = vec3(INTERIOR.r, INTERIOR.g, INTERIOR.b);
  m.side = THREE.DoubleSide;
  m.opacityNode = (m.opacityNode ? (m.opacityNode as Node) : float(1)).mul(mask.oneMinus());
  m.alphaTest = 0.5;
  m.colorNode = frontFacing.select(m.colorNode as Node, inside);
  m.roughnessNode = frontFacing.select(m.roughnessNode ? (m.roughnessNode as Node) : float(m.roughness), float(0.9));
  m.metalnessNode = frontFacing.select(m.metalnessNode ? (m.metalnessNode as Node) : float(m.metalness), float(0));
  if (m.emissiveNode) m.emissiveNode = frontFacing.select(m.emissiveNode as Node, vec3(0, 0, 0));
  return mask;
}

/** The glass layer of a real car: drawn over the rest, tinted, shiny, and see-through. `glass` as for `openUp`. */
export function glassLayer(glass: Node | Glass, environment: THREE.Texture | null = null): THREE.MeshStandardNodeMaterial {
  const mask: Node = isGlass(glass) ? glassNode(glass) : glass;
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.05, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.colorNode = vec3(0.025, 0.03, 0.035);
  m.opacityNode = mask.mul(1 - SEE);
  m.alphaTest = 0.01;
  if (environment) m.envMap = environment;
  return m;
}

function isGlass(g: Node | Glass): g is Glass {
  return Array.isArray((g as Glass).outline);
}

/** How high above the ground a seated figure's feet are put, so its head stays under the roof: from the top of the glass. */
export function sitHeight(top: number): number {
  return top - 1.42;
}
