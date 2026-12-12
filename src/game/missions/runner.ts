// Step 15.1: the mission runner. It plays one mission's steps in order,
// remembers what the player had at each checkpoint, and when the mission fails
// offers Retry (back to the last checkpoint with what they had there, and no
// heat) or Leave (the mission is over for now, at whatever it has cost).
import { lari } from '../money.ts';
import { HEAT_RULE, LOCKS, MISSIONS } from './index.ts';
import { play } from './steps.ts';
import type { Mission, Rules, SavedMission, Snapshot, Stage, StepRun } from './types.ts';

export class Missions {
  state: 'idle' | 'running' | 'failed' = 'idle';
  /** The mission under way, or failed and waiting for Retry or Leave. */
  mission: Mission | null = null;
  /** Which step is being played. */
  index = 0;
  /** What has happened since the game began, oldest first ("start test-walk", "checkpoint the bench", …): for the checks. */
  readonly log: string[] = [];
  private run: StepRun | null = null;
  private checkpoint: { index: number; name: string; snap: Snapshot; rules: Rules } | null = null;
  /** The clock and the conditions in force now (step 15.2). */
  private rules: Rules = { timer: null, keeps: [], protects: [] };
  private readonly stage: Stage;

  /** Told when a failed mission is left unfinished (it is offered again later). */
  onLeft: ((id: string) => void) | null = null;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Is this still shut (see LOCKS)? */
  locked(key: string): boolean {
    return LOCKS.includes(key) && !this.stage.passed().some((id) => MISSIONS[id]?.opens?.includes(key));
  }

  /** The highest heat the story allows just now: HEAT_RULE.cap until mission 5 is passed or a later one is under way, then `all`. */
  heatCap(all: number): number {
    const free = (n: number): boolean => n >= HEAT_RULE.freeFrom;
    if (this.mission && free(this.mission.number)) return all;
    return this.stage.passed().some((id) => free((MISSIONS[id]?.number ?? 0) + 1)) ? all : HEAT_RULE.cap;
  }

  /** Starts a mission from its beginning. False when there is none of that name. */
  start(id: string): boolean {
    const m = MISSIONS[id];
    if (!m) return false;
    this.stop();
    this.mission = m;
    this.index = 0;
    this.state = 'running';
    this.rules = { timer: null, keeps: [], protects: [] };
    this.stage.cars.list(m.cars ?? []);
    for (const car of m.cars ?? []) if (!car.later) this.stage.cars.put(car);
    for (const person of m.people ?? []) this.stage.people.put(person);
    for (const prop of m.props ?? []) this.stage.props.put(prop);
    for (const friend of m.friends ?? []) this.stage.fights.friend(friend);
    this.log.push(`start ${id}`);
    this.mark(0, 'the start');
    return true;
  }

  /** Goes on from a checkpoint kept in the save. */
  resume(saved: SavedMission): boolean {
    const m = MISSIONS[saved.id];
    if (!m || saved.step > m.steps.length) { this.stage.hold(null); return false; }
    this.stop();
    this.mission = m;
    this.checkpoint = { index: saved.step, name: saved.name, snap: saved.snap, rules: saved.rules ?? { timer: null, keeps: [], protects: [] } };
    this.stage.hold(saved);
    this.back();
    this.state = 'running';
    this.log.push(`resume ${saved.id} from ${saved.name}`);
    return true;
  }

  /** The mission has failed, and why ("You were arrested."). */
  fail(why: string): void {
    const m = this.mission, c = this.checkpoint;
    if (this.state !== 'running' || !m || !c) return;
    this.endStep();
    this.state = 'failed';
    this.log.push(`fail ${why}`);
    this.stage.words.card('failed', m.title, why);
    void this.stage.words.choose('', [`Retry from ${c.name}`, 'Leave']).then((n) => {
      // (Unless something else has ended it meanwhile.)
      if (this.state !== 'failed' || this.mission !== m) return;
      if (n === 0) this.retry(); else this.leave();
    });
  }

  private retry(): void {
    const c = this.checkpoint!;
    this.stage.words.clearCard();
    this.back();
    this.state = 'running';
    this.log.push(`retry from ${c.name}`);
  }

  /** Everything as the checkpoint has it: the mission's cars and people, the player, the clock and the conditions. */
  private back(): void {
    const c = this.checkpoint!;
    for (const car of this.mission!.cars ?? []) if (!car.later || c.snap.cars?.[car.id]) this.stage.cars.put(car, c.snap.cars?.[car.id]);
    for (const person of this.mission!.people ?? []) this.stage.people.put(person, c.snap.people?.[person.who]);
    // (Props are as the mission's file has them at its start: a checkpoint does not remember them.)
    for (const prop of this.mission!.props ?? []) this.stage.props.put(prop);
    this.stage.fights.clear();
    this.stage.restore(c.snap);
    // (Friends beside the player where the checkpoint has him, whole again.)
    for (const friend of this.mission!.friends ?? []) this.stage.fights.friend(friend);
    this.rules = { timer: c.rules.timer && { ...c.rules.timer }, keeps: [...c.rules.keeps], protects: [...(c.rules.protects ?? [])] };
    this.index = c.index;
  }

  private leave(): void {
    const id = this.mission?.id;
    this.log.push('leave');
    this.stop();
    if (id) this.onLeft?.(id);
  }

  /** Ends whatever mission is under way without passing it. */
  stop(): void {
    if (!this.mission) return;
    this.endStep();
    this.stage.words.dismiss();
    this.mission = null;
    this.checkpoint = null;
    this.state = 'idle';
    this.over();
    this.stage.hold(null);
  }

  /** The mission is over, passed or not: no clock, no conditions, and its cars are nobody's. */
  private over(): void {
    this.rules = { timer: null, keeps: [], protects: [] };
    this.stage.words.clock(null);
    this.stage.words.meter(null);
    this.stage.fights.over();
    this.stage.props.clear();
    this.stage.gate('yard', null);
    this.stage.people.clear();
    this.stage.cars.clear();
  }

  private endStep(): void {
    this.run?.end?.();
    this.run = null;
    this.stage.words.hush();
  }

  private mark(index: number, name: string): void {
    const snap = this.stage.snapshot();
    const rules: Rules = { timer: this.rules.timer && { ...this.rules.timer }, keeps: [...this.rules.keeps], protects: [...(this.rules.protects ?? [])] };
    this.checkpoint = { index, name, snap, rules };
    this.stage.hold({ id: this.mission!.id, step: index, name, snap, rules });
    if (index > 0) { this.log.push(`checkpoint ${name}`); this.stage.toast('Checkpoint'); }
  }

  private pass(): void {
    const m = this.mission!;
    this.log.push(`pass ${m.id}`);
    this.stage.words.card('passed', m.title, m.pays ? `+${lari(m.pays)}` : '');
    if (m.pays) this.stage.money.pay(m.pays, m.title);
    this.mission = null;
    this.checkpoint = null;
    this.state = 'idle';
    this.over();
    this.stage.hold(null);
    this.stage.record(m.id, m.title);
  }

  /** Each frame. */
  update(dt: number): void {
    const m = this.mission;
    if (this.state !== 'running' || !m) return;
    // The clock and the conditions (step 15.2).
    const r = this.rules;
    if (r.timer) {
      r.timer.left -= dt;
      this.stage.words.clock(r.timer.left);
      if (r.timer.left <= 0) { this.fail(r.timer.fail); return; }
    } else this.stage.words.clock(null);
    for (const k of r.keeps) {
      const car = this.stage.cars.get(k.car);
      if (car && car.condition < k.above) { this.fail(k.fail); return; }
    }
    for (const p of r.protects ?? []) if (this.stage.fights.down(p.who)) { this.fail(p.fail); return; }
    // (Several steps can pass in one frame: a checkpoint, a message, the start of the next objective.)
    for (let guard = 0; guard < 16; guard++) {
      if (!this.run) {
        if (this.index >= m.steps.length) { this.pass(); return; }
        const step = m.steps[this.index];
        if (step.kind === 'checkpoint') { this.index++; this.mark(this.index, step.name); continue; }
        if (step.kind === 'timer') { r.timer = { left: step.seconds, fail: step.fail }; this.index++; continue; }
        if (step.kind === 'timerOff') { r.timer = null; this.index++; continue; }
        if (step.kind === 'keep') { r.keeps.push({ car: step.car, above: step.above, fail: step.fail }); this.index++; continue; }
        if (step.kind === 'keepOff') { r.keeps = r.keeps.filter((k) => k.car !== step.car); this.index++; continue; }
        if (step.kind === 'protect') { (r.protects ??= []).push({ who: step.who, fail: step.fail }); this.index++; continue; }
        if (step.kind === 'protectOff') { r.protects = (r.protects ?? []).filter((p) => p.who !== step.who); this.index++; continue; }
        this.run = play(step, this.stage);
      }
      if (this.run.update && !this.run.update(dt)) return;
      // (A step that failed the mission has been ended already.)
      if (!this.run) return;
      this.run.end?.();
      this.run = null;
      this.index++;
    }
  }
}
