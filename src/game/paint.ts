// Paint on walls: graffiti, tags and posters a hand-built landmark asks for.
// Each painted stretch of wall is drawn into one transparent picture (all the
// stretches of a tile share a picture) and shown just in front of the wall.
import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { forget } from './forget.ts';
import { releaseCanvas } from './pictures.ts';
import { lit } from './light.ts';
import type { PaintPiece, WallPaint } from './types.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Pixels per metre of wall, and the widest picture drawn. */
const PPM = 110, MAX_W = 2048;
const GEORGIAN = '"Noto Sans Georgian", "BPG Nino Mtavruli", "Helvetica Neue", Helvetica, Arial';
const FONTS = {
  spray: `700 SIZEpx "Helvetica Neue", Arial, ${GEORGIAN}, sans-serif`,
  bubble: `900 SIZEpx "Arial Black", "Helvetica Neue", ${GEORGIAN}, sans-serif`,
  outline: `900 SIZEpx "Arial Black", "Helvetica Neue", ${GEORGIAN}, sans-serif`,
  tag: `italic 600 SIZEpx "Marker Felt", "Bradley Hand", "Comic Sans MS", ${GEORGIAN}, cursive`,
  stencil: `700 SIZEpx Stencil, "Arial Black", ${GEORGIAN}, sans-serif`,
};

/** A small repeatable random sequence, so a wall looks the same every time it is drawn. */
function random(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Paints one piece. The context is in pixels with y downward; (x, y) is the piece's bottom left corner. */
function paintPiece(g: CanvasRenderingContext2D, p: PaintPiece, x: number, y: number, ppm: number, rnd: () => number): void {
  const px = p.s * ppm;
  g.save();
  g.translate(x, y);
  if (p.r) g.rotate((-p.r * Math.PI) / 180);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const words = (kind: keyof typeof FONTS, size: number): void => {
    g.font = FONTS[kind].replace('SIZE', String(Math.max(4, size)));
    g.textBaseline = 'alphabetic';
  };
  switch (p.k) {
    case 'spray': {
      words('spray', px * 1.35);
      g.fillStyle = p.c;
      g.shadowColor = p.c;
      g.shadowBlur = Math.max(1, px * 0.08);
      g.fillText(p.t ?? '', 0, 0);
      g.shadowBlur = 0;
      if (p.drips) drips(g, p.c, g.measureText(p.t ?? '').width, px, rnd);
      break;
    }
    case 'bubble': {
      words('bubble', px * 1.4);
      g.lineWidth = Math.max(2, px * 0.16);
      g.strokeStyle = p.c2 ?? '#2a2a2a';
      g.strokeText(p.t ?? '', 0, 0);
      g.fillStyle = p.c;
      g.fillText(p.t ?? '', 0, 0);
      break;
    }
    case 'outline': {
      words('outline', px * 1.4);
      g.lineWidth = Math.max(1.5, px * 0.06);
      g.strokeStyle = p.c;
      g.strokeText(p.t ?? '', 0, 0);
      break;
    }
    case 'stencil': {
      words('stencil', px * 1.3);
      g.fillStyle = p.c;
      const lines = (p.t ?? '').split('\n');
      lines.forEach((line, i) => g.fillText(line, 0, -(lines.length - 1 - i) * px * 1.25));
      break;
    }
    case 'tag': {
      // Hand-written: each letter leans and sits a little differently.
      words('tag', px * 1.3);
      g.fillStyle = p.c;
      g.strokeStyle = p.c;
      g.lineWidth = Math.max(1, px * 0.05);
      let cx = 0;
      for (const ch of p.t ?? '') {
        const w = g.measureText(ch).width;
        g.save();
        g.translate(cx, (rnd() - 0.5) * px * 0.25);
        g.rotate((rnd() - 0.5) * 0.25);
        g.fillText(ch, 0, 0);
        g.restore();
        cx += w * (0.82 + rnd() * 0.12);
      }
      // A flourish underneath.
      g.beginPath();
      g.moveTo(-px * 0.1, px * 0.18);
      g.quadraticCurveTo(cx * 0.5, px * (0.3 + rnd() * 0.3), cx + px * 0.2, px * (0.05 - rnd() * 0.2));
      g.stroke();
      break;
    }
    case 'scrawl': {
      // Tangled thin lines: names written over each other until nothing can be read.
      const w = (p.w ?? 1) * ppm, h = (p.h ?? 1) * ppm;
      const count = Math.round(((p.w ?? 1) * (p.h ?? 1)) * 7);
      for (let i = 0; i < count; i++) {
        g.strokeStyle = i % 5 === 4 && p.c2 ? p.c2 : p.c;
        g.globalAlpha = 0.55 + rnd() * 0.45;
        g.lineWidth = Math.max(1, px * (0.5 + rnd()));
        let cx = rnd() * w, cy = -rnd() * h;
        const size = ppm * (0.12 + rnd() * 0.3);
        g.beginPath();
        g.moveTo(cx, cy);
        const n = 4 + Math.floor(rnd() * 9);
        for (let k = 0; k < n; k++) {
          const nx = Math.min(w, Math.max(0, cx + (rnd() * 1.4 - 0.3) * size)), ny = Math.min(0, Math.max(-h, cy + (rnd() - 0.5) * size * 1.6));
          g.quadraticCurveTo(cx + (rnd() - 0.5) * size, cy + (rnd() - 0.5) * size * 2, nx, ny);
          cx = nx;
          cy = ny;
        }
        g.stroke();
      }
      g.globalAlpha = 1;
      break;
    }
    case 'mural': {
      // Cartoon shapes in bright paint, each outlined in black.
      const w = (p.w ?? 1) * ppm, h = (p.h ?? 1) * ppm;
      const colours = [p.c, p.c2 ?? '#e8c22e', '#e8c22e', '#c23a3a', '#f0e6d8', '#d9774a'];
      const count = Math.round((p.w ?? 1) * (p.h ?? 1) * 8);
      for (let i = 0; i < count; i++) {
        const cx = (0.08 + rnd() * 0.84) * w, cy = -(0.1 + rnd() * 0.8) * h, r = ppm * (0.12 + rnd() * 0.22);
        g.beginPath();
        if (rnd() < 0.35) {
          // A hard hat: half a disc on a brim.
          g.arc(cx, cy, r * 0.7, Math.PI, 0);
          g.lineTo(cx + r, cy);
          g.lineTo(cx - r, cy);
          g.closePath();
          g.fillStyle = '#e8c22e';
        } else {
          const corners = 5 + Math.floor(rnd() * 4);
          for (let k = 0; k < corners; k++) {
            const t = (k / corners) * Math.PI * 2, rr = r * (0.6 + rnd() * 0.7);
            const qx = cx + Math.cos(t) * rr * 1.2, qy = cy + Math.sin(t) * rr;
            if (k) g.lineTo(qx, qy);
            else g.moveTo(qx, qy);
          }
          g.closePath();
          g.fillStyle = colours[Math.floor(rnd() * colours.length)];
        }
        g.fill();
        g.lineWidth = Math.max(1.5, ppm * 0.025);
        g.strokeStyle = '#1d1b1a';
        g.stroke();
      }
      break;
    }
    case 'posters': {
      // Notices pasted over each other, some torn.
      const w = (p.w ?? 1) * ppm, h = (p.h ?? 1) * ppm;
      const papers = ['#f1efe8', '#e9e6dc', '#dfe6ef', '#3a5ea8', '#f3f0e9', '#e8d9a8', '#ffffff'];
      const count = Math.max(2, Math.round((p.w ?? 1) * 4));
      for (let i = 0; i < count; i++) {
        const pw = ppm * (0.22 + rnd() * 0.3), ph = pw * (1.2 + rnd() * 0.4);
        const cx = rnd() * Math.max(1, w - pw), cy = -ph - rnd() * Math.max(1, h - ph);
        g.save();
        g.translate(cx + pw / 2, cy + ph / 2);
        g.rotate((rnd() - 0.5) * 0.12);
        const paper = papers[Math.floor(rnd() * papers.length)];
        g.globalAlpha = 0.8 + rnd() * 0.2;
        g.fillStyle = paper;
        g.fillRect(-pw / 2, -ph / 2, pw, ph * (rnd() < 0.25 ? 0.6 : 1));
        // Lines of small print, and sometimes a headline.
        g.fillStyle = paper === '#3a5ea8' ? '#f1efe8' : '#5a5650';
        if (rnd() < 0.6) g.fillRect(-pw * 0.4, -ph * 0.4, pw * 0.8, ph * 0.1);
        for (let k = 0; k < 6; k++) g.fillRect(-pw * 0.38, -ph * 0.2 + k * ph * 0.1, pw * (0.5 + rnd() * 0.26), Math.max(1, ph * 0.025));
        g.restore();
      }
      g.globalAlpha = 1;
      break;
    }
  }
  g.restore();
}

/** Runs of paint down from the bottom of sprayed letters. */
function drips(g: CanvasRenderingContext2D, colour: string, width: number, px: number, rnd: () => number): void {
  g.strokeStyle = colour;
  const n = Math.max(2, Math.round(width / (px * 0.6)));
  for (let i = 0; i < n; i++) {
    const x = rnd() * width, len = px * (0.2 + rnd() * 0.9);
    g.lineWidth = Math.max(1, px * (0.03 + rnd() * 0.04));
    g.beginPath();
    g.moveTo(x, -px * 0.05);
    g.lineTo(x + (rnd() - 0.5) * px * 0.05, len);
    g.stroke();
  }
}

/** All the painted stretches of one tile as a single mesh with its own picture. */
export function makePaint(list: WallPaint[], anisotropy: number): THREE.Mesh | null {
  if (!list.length) return null;
  // Stretches are stacked in the picture one above the other.
  const ppm = Math.min(PPM, ...list.map((w) => MAX_W / w.w));
  const width = Math.ceil(Math.max(...list.map((w) => w.w)) * ppm);
  const heights = list.map((w) => Math.ceil(w.ht * ppm) + 4);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = heights.reduce((a, b) => a + b, 0);
  const g = canvas.getContext('2d')!;
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], idx: number[] = [];
  let top = 0;
  list.forEach((w, i) => {
    const rnd = random(w.seed + 1);
    const bottom = top + 2 + w.ht * ppm;
    g.save();
    g.beginPath();
    g.rect(0, top, w.w * ppm, heights[i]);
    g.clip();
    for (const p of w.p) paintPiece(g, p, p.x * ppm, bottom - p.y * ppm, ppm, rnd);
    g.restore();
    // The stretch faces along its heading; its right-hand end is to the right of someone reading it.
    const nx = Math.sin(w.a), nz = -Math.cos(w.a), rx = nz, rz = -nx;
    const cx = w.x, cy = w.h, cz = -w.y, hw = w.w / 2, hh = w.ht / 2;
    const u1 = (w.w * ppm) / width, v0 = 1 - (bottom) / canvas.height, v1 = 1 - (bottom - w.ht * ppm) / canvas.height;
    const first = pos.length / 3;
    for (const [sx, sy, u, v] of [[-1, -1, 0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, 0, v1]]) {
      pos.push(cx + rx * hw * sx, cy + hh * sy, cz + rz * hw * sx);
      nor.push(nx, 0, nz);
      uvs.push(u, v);
    }
    idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    top += heights[i];
  });
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = anisotropy;
  releaseCanvas(picture);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(idx);
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const sample: Node = texture(picture);
  // Paint soaks into old render: never quite opaque.
  material.colorNode = sample.rgb;
  material.opacityNode = sample.a.mul(0.88);
  const mesh = new THREE.Mesh(geometry, lit(material, sample.rgb));
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.userData.picture = picture;
  return mesh;
}

export function disposePaint(mesh: THREE.Mesh): void {
  forget(mesh);
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  (mesh.userData.picture as THREE.Texture).dispose();
}
