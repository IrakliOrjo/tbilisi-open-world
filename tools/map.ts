// Phase 0, step 0.5: a 2D map of every layer the pipeline produced, for checking
// against reality. Click a building or street to see what the data says about it.
import { ARCHETYPES } from '../src/shared/archetypes.ts';
import { loadGreybox, toLonLat } from '../src/world/loadGreybox.ts';
import { AREA_COLORS, GROUND_COLOR, SOURCE_COLORS, SOURCE_LABELS, roadStyle } from '../src/world/palette.ts';
import type { GbBuilding, GbData, GbRoad, HeightSource } from '../src/shared/greybox.ts';
import type { Heightfield } from '../src/shared/heightfield.ts';
import { Nav, PATH_CROSSING, PATH_STEPS } from '../src/game/nav.ts';
import type { Spot } from '../src/game/nav.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('map');
const ctx = canvas.getContext('2d')!;

const LAYERS = ['relief', 'contours', 'land cover', 'roads', 'footpaths', 'buildings', 'trees', 'bus stops', 'labels', 'outlines', 'lanes', 'walkways', 'bus routes', 'lights'] as const;
type Layer = (typeof LAYERS)[number];
/** What the game's cars, buses and walkers follow (step 7.9). Off until asked for: they hide the streets under them. */
const NAV_LAYERS: Layer[] = ['lanes', 'walkways', 'bus routes', 'lights'];
/** Traffic lights: one colour for each phase of a controller (the streets that go together). */
const PHASE_COLOURS = ['#0a9a4a', '#c8208a', '#e07a00', '#0a8ac0', '#7a50d0'];
const on: Record<Layer, boolean> = Object.fromEntries(LAYERS.map((l) => [l, !NAV_LAYERS.includes(l)])) as Record<Layer, boolean>;

const HEIGHT_BANDS: [number, string][] = [[7, '#d7dde6'], [13, '#b4c1d3'], [20, '#8fa3bf'], [32, '#6c84a8'], [50, '#4d6690'], [80, '#34497a'], [Infinity, '#1f2d5c']];
const FOOT = new Set(['footway', 'sidewalk', 'path', 'pedestrian', 'cycleway', 'steps', 'crossing', 'track']);

let data: GbData;
let hf: Heightfield;
let scale = 0.25; // pixels per metre
let cx = 0, cy = 0; // map point at the centre of the screen
let mode: 'source' | 'height' | 'type' = 'source';
let selected: { kind: 'building'; b: GbBuilding } | { kind: 'road'; r: GbRoad } | null = null;

// Pre-built paths, in map metres.
let relief: HTMLCanvasElement;
let contourMinor: Path2D, contourMajor: Path2D;
const areaPaths = new Map<string, Path2D>();
const roadPaths: { width: number; color: string; foot: boolean; path: Path2D }[] = [];
let stepsPath: Path2D, tunnelPath: Path2D;
const buildingBySource = new Map<HeightSource, Path2D>();
const buildingByBand: Path2D[] = [];
const buildingByType = new Map<string, Path2D>();
let partsPath: Path2D, treeRowPath: Path2D, waterwayPath: Path2D, aerialPath: Path2D, wallPath: Path2D;
let boundaryPath: Path2D, corePath: Path2D;
const buildingGrid = new Map<string, GbBuilding[]>();
const GRID = 80;
// The lanes and walkways of the game, when the world has been built.
let nav: Nav | null = null;
let lanePath: Path2D, curvePath: Path2D, busLanePath: Path2D, laneArrows: Path2D, busArrows: Path2D, walkPath: Path2D, crossPath: Path2D, stairPath: Path2D, routePath: Path2D;
let phasePaths: Path2D[] = [], headPaths: Path2D[] = [], litCrossings: Path2D;
const halts: { x: number; y: number; refs: Set<string> }[] = [];
const routeLabels: { x: number; y: number; text: string }[] = [];

function prepareNav(n: Nav): void {
  lanePath = new Path2D(); curvePath = new Path2D(); busLanePath = new Path2D(); laneArrows = new Path2D(); busArrows = new Path2D();
  walkPath = new Path2D(); crossPath = new Path2D(); stairPath = new Path2D(); routePath = new Path2D();
  const line = (path: Path2D, lines: Nav['lanes'], i: number): void => {
    const a = lines.first[i], b = lines.first[i + 1];
    path.moveTo(lines.pts[a * 3], lines.pts[a * 3 + 1]);
    for (let k = a + 1; k < b; k++) path.lineTo(lines.pts[k * 3], lines.pts[k * 3 + 1]);
  };
  const spot: Spot = { x: 0, y: 0, z: 0, dx: 0, dy: 0 };
  for (let i = 0; i < n.lanes.count; i++) {
    const bus = n.laneBus[i] === 1, curve = n.laneJunction[i] >= 0;
    line(bus ? busLanePath : curve ? curvePath : lanePath, n.lanes, i);
    if (curve) continue;
    // An arrowhead at the far end of every lane shows which way it runs.
    const len = n.lanes.length[i], p = n.lanes.at(i, Math.max(0, len - 0.4), spot), arrows = bus ? busArrows : laneArrows;
    arrows.moveTo(p.x, p.y);
    arrows.lineTo(p.x - p.dx * 2.2 - p.dy * 0.9, p.y - p.dy * 2.2 + p.dx * 0.9);
    arrows.lineTo(p.x - p.dx * 2.2 + p.dy * 0.9, p.y - p.dy * 2.2 - p.dx * 0.9);
    arrows.closePath();
  }
  for (let i = 0; i < n.paths.count; i++) line(n.pathKind[i] === PATH_CROSSING ? crossPath : n.pathKind[i] === PATH_STEPS ? stairPath : walkPath, n.paths, i);
  // Traffic lights: the ways through a junction that wait for a light, by phase; the heads; the crossings a light runs.
  phasePaths = PHASE_COLOURS.map(() => new Path2D()); headPaths = PHASE_COLOURS.map(() => new Path2D()); litCrossings = new Path2D();
  for (let i = 0; i < n.lanes.count; i++) if (n.laneSignal[i] >= 0) line(phasePaths[n.lanePhase[i] % PHASE_COLOURS.length], n.lanes, i);
  for (let i = 0; i + 5 < n.signals.heads.length; i += 6) {
    const h = n.signals.heads, path = headPaths[h[i + 5] % PHASE_COLOURS.length], a = h[i + 3];
    path.moveTo(h[i] + 1.3, h[i + 1]);
    path.arc(h[i], h[i + 1], 1.3, 0, Math.PI * 2);
    // A tick the way the lamps face.
    path.moveTo(h[i], h[i + 1]);
    path.lineTo(h[i] + Math.sin(a) * 3, h[i + 1] + Math.cos(a) * 3);
  }
  for (let i = 0; i < n.paths.count; i++) if (n.pathKind[i] === PATH_CROSSING && n.pathCrossing[i] >= 0 && n.crossingSignal[n.pathCrossing[i]] >= 0) line(litCrossings, n.paths, i);
  const drawn = new Set<number>(), stopAt = new Map<string, { x: number; y: number; refs: Set<string> }>();
  const labelled = new Map<string, Set<string>>();
  for (const r of n.routes) {
    for (const l of r.lanes) {
      if (drawn.has(l)) continue;
      drawn.add(l);
      line(routePath, n.lanes, l);
    }
    for (const stop of r.stops) {
      const p = n.lanes.at(r.lanes[stop.index], stop.s, spot), key = `${Math.round(p.x / 12)},${Math.round(p.y / 12)}`;
      let h = stopAt.get(key);
      if (!h) stopAt.set(key, (h = { x: p.x, y: p.y, refs: new Set() }));
      h.refs.add(r.ref);
    }
    // The line numbers that use a street, written beside it every few hundred metres.
    let run = 0;
    for (const l of r.lanes) {
      run += n.lanes.length[l];
      if (run < 300 || n.laneJunction[l] >= 0) continue;
      run = 0;
      const p = n.lanes.at(l, n.lanes.length[l] / 2, spot), key = `${Math.round(p.x / 60)},${Math.round(p.y / 60)}`;
      let set = labelled.get(key);
      if (!set) { labelled.set(key, (set = new Set())); routeLabels.push({ x: p.x, y: p.y, text: '' }); (set as Set<string> & { at?: number }).at = routeLabels.length - 1; }
      set.add(r.ref);
      routeLabels[(set as Set<string> & { at?: number }).at!].text = [...set].sort().join(' ');
    }
  }
  halts.push(...stopAt.values());
}

function ring(path: Path2D, f: number[], close = true): void {
  path.moveTo(f[0], f[1]);
  for (let i = 2; i < f.length; i += 2) path.lineTo(f[i], f[i + 1]);
  if (close) path.closePath();
}

function prepare(): void {
  // Hillshade: one pixel per terrain cell, lit from the north-west.
  const t = data.terrain;
  relief = document.createElement('canvas');
  relief.width = t.cols;
  relief.height = t.rows;
  const rctx = relief.getContext('2d')!;
  const img = rctx.createImageData(t.cols, t.rows);
  for (let j = 0; j < t.rows; j++) {
    for (let i = 0; i < t.cols; i++) {
      const h = (ii: number, jj: number) => hf.data[Math.max(0, Math.min(t.rows - 1, jj)) * t.cols + Math.max(0, Math.min(t.cols - 1, ii))];
      const dx = (h(i + 1, j) - h(i - 1, j)) / (2 * t.cell), dy = (h(i, j + 1) - h(i, j - 1)) / (2 * t.cell);
      const shade = Math.max(0, Math.min(1, 0.5 + (dx * 0.7 - dy * 0.7) * 1.6));
      const k = ((t.rows - 1 - j) * t.cols + i) * 4;
      const v = shade < 0.5 ? 0 : 255;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
      img.data[k + 3] = Math.abs(shade - 0.5) * 2 * 150;
    }
  }
  rctx.putImageData(img, 0, 0);

  // Contours every 10 m (bold every 50 m) by walking each cell's two triangles.
  contourMinor = new Path2D();
  contourMajor = new Path2D();
  const seg = (level: number, pts: [number, number, number][]): void => {
    const hits: [number, number][] = [];
    for (let e = 0; e < 3; e++) {
      const [ax, ay, ah] = pts[e], [bx, by, bh] = pts[(e + 1) % 3];
      if (ah < level !== bh < level) {
        const k = (level - ah) / (bh - ah);
        hits.push([ax + (bx - ax) * k, ay + (by - ay) * k]);
      }
    }
    if (hits.length === 2) {
      const p = level % 50 === 0 ? contourMajor : contourMinor;
      p.moveTo(hits[0][0], hits[0][1]);
      p.lineTo(hits[1][0], hits[1][1]);
    }
  };
  for (let j = 0; j < t.rows - 1; j++) {
    for (let i = 0; i < t.cols - 1; i++) {
      const x = t.originX + i * t.cell, y = t.originY + j * t.cell, k = j * t.cols + i;
      const a: [number, number, number] = [x, y, hf.data[k]], b: [number, number, number] = [x + t.cell, y, hf.data[k + 1]];
      const c: [number, number, number] = [x, y + t.cell, hf.data[k + t.cols]], d: [number, number, number] = [x + t.cell, y + t.cell, hf.data[k + t.cols + 1]];
      const lo = Math.min(a[2], b[2], c[2], d[2]), hi = Math.max(a[2], b[2], c[2], d[2]);
      for (let level = Math.ceil(lo / 10) * 10; level <= hi; level += 10) {
        seg(level, [a, b, d]);
        seg(level, [a, d, c]);
      }
    }
  }

  for (const a of data.areas) {
    let p = areaPaths.get(a.kind);
    if (!p) areaPaths.set(a.kind, (p = new Path2D()));
    ring(p, a.outer);
    for (const h of a.holes ?? []) ring(p, h);
  }

  const groups = new Map<string, { width: number; color: string; foot: boolean; order: number; path: Path2D }>();
  stepsPath = new Path2D();
  tunnelPath = new Path2D();
  for (const r of data.roads) {
    if (r.tunnel) { ring(tunnelPath, r.pts, false); continue; }
    if (r.cls === 'steps') { ring(stepsPath, r.pts, false); continue; }
    const s = roadStyle(r.cls);
    const key = `${s.color}|${r.width}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { width: r.width, color: s.color, foot: FOOT.has(r.cls), order: s.order, path: new Path2D() }));
    ring(g.path, r.pts, false);
  }
  roadPaths.push(...[...groups.values()].sort((a, b) => a.order - b.order));

  for (const s of Object.keys(SOURCE_COLORS) as HeightSource[]) buildingBySource.set(s, new Path2D());
  HEIGHT_BANDS.forEach(() => buildingByBand.push(new Path2D()));
  for (const a of ARCHETYPES) buildingByType.set(a.id, new Path2D());
  partsPath = new Path2D();
  for (const b of data.buildings) {
    if (b.kind === 'part') { ring(partsPath, b.outer); continue; }
    const add = (p: Path2D): void => {
      ring(p, b.outer);
      for (const h of b.holes ?? []) ring(p, h);
    };
    add(buildingBySource.get(b.src)!);
    add(buildingByBand[HEIGHT_BANDS.findIndex(([max]) => b.h <= max)]);
    const typed = buildingByType.get(b.arch ?? '');
    if (typed) add(typed);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < b.outer.length; i += 2) {
      x0 = Math.min(x0, b.outer[i]); x1 = Math.max(x1, b.outer[i]);
      y0 = Math.min(y0, b.outer[i + 1]); y1 = Math.max(y1, b.outer[i + 1]);
    }
    for (let i = Math.floor(x0 / GRID); i <= Math.floor(x1 / GRID); i++) {
      for (let j = Math.floor(y0 / GRID); j <= Math.floor(y1 / GRID); j++) {
        const k = `${i},${j}`;
        let list = buildingGrid.get(k);
        if (!list) buildingGrid.set(k, (list = []));
        list.push(b);
      }
    }
  }

  treeRowPath = new Path2D(); waterwayPath = new Path2D(); aerialPath = new Path2D(); wallPath = new Path2D();
  for (const l of data.lines) {
    ring(l.kind === 'tree_row' ? treeRowPath : l.kind === 'waterway' ? waterwayPath : l.kind === 'aerialway' ? aerialPath : wallPath, l.pts, false);
  }
  boundaryPath = new Path2D(); ring(boundaryPath, data.boundary);
  corePath = new Path2D(); ring(corePath, data.core);
}

function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = GROUND_COLOR;
  ctx.fillRect(0, 0, w, h);
  // Map metres -> screen pixels, north up.
  ctx.setTransform(scale * dpr, 0, 0, -scale * dpr, (w / 2 - cx * scale) * dpr, (h / 2 + cy * scale) * dpr);
  const px = 1 / scale; // one screen pixel in metres
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (on['land cover']) {
    for (const [kind, p] of areaPaths) {
      ctx.fillStyle = AREA_COLORS[kind as keyof typeof AREA_COLORS];
      ctx.fill(p, 'evenodd');
    }
  }
  if (on.relief) {
    const t = data.terrain;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    // The image has north at the top, the map transform has y pointing up: flip it back.
    ctx.transform(1, 0, 0, -1, 0, 2 * t.originY + (t.rows - 1) * t.cell);
    ctx.drawImage(relief, t.originX - t.cell / 2, t.originY - t.cell / 2, t.cols * t.cell, t.rows * t.cell);
    ctx.restore();
  }
  if (on.contours) {
    ctx.strokeStyle = 'rgba(120, 90, 50, 0.35)';
    ctx.lineWidth = 0.7 * px;
    if (scale > 0.12) ctx.stroke(contourMinor);
    ctx.strokeStyle = 'rgba(120, 90, 50, 0.6)';
    ctx.lineWidth = 1.2 * px;
    ctx.stroke(contourMajor);
  }
  ctx.strokeStyle = '#5fa3d6';
  ctx.lineWidth = Math.max(3, 1.5 * px);
  if (on['land cover']) ctx.stroke(waterwayPath);

  for (const g of roadPaths) {
    if (g.foot ? !on.footpaths : !on.roads) continue;
    ctx.strokeStyle = g.color;
    ctx.lineWidth = Math.max(g.width, (g.foot ? 0.6 : 1) * px);
    ctx.stroke(g.path);
  }
  if (on.footpaths) {
    ctx.strokeStyle = roadStyle('steps').color;
    ctx.lineWidth = Math.max(2.2, 1.4 * px);
    ctx.stroke(stepsPath);
  }
  if (on.roads) {
    ctx.strokeStyle = 'rgba(60, 60, 70, 0.45)';
    ctx.lineWidth = Math.max(3, 1.5 * px);
    ctx.setLineDash([8 * px, 6 * px]);
    ctx.stroke(tunnelPath);
    ctx.setLineDash([]);
  }

  if (on.trees) {
    ctx.strokeStyle = 'rgba(60, 140, 70, 0.75)';
    ctx.lineWidth = Math.max(5, 2 * px);
    ctx.stroke(treeRowPath);
    ctx.fillStyle = 'rgba(45, 130, 60, 0.85)';
    const r = Math.max(2.5, 2 * px);
    ctx.beginPath();
    for (let i = 0; i < data.trees.length; i += 2) {
      ctx.moveTo(data.trees[i] + r, data.trees[i + 1]);
      ctx.arc(data.trees[i], data.trees[i + 1], r, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  if (on.buildings) {
    ctx.strokeStyle = 'rgba(30, 35, 45, 0.55)';
    ctx.lineWidth = 0.6 * px;
    if (mode === 'source') {
      for (const [src, p] of buildingBySource) {
        ctx.fillStyle = SOURCE_COLORS[src];
        ctx.fill(p, 'evenodd');
        if (scale > 0.4) ctx.stroke(p);
      }
    } else if (mode === 'type') {
      for (const a of ARCHETYPES) {
        ctx.fillStyle = a.color;
        ctx.fill(buildingByType.get(a.id)!, 'evenodd');
        if (scale > 0.4) ctx.stroke(buildingByType.get(a.id)!);
      }
    } else {
      buildingByBand.forEach((p, i) => {
        ctx.fillStyle = HEIGHT_BANDS[i][1];
        ctx.fill(p, 'evenodd');
        if (scale > 0.4) ctx.stroke(p);
      });
    }
    if (scale > 0.8) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 0.8 * px;
      ctx.stroke(partsPath);
    }
  }

  ctx.strokeStyle = '#4a4a4a';
  ctx.lineWidth = 1.5 * px;
  ctx.setLineDash([6 * px, 4 * px]);
  ctx.stroke(aerialPath);
  ctx.setLineDash([]);

  if (on.outlines) {
    ctx.strokeStyle = 'rgba(200, 40, 40, 0.9)';
    ctx.lineWidth = 2.5 * px;
    ctx.stroke(boundaryPath);
    ctx.strokeStyle = 'rgba(220, 160, 10, 0.95)';
    ctx.setLineDash([10 * px, 6 * px]);
    ctx.stroke(corePath);
    ctx.setLineDash([]);
  }

  if (nav) {
    if (on.walkways) {
      ctx.lineWidth = Math.max(0.5, 1 * px);
      ctx.strokeStyle = 'rgba(20, 130, 90, 0.8)';
      ctx.stroke(walkPath);
      ctx.strokeStyle = 'rgba(150, 90, 20, 0.9)';
      ctx.stroke(stairPath);
      ctx.strokeStyle = 'rgba(200, 30, 160, 0.9)';
      ctx.lineWidth = Math.max(0.9, 1.5 * px);
      ctx.stroke(crossPath);
    }
    if (on['bus routes']) {
      ctx.strokeStyle = 'rgba(255, 150, 0, 0.45)';
      ctx.lineWidth = Math.max(3.4, 4 * px);
      ctx.stroke(routePath);
    }
    if (on.lights) {
      ctx.lineWidth = Math.max(0.9, 2.2 * px);
      phasePaths.forEach((path, k) => { ctx.strokeStyle = PHASE_COLOURS[k]; ctx.globalAlpha = 0.75; ctx.stroke(path); });
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#111';
      ctx.setLineDash([1.2, 0.8]);
      ctx.lineWidth = Math.max(1.2, 2.4 * px);
      ctx.stroke(litCrossings);
      ctx.setLineDash([]);
      ctx.lineWidth = Math.max(0.5, 1.4 * px);
      headPaths.forEach((path, k) => { ctx.fillStyle = PHASE_COLOURS[k]; ctx.strokeStyle = '#111'; ctx.fill(path); ctx.stroke(path); });
    }
    if (on.lanes) {
      ctx.lineWidth = Math.max(0.35, 1 * px);
      ctx.strokeStyle = 'rgba(40, 70, 160, 0.4)';
      ctx.stroke(curvePath);
      ctx.strokeStyle = 'rgba(25, 50, 150, 0.95)';
      ctx.stroke(lanePath);
      ctx.strokeStyle = 'rgba(215, 60, 20, 0.95)';
      ctx.stroke(busLanePath);
      if (scale > 0.8) {
        ctx.fillStyle = 'rgba(25, 50, 150, 0.95)';
        ctx.fill(laneArrows);
        ctx.fillStyle = 'rgba(215, 60, 20, 0.95)';
        ctx.fill(busArrows);
      }
    }
  }

  if (selected) {
    const p = new Path2D();
    if (selected.kind === 'building') ring(p, selected.b.outer);
    else ring(p, selected.r.pts, false);
    ctx.strokeStyle = '#e8206a';
    ctx.lineWidth = 3 * px;
    ctx.stroke(p);
  }

  // Screen-space overlays: bus stops, labels, scale bar.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sx = (x: number): number => w / 2 + (x - cx) * scale;
  const sy = (y: number): number => h / 2 - (y - cy) * scale;
  if (on['bus stops'] && scale > 0.3) {
    ctx.fillStyle = '#1d6fd1';
    for (const b of data.busStops) {
      ctx.beginPath();
      ctx.arc(sx(b.x), sy(b.y), 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (nav && on['bus routes'] && scale > 0.5) {
    ctx.font = '600 10.5px "Helvetica Neue", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const b of halts) {
      const x = sx(b.x), y = sy(b.y);
      if (x < -50 || x > w + 50 || y < -20 || y > h + 20) continue;
      ctx.fillStyle = '#c85a00';
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (scale > 1.2) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillStyle = '#8a3c00';
      for (const l of routeLabels) {
        const x = sx(l.x), y = sy(l.y);
        if (x < -100 || x > w + 100 || y < -20 || y > h + 20) continue;
        ctx.strokeText(l.text, x, y, 220);
        ctx.fillText(l.text, x, y, 220);
      }
    }
  }
  if (on.labels) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    const maxRank = scale < 0.2 ? 0 : scale < 0.45 ? 1 : scale < 1 ? 2 : 3;
    for (const l of data.labels) {
      if (l.rank > maxRank) continue;
      const x = sx(l.x), y = sy(l.y);
      if (x < -100 || x > w + 100 || y < -20 || y > h + 20) continue;
      ctx.font = `${l.rank === 0 ? 600 : 500} ${l.rank === 0 ? 13 : 11.5}px "Helvetica Neue", "Noto Sans Georgian", system-ui, sans-serif`;
      ctx.fillStyle = l.kind === 'park' ? '#1f5a2a' : '#1c2733';
      ctx.strokeText(l.text, x, y);
      ctx.fillText(l.text, x, y);
    }
  }
  const barM = [10, 20, 50, 100, 200, 500, 1000].find((m) => m * scale >= 70) ?? 1000;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillRect(w - barM * scale - 34, h - 44, barM * scale + 22, 32);
  ctx.fillStyle = '#1c2733';
  ctx.fillRect(w - barM * scale - 23, h - 22, barM * scale, 3);
  ctx.font = '12px "Helvetica Neue", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${barM} m`, w - barM * scale / 2 - 23, h - 32);
}

let queued = false;
function redraw(): void {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    draw();
  });
}

function pointInFlat(x: number, y: number, f: number[]): boolean {
  let inside = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    if (f[i + 1] > y !== f[j + 1] > y && x < ((f[j] - f[i]) * (y - f[i + 1])) / (f[j + 1] - f[i + 1]) + f[i]) inside = !inside;
  }
  return inside;
}

function pick(x: number, y: number): typeof selected {
  if (on.buildings) {
    for (const b of buildingGrid.get(`${Math.floor(x / GRID)},${Math.floor(y / GRID)}`) ?? []) {
      if (pointInFlat(x, y, b.outer)) return { kind: 'building', b };
    }
  }
  let best: GbRoad | null = null, bestD = Infinity;
  for (const r of data.roads) {
    if (FOOT.has(r.cls) ? !on.footpaths : !on.roads) continue;
    for (let i = 2; i < r.pts.length; i += 2) {
      const ax = r.pts[i - 2], ay = r.pts[i - 1], dx = r.pts[i] - ax, dy = r.pts[i + 1] - ay;
      const l2 = dx * dx + dy * dy;
      const k = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      const d = Math.hypot(x - (ax + dx * k), y - (ay + dy * k)) - r.width / 2;
      if (d < bestD) { bestD = d; best = r; }
    }
  }
  return best && bestD < Math.max(2, 6 / scale) ? { kind: 'road', r: best } : null;
}

function showInfo(x: number, y: number): void {
  const info = $('info');
  const [lon, lat] = toLonLat(data, x, y);
  const rows: [string, string][] = [];
  let title = 'Nothing mapped here', link = '';
  if (selected?.kind === 'building') {
    const b = selected.b;
    title = b.name ?? `Building (${b.type})`;
    rows.push(['Height', `${b.h.toFixed(1)} m`], ['Storeys', b.levels ? `${b.levels}${b.src === 'rule' ? ' (guessed)' : ''}` : 'not mapped'],
      ['Height source', SOURCE_LABELS[b.src]], ['Drawn as', ARCHETYPES.find((a) => a.id === b.arch)?.label ?? '–'], ['Ground', `${b.ground.toFixed(1)} m (lowest ${b.groundMin.toFixed(1)} m)`]);
    if (b.replaced) rows.push(['3D', 'drawn from detailed parts']);
    link = `https://www.openstreetmap.org/${b.rel ? 'relation' : 'way'}/${b.id}`;
  } else if (selected?.kind === 'road') {
    const r = selected.r;
    title = r.name ? `${r.name}${r.nameEn ? ' · ' + r.nameEn : ''}` : `Unnamed ${r.cls}`;
    rows.push(['Type', r.cls], ['Width used', `${r.width.toFixed(1)} m ${r.widthKnown ? '(from lanes/width)' : '(class default)'}`]);
    if (r.lanes) rows.push(['Lanes', String(r.lanes)]);
    if (r.oneway) rows.push(['One-way', 'yes']);
    if (r.bridge) rows.push(['Bridge', 'yes']);
    if (r.tunnel) rows.push(['Tunnel', 'yes']);
    link = `https://www.openstreetmap.org/way/${r.id}`;
  }
  rows.push(['Ground here', `${hf.sample(x, y).toFixed(1)} m`], ['Position', `${lat.toFixed(5)}, ${lon.toFixed(5)}`]);
  info.hidden = false;
  info.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'title';
  head.textContent = title;
  const table = document.createElement('table');
  for (const [k, v] of rows) {
    const tr = table.insertRow();
    const a = tr.insertCell();
    a.className = 'dim';
    a.textContent = k;
    tr.insertCell().textContent = v;
  }
  info.append(head, table);
  if (link) {
    const a = document.createElement('a');
    a.href = link;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Open on OpenStreetMap';
    info.append(a);
  }
}

function setupUi(): void {
  $('district').textContent = `${data.district.name.ka} · ${data.district.name.en}`;
  const toggles = $('toggles');
  for (const l of LAYERS) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = on[l];
    if (NAV_LAYERS.includes(l) && !nav) box.disabled = true;
    box.addEventListener('change', () => { on[l] = box.checked; redraw(); });
    label.append(box, ' ' + l);
    toggles.append(label);
  }
  const legend = $('legend');
  const paintLegend = (): void => {
    legend.innerHTML = mode === 'source'
      ? (Object.keys(SOURCE_COLORS) as HeightSource[]).map((k) => `<span class="sw" style="background:${SOURCE_COLORS[k]}"></span>${SOURCE_LABELS[k]}`).join('')
      : mode === 'type'
      ? ARCHETYPES.map((a) => `<span class="sw" style="background:${a.color}"></span>${a.label}`).join('')
      : HEIGHT_BANDS.map(([max, c]) => `<span class="sw" style="background:${c}"></span>${max === Infinity ? '80 m+' : `≤ ${max} m`}`).join('');
  };
  paintLegend();
  $<HTMLSelectElement>('mode').addEventListener('change', (e) => {
    mode = (e.target as HTMLSelectElement).value as typeof mode;
    paintLegend();
    redraw();
  });

  const s = data.stats;
  const lines: [string, string][] = [
    ['District area', `${s.boundaryAreaKm2} km²`],
    ['Buildings inside the boundary', `${s.buildingsInsideBoundary} (of ${s.buildings} loaded)`],
    ['Heights guessed inside the boundary', `${s.guessedInsideBoundary} buildings, ${s.guessedInsideBoundaryAreaPct}% of footprint area`],
    ['Drivable streets', `${s.drivableKm} km, ${s.drivableKmWithKnownWidthPct}% with lane or width data`],
    ['Footpaths / stairs', `${s.footpathKm} km / ${s.stairsKm} km`],
    ['Terrain', `${s.terrainMinM}–${s.terrainMaxM} m above sea level`],
    ['Map data as of', String(data.osmDataAsOf ?? '').slice(0, 10)],
  ];
  const table = document.createElement('table');
  for (const [k, v] of lines) {
    const tr = table.insertRow();
    const a = tr.insertCell();
    a.className = 'dim';
    a.textContent = k;
    tr.insertCell().textContent = v;
  }
  $('stats').append(table);

  let drag: { x: number; y: number; moved: boolean } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    cx -= dx / scale;
    cy += dy / scale;
    drag.x = e.clientX;
    drag.y = e.clientY;
    redraw();
  });
  canvas.addEventListener('pointerup', (e) => {
    const wasClick = drag && !drag.moved;
    drag = null;
    if (!wasClick) return;
    const x = cx + (e.clientX - canvas.clientWidth / 2) / scale, y = cy - (e.clientY - canvas.clientHeight / 2) / scale;
    selected = pick(x, y);
    showInfo(x, y);
    redraw();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = Math.exp(-e.deltaY * 0.0015);
    const mx = cx + (e.clientX - canvas.clientWidth / 2) / scale, my = cy - (e.clientY - canvas.clientHeight / 2) / scale;
    scale = Math.max(0.05, Math.min(12, scale * k));
    cx = mx - (e.clientX - canvas.clientWidth / 2) / scale;
    cy = my + (e.clientY - canvas.clientHeight / 2) / scale;
    redraw();
  }, { passive: false });
  window.addEventListener('resize', redraw);
}

async function start(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const districtId = query.get('district') ?? 'vake';
  ({ data, hf } = await loadGreybox(districtId));
  prepare();
  // The lanes come from the built world (npm run build:world); without it the map still works.
  try {
    const base = `/world/${districtId}`;
    const manifest = (await (await fetch(`${base}/manifest.json`)).json()) as { nav?: { file: string; points: string } };
    if (manifest.nav) {
      nav = await Nav.load(base, manifest.nav);
      prepareNav(nav);
    }
  } catch (e) {
    console.warn('No lanes to show: the world has not been built.', e);
  }
  // ?layers=lanes,bus routes turns layers on from the address.
  for (const l of (query.get('layers') ?? '').split(',')) if ((LAYERS as readonly string[]).includes(l)) on[l as Layer] = true;
  // Start with the whole district boundary in view.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < data.boundary.length; i += 2) {
    x0 = Math.min(x0, data.boundary[i]); x1 = Math.max(x1, data.boundary[i]);
    y0 = Math.min(y0, data.boundary[i + 1]); y1 = Math.max(y1, data.boundary[i + 1]);
  }
  cx = (x0 + x1) / 2;
  cy = (y0 + y1) / 2;
  scale = Math.min(window.innerWidth / (x1 - x0), window.innerHeight / (y1 - y0)) * 0.9;
  // ?x=…&y=…&zoom=… (map metres, pixels per metre) opens the map on one spot.
  if (query.has('x') && query.has('y')) { cx = Number(query.get('x')); cy = Number(query.get('y')); scale = Number(query.get('zoom') ?? 2); }
  setupUi();
  redraw();
}

start().catch((err) => {
  console.error(err);
  const info = $('info');
  info.hidden = false;
  info.textContent = `Could not load the map: ${err instanceof Error ? err.message : String(err)}`;
});
