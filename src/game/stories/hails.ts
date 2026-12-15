// Step S5.4: what is said through the window when somebody waves the taxi down and the price is argued over, and
// when one of them runs for it and is caught (hails.ts). In Georgian, a first draft for the user to refine; nothing
// here is voiced. {to} is where they are going ("…ქუჩამდე"), {p} a price in lari.
import type { Manner } from './index.ts';

export const HAGGLE: {
  offer: Record<Manner, string>; near: Record<Manner, string>;
  take: string; price: string; refuse: string;
  agreed: string[]; grudging: string[]; counter: string[]; fine: string; no: string;
  walks: string[]; refused: string[];
  caught: string[];
} = {
  // What they ask for and offer, with the street known and without.
  offer: {
    elder: '{to} {p} ლარად წამიყვან, შვილო?',
    adult: 'გამარჯობა. {to} {p} ლარად წამიყვანთ?',
    young: 'სალამი. {to} {p} ლარად წამიყვან?',
  },
  near: {
    elder: 'აქვე მივდივარ, შვილო. {p} ლარად წამიყვან?',
    adult: 'გამარჯობა. აქვე მივდივარ, {p} ლარად წამიყვანთ?',
    young: 'სალამი. აქვე ვარ, {p} ლარად წამიყვან?',
  },
  // The driver's answers.
  take: 'კარგი, წავედით.',
  price: '{p} ლარი.',
  refuse: 'ვერ წაგიყვანთ.',
  // They agree to the driver's price: gladly, and when it is a good deal more than the meter would say.
  agreed: ['კარგი, იყოს {p}.', 'კარგი, წავედით.'],
  grudging: ['ძვირია, მაგრამ მეჩქარება. იყოს.', 'ეჰ, კარგი. {p} იყოს.'],
  // They will not pay that, and name their last price; the driver's two answers to it.
  counter: ['{p} ლარზე მეტი არ მაქვს.', 'ბევრია. {p}-ზე შევთანხმდეთ?'],
  fine: 'კარგი, წავედით.',
  no: 'არა, ნახვამდის.',
  // They walk off: the price was too much, or the driver would not take them.
  walks: ['ძვირია. სხვას გავაჩერებ.', 'მაგ ფასად ფეხით წავალ.'],
  refused: ['კარგი, სხვას გავაჩერებ.', 'არა უშავს.'],
  // The runner, caught.
  caught: ['კარგი, კარგი! აი, აიღე.', 'ვიხუმრე, ძმაო, ვიხუმრე! აი, ფული.'],
};

/** "As far as <street>": the street's name in Georgian with -მდე. */
export function upTo(name: string): string {
  if (name.endsWith('მოედანი')) return `${name.slice(0, -3)}ნამდე`;
  if (/[აეოუ]$/.test(name)) return `${name}მდე`;
  if (name.endsWith('ი')) return `${name.slice(0, -1)}ამდე`;
  return `${name}ამდე`;
}
