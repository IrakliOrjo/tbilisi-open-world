// The pictures of the models and of the ground, written packed (KTX2, Basis Universal). A JPEG is small only in its
// file: the graphics card needs it unpacked, four bytes a point. These stay packed on the card, at half a byte a
// point (BC1 on a PC, ETC2 on a Mac or a phone), an eighth of the memory, and the file is no larger than the JPEG.
// Their smaller copies, for the distance, are in the file too.
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { NodeIO } from '@gltf-transform/core';
import type { Document, Texture } from '@gltf-transform/core';
import { encodeToKTX2 } from 'ktx2-encoder';
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

/** The power of two nearest to a side of `n` points, `most` at the most (packing works in squares of 4 × 4). */
const power = (n: number, most: number): number => Math.min(most, 2 ** Math.round(Math.log2(n)));

/**
 * One picture packed, no larger than `most` points a side. `colour`: seen as a colour; otherwise its numbers mean
 * something else (which way a surface faces, how rough it is) and are kept as they are. `upright`: written from its
 * bottom row up, as the ground's pictures are laid (three.js turns a JPEG over so when it loads one, and cannot turn a
 * packed one); a model file's pictures are not.
 */
export async function packPicture(picture: Uint8Array, most: number, colour: boolean, upright = false): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height } = await sharp(picture).metadata();
  const { data, info } = await sharp(picture).resize(power(width, most), power(height, most), { fit: 'fill' }).flip(upright).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // The encoder tells its progress on the console, a line for each size.
  const say = console.log;
  console.log = () => {};
  try {
    const packed = await encodeToKTX2(picture as Uint8Array<ArrayBuffer>, {
      isUASTC: false, qualityLevel: 255, compressionLevel: 2, generateMipmap: true, isPerceptual: colour, isSetKTX2SRGBTransferFunc: colour,
      imageDecoder: async () => ({ width: info.width, height: info.height, data: new Uint8Array(data) }),
    });
    return new Uint8Array(packed);
  } finally {
    console.log = say;
  }
}

/** Puts `picture` into a model's texture, packed. */
export async function setPacked(doc: Document, texture: Texture, picture: Uint8Array, most: number, colour: boolean): Promise<Texture> {
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  return texture.setImage(await packPicture(picture, most, colour)).setMimeType('image/ktx2').setURI('');
}

/** Packs every picture of a model that is not packed yet: the colour ones to `most.colour` points a side at the most, the others to `most.rest`. Returns how many. */
export async function packModel(doc: Document, most: { colour: number; rest: number }): Promise<number> {
  const root = doc.getRoot(), colours = new Set(root.listMaterials().flatMap((m) => [m.getBaseColorTexture(), m.getEmissiveTexture()]));
  let n = 0;
  for (const t of root.listTextures()) {
    const picture = t.getImage();
    if (!picture || t.getMimeType() === 'image/ktx2') continue;
    await setPacked(doc, t, picture, colours.has(t) ? most.colour : most.rest, colours.has(t));
    n++;
  }
  return n;
}

/** The same for a .glb file, in place. Returns how many pictures were packed; a file with none to pack is left as it is. */
export async function packFile(file: string, most: { colour: number; rest: number }): Promise<number> {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.readBinary(new Uint8Array(readFileSync(file))), n = await packModel(doc, most);
  if (n) writeFileSync(file, await io.writeBinary(doc));
  return n;
}
