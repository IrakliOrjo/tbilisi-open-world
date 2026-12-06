// Step 10.5: words on screen. A subtitle with the speaker's name, a line for
// what to do now, a card for a mission passed or failed, and a small phone
// that rings up messages. The mission engine (Phase 15) drives all of these;
// for now the checks and ?test=money do.

export interface Line { speaker: string; text: string; /** Seconds; by default long enough to read. */ seconds?: number }
export interface Message { from: string; text: string; at: string }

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
  private current: { line: Line; left: number; done: () => void } | null = null;
  private cardLeft = 0;
  private phoneLeft = 0;
  /** Set by the game: the time of day in hours, stamped on each message. */
  hours: () => number = () => 12;
  /** Called when a message arrives (for a sound, later). */
  onMessage: ((m: Message) => void) | null = null;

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
  }

  /** Queues a spoken line; the promise settles when it has been shown. */
  say(speaker: string, text: string, seconds?: number): Promise<void> {
    return new Promise((done) => this.queue.push({ line: { speaker, text, seconds }, done }));
  }

  /** Several lines in turn. */
  async talk(lines: Line[]): Promise<void> {
    for (const l of lines) await this.say(l.speaker, l.text, l.seconds);
  }

  /** Skips the line being shown (a key press during a scene). */
  skip(): void {
    if (this.current) this.current.left = 0;
  }

  /** Drops every line still to come. */
  hush(): void {
    for (const q of this.queue) q.done();
    this.queue = [];
    this.skip();
  }

  /** What to do now, or null to clear it. */
  objective(text: string | null): void {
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
    this.cardEl.animate([{ opacity: 0, transform: 'translate(-50%, -50%) scale(0.96)' }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }], { duration: 300, easing: 'ease-out' });
    this.cardLeft = seconds;
  }

  /** A text message: the phone comes up with it for a few seconds. */
  message(from: string, text: string, seconds = 7): void {
    const h = this.hours(), at = `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
    const m = { from, text, at };
    this.messages.push(m);
    this.showPhone([m], seconds);
    this.onMessage?.(m);
  }

  /** Brings the phone up with the last few messages (a key), or puts it away. */
  togglePhone(): void {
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
    if (this.current) {
      this.current.left -= dt;
      if (this.current.left <= 0) { this.current.done(); this.current = null; this.subEl.hidden = true; }
    }
    if (!this.current && this.queue.length) {
      const { line, done } = this.queue.shift()!;
      this.current = { line, left: line.seconds ?? readTime(line.text), done };
      const who = Object.assign(document.createElement('span'), { className: 'who', textContent: line.speaker });
      this.subEl.replaceChildren(...(line.speaker ? [who, document.createTextNode(' ')] : []), document.createTextNode(line.text));
      this.subEl.hidden = false;
    }
    if (this.cardLeft > 0 && (this.cardLeft -= dt) <= 0) this.cardEl.hidden = true;
    if (this.phoneLeft > 0 && (this.phoneLeft -= dt) <= 0) this.phoneEl.hidden = true;
  }
}
