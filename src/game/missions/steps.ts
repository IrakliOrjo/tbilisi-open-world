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

const enter: Play<'enter'> = (step, stage) => {
  const at = stage.cars.spot(step.car);
  const marker = stage.markers.add({ x: at.x, y: at.y, colour: '#4fa3e0' });
  stage.markers.lead(marker);
  stage.words.objective(step.text);
  return {
    update: () => { const car = stage.cars.get(step.car); return car !== null && stage.driven() === car; },
    end: () => { stage.markers.remove(marker); stage.words.objective(null); },
  };
};

const deliver: Play<'deliver'> = (step, stage) => {
  const at = stage.spot(step.at), reach = step.reach ?? 5;
  const marker = stage.markers.add({ x: at.x, y: at.y, colour: '#f2c14e' });
  // Out of the car, the line leads back to it.
  let back: ReturnType<Stage['markers']['add']> | null = null, inCar: boolean | null = null;
  const drop = (): void => { if (back) stage.markers.remove(back); back = null; };
  return {
    update: () => {
      const car = stage.cars.get(step.car), driving = car !== null && stage.driven() === car;
      if (driving !== inCar) {
        inCar = driving;
        drop();
        if (driving) { stage.markers.lead(marker); stage.words.objective(step.text); }
        else {
          const c = stage.cars.spot(step.car);
          back = stage.markers.add({ x: c.x, y: c.y, colour: '#4fa3e0' });
          stage.markers.lead(back);
          stage.words.objective('Get back into the car');
        }
      }
      if (!driving || !car) return false;
      const o = car.object.position;
      return Math.hypot(o.x - at.x, -o.z - at.y) <= reach && Math.abs(car.speed) < 1.5;
    },
    end: () => { drop(); stage.markers.remove(marker); stage.words.objective(null); },
  };
};

const hand: Play<'hand'> = (step, stage) => {
  const at = stage.spot(step.at);
  const marker = stage.markers.add({ x: at.x, y: at.y, colour: '#f2c14e' });
  stage.markers.lead(marker);
  stage.words.objective(step.text);
  let done = false;
  const action = stage.actions.add({ x: at.x, y: at.y, reach: step.reach ?? 2.5, label: step.label, act: () => { done = true; } });
  return {
    update: () => done,
    end: () => { stage.actions.remove(action); stage.markers.remove(marker); stage.words.objective(null); },
  };
};

/** The kinds the runner keeps itself: checkpoints, the clock, conditions. */
export type Kept = 'checkpoint' | 'timer' | 'timerOff' | 'keep' | 'keepOff';

const PLAY: { [K in Exclude<Step['kind'], Kept>]: Play<K> } = { say, message, wait, goto, enter, deliver, hand };

/** Starts a step (not one of the runner's own kinds). */
export function play(step: Exclude<Step, { kind: Kept }>, stage: Stage): StepRun {
  return (PLAY[step.kind] as Play<typeof step.kind>)(step as never, stage) ?? {};
}
