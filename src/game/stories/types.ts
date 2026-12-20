// Step T8.2: a story is a short conversation a passenger has with the driver during a ride. Stories are data: one
// file each, written (in Georgian) without touching the code that plays them (talk.ts).

/** One step of a story. */
export type Beat =
  /** The passenger says something (step S5.3: or, with `by`, whoever rides with them). */
  | { say: string; voice?: string; by?: 'other' }
  /** The driver says something (nobody chooses it). */
  | { you: string; voice?: string }
  /**
   * The passenger asks, and the driver may answer with a number key. Each answer has the words the driver says, how
   * the passenger takes it (`mood`: 1 pleased, -1 put out; left out, neither), and what follows. With no answer in
   * time, `silent` follows (or nothing).
   */
  | { ask: string; voice?: string; by?: 'other'; replies: Reply[]; silent?: Beat[]; silentFact?: string }
  /**
   * What follows depends on what the driver answered before, in this story or in an earlier one with the same
   * passenger: `when` names a fact as '<story>.<fact>' (a reply's `fact`, or a question's `silentFact`).
   */
  | { when: string; then: Beat[]; else?: Beat[] };

export interface Reply {
  text: string;
  /** The recording of a line, as npm run voice names it ('<story>/<scene>-<n>'); the same on any line above. */
  voice?: string;
  mood?: number;
  /** Remembered when this is the answer given, for later lines and later rides (a short word: 'single'). */
  fact?: string;
  then?: Beat[];
}

export interface Story {
  id: string;
  /** For the list of stories only (English). */
  title: string;
  /** The people of the street who can tell it (folders of public/characters). */
  who: string[];
  /**
   * Told only by a passenger the app calls by this first name: as the app writes it, and in Georgian. (Asked for
   * by ?story=, the passenger is given it.)
   */
  name?: [string, string];
  /**
   * A later ride with the same passenger: the story (its id) they must have told this driver first. They are then
   * a regular, who asks for this driver by the app once `gap` other rides have been paid since (2 when left out).
   */
  after?: string;
  gap?: number;
  /**
   * Step S5.1: the later ride is not with whoever told the story before but with somebody they sent: who that is on
   * the app (one of the people of the street, a name, a rating), and what the request says of them.
   */
  as?: { id: string; name: string; ka: string; rating: number; rides: number; note?: string };
  /**
   * Somebody who rides along for this story: one of the people of the street, waiting at the kerb beside the
   * passenger. The lines marked `by: 'other'` are theirs. They are called by the first name they had when they told
   * the story `teller` (if it was told to this driver), or else `ka`. The story is told only if they came.
   */
  with?: { id: string; teller?: string; ka: string };
  beats: Beat[];
  /** Said on arriving when the story was told to its end, and when the ride ended before it was. */
  end?: string;
  cut?: string;
  endVoice?: string;
  cutVoice?: string;
  /** Who says `end` and `cut`: the passenger, or (`other`) whoever rides along; and what is said after `end`, line by line. */
  endBy?: 'other';
  cutBy?: 'other';
  endMore?: { say: string; voice?: string; by?: 'other' }[];
}
