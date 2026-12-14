// The grandmother's story (src/game/stories/marriage.ts), 14 Dec 2026: she speaks with Tsitso's voice, the driver
// with Sandro's. One take per scene; where the driver may answer two ways, the second way has a scene of its own
// that begins with her question again (so the answer is said as an answer), and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  wife: [
    ['tsitso', '[warm, nosy old woman] შვილო, ცოლი გყავს?'],
    ['sandro', '[a little embarrassed] არა, ჯერ არა.'],
    ['tsitso', '[pleased with herself] ვიცოდი. სახეზე გეტყობა.'],
  ],
  'wife-yes': [
    ['tsitso', '[warm, nosy old woman] შვილო, ცოლი გყავს?'],
    ['sandro', '[too quickly] მყავს.'],
    ['tsitso', '[not fooled, amused] აბა ბეჭედი სად არის? ნუ მატყუებ, ბებო.'],
  ],
  'wife-silent': [
    ['tsitso', '[after a pause, decided] ჩუმად ხარ. ესე იგი, არ გყავს.'],
  ],
  nino: [
    ['tsitso', '[confiding] ჩემს მეზობელს ჰყავს გოგო. ნინო. კბილის ექიმია.'],
    ['tsitso', '[selling her] ოცდაათი წლისაა, მაგრამ ოცდახუთის ჩანს.'],
    ['sandro', '[politely backing off] გმადლობთ, მაგრამ...'],
    ['tsitso', '[brisk, cuts him off] რა მაგრამ? მანქანა გაქვს, სამსახური გაქვს. კბილებიც, ვხედავ, გაქვს.'],
  ],
  food: [
    ['tsitso', '[as if it decides everything] ხაჭაპური გიყვარს?'],
    ['sandro', '[sincerely] ძალიან.'],
    ['tsitso', '[triumphant, then matter-of-fact] აი, ხედავ? ნინო ხაჭაპურს არ აცხობს. მაგრამ მე ვაცხობ. ესეც საკმარისია.'],
  ],
  'food-no': [
    ['tsitso', '[as if it decides everything] ხაჭაპური გიყვარს?'],
    ['sandro', '[apologetic] დიეტაზე ვარ.'],
    ['tsitso', '[disapproving] დიეტაზე? ეგ ნინოს მოეწონება. მე არა.'],
  ],
  sunday: [
    ['tsitso', '[innocently, fooling nobody] კვირას სადილზე მოდი. უბრალოდ ისე. ნინოც შემთხვევით იქ იქნება.'],
    ['tsitso', '[getting out, firm] ნომერს დაგიტოვებ. ჩემსას. ნინოსას მერე: ჯერ მე უნდა მოგიწონო.'],
  ],
  cut: [
    ['tsitso', '[sighs, cheerful] ეჰ, უკვე მოვედით. არა უშავს, ვაკე პატარაა, კიდევ შეგხვდები.'],
  ],
};
