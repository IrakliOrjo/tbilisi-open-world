// The woman between her boss's calls (src/game/stories/office.ts), 20 Dec 2026: she speaks with Nana's voice, the
// driver with Sandro's. One take per scene; where the driver may answer two ways, the second way has a scene of its
// own that begins with her question again (so the answer is said as an answer), and that first clip is not used.
import type { Script } from './cast.ts';

export const script: Script = {
  call: [
    ['nana', '[polite, hurried, phone ringing] უკაცრავად, ერთი წუთით. სამსახურიდან მირეკავენ.'],
    ['nana', '[into the phone, flat, patience running out] კი, გიორგი. არა, გიორგი. ხვალ, გიორგი.'],
    ['nana', '[hanging up, tired, wry] ბოდიში. უფროსია. შაბათ-კვირასაც არ ისვენებს, და არც მე მასვენებს.'],
  ],
  taxi: [
    ['nana', '[friendly, making conversation] თქვენ დიდი ხანია, რაც ტაქსიზე მუშაობთ?'],
    ['sandro', '[plainly] რამდენიმე თვეა.'],
    ['nana', '[wistful, half joking] და მოგწონთ? მე ხანდახან ვფიქრობ: ყველაფერს თავს დავანებებ და მეც საჭესთან დავჯდები.'],
  ],
  'taxi-temp': [
    ['nana', '[friendly, making conversation] თქვენ დიდი ხანია, რაც ტაქსიზე მუშაობთ?'],
    ['sandro', '[a little defensive] ეს დროებითია.'],
    ['nana', '[dry, knowing laugh] ყველაფერი დროებითია. მეც დროებით მივედი ამ სამსახურში. შვიდი წლის წინ.'],
  ],
  boss: [
    ['nana', '[envious, light] სამაგიეროდ, თქვენ უფროსი არ გყავთ.'],
    ['sandro', '[dry] აპლიკაცია მყავს. ოც პროცენტს იღებს.'],
    ['nana', '[wry, amused] ჩემი ნერვების ორმოც პროცენტს იღებს. თქვენ უკეთეს დღეში ხართ.'],
    ['nana', '[getting out, relaxed, grateful] გმადლობთ. მშვიდი მგზავრობა იყო. იშვიათია.'],
  ],
  cut: [
    ['nana', '[surprised, pleasant] ოჰ, უკვე? გმადლობთ, სწრაფად მოვედით.'],
  ],
};
