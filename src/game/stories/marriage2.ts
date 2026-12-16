import type { Story } from './types.ts';

/**
 * The grandmother again, some rides after 'marriage': she has told Nino about the driver, has brought a pot of dolma,
 * and remembers what was answered the first time. It ends by promising the third ride (Nino herself).
 * Voiced 16 Dec 2026 (pipeline/voices/marriage2.ts): she speaks with Tsitso's voice, the driver with Sandro's.
 */
export const marriage2: Story = {
  id: 'marriage2',
  title: 'The pot of dolma',
  who: ['grandma'],
  after: 'marriage',
  gap: 2,
  beats: [
    { say: 'აა, ეს შენ ხარ! ვიცოდი, რომ კიდევ შეგხვდებოდი.', voice: 'marriage2/hello-1' },
    {
      when: 'marriage.married',
      then: [{ say: 'უბანში ვიკითხე. ცოლი არ გყავს. ტყუილი არ გიხდება, შვილო.', voice: 'marriage2/asked-1' }],
      else: [{ say: 'ნინოს მოვუყევი შენზე. ყველაფერი, რაც ვიცი. ცოტა დავუმატე კიდეც.', voice: 'marriage2/told-1' }],
    },
    { say: 'მკითხა, რა მანქანა ჰყავსო. ვუთხარი: თეთრი. სხვა მე რა ვიცი.', voice: 'marriage2/car-1' },
    { you: 'და რა თქვა?', voice: 'marriage2/car-2' },
    { say: 'ბებო, თავი დამანებეო. ესე იგი, დაინტერესდა.', voice: 'marriage2/car-3' },
    { say: 'ამ ქვაბს ხედავ? შენთვის წამოვიღე.', voice: 'marriage2/pot-1' },
    {
      when: 'marriage.diet',
      then: [{ say: 'ტოლმაა. დიეტა ორშაბათიდან დაიწყე.', voice: 'marriage2/pot-diet-2' }],
      else: [{ say: 'ტოლმაა. ხაჭაპური ვერ მოვასწარი, ტოლმა ჭამე.', voice: 'marriage2/pot-2' }],
    },
    {
      ask: 'კვირას რატომ არ მოხვედი?', voice: 'marriage2/sunday-forgot-1',
      replies: [
        { text: 'ვმუშაობდი.', voice: 'marriage2/sunday-2', mood: 1, fact: 'worked', then: [{ say: 'კვირასაც? საწყალი ბიჭი. ნინოც კვირაობით მუშაობს. აი, უკვე გაქვთ საერთო.', voice: 'marriage2/sunday-3' }] },
        { text: 'დამავიწყდა.', voice: 'marriage2/sunday-forgot-2', fact: 'forgot', then: [{ say: 'დაგავიწყდა? მე ოთხმოცი წლის ვარ და არაფერი მავიწყდება. ეს მით უმეტეს.', voice: 'marriage2/sunday-forgot-3' }] },
      ],
      silentFact: 'quiet',
      silent: [{ say: 'კარგი, ნუ მეტყვი. ნინოც ასეა: რომ ეკითხები, ჩუმდება.', voice: 'marriage2/sunday-silent-1' }],
    },
    { say: 'ახლა ყური დამიგდე. ხუთშაბათს ნინო კლინიკიდან ექვსზე გამოდის. ტაქსი დასჭირდება.', voice: 'marriage2/thursday-1' },
    { you: 'მე აპლიკაციით ვმუშაობ, მგზავრს ვერ ვირჩევ.', voice: 'marriage2/thursday-2' },
    { say: 'შენ ნუ ირჩევ. მე ავირჩევ.', voice: 'marriage2/thursday-3' },
  ],
  end: 'ქვაბი დაიტოვე. ცარიელი დამიბრუნე. ესე იგი, კიდევ შევხვდებით.',
  endVoice: 'marriage2/thursday-4',
  cut: 'ვერ მოვასწარი ყველაფრის თქმა. ქვაბი დაიტოვე და ცარიელი დამიბრუნე.',
  cutVoice: 'marriage2/cut-1',
};
