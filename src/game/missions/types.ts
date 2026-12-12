// Step 15.1: missions as data. A mission is one file (see testWalk.ts) that
// lists what happens in order: lines spoken, messages on the phone, places to
// go, checkpoints. The runner (runner.ts) plays the list; the game hands it a
// `Stage`, which is everything a mission may do to the game.
import type { PlayOptions } from '../figure/gestures.ts';
import type { Scenes } from '../scenes.ts';
import type { Markers } from '../markers.ts';
import type { Group } from '../outfit.ts';
import type { Money } from '../money.ts';
import type { Actor, Seat } from '../actor.ts';
import type { Actions } from '../spots.ts';
import type { Faults, Vehicle } from '../vehicle.ts';
import type { Line, Words } from '../words.ts';
import type { PropKind } from '../props.ts';

/** A spot: a place of the story by its id (spots.ts), or map metres (x east, y north). */
export type Where = string | { x: number; y: number };

/** Somebody or somewhere a shot is about: the player, one of the mission's people, or a spot. */
export type Subject = 'player' | (string & {}) | { x: number; y: number };

/**
 * Where the camera stands and what it looks at. It looks at `look`, `height` metres above their feet (1.4). It
 * stands `front` metres in front of `about` (the one looked at, unless given), `side` metres to their right and `up`
 * metres above their feet, as they faced when the shot began. With `to` and `seconds` it moves there in that time.
 */
export interface ShotSpec {
  look: Subject;
  about?: Subject;
  front?: number;
  side?: number;
  up?: number;
  height?: number;
  to?: { front?: number; side?: number; up?: number };
  seconds?: number;
  /** Degrees; 38 if left out. */
  fov?: number;
}

/** What somebody in a scene can be told to do: an actor, or the player (scenes.ts). */
export interface Performer {
  readonly x: number;
  readonly y: number;
  readonly facing: number;
  walkTo(x: number, y: number, pace?: number, then?: (() => void) | null): boolean;
  face(at: { x: number; y: number } | (() => { x: number; y: number } | null) | null): void;
  place(x: number, y: number, heading: number): void;
  gesture(id: string | null, options?: PlayOptions): number;
  readonly gestures: { nod(times?: number): void; shake(times?: number): void };
}

/** The steps a scene (or an answer) may hold. */
export type Beat = Extract<Step, { kind: 'say' | 'message' | 'wait' | 'walk' | 'place' | 'face' | 'gesture' | 'board' | 'alight' | 'shot' | 'choice' | 'when' | 'carry' | 'set' | 'gate' | 'sit' | 'leak' | 'bring' | 'drive' | 'gone' }>;

export type Step =
  /** Lines as subtitles. The mission waits for them, unless they are spoken `over` what comes next. */
  | { kind: 'say'; lines: Line[]; over?: boolean; /** Said this many seconds from now, over whatever is going on then (a remark on the way). */ after?: number }
  /** A message on the phone; the mission goes on at once, or after `wait` seconds. */
  | { kind: 'message'; from: string; text: string; wait?: number }
  /** A marked place to reach, with the line that says so. `by`: on foot, at the wheel, or either (the default). */
  | { kind: 'goto'; at: Where; text: string; reach?: number; by?: 'foot' | 'car'; letter?: string }
  | { kind: 'wait'; seconds: number }
  /** A phone call (`out`: the player rings them). The mission waits until it is over, unless `over`. */
  | { kind: 'call'; from: string; lines: Line[]; out?: boolean; over?: boolean; /** The phone rings this many seconds from now, over whatever is going on then. */ after?: number }
  /** Get into one of the mission's cars. */
  | { kind: 'enter'; car: string; text: string }
  /** Bring one of the mission's cars to a place and stop there, at its wheel. */
  | { kind: 'deliver'; car: string; at: Where; text: string; reach?: number }
  /** Hand something over, or collect it, on foot at a marked place: E does it, with `label` beside the key. */
  | { kind: 'hand'; at: Where; text: string; label: string; reach?: number }
  /** A clock starts: the mission fails with `fail` when it runs out. It runs until `timerOff` or the mission's end. */
  | { kind: 'timer'; seconds: number; fail: string }
  | { kind: 'timerOff' }
  /** From now a car must stay above a condition (0 to 1): below it the mission fails with `fail`. Until `keepOff` or the end. */
  | { kind: 'keep'; car: string; above: number; fail: string }
  | { kind: 'keepOff'; car: string }
  /** One of the mission's people walks to a spot (hurrying, if so). The mission waits for them, unless `over`. */
  | { kind: 'walk'; who: string; to: Where; hurry?: boolean; over?: boolean }
  /** They are stood at a spot at once, facing `heading` degrees clockwise from north (somebody who walks into a scene from out of sight). */
  | { kind: 'place'; who: string; at: Where; heading?: number }
  /** The player owes this much from now (shown under the money), with a note of why. */
  | { kind: 'owe'; debt: number; why: string }
  /** They turn to face the player, another of the mission's people, or a spot; null: back to the way they stood. */
  | { kind: 'face'; who: string; to: 'player' | { who: string } | { at: Where } | null }
  /**
   * They play one of the shared gestures (public/gestures/gestures.json), nod or shake the head; null stops a gesture.
   * `stay`: played once, they keep its last pose. The mission goes on at once, unless `wait` (then it waits it out).
   */
  | { kind: 'gesture'; who: string; name: string | null; stay?: boolean; wait?: boolean; /** Cut short after this many seconds. */ seconds?: number }
  /**
   * A scene: the picture is letterboxed, the player's keys do nothing, and the beats are played in turn. In its
   * beats `who` may be "player". Enter skips it: everybody is stood where their walks would have taken them. It
   * begins once the player is on foot.
   */
  | { kind: 'scene'; id: string; beats: Beat[] }
  /** In a scene: the camera cuts to a shot. With `wait` the scene waits out its `seconds`. */
  | ({ kind: 'shot'; wait?: boolean } & ShotSpec)
  /**
   * A question with (two) answers. The answer is kept under `id` (in the save too); each answer may have beats of
   * its own, played before the mission goes on.
   */
  | { kind: 'choice'; id: string; title?: string; options: { label: string; beats?: Beat[] }[] }
  /** Beats played only if a question was answered so (the `is`-th answer, from 0). */
  | { kind: 'when'; choice: string; is: number; beats: Beat[] }
  /** They get into a seat of one of the mission's cars (0 the driver's, the default), walking to its door first. */
  | { kind: 'board'; who: string; car: string; seat?: Seat }
  /** They get out of the car they are in. */
  | { kind: 'alight'; who: string }
  /** At the wheel, they drive to a spot along the lanes, through the traffic, and stop there. `speed` in m/s. */
  | { kind: 'drive'; who: string; to: Where; speed?: number; over?: boolean; /** Spots to drive straight to first, out of a yard no lane runs into. */ via?: Where[] }
  /**
   * Step 15.8. Follow one of the mission's people to where they are going (on foot, or at the wheel if they sit at
   * one) without being noticed: nearer than `near` metres they notice by and by, sooner in front of them and at once
   * very close; further than `far` for some seconds and they are lost.
   */
  | { kind: 'tail'; who: string; to: Where; text: string; via?: Where[]; speed?: number; hurry?: boolean; near?: number; far?: number; noticed: string; lost: string }
  /**
   * Chase the car one of the mission's people drives off in and stop it: knock it down to `stop` of its condition
   * (0.4), or hold it still. It fails when they get where they are going, or further than `far` for some seconds.
   */
  | { kind: 'chase'; who: string; to: Where; text: string; via?: Where[]; speed?: number; stop?: number; far?: number; escaped: string; lost: string }
  /** Run down one of the mission's people, who makes off on foot at `pace` m/s: caught within `reach` metres, on foot. */
  | { kind: 'catch'; who: string; to: Where; text: string; pace?: number; reach?: number; far?: number; escaped: string; lost: string }
  /** The police are after the player from now, at this level. */
  | { kind: 'heat'; level: number }
  /** Lose the police: done when no heat is left. */
  | { kind: 'loseHeat'; text: string }
  /**
   * Hold a place: men come at the player in waves (each from a spot, the next when the last is down), and it is done
   * when none is left standing. Going further than `radius` metres from it for some seconds fails with `left`.
   * `group` says whose men a wave is (step 16.2): left out, Rezo's.
   */
  | { kind: 'defend'; at: Where; text: string; radius?: number; waves: { count: number; from: Where; armed?: boolean; group?: Group }[]; left: string }
  /** From now one of the mission's friends must stay on his feet: when he is down the mission fails. Until `protectOff` or the end. */
  | { kind: 'protect'; who: string; fail: string }
  | { kind: 'protectOff'; who: string }
  /** One of the mission's people takes one of its props up in both hands (a chair), and walks and stands with it from now. */
  | { kind: 'carry'; who: string; prop: string }
  /**
   * One of the mission's props is put somewhere at once, out of whoever's hands it was in: at a spot, `up` metres
   * above the ground there (a van's floor), its front to `heading` degrees; with no `at` it is seen no more.
   */
  | { kind: 'set'; prop: string; at?: Where; up?: number; heading?: number }
  /** A gate is held open (pulled towards the player) or shut; null gives it back to itself. Only "yard" so far (yardGate.ts). */
  | { kind: 'gate'; id: string; open: boolean | null; /** Waits until it has swung. */ wait?: boolean }
  /** One of the mission's people is sat at once on one of its props (a chair). They stand again when they are put somewhere (`place`). */
  | { kind: 'sit'; who: string; prop: string }
  /**
   * A spoken clip is heard thin and quiet, as from somebody's earbuds, round and round, until a `leak` with null
   * stops it (`after` seconds from now, if given: in the middle of a line) or the mission's scene is over.
   */
  | { kind: 'leak'; voice: string | null; after?: number; /** How loud, 0 to 1 (0.3 left out). */ volume?: number; /** Heard once through, not round and round. */ once?: boolean }
  /** One of the mission's cars marked `later` is brought now, standing where its file says. */
  | { kind: 'bring'; car: string }
  /**
   * One of the mission's cars is at once somewhere else, with whoever sits in it, and goes on from there (a car that
   * drove out of the picture and is by now streets away: no driver gets a van round every corner of a yard).
   */
  | { kind: 'gone'; car: string; at: Where; heading?: number }
  /** From here a retry starts again: what the player has now is remembered and saved. `name` ends "Retry from …". */
  | { kind: 'checkpoint'; name: string };

/** A car the mission brings: which, where it waits (`heading` in degrees clockwise from north), and what is wrong with it. */
export interface CarSpec {
  /** What the mission's steps call it. */
  id: string;
  /** A car from a model file by its folder in public/vehicles ("taxi"), or a body number of the cars drawn in code. */
  model: string | number;
  /** One of CAR_PAINTS, for a car drawn in code. */
  paint?: string;
  at: Where;
  heading: number;
  /** It takes the place of the parked car standing at `at` (within 4 m), which is seen no more: for a place in a row of parked cars. */
  swap?: boolean;
  /** 1 (sound, the default) to 0. */
  condition?: number;
  /** Not there from the start: a `bring` step brings it. */
  later?: boolean;
  faults?: Partial<Faults>;
}

/**
 * A thing the mission brings (props.ts): what kind, and where it stands from the start (`heading` in degrees clockwise
 * from north, the way its front points) or who of the mission's people carries it. Gone when the mission is over.
 */
export interface PropSpec { id: string; kind: PropKind; at?: Where; heading?: number; by?: string }

/** Somebody the mission uses, by the name of their folder in public/characters. Where they start: at a spot, or sitting in one of its cars; neither: where they are. */
export interface PersonSpec { who: string; at?: Where; heading?: number; car?: string; seat?: Seat }

export interface Mission {
  /** Its name in the address (?mission=…) and in the save. */
  id: string;
  /** Its number in the story; 0 for a mission that is only a check. */
  number: number;
  title: string;
  giver: string;
  steps: Step[];
  /** Where the player is put when it starts from its beginning (`heading` in degrees clockwise from north), and the hour it then is. Left out: where they are. */
  begin?: { at: { x: number; y: number }; heading: number; hours?: number };
  /** The cars it brings, standing where they wait from the start. */
  cars?: CarSpec[];
  /** The people it uses. They go back to what they do when it is over. */
  people?: PersonSpec[];
  /** The things it brings. */
  props?: PropSpec[];
  /** The friends who come along and fight beside the player (step 15.8): "gizha", "lasha". On their feet again at every retry. */
  friends?: string[];
  /** Lari paid when it is passed. */
  pays?: number;
  /** What passing it opens for good (see LOCKS in index.ts), e.g. "tako". */
  opens?: string[];
  /** How it is offered (step 15.6). Without this it starts only when something starts it (?mission=…). */
  offer?: Offer;
}

/**
 * A job on offer: once the missions under `after` are passed, the giver sends `text` to the phone and a marker with
 * their `letter` stands at `at` (on the minimap too); walking into it starts the mission. Left unfinished, it is
 * offered again a little later, with `again` for a message if there is one.
 */
export interface Offer {
  /** Where the marker stands, its letter, and the message that tells of it. */
  at?: Where;
  letter?: string;
  text?: string;
  again?: string;
  /**
   * Offered by a phone call instead: the giver rings, and the mission begins when the call is over. `callAgain` is
   * the call when it comes back after being left.
   */
  call?: Line[];
  callAgain?: Line[];
  after?: string[];
  /** Not offered for now (it still starts by ?mission=…). */
  off?: boolean;
}

/** A car as a checkpoint remembers it: enough to stand it there again. Map metres; `z` is its height. */
export interface CarSnap { /** Which of the mission's cars it is, if one. */ id?: string; body: number; paint: number; plate: number; x: number; y: number; z: number; heading: number; condition: number; flat: boolean[] }

/** One of the mission's people as a checkpoint remembers them: standing at a spot (`heading` in radians), or sitting in one of its cars. */
export interface PersonSnap { x: number; y: number; heading: number; car?: string; seat?: Seat }

/** What the player had at a checkpoint (decided 8 Dec 2026: money, rounds, health and car; a retry gives them back, with no heat). */
export interface Snapshot {
  money: number;
  debt: number;
  weapon: { has: boolean; rounds: number; spare: number };
  health: number;
  hours: number;
  /** Where the player stood, map metres, `z` the height, `heading` in radians clockwise from north. */
  at: { x: number; y: number; z: number; heading: number };
  /** The car they were driving, if any. */
  car: CarSnap | null;
  /** The mission's cars that had been made by then, by id. */
  cars?: Record<string, CarSnap>;
  /** The mission's people, by name. */
  people?: Record<string, PersonSnap>;
}

/** The clock and the conditions in force at a checkpoint. */
export interface Rules { timer: { left: number; fail: string } | null; keeps: { car: string; above: number; fail: string }[]; protects?: { who: string; fail: string }[] }

/** A mission under way, as the save keeps it: Continue starts again from this checkpoint. */
export interface SavedMission { id: string; step: number; name: string; snap: Snapshot; rules?: Rules }

/** What a mission may do to the game. */
export interface Stage {
  words: Words;
  markers: Markers;
  money: Money;
  /** Where a `Where` is, map metres. */
  spot(at: Where): { x: number; y: number };
  player(): { x: number; y: number; driving: boolean };
  /** Things to do with E at a spot. */
  actions: Actions;
  /** The car the player is at the wheel of, or null. */
  driven(): Vehicle | null;
  cars: {
    /** Brings a mission's car, as its file says or as a checkpoint remembers it; one already there is put back so. It is made once its ground is loaded. */
    put(spec: CarSpec, as?: CarSnap): void;
    /** Told of the mission's cars as it starts (those kept for later are brought by name). */
    list(specs: CarSpec[]): void;
    /** Brings a car of the mission's that was kept for later (`later`). */
    bring(id: string): void;
    /** Puts one of the mission's cars somewhere else at once, facing `heading` degrees, with whoever sits in it. */
    move(id: string, at: { x: number; y: number }, heading: number): void;
    get(id: string): Vehicle | null;
    /** Where it stands, or will. */
    spot(id: string): { x: number; y: number };
    /** The mission is over: its cars are ordinary cars from now on. */
    clear(): void;
  };
  snapshot(): Snapshot;
  people: {
    /** Takes somebody for the mission and puts them where its file says, or where a checkpoint remembers them. */
    put(spec: PersonSpec, as?: PersonSnap): void;
    /** The actor, once loaded. */
    get(who: string): Actor | null;
    /** The mission is over: they go back to what they do. */
    clear(): void;
  };
  props: {
    /** Brings one of the mission's props as its file says: standing at its spot, or in somebody's hands. */
    put(spec: PropSpec): void;
    /** Somebody takes it up. False while they or it are not there yet. */
    carry(who: string, prop: string): boolean;
    /** Out of anybody's hands and stood at a spot (`heading` in degrees), or with no spot seen no more. */
    set(prop: string, at?: { x: number; y: number }, up?: number, heading?: number): void;
    /** Somebody is sat on it. False while they or it are not there yet. */
    sit(who: string, prop: string): boolean;
    /** The mission is over: its props are gone. */
    clear(): void;
  };
  /** A spoken clip as from somebody's earbuds, round and round; null stops it. */
  leak(voice: string | null, volume?: number, once?: boolean): void;
  /** Holds a gate open or shut (null: it minds itself again); the answer is whether it has swung there. */
  gate(id: string, open: boolean | null): boolean;
  /** Puts the player back as a snapshot has them, with no heat. */
  restore(s: Snapshot): void;
  /** Ids of the missions passed. */
  passed(): string[];
  /** A mission is passed: kept in the save, and the game is saved where the player stands. */
  record(id: string, title: string): void;
  /** The mission under way and its last checkpoint, for the save; null when none is. */
  hold(m: SavedMission | null): void;
  toast(text: string): void;
  /** The scene in play: bars, camera, skipping. */
  scenes: Scenes;
  /** Sets what the player owes. */
  owe(debt: number, why: string): void;
  /** The player as one of a scene's people. */
  hero: Performer;
  /** The mission has failed, and why (a step that can be lost says so itself). */
  fail(why: string): void;
  heat: { level(): number; set(level: number): void };
  /** Step 15.8: the fighting a mission brings. */
  fights: {
    /** Brings a friend to the player's side, on his feet and whole. */
    friend(who: string): void;
    /** Is that friend down? */
    down(who: string): boolean;
    /** Men who come at the player from a spot, dressed as their group (left out: Rezo's men). False when they could not be made yet. */
    foes(count: number, from: { x: number; y: number }, armed: boolean, group?: Group): boolean;
    /** How many of the mission's men are still on their feet. */
    standing(): number;
    /** A retry: the mission's men are taken away. */
    clear(): void;
    /** The mission is over: its men and friends are nobody's concern from now. */
    over(): void;
  };
  /** Keeps the answer to a question (from 0); `answered` gives it back, undefined when it was never asked. */
  answer(id: string, n: number): void;
  answered(id: string): number | undefined;
}

/** One step being played. With no `update` it is over at once. */
export interface StepRun {
  /** Each frame; true when the step is done. */
  update?(dt: number): boolean;
  /** Called when the step is done, and when the mission stops in the middle of it. */
  end?(): void;
}
