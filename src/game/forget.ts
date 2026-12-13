// Taking things out of the scene for good.
// The renderer keeps a record of everything it has drawn (the object, its geometry, a buffer of its own on the
// graphics card), one for the picture and one for each shadow picture. Taking the object out of the scene does
// not end those records: the materials and the lights, which stay, go on pointing at them, so the geometry of
// every street the player has left stays in memory. Measured on a five-minute trip through the district: 185 MB
// more, and rising for as long as one drives. The renderer drops a record when the object says it is gone.
import type * as THREE from 'three/webgpu';

/** Tells the renderer that `root` and everything under it will not be drawn again. */
export function forget(root: THREE.Object3D): void {
  root.traverse((o) => (o as unknown as THREE.EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' }));
}
