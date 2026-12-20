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
    { say: 'ძმაო, ფანჯარა ცოტა ჩამიწიე, რა. ჰაერი არ მყოფნის.', voice: 'jaba/hello-1' },
    { say: 'კაზინოდან გამოვედი ეხლა. მთელი ღამე იქ ვიყავი.', voice: 'jaba/hello-2' },
    { you: 'მოიგე რამე?', voice: 'jaba/hello-3' },
    { say: 'მოგებით არ მომიგია. მაგრამ ბევრი რამე ვისწავლე რა, ხო აზრზე ხარ?', voice: 'jaba/hello-4' },
    { you: 'იასნა', voice: 'jaba/hello-5' },
    { say: 'ჯერ ჩემი ხელფასი წავაგე. ნუ ეგ არაფერი, რამდენი წამიგია იცი?', voice: 'jaba/lost-1' },
    { say: 'მერე თანამშრომლის ხელფასი. ნუ ეგეც გაუძლებს რა, ხელფასი ყოველ თვე მისდის.', voice: 'jaba/lost-2' },
    { say: 'და მერე იცი რა ვქენი? სიძის მანქანა დავტოვე ლომბარდში.', voice: 'jaba/lost-3' },
    { you: 'სიძის?', voice: 'jaba/lost-4' },
    { say: 'ხო. ჯერ არ იცის. გონია რო საბურავების გამოსაცვლელად წავიყვანე.', voice: 'jaba/lost-5' },
    { say: 'საბურავები, სხვათა შორის, მართლა გამოსაცვლელი იყო.', voice: 'jaba/lost-6' },
    { say: 'მარა რავი სისტემა მქონდა, ძმაო. სერიოზული სისტემა. წითელი რო მოდის 3 ჯერ, მერე შავი 3 ჯერ, მერე აუცილებლად შავი მოდის 2 ჯერ.', voice: 'jaba/system-1' },
    { say: 'თერთმეტჯერ ზედიზედ მოვიდა წითელი. თერთმეტჯერ! მათემატიკურად ეს შეუძლებელია. ვიღაცას უნდა ვუჩივლო ძმაო, ესე არ შეილება.', voice: 'jaba/system-2' },
    {
      ask: 'შენ რას იზამდი? მეთორმეტეზე დადებდი თუ წამოხვიდოდი?', voice: 'jaba/bet-1',
      replies: [
        { text: 'დავდებდი.', voice: 'jaba/bet-2', mood: 1, fact: 'bet', then: [
          { say: 'აი! კაცი ხარ! მე ვეღარ დავდე, ფიშკები გამითავდა. და მეთორმეტეზე რა მოვიდა, იცი?', voice: 'jaba/bet-3' },
          { say: 'შავი, ძმაო. შავი.', voice: 'jaba/bet-4' },
        ] },
        { text: 'წამოვიდოდი.', voice: 'jaba/bet-no-2', fact: 'left', then: [
          { say: 'კაი კაცი ხარ.', voice: 'jaba/bet-no-3' },
        ] },
      ],
      silent: [{ say: 'დღეს ნორვეგიის მეორე ლიგაა, მეტობები წამოვა, ბილეთის ფულიც არ დავიტოვე ამის დედა ვატირე.', voice: 'jaba/bet-silent-1' }],
    },
    {
      ask: 'ახლა სიძეს რა ვუთხრა?', voice: 'jaba/truth-1',
      replies: [
        { text: 'სიმართლე უთხარი.', voice: 'jaba/truth-2', then: [{ say: 'სიმართლე? შენ ჩემი სიძე არ გინახავს. 170 კილოა, ორი მეტრია და ყოფილი ძიუდოისტია', voice: 'jaba/truth-3' }] },
        { text: 'უთხარი, რომ მოიპარეს.', voice: 'jaba/stolen-2', mood: 1, then: [{ say: 'მოიპარეს... ჰო, კაზინომ მოიპარა. ეგ სიმართლეც კია. ძმა ხარ.', voice: 'jaba/stolen-3' }] },
      ],
      silent: [{ say: 'არც შენ იცი. კარგი, რამეს მოვიფიქრებ. ფიქრის დრო მაქვს ჯერ.', voice: 'jaba/truth-silent-1' }],
    },
    { say: 'იცი, რა არის ყველაზე ცუდი? ზუსტად ვიცი, ხვალ რომ დავბრუნდე, მოვიგებ.', voice: 'jaba/black-1' },
  ],
  end: 'მადლობა, ძმაო. ხურდა დაიტოვე. ...არა, მოიცა, ხურდა მომეცი, ნორვეგიის მეორე ლიგის მეტობებს დავწერ და თუ მოვიგე კი ვიცი შენი ნომერი და პატივისცემა ჩემზე იყოს ძმაო.',
  cut: 'უკვე მოვედით? კაი აბა მაგრად ძმაო და შეგეხმიანები უეჭველი.',
  endVoice: 'jaba/black-2',
  cutVoice: 'jaba/cut-1',
};
