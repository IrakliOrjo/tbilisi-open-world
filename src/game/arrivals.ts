// Models that come when they are needed (step O3): cars, passers-by and animals are asked for when one of their kind
// is about to be seen, and are fetched and made ready one or two at a time, the most wanted first, so that they take
// neither the line nor the processor from the streets. Nothing is fetched until `open()`: the ground under the
// player and their own car come first.

/** Who goes first when several wait: the player's own car, then what fills the street. */
export const FIRST = 0, CARS = 1, PEOPLE = 2, ANIMALS = 3;

const AT_ONCE = 2;
const waiting: { rank: number; n: number; work: () => Promise<void> }[] = [];
let busy = 0, busyFirst = 0, asked = 0, opened = false;

function next(): void {
  while (busy < AT_ONCE && waiting.length && (opened || waiting[0].rank === FIRST)) {
    const { rank, work } = waiting.shift()!, first = rank <= CARS ? 1 : 0;
    busy++;
    busyFirst += first;
    void work().catch((e: unknown) => console.warn('Something that was to arrive did not.', e)).finally(() => { busy--; busyFirst -= first; next(); });
  }
}

/** Waits until a picture has been drawn: between the heavy steps of making a model ready, so that they do not add up to one long pause. */
export const breath = (): Promise<void> => new Promise((done) => {
  // (A page that is not in view draws nothing: then a moment will do.)
  const late = setTimeout(done, 100);
  requestAnimationFrame(() => { clearTimeout(late); setTimeout(done); });
});

/** Puts a piece of loading in the queue. `work` deals with its own failures. */
export function arrive(rank: number, work: () => Promise<void>): void {
  waiting.push({ rank, n: asked++, work });
  waiting.sort((a, b) => a.rank - b.rank || a.n - b.n);
  next();
}

/** The player is at the wheel: the rest may come. */
export function openArrivals(): void {
  if (opened) return;
  opened = true;
  next();
}

/** How many are still to come, how many of them are cars, and whether the queue is open. */
export const arrivals = {
  get left(): number { return waiting.length + busy; },
  get cars(): number { return busyFirst + waiting.filter((w) => w.rank <= CARS).length; },
  get opened(): boolean { return opened; },
};
