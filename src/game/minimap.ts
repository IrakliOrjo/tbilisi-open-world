// Step 10.3: a round map at the bottom left. It is drawn from the street and
// land-use data the world is built from, plus the building outlines, and turns
// with the camera so that what is ahead on screen is up on the map. An arrow
// in the middle is the player; a mark on the rim shows north. Step 10.4 adds
// markers and the route line through `blips` and `route`.
import type { Overview } from './types.ts';

/** Size of the squares the map is cut into, so only the nearby ones are drawn each frame. Metres. */
const CELL = 250;
/** How many pixels a metre takes up on foot, and at speed in a car. */
const SCALE_FOOT = 0.6, SCALE_FAST = 0.3;
/**
 * Each square is painted once into a picture at this many pixels a metre, and the pictures are then only turned and
 * placed each frame: painting every street anew cost 1.3–3.2 ms a frame. PAD metres of overlap hide the joins.
 */
const RES = 1.25, PAD = 2;
/** At most this many squares are kept painted (about 400 KB each): the map shows 16 at the most, and a few more save painting them again at a turn back. */
const KEEP = 20;

const COLOURS = {
  ground: '#3a424c',
  green: '#3f5a40',
  wood: '#35503a',
  water: '#3d6a8c',
  pitch: '#4b6a48',
  paved: '#4a525d',
  building: '#5b6573',
  foot: '#727d89',
  road: '#c9ced5',
  main: '#eef0f2',
};

const AREA_FILL: Record<string, string> = {
  green: COLOURS.green, park: COLOURS.green, play: COLOURS.green, cemetery: COLOURS.green,
  wood: COLOURS.wood, water: COLOURS.water, pitch: COLOURS.pitch,
  parking: COLOURS.paved, plaza: COLOURS.paved, construction: COLOURS.paved,
};
const MAIN = new Set(['primary', 'secondary', 'trunk', 'primary_link', 'secondary_link', 'trunk_link']);

interface Cell {
  areas: Map<string, Path2D>;
  buildings: Path2D;
  foot: Path2D;
  /** Roads by drawn width (metres), minor and main apart. */
  roads: Map<number, Path2D>;
  mains: Map<number, Path2D>;
}

/** Something to show on the map: a dot, or a letter in a disc. Map metres. */
export interface Blip { x: number; y: number; colour: string; letter?: string; /** Pinned to the rim when off the map. */ edge?: boolean }

export class Minimap {
  /** Markers to show (step 10.4). */
  readonly blips: Blip[] = [];
  /** A circle the police are searching (step 13.5): centre and radius, map metres; or null. */
  search: { x: number; y: number; r: number } | null = null;
  /** The route to follow, flat [x, y, …] map metres, or null. */
  route: number[] | null = null;
  routeColour = '#f2c14e';
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cells = new Map<string, Cell>();
  private readonly pictures = new Map<string, HTMLCanvasElement>();
  private scale = SCALE_FOOT;
  private size = 0;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement, overview: Overview, buildings: number[][]) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    const cell = (i: number, j: number): Cell => {
      const key = `${i}_${j}`;
      let c = this.cells.get(key);
      if (!c) this.cells.set(key, (c = { areas: new Map(), buildings: new Path2D(), foot: new Path2D(), roads: new Map(), mains: new Map() }));
      return c;
    };
    /** Every cell a box of points touches. */
    const each = (pts: ArrayLike<number>, f: (c: Cell) => void): void => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < pts.length; k += 2) {
        x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]);
        y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]);
      }
      // A wide road whose middle line is in the next square still spills into this one.
      const m = 16;
      for (let i = Math.floor((x0 - m) / CELL); i <= Math.floor((x1 + m) / CELL); i++) for (let j = Math.floor((y0 - m) / CELL); j <= Math.floor((y1 + m) / CELL); j++) f(cell(i, j));
    };
    const ring = (path: Path2D, pts: ArrayLike<number>): void => {
      path.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) path.lineTo(pts[k], pts[k + 1]);
      path.closePath();
    };
    const line = (path: Path2D, pts: ArrayLike<number>): void => {
      path.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) path.lineTo(pts[k], pts[k + 1]);
    };
    for (const a of overview.areas) {
      const fill = AREA_FILL[a.kind];
      if (!fill) continue;
      each(a.outer, (c) => {
        let p = c.areas.get(fill);
        if (!p) c.areas.set(fill, (p = new Path2D()));
        ring(p, a.outer);
        for (const h of a.holes ?? []) ring(p, h);
      });
    }
    for (const b of buildings) each(b, (c) => ring(c.buildings, b));
    for (const s of overview.streets) {
      if (s.kind !== 'drive') { if (!s.dirt) each(s.pts, (c) => line(c.foot, s.pts)); continue; }
      // Widths are rounded to whole metres so roads of one width share a path.
      const w = Math.max(4, Math.round(s.hl + s.hr));
      const main = MAIN.has(s.cls);
      each(s.pts, (c) => {
        const set = main ? c.mains : c.roads;
        let p = set.get(w);
        if (!p) set.set(w, (p = new Path2D()));
        line(p, s.pts);
      });
    }
  }

  /**
   * Draws the map around (x, y) map metres. `view` is the camera's bearing (clockwise from north, radians),
   * `facing` the player's or the car's; `speed` in m/s zooms out at the wheel.
   */
  draw(x: number, y: number, view: number, facing: number, speed: number): void {
    const css = this.canvas.clientWidth;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (css !== this.size || dpr !== this.dpr) {
      this.size = css;
      this.dpr = dpr;
      this.canvas.width = this.canvas.height = Math.round(css * dpr);
    }
    if (!css) return;
    const want = SCALE_FOOT + (SCALE_FAST - SCALE_FOOT) * Math.min(1, Math.max(0, (speed - 4) / 18));
    this.scale += (want - this.scale) * 0.05;
    const ctx = this.ctx, r = css / 2, s = this.scale;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, css, css);
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = COLOURS.ground;
    ctx.fillRect(0, 0, css, css);

    // Map metres to pixels: the player in the middle, the view straight up, north wherever it falls.
    ctx.translate(r, r);
    ctx.rotate(-view);
    ctx.scale(s, -s);
    ctx.translate(-x, -y);
    const reach = r / s, i0 = Math.floor((x - reach) / CELL), i1 = Math.floor((x + reach) / CELL), j0 = Math.floor((y - reach) / CELL), j1 = Math.floor((y + reach) / CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const pic = this.picture(i, j);
        if (!pic) continue;
        // The picture's top left is the square's north-west corner; its rows run south.
        ctx.save();
        ctx.translate(i * CELL - PAD, (j + 1) * CELL + PAD);
        ctx.scale(1 / RES, -1 / RES);
        ctx.drawImage(pic, 0, 0);
        ctx.restore();
      }
    }

    // The route (step 10.4), over the streets.
    if (this.route && this.route.length >= 4) {
      const pts = this.route;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 7 / s;
      ctx.stroke();
      ctx.strokeStyle = this.routeColour;
      ctx.lineWidth = 4 / s;
      ctx.stroke();
    }
    ctx.restore();

    // Markers: on the map where they fit, else (if asked) held at the rim in their direction.
    const cos = Math.cos(-view), sin = Math.sin(-view);
    if (this.search) {
      const mx = (this.search.x - x) * s, my = -(this.search.y - y) * s;
      ctx.save();
      ctx.beginPath();
      ctx.arc(r, r, r - 1, 0, Math.PI * 2);
      ctx.clip();
      ctx.beginPath();
      ctx.arc(r + mx * cos - my * sin, r + mx * sin + my * cos, this.search.r * s, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(77, 141, 255, 0.2)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 170, 255, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
    for (const b of this.blips) {
      const mx = (b.x - x) * s, my = -(b.y - y) * s;
      let px = mx * cos - my * sin, py = mx * sin + my * cos;
      const d = Math.hypot(px, py), edge = r - 9;
      if (d > edge) {
        if (!b.edge) continue;
        px *= edge / d; py *= edge / d;
      }
      this.disc(r + px, r + py, b.letter ? 7.5 : 5, b.colour, b.letter);
    }

    // North: a letter on the rim.
    const nx = r + Math.sin(-view) * (r - 9), ny = r - Math.cos(-view) * (r - 9);
    this.disc(nx, ny, 7.5, '#1c2733', 'N');

    // The player: an arrow pointing the way they face, against a view that is always up.
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(facing - view);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 6.5);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6.5, 6.5);
    ctx.closePath();
    // Orange, so it shows on a white road as well as between the blocks.
    ctx.fillStyle = '#ff7a2f';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // A thin rim.
    ctx.beginPath();
    ctx.arc(r, r, r - 1, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  /** The painted picture of one square, made the first time it is asked for. Null where the map has nothing. */
  private picture(i: number, j: number): HTMLCanvasElement | null {
    const key = `${i}_${j}`;
    const kept = this.pictures.get(key);
    if (kept) {
      // Most recently used last, so the oldest is the first to go.
      this.pictures.delete(key);
      this.pictures.set(key, kept);
      return kept;
    }
    const c = this.cells.get(key);
    if (!c) return null;
    const pic = document.createElement('canvas');
    pic.width = pic.height = Math.ceil((CELL + 2 * PAD) * RES);
    const ctx = pic.getContext('2d')!;
    ctx.fillStyle = COLOURS.ground;
    ctx.fillRect(0, 0, pic.width, pic.height);
    ctx.setTransform(RES, 0, 0, -RES, -(i * CELL - PAD) * RES, ((j + 1) * CELL + PAD) * RES);
    this.paint(ctx, c, 5, 8);
    this.pictures.set(key, pic);
    while (this.pictures.size > KEEP) {
      const [oldest, old] = this.pictures.entries().next().value!;
      // Emptied, so that its memory goes now and not when the browser next tidies up.
      old.width = old.height = 0;
      this.pictures.delete(oldest);
    }
    return pic;
  }

  /** Paints one square's land, buildings and streets in map metres; roads at least `road` metres wide, main ones `main`. */
  private paint(ctx: CanvasRenderingContext2D, c: Cell, road: number, main: number): void {
    for (const [fill, p] of c.areas) { ctx.fillStyle = fill; ctx.fill(p, 'evenodd'); }
    ctx.fillStyle = COLOURS.building;
    ctx.fill(c.buildings);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = COLOURS.foot;
    ctx.lineWidth = 1.2;
    ctx.stroke(c.foot);
    // Roads have a least width, so a lane stays readable when the map is small.
    ctx.strokeStyle = COLOURS.road;
    for (const [w, p] of c.roads) { ctx.lineWidth = Math.max(w, road); ctx.stroke(p); }
    ctx.strokeStyle = COLOURS.main;
    for (const [w, p] of c.mains) { ctx.lineWidth = Math.max(w, main); ctx.stroke(p); }
  }

  // ---------------------------------------------------------------- the big map (the M key)

  /** The whole city in one picture, painted the first time the big map opens: its west and north edges (map metres) and pixels a metre. */
  private whole: { pic: HTMLCanvasElement; west: number; north: number; res: number } | null = null;
  /** Pixels a metre on the big map; 0 until it is first drawn (then the whole city fits). */
  private bigScale = 0;
  /** What the big map is centred on, once it has been dragged or zoomed away from the player; null follows the player. */
  private bigAt: { x: number; y: number } | null = null;

  private wholePicture(): NonNullable<Minimap['whole']> {
    if (this.whole) return this.whole;
    let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
    for (const key of this.cells.keys()) {
      const [i, j] = key.split('_').map(Number);
      i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
    }
    const w = (i1 - i0 + 1) * CELL, h = (j1 - j0 + 1) * CELL, res = Math.min(0.5, 4096 / Math.max(w, h));
    const pic = document.createElement('canvas');
    pic.width = Math.ceil(w * res);
    pic.height = Math.ceil(h * res);
    const ctx = pic.getContext('2d')!, west = i0 * CELL, north = (j1 + 1) * CELL;
    ctx.fillStyle = COLOURS.ground;
    ctx.fillRect(0, 0, pic.width, pic.height);
    for (const [key, c] of this.cells) {
      const [i, j] = key.split('_').map(Number);
      // Each square is clipped to itself: what spills over is painted by its neighbour.
      ctx.setTransform(res, 0, 0, -res, -west * res, north * res);
      ctx.save();
      ctx.beginPath();
      ctx.rect(i * CELL, j * CELL, CELL, CELL);
      ctx.clip();
      this.paint(ctx, c, 6, 11);
      ctx.restore();
    }
    return (this.whole = { pic, west, north, res });
  }

  /** The big map opens: on the player again, the whole city in view. */
  bigOpen(): void { this.bigAt = null; this.bigScale = 0; }

  /** Zooms the big map by `factor` (over 1 is closer). */
  bigZoom(factor: number): void { if (this.bigScale) this.bigScale = Math.min(1.1, Math.max(0.05, this.bigScale * factor)); }

  /** Moves the big map by so many screen pixels (a drag). */
  bigDrag(dx: number, dy: number, x: number, y: number): void {
    if (!this.bigScale) return;
    const at = (this.bigAt ??= { x, y });
    at.x -= dx / this.bigScale;
    at.y += dy / this.bigScale;
  }

  /**
   * Draws the big map on its own canvas: north up, the player at (x, y) map metres facing `facing`,
   * with the markers, the route and the police's search circle.
   */
  drawBig(canvas: HTMLCanvasElement, x: number, y: number, facing: number): void {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const whole = this.wholePicture(), ctx = canvas.getContext('2d')!;
    const mw = whole.pic.width / whole.res, mh = whole.pic.height / whole.res;
    const fit = Math.min(cw / mw, ch / mh);
    if (!this.bigScale) this.bigScale = Math.max(fit, 0.22);
    const s = Math.max(this.bigScale, fit * 0.9);
    // Whole city in view: it sits in the middle. Closer: on the player, or where it was dragged to.
    const c = this.bigAt ?? { x, y };
    const cx = s * mw <= cw ? whole.west + mw / 2 : Math.min(whole.west + mw - cw / 2 / s, Math.max(whole.west + cw / 2 / s, c.x));
    const cy = s * mh <= ch ? whole.north - mh / 2 : Math.min(whole.north - ch / 2 / s, Math.max(whole.north - mh + ch / 2 / s, c.y));
    if (this.bigAt) { this.bigAt.x = cx; this.bigAt.y = cy; }
    const px = (mx: number): number => cw / 2 + (mx - cx) * s, py = (my: number): number => ch / 2 - (my - cy) * s;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#20262d';
    ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(whole.pic, px(whole.west), py(whole.north), mw * s, mh * s);

    if (this.route && this.route.length >= 4) {
      const pts = this.route;
      ctx.beginPath();
      ctx.moveTo(px(pts[0]), py(pts[1]));
      for (let k = 2; k < pts.length; k += 2) ctx.lineTo(px(pts[k]), py(pts[k + 1]));
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = this.routeColour;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    if (this.search) {
      ctx.beginPath();
      ctx.arc(px(this.search.x), py(this.search.y), this.search.r * s, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(77, 141, 255, 0.2)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 170, 255, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    for (const b of this.blips) this.disc(px(b.x), py(b.y), b.letter ? 10 : 6, b.colour, b.letter, ctx, 13);

    // The player.
    ctx.save();
    ctx.translate(px(x), py(y));
    ctx.rotate(facing);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(8.5, 8.5);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8.5, 8.5);
    ctx.closePath();
    ctx.fillStyle = '#ff7a2f';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North is up: a mark in the corner, and a bar for scale.
    this.disc(cw - 26, 26, 11, '#1c2733', 'N', ctx, 13);
    const metres = [50, 100, 200, 500, 1000, 2000].find((m) => m * s >= 70) ?? 2000;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(16, ch - 30, metres * s + 4, 8);
    ctx.fillStyle = '#fff';
    ctx.fillRect(18, ch - 28, metres * s, 4);
    ctx.font = '600 12px "Helvetica Neue", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(metres >= 1000 ? `${metres / 1000} km` : `${metres} m`, 18, ch - 34);
  }

  private disc(x: number, y: number, radius: number, colour: string, letter?: string, ctx = this.ctx, font = 10): void {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    if (letter) {
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${font}px "Helvetica Neue", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, x, y + 0.5);
    }
  }
}
