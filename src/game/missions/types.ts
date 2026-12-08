// Step 15.1: missions as data. A mission is one file (see testWalk.ts) that
// lists what happens in order: lines spoken, messages on the phone, places to
// go, checkpoints. The runner (runner.ts) plays the list; the game hands it a
// `Stage`, which is everything a mission may do to the game.
import type { Markers } from '../markers.ts';
import type { Money } from '../money.ts';
import type { Line, Words } from '../words.ts';

/** A spot: a place of the story by its id (spots.ts), or map metres (x east, y north). */
export type Where = string | { x: number; y: number };

export type Step =
  /** Lines as subtitles. The mission waits for them, unless they are spoken `over` what comes next. */
  | { kind: 'say'; lines: Line[]; over?: boolean }
  /** A message on the phone; the mission goes on at once, or after `wait` seconds. */
  | { kind: 'message'; from: string; text: string; wait?: number }
  /** A marked place to reach, with the line that says so. `by`: on foot, at the wheel, or either (the default). */
  | { kind: 'goto'; at: Where; text: string; reach?: number; by?: 'foot' | 'car'; letter?: string }
  | { kind: 'wait'; seconds: number }
  /** From here a retry starts again: what the player has now is remembered and saved. `name` ends "Retry from …". */
  | { kind: 'checkpoint'; name: string };

export interface Mission {
  /** Its name in the address (?mission=…) and in the save. */
  id: string;
  /** Its number in the story; 0 for a mission that is only a check. */
  number: number;
  title: string;
  giver: string;
  steps: Step[];
  /** Lari paid when it is passed. */
  pays?: number;
  /** What passing it opens for good (see LOCKS in index.ts), e.g. "tako". */
  opens?: string[];
}

/** A car as a checkpoint remembers it: enough to stand it there again. Map metres; `z` is its height. */
export interface CarSnap { body: number; paint: number; plate: number; x: number; y: number; z: number; heading: number; condition: number; flat: boolean[] }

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
}

/** A mission under way, as the save keeps it: Continue starts again from this checkpoint. */
export interface SavedMission { id: string; step: number; name: string; snap: Snapshot }

/** What a mission may do to the game. */
export interface Stage {
  words: Words;
  markers: Markers;
  money: Money;
  /** Where a `Where` is, map metres. */
  spot(at: Where): { x: number; y: number };
  player(): { x: number; y: number; driving: boolean };
  snapshot(): Snapshot;
  /** Puts the player back as a snapshot has them, with no heat. */
  restore(s: Snapshot): void;
  /** Ids of the missions passed. */
  passed(): string[];
  /** A mission is passed: kept in the save, and the game is saved where the player stands. */
  record(id: string, title: string): void;
  /** The mission under way and its last checkpoint, for the save; null when none is. */
  hold(m: SavedMission | null): void;
  toast(text: string): void;
}

/** One step being played. With no `update` it is over at once. */
export interface StepRun {
  /** Each frame; true when the step is done. */
  update?(dt: number): boolean;
  /** Called when the step is done, and when the mission stops in the middle of it. */
  end?(): void;
}
