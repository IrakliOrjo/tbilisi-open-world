// Writes meshes to a binary glTF file. Materials are stored by name only; the
// game supplies the real materials, so textures are shared by every tile.
import { writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import type { Mesh } from './mesh.ts';

export interface GlbMesh {
  /** Node name; also the material name unless `material` is given. */
  name: string;
  material?: string;
  mesh: Mesh;
  /** Whether the game should build a physics collider from this mesh. */
  collide: boolean;
  /** False for meshes that exist only for physics. */
  visible?: boolean;
  extras?: Record<string, unknown>;
}

/**
 * Writes one file. Vertex positions are stored relative to `origin`
 * (game space: x east, y up, z south) and the node is translated back.
 * With `compact`, positions are stored as 16-bit integers and normals and
 * colours as 8-bit, which makes the file about a third of the size.
 */
export async function writeGlb(path: string, origin: [number, number, number], meshes: GlbMesh[], compact = false): Promise<number> {
  const doc = new Document();
  if (compact) doc.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const materials = new Map<string, ReturnType<Document['createMaterial']>>();
  let triangles = 0;
  for (const m of meshes) {
    const src = m.mesh;
    if (src.empty) continue;
    const count = src.pos.length / 3;
    let scale = 1;
    const prim = doc.createPrimitive();
    if (compact) {
      let reach = 1e-6;
      for (let i = 0; i < src.pos.length; i++) reach = Math.max(reach, Math.abs(src.pos[i] - origin[i % 3]));
      scale = reach;
      const positions = new Int16Array(src.pos.length);
      for (let i = 0; i < src.pos.length; i++) positions[i] = Math.round(((src.pos[i] - origin[i % 3]) / reach) * 32767);
      const normals = new Int8Array(src.nrm.length);
      for (let i = 0; i < src.nrm.length; i++) normals[i] = Math.round(src.nrm[i] * 127);
      prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(positions).setNormalized(true).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setNormalized(true).setBuffer(buffer));
      if (src.hasColor) {
        const colors = new Uint8Array(src.col.length);
        for (let i = 0; i < src.col.length; i++) colors[i] = Math.round(src.col[i] * 255);
        prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(colors).setNormalized(true).setBuffer(buffer));
      }
    } else {
      const positions = new Float32Array(src.pos.length);
      for (let i = 0; i < src.pos.length; i++) positions[i] = src.pos[i] - origin[i % 3];
      prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(src.nrm)).setBuffer(buffer));
      if (src.hasColor) prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Float32Array(src.col)).setBuffer(buffer));
    }
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(count > 65535 ? new Uint32Array(src.idx) : new Uint16Array(src.idx)).setBuffer(buffer));
    const matName = m.material ?? m.name;
    let mat = materials.get(matName);
    if (!mat) materials.set(matName, (mat = doc.createMaterial(matName)));
    prim.setMaterial(mat);
    const node = doc.createNode(m.name)
      .setMesh(doc.createMesh(m.name).addPrimitive(prim))
      .setTranslation(origin)
      .setScale([scale, scale, scale])
      .setExtras({ collide: m.collide, visible: m.visible !== false, ...m.extras });
    scene.addChild(node);
    triangles += src.idx.length / 3;
  }
  const bytes = await new NodeIO().registerExtensions([KHRMeshQuantization]).writeBinary(doc);
  writeFileSync(path, bytes);
  return triangles;
}
