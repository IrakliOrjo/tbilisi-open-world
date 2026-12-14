import type { Story } from './types.ts';

/**
 * The grandmother again, some rides after 'marriage': she has told Nino about the driver, has brought a pot of dolma,
 * and remembers what was answered the first time. It ends by promising the third ride (Nino herself). Not voiced yet.
 */
export const marriage2: Story = {
  id: 'marriage2',
  title: 'The pot of dolma',
  who: ['grandma'],
  after: 'marriage',
  gap: 2,
  beats: [
    { say: 'აა, ეს შენ ხარ! ვიცოდი, რომ კიდევ შეგხვდებოდი.' },
    {
      when: 'marriage.married',
      then: [{ say: 'უბანში ვიკითხე. ცოლი არ გყავს. ტყუილი არ გიხდება, შვილო.' }],
      else: [{ say: 'ნინოს მოვუყევი შენზე. ყველაფერი, რაც ვიცი. ცოტა დავუმატე კიდეც.' }],
    },
    { say: 'მკითხა, რა მანქანა ჰყავსო. ვუთხარი: თეთრი. სხვა მე რა ვიცი.' },
    { you: 'და რა თქვა?' },
    { say: 'ბებო, თავი დამანებეო. ესე იგი, დაინტერესდა.' },
    { say: 'ამ ქვაბს ხედავ? შენთვის წამოვიღე.' },
    {
      when: 'marriage.diet',
      then: [{ say: 'ტოლმაა. დიეტა ორშაბათიდან დაიწყე.' }],
      else: [{ say: 'ტოლმაა. ხაჭაპური ვერ მოვასწარი, ტოლმა ჭამე.' }],
    },
    {
      ask: 'კვირას რატომ არ მოხვედი?',
      replies: [
        { text: 'ვმუშაობდი.', mood: 1, fact: 'worked', then: [{ say: 'კვირასაც? საწყალი ბიჭი. ნინოც კვირაობით მუშაობს. აი, უკვე გაქვთ საერთო.' }] },
        { text: 'დამავიწყდა.', fact: 'forgot', then: [{ say: 'დაგავიწყდა? მე ოთხმოცი წლის ვარ და არაფერი მავიწყდება. ეს მით უმეტეს.' }] },
      ],
      silentFact: 'quiet',
      silent: [{ say: 'კარგი, ნუ მეტყვი. ნინოც ასეა: რომ ეკითხები, ჩუმდება.' }],
    },
    { say: 'ახლა ყური დამიგდე. ხუთშაბათს ნინო კლინიკიდან ექვსზე გამოდის. ტაქსი დასჭირდება.' },
    { you: 'მე აპლიკაციით ვმუშაობ, მგზავრს ვერ ვირჩევ.' },
    { say: 'შენ ნუ ირჩევ. მე ავირჩევ.' },
  ],
  end: 'ქვაბი დაიტოვე. ცარიელი დამიბრუნე. ესე იგი, კიდევ შევხვდებით.',
  cut: 'ვერ მოვასწარი ყველაფრის თქმა. ქვაბი დაიტოვე და ცარიელი დამიბრუნე.',
};
