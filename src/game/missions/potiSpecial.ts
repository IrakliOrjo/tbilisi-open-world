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
    // She rings in the middle of an argument about something else, and gets to the job last.
    call: [
      { speaker: T, text: 'სანდრო. ერთი კითხვა მაქვს. ლობიანი ხაჭაპურია?' },
      { speaker: S, text: 'რა?' },
      { speaker: T, text: 'ლობიანი. ხაჭაპურია თუ არა. ლაშა მეუბნება, ხაჭაპურია, უბრალოდ ლობიოთიო.' },
      { speaker: S, text: 'ხაჭაპურში ხაჭოა. სახელშივე წერია. ლობიანი ლობიანია.' },
      { speaker: T, text: 'ზუსტად ეგ ვუთხარი. სიტყვასიტყვით. კარგი, ახლა საქმე.' },
      { speaker: T, text: 'ფოთიდან მანქანა ჩამომიყვანეს, უნივერსიტეტთან დგას. გარაჟში მომიყვანე.' },
      { speaker: S, text: 'რა სჭირს?' },
      { speaker: T, text: 'არაფერი. ოდნავ დატბორილია. მთელი მომიყვანე.' },
    ],
    callAgain: [
      { speaker: T, text: 'მანქანა ისევ უნივერსიტეტთან დგას. ლაშა ისევ ცდება. წადი.' },
    ],
  },
  cars: [{ id: 'poti', model: 'taxi', at: DROP, heading: 250, condition: 0.82, faults: { pull: -0.018, brakes: 0.45, wipers: true, miles: true } }],
  people: [{ who: 'tako' }],
  steps: [
    { kind: 'enter', car: 'poti', text: 'Get the auction car in front of the university' },
    { kind: 'say', lines: [{ speaker: 'მანქანა', text: 'Welcome back, Brenda. Fuel range: 14 miles.' }] },
    { kind: 'timer', seconds: 360, fail: 'Tako stopped waiting. The car is sold to someone with a tow truck.' },
    { kind: 'keep', car: 'poti', above: 0.6, fail: 'Not in one piece. Tako will not take it like this.' },
    { kind: 'checkpoint', name: 'the wheel' },
    // On the way he rings her about the car, and they talk about miles instead.
    { kind: 'call', from: T, out: true, over: true, lines: [
      { speaker: S, text: 'თაკო. ეს მანქანა ბრენდას მეძახის.' },
      { speaker: T, text: 'მერე? ბრენდა ლამაზი სახელია.' },
      { speaker: S, text: 'და თოთხმეტი მილი დამრჩაო. მილი რამდენია?' },
      { speaker: T, text: 'კილომეტრ-ნახევარზე ცოტა მეტი. გეყოფა.' },
      { speaker: S, text: 'რატომ ითვლიან მილებში? მთელი მსოფლიო კილომეტრებშია.' },
      { speaker: T, text: 'ინგლისელები არიან. საჭეც მეორე მხარეს აქვთ და არავინ ეკითხება, რატომ.' },
      { speaker: S, text: 'ამას საჭე სწორ მხარეს აქვს.' },
      { speaker: T, text: 'ხედავ? ესე იგი უკვე გადააკეთეს. სუფთა ისტორია.' },
    ] },
    // The wipers start by themselves somewhere along the avenue; later, the smell.
    { kind: 'say', after: 62, lines: [
      { speaker: S, text: 'საწმენდები თავისით ჩაირთო. წვიმა არ არის. ფოთში იყო.' },
    ] },
    { kind: 'say', after: 100, lines: [
      { speaker: S, text: 'ეს რა სუნია?' },
      { speaker: S, text: 'წყალმცენარეები. ბარდაჩოკში. „ოდნავ დატბორილი“.' },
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
          { speaker: S, text: 'ბარდაჩოკში წყალმცენარეებია, თაკო. წყალმცენარეები.' },
        ] },
        { kind: 'gesture', who: 'player', name: null },
        // On her, past him.
        { kind: 'shot', look: 'tako', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'tako', name: 'shrug' },
        { kind: 'say', lines: [{ speaker: T, text: 'ოდნავ დატბორილიაო, ხომ გითხარი. საბუთებშიც ასე წერია.' }] },
        { kind: 'gesture', who: 'tako', name: 'talk-with-right-hand-open' },
        { kind: 'say', lines: [{ speaker: T, text: 'ხვალ გავყიდი. „ერთი მფლობელი, ფრთხილი ქალბატონი“. ბრენდა.' }] },
        { kind: 'gesture', who: 'tako', name: 'hand-over-object' },
        { kind: 'say', lines: [{ speaker: T, text: 'ოთხასი. და ამიერიდან, მანქანას რომ გააფუჭებ, ჩემთან მოგყავს.' }] },
        { kind: 'gesture', who: 'tako', name: null },
        // And back to what the call began with.
        { kind: 'shot', look: 'player', about: 'tako', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'თაკო. და აჭარული?' }] },
        { kind: 'shot', look: 'tako', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'say', lines: [{ speaker: T, text: 'აჭარული ხაჭაპურია. კვერცხი არაფერს ცვლის.' }] },
        { kind: 'gesture', who: 'player', name: 'nod', wait: true },
        { kind: 'face', who: 'tako', to: null },
      ],
    },
  ],
};
