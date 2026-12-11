// Mission 1, "Welcome Home": the lines as they stand in src/game/missions/welcomeHome.ts (11 Dec 2026), each with
// a note on how it is said. npm run voice -- welcome-home makes one take per scene and cuts it into the clips.
// (Lasha's message at the end is read, not heard.)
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
    ['nana', 'ვინ დაგხვდა?'],
    ['sandro', '[hesitates] ტაქსით მოვდივარ.'],
    ['nana', 'კარგი. ოღონდ იმ გიოს მანქანაში არ ჩაჯდე. გიჟივით დაჰყავს.'],
    ['gizha', '[indignant] საჭესთან არც ვზივარ.'],
    ['nana', '[suspicious] ვინ არის მანდ?'],
    ['sandro', '[quickly] რადიოა, დედა.'],
  ],
  // In the yard: Tsitso, who sees everything.
  yard: [
    ['tsitso', '[delighted] სანდრიკა! [concerned] გამხდარხარ. იქ არ გაჭმევდნენ?'],
    ['sandro', '[politely] გამარჯობა, ციცო დეიდა.'],
    ['tsitso', '[nosy] ცოლი არ მოიყვანე? ერთი წელი იყავი.'],
    ['gizha', '[mock serious] ციცო დეიდა, ფულიც არ ჩამოუტანია.'],
    ['tsitso', '[sharply] შენ გაჩუმდი. შენც უცოლო ხარ.'],
  ],
  // At Temo's bench: Bondo comes with word of the debt, and Temo sends him away politely.
  bench: [
    ['temo', '[warmly] აი, ჩვენი ბიჭიც. მოდი, გვერდით დამიჯექი.'],
    ['sandro', '[respectfully] როგორ ხარ, თემო ძია?'],
    ['temo', 'მე რა მიჭირს. შენ მომიყევი.'],
    ['bondo', '[calm, polite] სანდრო გელოვანი? ბონდო ვარ, რეზოსგან. კეთილი იყოს შენი ჩამოსვლა.'],
    ['sandro', '[flatly] რამდენია?'],
    ['bondo', 'რვა ათასი. პლუს პროცენტი.'],
    ['temo', '[calm, firm] ბონდო, ბიჭი დღეს ჩამოვიდა. რეზოს უთხარი, დაიცდის.'],
    ['bondo', '[respectfully] რა თქმა უნდა, თემო ძია. კვირაში ერთხელ გამოვივლი.'],
    ['gizha', '[quietly, impressed] ეს რა ზრდილობიანია, ძმაო.'],
    ['temo', '[reassuring] ნუ ღელავ. შენ აქ ხარ, დანარჩენი მოგვარდება.'],
  ],
};
