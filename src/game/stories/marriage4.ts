import type { Story } from './types.ts';

/**
 * The fourth and last ride of the grandmother's chain: Nino and the grandmother together, both waiting at the kerb.
 * The grandmother asks for the pot back and for the driver's verdict on Nino; Nino keeps her dry. It remembers how
 * much of the dolma the driver ate on ride 3. Approved by the user as drafted (15 Dec 2026); the one change: Nino's
 * "ბებო, ეს სხვა მოწონებაა" follows only the answer that gives her cause ("I like this man"). The grandmother speaks
 * with Tsitso's voice, Nino with Tako's, the driver with Sandro's (npm run voice -- marriage4).
 */
export const marriage4: Story = {
  id: 'marriage4',
  title: 'Nino and the grandmother',
  who: ['woman-blazer'],
  after: 'marriage3',
  gap: 2,
  as: { id: 'woman-blazer', name: 'Nino K.', ka: 'ნინო', rating: 4.9, rides: 213, note: 'two passengers' },
  with: { id: 'grandma', teller: 'marriage', ka: 'ბებო' },
  beats: [
    { say: 'აი, ხომ გითხარი, თეთრი მანქანა ჰყავს-მეთქი.', by: 'other', voice: 'marriage4/hello-1' },
    { say: 'ბებო, ეს ტაქსია. ყველა თეთრია.', voice: 'marriage4/hello-2' },
    {
      when: 'marriage3.ate',
      then: [{ say: 'ბოლომდე შეჭამა. ნინო, გესმის? ბოლომდე.', by: 'other', voice: 'marriage4/ate-1' }],
      else: [{ when: 'marriage3.half', then: [{ say: 'ნახევარი შეჭამა. მე არ მითქვამს.', voice: 'marriage4/half-1' }] }],
    },
    {
      ask: 'ქვაბი სად არის?', by: 'other', voice: 'marriage4/pot-1',
      replies: [
        { text: 'საბარგულშია, გარეცხილი.', voice: 'marriage4/pot-2', mood: 1, fact: 'washed', then: [{ say: 'გარეცხილი! ნინო, გაიგე? რეცხავს.', by: 'other', voice: 'marriage4/pot-3' }] },
        { text: 'სახლში დამრჩა.', voice: 'marriage4/pot-home-2', fact: 'home', then: [{ say: 'არა უშავს. ესე იგი, კიდევ ერთხელ მოხვალ.', by: 'other', voice: 'marriage4/pot-home-3' }] },
      ],
      silentFact: 'quiet',
    },
    { say: 'ბებო, კაცს მუშაობა აცადე.', voice: 'marriage4/work-1' },
    { say: 'ვაცდი. მე მხოლოდ ვზივარ.', by: 'other', voice: 'marriage4/work-2' },
    {
      ask: 'შენ ეს მითხარი, შვილო: ნინო როგორი მგზავრია?', by: 'other', voice: 'marriage4/stars-1',
      replies: [
        {
          text: 'ხუთი ვარსკვლავი.', voice: 'marriage4/stars-2', mood: 1, fact: 'five',
          then: [
            { say: 'ოთხი გეთქვათ, დაიჯერებდა.', voice: 'marriage4/stars-3' },
            { say: 'ხუთი! მე ვიცოდი.', by: 'other', voice: 'marriage4/stars-4' },
          ],
        },
        {
          text: 'კბილებზე არაფერი მიკითხავს.', voice: 'marriage4/teeth-2', mood: 1, fact: 'teeth',
          then: [
            { say: 'აი, ეს კაცი მომწონს.', voice: 'marriage4/teeth-3' },
            { say: 'მოგწონს? გავიგონე. მოწმე ვარ.', by: 'other', voice: 'marriage4/teeth-4' },
            { say: 'ბებო, ეს სხვა მოწონებაა.', voice: 'marriage4/teeth-5' },
            { say: 'მოწონება მოწონებაა.', by: 'other', voice: 'marriage4/teeth-6' },
          ],
        },
      ],
      silentFact: 'quiet2',
    },
  ],
  end: 'კვირას, ორ საათზე. ახლა უკვე ორივე გელოდებით.',
  endBy: 'other',
  endVoice: 'marriage4/sunday-1',
  endMore: [{ say: 'მე არ გელოდებით. მაგრამ ტოლმა კარგი იქნება.', voice: 'marriage4/sunday-2' }],
  cut: 'ეჰ, მოკლე გზა იყო. ნინო, ნომერი შენ მიეცი, მე სათვალე არ მაქვს.',
  cutBy: 'other',
  cutVoice: 'marriage4/cut-1',
};
