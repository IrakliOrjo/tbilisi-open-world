// A mission that is only a check of the objectives of step 15.2: a car with
// faults to get into, a clock, a condition to keep, a delivery and a handover.
// ?mission=test-drive starts it; stand in the courtyard (?x=-2940&y=1640).
import type { Mission } from './types.ts';

export const testDrive: Mission = {
  id: 'test-drive',
  number: 0,
  title: 'Test: One Careful Owner',
  giver: 'nobody',
  pays: 25,
  cars: [
    { id: 'wreck', model: 0, paint: 'beige', at: { x: -2946, y: 1650 }, heading: 180, condition: 0.85, faults: { pull: -0.018, brakes: 0.45, wipers: true } },
  ],
  steps: [
    { kind: 'message', from: 'Tako', text: 'Beige saloon in your yard. Bring it to me above 60%. You have three minutes, I have a buyer.' },
    { kind: 'enter', car: 'wreck', text: 'Get into the beige saloon' },
    { kind: 'timer', seconds: 180, fail: 'The buyer left.' },
    { kind: 'keep', car: 'wreck', above: 0.6, fail: 'The car is below 60%. Tako will not take it.' },
    { kind: 'checkpoint', name: 'the wheel' },
    { kind: 'deliver', car: 'wreck', at: 'tako', text: "Drive it to Tako's garage, above 60%", reach: 6 },
    { kind: 'timerOff' },
    { kind: 'keepOff', car: 'wreck' },
    { kind: 'hand', at: { x: -2728, y: 1634 }, text: 'Give Tako the keys', label: 'hand over the keys' },
  ],
};
