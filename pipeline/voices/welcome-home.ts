// Mission 1, "Welcome Home": the lines as they stand in src/game/missions/welcomeHome.ts (12 Dec 2026, the chairs story), each with
// a note on how it is said. npm run voice -- welcome-home makes one take per scene and cuts it into the clips.
import type { Script } from './cast.ts';

export const script: Script = {
  // At the bus stop: Gizha by his car, Sandro just off the bus.
  stop: [
    ['gizha', '[cheerful, teasing] აბა, გაწურე ევროპა?'],
    ['sandro', '[dryly] ევროპამ გამწურა.'],
    ['gizha', '[sighs] შენ დაჯექი, მე ნერვები აღარ მაქვს.'],
  ],
  // In the car, Sandro driving.
  road: [
    ['gizha', '[curious] მართლა რას აკეთებდი იქ?'],
    ['sandro', '[flatly] საწყობი. ყუთები. ერთი ყუთი აქედან იქით, მეორე იქიდან აქეთ.'],
    ['gizha', '[incredulous] და ამაში ფულს იხდიან?'],
    ['sandro', 'იხდიან. მერე ბინის ქირაში უკან მიაქვთ.'],
    ['gizha', '[amused] ანუ ყუთი შენ იყავი.'],
  ],
  // His mother rings; Gizha, beside him, cannot keep quiet.
  call: [
    ['nana', '[worried] სანდრო, ჩამოხვედი?'],
    ['sandro', 'ჩამოვედი, დედა.'],
    ['nana', 'ჭამე რამე?'],
    ['sandro', '[patiently] კი, დედა, არ მშია.'],
    ['nana', '[matter-of-fact] ბებიაშენი გელოდება. დილიდან ეზოში ზის და არ დგება.'],
    ['sandro', '[puzzled] რატომ ეზოში?'],
    ['nana', '[briskly, a little annoyed] ავეჯს ვცვლი. ძველ სკამებს ვყიდი, ის კი ბოლოზე ზის.'],
    ['nana', 'ვინ დაგხვდა?'],
    ['sandro', '[hesitates] ტაქსით მოვდივარ.'],
    ['nana', 'კარგი. ოღონდ იმ გიოს მანქანაში არ ჩაჯდე. გიჟივით დაჰყავს.'],
    ['gizha', '[indignant] საჭესთან არც ვზივარ.'],
    ['nana', '[suspicious] ვინ არის მანდ?'],
    ['sandro', '[quickly] რადიოა, დედა.'],
  ],
  // At the yard gate: Bondo the mover, a chair in his arms, cannot open it; Sandro holds it for him. Then Tsitso, who sees everything.
  yard: [
    ['bondo', '[polite, a little out of breath, carrying something] ბოდიში, გამატარეთ.'],
    ['bondo', '[warmly, sincere] მადლობა. კარს იშვიათად მიჭერენ.'],
    ['tsitso', '[delighted] სანდრიკა! [concerned] გამხდარხარ. იქ არ გაჭმევდნენ?'],
    ['sandro', '[politely] გამარჯობა, ციცო დეიდა.'],
    ['tsitso', '[nosy] ცოლი არ მოიყვანე? ერთი წელი იყავი.'],
    ['gizha', '[mock serious] ციცო დეიდა, ფულიც არ ჩამოუტანია.'],
    ['tsitso', '[sharply] შენ გაჩუმდი. შენც უცოლო ხარ.'],
    ['tsitso', '[gossiping, disapproving] დედაშენი ავეჯს ყიდის. ახალი თეთრია. [with distaste] საავადმყოფოსავით.'],
  ],
  // What plays in Bondo's ears (heard thin and quiet in the game, by the `leak` step: the clips are not named on the
  // subtitles' lines, which is why the words here have no quotation marks). The third goes round under the whisper.
  podcast: [
    ['podcast', '[calm, smug, slow] წარმატებას მოთმინება უყვარს.'],
    ['podcast', '[meaningful pause between sentences] მოუსმინე სხვას. სხვამ ყოველთვის იცის რაღაც, რაც შენ არ იცი.'],
    ['podcast', '[soothing, slow] ყოველი დილა ახალი შესაძლებლობაა. ჩაისუნთქე. ამოისუნთქე. და გაიმეორე: მე მეტს ვიმსახურებ.'],
  ],
  // In the yard: the grandmother on the last chair tells Sandro, in a whisper the mover behind her hears.
  chair: [
    ['bebo', '[commanding, dry] სანდრო. მოდი ახლოს. [lower] კიდევ ახლოს.'],
    ['sandro', '[warmly] ბებო, როგორ ხარ?'],
  ],
  dying: [
    ['bebo', '[flatly, matter-of-fact] ვკვდები.'],
    ['sandro', '[dryly, patient] თხუთმეტი წელია კვდები.'],
    ['bebo', '[whispering, urgent] ახლა მართლა. მომისმინე. ბაბუაშენი ღარიბი კაცი არ იყო.'],
    ['sandro', '[amused, gently] ბებო, ბაბუას „მოსკვიჩი“ ჰყავდა.'],
  ],
  // (The same scene, in shorter takes: a long one seldom comes back with a clean pause after every line.)
  stones: [
    ['bebo', '[whispering, proud] იმიტომ, რომ ჭკვიანი იყო. ყველაფერი ქვებად აქცია. ბრილიანტებად.'],
    ['bebo', '[whispering, with relish] ოთხმოცდაშვიდში რომ მოვიდნენ, ორი დღე ეძებეს. ვერ იპოვეს.'],
    ['sandro', '[humouring her] და სად არის?'],
    ['bebo', '[whispering, slowly] სკამში. დასაჯდომში ჩაკერა. იმ სკამში, რომელზეც თვითონ იჯდა.'],
    ['sandro', '[startled, half believing] რას ამბობ ბებო, დედამ იცის?'],
    ['bebo', '[scornful] დედაშენმა? სადილამდე მთელ ვაკეს ეცოდინება.'],
  ],
  gift: [
    ['bebo', '[relieved, aloud, contented] აი, ახლა მშვიდად ვარ. [kindly, to the mover] წაიღე, შვილო.'],
    ['bondo', '[polite, humble] ბოდიში. დიდი მადლობა, ქალბატონო.'],
    ['bondo', '[warmly, sincere] ძალიან თავაზიანი ხართ.'],
  ],
  which: [
    ['sandro', '[out of breath, anxious] ბებო... რომელი სკამი იყო?'],
    ['bebo', '[calmly, as if obvious] რომელზეც ბაბუაშენი იჯდა.'],
    ['sandro', '[dismayed] თორმეტივე ერთნაირია.'],
    ['bebo', '[long pause] [serene, dry] ბაბუაშენი არჩევდა.'],
  ],
  // Outside the gate: Sandro tells Gizha, who at once has a plan (short takes again). Gizha is a charming schemer,
  // pleased by difficulty, sure of himself.
  tell: [
    ['sandro', '[urgent, low] გიჟა, ის ფურგონი უნდა დავეწიოთ.'],
    ['gizha', '[lazy, teasing] რატომ? სკამი დაგრჩა?'],
    ['sandro', '[low, flat] სკამში ბრილიანტებია.'],
    ['gizha', '[stops, quietly] სერიოზულად?'],
  ],
  plan: [
    ['sandro', '[low, quick] ბაბუაჩემმა ჩაკერა. ბებომ ახლა მითხრა.'],
    ['gizha', '[eager] რომელ სკამში?'],
    ['sandro', '[helpless] არ ვიცით. თორმეტია.'],
    ['gizha', '[delighted, smooth, like a man taking charge] მაშინ თორმეტივეს წამოვიღებთ. ლამაზად, ხმაურის გარეშე.'],
  ],
  who: [
    ['sandro', '[reasonable, a little alarmed] ჯერ ვიკითხოთ. იქნებ მოგვყიდონ.'],
    ['gizha', '[generous, grand] შენ იკითხე. მე ვიქნები ის, ვისაც უარს ვერ ეუბნებიან.'],
    ['sandro', '[puzzled] ვინ?'],
    ['gizha', '[cheerful, untroubled] ჯერ არ ვიცი. პატრონს რომ ვნახავ, მაშინ გავიგებ.'],
  ],
  // At Temo's bench: the old man remembers the grandfather, and wonders why he is asked.
  temo: [
    ['sandro', '[casual, a little too casual] თემო ძია, ბაბუაჩემი გახსოვს?'],
    ['temo', '[warm, slow, amused] ვახტანგი? ვის არ ახსოვს. ნახევარი ვაკე მის ფეხსაცმელში დადიოდა.'],
    ['sandro', '[carefully] მართლა ეძებდნენ?'],
    ['temo', '[slow, with relish] ორი დღე. იატაკი აყარეს. ვერაფერი იპოვეს.'],
  ],
  thesis: [
    ['temo', '[musing, then sharp] მას მერე ყველა კითხულობს, სად წავიდა. შენ რატომ მეკითხები?'],
    ['sandro', '[too quickly] ისე.'],
    ['gizha', '[smooth, helpful, lying] დისერტაციას წერს. ვაკის ხელოსნებზე.'],
    ['temo', '[long pause] [dry, not believing a word] დისერტაციას. კარგი.'],
  ],
};
