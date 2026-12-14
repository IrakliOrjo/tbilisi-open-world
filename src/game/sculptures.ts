// Sculptures and other models made elsewhere that stand in the street (the world file lists them: manifest.models).
// Each is a file public/props/<model>/<model>.glb, scaled to the height the list gives, turned to its heading and set
// down once the ground under it has loaded. Its front is at +z in the file. It is solid if the list gives it a box.
import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { lit } from './light.ts';
import { fitPictures } from './pictures.ts';
import type { Physics } from './physics.ts';
import type { World } from './world.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
type Placed = NonNullable<World['manifest']['models']>[number];

export class Sculptures {
  /** How many stand in the world by now. */
  built = 0;
  private readonly waiting: Placed[];
  private readonly files = new Map<string, THREE.Object3D | null>();
  private readonly asked = new Set<string>();
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly physics: Physics;
  private readonly reflections: THREE.Texture | null;

  constructor(scene: THREE.Scene, world: World, physics: Physics, reflections: THREE.Texture | null) {
    this.scene = scene;
    this.world = world;
    this.physics = physics;
    this.reflections = reflections;
    this.waiting = [...(world.manifest.models ?? [])];
  }

  /** Call every frame: stands each sculpture whose model and ground have loaded. */
  update(): void {
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const p = this.waiting[i];
      if (!this.asked.has(p.model)) { this.asked.add(p.model); this.load(p.model); }
      const model = this.files.get(p.model);
      if (model === null) { this.waiting.splice(i, 1); continue; } // the file could not be loaded
      if (!model || this.world.groundState(p.x, -p.y) !== 'ready') continue;
      this.waiting.splice(i, 1);
      this.stand(p, model);
    }
  }

  private load(name: string): void {
    new GLTFLoader().loadAsync(`/props/${name}/${name}.glb`).then(async (gltf) => {
      const body = gltf.scene;
      body.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // As with the other Meshy models: its own picture, lit by the game's sun and lamps, with the street reflected in it.
        const old = mesh.material as THREE.MeshStandardMaterial, m = new THREE.MeshStandardNodeMaterial();
        m.map = old.map;
        m.roughnessMap = old.roughnessMap;
        m.metalnessMap = old.metalnessMap;
        m.normalMap = old.normalMap;
        m.roughness = old.roughness;
        m.metalness = old.metalness;
        if (this.reflections) m.envMap = this.reflections;
        const colour: Node = old.map ? texture(old.map, uv()).rgb : null;
        mesh.material = colour ? lit(m, colour) : m;
        mesh.castShadow = mesh.receiveShadow = true;
      });
      // Smaller pictures at the lower levels, and none kept unpacked in the page once the graphics card has them.
      await fitPictures(body);
      this.files.set(name, body);
    }, (e) => { console.warn(`The model ${name} could not be loaded.`, e); this.files.set(name, null); });
  }

  private stand(p: Placed, model: THREE.Object3D): void {
    const body = model.clone();
    body.position.set(0, 0, 0);
    body.scale.setScalar(1);
    body.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(body), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const k = p.size / (size.y || 1);
    body.scale.setScalar(k);
    body.position.set(-mid.x * k, -box.min.y * k, -mid.z * k);
    // The ground as it is drawn there (a raised sidewalk stands higher than the height map says).
    const top = this.world.heightAt(p.x, -p.y) + 3;
    const hit = this.physics.raycast(p.x, top, -p.y, 0, -1, 0, 8, undefined, true);
    const ground = (hit === null ? top - 3 : top - hit) + p.lift;
    const group = new THREE.Group();
    group.add(body);
    group.position.set(p.x, ground, -p.y);
    // The file's front is at +z, which is map south: turned so, it faces `heading`.
    group.rotation.y = Math.PI - p.heading;
    this.scene.add(group);
    if (p.width > 0 && p.depth > 0) this.physics.addBox(p.x, ground + p.size / 2, -p.y, p.width / 2, p.size / 2, p.depth / 2, -p.heading);
    this.built++;
  }
}
