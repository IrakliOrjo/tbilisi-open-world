// A passenger's ready remarks (src/game/stories/index.ts REACTIONS), by who says them: '<person>-<moment>', two
// lines each, in the order they stand there. 14 Dec 2026: the grandmother only, with Tsitso's voice.
import type { Script } from './cast.ts';

export const script: Script = {
  'grandma-hello': [
    ['tsitso', '[getting into a taxi, warm old woman] გამარჯობა, შვილო.'],
    ['tsitso', '[getting into a taxi, cheerful] გაგიმარჯოს, შვილო.'],
  ],
  'grandma-brake': [
    ['tsitso', '[startled, scolding] ნელა, შვილო, გული გამისკდა!'],
    ['tsitso', '[startled] ოჰ! ფრთხილად, ბებერი ძვლები მაქვს.'],
  ],
  'grandma-fast': [
    ['tsitso', '[uneasy, chiding] სად მიგეჩქარება, შვილო? მე არსად მეჩქარება.'],
    ['tsitso', '[grumbling] ჩემს დროს ასე სწრაფად არ დადიოდნენ.'],
  ],
  'grandma-knock': [
    ['tsitso', '[frightened] ვაიმე! ეს რა იყო?'],
    ['tsitso', '[frightened gasp] უი, დედა!'],
  ],
  'grandma-bye': [
    ['tsitso', '[getting out, fond] გაიხარე, შვილო.'],
    ['tsitso', '[getting out, a blessing] ღმერთმა ხელი მოგიმართოს.'],
  ],
};
