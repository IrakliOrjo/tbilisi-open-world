// A mission that is only a check of the runner (step 15.1): two places to
// reach with a checkpoint between them. ?mission=test-walk starts it.
import type { Mission } from './types.ts';

export const testWalk: Mission = {
  id: 'test-walk',
  number: 0,
  title: 'Test: Bench, Then Garage',
  giver: 'Gizha',
  pays: 10,
  // (Offered only with ?test=offers: a marker 14 m from the bench.)
  offer: { at: { x: -2946, y: 1642 }, letter: 'G', text: 'Come to the yard. I have a small job. Very small.', again: 'The job is still here. It did not get bigger.' },
  steps: [
    { kind: 'message', from: 'Gizha', text: 'Go and sit with Temo dzia for a minute. Then Tako wants to see you. I am not your secretary.' },
    { kind: 'say', over: true, lines: [{ speaker: 'Sandro', text: 'He is exactly my secretary.' }] },
    { kind: 'goto', at: 'courtyard', text: 'Go to the bench in the courtyard', letter: 'H' },
    { kind: 'checkpoint', name: 'the bench' },
    { kind: 'say', lines: [{ speaker: 'Temo', text: 'You sat. Good. Now go, she does not like to wait.' }] },
    { kind: 'goto', at: 'tako', text: "Go to Tako's garage", reach: 6, letter: 'T' },
  ],
};
