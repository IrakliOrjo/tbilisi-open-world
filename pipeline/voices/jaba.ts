// Jaba's ride (src/game/stories/jaba.ts), 20 Dec 2026: he speaks with the Jaba voice (made for him with Voice Design),
// the driver with Sandro's. He is funny without meaning to be: every line is said in earnest. One take per scene;
// where the driver may answer two ways, the second way has a scene of its own that begins with his question again
// (so the answer is said as an answer), and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  hello: [
    ['jaba', '[tired, hoarse, after a sleepless night, getting into a taxi] ძმაო, ფანჯარა ცოტა ჩამიწიე, რა. ჰაერი მჭირდება.'],
    ['jaba', '[matter-of-fact, exhausted] ახლა კაზინოდან გამოვედი. მთელი ღამე იქ ვიყავი.'],
    ['sandro', '[curious] მოიგე რამე?'],
    ['jaba', '[serious, almost proud] მოგებით არ მომიგია. მაგრამ ბევრი რამე ვისწავლე.'],
  ],
  lost: [
    ['jaba', '[calm, as if listing errands] ჯერ ჩემი ფული წავაგე. ეგ არაფერი, ეგ ნორმალურია.'],
    ['jaba', '[still calm, reasonable] მერე ხელფასი. ესეც ნორმალურია, ხელფასი ყოველ თვე მოდის.'],
    ['jaba', '[quieter, plainly] მერე სიძის მანქანა დავდე.'],
    ['sandro', '[surprised] სიძის?'],
    ['jaba', '[earnest] ჰო. ჯერ არ იცის. ჰგონია, საბურავების გამოსაცვლელად წავიყვანე.'],
    ['jaba', '[as if it makes it better] საბურავები, სხვათა შორის, მართლა გამოსაცვლელი იყო.'],
  ],
  system: [
    ['jaba', '[convinced, explaining science] მაგრამ სისტემა მქონდა, ძმაო. რკინის სისტემა. წითელი რომ მოდის, მერე აუცილებლად შავი მოდის.'],
    ['jaba', '[outraged, deeply wronged] თერთმეტჯერ ზედიზედ მოვიდა წითელი. თერთმეტჯერ! მათემატიკურად ეს შეუძლებელია. ვიღაცას უნდა ვუჩივლო.'],
  ],
  bet: [
    ['jaba', '[seriously, wanting an honest answer] შენ რას იზამდი? მეთორმეტეზე დადებდი თუ წამოხვიდოდი?'],
    ['sandro', '[after a moment, sure] დავდებდი.'],
    ['jaba', '[delighted, then bitter] აი! კაცი ხარ! მე ვეღარ დავდე, ფიშკები გამითავდა. და მეთორმეტეზე რა მოვიდა, იცი?'],
    ['jaba', '[slowly, tragic] შავი, ძმაო. შავი.'],
  ],
  'bet-no': [
    ['jaba', '[seriously, wanting an honest answer] შენ რას იზამდი? მეთორმეტეზე დადებდი თუ წამოხვიდოდი?'],
    ['sandro', '[plainly] წამოვიდოდი.'],
    ['jaba', '[respectful, a little sad, wise] ჭკვიანი კაცი ხარ. ჭკვიანებს კაზინოში არაფერი უნდათ. იქ ჩვენნაირები ვართ, ვისაც სისტემა აქვს.'],
  ],
  'bet-silent': [
    ['jaba', '[nods, solemn] ჩუმად ხარ. მესმის. ასეთ დროს სიტყვები არ არის.'],
  ],
  truth: [
    ['jaba', '[worried, asking for advice] ახლა სიძეს რა ვუთხრა?'],
    ['sandro', '[simply] სიმართლე უთხარი.'],
    ['jaba', '[alarmed] სიმართლე? შენ ჩემი სიძე არ გინახავს. ორი მეტრია და ყოფილი მოკრივეა.'],
  ],
  stolen: [
    ['jaba', '[worried, asking for advice] ახლა სიძეს რა ვუთხრა?'],
    ['sandro', '[half joking] უთხარი, რომ მოიპარეს.'],
    ['jaba', '[thinking it over, then grateful] მოიპარეს... ჰო, კაზინომ მოიპარა. ეგ სიმართლეც კია. ძმა ხარ.'],
  ],
  'truth-silent': [
    ['jaba', '[sighs, philosophical] არც შენ იცი. კარგი, რამეს მოვიფიქრებ. ფიქრის დრო მაქვს: მანქანა აღარ მყავს, ფეხით ვივლი.'],
  ],
  black: [
    ['jaba', '[quietly, completely sure] იცი, რა არის ყველაზე ცუდი? ზუსტად ვიცი, ხვალ რომ დავბრუნდე, შავი მოვა.'],
    ['jaba', '[getting out, generous, then catching himself] მადლობა, ძმაო. ხურდა დაიტოვე. ...არა, მოიცა, ხურდა მომეცი. საღამოს მჭირდება.'],
  ],
  cut: [
    ['jaba', '[surprised, then cheerful] უკვე მოვედით? კარგი. ხვალაც შენ გამოგიძახებ. ტელეფონი ჯერ კიდევ მაქვს.'],
  ],
};
