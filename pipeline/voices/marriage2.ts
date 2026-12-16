// The pot of dolma (src/game/stories/marriage2.ts), 16 Dec 2026: the grandmother speaks with Tsitso's voice (as on
// her first ride), the driver with Sandro's. One take per scene; where the driver may answer two ways, the second way
// has a scene of its own that begins with her question again (so the answer is said as an answer), and that first
// clip is not used. The pot is offered the same way in both 'pot' scenes; only pot-1 is used for it.
import type { Script } from './cast.ts';

export const script: Script = {
  hello: [
    ['tsitso', '[delighted, getting into a taxi, recognising the driver] აა, ეს შენ ხარ! ვიცოდი, რომ კიდევ შეგხვდებოდი.'],
  ],
  asked: [
    ['tsitso', '[reproachful but fond] უბანში ვიკითხე. ცოლი არ გყავს. ტყუილი არ გიხდება, შვილო.'],
  ],
  told: [
    ['tsitso', '[pleased with herself, confiding] ნინოს მოვუყევი შენზე. ყველაფერი, რაც ვიცი. ცოტა დავუმატე კიდეც.'],
  ],
  car: [
    ['tsitso', '[telling a story, shrugging] მკითხა, რა მანქანა ჰყავსო. ვუთხარი: თეთრი. სხვა მე რა ვიცი.'],
    ['sandro', '[curious despite himself] და რა თქვა?'],
    ['tsitso', '[quoting her granddaughter, then knowingly] ბებო, თავი დამანებეო. ესე იგი, დაინტერესდა.'],
  ],
  pot: [
    ['tsitso', '[proudly, patting a pot on her lap] ამ ქვაბს ხედავ? შენთვის წამოვიღე.'],
    ['tsitso', '[warmly, a little sorry] ტოლმაა. ხაჭაპური ვერ მოვასწარი, ტოლმა ჭამე.'],
  ],
  'pot-diet': [
    ['tsitso', '[proudly, patting a pot on her lap] ამ ქვაბს ხედავ? შენთვის წამოვიღე.'],
    ['tsitso', '[firmly, waving the diet away] ტოლმაა. დიეტა ორშაბათიდან დაიწყე.'],
  ],
  sunday: [
    ['tsitso', '[hurt, but mostly curious] კვირას რატომ არ მოხვედი?'],
    ['sandro', '[apologetic] ვმუშაობდი.'],
    ['tsitso', '[sympathetic, then brightening, scheming] კვირასაც? საწყალი ბიჭი. ნინოც კვირაობით მუშაობს. აი, უკვე გაქვთ საერთო.'],
  ],
  'sunday-forgot': [
    ['tsitso', '[hurt, but mostly curious] კვირას რატომ არ მოხვედი?'],
    ['sandro', '[sheepish] დამავიწყდა.'],
    ['tsitso', '[offended, proud] დაგავიწყდა? მე ოთხმოცი წლის ვარ და არაფერი მავიწყდება. ეს მით უმეტეს.'],
  ],
  'sunday-silent': [
    ['tsitso', '[after a pause, letting it go, fond] კარგი, ნუ მეტყვი. ნინოც ასეა: რომ ეკითხები, ჩუმდება.'],
  ],
  thursday: [
    ['tsitso', '[lowering her voice, giving orders] ახლა ყური დამიგდე. ხუთშაბათს ნინო კლინიკიდან ექვსზე გამოდის. ტაქსი დასჭირდება.'],
    ['sandro', '[patiently explaining] მე აპლიკაციით ვმუშაობ, მგზავრს ვერ ვირჩევ.'],
    ['tsitso', '[unbothered, certain] შენ ნუ ირჩევ. მე ავირჩევ.'],
    ['tsitso', '[getting out, cheerful, firm] ქვაბი დაიტოვე. ცარიელი დამიბრუნე. ესე იგი, კიდევ შევხვდებით.'],
  ],
  cut: [
    ['tsitso', '[getting out, flustered] ვერ მოვასწარი ყველაფრის თქმა. ქვაბი დაიტოვე და ცარიელი დამიბრუნე.'],
  ],
};
