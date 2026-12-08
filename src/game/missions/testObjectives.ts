// Six missions that are only checks of step 15.8, one for each of the second set of objectives. All begin by
// Tako's garage (?x=-2735&y=1632): ?mission=test-tail, test-chase, test-catch, test-heat, test-defend, test-protect.
import type { Mission } from './types.ts';

const T = 'Tako';
/** Round the corner from her yard, on Abashidze; the way out of the yard for a car. */
const CORNER = { x: -2843, y: 1714 }, OUT = [{ x: -2708, y: 1644 }, { x: -2707, y: 1657 }];
/** Where men come into the yard from: its mouth on the east side, and its west end. (They walk straight at the player: a spot with a wall between is no use.) */
const MOUTH = { x: -2707, y: 1644 }, WEST = { x: -2752, y: 1640 };
const GARAGE = { x: -2728, y: 1636.4 };

export const testTail: Mission = {
  id: 'test-tail',
  number: 0,
  title: 'Test: Where Tako Goes',
  giver: 'nobody',
  people: [{ who: 'tako' }],
  steps: [
    { kind: 'say', lines: [{ speaker: T, text: 'I am going out. Do not follow me.' }] },
    { kind: 'checkpoint', name: 'her leaving' },
    { kind: 'tail', who: 'tako', to: CORNER, text: 'Follow Tako without being noticed', noticed: 'She saw you.', lost: 'You lost her.' },
    { kind: 'say', lines: [{ speaker: 'Sandro', text: 'The bakery. She walked all this way for the bakery.' }] },
  ],
};

export const testChase: Mission = {
  id: 'test-chase',
  number: 0,
  title: 'Test: Stop That Taxi',
  giver: 'nobody',
  cars: [
    { id: 'cab', model: 'taxi', at: { x: -2718, y: 1640 }, heading: 90 },
    { id: 'mine', model: 'bmw', at: { x: -2738, y: 1630 }, heading: 90 },
  ],
  people: [{ who: 'tako', car: 'cab', seat: 0 }],
  steps: [
    { kind: 'enter', car: 'mine', text: 'Get into the car' },
    { kind: 'checkpoint', name: 'the wheel' },
    { kind: 'chase', who: 'tako', to: { x: -3468, y: 1922 }, via: OUT, text: 'Stop the taxi', escaped: 'The taxi got away.', lost: 'You lost the taxi.' },
    { kind: 'say', lines: [{ speaker: T, text: 'It was a test drive. You owe me a bumper.' }] },
  ],
};

export const testCatch: Mission = {
  id: 'test-catch',
  number: 0,
  title: 'Test: Tako Runs',
  giver: 'nobody',
  people: [{ who: 'tako' }],
  steps: [
    { kind: 'say', lines: [{ speaker: T, text: 'You cannot catch me. Nobody can.' }] },
    { kind: 'checkpoint', name: 'her start' },
    { kind: 'catch', who: 'tako', to: CORNER, text: 'Catch Tako', escaped: 'She got to the corner first.', lost: 'She is gone.' },
    { kind: 'say', lines: [{ speaker: T, text: 'I let you.' }] },
  ],
};

export const testHeat: Mission = {
  id: 'test-heat',
  number: 0,
  title: 'Test: Somebody Called Them',
  giver: 'nobody',
  steps: [
    { kind: 'checkpoint', name: 'the yard' },
    { kind: 'heat', level: 2 },
    { kind: 'loseHeat', text: 'Lose the police' },
    { kind: 'say', lines: [{ speaker: 'Sandro', text: 'Quiet again.' }] },
  ],
};

export const testDefend: Mission = {
  id: 'test-defend',
  number: 0,
  title: 'Test: Hold the Yard',
  giver: 'nobody',
  steps: [
    { kind: 'checkpoint', name: 'the yard' },
    { kind: 'defend', at: GARAGE, text: 'Hold the yard', left: 'You left the yard to them.', waves: [{ count: 2, from: MOUTH }, { count: 2, from: WEST }] },
    { kind: 'say', lines: [{ speaker: 'Sandro', text: 'Anybody else?' }] },
  ],
};

export const testProtect: Mission = {
  id: 'test-protect',
  number: 0,
  title: 'Test: Look After Gizha',
  giver: 'nobody',
  friends: ['gizha'],
  steps: [
    { kind: 'protect', who: 'gizha', fail: 'Gizha is down.' },
    { kind: 'checkpoint', name: 'the yard' },
    { kind: 'defend', at: GARAGE, text: 'Keep Gizha on his feet', left: 'You left Gizha to them.', waves: [{ count: 3, from: MOUTH }] },
    { kind: 'protectOff', who: 'gizha' },
    { kind: 'say', lines: [{ speaker: 'Gizha', text: 'I had them.' }] },
  ],
};
