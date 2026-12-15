// What the game keeps in the browser between visits: money, the debt, the time
// of day, the working day and where the taxi stands. It is written whenever any of them changes.

import type { DayState } from './day.ts';

const KEY = 'taxi.save';
const VERSION = 1;

export interface SaveData {
  version: number;
  /** When it was last written (ISO time). */
  savedAt: string;
  money: number;
  debt: number;
  /** Time of day, hours. */
  hours: number;
  /** Where Continue puts the taxi, map metres, and what the place is called. */
  at: { x: number; y: number; heading: number; name: string };
  /** Step S1.1: which working day it is and how much of it is left (a save from before has none: day 1 begins). */
  day?: DayState;
  /** Step S1.4: how full the taxi's battery is, 0 to 1 (a save from before has none: full). */
  battery?: number;
  /** Step S1.5: the taxi's condition, 0 to 1, and which tyres are flat (a save from before has neither: a sound car). */
  condition?: number;
  flat?: boolean[];
}

/** Step S1.3: what the driver has in their pocket on the first day, lari: a day of the lease and a charge, not more. */
export const START_MONEY = 50;

/** What a new game starts with: a little money and no debt. */
export function newGame(at: SaveData['at'], hours: number): SaveData {
  return { version: VERSION, savedAt: new Date().toISOString(), money: START_MONEY, debt: 0, hours, at };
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
