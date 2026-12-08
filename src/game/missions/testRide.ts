// A mission that is only a check of step 15.3: Tako walks to a car, gets in,
// drives it through the traffic round the corner, gets out and walks back.
// ?mission=test-ride starts it; stand by her garage (?x=-2735&y=1632).
import type { Mission } from './types.ts';

export const testRide: Mission = {
  id: 'test-ride',
  number: 0,
  title: 'Test: Tako Goes for Bread',
  giver: 'nobody',
  people: [{ who: 'tako' }],
  cars: [{ id: 'cab', model: 'taxi', at: { x: -2718, y: 1640 }, heading: 90 }],
  steps: [
    { kind: 'face', who: 'tako', to: 'player' },
    { kind: 'say', lines: [{ speaker: 'Tako', text: 'Watch the garage. I am going for bread. Touch nothing.' }] },
    { kind: 'board', who: 'tako', car: 'cab' },
    { kind: 'checkpoint', name: 'her leaving' },
    // (Out of her yard by the lane on its east side: the nearest street is behind the building.)
    { kind: 'drive', who: 'tako', to: { x: -2843, y: 1714 }, via: [{ x: -2708, y: 1644 }, { x: -2707, y: 1657 }] },
    { kind: 'alight', who: 'tako' },
    { kind: 'walk', who: 'tako', to: { x: -2728, y: 1636.4 }, hurry: true },
    { kind: 'face', who: 'tako', to: 'player' },
    { kind: 'say', lines: [{ speaker: 'Tako', text: 'They had no bread. You touched something.' }] },
  ],
};
