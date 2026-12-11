// Vano's car: an old green saloon standing with its boot open, full of what he sells (step 16.1).
// It is a thing of the street, not a car of the game: it never drives, cannot be entered, and is solid.
// The model was made in Meshy from a picture (public/props/vano-car); its nose is at -x in the file.
import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { lit } from './light.ts';
import type { Physics } from './physics.ts';
import type { World } from './world.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/**
 * Where it stands (picked on 12 Dec 2026 from above): in the short dead end of the street beside the park, west of
 * the corner with Dariali Lane, where no traffic lane runs. Its nose points at the park (`heading`, degrees clockwise
 * from north), so the open boot faces the corner. `length` is the real car's, metres; `roof` is how high it is solid.
 */
export const VANO_CAR = { x: -4019.8, y: 1653.4, heading: 262, length: 4.2, roof: 1.38 };

const FILE = '/props/vano-car/vano-car.glb';

interface Loaded { body: THREE.Object3D; halfWidth: number }
let loading: Promise<Loaded | null> | null = null;
let loaded: Loaded | null = null;

/** The model, scaled to the car's length, standing on y = 0 with its middle over the origin and its nose at -x. */
function load(reflections: THREE.Texture | null): Promise<Loaded | null> {
  return new GLTFLoader().loadAsync(FILE).then((gltf) => {
    const body = gltf.scene;
    body.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(body), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const k = VANO_CAR.length / size.x;
    body.scale.setScalar(k);
    body.position.set(-mid.x * k, -box.min.y * k, -mid.z * k);
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Meshy's paint is made to be seen in a reflection (streetEnvironment.ts); the lamps of the street light it too.
      const old = mesh.material as THREE.MeshStandardMaterial, m = new THREE.MeshStandardNodeMaterial();
      m.map = old.map;
      m.roughnessMap = old.roughnessMap;
      m.metalnessMap = old.metalnessMap;
      m.normalMap = old.normalMap;
      m.roughness = old.roughness;
      m.metalness = old.metalness;
      if (reflections) m.envMap = reflections;
      const colour: Node = old.map ? texture(old.map, uv()).rgb : null;
      mesh.material = colour ? lit(m, colour) : m;
      mesh.castShadow = mesh.receiveShadow = true;
    });
    return { body, halfWidth: (size.z * k) / 2 };
  }, (e) => { console.warn("Vano's car could not be loaded.", e); return null; });
}

/**
 * Stands the car on its spot. Null while its model or the ground there has not loaded yet: ask again later.
 */
export function buildVanoCar(scene: THREE.Scene, world: World, physics: Physics, reflections: THREE.Texture | null): THREE.Group | null {
  loading ??= load(reflections).then((l) => (loaded = l));
  const { x, y, length, roof } = VANO_CAR;
  if (!loaded || world.groundState(x, -y) !== 'ready') return null;
  const top = world.heightAt(x, -y) + 3;
  const hit = physics.raycast(x, top, -y, 0, -1, 0, 8, undefined, true);
  const ground = hit === null ? top - 3 : top - hit;
  const heading = (VANO_CAR.heading * Math.PI) / 180;
  // Solid to the roof, as long and as wide as it is (the raised lid is not: nobody can reach it).
  physics.addBox(x, ground + roof / 2, -y, loaded.halfWidth, roof / 2, length / 2, -heading);
  const car = new THREE.Group();
  car.add(loaded.body);
  car.position.set(x, ground, -y);
  // The file's nose is at -x; turned so, it points the way of `heading`.
  car.rotation.y = -(heading + Math.PI / 2);
  scene.add(car);
  return car;
}
