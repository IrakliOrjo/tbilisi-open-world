// A mission that is only a check of the runner (step 15.1): two places to
// reach with a checkpoint between them. ?mission=test-walk starts it.
import type { Mission } from './types.ts';

export const testWalk: Mission = {
  id: 'test-walk',
  number: 0,
  title: 'Test: Bench, Then Garage',
  giver: 'nobody',
  pays: 10,
  steps: [
    { kind: 'message', from: 'Gizha', text: 'Go and sit with Temo dzia for a minute. Then Tako wants to see you. I am not your secretary.' },
    { kind: 'say', over: true, lines: [{ speaker: 'Sandro', text: 'He is exactly my secretary.' }] },
    { kind: 'goto', at: 'courtyard', text: 'Go to the bench in the courtyard', letter: 'H' },
    { kind: 'checkpoint', name: 'the bench' },
    { kind: 'say', lines: [{ speaker: 'Temo', text: 'You sat. Good. Now go, she does not like to wait.' }] },
    { kind: 'goto', at: 'tako', text: "Go to Tako's garage", reach: 6, letter: 'T' },
  ],
};
