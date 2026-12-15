// Nino and the grandmother (src/game/stories/marriage4.ts), 16 Dec 2026: the grandmother speaks with Tsitso's voice,
// Nino with Tako's (as on their own rides), the driver with Sandro's. One take per scene; where the driver may answer
// two ways, the second way has a scene of its own that begins with the question again (so the answer is said as an
// answer), and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  hello: [
    ['tsitso', '[delighted, proud, to her granddaughter, getting into a taxi] აი, ხომ გითხარი, თეთრი მანქანა ჰყავს-მეთქი.'],
    ['tako', '[tired, flat] ბებო, ეს ტაქსია. ყველა თეთრია.'],
  ],
  ate: [
    ['tsitso', '[triumphant, to her granddaughter] ბოლომდე შეჭამა. ნინო, გესმის? ბოლომდე.'],
  ],
  half: [
    ['tako', '[dry, quietly, to the driver] ნახევარი შეჭამა. მე არ მითქვამს.'],
  ],
  pot: [
    ['tsitso', '[getting down to business] ქვაბი სად არის?'],
    ['sandro', '[plainly, a little proud] საბარგულშია, გარეცხილი.'],
    ['tsitso', '[a long pause, then, amazed and delighted, to her granddaughter] გარეცხილი! ნინო, გაიგე? რეცხავს.'],
  ],
  'pot-home': [
    ['tsitso', '[getting down to business] ქვაბი სად არის?'],
    ['sandro', '[a little guilty] სახლში დამრჩა.'],
    ['tsitso', '[after a pause, pleased, as if that was the plan] არა უშავს. ესე იგი, კიდევ ერთხელ მოხვალ.'],
  ],
  work: [
    ['tako', '[tired, firm] ბებო, კაცს მუშაობა აცადე.'],
    ['tsitso', '[innocently] ვაცდი. მე მხოლოდ ვზივარ.'],
  ],
  stars: [
    ['tsitso', '[leaning forward, warmly] შენ ეს მითხარი, შვილო: ნინო როგორი მგზავრია?'],
    ['sandro', '[without a pause] ხუთი ვარსკვლავი.'],
    ['tako', '[dry, under her breath] ოთხი გეთქვათ, დაიჯერებდა.'],
    ['tsitso', '[triumphant] ხუთი! მე ვიცოდი.'],
  ],
  teeth: [
    ['tsitso', '[leaning forward, warmly] შენ ეს მითხარი, შვილო: ნინო როგორი მგზავრია?'],
    ['sandro', '[after a pause, carefully] კბილებზე არაფერი მიკითხავს.'],
    ['tako', '[dry, almost a smile] აი, ეს კაცი მომწონს.'],
    ['tsitso', '[quick, delighted] მოგწონს? გავიგონე. მოწმე ვარ.'],
    ['tako', '[tired, patient] ბებო, ეს სხვა მოწონებაა.'],
    ['tsitso', '[firmly, closing the matter] მოწონება მოწონებაა.'],
  ],
  sunday: [
    ['tsitso', '[getting out, cheerful, firm] კვირას, ორ საათზე. ახლა უკვე ორივე გელოდებით.'],
    ['tako', '[getting out, dry, half a smile] მე არ გელოდებით. მაგრამ ტოლმა კარგი იქნება.'],
  ],
  cut: [
    ['tsitso', '[getting out, disappointed] ეჰ, მოკლე გზა იყო. ნინო, ნომერი შენ მიეცი, მე სათვალე არ მაქვს.'],
  ],
};
