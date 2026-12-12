// How each kind of step is played. A new kind of objective is one more entry
// here and one more line in the `Step` type.
import type { Beat, Performer, Stage, Step, StepRun } from './types.ts';

type Play<K extends Step['kind']> = (step: Extract<Step, { kind: K }>, stage: Stage) => StepRun | void;

const say: Play<'say'> = (step, stage) => {
  // A remark for later, on the way: the mission goes on at once.
  if (step.after) { stage.words.later(step.after, step.lines); return undefined; }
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

const call: Play<'call'> = (step, stage) => {
  // A call for later, on the way: the mission goes on at once.
  if (step.after) { stage.words.callLater(step.after, step.from, step.lines, step.out); return undefined; }
  let done = false;
  void stage.words.call(step.from, step.lines, step.out).then(() => { done = true; });
  return step.over ? undefined : { update: () => done, end: () => { if (!done) stage.words.hangUp(); } };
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

/** One of the mission's people, or (in a scene) the player. */
const performer = (stage: Stage, who: string): Performer | null => (who === 'player' ? stage.hero : stage.people.get(who));

const walk: Play<'walk'> = (step, stage) => {
  const to = stage.spot(step.to);
  let started = false, done = false;
  return {
    update: () => {
      const a = performer(stage, step.who);
      if (a && !started) started = a.walkTo(to.x, to.y, step.hurry ? 3.2 : undefined, () => { done = true; });
      return started && (done || !!step.over);
    },
  };
};

const place: Play<'place'> = (step, stage) => ({
  update: () => {
    const a = performer(stage, step.who), at = stage.spot(step.at);
    if (!a) return false;
    a.place(at.x, at.y, ((step.heading ?? 0) * Math.PI) / 180);
    return true;
  },
});

const owe: Play<'owe'> = (step, stage) => { stage.owe(step.debt, step.why); };

const face: Play<'face'> = (step, stage) => {
  const to = step.to;
  return {
    update: () => {
      const a = performer(stage, step.who);
      if (!a) return false;
      if (to === null) a.face(null);
      else if (to === 'player') a.face(() => stage.player());
      else if ('who' in to) a.face(() => performer(stage, to.who));
      else a.face(stage.spot(to.at));
      return true;
    },
  };
};

const gesture: Play<'gesture'> = (step, stage) => {
  let left: number | null = null;
  return {
    update: (dt) => {
      const a = performer(stage, step.who);
      if (!a) return false;
      if (left === null) {
        if (step.name === 'nod') { a.gestures.nod(); left = 1; }
        else if (step.name === 'shake') { a.gestures.shake(); left = 1.1; }
        else left = a.gesture(step.name, { stay: step.stay, seconds: step.seconds });
      }
      left -= dt;
      return !step.wait || left <= 0;
    },
  };
};

const carry: Play<'carry'> = (step, stage) => ({ update: () => stage.props.carry(step.who, step.prop) });

const set: Play<'set'> = (step, stage) => { stage.props.set(step.prop, step.at === undefined ? undefined : stage.spot(step.at), step.up, step.heading); };

const gate: Play<'gate'> = (step, stage) => ({ update: () => stage.gate(step.id, step.open) || !step.wait });

const sit: Play<'sit'> = (step, stage) => ({ update: () => stage.props.sit(step.who, step.prop) });

const leak: Play<'leak'> = (step, stage) => {
  let left = step.after ?? 0, done = false;
  const go = (): void => { if (!done) { done = true; stage.leak(step.voice, step.volume, step.once); } };
  if (left <= 0) { go(); return undefined; }
  // (The scene goes on meanwhile: the earbuds fall silent in the middle of somebody's line.)
  const tick = (): void => { if (done) return; if ((left -= 1 / 60) <= 0) go(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  return undefined;
};

const bring: Play<'bring'> = (step, stage) => { stage.cars.bring(step.car); };
const gone: Play<'gone'> = (step, stage) => { stage.cars.move(step.car, stage.spot(step.at), step.heading ?? 0); };

// ---------------------------------------------------------------- scenes

/** What a beat comes to when the scene is skipped: everybody where they would have ended up, nothing said. */
function settle(beat: Beat, stage: Stage): void {
  if (beat.kind === 'walk') {
    const a = performer(stage, beat.who), to = stage.spot(beat.to);
    if (a) a.place(to.x, to.y, Math.hypot(to.x - a.x, to.y - a.y) > 0.5 ? Math.atan2(to.x - a.x, to.y - a.y) : a.facing);
  } else if (beat.kind === 'face' || beat.kind === 'place' || beat.kind === 'carry' || beat.kind === 'set' || beat.kind === 'gate' || beat.kind === 'sit' || beat.kind === 'bring' || beat.kind === 'gone') play(beat, stage).update?.(0);
  else if (beat.kind === 'gesture') {
    const held = beat.name !== null && beat.name !== 'nod' && beat.name !== 'shake' && beat.stay;
    performer(stage, beat.who)?.gesture(held ? beat.name : null, { stay: true });
  } else if (beat.kind === 'board') {
    const a = stage.people.get(beat.who), car = stage.cars.get(beat.car);
    if (a && car) a.board(car, beat.seat ?? 0, true);
  } else if (beat.kind === 'alight') stage.people.get(beat.who)?.alight();
  else if (beat.kind === 'message') stage.words.message(beat.from, beat.text);
  else if (beat.kind === 'leak') stage.leak(null);
  else if (beat.kind === 'drive') {
    // (Whoever was to drive off sets out now, as the scene ends: he is not left standing where he was to leave from.)
    const a = stage.people.get(beat.who), to = stage.spot(beat.to);
    if (a?.riding?.stage === 'seated') a.driveTo(to.x, to.y, beat.speed, (beat.via ?? []).map((v) => stage.spot(v)));
  }
}

/** Beats played one after another. Skipping runs through them, stopping only to ask a question. */
function series(beats: Beat[], stage: Stage): StepRun {
  let i = 0, run: StepRun | null = null;
  const asks = (b: Beat): boolean => b.kind === 'choice' || b.kind === 'when';
  return {
    update: (dt) => {
      for (; i < beats.length; i++, run = null) {
        const b = beats[i];
        if (stage.scenes.skipping && !asks(b)) {
          run?.end?.();
          settle(b, stage);
          continue;
        }
        run ??= play(b, stage);
        if (run.update && !run.update(dt)) return false;
        run.end?.();
      }
      return true;
    },
    end: () => { run?.end?.(); run = null; },
  };
}

const scene: Play<'scene'> = (step, stage) => {
  let inner: StepRun | null = null, over = false;
  return {
    update: (dt) => {
      if (!inner) {
        if (stage.player().driving) { stage.words.objective('Get out of the car'); return false; }
        stage.words.objective(null);
        stage.scenes.begin(step.id);
        inner = series(step.beats, stage);
      }
      if (!inner.update!(dt)) return false;
      over = true;
      stage.leak(null);
      stage.scenes.end();
      return true;
    },
    end: () => { inner?.end?.(); stage.leak(null); if (inner && !over) stage.scenes.end(); },
  };
};

const shot: Play<'shot'> = (step, stage) => {
  stage.scenes.shot(step);
  let left = step.wait ? step.seconds ?? 0 : 0;
  return left > 0 ? { update: (dt) => (left -= dt) <= 0 } : undefined;
};

const choice: Play<'choice'> = (step, stage) => {
  let picked: number | null = null, inner: StepRun | null = null;
  const ask = (): void => { void stage.words.choose(step.title ?? '', step.options.map((o) => o.label)).then((n) => { picked = n; }); };
  // (A question is never skipped: the skipping stops here.)
  stage.scenes.skipping = false;
  ask();
  return {
    update: (dt) => {
      if (picked === null) return false;
      // Taken away unanswered (another list came up over it): asked again.
      if (picked < 0) { picked = null; if (!stage.words.choosing) ask(); return false; }
      if (!inner) { stage.answer(step.id, picked); inner = series(step.options[picked].beats ?? [], stage); }
      return inner.update!(dt);
    },
    end: () => { inner?.end?.(); if (picked === null) stage.words.dismiss(); },
  };
};

const when: Play<'when'> = (step, stage) => (stage.answered(step.choice) === step.is ? series(step.beats, stage) : undefined);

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

// ---------------------------------------------------------------- the second set of objectives (step 15.8)

/** A mark that keeps over somebody, on the minimap too (kept on its rim when they are off it). */
function shadow(stage: Stage, colour: string): { at(x: number, y: number): void; drop(): void } {
  let m: ReturnType<Stage['markers']['add']> | null = null;
  return {
    at: (x, y) => {
      if (!m) { m = stage.markers.add({ x, y, colour, low: true }); m.blip.edge = true; }
      else stage.markers.move(m, x, y);
    },
    drop: () => { if (m) stage.markers.remove(m); m = null; },
  };
}

/** Counts up to 1 while something is so for `seconds`, and back down (twice as slowly) while it is not. */
const fill = (now: number, on: boolean, seconds: number, dt: number): number => Math.max(0, Math.min(1, now + (on ? dt / seconds : -dt / (seconds * 2))));

const tail: Play<'tail'> = (step, stage) => {
  const to = stage.spot(step.to), near = step.near ?? 12, far = step.far ?? 60, mark = shadow(stage, '#4fa3e0');
  let started = false, notice = 0, away = 0;
  stage.words.objective(step.text);
  return {
    update: (dt) => {
      const a = stage.people.get(step.who);
      if (!a) return false;
      if (!started) {
        started = a.riding ? a.riding.stage === 'seated' && a.driveTo(to.x, to.y, step.speed, (step.via ?? []).map((v) => stage.spot(v))) : a.walkTo(to.x, to.y, step.hurry ? 3.2 : undefined);
        if (!started) return false;
      }
      const w = a.whereabouts, p = stage.player(), dx = p.x - w.x, dy = p.y - w.y, d = Math.hypot(dx, dy);
      mark.at(w.x, w.y);
      // Seen sooner in front of them than behind, and at once when on their heels.
      const ahead = d > 0.01 && (dx * Math.sin(w.heading) + dy * Math.cos(w.heading)) / d > 0.5;
      const seen = d < near * 0.3 ? 0.8 : ahead && d < near * 2 ? 1.5 : d < near ? 3.5 : 0;
      notice = seen ? Math.min(1, notice + dt / seen) : Math.max(0, notice - dt / 6);
      away = fill(away, d > far, 8, dt);
      stage.words.meter(notice > 0.02 ? 'Noticed' : away > 0.02 ? 'Losing them' : null, notice > 0.02 ? notice : away);
      if (notice >= 1) { stage.fail(step.noticed); return false; }
      if (away >= 1) { stage.fail(step.lost); return false; }
      return !a.walking && !a.driving;
    },
    end: () => { stage.people.get(step.who)?.halt(); mark.drop(); stage.words.meter(null); stage.words.objective(null); },
  };
};

const chase: Play<'chase'> = (step, stage) => {
  const to = stage.spot(step.to), far = step.far ?? 120, stop = step.stop ?? 0.4, mark = shadow(stage, '#e0584f');
  let started = false, away = 0, held = 0, time = 0;
  stage.words.objective(step.text);
  return {
    update: (dt) => {
      const a = stage.people.get(step.who);
      if (!a) return false;
      if (!started) {
        started = a.riding?.stage === 'seated' && a.driveTo(to.x, to.y, step.speed ?? 15, (step.via ?? []).map((v) => stage.spot(v)));
        if (!started) return false;
      }
      time += dt;
      // Thrown out of it, or out of it some other way: stopped.
      const car = a.riding?.seat === 0 ? a.riding.car : null;
      if (!car) return true;
      const w = a.whereabouts, p = stage.player(), d = Math.hypot(p.x - w.x, p.y - w.y);
      mark.at(w.x, w.y);
      if (car.condition <= stop || car.dead) return true;
      // Held still with the player beside it (boxed in, or against a wall).
      held = time > 4 && Math.abs(car.speed) < 1 && d < 9 ? held + dt : 0;
      if (held > 3) return true;
      if (!a.driving) { stage.fail(step.escaped); return false; }
      away = fill(away, d > far, 7, dt);
      stage.words.meter(away > 0.02 ? 'Losing them' : null, away);
      if (away >= 1) { stage.fail(step.lost); return false; }
      return false;
    },
    end: () => { stage.people.get(step.who)?.halt(); mark.drop(); stage.words.meter(null); stage.words.objective(null); },
  };
};

const catchUp: Play<'catch'> = (step, stage) => {
  const to = stage.spot(step.to), far = step.far ?? 60, reach = step.reach ?? 1.8, mark = shadow(stage, '#e0584f');
  let started = false, away = 0, caught = false;
  stage.words.objective(step.text);
  return {
    update: (dt) => {
      const a = stage.people.get(step.who);
      if (!a) return false;
      if (!started && !(started = a.walkTo(to.x, to.y, step.pace ?? 4.4))) return false;
      const p = stage.player(), d = Math.hypot(p.x - a.x, p.y - a.y);
      mark.at(a.x, a.y);
      if (!p.driving && d <= reach) { caught = true; return true; }
      if (!a.walking) { stage.fail(step.escaped); return false; }
      away = fill(away, d > far, 6, dt);
      stage.words.meter(away > 0.02 ? 'Losing them' : null, away);
      if (away >= 1) { stage.fail(step.lost); return false; }
      return false;
    },
    end: () => {
      const a = stage.people.get(step.who);
      a?.halt();
      if (caught) a?.face(() => stage.player());
      mark.drop();
      stage.words.meter(null);
      stage.words.objective(null);
    },
  };
};

const heat: Play<'heat'> = (step, stage) => { stage.heat.set(step.level); };

const loseHeat: Play<'loseHeat'> = (step, stage) => {
  stage.words.objective(step.text);
  return { update: () => stage.heat.level() === 0, end: () => stage.words.objective(null) };
};

const defend: Play<'defend'> = (step, stage) => {
  const at = stage.spot(step.at), radius = step.radius ?? 25;
  const marker = stage.markers.add({ x: at.x, y: at.y, colour: '#f2c14e', flat: true });
  let wave = 0, pause = 0, away = 0, shown = '';
  return {
    update: (dt) => {
      const left = stage.fights.standing();
      if (left === 0) {
        if (wave >= step.waves.length) return true;
        if ((pause -= dt) <= 0) {
          const w = step.waves[wave];
          if (stage.fights.foes(w.count, stage.spot(w.from), !!w.armed, w.group)) { wave++; pause = 3; }
        }
      }
      const text = left ? `${step.text} (${left} left)` : step.text;
      if (text !== shown) stage.words.objective((shown = text));
      const p = stage.player();
      away = fill(away, Math.hypot(p.x - at.x, p.y - at.y) > radius, 6, dt);
      stage.words.meter(away > 0.02 ? 'Leaving' : null, away);
      if (away >= 1) { stage.fail(step.left); return false; }
      return false;
    },
    end: () => { stage.markers.remove(marker); stage.words.meter(null); stage.words.objective(null); },
  };
};

/** The kinds the runner keeps itself: checkpoints, the clock, conditions. */
export type Kept = 'checkpoint' | 'timer' | 'timerOff' | 'keep' | 'keepOff' | 'protect' | 'protectOff';

const PLAY: { [K in Exclude<Step['kind'], Kept>]: Play<K> } = { say, message, call, wait, goto, enter, deliver, hand, walk, place, owe, face, gesture, carry, set, gate, sit, leak, bring, gone, board, alight, drive, scene, shot, choice, when, tail, chase, catch: catchUp, heat, loseHeat, defend };

/** Starts a step (not one of the runner's own kinds). */
export function play(step: Exclude<Step, { kind: Kept }>, stage: Stage): StepRun {
  return (PLAY[step.kind] as Play<typeof step.kind>)(step as never, stage) ?? {};
}
