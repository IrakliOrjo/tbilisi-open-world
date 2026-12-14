// Step T8.2: a story is a short conversation a passenger has with the driver during a ride. Stories are data: one
// file each, written (in Georgian) without touching the code that plays them (talk.ts).

/** One step of a story. */
export type Beat =
  /** The passenger says something. */
  | { say: string; voice?: string }
  /** The driver says something (nobody chooses it). */
  | { you: string; voice?: string }
  /**
   * The passenger asks, and the driver may answer with a number key. Each answer has the words the driver says, how
   * the passenger takes it (`mood`: 1 pleased, -1 put out; left out, neither), and what follows. With no answer in
   * time, `silent` follows (or nothing).
   */
  | { ask: string; voice?: string; replies: Reply[]; silent?: Beat[] };

export interface Reply {
  text: string;
  /** The recording of a line, as npm run voice names it ('<story>/<scene>-<n>'); the same on any line above. */
  voice?: string;
  mood?: number;
  then?: Beat[];
}

export interface Story {
  id: string;
  /** For the list of stories only (English). */
  title: string;
  /** The people of the street who can tell it (folders of public/characters). */
  who: string[];
  beats: Beat[];
  /** Said on arriving when the story was told to its end, and when the ride ended before it was. */
  end?: string;
  cut?: string;
  endVoice?: string;
  cutVoice?: string;
}
