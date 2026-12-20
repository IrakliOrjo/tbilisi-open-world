// Lamara's ride (src/game/stories/lamara.ts), 20 Dec 2026: she speaks with the Lamara voice (an eighty-year-old Tbilisi
// woman, made for her with Voice Design), the driver with Sandro's. One take per scene; where the driver may answer two
// ways, the second way has a scene of its own that begins with her question again, and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  hello: [
    ['lamara', '[suspicious, getting into a taxi, an old woman] შვილო, ეს შენი ტელეფონი ხომ არ გვისმენს ან გვიწერს ან რავიცი ჯანდაბა კიდე.'],
    ['sandro', '[politely, reassuring] არა, ქალბატონო, ნავიგატორია.'],
    ['lamara', '[not believing a word, darkly prophetic] ჰო არ ვიცი ალიგატორია თუ რა არის, მაგრამ ბოლოს რო მოგვიღებს კი ნახავ. აგერ შენ და აგერ მე.'],
    ['lamara', '[gossiping, scandalised] ჩემს შვილიშვილს ტელეფონში ქალი ჰყავს. ელაპარაკება, ის კიდე პასუხობს. ვკითხე, ვინ არის-მეთქი, ხელოვნური ინტელექტიაო.'],
    ['lamara', '[with contempt] ხელოვნური! ხელოვნური კბილები მაქვს, ვიცი, რაც არის ხელოვნური. არაფერი კარგი.'],
  ],
  fridge: [
    ['lamara', '[gossiping, more and more annoyed] წინა კვირას მეზობელმა მაცივარი იყიდა. ლაპარაკობს. ეუბნება, რძე გაგითავდაო, მესიჯებს წერს. თითქოს მესიჯები არ მეყოფა ეხლა მაცივარმაც რო არ მწეროს.'],
    ['lamara', '[outraged] რა შენი საქმეა ჩემი რძე! ოთხმოცი წელია ვცხოვრობ, ჩემით ვიცი, როდის გამითავდება რძე.'],
    ['sandro', '[mildly, trying to calm her] ეგ ხომ კარგია, გეხმარებათ.'],
    ['lamara', '[darkly, certain] დღეს რძეს ითვლის. ხვალ შენ დაგთვლის და გაგაუბედურებს.'],
  ],
  prophecy: [
    ['lamara', '[whispering, serious] იცი, როგორ დამთავრდება ყველაფერი? ტელევიზორში ვნახე.'],
    ['lamara', '[counting it off, grim] ჯერ ტელეფონი გეუბნება, სად წახვიდე. მერე გეუბნება, რა ჭამო. მერე გეუბნება, ვიზე დაქორწინდე.'],
    ['lamara', '[as if she has caught him out] აი, შენ ახლა ვინ გეუბნება, სად წახვიდე? რობოტი გკარნახობს.'],
  ],
  talk: [
    ['lamara', '[suspicious, probing] შენ ელაპარაკები მაგ ტელეფონს?'],
    ['sandro', '[honestly] ხანდახან.'],
    ['lamara', '[frightened, motherly, then whispering the last part] ვაიმე, შვილო. ჯერ ახალგაზრდა ხარ. პირჯვარი გადაიწერე... ოღონდ ისე, რომ ტელეფონმა არ დაინახოს.'],
  ],
  'talk-no': [
    ['lamara', '[suspicious, probing] შენ ელაპარაკები მაგ ტელეფონს?'],
    ['sandro', '[gently, reasonable] მგონია რომ ასე სერიოზულად არ არის საქმე.'],
    ['lamara', '[not believing it, getting worked up, scolding] ყველა ასე ამბობს. ჩემი სიძეც ამბობდა, არაფერიაო, ახლა ღამით ეკითხება ხელოვნურ ინტელექტს, რა ამინდი იქნებაო. ფანჯარა რად გაქვს, კაცო? გაიხედე და გახედე ღრუბლებს. გადაგრევს ეს ხალხი.'],
  ],
  'talk-silent': [
    ['lamara', '[whispering, then cursing it] ჩუმად ხარ? სწორია. გვისმენს ეს მოსასპობი ეს!'],
  ],
  phone: [
    ['lamara', '[proud] მე ღილაკებიანი ტელეფონი მაქვს. ორი ნომერი მაქვს ჩაწერილი: ჩემი შვილის და სასწრაფოსი.'],
    ['lamara', '[baffled, mispronouncing it] შვილიშვილმა ახალი მიყიდა, კამერიანი. მაი ფონი თუ რაღაც დოზანა. ეს რა ეშმაკობაა?'],
    ['lamara', '[satisfied] ახლა სამზარეულოს უჯრაში დევს, ცხვირსახოცში გახვეული. ასე უფრო მშვიდად ვარ.'],
  ],
  doom: [
    ['lamara', '[earnest, wanting the truth] შვილო, მართალი მითხარი: ეს ხელოვნური ინტელექტი კაცობრიობას დაღუპავს?'],
    ['sandro', '[reassuring] არა, ქალბატონო, ნუ გეშინიათ.'],
    ['lamara', '[sighs, nostalgic] მობილურზეც ასე ამბობდნენ. ახლა ხომ ხედავ, ყველა თავჩაღუნული დადის. ადრე ხალხი ერთმანეთს უყურებდა, უღიმოდა...'],
  ],
  'doom-yes': [
    ['lamara', '[earnest, wanting the truth] შვილო, მართალი მითხარი: ეს ხელოვნური ინტელექტი კაცობრიობას დაღუპავს?'],
    ['sandro', '[thoughtfully] შეიძლება.'],
    ['lamara', '[pleased to be right, then worried and motherly] ჭკვიანი ბიჭი ჩანხარ, თავს ნუ დაიღუპავთ შვილო. ბოლოს მარტო ტელეფონები დარჩებიან და ერთმანეთს მესიჯებს გაუგზავნიან და ვიყოთ მერე ჩვენ ესე.'],
  ],
  'doom-silent': [
    ['lamara', '[whispering urgently] გაჩუმდი, გაჩუმდი. ის ყველაფერს იწერს.'],
  ],
  end: [
    ['lamara', '[thoughtful] თუმცა... ერთი რამ კი მინდა ვკითხო მაგ ხელოვნურს.'],
    ['sandro', '[curious] რა?'],
    ['lamara', '[serious, suspicious] ჩემი ქმარი ორმოცდაათი წელია, რაღაცას მიმალავს. იქნებ მან იცის.'],
    ['lamara', '[getting out, warm, then giving earnest advice] მადლობა, შვილო. კარგად იყავი. და ტელეფონი ღამით საძინებელში არ შეიტანო. და მაინც თუ შეიტან, ფოლგაში გაახვიე და ნაკურთ წყალსაც თუ დაუდებ გვერდით ცუდი არ იქნება.'],
  ],
  cut: [
    ['lamara', '[suspicious, then warm goodbye] უკვე მოვედით? ამ ალიგატორმა მოკლე გზით წამოგვათრია? კარგად შვილო, კარგად.'],
  ],
};
