// Step 10.6: a short list of things to buy, opened with E at a marked spot.
// Number keys or a click buy; E or Esc closes it. What each thing does is
// handed in by whoever opens the list (see main.ts: Tako's garage, Vano's boot).
import { lari } from './money.ts';
import type { Money } from './money.ts';

export interface Ware {
  label: string;
  price: number;
  /** Why it cannot be bought just now ("Drive a car in first"), or null when it can. */
  blocked?: () => string | null;
  /** Does it; may return a line to show ("Resprayed dark blue"). */
  buy: () => string | void;
}

export class Shop {
  private readonly el: HTMLElement;
  private readonly money: Money;
  private wares: Ware[] = [];
  private note = '';
  private title = '';
  /** Things bought since the game began: for the checks. */
  readonly bought: string[] = [];

  constructor(el: HTMLElement, money: Money) {
    this.el = el;
    this.money = money;
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  open(title: string, wares: Ware[], note = ''): void {
    this.title = title;
    this.wares = wares;
    this.note = note;
    this.el.hidden = false;
    // The mouse is let go, so the list can be clicked.
    if (document.pointerLockElement) document.exitPointerLock();
    this.draw();
  }

  close(): void {
    this.el.hidden = true;
  }

  /** Buys the n-th ware (from 0). Returns false when it could not be bought. */
  /** Told when something could not be bought, for its sound (Phase S). */
  onRefused: (() => void) | null = null;

  buy(n: number): boolean {
    const w = this.wares[n];
    if (!w) return false;
    const why = w.blocked?.() ?? null;
    if (why) { this.note = why; this.draw(); this.onRefused?.(); return false; }
    if (!this.money.spend(w.price, w.label)) { this.note = `Not enough money: ${w.label} costs ${lari(w.price)}.`; this.draw(); this.onRefused?.(); return false; }
    this.note = w.buy() || `Bought: ${w.label}.`;
    this.bought.push(w.label);
    this.draw();
    return true;
  }

  /** A key pressed while the list is open. True when the list used it. */
  key(e: KeyboardEvent): boolean {
    if (!this.isOpen) return false;
    if (e.code === 'Escape' || e.code === 'KeyE') { this.close(); return true; }
    const n = Number(e.key);
    if (n >= 1 && n <= this.wares.length) { if (!e.repeat) this.buy(n - 1); return true; }
    return false;
  }

  private draw(): void {
    const rows = this.wares.map((w, i) => {
      const b = document.createElement('button');
      const why = w.blocked?.() ?? null;
      b.className = 'ware';
      b.disabled = !!why || w.price > this.money.value;
      b.append(
        Object.assign(document.createElement('kbd'), { textContent: String(i + 1) }),
        Object.assign(document.createElement('span'), { className: 'label', textContent: w.label }),
        Object.assign(document.createElement('span'), { className: 'price', textContent: lari(w.price) }),
      );
      if (why) b.title = why;
      b.onclick = () => this.buy(i);
      return b;
    });
    const head = Object.assign(document.createElement('div'), { className: 'title', textContent: this.title });
    const foot = Object.assign(document.createElement('div'), { className: 'dim foot' });
    foot.append(Object.assign(document.createElement('kbd'), { textContent: 'E' }), document.createTextNode(' or '), Object.assign(document.createElement('kbd'), { textContent: 'Esc' }), document.createTextNode(' to leave'));
    const note = Object.assign(document.createElement('div'), { className: 'note', textContent: this.note });
    note.hidden = !this.note;
    this.el.replaceChildren(head, ...rows, note, foot);
  }
}
