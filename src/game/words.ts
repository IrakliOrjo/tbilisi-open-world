// Step 10.5: words on screen. A subtitle with the speaker's name, a line for
// what to do now, a card for a mission passed or failed, and a small phone
// that rings up messages. The mission engine (Phase 15) drives all of these;
// for now the checks and ?test=money do.

export interface Line {
  speaker: string;
  text: string;
  /** Seconds; by default long enough to read, or as long as its recording. */
  seconds?: number;
  /** Its recording, as npm run add:voice names it ('<mission>/<scene>-<n>'): played while the line is up. */
  voice?: string;
}
/** A recording being played under a line. */
export interface Spoken { seconds: number; stop(): void }
export interface Message { from: string; text: string; at: string }
export type WordsEvent = 'message' | 'ring' | 'calling' | 'hang-up' | 'passed' | 'failed' | 'pick' | 'objective';

/** Seconds a subtitle stays: a little time to look up, and a reading pace of about fifteen characters a second. */
const readTime = (text: string): number => Math.min(9, 1.4 + text.length / 15);

export class Words {
  /** Every message the phone has had, newest last. */
  readonly messages: Message[] = [];
  private readonly subEl: HTMLElement;
  private readonly objEl: HTMLElement;
  private readonly cardEl: HTMLElement;
  private readonly phoneEl: HTMLElement;
  private queue: { line: Line; done: () => void }[] = [];
  private waiting: { left: number; lines: Line[]; call?: { who: string; out: boolean } }[] = [];
  private current: { line: Line; left: number; done: () => void } | null = null;
  private readonly choiceEl: HTMLElement;
  private readonly clockEl: HTMLElement;
  private clockShown = '';
  private readonly meterEl: HTMLElement;
  private meterShown = '';
  private choice: { count: number; done: (n: number) => void } | null = null;
  private cardLeft = 0;
  private phoneLeft = 0;
  /** A phone call in progress (step 15.6): ringing while `ring` lasts, then its lines one by one. */
  private callNow: { who: string; out: boolean; lines: Line[]; i: number; ring: number; left: number; done: () => void } | null = null;
  private readonly unseen: Message[] = [];
  /** Set by the game: the time of day in hours, stamped on each message. */
  hours: () => number = () => 12;
  /** Plays a line's recording, heard through a phone when `phone`; null when there is none to play. Set by the game. */
  speak: ((voice: string, phone: boolean) => Spoken | null) | null = null;
  /** The recordings under the subtitle on now and under the call line on now (a call can go on over a scene's lines). */
  private readonly spoken: { sub: Spoken | null; call: Spoken | null } = { sub: null, call: null };
  /** Told of what the player would hear (Phase S): a message shown, a call ringing or ending, a card, a pick, a new objective. */
  onEvent: ((e: WordsEvent) => void) | null = null;

  constructor(root: HTMLElement) {
    const el = (id: string, cls = ''): HTMLElement => {
      const e = Object.assign(document.createElement('div'), { id, className: cls });
      e.hidden = true;
      root.append(e);
      return e;
    };
    this.subEl = el('subtitle');
    this.objEl = el('objective');
    this.cardEl = el('card');
    this.phoneEl = el('phone');
    this.choiceEl = el('choice', 'panel');
    this.clockEl = el('clock', 'mono');
    this.meterEl = el('meter');
    this.meterEl.append(document.createElement('span'), document.createElement('i'));
    this.meterEl.lastElementChild!.append(document.createElement('b'));
  }

  /** Queues a spoken line; the promise settles when it has been shown. */
  say(speaker: string, text: string, seconds?: number, voice?: string): Promise<void> {
    return new Promise((done) => this.queue.push({ line: { speaker, text, seconds, voice }, done }));
  }

  /** Several lines in turn. */
  async talk(lines: Line[]): Promise<void> {
    for (const l of lines) await this.say(l.speaker, l.text, l.seconds, l.voice);
  }

  /** Skips the line being shown (a key press during a scene). */
  skip(): void {
    if (this.current) this.current.left = 0;
  }

  /** Lines to be said in a while (a remark on the way): dropped by hush() if the moment never comes. */
  later(seconds: number, lines: Line[]): void {
    this.waiting.push({ left: seconds, lines });
  }

  /** A call to come in a while, over whatever is going on then: dropped by hush() too. */
  callLater(seconds: number, who: string, lines: Line[], out = false): void {
    this.waiting.push({ left: seconds, lines, call: { who, out } });
  }

  /** Who is saying the line on screen now (the name as written in it), or null. */
  get speaking(): string | null { return this.current?.line.speaker || null; }

  /** Drops every line still to come. */
  hush(): void {
    this.waiting = [];
    for (const q of this.queue) q.done();
    this.queue = [];
    this.skip();
  }

  /** What to do now, or null to clear it. */
  objective(text: string | null): void {
    if (text && text !== this.objectiveText) this.onEvent?.('objective');
    this.objEl.hidden = !text;
    this.objEl.textContent = text ?? '';
    if (text) this.objEl.animate([{ opacity: 0, transform: 'translate(-50%, -6px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 350, easing: 'ease-out' });
  }

  get objectiveText(): string {
    return this.objEl.hidden ? '' : this.objEl.textContent ?? '';
  }

  /** The big card in the middle: "Mission passed" with what it paid, or "Mission failed" with why. */
  card(kind: 'passed' | 'failed', title: string, detail = '', seconds = 4.5): void {
    this.cardEl.className = kind;
    const head = Object.assign(document.createElement('div'), { className: 'head', textContent: kind === 'passed' ? 'Mission passed' : 'Mission failed' });
    const name = Object.assign(document.createElement('div'), { className: 'name', textContent: title });
    this.cardEl.replaceChildren(head, name);
    if (detail) this.cardEl.append(Object.assign(document.createElement('div'), { className: 'detail', textContent: detail }));
    this.cardEl.hidden = false;
    this.onEvent?.(kind);
    this.cardEl.animate([{ opacity: 0, transform: 'translate(-50%, -50%) scale(0.96)' }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }], { duration: 300, easing: 'ease-out' });
    this.cardLeft = seconds;
  }

  /**
   * A short list to pick from, under the card, with a line over it or ("") none: Retry or Leave after a failed mission (step 15.1), an answer in a scene.
   * Number keys or a click pick; the promise gives the number picked, from 0 (or -1 when the list was taken away).
   */
  choose(title: string, options: string[]): Promise<number> {
    this.dismiss();
    const head = Object.assign(document.createElement('div'), { className: 'title', textContent: title });
    const rows = options.map((text, i) => {
      const b = Object.assign(document.createElement('button'), { className: 'option' });
      b.append(Object.assign(document.createElement('kbd'), { textContent: String(i + 1) }), Object.assign(document.createElement('span'), { textContent: text }));
      b.onclick = () => this.pick(i);
      return b;
    });
    this.choiceEl.replaceChildren(...(title ? [head] : []), ...rows);
    this.choiceEl.hidden = false;
    // The mouse is let go, so the list can be clicked.
    if (document.pointerLockElement) document.exitPointerLock();
    return new Promise((done) => { this.choice = { count: options.length, done }; });
  }

  /** True while a list is up: the game takes no other keys. */
  get choosing(): boolean {
    return this.choice !== null;
  }

  /** Picks the n-th option (from 0) of the list that is up. */
  pick(n: number): void {
    const c = this.choice;
    if (!c || n >= c.count) return;
    this.choice = null;
    this.choiceEl.hidden = true;
    if (n >= 0) this.onEvent?.('pick');
    c.done(n);
  }

  /** Takes the list away unanswered. */
  dismiss(): void {
    if (this.choice) this.pick(-1);
  }

  /** A key pressed while a list is up. True when the list used it. */
  key(e: KeyboardEvent): boolean {
    if (!this.choice) return false;
    const n = Number(e.key);
    if (n >= 1 && n <= this.choice.count && !e.repeat) this.pick(n - 1);
    return true;
  }

  /**
   * A bar under the objective (step 15.8) with a word beside it ("Noticed", "Losing them"): 0 empty to 1 full, red
   * from three quarters; null takes it away.
   */
  meter(label: string | null, value = 0): void {
    const v = Math.max(0, Math.min(1, value)), text = label === null ? '' : `${label}|${Math.round(v * 50)}`;
    if (text === this.meterShown) return;
    this.meterShown = text;
    this.meterEl.hidden = label === null;
    if (label === null) return;
    this.meterEl.firstElementChild!.textContent = label;
    (this.meterEl.querySelector('b') as HTMLElement).style.width = `${v * 100}%`;
    this.meterEl.classList.toggle('low', v >= 0.75);
  }

  /** The time left, under the objective (step 15.2), red in the last half minute; null takes it away. */
  clock(seconds: number | null): void {
    const s = seconds === null ? -1 : Math.max(0, Math.ceil(seconds));
    const text = s < 0 ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (text === this.clockShown) return;
    this.clockShown = text;
    this.clockEl.hidden = !text;
    this.clockEl.textContent = text;
    this.clockEl.classList.toggle('low', s >= 0 && s <= 30);
  }

  /** Takes the card away at once (a retry begins). */
  clearCard(): void {
    this.cardLeft = 0;
    this.cardEl.hidden = true;
  }

  /** A text message: the phone comes up with it for a few seconds. */
  message(from: string, text: string, seconds = 7): void {
    const h = this.hours(), at = `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
    const m = { from, text, at };
    this.messages.push(m);
    // (During a call the message waits its turn.)
    if (this.callNow) this.unseen.push(m); else { this.showPhone([m], seconds); this.onEvent?.('message'); }
  }

  /**
   * A phone call, on the small phone: it rings for a moment (`out`: the player is the one calling), then the lines
   * come up one by one, each for as long as it takes to read. The player goes on playing meanwhile. The promise
   * settles when the call is over. A call during another call does not happen (the promise settles at once).
   */
  call(who: string, lines: Line[], out = false): Promise<void> {
    if (this.callNow) return Promise.resolve();
    return new Promise((done) => {
      this.callNow = { who, out, lines, i: -1, ring: 1.8, left: 0, done };
      this.drawCall();
      this.onEvent?.(out ? 'calling' : 'ring');
    });
  }

  /** Whose call is on, or null. */
  get calling(): string | null {
    return this.callNow?.who ?? null;
  }

  /** Ends the call that is on. */
  hangUp(): void {
    const c = this.callNow;
    if (!c) return;
    this.callNow = null;
    this.hushVoice('call');
    this.phoneEl.hidden = true;
    this.phoneLeft = 0;
    this.onEvent?.('hang-up');
    c.done();
    const m = this.unseen.splice(0);
    if (m.length) { this.showPhone(m.slice(-3), 7); this.onEvent?.('message'); }
  }

  private drawCall(): void {
    const c = this.callNow!;
    const screen = Object.assign(document.createElement('div'), { className: 'screen call' });
    const ringing = c.i < 0;
    screen.append(Object.assign(document.createElement('div'), { className: 'bar', textContent: ringing ? (c.out ? 'Calling…' : 'Incoming call') : 'On a call' }));
    screen.append(Object.assign(document.createElement('div'), { className: ringing ? 'caller ringing' : 'caller', textContent: c.who }));
    // The line being said, and the one before it.
    for (const l of c.lines.slice(Math.max(0, c.i - 1), c.i + 1)) {
      const b = Object.assign(document.createElement('div'), { className: l.speaker === c.who ? 'bubble' : 'bubble mine' });
      b.append(Object.assign(document.createElement('div'), { className: 'from', textContent: l.speaker }), Object.assign(document.createElement('div'), { className: 'text', textContent: l.text }));
      screen.append(b);
    }
    this.phoneEl.replaceChildren(screen);
    const was = this.phoneEl.hidden;
    this.phoneEl.hidden = false;
    if (was) this.phoneEl.animate([{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'ease-out' });
    this.phoneLeft = 0;
  }

  /** Starts a line's recording (stopping the one before); gives how long the line stays up. */
  private voiceFor(line: Line, where: 'sub' | 'call', phone = false): number {
    this.hushVoice(where);
    const v = (this.spoken[where] = line.voice ? this.speak?.(line.voice, phone) ?? null : null);
    return line.seconds ?? (v ? v.seconds + 0.35 : readTime(line.text));
  }

  private hushVoice(where: 'sub' | 'call'): void {
    this.spoken[where]?.stop();
    this.spoken[where] = null;
  }

  /** Brings the phone up with the last few messages (a key), or puts it away. */
  togglePhone(): void {
    if (this.callNow) return;
    if (!this.phoneEl.hidden) { this.phoneLeft = 0; this.phoneEl.hidden = true; return; }
    this.showPhone(this.messages.slice(-3), 8, true);
  }

  private showPhone(list: Message[], seconds: number, history = false): void {
    const screen = Object.assign(document.createElement('div'), { className: 'screen' });
    screen.append(Object.assign(document.createElement('div'), { className: 'bar', textContent: history ? 'Messages' : 'New message' }));
    if (!list.length) screen.append(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No messages' }));
    for (const m of list) {
      const b = Object.assign(document.createElement('div'), { className: 'bubble' });
      const from = Object.assign(document.createElement('div'), { className: 'from', textContent: m.from });
      from.append(Object.assign(document.createElement('span'), { className: 'at', textContent: m.at }));
      b.append(from, Object.assign(document.createElement('div'), { className: 'text', textContent: m.text }));
      screen.append(b);
    }
    this.phoneEl.replaceChildren(screen);
    const was = this.phoneEl.hidden;
    this.phoneEl.hidden = false;
    if (was) this.phoneEl.animate([{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'ease-out' });
    this.phoneLeft = seconds;
  }

  /** Each frame. */
  update(dt: number): void {
    for (const w of this.waiting) if ((w.left -= dt) <= 0) void (w.call ? this.call(w.call.who, w.lines, w.call.out) : this.talk(w.lines));
    if (this.waiting.length) this.waiting = this.waiting.filter((w) => w.left > 0);
    if (this.current) {
      this.current.left -= dt;
      if (this.current.left <= 0) { this.current.done(); this.current = null; this.subEl.hidden = true; this.hushVoice('sub'); }
    }
    if (!this.current && this.queue.length) {
      const { line, done } = this.queue.shift()!;
      this.current = { line, left: this.voiceFor(line, 'sub'), done };
      const who = Object.assign(document.createElement('span'), { className: 'who', textContent: line.speaker });
      this.subEl.replaceChildren(...(line.speaker ? [who, document.createTextNode(' ')] : []), document.createTextNode(line.text));
      this.subEl.hidden = false;
    }
    if (this.cardLeft > 0 && (this.cardLeft -= dt) <= 0) this.cardEl.hidden = true;
    if (this.phoneLeft > 0 && (this.phoneLeft -= dt) <= 0) this.phoneEl.hidden = true;
    const c = this.callNow;
    if (c) {
      if (c.ring > 0) { if ((c.ring -= dt) > 0) return; }
      else if ((c.left -= dt) > 0) return;
      if (++c.i >= c.lines.length) { this.hangUp(); return; }
      // (The other end of the line is heard through the phone; the player's own words are not.)
      c.left = this.voiceFor(c.lines[c.i], 'call', c.lines[c.i].speaker === c.who);
      this.drawCall();
    }
  }
}
