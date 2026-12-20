// The lemon grandfather's ride (src/game/stories/lemon.ts), 20 Dec 2026: he speaks with Temo dzia's voice, the
// driver with Sandro's. One take per scene; where the driver may answer two ways, the second way has a scene of its
// own that begins with his question again (so the answer is said as an answer), and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  hello: [
    ['temo', '[old man, gentle, getting into a taxi, careful] ნელა წადი, შვილო. ლიმონი მიმყავს.'],
    ['sandro', '[puzzled] ლიმონი?'],
    ['temo', '[patiently, proud] ლიმონის ნერგი. ჯიბეში მიდევს. ჯერ პატარაა.'],
    ['temo', '[worried, tender, as if about a child] ოცი წელია ლიმონებს ვზრდი. ეს ყველაზე ნერვიულია. მანქანაში ცუდად ხდება.'],
  ],
  plants: [
    ['temo', '[curious, serious] შენ მცენარეებს ელაპარაკები?'],
    ['sandro', '[a little shy] ხანდახან.'],
    ['temo', '[approving, then dry about his wife] სწორია. ისინი ისმენენ. ცოლი არ მისმენდა, ლიმონი მისმენს.'],
  ],
  'plants-no': [
    ['temo', '[curious, serious] შენ მცენარეებს ელაპარაკები?'],
    ['sandro', '[plainly] არა.'],
    ['temo', '[kindly, not offended] არა უშავს. ისინი მაინც გისმენენ. ყველაფერი ესმით.'],
  ],
  city: [
    ['temo', '[fond] ქალაქს ვაჩვენებ. სახლში სულ ერთ ფანჯარასთან დგას, მობეზრდა.'],
    ['temo', '[softly, to the seedling in his pocket, a little ironic] ნახე, პატარავ, ეს ვაკეა. აქ ყველას ჰგონია, რომ საუკეთესო უბანში ცხოვრობს.'],
    ['temo', '[getting out, warm] მადლობა, კარგად ატარე. ლიმონმაც მადლობა გითხრა.'],
  ],
  cut: [
    ['temo', '[surprised, then content] უკვე მოვედით? არა უშავს. მაინც მოეწონა.'],
  ],
};
