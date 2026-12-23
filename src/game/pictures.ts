// The pictures of the models (cars, people, animals) and of the ground, and the memory they take.
//  - The files carry them packed (KTX2, written by pipeline/lib/pictures.ts) in a form that stays packed on the
//    graphics card: a car's paint, 2048 points square, is 2.7 MB there, and was 21 MB as a JPEG, which the card
//    can only hold unpacked. A picture that did come as a JPEG or PNG (a model just downloaded) still works.
//  - The page's own copy is let go once the card has the picture: nothing reads it again.
//  - At the lighter levels of quality.ts a picture is made smaller before the card gets it: half as wide and
//    high is a quarter of the memory. On a laptop without a graphics card of its own that memory is the
//    computer's own.
import type * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

/** How the pictures are made for this visit; main.ts sets it from the quality level before anything is loaded. */
export const pictures = {
  /** The pictures of the models, against the size in their files (0.5: half as wide and high). */
  models: 1,
  /** The same for the textures of the ground and the walls. */
  ground: 1,
  /** How many points wide the picture of the far ground is drawn. */
  farGround: 4096,
};

/** Reads packed pictures. The workers that do it, a few megabytes each, are let go when there has been nothing to read for a while. */
class PackedLoader extends KTX2Loader {
  private reading = 0;

  override parse(buffer: ArrayBuffer, onLoad?: (texture: THREE.CompressedTexture) => void, onError?: (e: unknown) => void): void {
    this.reading++;
    super.parse(buffer, (texture) => { this.finished(); onLoad?.(texture); }, (e) => { this.finished(); onError?.(e); });
  }

  private finished(): void {
    if (--this.reading === 0) setTimeout(() => { if (this.reading === 0) this.workerPool.dispose(); }, 5000);
  }
}

let packed: PackedLoader | null = null;

/** Finds out which packed forms this graphics card can hold. To be called once, with the renderer started, before anything with a picture is loaded. */
export function preparePictures(renderer: THREE.WebGPURenderer): void {
  packed = new PackedLoader().detectSupport(renderer);
  packed.setWorkerLimit(2);
  // Our pictures (ETC1S) gain nothing from the larger of the two forms a PC's card knows (BC7, one byte a point): the smaller (BC1, half a byte) shows them as well.
  if (packed.workerConfig.dxtSupported) packed.workerConfig.bptcSupported = false;
}

/** The loader of packed pictures (.ktx2). */
export function packedLoader(): KTX2Loader {
  if (!packed) throw new Error('preparePictures() must be called before a picture is loaded.');
  return packed;
}

/** A loader for model files with pictures in them. */
export const modelLoader = (): GLTFLoader => new GLTFLoader().setKTX2Loader(packedLoader());

const NOTHING = new Uint8Array(0);

/** No picture is made smaller than this (points along its longer side). */
const SMALLEST = 256;

/** Lets go of the texture's unpacked picture as soon as the graphics card has been given it. */
export function releaseOnceDrawn(texture: THREE.Texture | null | undefined): void {
  if (!texture || texture.onUpdate) return;
  texture.onUpdate = () => {
    texture.onUpdate = null;
    for (const size of (texture as THREE.CompressedTexture).isCompressedTexture ? texture.mipmaps! : []) (size as { data: Uint8Array }).data = NOTHING;
    const picture = texture.image as unknown;
    // (Only a picture unpacked by the browser can be closed; one drawn in the page, or an <img>, is left as it is.)
    if (typeof ImageBitmap !== 'undefined' && picture instanceof ImageBitmap) picture.close();
  };
}

/** Every picture of every material under `root` (a loaded model file). */
function picturesOf(root: THREE.Object3D): THREE.Texture[] {
  const found = new Set<THREE.Texture>();
  root.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(m)) if ((value as THREE.Texture | null)?.isTexture) found.add(value as THREE.Texture);
    }
  });
  return [...found];
}

/** A packed picture made smaller, to `scale` of its size: the file has its smaller copies, so the larger ones are left out. */
export function fitPacked(texture: THREE.Texture, scale: number): void {
  const t = texture as THREE.CompressedTexture, sizes = t.mipmaps!;
  let drop = 0;
  while (drop + 1 < sizes.length && Math.max(sizes[drop].width, sizes[drop].height) > Math.max(SMALLEST, Math.max(sizes[0].width, sizes[0].height) * scale)) drop++;
  if (!drop) return;
  t.mipmaps = sizes.slice(drop);
  t.image = { width: sizes[drop].width, height: sizes[drop].height };
  t.needsUpdate = true;
}

/**
 * Makes a model's pictures ready before it is first drawn: smaller if this visit's level says so, and let go of
 * once the graphics card has them. Give the loaded model, or its textures.
 */
export async function fitPictures(model: THREE.Object3D | readonly (THREE.Texture | null | undefined)[]): Promise<void> {
  const list = (Array.isArray(model) ? model : picturesOf(model as THREE.Object3D)) as (THREE.Texture | null | undefined)[];
  const done = new Set<unknown>();
  await Promise.all(list.map(async (texture) => {
    if (!texture) return;
    if ((texture as THREE.CompressedTexture).isCompressedTexture) { fitPacked(texture, pictures.models); releaseOnceDrawn(texture); return; }
    const picture = texture.image as unknown;
    // (Two textures may share one picture.)
    if (pictures.models < 1 && typeof ImageBitmap !== 'undefined' && picture instanceof ImageBitmap && !done.has(picture)) {
      done.add(picture);
      const k = Math.max(pictures.models, Math.min(1, SMALLEST / Math.max(picture.width, picture.height)));
      if (k < 1) {
        try {
          const small = await createImageBitmap(picture, { resizeWidth: Math.round(picture.width * k), resizeHeight: Math.round(picture.height * k), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
          for (const other of list) if (other && other.image === picture) { other.image = small; other.needsUpdate = true; }
          picture.close();
        } catch { /* the browser cannot resize it: the picture stays as it is */ }
      }
    }
    releaseOnceDrawn(texture);
  }));
}

/** A ground or wall texture, loaded as an <img>, made smaller if this visit's level says so. */
export function fitGroundPicture(texture: THREE.Texture): void {
  const image = texture.image as HTMLImageElement, k = pictures.ground;
  if (k >= 1 || !image?.width) return;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * k));
  canvas.height = Math.max(1, Math.round(image.height * k));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  texture.image = canvas;
  texture.needsUpdate = true;
}
