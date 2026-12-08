// Step 15.1: the mission runner. It plays one mission's steps in order,
// remembers what the player had at each checkpoint, and when the mission fails
// offers Retry (back to the last checkpoint with what they had there, and no
// heat) or Leave (the mission is over for now, at whatever it has cost).
import { lari } from '../money.ts';
import { LOCKS, MISSIONS } from './index.ts';
import { play } from './steps.ts';
import type { Mission, SavedMission, Snapshot, Stage, StepRun } from './types.ts';

export class Missions {
  state: 'idle' | 'running' | 'failed' = 'idle';
  /** The mission under way, or failed and waiting for Retry or Leave. */
  mission: Mission | null = null;
  /** Which step is being played. */
  index = 0;
  /** What has happened since the game began, oldest first ("start test-walk", "checkpoint the bench", …): for the checks. */
  readonly log: string[] = [];
  private run: StepRun | null = null;
  private checkpoint: { index: number; name: string; snap: Snapshot } | null = null;
  private readonly stage: Stage;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Is this still shut (see LOCKS)? */
  locked(key: string): boolean {
    return LOCKS.includes(key) && !this.stage.passed().some((id) => MISSIONS[id]?.opens?.includes(key));
  }

  /** Starts a mission from its beginning. False when there is none of that name. */
  start(id: string): boolean {
    const m = MISSIONS[id];
    if (!m) return false;
    this.stop();
    this.mission = m;
    this.index = 0;
    this.state = 'running';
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
    this.checkpoint = { index: saved.step, name: saved.name, snap: saved.snap };
    this.stage.hold(saved);
    this.stage.restore(saved.snap);
    this.index = saved.step;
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
    this.stage.restore(c.snap);
    this.index = c.index;
    this.state = 'running';
    this.log.push(`retry from ${c.name}`);
  }

  private leave(): void {
    this.log.push('leave');
    this.stop();
  }

  /** Ends whatever mission is under way without passing it. */
  stop(): void {
    if (!this.mission) return;
    this.endStep();
    this.stage.words.dismiss();
    this.mission = null;
    this.checkpoint = null;
    this.state = 'idle';
    this.stage.hold(null);
  }

  private endStep(): void {
    this.run?.end?.();
    this.run = null;
    this.stage.words.hush();
  }

  private mark(index: number, name: string): void {
    const snap = this.stage.snapshot();
    this.checkpoint = { index, name, snap };
    this.stage.hold({ id: this.mission!.id, step: index, name, snap });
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
    this.stage.hold(null);
    this.stage.record(m.id, m.title);
  }

  /** Each frame. */
  update(dt: number): void {
    const m = this.mission;
    if (this.state !== 'running' || !m) return;
    // (Several steps can pass in one frame: a checkpoint, a message, the start of the next objective.)
    for (let guard = 0; guard < 16; guard++) {
      if (!this.run) {
        if (this.index >= m.steps.length) { this.pass(); return; }
        const step = m.steps[this.index];
        if (step.kind === 'checkpoint') { this.index++; this.mark(this.index, step.name); continue; }
        this.run = play(step, this.stage);
      }
      if (this.run.update && !this.run.update(dt)) return;
      this.run.end?.();
      this.run = null;
      this.index++;
    }
  }
}
