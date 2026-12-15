// Step S4.1: demand by the hour. A shift runs through a day of the town, from early morning until after midnight,
// and the days are the days of a week (day 1 is a Monday). How many people want a taxi depends on the hour and the
// day: a rush in the morning and in the evening on working days, quiet afternoons, busy nights on Friday and
// Saturday, a slow Sunday. When many ask, requests come quicker and the app raises the fare.

/** The shift on the town's clock: the hour it begins at, and how many hours of the town it lasts (07:00 to 01:00). */
export const SHIFT = { from: 7, hours: 18 };
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** The weekday of a working day (0 is Monday): day 1 is a Monday. */
export const weekdayOf = (day: number): number => (((Math.floor(day) - 1) % 7) + 7) % 7;

/**
 * How many ask for a taxi, by the hour, as a share of an ordinary hour (1): the points of a line, [hour, demand].
 * The hours after midnight are written on from 24. (The numbers are a first guess.)
 */
type Curve = [number, number][];
const WORKDAY: Curve = [[7, 0.9], [8, 1.6], [9.5, 1.6], [10.5, 0.5], [16, 0.5], [17.5, 1.7], [19.5, 1.7], [21, 1], [23, 0.6], [25, 0.4]];
const FRIDAY: Curve = [[7, 0.9], [8, 1.6], [9.5, 1.6], [10.5, 0.5], [16, 0.5], [17.5, 1.7], [19.5, 1.7], [21, 1.2], [22.5, 1.7], [25, 1.7]];
const SATURDAY: Curve = [[7, 0.4], [10, 0.6], [13, 0.9], [18, 1.1], [21, 1.2], [22.5, 1.8], [25, 1.8]];
const SUNDAY: Curve = [[7, 0.3], [11, 0.6], [14, 0.8], [19, 0.9], [22, 0.6], [25, 0.4]];
const CURVES = [WORKDAY, WORKDAY, WORKDAY, WORKDAY, FRIDAY, SATURDAY, SUNDAY];

/**
 * From this much demand on the app raises the fare: by `share` of what the demand is over the ordinary, to the tenth
 * (demand 1.7: fares ×1.4). Under `quiet` the hour is called quiet. Step S4.3: rain multiplies the demand by `rain`.
 */
export const SURGE = { from: 1.3, share: 0.6, quiet: 0.7, rain: 1.4 };

export interface Demand {
  /** How many ask, as a share of an ordinary hour: requests come this much quicker. */
  rate: number;
  /** What the app multiplies a fare by (1: nothing). */
  surge: number;
  /** What the app calls the hour. */
  label: string;
  busy: boolean;
  quiet: boolean;
}

/** The demand on a weekday (0 is Monday) at an hour of the clock (0 to 24), in the rain or not. */
export function demandAt(weekday: number, hour: number, rain = false): Demand {
  const curve = CURVES[weekdayOf(weekday + 1)], h = hour < SHIFT.from ? hour + 24 : hour;
  let d = curve[curve.length - 1][1];
  if (h <= curve[0][0]) d = curve[0][1];
  else for (let i = 1; i < curve.length; i++) {
    const [h0, d0] = curve[i - 1], [h1, d1] = curve[i];
    if (h <= h1) { d = d0 + ((d1 - d0) * (h - h0)) / (h1 - h0); break; }
  }
  const rate = d * (rain ? SURGE.rain : 1), busy = rate >= SURGE.from, quiet = rate < SURGE.quiet;
  const surge = busy ? Math.round((1 + (rate - 1) * SURGE.share) * 10) / 10 : 1;
  // (Rain alone can make an hour busy: it is then called by the rain.)
  const label = busy ? (d < SURGE.from ? 'Rain' : h < 12 ? 'Morning rush' : h < 21 ? 'Evening rush' : 'Busy night') : quiet ? 'Quiet' : 'Steady';
  return { rate, surge, label, busy, quiet };
}

/** 8.5 → "08:30". */
export const hhmm = (hour: number): string => {
  const m = Math.floor((((hour % 24) + 24) % 24) * 60 + 1e-6);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * What comes next on a weekday after an hour of the clock: the hour (to the quarter) at which the app calls the time
 * something else, and what. Null when nothing changes before the shift ends.
 */
export function nextChange(weekday: number, hour: number, rain = false): { at: number; label: string; surge: number } | null {
  const from = hour < SHIFT.from ? hour + 24 : hour, now = demandAt(weekday, hour, rain).label;
  for (let h = Math.floor(from * 4) / 4 + 0.25; h <= SHIFT.from + SHIFT.hours; h += 0.25) {
    const d = demandAt(weekday, h % 24, rain);
    if (d.label !== now) return { at: h % 24, label: d.label, surge: d.surge };
  }
  return null;
}
