// Nino's ride (src/game/stories/marriage3.ts), 15 Dec 2026: she speaks with Tako's voice (the user's choice), the
// driver with Sandro's. One take per scene; where the driver may answer two ways, the second way has a scene of its
// own that begins with her question again (so the answer is said as an answer), and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  hello: [
    ['tako', '[dry, tired after work, getting into a taxi] თქვენ ხართ, არა? თეთრი მანქანა.'],
    ['sandro', '[carefully] ბებომ გამოგიძახათ?'],
    ['tako', '[flat, resigned] ბებომ ჩემი ტელეფონი აიღო და სამჯერ გააუქმა, სანამ თქვენ არ გამოჩნდით.'],
    ['tako', '[dryly] თქვენზე ყველაფერი ვიცი. უფრო სწორად, ის, რაც მან მოიგონა.'],
  ],
  forgot: [
    ['tako', '[dry, almost a smile] კვირას მოსვლა დაგავიწყდათ. ეს ერთადერთია, რაც თქვენში მომეწონა.'],
  ],
  worked: [
    ['tako', '[dry, unimpressed] მითხრა, კვირაობითაც მუშაობსო. თითქოს ეს კარგია.'],
  ],
  dolma: [
    ['tako', '[like a doctor asking a patient] ტოლმა შეჭამეთ?'],
    ['sandro', '[a plain, certain statement] ბოლომდე.'],
    ['tako', '[dry, pitying] მაშინ დაკარგული ხართ. ახლა მისი ვალი გაქვთ.'],
  ],
  'dolma-half': [
    ['tako', '[like a doctor asking a patient] ტოლმა შეჭამეთ?'],
    ['sandro', '[says it once, a little guilty] ნახევარი.'],
    ['tako', '[after a pause, amused, warning] ნახევარი? გაიგებს. ქვაბს წონის.'],
  ],
  teeth: [
    ['tako', '[tired, firm] ერთი თხოვნა მაქვს: კბილებზე არაფერი მკითხოთ. მთელი დღე სხვის პირში ვიყურები.'],
  ],
  told: [
    ['tako', '[suspicious, curious] თქვენ რა უთხარით მას ჩემზე?'],
    ['sandro', '[plainly] არაფერი. ლაპარაკის საშუალება არ მომცა.'],
    ['tako', '[after a pause, dryly amused] აი, ეს მჯერა.'],
  ],
  'told-keen': [
    ['tako', '[suspicious, curious] თქვენ რა უთხარით მას ჩემზე?'],
    ['sandro', '[trying his luck] რომ სიამოვნებით გაგიცნობდით.'],
    ['tako', '[dry, not fooled, amused] ეგ არ გითქვამთ. მაგრამ მან ასე მომიყვა.'],
  ],
  sunday: [
    ['tako', '[dry, resigned] იცით, რა არის ყველაზე ცუდი? კვირას მაინც მოგიწევთ მოსვლა. თორემ ყოველ ხუთშაბათს ჩემს აპში თქვენ იქნებით.'],
    ['tako', '[getting out, quietly, half a smile] ქვაბი არ დაგავიწყდეთ. ცარიელი. კვირას, ორ საათზე. მე არ მითქვამს.'],
  ],
  cut: [
    ['tako', '[getting out, dry] უკვე მოვედით. უთხარით, რომ ჩუმად ვიჯექი. არ დაიჯერებს.'],
  ],
};
