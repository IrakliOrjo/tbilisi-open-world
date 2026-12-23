// Leaving parts of the game out, to measure what each one costs: `?off=voices,cars` in the address (step O0.2).
// Nothing is left out without it. Used by tools/measure; `?traffic=0`, `?people=0` and `?dogs=0` do the same for
// what moves in the streets, and `off` takes "traffic", "people" and "animals" for them, so that one word serves all.
export const PARTS = ['voices', 'sounds', 'cars', 'traffic', 'people', 'animals', 'trees', 'far', 'farground', 'tiles', 'shadows'] as const;
export type Part = (typeof PARTS)[number];

const asked = new Set(typeof location === 'undefined' ? [] : (new URLSearchParams(location.search).get('off') ?? '').split(',').filter(Boolean));
for (const word of asked) if (!(PARTS as readonly string[]).includes(word)) console.warn(`?off=${word}: there is no such part. There are: ${PARTS.join(', ')}.`);

/** Whether this visit leaves the part out. */
export const off = (part: Part): boolean => asked.has(part);
