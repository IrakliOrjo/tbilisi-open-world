// Calls that are not part of any mission (step 15.6): Sandro's mother, mostly. Each is had once, after
// `wait` seconds of quiet play (no mission, no police, on your feet or at the wheel) from the moment the
// mission under `after` is passed, or from the start of the game when there is none.
import type { Line } from '../words.ts';

export interface Call { id: string; from: string; after?: string; wait: number; lines: Line[] }

const DEDA = 'Deda';

export const CALLS: Call[] = [
  {
    id: 'deda-eaten', from: DEDA, wait: 240,
    lines: [
      { speaker: DEDA, text: 'Sandro. Have you eaten?' },
      { speaker: 'Sandro', text: 'Yes.' },
      { speaker: DEDA, text: 'What did you eat?' },
      { speaker: 'Sandro', text: 'Food.' },
      { speaker: DEDA, text: 'That is not an answer. And do not get into a car with Gizha.' },
    ],
  },
  {
    id: 'deda-jacket', from: DEDA, after: 'poti-special', wait: 200,
    lines: [
      { speaker: DEDA, text: 'Tsitso saw you from her balcony. Without a jacket.' },
      { speaker: 'Sandro', text: 'It is twenty degrees.' },
      { speaker: DEDA, text: 'In the sun. You were in the shade. She says so.' },
    ],
  },
];
