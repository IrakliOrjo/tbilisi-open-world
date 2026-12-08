// How each kind of step is played. A new kind of objective is one more entry
// here and one more line in the `Step` type.
import type { Stage, Step, StepRun } from './types.ts';

type Play<K extends Step['kind']> = (step: Extract<Step, { kind: K }>, stage: Stage) => StepRun | void;

const say: Play<'say'> = (step, stage) => {
  let done = false;
  void stage.words.talk(step.lines).then(() => { done = true; });
  // (Spoken over what comes next, the mission does not wait for them.)
  return step.over ? undefined : { update: () => done };
};

const message: Play<'message'> = (step, stage) => {
  stage.words.message(step.from, step.text);
  let left = step.wait ?? 0;
  return left > 0 ? { update: (dt) => (left -= dt) <= 0 } : undefined;
};

const wait: Play<'wait'> = (step) => {
  let left = step.seconds;
  return { update: (dt) => (left -= dt) <= 0 };
};

const goto: Play<'goto'> = (step, stage) => {
  const at = stage.spot(step.at), reach = step.reach ?? 3;
  const marker = stage.markers.add({ x: at.x, y: at.y, colour: '#f2c14e', letter: step.letter });
  stage.markers.lead(marker);
  stage.words.objective(step.text);
  return {
    update: () => {
      const p = stage.player();
      if (step.by === 'foot' && p.driving) return false;
      if (step.by === 'car' && !p.driving) return false;
      return Math.hypot(p.x - at.x, p.y - at.y) <= reach;
    },
    end: () => { stage.markers.remove(marker); stage.words.objective(null); },
  };
};

const PLAY: { [K in Exclude<Step['kind'], 'checkpoint'>]: Play<K> } = { say, message, wait, goto };

/** Starts a step (not a checkpoint: the runner keeps those itself). */
export function play(step: Exclude<Step, { kind: 'checkpoint' }>, stage: Stage): StepRun {
  return (PLAY[step.kind] as Play<typeof step.kind>)(step as never, stage) ?? {};
}
