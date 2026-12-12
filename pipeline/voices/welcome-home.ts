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
};
