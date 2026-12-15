// Step S4.2: passenger types. Most passengers are plain; some are in a hurry, some want to sleep, some want to
// talk, some are in a good mood, and at night some are drunk. Each says so as they get in (one opening line), and
// it changes how they must be driven and what they give for it. The lines are in Georgian, a first draft.
import type { Manner } from './index.ts';
import type { Story } from './types.ts';

export type Kind = 'plain' | 'hurry' | 'sleepy' | 'talkative' | 'generous' | 'drunk';

/** How a kind of passenger takes the ride. */
export interface Ways {
  /** What the meter says of them (English, like the rest of the screen). */
  tag: string;
  /** Braking is remarked on from this share of the usual hardness; `strict`: every such remark costs a star, the first too. */
  brake: number;
  strict: boolean;
  /** Speed is remarked on from this many km/h over the limit. */
  over: number;
  /** The ride is too long past this many times what the way should take in town, and `grace` seconds more. */
  slow: number;
  grace: number;
  /** They tell a story, if they have one. */
  story: boolean;
  /** Mood added at the end for a ride as they wanted it (it becomes the tip). */
  thanks: number;
}

export const KINDS: Record<Kind, Ways> = {
  plain: { tag: '', brake: 1, strict: false, over: 20, slow: 1.7, grace: 40, story: true, thanks: 0 },
  // In a hurry: speed does not trouble them, the clock does, and they have no mind for stories. In time, they tip well; late, a star goes (two when much late).
  hurry: { tag: 'In a hurry', brake: 1, strict: false, over: 45, slow: 1.1, grace: 10, story: false, thanks: 2 },
  // Wants to sleep: a soft ride and no talk. Any hard stop wakes them.
  sleepy: { tag: 'Wants to sleep: drive gently', brake: 0.7, strict: true, over: 15, slow: 2, grace: 60, story: false, thanks: 1 },
  // Wants to talk: answering pleases them, silence does not.
  talkative: { tag: 'Wants to talk', brake: 1, strict: false, over: 20, slow: 1.7, grace: 40, story: true, thanks: 0 },
  // In a good mood: a tip whatever happens (unless the ride was bad).
  generous: { tag: 'In a good mood', brake: 1, strict: false, over: 20, slow: 1.7, grace: 40, story: true, thanks: 2 },
  // Drunk (at night): jolts make them sick, and the back seat is the driver's to clean. A smooth ride home is paid well.
  drunk: { tag: 'Drunk: drive gently', brake: 0.7, strict: false, over: 15, slow: 2.2, grace: 60, story: false, thanks: 2 },
};

/**
 * Who gets into the taxi: the share of each kind by day, in the morning rush (`rush`: hours 7 to 10) and at night
 * (`night`: from 22 on), the rest being plain. The old are never drunk. A drunk passenger is sick after `jolts`
 * remarks on the driving, and cleaning the seat costs `cleaning` lari. (The numbers are a first guess.)
 */
export const SHARES: Record<'day' | 'rush' | 'night', Partial<Record<Kind, number>>> = {
  day: { hurry: 0.15, sleepy: 0.08, talkative: 0.15, generous: 0.1 },
  rush: { hurry: 0.4, sleepy: 0.15, talkative: 0.08, generous: 0.07 },
  night: { drunk: 0.4, sleepy: 0.15, talkative: 0.1, generous: 0.1, hurry: 0.05 },
};
export const DRUNK = { jolts: 2, cleaning: 30 };

/** One of the kinds for somebody getting in at an hour of the clock (`roll`: 0 to 1). */
export function kindAt(hour: number, manner: Manner, roll: number): Kind {
  const shares = SHARES[hour >= 22 || hour < 5 ? 'night' : hour >= 7 && hour < 10 ? 'rush' : 'day'];
  for (const [kind, share] of Object.entries(shares) as [Kind, number][]) {
    if ((roll -= share) >= 0) continue;
    return kind === 'drunk' && manner === 'elder' ? 'plain' : kind;
  }
  return 'plain';
}

/** What they say as they get in, after the greeting. */
export const OPENERS: Record<Exclude<Kind, 'plain'>, Record<Manner, string[]>> = {
  hurry: {
    elder: ['შვილო, ექიმთან მაგვიანდება. ცოტა ჩქარა, თუ შეიძლება.', 'მატარებელზე მაგვიანდება, შვილო, იჩქარე.'],
    adult: ['ძალიან მაგვიანდება. თუ შეიძლება, სწრაფად.', 'შეხვედრაზე ვაგვიანებ, გთხოვთ, იჩქარეთ.'],
    young: ['გამოცდაზე მაგვიანდება, ძმაო, გააქანე!', 'მაგვიანდება, ცოტა სწრაფად, რა.'],
  },
  sleepy: {
    elder: ['ცოტას ჩავთვლემ, შვილო. ნელა წადი.', 'წნევა მაქვს, შვილო. მშვიდად ატარე.'],
    adult: ['ღამის ცვლიდან მოვდივარ. ცოტას დავიძინებ, ნელა წადით, გთხოვთ.', 'თავი მისკდება. თუ შეიძლება, მშვიდად ატარეთ.'],
    young: ['მთელი ღამე არ მძინებია. მისვლამდე დავიძინებ, ნელა წადი, რა.', 'ძილი მინდა. ორმოებს თუ აუვლი, მადლობელი ვიქნები.'],
  },
  talkative: {
    elder: ['რა კარგია, ახალგაზრდა მძღოლი! მოდი, ვისაუბროთ, გზა მოკლე მოგვეჩვენება.', 'ჩუმად ჯდომა არ მიყვარს, შვილო. ცოტა ვილაპარაკოთ.'],
    adult: ['არ გეწყინებათ, თუ ვილაპარაკებ? სიჩუმე არ მიყვარს.', 'მთელი დღე ხმა არავისთვის გამიცია. ცოტა ვილაპარაკოთ.'],
    young: ['ჩუმად ჯდომას ვერ ვიტან. მოდი, ვილაპარაკოთ.', 'ტელეფონი დამიჯდა, ასე რომ შენ უნდა გამართო.'],
  },
  generous: {
    elder: ['დღეს პენსია ავიღე, შვილო. კარგ ხასიათზე ვარ.', 'შვილიშვილი შემეძინა! დღეს ყველას ვუღიმი.'],
    adult: ['დღეს კარგი დღე მაქვს. ხელფასი მომიმატეს.', 'დღეს ყველაფერი გამომდის. კარგ ხასიათზე ვარ.'],
    young: ['გამოცდა ჩავაბარე! დღეს მე ვპატიჟებ.', 'დღეს ჩემი დღეა, ძმაო.'],
  },
  drunk: {
    elder: [],
    adult: ['ოოო, შეფ... სახლში წამიყვანე. ოღონდ ნელა, თავბრუ მეხვევა.', 'ცოტა დავლიე. ცოტა... ნელა წადით, გთხოვთ.'],
    young: ['ძმაო... ნელა წადი, რა. ცოტა ცუდად ვარ.', 'ვაა, ტაქსი! სახლში, ძმაო. ოღონდ ნუ მანჯღრევ.'],
  },
};

/** What they say on getting out: when the ride was as they wanted it, and when it was not. */
export const ENDINGS: Record<Exclude<Kind, 'plain' | 'talkative'>, { good: string[]; bad: string[] }> = {
  hurry: { good: ['მოვასწარით! დიდი მადლობა.', 'დროზე მოვედით. გაიხარეთ!'], bad: ['დამაგვიანდა...', 'გვიანია უკვე. ეჰ.'] },
  sleepy: { good: ['უკვე მოვედით? კარგად მეძინა, მადლობა.', 'ვერც გავიგე, როგორ მოვედით. მადლობა.'], bad: ['თვალი ვერ მოვხუჭე.', 'ასე ძილი არ გამოვა.'] },
  generous: { good: ['ხურდა დაიტოვეთ.', 'ეს თქვენ, ყავისთვის.'], bad: ['ნახვამდის.'] },
  drunk: { good: ['შენ ნამდვილი კაცი ხარ. ხურდა შენი იყოს.', 'ძმა ხარ. ხურდა არ მინდა.'], bad: ['უი... ბოდიში, ძმაო. ცუდად გავხდი.', 'ბოდიში... სავარძელი... ბოდიში.'] },
};

/** What somebody drunk says on the way, to nobody in particular. */
export const RAMBLES = ['იცი, რა კარგი ხალხი ვართ ჩვენ?', 'თამადა ისეთი იყო... ცხრა სადღეგრძელო დავლიე. ცხრა!', 'სახლში არ უთხრა, რომ დავლიე.', 'ეს ქუჩა ადრე სხვანაირი იყო. ან მე ვიყავი სხვანაირი.'];

const EVERYBODY = ['woman-trench', 'man-leather', 'grandma', 'student', 'woman-blazer', 'grandpa', 'girl-puffer', 'man-tracksuit'];
/** Small talk: what somebody who wants to talk asks when they have no story of their own to tell. It can come again. */
export const CHATS: Story[] = [
  {
    id: 'chat-traffic', title: 'Small talk: the traffic', who: EVERYBODY,
    beats: [
      { ask: 'რა საცობებია დღეს, არა? ყოველდღე ასე გიწევთ?', replies: [
        { text: 'შევეჩვიე. საცობში მაინც ვისვენებ.', mood: 1, then: [{ say: 'მე ვერ გავძლებდი. მოთმინება გქონიათ.' }] },
        { text: 'ჰო.', then: [{ say: 'გასაგებია. ბევრს არ ლაპარაკობთ.' }] },
      ] },
    ],
  },
  {
    id: 'chat-khinkali', title: 'Small talk: khinkali', who: EVERYBODY,
    beats: [
      { ask: 'ერთი რამ მითხარით: ხინკალი ქალაქური თუ მთიულური?', replies: [
        { text: 'მთიულური, რა თქმა უნდა.', mood: 1, then: [{ say: 'აი! ამაზე სახლში ოცი წელია ვკამათობთ.' }] },
        { text: 'ქალაქური. მწვანილით.', mood: 1, then: [{ say: 'ჩემიანი ყოფილხართ. ამაზე სახლში ოცი წელია ვკამათობთ.' }] },
      ] },
    ],
  },
  {
    id: 'chat-work', title: 'Small talk: the job', who: EVERYBODY,
    beats: [
      { ask: 'დიდი ხანია, რაც ტაქსიზე მუშაობთ?', replies: [
        { text: 'ახალი დაწყებული ვარ.', then: [{ say: 'არ გეტყობათ. კარგად ატარებთ.' }] },
        { text: 'საკმარისად, რომ ყველა ორმო ვიცოდე.', mood: 1, then: [{ say: 'ჰა-ჰა! ეგ თბილისში დიდი ცოდნაა.' }] },
      ] },
    ],
  },
];
