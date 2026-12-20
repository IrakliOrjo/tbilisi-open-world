import type { Story } from './types.ts';

/**
 * Funny without meaning to be: Jaba, out of the casino at dawn, tells the driver how he lost his money, his wages and
 * his brother-in-law's car, and is sure his system was right. Told only by a man in a leather jacket the app calls
 * Jaba (20 Dec 2026). Voiced (npm run voice -- jaba): he with the Jaba voice, the driver with Sandro's.
 */
export const jaba: Story = {
  id: 'jaba',
  title: 'Jaba and the system',
  who: ['man-leather'],
  name: ['Jaba', 'ჯაბა'],
  beats: [
    { say: 'ძმაო, ფანჯარა ცოტა ჩამიწიე, რა. ჰაერი მჭირდება.', voice: 'jaba/hello-1' },
    { say: 'ახლა კაზინოდან გამოვედი. მთელი ღამე იქ ვიყავი.', voice: 'jaba/hello-2' },
    { you: 'მოიგე რამე?', voice: 'jaba/hello-3' },
    { say: 'მოგებით არ მომიგია. მაგრამ ბევრი რამე ვისწავლე.', voice: 'jaba/hello-4' },
    { say: 'ჯერ ჩემი ფული წავაგე. ეგ არაფერი, ეგ ნორმალურია.', voice: 'jaba/lost-1' },
    { say: 'მერე ხელფასი. ესეც ნორმალურია, ხელფასი ყოველ თვე მოდის.', voice: 'jaba/lost-2' },
    { say: 'მერე სიძის მანქანა დავდე.', voice: 'jaba/lost-3' },
    { you: 'სიძის?', voice: 'jaba/lost-4' },
    { say: 'ჰო. ჯერ არ იცის. ჰგონია, საბურავების გამოსაცვლელად წავიყვანე.', voice: 'jaba/lost-5' },
    { say: 'საბურავები, სხვათა შორის, მართლა გამოსაცვლელი იყო.', voice: 'jaba/lost-6' },
    { say: 'მაგრამ სისტემა მქონდა, ძმაო. რკინის სისტემა. წითელი რომ მოდის, მერე აუცილებლად შავი მოდის.', voice: 'jaba/system-1' },
    { say: 'თერთმეტჯერ ზედიზედ მოვიდა წითელი. თერთმეტჯერ! მათემატიკურად ეს შეუძლებელია. ვიღაცას უნდა ვუჩივლო.', voice: 'jaba/system-2' },
    {
      ask: 'შენ რას იზამდი? მეთორმეტეზე დადებდი თუ წამოხვიდოდი?', voice: 'jaba/bet-1',
      replies: [
        { text: 'დავდებდი.', voice: 'jaba/bet-2', mood: 1, fact: 'bet', then: [
          { say: 'აი! კაცი ხარ! მე ვეღარ დავდე, ფიშკები გამითავდა. და მეთორმეტეზე რა მოვიდა, იცი?', voice: 'jaba/bet-3' },
          { say: 'შავი, ძმაო. შავი.', voice: 'jaba/bet-4' },
        ] },
        { text: 'წამოვიდოდი.', voice: 'jaba/bet-no-2', fact: 'left', then: [
          { say: 'ჭკვიანი კაცი ხარ. ჭკვიანებს კაზინოში არაფერი უნდათ. იქ ჩვენნაირები ვართ, ვისაც სისტემა აქვს.', voice: 'jaba/bet-no-3' },
        ] },
      ],
      silent: [{ say: 'ჩუმად ხარ. მესმის. ასეთ დროს სიტყვები არ არის.', voice: 'jaba/bet-silent-1' }],
    },
    {
      ask: 'ახლა სიძეს რა ვუთხრა?', voice: 'jaba/truth-1',
      replies: [
        { text: 'სიმართლე უთხარი.', voice: 'jaba/truth-2', then: [{ say: 'სიმართლე? შენ ჩემი სიძე არ გინახავს. ორი მეტრია და ყოფილი მოკრივეა.', voice: 'jaba/truth-3' }] },
        { text: 'უთხარი, რომ მოიპარეს.', voice: 'jaba/stolen-2', mood: 1, then: [{ say: 'მოიპარეს... ჰო, კაზინომ მოიპარა. ეგ სიმართლეც კია. ძმა ხარ.', voice: 'jaba/stolen-3' }] },
      ],
      silent: [{ say: 'არც შენ იცი. კარგი, რამეს მოვიფიქრებ. ფიქრის დრო მაქვს: მანქანა აღარ მყავს, ფეხით ვივლი.', voice: 'jaba/truth-silent-1' }],
    },
    { say: 'იცი, რა არის ყველაზე ცუდი? ზუსტად ვიცი, ხვალ რომ დავბრუნდე, შავი მოვა.', voice: 'jaba/black-1' },
  ],
  end: 'მადლობა, ძმაო. ხურდა დაიტოვე. ...არა, მოიცა, ხურდა მომეცი. საღამოს მჭირდება.',
  cut: 'უკვე მოვედით? კარგი. ხვალაც შენ გამოგიძახებ. ტელეფონი ჯერ კიდევ მაქვს.',
  endVoice: 'jaba/black-2',
  cutVoice: 'jaba/cut-1',
};
