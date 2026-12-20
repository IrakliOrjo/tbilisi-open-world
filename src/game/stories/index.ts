import { jaba } from './jaba.ts';
import { lamara } from './lamara.ts';
import { lemon } from './lemon.ts';
import { marriage } from './marriage.ts';
import { marriage2 } from './marriage2.ts';
import { marriage3 } from './marriage3.ts';
import { marriage4 } from './marriage4.ts';
import { office } from './office.ts';
import type { Story } from './types.ts';

/** Every story there is. To add one: write its file beside these and put it in this list. */
export const STORIES: Story[] = [marriage, marriage2, marriage3, marriage4, office, lemon, jaba, lamara];

/**
 * Step T8.1 (begun): what a passenger says to what the driver does, with no story needed. Three ways of speaking:
 * the old, the grown and the young. One line is picked from each list at random.
 */
export type Manner = 'elder' | 'adult' | 'young';
export const MANNER: Record<string, Manner> = {
  grandma: 'elder', grandpa: 'elder',
  'woman-trench': 'adult', 'man-leather': 'adult', 'woman-blazer': 'adult',
  student: 'young', 'girl-puffer': 'young', 'man-tracksuit': 'young',
};
/** (Step S2.3: `red` is the taxi driving through a red light, `flash` a speed camera catching it.) */
export type Moment = 'hello' | 'brake' | 'fast' | 'knock' | 'red' | 'flash' | 'bye';
export const REACTIONS: Record<Moment, Record<Manner, string[]>> = {
  hello: {
    elder: ['გამარჯობა, შვილო.', 'გაგიმარჯოს, შვილო.'],
    adult: ['გამარჯობა.', 'გამარჯობათ.'],
    young: ['სალამი.', 'გამარჯობა.'],
  },
  brake: {
    elder: ['ნელა, შვილო, გული გამისკდა!', 'ოჰ! ფრთხილად, ბებერი ძვლები მაქვს.'],
    adult: ['ფრთხილად, თუ შეიძლება.', 'ასე მკვეთრად ნუ ამუხრუჭებთ, გთხოვთ.'],
    young: ['ვაუ, ნელა!', 'ტელეფონი კინაღამ გამივარდა.'],
  },
  fast: {
    elder: ['სად მიგეჩქარება, შვილო? მე არსად მეჩქარება.', 'ჩემს დროს ასე სწრაფად არ დადიოდნენ.'],
    adult: ['აქ კამერები დგას, იცით?', 'ცოტა ნელა, გთხოვთ.'],
    young: ['მაგარია. ოღონდ ჯარიმა შენია.', 'ნელა, ძმაო, ცოცხალი მინდა მისვლა.'],
  },
  knock: {
    elder: ['ვაიმე! ეს რა იყო?', 'უი, დედა!'],
    adult: ['ეს... ნორმალურია?', 'ყველაფერი რიგზეა?'],
    young: ['ეს სტორიში უნდა დამედო.', 'ოპა. ცოცხლები ვართ?'],
  },
  red: {
    elder: ['შვილო, წითელი ენთო!', 'წითელზე ვინ გადის, შვილო? ღმერთო, შენ დაგვიფარე.'],
    adult: ['წითელზე გაიარეთ.', 'ეს წითელი იყო, ხომ იცით?'],
    young: ['წითელი იყო, ძმაო.', 'ოპა, წითელზე გავედით.'],
  },
  flash: {
    elder: ['ეს რამ გაანათა? გადაგვიღეს, შვილო?', 'აი, ახლა ჯარიმაც მოგივა.'],
    adult: ['კამერამ გადაგვიღო.', 'აი, კამერაც. ჯარიმა მოგივათ.'],
    young: ['გადაგვიღეს. გაიღიმე მაინც.', 'ჯარიმა ჩაგეწერა, ძმაო.'],
  },
  bye: {
    elder: ['გაიხარე, შვილო.', 'ღმერთმა ხელი მოგიმართოს.'],
    adult: ['გმადლობთ, ნახვამდის.', 'მადლობა, კარგად ბრძანდებოდეთ.'],
    young: ['მადლობა, კარგად!', 'მადლობა, ძმაო.'],
  },
};
