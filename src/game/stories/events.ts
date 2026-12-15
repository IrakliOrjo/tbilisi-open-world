// Step S5.3: what is said when something happens on a ride (events.ts): the passenger changes where they are going,
// asks the driver to wait a moment, has left their wallet at home, comes back for a phone, or rides with somebody
// they are arguing with. In Georgian, a first draft for the user to refine; nothing here is voiced.
import type { Manner } from './index.ts';
import type { Reply, Story } from './types.ts';

/** The passenger has changed their mind about where to go (the app already has the new place). */
export const REDIRECT: { ask: Record<Manner, string>; replies: Reply[]; after: Record<Manner, string[]> } = {
  ask: {
    elder: 'შვილო, გადავიფიქრე: ჯერ ჩემს დასთან უნდა შევიარო. მისამართი აპში შევცვალე. წამიყვან?',
    adult: 'უკაცრავად, გეგმა შემეცვალა. მისამართი აპში შევცვალე. იქ წამიყვანთ?',
    young: 'უი, მეგობრებმა ადგილი შეცვალეს. აპში ახალი მისამართი ჩავწერე. წამიყვან?',
  },
  replies: [
    { text: 'რა პრობლემაა, წავედით.', mood: 1 },
    { text: 'კარგი. ოღონდ მრიცხველი ითვლის.' },
  ],
  // What they say back to each answer.
  after: {
    elder: ['გაიხარე, შვილო.', 'ვიცი, შვილო, ვიცი.'],
    adult: ['დიდი მადლობა.', 'ვიცი, რა თქმა უნდა.'],
    young: ['მაგარი ხარ, მადლობა!', 'ვიცი, ვიცი.'],
  },
};

/** "Wait here two minutes." */
export const WAIT: { ask: Record<Manner, string>; replies: Reply[]; yes: string; no: string; back: string[]; label: string } = {
  ask: {
    elder: 'შვილო, სადმე აქ გამიჩერე ორი წუთით: აფთიაქში წამალს ვიყიდი და ახლავე მოვალ. დამელოდები?',
    adult: 'სადმე აქ გამიჩერეთ ორი წუთით, თუ შეიძლება: ბანკომატთან მივალ და ახლავე დავბრუნდები. დამელოდებით?',
    young: 'სადმე აქ გამიჩერე ორი წუთით, რა: მაღაზიაში შევირბენ და ახლავე მოვალ. დამელოდები?',
  },
  replies: [
    { text: 'კარგი, დაგელოდებით.' },
    { text: 'ვერ გავჩერდები, ბოდიში.', mood: -1 },
  ],
  yes: 'მადლობა. სადაც მოხერხდება, იქ.',
  no: 'კარგი, არა უშავს.',
  back: ['მოვედი. მადლობა, რომ დამელოდეთ.', 'ბოდიში, რიგი იყო. მადლობა, რომ დამელოდეთ.'],
  label: 'Waiting',
};

/** The wallet is at home. */
export const WALLET: {
  say: Record<Manner, string>; ask: string; replies: Reply[];
  fetch: string; back: string; later: string; gift: Record<Manner, string>;
  reviews: { later: string; gift: string };
} = {
  say: {
    elder: 'ვაიმე, შვილო... საფულე სახლში დამრჩენია.',
    adult: 'უი... საფულე სახლში დამრჩენია. რა სირცხვილია.',
    young: 'ვაა... საფულე სახლში დამრჩა.',
  },
  ask: 'რა ვქნათ?',
  replies: [
    { text: 'ადით, მოიტანეთ. აქ დაგელოდებით.' },
    { text: 'მერე გადმომირიცხეთ.' },
    { text: 'არა უშავს, ჩემი საჩუქარი იყოს.', mood: 3 },
  ],
  fetch: 'ახლავე ჩამოვალ!',
  back: 'აი, ინებეთ. ბოდიში, რომ გალოდინეთ.',
  later: 'აუცილებლად გადმოგირიცხავთ, დღესვე!',
  gift: {
    elder: 'რას ამბობ, შვილო! ღმერთმა გაგახაროს.',
    adult: 'რას ამბობთ! დიდი მადლობა, არ დაგივიწყებთ.',
    young: 'სერიოზულად? მაგარი ადამიანი ხარ!',
  },
  reviews: {
    later: 'საფულე სახლში დამრჩა და მენდო. მერე გადავურიცხე.',
    gift: 'საფულე სახლში დამრჩა და ფული არ აიღო. ოქროს ადამიანია.',
  },
};

/** A phone left on the back seat. */
export const PHONE: { thanks: Record<Manner, string>; reviews: { back: string; kept: string } } = {
  thanks: {
    elder: 'ვაიმე, შვილო, გაიხარე! მეგონა, დავკარგე.',
    adult: 'დიდი მადლობა! მეგონა, აღარ ვნახავდი.',
    young: 'ვაა, გადამარჩინე! მთელი ცხოვრება მანდ მაქვს.',
  },
  reviews: {
    back: 'ტელეფონი მანქანაში დამრჩა და უკან მომიტანა. პატიოსანი მძღოლია.',
    kept: 'ტელეფონი მანქანაში დამრჩა და მძღოლმა არ დამიბრუნა.',
  },
};

/** Who rides with whom (the people of the street: folders of public/characters). */
export const PARTNERS: Record<string, string> = {
  grandma: 'grandpa', grandpa: 'grandma',
  'woman-trench': 'man-leather', 'man-leather': 'woman-trench',
  'woman-blazer': 'man-tracksuit', 'man-tracksuit': 'woman-blazer',
  'girl-puffer': 'student', student: 'girl-puffer',
};

/**
 * Two people arguing all the way: the one who asked for the ride (they pay, and they rate), and `other`. Each drags
 * the driver in once. `who` is left empty: these are given to a ride, not picked by who is riding.
 */
export const COUPLES: Record<Manner, Story[]> = {
  elder: [
    {
      id: 'couple-gas', title: 'A couple: is the gas off?', who: [],
      beats: [
        { say: 'გაზი გამორთე?' },
        { say: 'გამოვრთე.', by: 'other' },
        { say: 'დარწმუნებული ხარ?' },
        { say: 'ორმოცი წელია გაზს ვრთავ. დარწმუნებული ვარ.', by: 'other' },
        { say: 'შარშანაც დარწმუნებული იყავი, და ჩაიდანი დაიწვა.' },
        { say: 'ის ჩაიდანი ძველი იყო.', by: 'other' },
        { ask: 'შვილო, შენ რას იტყვი: დავბრუნდეთ და შევამოწმოთ?', replies: [
          { text: 'თუ გინდათ, დავბრუნდეთ.', mood: 1, then: [{ say: 'არა, შვილო, წავიდეთ. უბრალოდ მინდოდა, ვინმე ჩემს მხარეს ყოფილიყო.' }] },
          { text: 'გამორთული იქნება, ნუ ღელავთ.', then: [{ say: 'აი, გაიგე? ახალგაზრდამაც იცის.', by: 'other' }] },
        ], silent: [{ say: 'დუმს. ჭკვიანი ბიჭია.', by: 'other' }] },
        { say: 'მეზობელს დავურეკავ, შეამოწმებს.', by: 'other' },
        { say: 'მეზობელს გასაღები არ აქვს.' },
        { say: 'აქვს. შარშან მივეცი, ჩაიდნის მერე.', by: 'other' },
      ],
      end: 'გაიხარე, შვილო. სახლი თუ დაიწვა, შენი ბრალი არ იქნება.',
      cut: 'გაიხარე, შვილო. ჩვენ სახლში გავაგრძელებთ.',
    },
  ],
  adult: [
    {
      id: 'couple-keys', title: 'A couple: late because of the keys', who: [],
      beats: [
        { say: 'ხომ გითხარი, ადრე გამოვსულიყავით.' },
        { say: 'მე მზად ვიყავი. შენ ნახევარი საათი გასაღებს ეძებდი.', by: 'other' },
        { say: 'გასაღებს იმიტომ ვეძებდი, რომ შენ სადღაც გადადე.' },
        { say: 'მე არაფერი გადამიდია. იქ იდო, სადაც შენ დადე.', by: 'other' },
        { ask: 'მძღოლო, თქვენ თქვით: ვინ არის დამნაშავე, ვინც კარგავს თუ ვინც ალაგებს?', replies: [
          { text: 'ვინც კარგავს.', mood: -1, then: [{ say: 'აი! გაიგე? უცხო ადამიანიც კი ხედავს.', by: 'other' }] },
          { text: 'ვინც ალაგებს.', mood: 1, then: [{ say: 'გმადლობთ! აი, ჭკვიანი ადამიანი.' }] },
          { text: 'მე მხოლოდ გზას ვუყურებ.', then: [{ say: 'ჭკვიანია. ორივეზე ჭკვიანი.', by: 'other' }] },
        ], silent: [{ say: 'დუმს. სწორადაც იქცევა.', by: 'other' }] },
        { say: 'კარგი, ნუ ვიჩხუბებთ. მაინც უჩვენოდ არ დაიწყებენ.', by: 'other' },
        { say: 'დაიწყებენ. და ხაჭაპურსაც შეჭამენ.' },
      ],
      end: 'მადლობა. და ბოდიში ხმაურისთვის.',
      cut: 'მადლობა. და ბოდიში ხმაურისთვის.',
    },
    {
      id: 'couple-route', title: 'A couple: the other way is shorter', who: [],
      beats: [
        { say: 'აქედან რატომ მივდივართ? მეორე გზით უფრო მოკლეა.', by: 'other' },
        { say: 'მძღოლმა იცის, საიდან წავიდეს.' },
        { say: 'მძღოლს ნავიგატორი ატარებს. მე ამ ქალაქში დავიბადე.', by: 'other' },
        { say: 'ამ ქალაქში დაიბადე და მაინც სულ იკარგები.' },
        { say: 'ერთხელ დავიკარგე. ერთხელ! ისიც ბათუმში.', by: 'other' },
        { ask: 'ბოდიშს გიხდით მის მაგივრად. ხომ სწორად მივდივართ?', replies: [
          { text: 'სწორად მივდივართ.', mood: 1, then: [{ say: 'კარგი, კარგი. ვნახოთ, როდის მივალთ.', by: 'other' }] },
          { text: 'შეიძლება, მეორე გზაც კარგი იყოს.', mood: -1, then: [{ say: 'აი! ბოლოს და ბოლოს ვიღაცამ მომისმინა.', by: 'other' }, { say: 'ნუ აქეზებთ, გთხოვთ.' }] },
        ], silent: [{ say: 'არ გვპასუხობს. მოვაბეზრეთ თავი.' }] },
        { say: 'უკან მე წაგიყვან. ჩემი გზით.', by: 'other' },
        { say: 'უკან ფეხით წამოვალ.' },
      ],
      end: 'მადლობა. სწორი გზა იყო.',
      cut: 'მადლობა. სწორი გზა იყო.',
    },
  ],
  young: [],
};
// (The young argue as the grown do.)
COUPLES.young = COUPLES.adult;
