// Jaba's ride (src/game/stories/jaba.ts), 20 Dec 2026: he speaks with the Jaba voice (made for him with Voice Design),
// the driver with Sandro's. He is funny without meaning to be: every line is said in earnest. One take per scene;
// where the driver may answer two ways, the second way has a scene of its own that begins with his question again
// (so the answer is said as an answer), and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  hello: [
    ['jaba', '[tired, hoarse, after a sleepless night, getting into a taxi] ძმაო, ფანჯარა ცოტა ჩამიწიე, რა. ჰაერი არ მყოფნის.'],
    ['jaba', '[matter-of-fact, exhausted] კაზინოდან გამოვედი ეხლა. მთელი ღამე იქ ვიყავი.'],
    ['sandro', '[curious] მოიგე რამე?'],
    ['jaba', '[serious, almost proud, but he does not quite believe it himself] მოგებით არ მომიგია. მაგრამ ბევრი რამე ვისწავლე რა, ხო აზრზე ხარ?'],
    ['sandro', '[flat, street slang, humouring him] იასნა'],
  ],
  lost: [
    ['jaba', '[calm, as if listing errands, then a little proud of how much] ჯერ ჩემი ხელფასი წავაგე. ნუ ეგ არაფერი, რამდენი წამიგია იცი?'],
    ['jaba', '[still calm, reasonable, waving it away] მერე თანამშრომლის ხელფასი. ნუ ეგეც გაუძლებს რა, ხელფასი ყოველ თვე მისდის.'],
    ['jaba', '[leaning in, quieter, as if sharing a clever move] და მერე იცი რა ვქენი? სიძის მანქანა დავტოვე ლომბარდში.'],
    ['sandro', '[surprised] სიძის?'],
    ['jaba', '[earnest] ხო. ჯერ არ იცის. გონია რო საბურავების გამოსაცვლელად წავიყვანე.'],
    ['jaba', '[as if it makes it better] საბურავები, სხვათა შორის, მართლა გამოსაცვლელი იყო.'],
  ],
  system: [
    ['jaba', '[convinced, explaining science] მარა რავი სისტემა მქონდა, ძმაო. სერიოზული სისტემა. წითელი რო მოდის სამჯერ, მერე შავი სამჯერ, მერე აუცილებლად შავი მოდის ორჯერ.'],
    ['jaba', '[outraged, deeply wronged] თერთმეტჯერ ზედიზედ მოვიდა წითელი. თერთმეტჯერ! მათემატიკურად ეს შეუძლებელია. ვიღაცას უნდა ვუჩივლო ძმაო, ესე არ შეილება.'],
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
    ['jaba', '[respectful, a little sad] კაი კაცი ხარ.'],
  ],
  'bet-silent': [
    ['jaba', '[suddenly remembering, then cursing under his breath] დღეს ნორვეგიის მეორე ლიგაა, მეტობები წამოვა, ბილეთის ფულიც არ დავიტოვე ამის დედა ვატირე.'],
  ],
  truth: [
    ['jaba', '[worried, asking for advice] ახლა სიძეს რა ვუთხრა?'],
    ['sandro', '[simply] სიმართლე უთხარი.'],
    ['jaba', '[alarmed] სიმართლე? შენ ჩემი სიძე არ გინახავს. ას სამოცდაათი კილოა, ორი მეტრია და ყოფილი ძიუდოისტია.'],
  ],
  stolen: [
    ['jaba', '[worried, asking for advice] ახლა სიძეს რა ვუთხრა?'],
    ['sandro', '[half joking] უთხარი, რომ მოიპარეს.'],
    ['jaba', '[thinking it over, then grateful] მოიპარეს... ჰო, კაზინომ მოიპარა. ეგ სიმართლეც კია. ძმა ხარ.'],
  ],
  'truth-silent': [
    ['jaba', '[sighs, philosophical] არც შენ იცი. კარგი, რამეს მოვიფიქრებ. ფიქრის დრო მაქვს ჯერ.'],
  ],
  black: [
    ['jaba', '[quietly, completely sure] იცი, რა არის ყველაზე ცუდი? ზუსტად ვიცი, ხვალ რომ დავბრუნდე, მოვიგებ.'],
    ['jaba', '[getting out, generous, then catching himself, then hopeful and sincere] მადლობა, ძმაო. ხურდა დაიტოვე. ...არა, მოიცა, ხურდა მომეცი, ნორვეგიის მეორე ლიგის მეტობებს დავწერ და თუ მოვიგე კი ვიცი შენი ნომერი და პატივისცემა ჩემზე იყოს ძმაო.'],
  ],
  cut: [
    ['jaba', '[surprised, then cheerful, friendly] უკვე მოვედით? კაი აბა მაგრად ძმაო და შეგეხმიანები უეჭველი.'],
  ],
};
