import type { Story } from './types.ts';

/**
 * The third ride of the grandmother's chain: Nino herself, the dentist, in a taxi the grandmother booked from her
 * phone. Dry, tired, and not to be asked about teeth. She remembers what the driver answered before. Approved by the
 * user as drafted (15 Dec 2026), with the grandmother called only "ბებო", since her name differs from game to game.
 * Voiced (npm run voice -- marriage3): Nino with Tako's voice, the driver with Sandro's. She has no model of her own
 * yet: one of the women of the street stands in for her.
 */
export const marriage3: Story = {
  id: 'marriage3',
  title: 'Nino',
  who: ['woman-blazer'],
  after: 'marriage2',
  gap: 2,
  as: { id: 'woman-blazer', name: 'Nino K.', ka: 'ნინო', rating: 4.9, rides: 212, note: 'booked from her phone by somebody else' },
  beats: [
    { say: 'თქვენ ხართ, არა? თეთრი მანქანა.', voice: 'marriage3/hello-1' },
    { you: 'ბებომ გამოგიძახათ?', voice: 'marriage3/hello-2' },
    { say: 'ბებომ ჩემი ტელეფონი აიღო და სამჯერ გააუქმა, სანამ თქვენ არ გამოჩნდით.', voice: 'marriage3/hello-3' },
    { say: 'თქვენზე ყველაფერი ვიცი. უფრო სწორად, ის, რაც მან მოიგონა.', voice: 'marriage3/hello-4' },
    {
      when: 'marriage2.forgot',
      then: [{ say: 'კვირას მოსვლა დაგავიწყდათ. ეს ერთადერთია, რაც თქვენში მომეწონა.', voice: 'marriage3/forgot-1' }],
      else: [{ say: 'მითხრა, კვირაობითაც მუშაობსო. თითქოს ეს კარგია.', voice: 'marriage3/worked-1' }],
    },
    {
      ask: 'ტოლმა შეჭამეთ?', voice: 'marriage3/dolma-1',
      replies: [
        { text: 'ბოლომდე.', voice: 'marriage3/dolma-2', mood: 1, fact: 'ate', then: [{ say: 'მაშინ დაკარგული ხართ. ახლა მისი ვალი გაქვთ.', voice: 'marriage3/dolma-3' }] },
        { text: 'ნახევარი.', voice: 'marriage3/dolma-half-2', fact: 'half', then: [{ say: 'ნახევარი? გაიგებს. ქვაბს წონის.', voice: 'marriage3/dolma-half-3' }] },
      ],
      silentFact: 'quiet',
    },
    { say: 'ერთი თხოვნა მაქვს: კბილებზე არაფერი მკითხოთ. მთელი დღე სხვის პირში ვიყურები.', voice: 'marriage3/teeth-1' },
    {
      ask: 'თქვენ რა უთხარით მას ჩემზე?', voice: 'marriage3/told-1',
      replies: [
        { text: 'არაფერი. ლაპარაკის საშუალება არ მომცა.', voice: 'marriage3/told-2', mood: 1, fact: 'honest', then: [{ say: 'აი, ეს მჯერა.', voice: 'marriage3/told-3' }] },
        { text: 'რომ სიამოვნებით გაგიცნობდით.', voice: 'marriage3/told-keen-2', fact: 'keen', then: [{ say: 'ეგ არ გითქვამთ. მაგრამ მან ასე მომიყვა.', voice: 'marriage3/told-keen-3' }] },
      ],
      silentFact: 'quiet2',
    },
    { say: 'იცით, რა არის ყველაზე ცუდი? კვირას მაინც მოგიწევთ მოსვლა. თორემ ყოველ ხუთშაბათს ჩემს აპში თქვენ იქნებით.', voice: 'marriage3/sunday-1' },
  ],
  end: 'ქვაბი არ დაგავიწყდეთ. ცარიელი. კვირას, ორ საათზე. მე არ მითქვამს.',
  endVoice: 'marriage3/sunday-2',
  cut: 'უკვე მოვედით. უთხარით, რომ ჩუმად ვიჯექი. არ დაიჯერებს.',
  cutVoice: 'marriage3/cut-1',
};
