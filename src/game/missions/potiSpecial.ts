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
  title: 'ფოთიდან ჩამოყვანილი',
  giver: T,
  pays: 400,
  opens: ['tako'],
  offer: {
    // Switched off for now (the user, 12 Dec 2026): Tako does not ring after mission 1 while the chairs story's opening is built.
    off: true,
    after: ['welcome-home'],
    // She rings about something else (whether a car should have a name) and gets to the job last.
    // (Voiced 11 Dec 2026 in ElevenLabs, Text to Dialogue: npm run add:voice cut the take into poti-special/call-1 … 6;
    // the drive call and the garage scene likewise, drive-1 … 6 and garage-1 … 6.)
    call: [
      { speaker: T, text: 'სანდრო. მანქანას სახელს არქმევ?', voice: 'poti-special/call-1' },
      { speaker: S, text: 'რომელ მანქანას?', voice: 'poti-special/call-2' },
      { speaker: T, text: 'ნებისმიერს. მამაჩემი თავის ვოლგას მარგოს ეძახდა. დედაჩემს მარგო ერქვა? არა.', voice: 'poti-special/call-3' },
      { speaker: S, text: 'და ვინ იყო მარგო?', voice: 'poti-special/call-4' },
      { speaker: T, text: 'ეგ კითხვა ოცი წელია არავის დაუსვამს და შენც ნუ დასვამ.', voice: 'poti-special/call-5' },
      { speaker: T, text: 'უნივერსიტეტთან მანქანა დგას, ფოთიდან ჩამოიყვანეს. გარაჟში მომიყვანე. მთელი.', voice: 'poti-special/call-6' },
    ],
    callAgain: [
      { speaker: T, text: 'მანქანა ისევ უნივერსიტეტთან დგას. წადი.' },
    ],
  },
  cars: [{ id: 'poti', model: 'taxi', at: DROP, heading: 250, condition: 0.82, faults: { pull: -0.018, brakes: 0.45, wipers: true, miles: true } }],
  people: [{ who: 'tako' }],
  steps: [
    { kind: 'enter', car: 'poti', text: 'ჩაჯექი უნივერსიტეტის წინ მდგარ მანქანაში' },
    { kind: 'say', lines: [{ speaker: 'მანქანა', text: 'Welcome back, Brenda.' }] },
    { kind: 'timer', seconds: 360, fail: 'თაკომ ლოდინი შეწყვიტა. მანქანა ევაკუატორიან კაცს მიჰყიდა.' },
    { kind: 'keep', car: 'poti', above: 0.6, fail: 'მთელი აღარ არის. ასეთს თაკო არ ჩაიბარებს.' },
    { kind: 'checkpoint', name: 'the wheel' },
    // On the way he rings her: the car has a name already, and it is his.
    { kind: 'call', from: T, out: true, over: true, lines: [
      { speaker: S, text: 'თაკო. ამას სახელი უკვე ჰქვია. ბრენდა.', voice: 'poti-special/drive-1' },
      { speaker: T, text: 'მანქანას?', voice: 'poti-special/drive-2' },
      { speaker: S, text: 'არა. მე. მანქანა მე მეძახის ბრენდას.', voice: 'poti-special/drive-3' },
      { speaker: T, text: 'ესე იგი პატრონი უყვარდა. კარგი ნიშანია.', voice: 'poti-special/drive-4' },
      { speaker: S, text: 'პატრონმა ზღვაში ჩააგდო.', voice: 'poti-special/drive-5' },
      { speaker: T, text: 'მარგოც ორჯერ ჩავარდა მტკვარში. სიყვარული ეგეთია.', voice: 'poti-special/drive-6' },
    ] },
    { kind: 'deliver', car: 'poti', at: 'tako', text: 'მიიყვანე თაკოს გარაჟში, ზიანის გარეშე', reach: 6 },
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
        { kind: 'say', lines: [{ speaker: T, text: 'აბა, როგორია ჩვენი გოგო?', voice: 'poti-special/garage-1' }] },
        // On him, past her.
        { kind: 'face', who: 'tako', to: 'player' },
        { kind: 'shot', look: 'player', about: 'tako', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'gesture', who: 'player', name: 'talk-with-hands-open' },
        { kind: 'say', lines: [
          { speaker: S, text: 'საწმენდები თავისით ირთვება, მუხრუჭი ლოცვით მუშაობს და ბარდაჩოკში წყალმცენარეებია.', voice: 'poti-special/garage-2' },
        ] },
        { kind: 'gesture', who: 'player', name: null },
        // On her, past him.
        { kind: 'shot', look: 'tako', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'gesture', who: 'tako', name: 'shrug' },
        { kind: 'say', lines: [{ speaker: T, text: 'ხასიათი აქვს. ხასიათიანი მანქანა ძვირად იყიდება.', voice: 'poti-special/garage-3' }] },
        { kind: 'gesture', who: 'tako', name: 'hand-over-object' },
        { kind: 'say', lines: [{ speaker: T, text: 'ოთხასი. და ამიერიდან, მანქანას რომ გააფუჭებ, ჩემთან მოგყავს.', voice: 'poti-special/garage-4' }] },
        { kind: 'gesture', who: 'tako', name: null },
        // And back to what her call began with.
        { kind: 'shot', look: 'player', about: 'tako', front: -1.5, side: -0.95, up: 1.65, height: 1.45 },
        { kind: 'say', lines: [{ speaker: S, text: 'რას დაარქმევ?', voice: 'poti-special/garage-5' }] },
        { kind: 'shot', look: 'tako', about: 'player', front: -1.5, side: 0.95, up: 1.7, height: 1.4 },
        { kind: 'say', lines: [{ speaker: T, text: 'არაფერს. გასაყიდ მანქანას სახელს არ არქმევენ. მიეჩვევი.', voice: 'poti-special/garage-6' }] },
        { kind: 'gesture', who: 'player', name: 'nod', wait: true },
        { kind: 'face', who: 'tako', to: null },
      ],
    },
  ],
};
