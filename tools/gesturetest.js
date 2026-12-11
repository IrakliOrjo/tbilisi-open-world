// Untracked test helper (8 Dec 2026): plays one downloaded Meshy action on a row of the game's characters.
// await (await import('/tools/gesturetest.js')).row('http://localhost:5180/tako_Talk_with_Hands_Open_313.glb')
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as THREE from 'three/webgpu';
import { loadFigure } from '/src/game/figure/load.ts';
import { buildRig } from '/src/game/figure/rig.ts';
import { retargeter } from '/src/game/figure/retarget.ts';

export const state = { figures: [], notes: [], t: 0, paused: false };

export async function row(url, ids = ['tako', 'lasha', 'gizha', 'temo', 'nika', 'georgian', 'standin'], gap = 1.1) {
  const game = window.game, tako = game.tako;
  const g = await new GLTFLoader().loadAsync(url);
  const source = buildRig(g.scene);
  const clip = g.animations[0];
  state.notes.push(`source: height ${source.height.toFixed(2)}, humanoid ${!!source.humanoid} ${source.humanoidProblem ?? ''}, clip ${clip.name} ${clip.duration.toFixed(2)} s, ${clip.tracks.length} tracks`);
  const base = tako.object.position, f = tako.facing;
  // The row runs across the line she faces along, starting 1.5 m in front of her.
  const ahead = { x: Math.sin(f), z: -Math.cos(f) }, side = { x: Math.cos(f), z: Math.sin(f) };
  let k = 0;
  for (const id of ids) {
    try {
      const fig = await loadFigure(id);
      const fitted = retargeter(source, fig.rig).convert(clip);
      const mixer = new THREE.AnimationMixer(fig.rig.object);
      fig.rig.rest();
      mixer.clipAction(fitted).play();
      const o = fig.object, s = (k - (ids.length - 1) / 2) * gap;
      o.position.set(base.x + ahead.x * 1.5 + side.x * s, base.y, base.z + ahead.z * 1.5 + side.z * s);
      o.rotation.y = -f;
      game.scene.add(o);
      state.figures.push({ id, fig, mixer, tracks: fitted.tracks.length });
      k++;
    } catch (e) { state.notes.push(`${id}: ${e.message}`); }
  }
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!state.paused) { state.t += dt; for (const x of state.figures) x.mixer.update(dt); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { notes: state.notes, shown: state.figures.map((x) => `${x.id} (${x.tracks} tracks)`) };
}

/** Freezes every figure at `time` seconds into the clip. */
export function at(time) {
  state.paused = true;
  for (const x of state.figures) x.mixer.setTime(time);
  state.t = time;
}

/** Looks at the row from the front, `back` metres off, `up` metres high. */
export function look(back = 6, up = 1.5, along = 0) {
  const game = window.game, tako = game.tako, f = tako.facing, b = tako.object.position;
  const ahead = { x: Math.sin(f), z: -Math.cos(f) }, side = { x: Math.cos(f), z: Math.sin(f) };
  const cx = b.x + ahead.x * 1.5 + side.x * along, cz = b.z + ahead.z * 1.5 + side.z * along;
  game.follow.update = () => {
    game.camera.position.set(cx + ahead.x * back, b.y + up, cz + ahead.z * back);
    game.camera.lookAt(cx, b.y + 1.0, cz);
  };
}

/** Where each figure's hands and feet are, relative to its own feet: for comparing poses in numbers. */
export function measure() {
  const out = {};
  for (const x of state.figures) {
    const h = x.fig.rig.humanoid; if (!h) continue;
    x.fig.object.updateMatrixWorld(true);
    const p = (b) => { const v = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld); x.fig.object.worldToLocal(v); return [v.x, v.y, v.z].map((n) => +n.toFixed(2)); };
    out[x.id] = { leftHand: p(h.left.hand), rightHand: p(h.right.hand), leftFoot: p(h.left.foot), rightFoot: p(h.right.foot), head: p(h.head) };
  }
  return out;
}
