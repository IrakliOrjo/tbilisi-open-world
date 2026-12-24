// The cars made from model files (vehicles.ts), drawn as their maker made them: the colour, the shine and metal,
// the fine bumps (normal map), and a street reflected in them (streetEnvironment.ts). The drawn cars of cars.ts
// carry a paint number in a few numbers per copy; these carry their pictures, so each kind has its own
// material, and its copies (parked, in traffic, driven) are drawn with three.js's InstancedMesh.
//
// Per copy, besides where it stands, one number: its lamps (1 lights on, plus 2 braking), in the w of `ib`,
// the same place the drawn cars keep it, so Cars.setLamps serves both.
import * as THREE from 'three/webgpu';
import { abs, dot, float, max, min, mix, positionGeometry, step, texture, uniform, uv, varying, vec3, vec4 } from 'three/tsl';
import { glassLayer, openUp } from './glass.ts';
import { ib } from './instancing.ts';
import { lit } from './light.ts';
import type { LampArea, VehicleModel } from './vehicles.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
type Node = any;

/** Lamp areas the shader has room for at each end of a car: as many as any of them has. */
const LAMPS = 2;

const EULER = new THREE.Euler(), M = new THREE.Matrix4(), W = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

/**
 * The material of one kind of model car. Its headlamps are the discs the import laid on its nose (u = 3, beyond
 * the picture): seen only when the lights are on, when they glow. Its tyres, and the discs behind its wheels, are
 * marked u = 5: matt black rubber. Its tail lamps are the red parts of the
 * picture at its tail, which glow with the lights and more under braking.
 */
function material(model: VehicleModel, environment: THREE.Texture | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  const rubber: Node = step(4.5, uv().x), head: Node = step(2.5, uv().x).sub(rubber);
  const picture: Node = model.map ? texture(model.map, uv()).rgb : vec3(0.05, 0.05, 0.05);
  const color: Node = mix(mix(picture, vec3(1, 0.97, 0.9), head), vec3(0.025, 0.025, 0.027), rubber);
  m.colorNode = color;
  if (model.shine) {
    // glTF keeps how rough a part is in the green, how much it is metal in the blue.
    const shine: Node = texture(model.shine, uv());
    m.roughnessNode = mix(mix(shine.g, float(0.3), head), float(0.85), rubber);
    m.metalnessNode = mix(shine.b, float(0), head.add(rubber));
  } else {
    m.roughness = 0.4;
    m.metalness = 0;
  }
  if (model.bumps) m.normalMap = model.bumps;
  if (environment) m.envMap = environment;
  const lamps: Node = ib.w, braking: Node = step(1.5, lamps), lightsOn: Node = step(0.5, lamps.sub(braking.mul(2)));
  const reddish: Node = step(picture.g.add(picture.b).mul(0.75), picture.r);
  const own = model.config.lamps;
  m.alphaTest = 0.5;
  if (own) {
    // Its own lamps glow where vehicle.json says they are; the import's discs are not wanted.
    m.opacityNode = mix(float(1), float(0), head);
    const headLamp = areas(own.head ?? [], -1, model, picture, reddish), tailLamp = areas(own.tail ?? [], 1, model, picture, reddish);
    // A tail lamp's glass is red, by day as well, even where the maker painted it clear.
    const glass: Node = mix(color, color.mul(vec3(0.85, 0.1, 0.08)).add(vec3(0.12, 0, 0)), tailLamp);
    m.colorNode = glass;
    // A lit lamp glows all over its glass, its brightest parts most.
    const bright: Node = dot(picture, vec3(0.2126, 0.7152, 0.0722)).mul(0.8).add(0.45);
    m.emissiveNode = vec3(1, 0.93, 0.78).mul(headLamp.mul(bright).mul(lightsOn).mul(1.3))
      .add(vec3(1, 0.05, 0.03).mul(tailLamp.mul(bright).mul(lightsOn.mul(0.7).add(braking.mul(2.6)))));
    return lit(m, glass);
  }
  // The discs are there only when lit.
  m.opacityNode = mix(float(1), lightsOn, head);
  const tail: Node = step(model.config.length / 2 - 0.35, varying(positionGeometry).z);
  m.emissiveNode = vec3(1, 0.93, 0.78).mul(head.mul(lightsOn).mul(2.6))
    .add(vec3(1, 0.04, 0.02).mul(reddish.mul(tail).mul(lightsOn.mul(0.55).add(braking.mul(2.4)))));
  return lit(m, color);
}

/**
 * Whether each point of the body is one of these lamps (1) or not (0), at the nose (`end` -1) or the tail (+1).
 * The wheels share the material but sit round their hubs, far from either end.
 */
function areas(list: LampArea[], end: number, model: VehicleModel, picture: Node, reddish: Node): Node {
  const p: Node = varying(positionGeometry), half = model.config.length / 2;
  const luma: Node = dot(picture, vec3(0.2126, 0.7152, 0.0722));
  const top: Node = max(picture.r, max(picture.g, picture.b)), bottom: Node = min(picture.r, min(picture.g, picture.b));
  const colour: Node = top.sub(bottom).div(top.add(0.05));
  const picks: Record<string, Node> = {
    grey: step(colour, 0.3),
    dim: step(colour, 0.35).mul(step(luma, 0.8)),
    light: step(0.35, luma),
    bright: step(0.6, luma),
    dark: step(luma, 0.32),
    red: reddish,
    all: float(1),
  };
  // Where the lamps are goes in as numbers beside the shader, not written into it, and there is always room for the
  // same count: so every kind of car has the one shader, and a kind that comes during play (step O3.1) needs none
  // made, which held the picture up for a fifth of a second.
  const names = Object.keys(picks);
  let glow: Node = float(0);
  for (let i = 0; i < Math.max(LAMPS, list.length); i++) {
    const a = list[i], box: Node = uniform(a ? new THREE.Vector4(a.x[0], a.x[1], a.y[0], a.y[1]) : new THREE.Vector4(1, 0, 1, 0));
    const from: Node = uniform(a ? half - (a.depth ?? 0.6) : 1e6), which = names.indexOf(a?.pick ?? 'all');
    const chosen = names.map((_, k) => (a && k === (which < 0 ? names.length - 1 : which) ? 1 : 0));
    const first: Node = uniform(new THREE.Vector4(chosen[0], chosen[1], chosen[2], chosen[3])), second: Node = uniform(new THREE.Vector3(chosen[4], chosen[5], chosen[6]));
    const picked: Node = dot(vec4(picks.grey, picks.dim, picks.light, picks.bright), first).add(dot(vec3(picks.dark, picks.red, picks.all), second));
    const ax: Node = abs(p.x);
    const inside: Node = step(box.x, ax).mul(step(ax, box.y)).mul(step(box.z, p.y)).mul(step(p.y, box.w)).mul(step(from, p.z.mul(end)));
    glow = glow.add(inside.mul(picked));
  }
  return min(glow, 1);
}

/** A mesh drawing up to `capacity` copies of `geometry`, each with its own `ib`. */
function instanced(geometry: THREE.BufferGeometry, m: THREE.Material, capacity: number): THREE.InstancedMesh {
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(geometry.attributes)) g.setAttribute(name, geometry.getAttribute(name));
  g.setIndex(geometry.index);
  g.setAttribute('ib', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
  const mesh = new THREE.InstancedMesh(g, m, capacity);
  // (Not DynamicDrawUsage: see Pool in instancing.ts. `commit` says when the places have changed.)
  // The copies are spread round the player: the mesh as a whole is always in view.
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.count = 0;
  return mesh;
}

/** The copies of one kind of model car in one place (parked, or in traffic): bodies and wheels. */
class Fleet {
  readonly body: THREE.InstancedMesh;
  readonly left: THREE.InstancedMesh;
  readonly right: THREE.InstancedMesh;
  private readonly model: VehicleModel;

  /** `parts`: the model's own body and wheels, or its light ones for a car some way off. */
  constructor(model: VehicleModel, parts: { shell: THREE.BufferGeometry; left: THREE.BufferGeometry; right: THREE.BufferGeometry }, m: THREE.Material, capacity: number) {
    this.model = model;
    this.body = instanced(parts.shell, m, capacity);
    this.left = instanced(parts.left, m, capacity * 2);
    this.right = instanced(parts.right, m, capacity * 2);
  }

  get meshes(): THREE.InstancedMesh[] {
    return [this.body, this.left, this.right];
  }

  clear(): void {
    for (const mesh of this.meshes) mesh.count = 0;
  }

  /**
   * A car at (x, y, z) game metres, nose to `heading` (map: clockwise from north) and lifted by `pitch`; its
   * wheels rolled by `spin` radians and the front ones turned by `steer` (right positive); `lamps` as in `ib.w`.
   */
  add(x: number, y: number, z: number, heading: number, pitch: number, lamps: number, spin: number, steer: number): void {
    const body = this.body, n = body.count;
    if (n >= body.instanceMatrix.count) return;
    M.compose(P.set(x, y, z), Q.setFromEuler(EULER.set(pitch, -heading, 0, 'YXZ')), S);
    body.setMatrixAt(n, M);
    const lampsAttr = body.geometry.getAttribute('ib') as THREE.InstancedBufferAttribute;
    lampsAttr.setW(n, lamps);
    body.count = n + 1;
    const c = this.model.config;
    for (let k = 0; k < 4; k++) {
      const side = k % 2 ? 1 : -1, wheels = side < 0 ? this.left : this.right;
      // Where the wheel's hub is on the car, then turned for steering, then rolled.
      W.makeRotationAxis(Y, k < 2 ? -steer : 0).multiply(new THREE.Matrix4().makeRotationAxis(X, spin)).setPosition(side * c.track, c.wheel, c.axles[k < 2 ? 0 : 1]);
      wheels.setMatrixAt(wheels.count, W.premultiply(M));
      wheels.count++;
    }
  }

  commit(): void {
    for (const mesh of this.meshes) {
      // With no copies it is not drawn at all (nor into the shadows).
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, Math.max(1, mesh.count) * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    const lampsAttr = this.body.geometry.getAttribute('ib') as THREE.InstancedBufferAttribute;
    lampsAttr.needsUpdate = true;
  }
}

/**
 * One kind of model car: its parked copies, its copies in traffic, and the parts of one to drive. The copies near
 * the camera are drawn with all the model's triangles, those further off with the light model (`carDetail`).
 */
export class ModelCar {
  readonly model: VehicleModel;
  readonly parked: Fleet;
  readonly parkedFar: Fleet;
  readonly moving: Fleet;
  readonly movingFar: Fleet;
  private readonly material: THREE.MeshStandardNodeMaterial;
  /** Step 12.5: the one driven, or any other real one, has see-through glass where vehicle.json says its windows are. */
  private readonly liveMaterial: THREE.MeshStandardNodeMaterial;
  private readonly liveGlass: THREE.MeshStandardNodeMaterial | null;

  constructor(scene: THREE.Scene, model: VehicleModel, environment: THREE.Texture | null) {
    this.model = model;
    this.material = material(model, environment);
    const glass = model.config.glass;
    this.liveMaterial = glass ? material(model, environment) : this.material;
    if (glass) openUp(this.liveMaterial, glass);
    this.liveGlass = glass ? glassLayer(glass, environment) : null;
    this.parked = new Fleet(model, model, this.material, 96);
    this.parkedFar = new Fleet(model, model.far, this.material, 96);
    this.moving = new Fleet(model, model, this.material, 16);
    this.movingFar = new Fleet(model, model.far, this.material, 16);
    for (const fleet of [this.parked, this.parkedFar, this.moving, this.movingFar]) {
      fleet.commit();
      for (const mesh of fleet.meshes) scene.add(mesh);
    }
  }

  setEnvironment(environment: THREE.Texture): void {
    for (const m of [this.material, this.liveMaterial, this.liveGlass]) {
      if (!m) continue;
      m.envMap = environment;
      m.needsUpdate = true;
    }
  }

  /** The body and the four wheels (front left, front right, back left, back right) of one to drive, each drawn by itself. */
  makeLive(): { body: THREE.Mesh; wheels: THREE.Mesh[] } {
    const one = (g: THREE.BufferGeometry): THREE.InstancedMesh => {
      const mesh = instanced(g, this.material, 1);
      mesh.count = 1;
      mesh.setMatrixAt(0, M.identity());
      return mesh;
    };
    const body = one(this.model.shell);
    body.material = this.liveMaterial;
    // Its colours are in its pictures: no paint number to change (see Cars.paintable).
    body.geometry.userData.picture = true;
    if (this.liveGlass) {
      const glass = new THREE.InstancedMesh(body.geometry, this.liveGlass, 1);
      glass.setMatrixAt(0, M.identity());
      glass.frustumCulled = false;
      body.add(glass);
    }
    const m = this.model;
    return { body, wheels: [one(m.left), one(m.right), one(m.left), one(m.right)] };
  }
}
