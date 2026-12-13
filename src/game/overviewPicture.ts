// The distant ground is one low-detail terrain mesh with a picture of the
// district painted on it: land cover, then paths, sidewalks and streets.
import * as THREE from 'three/webgpu';
import type { Materials } from './materials.ts';
import { pictures } from './pictures.ts';
import type { Overview, OverviewStreet } from './types.ts';

export interface CoverGrid { cols: number; rows: number; cell: number; data: Uint8Array }

export function paintOverview(overview: Overview, cover: CoverGrid, colors: Materials['averages'], anisotropy: number): THREE.CanvasTexture {
  const [x0, y0, x1, y1] = overview.extent;
  // (Less wide at the lowest quality level: see pictures.ts.)
  const width = pictures.farGround, scale = width / (x1 - x0);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round((y1 - y0) * scale);
  const ctx = canvas.getContext('2d')!;
  // Map metres to pixels with north at the top.
  ctx.setTransform(scale, 0, 0, -scale, -x0 * scale, y1 * scale);

  // Base layer: bare earth in built-up places, grass elsewhere, from the land cover grid.
  {
    const small = document.createElement('canvas');
    small.width = cover.cols;
    small.height = cover.rows;
    const sctx = small.getContext('2d')!;
    const rgb = (css: string): number[] => css.match(/\d+/g)!.map(Number);
    const palette = [rgb(colors.dirt), rgb(colors.grass), rgb(colors.wood), rgb(colors.dirt)];
    const img = sctx.createImageData(cover.cols, cover.rows);
    for (let j = 0; j < cover.rows; j++) {
      for (let i = 0; i < cover.cols; i++) {
        const c = palette[cover.data[(cover.rows - 1 - j) * cover.cols + i]] ?? palette[0];
        const k = (j * cover.cols + i) * 4;
        img.data[k] = c[0];
        img.data[k + 1] = c[1];
        img.data[k + 2] = c[2];
        img.data[k + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    // Grid points sit on cell corners: shift by half a cell so they land in the right place.
    const px = cover.cell * scale;
    ctx.drawImage(small, -px / 2, canvas.height - (cover.rows - 0.5) * px, cover.cols * px, cover.rows * px);
    ctx.restore();
  }

  const AREA: Record<string, string> = {
    park: colors.grass, green: colors.grass, pitch: colors.grass, cemetery: colors.grass, wood: colors.wood,
    water: 'rgb(52, 84, 94)', play: colors.dirt, construction: colors.dirt, parking: colors.asphalt, plaza: colors.footpath,
  };
  const ring = (f: number[]): void => {
    ctx.moveTo(f[0], f[1]);
    for (let i = 2; i < f.length; i += 2) ctx.lineTo(f[i], f[i + 1]);
    ctx.closePath();
  };
  for (const a of overview.areas) {
    const fill = AREA[a.kind];
    if (!fill) continue;
    ctx.beginPath();
    ring(a.outer);
    for (const h of a.holes ?? []) ring(h);
    ctx.fillStyle = fill;
    ctx.fill('evenodd');
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stroke = (list: OverviewStreet[], width: (s: OverviewStreet) => number, color: string): void => {
    ctx.strokeStyle = color;
    for (const s of list) {
      const w = width(s);
      if (w <= 0) continue;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(s.pts[0], s.pts[1]);
      for (let i = 2; i < s.pts.length; i += 2) ctx.lineTo(s.pts[i], s.pts[i + 1]);
      ctx.stroke();
    }
  };
  const foot = overview.streets.filter((s) => s.kind === 'foot');
  const drive = overview.streets.filter((s) => s.kind === 'drive');
  stroke(foot.filter((s) => !s.dirt), (s) => s.hl + s.hr, colors.footpath);
  stroke(overview.streets.filter((s) => s.kind === 'steps'), (s) => s.hl + s.hr, colors.concrete);
  stroke(drive, (s) => (s.pl + s.pr > s.hl + s.hr + 0.1 ? s.pl + s.pr : 0), colors.sidewalk);
  stroke(drive, (s) => s.hl + s.hr, colors.asphalt);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  // Once the graphics card has the picture the drawing is not needed again: 40 MB where the browser keeps it in the page's memory.
  tex.onUpdate = () => { tex.onUpdate = null; canvas.width = canvas.height = 0; };
  return tex;
}
