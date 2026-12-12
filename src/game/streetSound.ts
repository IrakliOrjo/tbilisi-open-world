// Step S.6: the street's background. Three loops that never stop, only grow and fade: traffic (one take by day,
// another by night), and people walking and talking. How loud the traffic is depends on how near the listener is
// to a street and what kind of street it is: Chavchavadze and the other avenues loudest, side streets faint, a
// courtyard far from any of them nearly silent. By night there is less traffic, faster and with more echo (the
// other take). The talk and footsteps follow the people actually walking near you: a crowd passing swells
// them, an empty pavement leaves only a faint murmur from the street around. And a street
// musician plays his guitar on Chavchavadze by day, in sets with breaks between, heard from where he stands.
import type { OverviewStreet } from './types.ts';
import type { Loop, Sound, Where } from './sound.ts';

/** How much traffic, and how many people on foot, each kind of street has. */
function weights(s: OverviewStreet): { traffic: number; crowd: number } {
  const name = s.nameEn ?? '';
  if (name.includes('Chavchavadze')) return { traffic: 1, crowd: 1 };
  const fast = s.cls === 'trunk' || s.cls === 'trunk_link' || /Highway|Embankment|Square/.test(name);
  if (fast) return { traffic: 1, crowd: 0.1 };
  switch (s.cls) {
    case 'primary': case 'secondary': return { traffic: 0.85, crowd: 0.5 };
    case 'primary_link': case 'secondary_link': case 'tertiary': return { traffic: 0.6, crowd: 0.5 };
    case 'tertiary_link': case 'unclassified': return { traffic: 0.3, crowd: 0.3 };
    case 'residential': case 'living_street': return { traffic: 0.12, crowd: 0.25 };
    default: return { traffic: 0, crowd: 0.1 };
  }
}

interface Seg { ax: number; ay: number; ex: number; ey: number; half: number; traffic: number; crowd: number }

/** Full loudness within a street's own width, half at 18 m from its edge, a twentieth at 80 m. */
const falloff = (d: number): number => 1 / (1 + (d / 18) ** 2);

/** 0 at night, 1 by day: light from 5 to 8, dark from 20 to 23. */
function dayness(hours: number): number {
  const h = ((hours % 24) + 24) % 24;
  if (h < 5 || h >= 23) return 0;
  if (h < 8) return (h - 5) / 3;
  if (h < 20) return 1;
  return (23 - h) / 3;
}

const CELL = 60, LOOK = 2;
/** People further than this are not counted; one at `CLOSE` metres counts half. */
const COUNTED = 25, CLOSE = 6;
/** How many people near count as a full crowd's sound (more add little). */
const CROWD = 5;
/** The guitar: playing within this many metres, stopped beyond REACH + 10. */
const REACH = 80;
/** A set and the break after it, in seconds. */
const SET = 240, BREAK = 150;

export class StreetSound {
  private readonly grid = new Map<string, Seg[]>();
  private traffic = 0;
  private crowd = 0;
  private wait = 0;
  private wantTraffic = 0;
  private wantCrowd = 0;
  private readonly loops: Record<'day' | 'night' | 'crowd', Loop | null> = { day: null, night: null, crowd: null };
  private guitar: Loop | null = null;
  private readonly sound: Sound;
  /** Where the musician's guitar is (world metres), on the pavement of Chavchavadze. */
  readonly busker: Where | null;
  /** Seconds into his round of a set and a break; starts at random. */
  private round = Math.random() * (SET + BREAK);

  /** The people walking about, in map metres (x east, y north). */
  private readonly people: () => readonly { x: number; y: number }[];
  /** How many people are near, weighted by how near (for the checks). */
  near = 0;

  constructor(sound: Sound, streets: OverviewStreet[], busker: Where | null, people: () => readonly { x: number; y: number }[]) {
    this.sound = sound;
    this.people = people;
    for (const s of streets) {
      if (s.kind !== 'drive') continue;
      const w = weights(s);
      if (w.traffic <= 0 && w.crowd <= 0) continue;
      for (let i = 0; i + 3 < s.pts.length; i += 2) {
        const seg: Seg = { ax: s.pts[i], ay: s.pts[i + 1], ex: s.pts[i + 2] - s.pts[i], ey: s.pts[i + 3] - s.pts[i + 1], half: Math.max(s.hl, s.hr), ...w };
        const x0 = Math.min(seg.ax, seg.ax + seg.ex), x1 = Math.max(seg.ax, seg.ax + seg.ex);
        const y0 = Math.min(seg.ay, seg.ay + seg.ey), y1 = Math.max(seg.ay, seg.ay + seg.ey);
        for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) {
          for (let b = Math.floor(y0 / CELL); b <= Math.floor(y1 / CELL); b++) {
            const key = `${a},${b}`;
            let list = this.grid.get(key);
            if (!list) this.grid.set(key, (list = []));
            list.push(seg);
          }
        }
      }
    }
    this.busker = busker;
  }

  /** A map point `metres` along Chavchavadze from `from` (a point on its pavement), keeping to the same side. */
  static along(streets: OverviewStreet[], from: { x: number; y: number }, metres: number): { x: number; y: number } {
    let best = Infinity, dx = 0, dy = 0;
    for (const s of streets) {
      if (s.kind !== 'drive' || !s.nameEn?.includes('Chavchavadze')) continue;
      for (let i = 0; i + 3 < s.pts.length; i += 2) {
        const ax = s.pts[i], ay = s.pts[i + 1], ex = s.pts[i + 2] - ax, ey = s.pts[i + 3] - ay, len = Math.hypot(ex, ey) || 1;
        const t = Math.max(0, Math.min(1, ((from.x - ax) * ex + (from.y - ay) * ey) / (len * len)));
        const d = Math.hypot(from.x - ax - ex * t, from.y - ay - ey * t);
        if (d < best) { best = d; dx = ex / len; dy = ey / len; }
      }
    }
    return { x: from.x + dx * metres, y: from.y + dy * metres };
  }

  /** How much traffic and how many people are heard at a map point (x, y): the loudest street near it of each. */
  levels(x: number, y: number): { traffic: number; crowd: number } {
    const a = Math.floor(x / CELL), b = Math.floor(y / CELL);
    let traffic = 0, crowd = 0;
    for (let i = a - LOOK; i <= a + LOOK; i++) {
      for (let j = b - LOOK; j <= b + LOOK; j++) {
        for (const s of this.grid.get(`${i},${j}`) ?? []) {
          const t = Math.max(0, Math.min(1, ((x - s.ax) * s.ex + (y - s.ay) * s.ey) / (s.ex * s.ex + s.ey * s.ey || 1)));
          const f = falloff(Math.max(0, Math.hypot(x - s.ax - s.ex * t, y - s.ay - s.ey * t) - s.half));
          traffic = Math.max(traffic, s.traffic * f);
          crowd = Math.max(crowd, s.crowd * f);
        }
      }
    }
    return { traffic, crowd };
  }

  /** `inCar`: heard through the car's body, quieter. */
  update(dt: number, at: Where, hours: number, inCar: boolean): void {
    if (!this.sound.ctx || this.sound.ctx.state !== 'running' || !Number.isFinite(at.x + at.z)) return;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.25;
      const l = this.levels(at.x, -at.z);
      this.wantTraffic = l.traffic;
      // The people near, each counting less the further off: a few close by are a crowd's worth.
      let near = 0;
      const x = at.x, y = -at.z;
      for (const p of this.people()) {
        const dx = p.x - x, dy = p.y - y;
        if (Math.abs(dx) > COUNTED || Math.abs(dy) > COUNTED) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < COUNTED * COUNTED) near += 1 / (1 + d2 / (CLOSE * CLOSE));
      }
      this.near = near;
      // A faint murmur from the street around even when nobody passes (a tenth of a crowd on Chavchavadze).
      // (One person alone is faint: talk needs a few.)
      this.wantCrowd = Math.max(0.1 * l.crowd, 1 - Math.exp(-((near / (CROWD / 2)) ** 2)));
    }
    // Eased over about a second, so a turn of a corner swells rather than jumps; the talk a little quicker, as people pass.
    this.traffic += (this.wantTraffic - this.traffic) * Math.min(1, dt * 1.2);
    this.crowd += (this.wantCrowd - this.crowd) * Math.min(1, dt * 2);
    const day = dayness(hours), car = inCar ? 0.55 : 1;
    this.keep('day', 'street-traffic-day', this.traffic * day * car);
    this.keep('night', 'street-traffic-night', this.traffic * (1 - day) * 0.8 * car);
    this.keep('crowd', 'street-crowd', this.crowd * (inCar ? 0.35 : 1));
    this.updateGuitar(dt, at, hours);
  }

  private keep(which: 'day' | 'night' | 'crowd', name: 'street-traffic-day' | 'street-traffic-night' | 'street-crowd', volume: number): void {
    let l = this.loops[which];
    if (l?.stopped) l = this.loops[which] = null;
    if (volume < 0.005) {
      if (l) { l.stop(1); this.loops[which] = null; }
      return;
    }
    if (!l) l = this.loops[which] = this.sound.loop(name, { volume: 0 });
    l?.set({ volume });
  }

  private updateGuitar(dt: number, at: Where, hours: number): void {
    this.round = (this.round + dt) % (SET + BREAK);
    const b = this.busker;
    const h = ((hours % 24) + 24) % 24;
    const far = b ? Math.hypot(at.x - b.x, at.z - b.z) : Infinity;
    const playing = b !== null && h >= 10 && h < 21 && this.round < SET;
    if (this.guitar?.stopped) this.guitar = null;
    if (playing && far < REACH) {
      const where = b;
      if (!this.guitar) this.guitar = this.sound.loop('street-guitar', { at: where, volume: 0 });
      // Fades in and out at the ends of a set, and out towards the edge of his reach.
      const ends = Math.min(1, this.round / 3, (SET - this.round) / 3);
      this.guitar?.set({ at: where, volume: ends * Math.min(1, (REACH - far) / 15) });
    } else if (this.guitar && (!playing || far > REACH + 10)) {
      this.guitar.stop(2);
      this.guitar = null;
    }
  }

  /** For the checks. */
  get state(): { traffic: number; crowd: number; near: number; day: boolean; night: boolean; guitar: boolean } {
    return { traffic: this.traffic, crowd: this.crowd, near: this.near, day: !!this.loops.day, night: !!this.loops.night, guitar: !!this.guitar };
  }
}
