// Mission 1, "Welcome Home" (step 17.2). Sandro stands at the bus stop by the university with one bag's worth of
// a year abroad. Gizha waits by his car on the far side of the avenue; Sandro crosses, Gizha hands him the keys
// ("you drive, I have no nerves left") and gets in beside him. Drive home to the yard off Abashidze (his mother
// rings on the way), park in the space somebody keeps with a chair, and walk to Temo's bench, where Bondo comes
// with word of the debt. It pays nothing; 8,000 lari of debt appear under the money.
//
// The words are a first draft (10 Dec 2026), accepted for building: the user will change them. The opening is the
// user's own (10 Dec): the stop, the crossing, the keys, and Gizha's line as he gives them.
import { CHAIR_SPACE } from '../spots.ts';
import { BODY_OLD } from '../trafficSim.ts';
import type { Mission } from './types.ts';

const S = 'სანდრო', G = 'გიჟა', N = 'ნანა', C = 'ციცო დეიდა', T = 'თემო ძია', B = 'ბონდო';

/** The stop on the university's side of Chavchavadze, and the zebra over the avenue: its north end, its island, its south end. */
const STOP = { x: -1919, y: 1784.6 };
const ZEBRA = [{ x: -1921.9, y: 1781.4 }, { x: -1927.8, y: 1761.2 }, { x: -1924.5, y: 1751 }];
/** Gizha's car, in the row parked on the south side and pointing east (the way home: no left turn for kilometres the other way). */
const CAR = { x: -1904.3, y: 1748.8 }, CAR_HEADING = 106;
/** Where Gizha waits beside it, and where Sandro comes to, round the plane tree that stands on the way (between a lamp post and the next tree). */
const GIZHA_WAITS = { x: -1904.4, y: 1746.7 }, ROUND_THE_TREE = { x: -1913, y: 1746.6 }, BY_THE_CAR = { x: -1905.8, y: 1747.1 };
/** Where the camera stands to watch him cross: on the island, then on the kerb he is coming to. */
const ISLAND = { x: -1925.2, y: 1762.6 }, KERB = { x: -1919.5, y: 1746.4 };

/** The yard: where Tsitso stands (her balcony is not built), and the marks at Temo's bench. */
const TSITSO = { x: -2973.4, y: 1634.4 }, BEHIND_THE_CAR = { x: -2980.2, y: 1632 }, TO_TSITSO = { x: -2975.9, y: 1632.9 };
/** Temo is left to his own day: he sits on his bench as ever (taking him into the mission would stand him up). */
const TEMO = { x: -2958.3, y: 1646 };
const AT_BENCH = { x: -2960.5, y: 1646.5 }, GIZHA_AT_BENCH = { x: -2960.7, y: 1644.3 };
const BONDO_FROM = { x: -2962, y: 1635 }, BONDO_TO = { x: -2962.9, y: 1645.4 };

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
    { who: 'bondo' },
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
      { speaker: N, text: 'ვინ დაგხვდა?', voice: 'welcome-home/call-5' },
      { speaker: S, text: 'ტაქსით მოვდივარ.', voice: 'welcome-home/call-6' },
      { speaker: N, text: 'კარგი. ოღონდ იმ გიოს მანქანაში არ ჩაჯდე. გიჟივით დაჰყავს.', voice: 'welcome-home/call-7' },
      { speaker: G, text: 'საჭესთან არც ვზივარ.', voice: 'welcome-home/call-8' },
      { speaker: N, text: 'ვინ არის მანდ?', voice: 'welcome-home/call-9' },
      { speaker: S, text: 'რადიოა, დედა.', voice: 'welcome-home/call-10' },
    ] },
    { kind: 'deliver', car: 'gizha-car', at: CHAIR_SPACE, text: 'მიიყვანე მანქანა ეზოში და დააყენე სკამთან', reach: 3.5 },
    { kind: 'keepOff', car: 'gizha-car' },
    { kind: 'checkpoint', name: 'the yard' },
    {
      kind: 'scene',
      id: 'welcome-home.yard',
      beats: [
        { kind: 'alight', who: 'gizha' },
        { kind: 'face', who: 'tsitso', to: 'player' },
        { kind: 'shot', look: 'tsitso', front: 3.2, side: 1.4, up: 1.5, height: 1.2 },
        { kind: 'walk', who: 'player', to: BEHIND_THE_CAR },
        { kind: 'walk', who: 'player', to: TO_TSITSO },
        { kind: 'face', who: 'player', to: { who: 'tsitso' } },
        { kind: 'shot', look: 'tsitso', about: 'player', front: -1.6, side: 1, up: 1.7, height: 1.25 },
        { kind: 'gesture', who: 'tsitso', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: C, text: 'სანდრიკა! გამხდარხარ. იქ არ გაჭმევდნენ?', voice: 'welcome-home/yard-1' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        { kind: 'shot', look: 'player', about: 'tsitso', front: -1.5, side: -0.95, up: 1.5, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'გამარჯობა, ციცო დეიდა.', voice: 'welcome-home/yard-2' }] },
        { kind: 'shot', look: 'tsitso', about: 'player', front: -1.6, side: 1, up: 1.7, height: 1.25 },
        { kind: 'gesture', who: 'tsitso', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: C, text: 'ცოლი არ მოიყვანე? ერთი წელი იყავი.', voice: 'welcome-home/yard-3' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        { kind: 'face', who: 'gizha', to: { who: 'tsitso' } },
        { kind: 'shot', look: 'gizha', front: 2.6, side: 0.8, up: 1.6, height: 1.4 },
        { kind: 'gesture', who: 'gizha', name: 'shrug' },
        { kind: 'say', lines: [{ speaker: G, text: 'ციცო დეიდა, ფულიც არ ჩამოუტანია.', voice: 'welcome-home/yard-4' }] },
        { kind: 'shot', look: 'tsitso', about: 'player', front: -1.6, side: 1, up: 1.7, height: 1.25 },
        // She turns on Gizha.
        { kind: 'face', who: 'tsitso', to: { who: 'gizha' } },
        { kind: 'gesture', who: 'tsitso', name: 'point-at-person' },
        { kind: 'say', lines: [{ speaker: C, text: 'შენ გაჩუმდი. შენც უცოლო ხარ.', voice: 'welcome-home/yard-5' }] },
        { kind: 'gesture', who: 'tsitso', name: null },
        { kind: 'face', who: 'gizha', to: null },
        { kind: 'face', who: 'tsitso', to: null },
      ],
    },
    { kind: 'goto', at: 'courtyard', text: 'მიდი თემო ძიასთან', reach: 3, by: 'foot' },
    { kind: 'checkpoint', name: 'the bench' },
    {
      kind: 'scene',
      id: 'welcome-home.bench',
      beats: [
        { kind: 'place', who: 'bondo', at: BONDO_FROM, heading: 0 },
        { kind: 'shot', look: 'temo', front: 3.4, side: 2.2, up: 1.5, height: 1, to: { front: 2.8, side: 1.6 }, seconds: 5 },
        { kind: 'walk', who: 'gizha', to: GIZHA_AT_BENCH, over: true },
        { kind: 'walk', who: 'player', to: AT_BENCH },
        { kind: 'face', who: 'player', to: { at: TEMO } },
        { kind: 'face', who: 'gizha', to: { at: TEMO } },
        { kind: 'say', lines: [{ speaker: T, text: 'აი, ჩვენი ბიჭიც. მოდი, გვერდით დამიჯექი.', voice: 'welcome-home/bench-1' }] },
        { kind: 'shot', look: 'player', about: 'temo', front: -0.6, side: -0.9, up: 1.2, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'როგორ ხარ, თემო ძია?', voice: 'welcome-home/bench-2' }] },
        { kind: 'shot', look: 'temo', about: 'player', front: -1.5, side: 0.95, up: 1.6, height: 1 },
        { kind: 'walk', who: 'bondo', to: BONDO_TO, over: true },
        { kind: 'say', lines: [{ speaker: T, text: 'მე რა მიჭირს. შენ მომიყევი.', voice: 'welcome-home/bench-3' }] },
        // Bondo walks in before Sandro can.
        { kind: 'shot', look: 'bondo', about: AT_BENCH, front: 0, side: 0, up: 1.6, height: 1.5 },
        { kind: 'walk', who: 'bondo', to: BONDO_TO },
        { kind: 'face', who: 'bondo', to: 'player' },
        { kind: 'face', who: 'player', to: { who: 'bondo' } },
        { kind: 'face', who: 'gizha', to: { who: 'bondo' } },
        { kind: 'shot', look: 'bondo', about: 'player', front: -1.5, side: 0.95, up: 1.75, height: 1.65 },
        { kind: 'say', lines: [{ speaker: B, text: 'სანდრო გელოვანი? ბონდო ვარ, რეზოსგან. კეთილი იყოს შენი ჩამოსვლა.', voice: 'welcome-home/bench-4' }] },
        { kind: 'shot', look: 'player', about: 'bondo', front: -1.6, side: -1, up: 1.9, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'რამდენია?', voice: 'welcome-home/bench-5' }] },
        { kind: 'shot', look: 'bondo', about: 'player', front: -1.5, side: 0.95, up: 1.75, height: 1.65 },
        { kind: 'gesture', who: 'bondo', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: B, text: 'რვა ათასი. პლუს პროცენტი.', voice: 'welcome-home/bench-6' }] },
        { kind: 'gesture', who: 'bondo', name: null },
        // Temo speaks for the boy, and the collector does as he is told.
        { kind: 'face', who: 'bondo', to: { at: TEMO } },
        { kind: 'shot', look: 'temo', about: 'player', front: -1.5, side: 0.95, up: 1.6, height: 1 },
        { kind: 'say', lines: [{ speaker: T, text: 'ბონდო, ბიჭი დღეს ჩამოვიდა. რეზოს უთხარი, დაიცდის.', voice: 'welcome-home/bench-7' }] },
        { kind: 'shot', look: 'bondo', about: 'player', front: -1.5, side: 0.95, up: 1.75, height: 1.65 },
        { kind: 'say', lines: [{ speaker: B, text: 'რა თქმა უნდა, თემო ძია. კვირაში ერთხელ გამოვივლი.', voice: 'welcome-home/bench-8' }] },
        { kind: 'gesture', who: 'bondo', name: 'nod', wait: true },
        // He goes; Gizha watches him, and Temo has the last word.
        { kind: 'face', who: 'bondo', to: null },
        { kind: 'walk', who: 'bondo', to: BONDO_FROM, over: true },
        { kind: 'shot', look: 'bondo', about: AT_BENCH, front: 0, side: 0, up: 1.6, height: 1.5 },
        { kind: 'wait', seconds: 2.2 },
        // Gizha, to Sandro, over Sandro's shoulder (a shot from in front of Gizha has Bondo walking through it).
        { kind: 'face', who: 'gizha', to: 'player' },
        { kind: 'face', who: 'player', to: { who: 'gizha' } },
        { kind: 'shot', look: 'gizha', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'say', lines: [{ speaker: G, text: 'ეს რა ზრდილობიანია, ძმაო.', voice: 'welcome-home/bench-9' }] },
        { kind: 'face', who: 'player', to: { at: TEMO } },
        { kind: 'shot', look: 'temo', about: 'player', front: -1.5, side: 0.95, up: 1.6, height: 1 },
        { kind: 'say', lines: [{ speaker: T, text: 'ნუ ღელავ. შენ აქ ხარ, დანარჩენი მოგვარდება.', voice: 'welcome-home/bench-10' }] },
        { kind: 'face', who: 'gizha', to: null },
      ],
    },
    { kind: 'owe', debt: 8000, why: 'რეზოს ვალი' },
    { kind: 'message', from: 'ლაშა', text: 'ჩამოხვედი? სამსახურში ვარ, საღამოს გამოვალ. გიჟას მანქანაში არ ჩაჯდე.' },
    { kind: 'wait', seconds: 1 },
  ],
};
