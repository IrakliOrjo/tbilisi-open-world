// A reporting aid: says which building the middle of the screen is pointed at
// and where the player stands, in words that can be pasted into a note. The
// ids are the ones the hand corrections in districts/<id>/overrides use.
import * as THREE from 'three/webgpu';
import { ARCHETYPES } from '../shared/archetypes.ts';
import type { Collider, Physics } from './physics.ts';

/** One building as the pipeline wrote it for this purpose. */
interface Listed {
  /** OSM id with a type letter: w for a way, r for a relation. */
  id: string;
  /** The building this is a part of, when it is one. */
  host?: string;
  kind: string;
  levels?: number;
  h: number;
  name?: string;
  addr?: string;
  /** Flat [x, y, …] outline in map metres. */
  outer: number[];
}

export interface Sighting {
  /** What to show on screen. */
  lines: string[];
  /** The same as one line of text, for pasting. */
  note: string;
}

const CELL = 48;

function inside(x: number, y: number, r: number[]): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
  }
  return hit;
}

function distance(x: number, y: number, r: number[]): number {
  let best = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ex = r[i] - r[j], ey = r[i + 1] - r[j + 1];
    const t = Math.max(0, Math.min(1, ((x - r[j]) * ex + (y - r[j + 1]) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(x - r[j] - ex * t, y - r[j + 1] - ey * t));
  }
  return best;
}

export class Inspector {
  private readonly url: string;
  private readonly physics: Physics;
  private grid: Map<string, Listed[]> | null = null;

  constructor(url: string, physics: Physics) {
    this.url = url;
    this.physics = physics;
  }

  /** The list is only fetched the first time it is needed. */
  private async load(): Promise<Map<string, Listed[]>> {
    if (this.grid) return this.grid;
    const list = (await (await fetch(this.url)).json()) as Listed[];
    const grid = new Map<string, Listed[]>();
    for (const b of list) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < b.outer.length; i += 2) {
        x0 = Math.min(x0, b.outer[i]); x1 = Math.max(x1, b.outer[i]);
        y0 = Math.min(y0, b.outer[i + 1]); y1 = Math.max(y1, b.outer[i + 1]);
      }
      for (let cx = Math.floor((x0 - 3) / CELL); cx <= Math.floor((x1 + 3) / CELL); cx++) {
        for (let cy = Math.floor((y0 - 3) / CELL); cy <= Math.floor((y1 + 3) / CELL); cy++) {
          const k = `${cx},${cy}`;
          let cell = grid.get(k);
          if (!cell) grid.set(k, (cell = []));
          cell.push(b);
        }
      }
    }
    return (this.grid = grid);
  }

  /** What the middle of the screen is pointed at. `player` is in game space; `street` is the street name on screen, if any. */
  async look(camera: THREE.Camera, player: THREE.Vector3, skip: Collider, street: string): Promise<Sighting> {
    const grid = await this.load();
    const o = camera.getWorldPosition(new THREE.Vector3()), d = camera.getWorldDirection(new THREE.Vector3());
    const heading = Math.round((((Math.atan2(d.x, -d.z) * 180) / Math.PI) + 360) % 360);
    const here = `x ${Math.round(player.x)}, y ${Math.round(-player.z)}`;
    const from = `standing at ${here}${street ? ` on ${street}` : ''}, looking ${heading}°`;
    const reach = this.physics.raycast(o.x, o.y, o.z, d.x, d.y, d.z, 500, skip);
    let found: Listed | null = null, spot = '';
    if (reach !== null) {
      // A little way past the surface, so the point lies inside the building rather than on its wall.
      const x = o.x + d.x * (reach + 0.4), y = -(o.z + d.z * (reach + 0.4));
      spot = `x ${Math.round(o.x + d.x * reach)}, y ${Math.round(-(o.z + d.z * reach))}`;
      let near = 2.5;
      for (const b of grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
        if (inside(x, y, b.outer)) { found = b; break; }
        const gap = distance(x, y, b.outer);
        if (gap < near) { near = gap; found = b; }
      }
    }
    if (!found) {
      const what = spot ? `Spot at ${spot}` : 'Nothing in reach';
      return { lines: [`${what} — no building there`, `You: ${here}`], note: spot ? `Spot at ${spot} (${from})` : `Me: ${from}` };
    }
    const kind = ARCHETYPES.find((a) => a.id === found!.kind)?.label ?? found.kind;
    const size = `${found.levels ? `${found.levels} storeys, ` : ''}${Math.round(found.h)} m tall`;
    const label = [found.name, found.addr].filter(Boolean).join(', ');
    const part = found.host ? ` (part of ${found.host})` : '';
    return {
      lines: [`Building ${found.id}${part}${label ? ` · ${label}` : ''}`, `Drawn as: ${kind} · ${size}`, `At ${spot} · you: ${here}`],
      note: `Building ${found.id}${part}${label ? `, ${label}` : ''}; drawn as ${found.kind}, ${size}; wall at ${spot}; ${from}`,
    };
  }
}
