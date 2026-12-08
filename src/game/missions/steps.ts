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

const walk: Play<'walk'> = (step, stage) => {
  const to = stage.spot(step.to);
  let started = false, done = false;
  return {
    update: () => {
      const a = stage.people.get(step.who);
      if (a && !started) started = a.walkTo(to.x, to.y, step.hurry ? 3.2 : undefined, () => { done = true; });
      return started && (done || !!step.over);
    },
  };
};

const face: Play<'face'> = (step, stage) => {
  const to = step.to;
  return {
    update: () => {
      const a = stage.people.get(step.who);
      if (!a) return false;
      if (to === null) a.face(null);
      else if (to === 'player') a.face(() => stage.player());
      else if ('who' in to) a.face(() => stage.people.get(to.who));
      else a.face(stage.spot(to.at));
      return true;
    },
  };
};

const gesture: Play<'gesture'> = (step, stage) => {
  let left: number | null = null;
  return {
    update: (dt) => {
      const a = stage.people.get(step.who);
      if (!a) return false;
      if (left === null) {
        if (step.name === 'nod') { a.gestures.nod(); left = 1; }
        else if (step.name === 'shake') { a.gestures.shake(); left = 1.1; }
        else left = a.gesture(step.name, { stay: step.stay });
      }
      left -= dt;
      return !step.wait || left <= 0;
    },
  };
};

const board: Play<'board'> = (step, stage) => {
  let started = false;
  return {
    update: () => {
      const a = stage.people.get(step.who), car = stage.cars.get(step.car);
      if (!a || !car) return false;
      if (!started) { a.board(car, step.seat ?? 0); started = true; }
      return a.riding?.stage === 'seated';
    },
  };
};

const alight: Play<'alight'> = (step, stage) => {
  let started = false;
  return {
    update: () => {
      const a = stage.people.get(step.who);
      if (!a) return false;
      if (!started && a.riding?.stage === 'seated' && Math.abs(a.riding.car.speed) < 0.5) { a.alight(); started = true; }
      return !a.riding;
    },
  };
};

const drive: Play<'drive'> = (step, stage) => {
  const to = stage.spot(step.to);
  let started = false;
  return {
    update: () => {
      const a = stage.people.get(step.who);
      if (!a) return false;
      if (!started) started = a.riding?.stage === 'seated' && a.driveTo(to.x, to.y, step.speed, (step.via ?? []).map((v) => stage.spot(v)));
      return started && (!!step.over || !a.driving);
    },
  };
};

/** The kinds the runner keeps itself: checkpoints, the clock, conditions. */
export type Kept = 'checkpoint' | 'timer' | 'timerOff' | 'keep' | 'keepOff';

const PLAY: { [K in Exclude<Step['kind'], Kept>]: Play<K> } = { say, message, wait, goto, enter, deliver, hand, walk, face, gesture, board, alight, drive };

/** Starts a step (not one of the runner's own kinds). */
export function play(step: Exclude<Step, { kind: Kept }>, stage: Stage): StepRun {
  return (PLAY[step.kind] as Play<typeof step.kind>)(step as never, stage) ?? {};
}
