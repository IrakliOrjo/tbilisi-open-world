// Placeholder character: a simple jointed figure, 1.75 m tall, that swings
// its arms and legs as it moves. It stands in until the real character model
// is plugged in through the CharacterVisual interface.
import * as THREE from 'three/webgpu';
import type { CharacterState, CharacterVisual } from './character.ts';

export class Mannequin implements CharacterVisual {
  readonly object = new THREE.Group();
  private readonly legs: THREE.Object3D[] = [];
  private readonly arms: THREE.Object3D[] = [];
  private readonly torso: THREE.Object3D;
  private phase = 0;
  private swing = 0;

  constructor() {
    const skin = new THREE.MeshStandardNodeMaterial({ color: 0xc99b7a, roughness: 0.8 });
    const shirt = new THREE.MeshStandardNodeMaterial({ color: 0x3d5a80, roughness: 0.85 });
    const trousers = new THREE.MeshStandardNodeMaterial({ color: 0x2b2d33, roughness: 0.9 });
    const shoes = new THREE.MeshStandardNodeMaterial({ color: 0x1a1a1a, roughness: 0.7 });
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    // The figure faces -z (north when unrotated).
    const torso = new THREE.Group();
    torso.position.y = 0.92;
    this.object.add(torso);
    this.torso = torso;
    part(new THREE.CapsuleGeometry(0.15, 0.34, 4, 12), shirt, 0, 0.3, 0, torso).scale.set(1.15, 1, 0.75);
    part(new THREE.SphereGeometry(0.105, 16, 12), skin, 0, 0.72, 0, torso);
    part(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 10), skin, 0, 0.59, 0, torso);

    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.21, 0.5, 0);
      torso.add(arm);
      part(new THREE.CapsuleGeometry(0.045, 0.5, 4, 8), shirt, 0, -0.27, 0, arm);
      part(new THREE.SphereGeometry(0.05, 10, 8), skin, 0, -0.6, 0, arm);
      this.arms.push(arm);

      const leg = new THREE.Group();
      leg.position.set(side * 0.09, 0.9, 0);
      this.object.add(leg);
      part(new THREE.CapsuleGeometry(0.07, 0.68, 4, 8), trousers, 0, -0.43, 0, leg);
      part(new THREE.BoxGeometry(0.1, 0.07, 0.26), shoes, 0, -0.865, -0.05, leg);
      this.legs.push(leg);
    }
  }

  update(dt: number, s: CharacterState): void {
    // Stride length grows with speed, so the feet roughly keep up with the ground.
    const stride = 0.7 + 0.16 * s.speed;
    this.phase += (s.speed / stride) * Math.PI * dt;
    const target = s.grounded ? Math.min(1, s.speed / 1.6) * (s.running ? 0.95 : 0.55) : 0.35;
    this.swing += (target - this.swing) * Math.min(1, 10 * dt);
    const a = Math.sin(this.phase) * this.swing;
    this.legs[0].rotation.x = a;
    this.legs[1].rotation.x = -a;
    this.arms[0].rotation.x = -a * 0.8;
    this.arms[1].rotation.x = a * 0.8;
    this.torso.rotation.x = s.running ? -0.12 * this.swing : 0;
    this.torso.position.y = 0.92 + Math.abs(Math.cos(this.phase)) * 0.025 * this.swing;
  }
}
