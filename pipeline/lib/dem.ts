// Reader for SRTM-style .hgt elevation tiles (1 arc-second, 3601 x 3601,
// big-endian int16 metres, row 0 = north edge, first sample = west edge).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { demDir } from './config.ts';

const N = 3601;
const VOID = -32768;

export function demTileName(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${ns}${String(Math.abs(lat)).padStart(2, '0')}${ew}${String(Math.abs(lon)).padStart(3, '0')}`;
}

export function demTilesFor(bbox: [number, number, number, number]): { lat: number; lon: number; name: string }[] {
  const [s, w, n, e] = bbox;
  const out = [];
  for (let lat = Math.floor(s); lat <= Math.floor(n); lat++) {
    for (let lon = Math.floor(w); lon <= Math.floor(e); lon++) out.push({ lat, lon, name: demTileName(lat, lon) });
  }
  return out;
}

export interface Dem {
  /** Elevation in metres above sea level at a lon/lat, bicubic-interpolated. */
  sample(lon: number, lat: number): number;
}

export function loadDem(bbox: [number, number, number, number]): Dem {
  const tiles = new Map<string, Int16Array>();
  for (const t of demTilesFor(bbox)) {
    const raw = gunzipSync(readFileSync(resolve(demDir(), `${t.name}.hgt.gz`)));
    if (raw.length !== N * N * 2) throw new Error(`${t.name}: unexpected size ${raw.length}`);
    const data = new Int16Array(N * N);
    for (let i = 0; i < N * N; i++) data[i] = raw.readInt16BE(i * 2);
    tiles.set(t.name, data);
  }

  // Sample at a global grid index (col = arc-seconds east of 0°, row = arc-seconds north of 0°).
  const at = (col: number, row: number): number => {
    const lon0 = Math.floor(col / 3600), lat0 = Math.floor(row / 3600);
    const tile = tiles.get(demTileName(lat0, lon0));
    if (!tile) throw new Error(`No elevation tile loaded for ${lat0},${lon0}`);
    const c = col - lon0 * 3600, r = row - lat0 * 3600;
    const v = tile[(N - 1 - r) * N + c];
    return v === VOID ? NaN : v;
  };

  // Catmull-Rom weights.
  const cubic = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
    p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

  return {
    sample(lon, lat) {
      const x = lon * 3600, y = lat * 3600;
      const cx = Math.floor(x), cy = Math.floor(y);
      const tx = x - cx, ty = y - cy;
      const rows: number[] = [];
      for (let j = -1; j <= 2; j++) {
        rows.push(cubic(at(cx - 1, cy + j), at(cx, cy + j), at(cx + 1, cy + j), at(cx + 2, cy + j), tx));
      }
      return cubic(rows[0], rows[1], rows[2], rows[3], ty);
    },
  };
}
