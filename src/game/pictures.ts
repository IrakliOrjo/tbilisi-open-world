// The pictures of the models (cars, people, animals) and of the ground, and the memory they take.
// A picture is held twice: unpacked in the page's memory, to be handed to the graphics card, and then on the
// card, where it is not packed either (a car's paint, 2048 points square, is 21 MB there). Two things are done:
//  - the page's unpacked copy is let go once the card has the picture (nothing reads it again; all the models'
//    copies together were some 330 MB);
//  - at the lighter levels of quality.ts a picture is made smaller before the card gets it: half as wide and
//    high is a quarter of the memory. On a laptop without a graphics card of its own that memory is the
//    computer's own.
import type * as THREE from 'three/webgpu';

/** How the pictures are made for this visit; main.ts sets it from the quality level before anything is loaded. */
export const pictures = {
  /** The pictures of the models, against the size in their files (0.5: half as wide and high). */
  models: 1,
  /** The same for the textures of the ground and the walls. */
  ground: 1,
  /** How many points wide the picture of the far ground is drawn. */
  farGround: 4096,
};

/** No picture is made smaller than this (points along its longer side). */
const SMALLEST = 256;

/** Lets go of the texture's unpacked picture as soon as the graphics card has been given it. */
export function releaseOnceDrawn(texture: THREE.Texture | null | undefined): void {
  if (!texture || texture.onUpdate) return;
  texture.onUpdate = () => {
    texture.onUpdate = null;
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

/**
 * Makes a model's pictures ready before it is first drawn: smaller if this visit's level says so, and let go of
 * once the graphics card has them. Give the loaded model, or its textures.
 */
export async function fitPictures(model: THREE.Object3D | readonly (THREE.Texture | null | undefined)[]): Promise<void> {
  const list = (Array.isArray(model) ? model : picturesOf(model as THREE.Object3D)) as (THREE.Texture | null | undefined)[];
  const done = new Set<unknown>();
  await Promise.all(list.map(async (texture) => {
    if (!texture) return;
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
