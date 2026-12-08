// A mission that is only a check of step 15.5: a short scene at Tako's garage, with a question.
// ?mission=test-scene starts it; stand near her garage (?x=-2735&y=1625).
import type { Mission } from './types.ts';

export const testScene: Mission = {
  id: 'test-scene',
  number: 0,
  title: 'Test: A Word with Tako',
  giver: 'nobody',
  people: [{ who: 'tako' }],
  steps: [
    { kind: 'goto', at: { x: -2729, y: 1630 }, text: 'Go to Tako', reach: 4, by: 'foot' },
    { kind: 'checkpoint', name: 'the garage' },
    {
      kind: 'scene',
      id: 'a-word-with-tako',
      beats: [
        // Wide, from the side, drifting in while the player walks up to her.
        { kind: 'shot', look: 'tako', front: 3.5, side: 6, up: 1.7, height: 1.2, to: { front: 2.5, side: 4.5 }, seconds: 4 },
        { kind: 'face', who: 'tako', to: 'player' },
        { kind: 'walk', who: 'player', to: { x: -2728, y: 1634.4 } },
        { kind: 'face', who: 'player', to: { who: 'tako' } },
        // On her, past the player's shoulder.
        { kind: 'shot', look: 'tako', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'tako', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: 'Tako', text: 'You again. The answer is no. What is the question?' }] },
        // On the player, past hers.
        { kind: 'shot', look: 'player', about: 'tako', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'gesture', who: 'tako', name: 'arms-folded' },
        { kind: 'gesture', who: 'player', name: 'talk-with-hands-open' },
        { kind: 'say', lines: [{ speaker: 'Sandro', text: 'I need a car that has never been to Poti.' }] },
        { kind: 'gesture', who: 'player', name: null },
        { kind: 'shot', look: 'tako', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'tako', name: 'shake', wait: true },
        { kind: 'say', lines: [{ speaker: 'Tako', text: 'Every car has been to Poti. Do you want it or not?' }] },
        {
          kind: 'choice',
          id: 'test-scene.car',
          options: [
            { label: 'Take it', beats: [
              { kind: 'gesture', who: 'player', name: 'nod' },
              { kind: 'gesture', who: 'tako', name: 'hand-over-object' },
              { kind: 'say', lines: [{ speaker: 'Tako', text: 'One lady owner. Do not ask about the lady.' }] },
            ] },
            { label: 'Leave it', beats: [
              { kind: 'gesture', who: 'player', name: 'shake' },
              { kind: 'gesture', who: 'tako', name: 'shrug' },
              { kind: 'say', lines: [{ speaker: 'Tako', text: 'Then walk. Walking has also been to Poti.' }] },
            ] },
          ],
        },
        { kind: 'gesture', who: 'tako', name: null },
      ],
    },
    { kind: 'when', choice: 'test-scene.car', is: 0, beats: [{ kind: 'message', from: 'Tako', text: 'The keys are under the seaweed.' }] },
    { kind: 'wait', seconds: 1 },
  ],
  pays: 5,
};
