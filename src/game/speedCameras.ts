// Step S2.2: the speed cameras you see: a grey pole at the roadside with an arm over the lane and a camera box on
// it, looking at the cars that come, and under it a blue plate with a camera on it, as such places are signed. There
// are only a few of them, so each is a handful of plain shapes.
import * as THREE from 'three/webgpu';
import type { SpeedCamera } from './rules.ts';

/** The pole's height, the arm's length towards the road, m. */
const POLE = 4.6, ARM = 3.2;

/** The plate on the pole: blue, with a white camera. */
function plate(): THREE.CanvasTexture {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = c.getContext('2d')!;
  x.fillStyle = '#1d4fa8';
  x.fillRect(0, 0, 64, 64);
  x.strokeStyle = x.fillStyle = '#fff';
  x.lineWidth = 3;
  x.strokeRect(3, 3, 58, 58);
  x.fillRect(12, 24, 40, 24);
  x.fillRect(22, 18, 14, 8);
  x.fillStyle = '#1d4fa8';
  x.beginPath();
  x.arc(32, 36, 8, 0, Math.PI * 2);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function drawSpeedCameras(scene: THREE.Scene, cameras: SpeedCamera[]): THREE.Group[] {
  const grey = new THREE.MeshStandardMaterial({ color: '#b4bbc1', roughness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: '#e9ecee', roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: '#15181b', roughness: 0.25, metalness: 0.4 });
  const pole = new THREE.CylinderGeometry(0.07, 0.09, POLE + 0.4, 8), arm = new THREE.CylinderGeometry(0.05, 0.05, ARM, 6);
  const box = new THREE.BoxGeometry(0.42, 0.36, 0.72), lens = new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12), flash = new THREE.BoxGeometry(0.34, 0.2, 0.4);
  const sign = new THREE.PlaneGeometry(0.7, 0.7), signed = new THREE.MeshStandardMaterial({ map: plate(), roughness: 0.6, side: THREE.DoubleSide });
  return cameras.map((c) => {
    // The group looks the way the traffic runs (its -z); the road is on its left (-x).
    const g = new THREE.Group();
    const p = new THREE.Mesh(pole, grey);
    p.position.y = (POLE + 0.4) / 2 - 0.4;
    const a = new THREE.Mesh(arm, grey);
    a.rotation.z = Math.PI / 2;
    a.position.set(-ARM / 2, POLE - 0.15, 0);
    // The camera and its lamp hang at the end of the arm and look back along the road, a little down.
    const head = new THREE.Group();
    head.position.set(-ARM + 0.2, POLE - 0.42, 0);
    head.rotation.x = -0.16;
    const b = new THREE.Mesh(box, white), l = new THREE.Mesh(lens, dark), f = new THREE.Mesh(flash, dark);
    l.rotation.x = Math.PI / 2;
    l.position.set(0, 0, 0.38);
    f.position.set(0.52, 0, 0.05);
    head.add(b, l, f);
    // The plate faces the cars that come (they come from +z).
    const s = new THREE.Mesh(sign, signed);
    s.position.set(0, 2.7, 0.1);
    g.add(p, a, head, s);
    g.position.set(c.x, c.z, -c.y);
    g.rotation.y = -c.heading;
    g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
    scene.add(g);
    return g;
  });
}
