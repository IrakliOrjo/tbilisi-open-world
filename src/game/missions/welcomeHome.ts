// Mission 1, "Welcome Home": the opening of the chairs story (12 Dec 2026). Sandro stands at the bus stop by the
// university with one bag's worth of a year abroad. Gizha waits by his car on the far side of the avenue; Sandro
// crosses, Gizha hands him the keys ("you drive, I have no nerves left") and gets in beside him. Drive home to the
// yard off Abashidze; his mother rings on the way: she is changing the furniture and selling the old chairs, and his
// grandmother sits in the yard on the last of them. In the yard a mover's van stands with its back doors open, and
// at the gate Bondo the mover comes out with a chair in his arms: Sandro holds the gate for him. Then Tsitso.
// It pays nothing. Still to come (not built): the grandmother on the last chair, and the bench.
//
// The words are drafts for the user to change. The opening is the user's own (10 Dec): the stop, the crossing, the
// keys, and Gizha's line as he gives them. The debt, Bondo the collector and Lasha's message went with the old story.
import { CHAIR_SPACE } from '../spots.ts';
import { YARD_GATE } from '../yardGate.ts';
import { BODY_OLD } from '../trafficSim.ts';
import type { Mission } from './types.ts';

const S = 'სანდრო', G = 'გიჟა', N = 'ნანა', C = 'ციცო დეიდა', B = 'ბონდო';

/** The stop on the university's side of Chavchavadze, and the zebra over the avenue: its north end, its island, its south end. */
const STOP = { x: -1919, y: 1784.6 };
const ZEBRA = [{ x: -1921.9, y: 1781.4 }, { x: -1927.8, y: 1761.2 }, { x: -1924.5, y: 1751 }];
/** Gizha's car, in the row parked on the south side and pointing east (the way home: no left turn for kilometres the other way). */
const CAR = { x: -1904.3, y: 1748.8 }, CAR_HEADING = 106;
/** Where Gizha waits beside it, and where Sandro comes to, round the plane tree that stands on the way (between a lamp post and the next tree). */
const GIZHA_WAITS = { x: -1904.4, y: 1746.7 }, ROUND_THE_TREE = { x: -1913, y: 1746.6 }, BY_THE_CAR = { x: -1905.8, y: 1747.1 };
/** Where the camera stands to watch him cross: on the island, then on the kerb he is coming to. */
const ISLAND = { x: -1925.2, y: 1762.6 }, KERB = { x: -1919.5, y: 1746.4 };

/** The yard. Sandro gets out on the far side of the car and comes round behind it. */
const BEHIND_THE_CAR = { x: -2980.2, y: 1632 };
/** A point `east` metres into the yard from the gate's middle (west of it: negative) and `north` metres along the fence. */
const gate = (east: number, north: number): { x: number; y: number } => {
  const m = YARD_GATE.middle, h = YARD_GATE.hinge, l = YARD_GATE.latch, d = Math.hypot(h.x - l.x, h.y - l.y), nx = (h.x - l.x) / d, ny = (h.y - l.y) / d;
  return { x: m.x + ny * east + nx * north, y: m.y - nx * east + ny * north };
};
/** Where Sandro stands to hold the gate (it is pulled open to his side, hinged to the north): beyond the leaf's end. */
const HOLDS_THE_GATE = gate(-1.75, 1.15), CAMERA_BY_THE_GATE = gate(-4.5, -1.2);
/** Bondo: from up the yard with a chair, to the gate, through it, and round to the back of his van. */
const BONDO_FROM = { x: -2961, y: 1641 }, BONDO_AT_GATE = gate(1.3, 0), BONDO_THROUGH = gate(-1.6, -0.35);
/** The van stands on the yard's road, nose to the east; `VAN_BACK` is where one stands to load it, and the chair goes on its floor. */
const VAN = { x: -2967.8, y: 1625.8 }, VAN_HEADING = 90, VAN_ROUND = { x: -2972.6, y: 1628.3 }, VAN_BACK = { x: -2971.7, y: 1625.8 }, VAN_FLOOR = { x: -2969.6, y: 1625.9 };
/** Tsitso stands inside the gate (her balcony is not built); Sandro comes through to her, and Gizha after him. */
const TSITSO = gate(4.2, -1.3), IN_THE_YARD = gate(1.0, -0.2), TO_TSITSO = gate(2.6, -0.75), GIZHA_BEHIND = gate(-3.3, 1.9), GIZHA_AT_THE_GATE = gate(-1.1, 0), GIZHA_IN_THE_YARD = gate(1.7, 0.9);

export const welcomeHome: Mission = {
  id: 'welcome-home',
  number: 1,
  title: 'შინ მოსვლა',
  giver: 'nobody',
  begin: { at: STOP, heading: 190, hours: 15 },
  // (The boxy old saloon drawn in code, until he has a model of his own.)
  cars: [{ id: 'gizha-car', model: BODY_OLD, paint: 'beige', at: CAR, heading: CAR_HEADING, swap: true, condition: 0.9 }],
  people: [
    { who: 'gizha', at: GIZHA_WAITS, heading: 345 },
    { who: 'tsitso', at: TSITSO, heading: 280 },
    { who: 'bondo', at: BONDO_FROM, heading: 230 },
  ],
  props: [
    { id: 'van', kind: 'mover-van', at: VAN, heading: VAN_HEADING },
    { id: 'chair', kind: 'dining-chair', by: 'bondo' },
  ],
  steps: [
    {
      kind: 'scene',
      id: 'welcome-home.stop',
      beats: [
        // Sandro at the stop; then Gizha, across the avenue, waving.
        { kind: 'shot', look: 'player', front: 4.5, side: 1.6, up: 1.5, to: { front: 3.2, side: 1.2 }, seconds: 3, wait: true },
        { kind: 'shot', look: 'gizha', front: 4, side: -1.5, up: 1.5, height: 1.3 },
        // (One wave: the clip waves four times and would go round again.)
        { kind: 'gesture', who: 'gizha', name: 'wave-one-hand', seconds: 1.3, wait: true },
        { kind: 'wait', seconds: 0.8 },
        // Over the zebra, watched from the kerb he is coming to.
        { kind: 'shot', look: 'player', about: ISLAND, front: 0, side: 0, up: 1.5, height: 1.2, fov: 32 },
        { kind: 'walk', who: 'player', to: ZEBRA[0] },
        { kind: 'walk', who: 'player', to: ZEBRA[1], hurry: true },
        { kind: 'shot', look: 'player', about: KERB, front: 0, side: 0, up: 1.6, height: 1.2, fov: 34 },
        { kind: 'walk', who: 'player', to: ZEBRA[2], hurry: true },
        { kind: 'face', who: 'gizha', to: 'player' },
        { kind: 'walk', who: 'player', to: ROUND_THE_TREE },
        { kind: 'walk', who: 'player', to: BY_THE_CAR },
        { kind: 'face', who: 'player', to: { who: 'gizha' } },
        // On Gizha, past Sandro.
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'gizha', name: 'talk-with-hands-open' },
        { kind: 'say', lines: [{ speaker: G, text: 'აბა, გაწურე ევროპა?', voice: 'welcome-home/stop-1' }] },
        { kind: 'gesture', who: 'gizha', name: null },
        { kind: 'shot', look: 'player', about: 'gizha', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'ევროპამ გამწურა.', voice: 'welcome-home/stop-2' }] },
        // The keys.
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'gizha', name: 'hand-over-object' },
        { kind: 'say', lines: [{ speaker: G, text: 'შენ დაჯექი, მე ნერვები აღარ მაქვს.', voice: 'welcome-home/stop-3' }] },
        { kind: 'gesture', who: 'player', name: 'take-offered-object', wait: true },
        { kind: 'gesture', who: 'gizha', name: null },
        { kind: 'face', who: 'gizha', to: null },
        { kind: 'board', who: 'gizha', car: 'gizha-car', seat: 1 },
      ],
    },
    { kind: 'enter', car: 'gizha-car', text: 'დაჯექი გიჟას მანქანის საჭესთან' },
    { kind: 'keep', car: 'gizha-car', above: 0.2, fail: 'მანქანა აღარ არის. გიჟას ნერვებიც.' },
    { kind: 'checkpoint', name: 'the wheel' },
    // On the road.
    { kind: 'say', after: 9, lines: [
      { speaker: G, text: 'მართლა რას აკეთებდი იქ?', voice: 'welcome-home/road-1' },
      { speaker: S, text: 'საწყობი. ყუთები. ერთი ყუთი აქედან იქით, მეორე იქიდან აქეთ.', voice: 'welcome-home/road-2' },
      { speaker: G, text: 'და ამაში ფულს იხდიან?', voice: 'welcome-home/road-3' },
      { speaker: S, text: 'იხდიან. მერე ბინის ქირაში უკან მიაქვთ.', voice: 'welcome-home/road-4' },
      { speaker: G, text: 'ანუ ყუთი შენ იყავი.', voice: 'welcome-home/road-5' },
    ] },
    // Halfway, his mother.
    { kind: 'call', from: N, after: 60, lines: [
      { speaker: N, text: 'სანდრო, ჩამოხვედი?', voice: 'welcome-home/call-1' },
      { speaker: S, text: 'ჩამოვედი, დედა.', voice: 'welcome-home/call-2' },
      { speaker: N, text: 'ჭამე რამე?', voice: 'welcome-home/call-3' },
      { speaker: S, text: 'კი, დედა, არ მშია.', voice: 'welcome-home/call-4' },
      { speaker: N, text: 'ბებიაშენი გელოდება. დილიდან ეზოში ზის და არ დგება.', voice: 'welcome-home/call-5' },
      { speaker: S, text: 'რატომ ეზოში?', voice: 'welcome-home/call-6' },
      { speaker: N, text: 'ავეჯს ვცვლი. ძველ სკამებს ვყიდი, ის კი ბოლოზე ზის.', voice: 'welcome-home/call-7' },
      { speaker: N, text: 'ვინ დაგხვდა?', voice: 'welcome-home/call-8' },
      { speaker: S, text: 'ტაქსით მოვდივარ.', voice: 'welcome-home/call-9' },
      { speaker: N, text: 'კარგი. ოღონდ იმ გიოს მანქანაში არ ჩაჯდე. გიჟივით დაჰყავს.', voice: 'welcome-home/call-10' },
      { speaker: G, text: 'საჭესთან არც ვზივარ.', voice: 'welcome-home/call-11' },
      { speaker: N, text: 'ვინ არის მანდ?', voice: 'welcome-home/call-12' },
      { speaker: S, text: 'რადიოა, დედა.', voice: 'welcome-home/call-13' },
    ] },
    { kind: 'deliver', car: 'gizha-car', at: CHAIR_SPACE, text: 'მიიყვანე მანქანა ეზოში და დააყენე სკამთან', reach: 3.5 },
    { kind: 'keepOff', car: 'gizha-car' },
    { kind: 'checkpoint', name: 'the yard' },
    {
      kind: 'scene',
      id: 'welcome-home.yard',
      beats: [
        { kind: 'alight', who: 'gizha' },
        { kind: 'place', who: 'bondo', at: BONDO_FROM, heading: 230 },
        { kind: 'carry', who: 'bondo', prop: 'chair' },
        // The van on the yard's road, its back doors open, while Sandro comes round the car.
        { kind: 'shot', look: 'van', front: -7.5, side: -3.2, up: 1.9, height: 1.2, to: { front: -6.5, side: -2.6 }, seconds: 3 },
        { kind: 'walk', who: 'player', to: BEHIND_THE_CAR },
        { kind: 'walk', who: 'gizha', to: GIZHA_BEHIND, over: true },
        // Bondo comes down the yard with a chair in his arms; Sandro walks to the gate.
        { kind: 'walk', who: 'bondo', to: BONDO_AT_GATE, over: true },
        { kind: 'walk', who: 'player', to: HOLDS_THE_GATE, over: true },
        { kind: 'shot', look: 'bondo', about: CAMERA_BY_THE_GATE, front: 0, side: 0, up: 1.5, height: 1.2, fov: 30, wait: true, seconds: 3.6 },
        { kind: 'shot', look: 'bondo', about: 'player', front: -2.2, side: 0.9, up: 1.75, height: 1.3 },
        { kind: 'walk', who: 'player', to: HOLDS_THE_GATE },
        { kind: 'walk', who: 'bondo', to: BONDO_AT_GATE },
        { kind: 'face', who: 'player', to: { who: 'bondo' } },
        { kind: 'face', who: 'bondo', to: 'player' },
        // He cannot open it with his hands full.
        { kind: 'shot', look: 'bondo', about: 'player', front: -1.4, side: 0.9, up: 1.7, height: 1.5 },
        { kind: 'say', lines: [{ speaker: B, text: 'ბოდიში, გამატარეთ.', voice: 'welcome-home/yard-1' }] },
        // Sandro pulls the gate open and holds it; Bondo comes through with the chair.
        { kind: 'shot', look: BONDO_THROUGH, about: CAMERA_BY_THE_GATE, front: 0, side: 0, up: 1.45, height: 1.1, fov: 34 },
        { kind: 'gesture', who: 'player', name: 'open-door', seconds: 2.2 },
        { kind: 'gate', id: 'yard', open: true, wait: true },
        { kind: 'face', who: 'bondo', to: null },
        { kind: 'walk', who: 'bondo', to: BONDO_THROUGH },
        { kind: 'face', who: 'bondo', to: 'player' },
        { kind: 'shot', look: 'bondo', about: 'player', front: -1.4, side: -0.9, up: 1.7, height: 1.5 },
        { kind: 'say', lines: [{ speaker: B, text: 'მადლობა. კარს იშვიათად მიჭერენ.', voice: 'welcome-home/yard-2' }] },
        // He goes on to his van; Sandro goes in, to Tsitso, and Gizha after him.
        { kind: 'face', who: 'bondo', to: null },
        { kind: 'walk', who: 'bondo', to: VAN_ROUND, over: true },
        { kind: 'face', who: 'tsitso', to: 'player' },
        { kind: 'shot', look: 'tsitso', front: 3.2, side: 1.4, up: 1.5, height: 1.2 },
        { kind: 'walk', who: 'player', to: IN_THE_YARD },
        { kind: 'walk', who: 'gizha', to: GIZHA_AT_THE_GATE, over: true },
        { kind: 'walk', who: 'player', to: TO_TSITSO },
        { kind: 'face', who: 'player', to: { who: 'tsitso' } },
        { kind: 'shot', look: 'tsitso', about: 'player', front: -1.6, side: 1, up: 1.7, height: 1.25 },
        { kind: 'gesture', who: 'tsitso', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: C, text: 'სანდრიკა! გამხდარხარ. იქ არ გაჭმევდნენ?', voice: 'welcome-home/yard-3' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        { kind: 'shot', look: 'player', about: 'tsitso', front: -1.5, side: -0.95, up: 1.5, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'გამარჯობა, ციცო დეიდა.', voice: 'welcome-home/yard-4' }] },
        { kind: 'walk', who: 'bondo', to: VAN_BACK, over: true },
        { kind: 'shot', look: 'tsitso', about: 'player', front: -1.6, side: 1, up: 1.7, height: 1.25 },
        { kind: 'gesture', who: 'tsitso', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: C, text: 'ცოლი არ მოიყვანე? ერთი წელი იყავი.', voice: 'welcome-home/yard-5' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        // (Gizha comes in by the gate, which is let fall to behind him.)
        { kind: 'walk', who: 'gizha', to: GIZHA_AT_THE_GATE },
        { kind: 'shot', look: 'gizha', about: GIZHA_IN_THE_YARD, front: 2.4, side: 1.2, up: 1.6, height: 1.4 },
        { kind: 'walk', who: 'gizha', to: GIZHA_IN_THE_YARD },
        { kind: 'gate', id: 'yard', open: null },
        { kind: 'face', who: 'gizha', to: { who: 'tsitso' } },
        { kind: 'gesture', who: 'gizha', name: 'shrug' },
        { kind: 'say', lines: [{ speaker: G, text: 'ციცო დეიდა, ფულიც არ ჩამოუტანია.', voice: 'welcome-home/yard-6' }] },
        { kind: 'shot', look: 'tsitso', about: 'player', front: -1.6, side: 1, up: 1.7, height: 1.25 },
        // She turns on Gizha.
        { kind: 'face', who: 'tsitso', to: { who: 'gizha' } },
        { kind: 'gesture', who: 'tsitso', name: 'point-at-person' },
        { kind: 'say', lines: [{ speaker: C, text: 'შენ გაჩუმდი. შენც უცოლო ხარ.', voice: 'welcome-home/yard-7' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        // And back to Sandro, with the news; over at the van the chair goes in.
        { kind: 'face', who: 'tsitso', to: 'player' },
        { kind: 'walk', who: 'bondo', to: VAN_BACK },
        { kind: 'set', prop: 'chair', at: VAN_FLOOR, up: 0.6, heading: 270 },
        { kind: 'gesture', who: 'tsitso', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: C, text: 'დედაშენი ავეჯს ყიდის. ახალი თეთრია. საავადმყოფოსავით.', voice: 'welcome-home/yard-8' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        { kind: 'shot', look: 'van', front: -7, side: -2.8, up: 1.8, height: 1.2, wait: true, seconds: 2 },
        { kind: 'face', who: 'gizha', to: null },
        { kind: 'face', who: 'tsitso', to: null },
      ],
    },
    { kind: 'wait', seconds: 1 },
  ],
};
