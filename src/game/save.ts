// Step 10.2: what the game keeps in the browser between visits. Money, the
// debt, missions done, fronts owned, the weapon and the time of day are kept
// whenever they change; the place to continue from is the last place the game
// was saved by sitting on the courtyard bench or finishing a mission.

import type { SavedMission } from './missions/types.ts';

const KEY = 'birzha.save';
const VERSION = 1;

export interface SaveData {
  version: number;
  /** When it was last written (ISO time). */
  savedAt: string;
  money: number;
  debt: number;
  /** Ids of the missions passed, in the order they were passed. */
  missions: string[];
  /** Jobs the phone has told the player of, and calls already had (step 15.6): ids. */
  offered?: string[];
  calls?: string[];
  /** Answers given in scenes (step 15.5), by the question's id: the number of the answer, from 0. */
  choices?: Record<string, number>;
  /** Ids of the businesses the player owns. */
  fronts: string[];
  weapon: { has: boolean; rounds: number; spare: number };
  /** Time of day, hours. */
  hours: number;
  /** Where Continue puts the player, map metres, and what the place is called. */
  at: { x: number; y: number; heading: number; name: string };
  /** A mission under way, at its last checkpoint (step 15.1): Continue goes on from there. */
  mission?: SavedMission | null;
}

/** What a new game starts with (decided 7 Dec 2026): 200 ₾, no debt, the pistol with three spare magazines. */
export function newGame(at: SaveData['at'], hours: number): SaveData {
  return { version: VERSION, savedAt: new Date().toISOString(), money: 200, debt: 0, missions: [], fronts: [], weapon: { has: true, rounds: 12, spare: 36 }, hours, at };
}

export function readSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    if (d.version !== VERSION || typeof d.money !== 'number' || !d.at) return null;
    return d;
  } catch {
    return null;
  }
}

export function writeSave(d: SaveData): void {
  d.savedAt = new Date().toISOString();
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch (e) {
    console.warn('Could not save the game', e);
  }
}

export function clearSave(): void {
  localStorage.removeItem(KEY);
}
