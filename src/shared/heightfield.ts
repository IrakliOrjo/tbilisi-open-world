// Regular elevation grid in local metres. Used by the pipeline and the game.
export interface HeightfieldMeta {
  cols: number;
  rows: number;
  /** Cell size in metres. */
  cell: number;
  /** South-west corner of the grid. Row 0 is the southern edge. */
  originX: number;
  originY: number;
}

export class Heightfield {
  readonly meta: HeightfieldMeta;
  readonly data: Float32Array;

  constructor(meta: HeightfieldMeta, data: Float32Array) {
    if (data.length !== meta.cols * meta.rows) throw new Error('heightfield size mismatch');
    this.meta = meta;
    this.data = data;
  }

  /**
   * Ground height at a point. Interpolates on the same two triangles per cell
   * that the terrain mesh uses (diagonal from south-west to north-east), so
   * anything placed with this sits exactly on the rendered surface.
   */
  sample(x: number, y: number): number {
    const { cols, rows, cell, originX, originY } = this.meta;
    let u = (x - originX) / cell, v = (y - originY) / cell;
    u = Math.min(Math.max(u, 0), cols - 1.000001);
    v = Math.min(Math.max(v, 0), rows - 1.000001);
    const i = Math.floor(u), j = Math.floor(v);
    u -= i;
    v -= j;
    const k = j * cols + i;
    const a = this.data[k], b = this.data[k + 1], c = this.data[k + cols], d = this.data[k + cols + 1];
    return u >= v ? a + u * (b - a) + v * (d - b) : a + u * (d - c) + v * (c - a);
  }
}
