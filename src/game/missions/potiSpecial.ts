// Mission 4, "Poti Special" (step 15.7: the first mission built end to end, as a trial of the engine).
// Tako phones. A transporter from Poti has dropped an auction car in front of the university; the papers
// say "clean history, slight flood". Drive it across Vake to her garage: it pulls to the left, the brakes
// are weak, the wipers start by themselves and its screen is still in miles. Arrive within six minutes
// with its condition above 60 %. A scene closes it at the garage; it pays 400 lari and the garage opens.
import type { Mission } from './types.ts';

// (Decided 9 Dec 2026: everything said is in Georgian. The car's own screen stays in English: that is the joke.)
const T = 'თაკო', S = 'სანდრო';
/** The forecourt of the university, off the avenue. */
const DROP = { x: -2004, y: 1804 };
/** Where Sandro stands in the closing scene, and where Tako comes to: by the car's nose, on the garage mark. */
const HIS_MARK = { x: -2730.5, y: 1634.5 }, HER_MARK = { x: -2728.6, y: 1636.6 };

export const potiSpecial: Mission = {
  id: 'poti-special',
  number: 4,
  title: 'Poti Special',
  giver: T,
  pays: 400,
  opens: ['tako'],
  offer: {
    call: [
      { speaker: T, text: 'სანდრო. დაკავებული ხარ? არ ხარ დაკავებული.' },
      { speaker: T, text: 'ფოთიდან ევაკუატორმა მანქანა დამიტოვა უნივერსიტეტთან. გარაჟში მომიყვანე.' },
      { speaker: S, text: 'რა სჭირს?' },
      { speaker: T, text: 'არაფერი. სუფთა ისტორია. ოდნავ დატბორილი. მთელი მომიყვანე.' },
    ],
    callAgain: [
      { speaker: T, text: 'მანქანა ისევ უნივერსიტეტთან დგას. მტრედებიც. წადი.' },
    ],
  },
  cars: [{ id: 'poti', model: 'taxi', at: DROP, heading: 250, condition: 0.82, faults: { pull: -0.018, brakes: 0.45, wipers: true, miles: true } }],
  people: [{ who: 'tako' }],
  steps: [
    { kind: 'enter', car: 'poti', text: 'Get the auction car in front of the university' },
    { kind: 'say', over: true, lines: [
      { speaker: 'მანქანა', text: 'Welcome back, Brenda. Fuel range: 14 miles.' },
      { speaker: S, text: 'ბრენდა? მილები? ვიღაც ინგლისში გატარებდა, სანამ წყალში ჩაიძირებოდი.' },
    ] },
    { kind: 'timer', seconds: 360, fail: 'Tako stopped waiting. The car is sold to someone with a tow truck.' },
    { kind: 'keep', car: 'poti', above: 0.6, fail: 'Not in one piece. Tako will not take it like this.' },
    { kind: 'checkpoint', name: 'the wheel' },
    // The wipers start by themselves somewhere along the avenue.
    { kind: 'say', after: 24, lines: [
      { speaker: S, text: 'საწმენდები. ხელი არ მიხლია.' },
      { speaker: S, text: '„ოდნავ დატბორილი“. ჯერ კიდევ ზღვაში ჰგონია თავი.' },
    ] },
    { kind: 'say', after: 70, lines: [
      { speaker: S, text: 'ეს რა სუნია?' },
      { speaker: S, text: 'წყალმცენარეები. ბარდაჩოკში. ოდნავ დატბორილი, თაკო.' },
    ] },
    { kind: 'deliver', car: 'poti', at: 'tako', text: "Drive it to Tako's garage, above 60 %", reach: 6 },
    { kind: 'timerOff' },
    { kind: 'keepOff', car: 'poti' },
    { kind: 'checkpoint', name: 'the garage' },
    {
      kind: 'scene',
      id: 'poti-special.garage',
      beats: [
        // The car and the two of them, from the side, drifting in.
        { kind: 'shot', look: 'poti', front: 5.5, side: 6.5, up: 1.9, height: 0.9, to: { front: 4.5, side: 5.5 }, seconds: 5 },
        { kind: 'walk', who: 'player', to: HIS_MARK, over: true },
        { kind: 'walk', who: 'tako', to: HER_MARK },
        { kind: 'face', who: 'tako', to: { at: 'tako' } },
        { kind: 'face', who: 'player', to: { who: 'tako' } },
        { kind: 'gesture', who: 'tako', name: 'hand-on-hip-gesture' },
        { kind: 'say', lines: [{ speaker: T, text: 'მთელია. თითქმის.' }] },
        // On him, past her.
        { kind: 'face', who: 'tako', to: 'player' },
        { kind: 'shot', look: 'player', about: 'tako', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'gesture', who: 'player', name: 'talk-with-hands-open' },
        { kind: 'say', lines: [
          { speaker: S, text: 'ბრენდა ვგონივარ. მილებში ითვლის. ბარდაჩოკში წყალმცენარეებია.' },
        ] },
        { kind: 'gesture', who: 'player', name: null },
        // On her, past him.
        { kind: 'shot', look: 'tako', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'tako', name: 'shrug' },
        { kind: 'say', lines: [{ speaker: T, text: 'სუფთა ისტორია. ოდნავ დატბორილი. საბუთებში ასე წერია.' }] },
        { kind: 'gesture', who: 'tako', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: T, text: 'ხვალ უკვე „ერთი მფლობელი, ქალბატონი“ იქნება. ბრენდა. ძალიან ფრთხილი ქალბატონი.' }] },
        { kind: 'gesture', who: 'tako', name: 'hand-over-object' },
        { kind: 'say', lines: [{ speaker: T, text: 'ოთხასი. და ამიერიდან, მანქანას რომ გააფუჭებ, ჩემთან მოგყავს.' }] },
        { kind: 'gesture', who: 'player', name: 'nod', wait: true },
        { kind: 'gesture', who: 'tako', name: null },
        { kind: 'face', who: 'tako', to: null },
      ],
    },
  ],
};
