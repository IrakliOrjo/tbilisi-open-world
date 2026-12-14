// Phase S1: the working day. A day is one shift of so many minutes of play. The app shows the time left; when it
// runs out no new requests come, a ride under way is finished, and then the day's screen comes up. Enter begins
// the next day.
import type { Rides } from './rides.ts';
import type { Words } from './words.ts';

/** A working day: how long the shift lasts, s of play (the user's word: 15 minutes), and when the driver is told it is nearly over. */
export const DAY = { seconds: 15 * 60, warn: 120 };
/** After the last ride ends the screen waits this long, s, so that the fare and the rating are seen first. */
const PAUSE = 3;

/** What the save keeps of the day. */
export interface DayState {
  /** Which day it is, from 1. */
  number: number;
  /** Seconds of the shift left. */
  left: number;
}

/** 754 → "12:34". */
export const clock = (seconds: number): string => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;

export class Day {
  number = 1;
  left = DAY.seconds;
  /** The day's screen is up: the game waits for Enter. */
  showing = false;
  /** Called when the day's number or its screen changes, e.g. to save. */
  onChange: (() => void) | null = null;

  protected readonly rides: Rides;
  protected readonly words: Words;
  protected readonly screen: HTMLElement;
  private pause = PAUSE;
  private warned = false;

  constructor(rides: Rides, words: Words) {
    this.rides = rides;
    this.words = words;
    this.screen = Object.assign(document.createElement('div'), { id: 'day', className: 'panel', hidden: true });
    document.body.append(this.screen);
  }

  /** The shift's time is up (a ride may still be under way). */
  get over(): boolean {
    return this.left <= 0;
  }

  get state(): DayState {
    return { number: this.number, left: Math.ceil(this.left) };
  }

  /** Puts the day back as it was saved; with nothing saved, the first day begins. */
  restore(s: DayState | undefined): void {
    this.number = Math.max(1, Math.floor(s?.number ?? 1));
    this.left = Math.min(DAY.seconds, Math.max(0, s?.left ?? DAY.seconds));
    this.warned = this.left <= DAY.warn;
    this.pause = PAUSE;
    this.showing = false;
    this.screen.hidden = true;
    this.rides.closed = this.left <= 0;
  }

  /** Call every frame of play. */
  update(dt: number): void {
    if (this.showing) return;
    const R = this.rides, busy = R.stage !== 'free' && R.stage !== 'request';
    if (this.left > 0) {
      this.left = Math.max(0, this.left - dt);
      if (!this.warned && this.left <= DAY.warn) {
        this.warned = true;
        this.words.message('Taxi', `${Math.round(DAY.warn / 60)} minutes of your shift are left.`);
      }
      if (this.left > 0) return;
      // Time is up: nobody new asks, and whoever is in the car or waiting for it is still served.
      R.closed = true;
      if (busy) this.words.message('Taxi', 'Your shift is over. Finish this ride: no new requests will come.');
      return;
    }
    if (busy) { this.pause = PAUSE; return; }
    if ((this.pause -= dt) <= 0) this.end();
  }

  /** Ends the day now and shows its screen (also for the checks). */
  end(): void {
    if (this.showing) return;
    this.left = 0;
    this.rides.closed = true;
    this.showing = true;
    this.fill();
    this.screen.hidden = false;
    this.onChange?.();
  }

  /** The next day begins. */
  next(): void {
    if (!this.showing) return;
    this.number++;
    this.left = DAY.seconds;
    this.warned = false;
    this.pause = PAUSE;
    this.showing = false;
    this.screen.hidden = true;
    this.rides.closed = false;
    this.words.message('Taxi', `Day ${this.number}. Your shift has begun.`);
    this.onChange?.();
  }

  /** While the day's screen is up it takes every key; Enter begins the next day. */
  key(e: KeyboardEvent): boolean {
    if (!this.showing) return false;
    if (e.code === 'Enter' && !e.repeat) this.next();
    return true;
  }

  /** What the day's screen says. */
  protected fill(): void {
    const el = (cls: string, text: string): HTMLElement => Object.assign(document.createElement('div'), { className: cls, textContent: text });
    const keys = el('keys', ' begin the next day');
    keys.prepend(Object.assign(document.createElement('kbd'), { textContent: 'Enter' }));
    this.screen.replaceChildren(el('head', `Day ${this.number} is over`), keys);
  }
}
