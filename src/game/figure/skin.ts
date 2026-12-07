// Makes a loaded model sit in the game's light: it casts and takes shadows,
// and at night it is lit by the street lamps like everything else.
import * as THREE from 'three/webgpu';
import { materialColor, materialEmissive } from 'three/tsl';
import { lampGlow } from '../light.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export function dress(model: THREE.Object3D): void {
  const made = new Map<THREE.Material, THREE.Material>();
  const convert = (m: THREE.Material): THREE.Material => {
    let out = made.get(m);
    if (out) return out;
    const src = m as Loose;
    if (src.isNodeMaterial) out = m;
    else if (src.isMeshStandardMaterial) {
      // The same material in the form the game's shaders can add to.
      const n: Loose = src.isMeshPhysicalMaterial ? new THREE.MeshPhysicalNodeMaterial() : new THREE.MeshStandardNodeMaterial();
      for (const key in src) n[key] = src[key];
      out = n as THREE.Material;
    } else if (src.isMeshPhongMaterial || src.isMeshLambertMaterial) {
      // Older material kinds (usual in .fbx files) carry shine settings that do not suit daylight: keep colour and texture only.
      out = new THREE.MeshStandardNodeMaterial({
        name: src.name, color: src.color, map: src.map, normalMap: src.normalMap ?? null, alphaMap: src.alphaMap, emissive: src.emissive, emissiveIntensity: src.emissiveIntensity, emissiveMap: src.emissiveMap,
        transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest, side: src.side, vertexColors: src.vertexColors, roughness: 0.8, metalness: 0,
      });
    } else out = m;
    if ((out as Loose).isMeshStandardNodeMaterial) (out as THREE.MeshStandardNodeMaterial).emissiveNode = (materialEmissive as Loose).add(lampGlow(materialColor));
    made.set(m, out);
    return out;
  };
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // The outline used for skipping off-screen objects is the starting pose's; a running figure leaves it.
    mesh.frustumCulled = false;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(convert) : convert(mesh.material);
  });
}
