// Mission 1, "Welcome Home": the opening of the chairs story (12 Dec 2026). Sandro stands at the bus stop by the
// university with one bag's worth of a year abroad. Gizha waits by his car on the far side of the avenue; Sandro
// crosses, Gizha hands him the keys ("you drive, I have no nerves left") and gets in beside him. Drive home to the
// yard off Abashidze; his mother rings on the way: she is changing the furniture and selling the old chairs, and his
// grandmother sits in the yard on the last of them. In the yard a mover's van stands with its back doors open, and
// at the gate Bondo the mover comes out with a chair in his arms: Sandro holds the gate for him. Then Tsitso.
// Inside sits his grandmother on the last chair, who tells him what is sewn into one of the twelve, within earshot of
// Bondo, who then takes that chair too, with Sandro's help, and drives off. Sandro tells Gizha, who waits outside the
// gate and at once has a plan (he is cut after Kvachi Kvachantiradze: the user, 12 Dec); then the two of them sound
// out Temo on his bench about the grandfather. It pays nothing.
//
// The words are drafts for the user to change. The opening is the user's own (10 Dec): the stop, the crossing, the
// keys, and Gizha's line as he gives them. The debt, Bondo the collector and Lasha's message went with the old story.
import { CHAIR_SPACE } from '../spots.ts';
import { YARD_GATE } from '../yardGate.ts';
import { BODY_OLD } from '../trafficSim.ts';
import type { Mission } from './types.ts';

const S = 'სანდრო', G = 'გიჟა', N = 'ნანა', C = 'ციცო დეიდა', B = 'ბონდო', BE = 'ბებო', P = 'პოდკასტი', T = 'თემო ძია';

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
/**
 * The van stands on the yard's road, nose to the west (the way out); Bondo goes round the end of the fence and the
 * back of the van to load it (`VAN_BACK`), and the chairs go on its floor.
 */
const VAN = { x: -2966.5, y: 1625.7 }, VAN_HEADING = 270, FENCE_END = { x: -2967.7, y: 1629.3 }, VAN_ROUND = { x: -2963.3, y: 1628.3 }, VAN_BACK = { x: -2962.4, y: 1625.5 };
const VAN_FLOOR = { x: -2964.9, y: 1626.05 }, VAN_FLOOR_2 = { x: -2965.5, y: 1625.4 }, SANDRO_AT_THE_VAN = { x: -2962.9, y: 1626.75 }, SANDRO_BY_THE_FENCE = { x: -2968.9, y: 1630.6 };
/**
 * Where the van drives to: west along the yard's road, out of the picture. Once nobody is looking it is put on Abashidze
 * (`VAN_GONE`), going east as that street does (it is one-way), and drives on: the yard's way out is a lane 3.6 m wide round a blind corner, which no
 * driver of the game's gets a van into (it stood at the corner, in sight, while Sandro said it had to be caught).
 */
const VAN_OUT = [{ x: -2978, y: 1626.6 }, { x: -2990, y: 1627.4 }], VAN_GONE = { x: -2880, y: 1581.7 }, VAN_GONE_HEADING = 94, VAN_AWAY = { x: -2450, y: 1537.7 };
/** Tsitso stands inside the gate (her balcony is not built); Sandro comes through to her, and Gizha after him. */
const TSITSO = gate(4.2, -1.3), IN_THE_YARD = gate(1.0, -0.2), TO_TSITSO = gate(2.6, -0.75), GIZHA_BEHIND = gate(-3.3, 1.9), GIZHA_AT_THE_GATE = gate(-1.1, 0), GIZHA_IN_THE_YARD = gate(1.7, 0.9);

/** A point `ahead` metres in front of somebody at `p` who faces `heading` degrees, and `right` metres to their right. */
const from = (p: { x: number; y: number }, heading: number, ahead: number, right = 0): { x: number; y: number } => {
  const h = (heading * Math.PI) / 180;
  return { x: p.x + Math.sin(h) * ahead + Math.cos(h) * right, y: p.y + Math.cos(h) * ahead - Math.sin(h) * right };
};
/** The last chair, with the grandmother on it, in the shade inside the gate, looking at the gate; and the marks about it. */
const LAST_CHAIR = { x: -2963.4, y: 1637.4 }, BEBO_FACES = 225;
const SANDRO_NEAR = from(LAST_CHAIR, BEBO_FACES, 1.9, 0.2), SANDRO_CLOSE = from(LAST_CHAIR, BEBO_FACES, 1.05, 0.15);
const BEHIND_BEBO = from(LAST_CHAIR, BEBO_FACES, -1.8, 0.6), BEBO_STANDS = from(LAST_CHAIR, BEBO_FACES, 0.2, -0.95), BY_THE_CHAIR = from(LAST_CHAIR, BEBO_FACES, 0.8, 0.1);
const CAMERA_WIDE = from(LAST_CHAIR, BEBO_FACES, 6.5, 3.2), CAMERA_ON_BONDO = from(LAST_CHAIR, BEBO_FACES, 1.6, 2.4), CAMERA_FROM_HER = from(LAST_CHAIR, BEBO_FACES, -0.75, -0.95);
const SANDRO_ASIDE = from(LAST_CHAIR, BEBO_FACES, 2.0, 1.1);
const SANDRO_FOLLOWS = gate(1.5, 1.0), SANDRO_BACK = from(BEBO_STANDS, BEBO_FACES, 1.2, 0), CAMERA_AT_THE_VAN = { x: -2957.8, y: 1628.6 };
/** Gizha waits outside the gate, by the parked cars, while Sandro is with his grandmother; and where Sandro comes to him. */
const GIZHA_OUTSIDE = gate(-3.3, 1.9), SANDRO_TO_GIZHA = gate(-2.1, 1.3), BETWEEN_THEM = gate(-2.7, 1.6);
/** Temo is left to his own day: he sits on his bench as ever (taking him into the mission would stand him up). */
const TEMO = { x: -2958.3, y: 1646 }, AT_BENCH = { x: -2960.5, y: 1646.5 }, GIZHA_AT_BENCH = { x: -2960.7, y: 1644.3 }, GIZHA_COMES = { x: -2963.2, y: 1641.2 };
const CAMERA_BY_TEMO = { x: -2958.9, y: 1645.4 };

export const welcomeHome: Mission = {
  id: 'welcome-home',
  number: 1,
  title: 'შინ მოსვლა',
  giver: 'nobody',
  begin: { at: STOP, heading: 190, hours: 15 },
  // (The boxy old saloon drawn in code, until he has a model of his own.)
  cars: [
    { id: 'gizha-car', model: BODY_OLD, paint: 'beige', at: CAR, heading: CAR_HEADING, swap: true, condition: 0.9 },
    // The van as it drives: it takes the place of the one standing with its doors open when Bondo shuts up and goes.
    { id: 'bondo-van', model: 'mover-van', at: VAN, heading: VAN_HEADING, later: true },
  ],
  people: [
    { who: 'gizha', at: GIZHA_WAITS, heading: 345 },
    { who: 'tsitso', at: TSITSO, heading: 280 },
    { who: 'bondo', at: BONDO_FROM, heading: 230 },
    { who: 'bebo', at: LAST_CHAIR, heading: BEBO_FACES },
  ],
  props: [
    { id: 'van', kind: 'mover-van', at: VAN, heading: VAN_HEADING },
    { id: 'chair', kind: 'dining-chair', by: 'bondo' },
    { id: 'last', kind: 'dining-chair', at: LAST_CHAIR, heading: BEBO_FACES },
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
        { kind: 'sit', who: 'bebo', prop: 'last' },
        { kind: 'place', who: 'bondo', at: BONDO_FROM, heading: 230 },
        { kind: 'carry', who: 'bondo', prop: 'chair' },
        // The van on the yard's road, its back doors open, while Sandro comes round the car.
        { kind: 'shot', look: 'van', front: -7.5, side: 3.2, up: 1.9, height: 1.2, to: { front: -6.5, side: 2.6 }, seconds: 3 },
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
        { kind: 'walk', who: 'bondo', to: FENCE_END, over: true },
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
        { kind: 'walk', who: 'bondo', to: VAN_ROUND, over: true },
        { kind: 'shot', look: 'player', about: 'tsitso', front: -1.5, side: -0.95, up: 1.5, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'გამარჯობა, ციცო დეიდა.', voice: 'welcome-home/yard-4' }] },
        { kind: 'shot', look: 'tsitso', about: 'player', front: -1.6, side: 1, up: 1.7, height: 1.25 },
        { kind: 'gesture', who: 'tsitso', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: C, text: 'ცოლი არ მოიყვანე? ერთი წელი იყავი.', voice: 'welcome-home/yard-5' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        { kind: 'walk', who: 'bondo', to: VAN_BACK, over: true },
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
        { kind: 'face', who: 'bondo', to: { at: VAN } },
        { kind: 'set', prop: 'chair', at: VAN_FLOOR, up: 0.6, heading: 90 },
        { kind: 'gesture', who: 'tsitso', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: C, text: 'დედაშენი ავეჯს ყიდის. ახალი თეთრია. საავადმყოფოსავით.', voice: 'welcome-home/yard-8' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        { kind: 'shot', look: 'van', front: -7, side: 2.8, up: 1.8, height: 1.2, wait: true, seconds: 2 },
        { kind: 'face', who: 'gizha', to: null },
        { kind: 'face', who: 'tsitso', to: null },
      ],
    },
    { kind: 'checkpoint', name: 'the gate' },
    { kind: 'goto', at: SANDRO_NEAR, text: 'მიდი ბებოსთან', reach: 3, by: 'foot' },
    {
      kind: 'scene',
      id: 'welcome-home.chair',
      beats: [
        { kind: 'sit', who: 'bebo', prop: 'last' },
        // (Gizha has gone back out to the cars.)
        { kind: 'place', who: 'gizha', at: GIZHA_OUTSIDE, heading: 100 },
        // Bondo, back from his van for the last chair, with something playing in his ears.
        { kind: 'place', who: 'bondo', at: BONDO_AT_GATE, heading: 45 },
        // Wide on the yard: the grandmother on the last chair.
        { kind: 'shot', look: 'bebo', about: CAMERA_WIDE, front: 0, side: 0, up: 1.7, height: 0.9, fov: 36 },
        { kind: 'walk', who: 'bondo', to: BEHIND_BEBO, over: true },
        { kind: 'walk', who: 'player', to: SANDRO_NEAR },
        { kind: 'face', who: 'player', to: { who: 'bebo' } },
        { kind: 'shot', look: 'bondo', about: CAMERA_ON_BONDO, front: 0, side: 0, up: 1.5, height: 1.6, fov: 30 },
        { kind: 'leak', voice: 'welcome-home/podcast-1', volume: 0.6, once: true },
        { kind: 'say', lines: [{ speaker: P, text: '„წარმატებას მოთმინება უყვარს.“', seconds: 2.5 }] },
        { kind: 'leak', voice: null },
        { kind: 'walk', who: 'bondo', to: BEHIND_BEBO },
        { kind: 'face', who: 'bondo', to: { who: 'bebo' } },
        { kind: 'gesture', who: 'bondo', name: 'arms-folded' },
        { kind: 'leak', voice: 'welcome-home/podcast-2', volume: 0.6, once: true },
        { kind: 'say', lines: [{ speaker: P, text: '„მოუსმინე სხვას. სხვამ ყოველთვის იცის რაღაც, რაც შენ არ იცი.“', seconds: 4.8 }] },
        // (It goes on under the whisper, quieter: a third piece, round and round.)
        { kind: 'leak', voice: 'welcome-home/podcast-3', volume: 0.22 },
        // The whisper.
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.25, side: 0.75, up: 1.5, height: 1.0 },
        { kind: 'walk', who: 'player', to: SANDRO_CLOSE, over: true },
        { kind: 'say', lines: [{ speaker: BE, text: 'სანდრო. მოდი ახლოს. კიდევ ახლოს.', voice: 'welcome-home/chair-1' }] },
        { kind: 'walk', who: 'player', to: SANDRO_CLOSE },
        { kind: 'face', who: 'player', to: { who: 'bebo' } },
        { kind: 'shot', look: 'player', about: CAMERA_FROM_HER, front: 0, side: 0, up: 1.3, height: 1.5, fov: 34 },
        { kind: 'say', lines: [{ speaker: S, text: 'ბებო, როგორ ხარ?', voice: 'welcome-home/chair-2' }] },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.25, side: 0.75, up: 1.5, height: 1.0 },
        { kind: 'say', lines: [{ speaker: BE, text: 'ვკვდები.', voice: 'welcome-home/dying-1' }] },
        { kind: 'shot', look: 'player', about: CAMERA_FROM_HER, front: 0, side: 0, up: 1.3, height: 1.5, fov: 34 },
        { kind: 'say', lines: [{ speaker: S, text: 'თხუთმეტი წელია კვდები.', voice: 'welcome-home/dying-2' }] },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.25, side: 0.75, up: 1.5, height: 1.0 },
        { kind: 'say', lines: [{ speaker: BE, text: 'ახლა მართლა. მომისმინე. ბაბუაშენი ღარიბი კაცი არ იყო.', voice: 'welcome-home/dying-3' }] },
        { kind: 'shot', look: 'player', about: CAMERA_FROM_HER, front: 0, side: 0, up: 1.3, height: 1.5, fov: 34 },
        { kind: 'say', lines: [{ speaker: S, text: 'ბებო, ბაბუას „მოსკვიჩი“ ჰყავდა.', voice: 'welcome-home/dying-4' }] },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.25, side: 0.75, up: 1.5, height: 1.0 },
        { kind: 'say', lines: [{ speaker: BE, text: 'იმიტომ, რომ ჭკვიანი იყო. ყველაფერი ქვებად აქცია. ბრილიანტებად.', voice: 'welcome-home/stones-1' }] },
        { kind: 'say', lines: [{ speaker: BE, text: 'ოთხმოცდაშვიდში რომ მოვიდნენ, ორი დღე ეძებეს. ვერ იპოვეს.', voice: 'welcome-home/stones-2' }] },
        { kind: 'shot', look: 'player', about: CAMERA_FROM_HER, front: 0, side: 0, up: 1.3, height: 1.5, fov: 34 },
        { kind: 'say', lines: [{ speaker: S, text: 'და სად არის?', voice: 'welcome-home/stones-3' }] },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.25, side: 0.75, up: 1.5, height: 1.0 },
        // (The earbuds fall silent on "in the chair": the player may notice; Sandro does not.)
        { kind: 'leak', voice: null, after: 1.1 },
        { kind: 'say', lines: [{ speaker: BE, text: 'სკამში. დასაჯდომში ჩაკერა. იმ სკამში, რომელზეც თვითონ იჯდა.', voice: 'welcome-home/stones-4' }] },
        // The mover, as he stood.
        { kind: 'shot', look: 'bondo', about: CAMERA_ON_BONDO, front: 0, side: 0, up: 1.5, height: 1.6, fov: 26, wait: true, seconds: 1.8 },
        { kind: 'shot', look: 'player', about: CAMERA_FROM_HER, front: 0, side: 0, up: 1.3, height: 1.5, fov: 34 },
        { kind: 'say', lines: [{ speaker: S, text: 'რას ამბობ ბებო, დედამ იცის?', voice: 'welcome-home/stones-5' }] },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.25, side: 0.75, up: 1.5, height: 1.0 },
        { kind: 'say', lines: [{ speaker: BE, text: 'დედაშენმა? სადილამდე მთელ ვაკეს ეცოდინება.', voice: 'welcome-home/stones-6' }] },
        // She gets up (while we look at Sandro), and gives the chair away.
        { kind: 'shot', look: 'player', about: CAMERA_FROM_HER, front: 0, side: 0, up: 1.4, height: 1.5, fov: 30 },
        { kind: 'wait', seconds: 0.3 },
        { kind: 'place', who: 'bebo', at: BEBO_STANDS, heading: BEBO_FACES },
        { kind: 'gesture', who: 'bondo', name: null },
        // (Sandro steps out of the mover's way.)
        { kind: 'walk', who: 'player', to: SANDRO_ASIDE },
        { kind: 'face', who: 'bebo', to: { who: 'bondo' } },
        { kind: 'face', who: 'player', to: { who: 'bebo' } },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.3, side: 0.8, up: 1.6, height: 1.3 },
        { kind: 'say', lines: [{ speaker: BE, text: 'აი, ახლა მშვიდად ვარ. წაიღე, შვილო.', voice: 'welcome-home/gift-1' }] },
        { kind: 'face', who: 'bondo', to: null },
        { kind: 'shot', look: LAST_CHAIR, about: CAMERA_WIDE, front: 0, side: 0, up: 1.3, height: 0.8, fov: 26 },
        { kind: 'walk', who: 'bondo', to: BY_THE_CHAIR },
        { kind: 'face', who: 'bondo', to: { who: 'bebo' } },
        { kind: 'shot', look: 'bondo', about: 'bebo', front: -1.3, side: -0.8, up: 1.5, height: 1.6 },
        { kind: 'say', lines: [{ speaker: B, text: 'ბოდიში. დიდი მადლობა, ქალბატონო.', voice: 'welcome-home/gift-2' }] },
        { kind: 'gesture', who: 'bondo', name: 'nod', wait: true },
        { kind: 'carry', who: 'bondo', prop: 'last' },
        { kind: 'face', who: 'bondo', to: null },
        // To the van, the two of them (the way there is left out).
        { kind: 'gate', id: 'yard', open: true },
        { kind: 'shot', look: 'bondo', about: CAMERA_WIDE, front: 0, side: 0, up: 1.6, height: 1.1, fov: 34 },
        { kind: 'walk', who: 'bondo', to: BONDO_AT_GATE, over: true },
        { kind: 'walk', who: 'player', to: SANDRO_FOLLOWS },
        { kind: 'face', who: 'bebo', to: 'player' },
        { kind: 'shot', look: 'bebo', front: 2.4, side: 0.7, up: 1.4, height: 1.25, wait: true, seconds: 2 },
        { kind: 'place', who: 'bondo', at: FENCE_END, heading: 110 },
        { kind: 'place', who: 'player', at: SANDRO_BY_THE_FENCE, heading: 120 },
        { kind: 'gate', id: 'yard', open: null },
        { kind: 'shot', look: VAN_BACK, about: CAMERA_AT_THE_VAN, front: 0, side: 0, up: 1.7, height: 1.1, fov: 36 },
        { kind: 'walk', who: 'bondo', to: VAN_ROUND, over: true },
        { kind: 'walk', who: 'player', to: SANDRO_AT_THE_VAN },
        { kind: 'walk', who: 'bondo', to: VAN_ROUND },
        { kind: 'walk', who: 'bondo', to: VAN_BACK },
        { kind: 'face', who: 'bondo', to: { at: VAN } },
        { kind: 'face', who: 'player', to: { at: VAN } },
        // Sandro lends a hand; in it goes.
        { kind: 'gesture', who: 'player', name: 'hand-over-object', seconds: 1.6, wait: true },
        { kind: 'set', prop: 'last', at: VAN_FLOOR_2, up: 0.6, heading: 90 },
        { kind: 'face', who: 'bondo', to: 'player' },
        { kind: 'face', who: 'player', to: { who: 'bondo' } },
        { kind: 'shot', look: 'bondo', about: 'player', front: -1.4, side: -0.9, up: 1.7, height: 1.6 },
        { kind: 'say', lines: [{ speaker: B, text: 'ძალიან თავაზიანი ხართ.', voice: 'welcome-home/gift-3' }] },
        // He shuts the doors (while we look at Sandro: the van that drives takes the standing one's place) and goes.
        { kind: 'shot', look: 'player', about: { x: -2964.2, y: 1626.3 }, front: 0, side: 0, up: 1.6, height: 1.5, fov: 34 },
        { kind: 'wait', seconds: 0.4 },
        { kind: 'set', prop: 'van' },
        { kind: 'set', prop: 'chair' },
        { kind: 'set', prop: 'last' },
        { kind: 'bring', car: 'bondo-van' },
        { kind: 'face', who: 'bondo', to: null },
        { kind: 'board', who: 'bondo', car: 'bondo-van', seat: 0 },
        { kind: 'shot', look: 'bondo-van', about: CAMERA_AT_THE_VAN, front: 0, side: 0, up: 1.7, height: 1.2, fov: 36 },
        { kind: 'drive', who: 'bondo', to: VAN_AWAY, via: VAN_OUT, speed: 7, over: true },
        { kind: 'wait', seconds: 4 },
        // Only now.
        { kind: 'place', who: 'player', at: SANDRO_FOLLOWS, heading: 45 },
        { kind: 'gone', car: 'bondo-van', at: VAN_GONE, heading: VAN_GONE_HEADING },
        { kind: 'face', who: 'bebo', to: 'player' },
        { kind: 'shot', look: 'bebo', front: 2.6, side: -0.8, up: 1.4, height: 1.25 },
        { kind: 'walk', who: 'player', to: SANDRO_BACK, hurry: true },
        { kind: 'face', who: 'player', to: { who: 'bebo' } },
        { kind: 'shot', look: 'player', about: 'bebo', front: -1.2, side: -0.8, up: 1.35, height: 1.5 },
        { kind: 'say', lines: [{ speaker: S, text: 'ბებო... რომელი სკამი იყო?', voice: 'welcome-home/which-1' }] },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.3, side: 0.8, up: 1.6, height: 1.3 },
        { kind: 'say', lines: [{ speaker: BE, text: 'რომელზეც ბაბუაშენი იჯდა.', voice: 'welcome-home/which-2' }] },
        { kind: 'shot', look: 'player', about: 'bebo', front: -1.2, side: -0.8, up: 1.35, height: 1.5 },
        { kind: 'say', lines: [{ speaker: S, text: 'თორმეტივე ერთნაირია.', voice: 'welcome-home/which-3' }] },
        { kind: 'shot', look: 'bebo', about: 'player', front: -1.3, side: 0.8, up: 1.6, height: 1.3 },
        { kind: 'say', lines: [{ speaker: BE, text: 'ბაბუაშენი არჩევდა.', voice: 'welcome-home/which-4' }] },
        { kind: 'wait', seconds: 1.2 },
        { kind: 'face', who: 'bebo', to: null },
      ],
    },
    // Out to Gizha, with the news.
    { kind: 'goto', at: SANDRO_TO_GIZHA, text: 'მიდი გიჟასთან', reach: 3, by: 'foot' },
    {
      kind: 'scene',
      id: 'welcome-home.car',
      beats: [
        { kind: 'face', who: 'gizha', to: 'player' },
        { kind: 'shot', look: 'gizha', front: 3.6, side: -1.6, up: 1.5, height: 1.3 },
        { kind: 'walk', who: 'player', to: SANDRO_TO_GIZHA, hurry: true },
        { kind: 'face', who: 'player', to: { who: 'gizha' } },
        { kind: 'shot', look: 'player', about: 'gizha', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'გიჟა, ის ფურგონი უნდა დავეწიოთ.', voice: 'welcome-home/tell-1' }] },
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'gizha', name: 'shrug' },
        { kind: 'say', lines: [{ speaker: G, text: 'რატომ? სკამი დაგრჩა?', voice: 'welcome-home/tell-2' }] },
        { kind: 'gesture', who: 'gizha', name: null },
        { kind: 'shot', look: 'player', about: 'gizha', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'სკამში ბრილიანტებია.', voice: 'welcome-home/tell-3' }] },
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.3, side: 0.8, up: 1.65, height: 1.5, fov: 30 },
        { kind: 'say', lines: [{ speaker: G, text: 'სერიოზულად?', voice: 'welcome-home/tell-4' }] },
        // The two of them, from the side.
        { kind: 'shot', look: BETWEEN_THEM, about: 'player', front: 0.65, side: 3.1, up: 1.5, height: 1.35 },
        { kind: 'say', lines: [{ speaker: S, text: 'ბაბუაჩემმა ჩაკერა. ბებომ ახლა მითხრა.', voice: 'welcome-home/plan-1' }] },
        { kind: 'say', lines: [{ speaker: G, text: 'რომელ სკამში?', voice: 'welcome-home/plan-2' }] },
        { kind: 'say', lines: [{ speaker: S, text: 'არ ვიცით. თორმეტია.', voice: 'welcome-home/plan-3' }] },
        // The director of the operation.
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'gizha', name: 'scheming-hand-rub' },
        { kind: 'say', lines: [{ speaker: G, text: 'მაშინ თორმეტივეს წამოვიღებთ. ლამაზად, ხმაურის გარეშე.', voice: 'welcome-home/plan-4' }] },
        { kind: 'gesture', who: 'gizha', name: null },
        { kind: 'shot', look: 'player', about: 'gizha', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'ჯერ ვიკითხოთ. იქნებ მოგვყიდონ.', voice: 'welcome-home/who-1' }] },
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'gizha', name: 'talk-with-hands-open' },
        { kind: 'say', lines: [{ speaker: G, text: 'შენ იკითხე. მე ვიქნები ის, ვისაც უარს ვერ ეუბნებიან.', voice: 'welcome-home/who-2' }] },
        { kind: 'gesture', who: 'gizha', name: null },
        { kind: 'shot', look: 'player', about: 'gizha', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'ვინ?', voice: 'welcome-home/who-3' }] },
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'gizha', name: 'shrug' },
        { kind: 'say', lines: [{ speaker: G, text: 'ჯერ არ ვიცი. პატრონს რომ ვნახავ, მაშინ გავიგებ.', voice: 'welcome-home/who-4' }] },
        { kind: 'gesture', who: 'gizha', name: null },
        { kind: 'face', who: 'gizha', to: null },
      ],
    },
    // Temo, who remembers everybody.
    { kind: 'goto', at: 'courtyard', text: 'მიდი თემო ძიასთან', reach: 3, by: 'foot' },
    {
      kind: 'scene',
      id: 'welcome-home.bench',
      beats: [
        // (Gizha comes after him: he is stood a little way off, and walks in.)
        { kind: 'place', who: 'gizha', at: GIZHA_COMES, heading: 30 },
        { kind: 'shot', look: 'temo', front: 3.4, side: 2.2, up: 1.5, height: 1, to: { front: 2.8, side: 1.6 }, seconds: 5 },
        { kind: 'walk', who: 'gizha', to: GIZHA_AT_BENCH, over: true },
        { kind: 'walk', who: 'player', to: AT_BENCH },
        { kind: 'walk', who: 'gizha', to: GIZHA_AT_BENCH },
        { kind: 'face', who: 'player', to: { at: TEMO } },
        { kind: 'face', who: 'gizha', to: { at: TEMO } },
        { kind: 'shot', look: 'player', about: 'temo', front: -0.6, side: -0.9, up: 1.2, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'თემო ძია, ბაბუაჩემი გახსოვს?', voice: 'welcome-home/temo-1' }] },
        { kind: 'shot', look: 'temo', about: 'player', front: -1.5, side: 0.95, up: 1.6, height: 1 },
        { kind: 'say', lines: [{ speaker: T, text: 'ვახტანგი? ვის არ ახსოვს. ნახევარი ვაკე მის ფეხსაცმელში დადიოდა.', voice: 'welcome-home/temo-2' }] },
        { kind: 'shot', look: 'player', about: 'temo', front: -0.6, side: -0.9, up: 1.2, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'მართლა ეძებდნენ?', voice: 'welcome-home/temo-3' }] },
        { kind: 'shot', look: 'temo', about: 'player', front: -1.5, side: 0.95, up: 1.6, height: 1 },
        { kind: 'say', lines: [{ speaker: T, text: 'ორი დღე. იატაკი აყარეს. ვერაფერი იპოვეს.', voice: 'welcome-home/temo-4' }] },
        { kind: 'say', lines: [{ speaker: T, text: 'მას მერე ყველა კითხულობს, სად წავიდა. შენ რატომ მეკითხები?', voice: 'welcome-home/thesis-1' }] },
        { kind: 'shot', look: 'player', about: 'temo', front: -0.6, side: -0.9, up: 1.2, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'ისე.', voice: 'welcome-home/thesis-2' }] },
        // Gizha helps, more than was needed.
        { kind: 'shot', look: 'gizha', about: CAMERA_BY_TEMO, front: 0, side: 0, up: 1.3, height: 1.45, fov: 32 },
        { kind: 'gesture', who: 'gizha', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: G, text: 'დისერტაციას წერს. ვაკის ხელოსნებზე.', voice: 'welcome-home/thesis-3' }] },
        { kind: 'gesture', who: 'gizha', name: null },
        { kind: 'shot', look: 'temo', about: 'player', front: -1.5, side: 0.95, up: 1.6, height: 1 },
        { kind: 'say', lines: [{ speaker: T, text: 'დისერტაციას. კარგი.', voice: 'welcome-home/thesis-4' }] },
        { kind: 'wait', seconds: 1.2 },
        { kind: 'face', who: 'gizha', to: null },
      ],
    },
    { kind: 'wait', seconds: 1 },
  ],
};
