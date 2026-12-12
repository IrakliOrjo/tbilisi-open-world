// Step 15.6: what the phone and the map do between missions. A job that is open is told of by a message
// from whoever gives it, and a marker with their letter stands where it starts (on the minimap too);
// walking into the marker starts the mission. A job left unfinished comes back a little later. And now
// and then somebody simply rings (missions/calls.ts).
import type { Marker, Markers } from './markers.ts';
import { CALLS } from './missions/calls.ts';
import { MISSIONS } from './missions/index.ts';
import type { Missions } from './missions/runner.ts';
import type { Mission, Where } from './missions/types.ts';
import type { Words } from './words.ts';

export interface PhoneGame {
  words: Words;
  markers: Markers;
  missions: Missions;
  spot(at: Where): { x: number; y: number };
  player(): { x: number; y: number; driving: boolean };
  passed(): string[];
  /** What the save remembers: jobs told of, calls had. */
  memory(): { offered: string[]; calls: string[] };
  /** Nothing else is going on: no scene, no shop, the player up and not wanted. */
  quiet(): boolean;
}

/** Seconds after a job becomes open before its message comes, and before one left unfinished comes back. */
const TELL = 4, AGAIN = 30;
const REACH = 2.2;
const COLOUR = '#6fd08c';

interface Open { mission: Mission; marker: Marker | null; x: number; y: number; armed: boolean; tell: number }

export class Phone {
  /** Jobs with a marker standing now, by mission id. */
  readonly open = new Map<string, Open>();
  /** Jobs left unfinished and the seconds until each is offered again. */
  readonly resting = new Map<string, number>();
  /** Seconds of quiet play each call still waits for. */
  readonly waits = new Map<string, number>();
  /** What happened, for the checks. */
  readonly log: string[] = [];
  private readonly game: PhoneGame;
  private readonly tests: boolean;

  /** `tests`: missions that are only checks (number 0) are offered too. */
  constructor(game: PhoneGame, tests = false) {
    this.game = game;
    this.tests = tests;
    game.missions.onLeft = (id) => { if (MISSIONS[id]?.offer) { this.resting.set(id, AGAIN); this.log.push(`left ${id}`); } };
  }

  /** A new game or a loaded one: every marker is taken down and worked out again. */
  reset(): void {
    this.close();
    this.resting.clear();
    this.waits.clear();
  }

  private close(): void {
    for (const o of this.open.values()) if (o.marker) this.game.markers.remove(o.marker);
    this.open.clear();
  }

  private available(m: Mission, passed: string[]): boolean {
    return !!m.offer && !m.offer.off && (m.number > 0 || this.tests) && !passed.includes(m.id) && (m.offer.after ?? []).every((id) => passed.includes(id)) && !this.resting.has(m.id);
  }

  update(dt: number): void {
    const g = this.game, idle = g.missions.state === 'idle';
    for (const [id, left] of this.resting) { if (left - dt <= 0) this.resting.delete(id); else this.resting.set(id, left - dt); }
    // While a mission is under way no other is on offer.
    if (!idle) { if (this.open.size) this.close(); return; }
    const passed = g.passed(), memory = g.memory(), p = g.player();
    for (const m of Object.values(MISSIONS)) {
      const on = this.available(m, passed), o = this.open.get(m.id);
      if (!on) { if (o) { if (o.marker) g.markers.remove(o.marker); this.open.delete(m.id); } continue; }
      const offer = m.offer!;
      if (!o) {
        // A marker where it starts, unless it is given by a call.
        const at = offer.at ? g.spot(offer.at) : null;
        const marker = at ? g.markers.add({ x: at.x, y: at.y, colour: COLOUR, letter: offer.letter }) : null;
        // Standing in it already (the mission just ended here): it waits for them to step out first.
        this.open.set(m.id, { mission: m, marker, x: at?.x ?? 0, y: at?.y ?? 0, armed: !at || Math.hypot(p.x - at.x, p.y - at.y) > REACH + 1.5, tell: TELL });
        continue;
      }
      const d = o.marker ? Math.hypot(p.x - o.x, p.y - o.y) : Infinity;
      if (!o.armed && d > REACH + 1.5) o.armed = true;
      // The message or the call: once when the job opens, and again each time it comes back.
      if (o.tell > 0 && g.quiet() && !g.words.calling && (o.tell -= dt) <= 0) {
        const told = memory.offered.includes(m.id);
        if (!told) memory.offered.push(m.id);
        this.log.push(`told ${m.id}`);
        if (offer.call) {
          // Given by phone: the mission begins when the call is over.
          void g.words.call(m.giver, told ? offer.callAgain ?? offer.call : offer.call).then(() => {
            if (g.missions.state !== 'idle' || !this.open.has(m.id)) return;
            this.log.push(`start ${m.id}`);
            g.missions.start(m.id);
            this.close();
          });
        } else if (offer.text) g.words.message(m.giver, told ? offer.again ?? offer.text : offer.text);
      }
      if (o.marker && o.armed && d <= REACH && !p.driving && g.quiet()) {
        this.log.push(`start ${m.id}`);
        g.missions.start(m.id);
        this.close();
        return;
      }
    }
    // Somebody rings.
    if (g.words.calling || !g.quiet()) return;
    for (const c of CALLS) {
      if (memory.calls.includes(c.id) || (c.after && !passed.includes(c.after))) continue;
      const left = (this.waits.get(c.id) ?? c.wait) - dt;
      this.waits.set(c.id, left);
      if (left > 0) continue;
      memory.calls.push(c.id);
      this.log.push(`call ${c.id}`);
      void g.words.call(c.from, c.lines);
      return;
    }
  }
}
