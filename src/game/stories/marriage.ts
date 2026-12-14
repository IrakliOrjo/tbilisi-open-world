import type { Story } from './types.ts';

/** Funny: a grandmother finds the driver a wife. Voiced (npm run voice -- marriage): she with Tsitso's voice, the driver with Sandro's. */
export const marriage: Story = {
  id: 'marriage',
  title: 'The grandmother and the dentist',
  who: ['grandma'],
  beats: [
    {
      ask: 'შვილო, ცოლი გყავს?', voice: 'marriage/wife-1',
      replies: [
        { text: 'არა, ჯერ არა.', voice: 'marriage/wife-2', mood: 1, fact: 'single', then: [{ say: 'ვიცოდი. სახეზე გეტყობა.', voice: 'marriage/wife-3' }] },
        { text: 'მყავს.', voice: 'marriage/wife-yes-2', fact: 'married', then: [{ say: 'აბა ბეჭედი სად არის? ნუ მატყუებ, ბებო.', voice: 'marriage/wife-yes-3' }] },
      ],
      silentFact: 'quiet',
      silent: [{ say: 'ჩუმად ხარ. ესე იგი, არ გყავს.', voice: 'marriage/wife-silent-1' }],
    },
    { say: 'ჩემს მეზობელს ჰყავს გოგო. ნინო. კბილის ექიმია.', voice: 'marriage/nino-1' },
    { say: 'ოცდაათი წლისაა, მაგრამ ოცდახუთის ჩანს.', voice: 'marriage/nino-2' },
    { you: 'გმადლობთ, მაგრამ...', voice: 'marriage/nino-3' },
    { say: 'რა მაგრამ? მანქანა გაქვს, სამსახური გაქვს. კბილებიც, ვხედავ, გაქვს.', voice: 'marriage/nino-4' },
    {
      ask: 'ხაჭაპური გიყვარს?', voice: 'marriage/food-1',
      replies: [
        { text: 'ძალიან.', voice: 'marriage/food-2', mood: 1, fact: 'khachapuri', then: [{ say: 'აი, ხედავ? ნინო ხაჭაპურს არ აცხობს. მაგრამ მე ვაცხობ. ესეც საკმარისია.', voice: 'marriage/food-3' }] },
        { text: 'დიეტაზე ვარ.', voice: 'marriage/food-no-2', fact: 'diet', then: [{ say: 'დიეტაზე? ეგ ნინოს მოეწონება. მე არა.', voice: 'marriage/food-no-3' }] },
      ],
    },
    { say: 'კვირას სადილზე მოდი. უბრალოდ ისე. ნინოც შემთხვევით იქ იქნება.', voice: 'marriage/sunday-1' },
  ],
  end: 'ნომერს დაგიტოვებ. ჩემსას. ნინოსას მერე: ჯერ მე უნდა მოგიწონო.',
  endVoice: 'marriage/sunday-2',
  cutVoice: 'marriage/cut-1',
  cut: 'ეჰ, უკვე მოვედით. არა უშავს, ვაკე პატარაა, კიდევ შეგხვდები.',
};
