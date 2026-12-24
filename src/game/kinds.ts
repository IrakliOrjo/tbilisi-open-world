// How many kinds of car, passer-by and animal there are in the streets (step O3.2). At the lowest quality level about
// half: each kind has pictures and shapes of its own in memory, however few of them are about. The streets are as
// full as ever, only less varied. main.ts sets it from the quality level before anything is loaded.
export const kinds = { few: false };

/** The cars there are when there are few kinds (folders of public/vehicles): the commonest, the player's own, the bus lines' and one four-by-four. */
const FEW_CARS = new Set(['taxi', 'prius', 'camry', 'land-cruiser', 'marshrutka']);
/** The passers-by when there are few kinds (folders of public/characters). */
const FEW_PEOPLE = new Set(['woman-trench', 'man-leather', 'grandma', 'student']);

export const carThere = (id: string): boolean => !kinds.few || FEW_CARS.has(id);
export const personThere = (id: string): boolean => !kinds.few || FEW_PEOPLE.has(id);
/** Of `n` kinds of dog or cat, how many there are. */
export const animalsThere = (n: number): number => (kinds.few ? Math.ceil(n / 2) : n);
