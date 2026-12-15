// Step 10.1: the player's money, in lari. A sum at the top right that goes up
// when they are paid and down when they pay, each time with a short note of
// what for, and a debt under it once there is one.

/** 8000 → "8,000 ₾". */
export function lari(amount: number): string {
  // Whole lari as they are; a fare with tetri shows them (7.4 → "7.40 ₾").
  const whole = Math.abs(amount - Math.round(amount)) < 0.005;
  return `${(whole ? Math.round(amount) : amount).toLocaleString('en-US', whole ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₾`;
}

/** How long a note of a payment stays on screen, s. */
const NOTE = 4;

export interface Payment { amount: number; why: string }

export class Money {
  /** What the player has. Never below nothing: a price they cannot meet is refused. */
  value = 0;
  /** What they owe; shown under the money while it is above nothing. */
  debt = 0;
  /** Every payment since the game began, newest last: for the checks. */
  readonly history: Payment[] = [];
  /** Called after every change, e.g. to save. */
  onChange: (() => void) | null = null;
  /** Told of each payment, in (positive) or out (negative), for its sound (Phase S). */
  onMoved: ((amount: number, why: string) => void) | null = null;

  private readonly sumEl: HTMLElement;
  private readonly debtEl: HTMLElement;
  private readonly notesEl: HTMLElement;
  private shown = '';

  constructor(box: HTMLElement) {
    box.replaceChildren();
    this.sumEl = Object.assign(document.createElement('div'), { className: 'sum' });
    this.debtEl = Object.assign(document.createElement('div'), { className: 'debt' });
    this.notesEl = Object.assign(document.createElement('div'), { className: 'notes' });
    box.append(this.sumEl, this.debtEl, this.notesEl);
    this.show();
  }

  /** The player is paid. */
  pay(amount: number, why: string): void {
    if (amount <= 0) return;
    this.value += amount;
    this.record(amount, why);
  }

  /** The player pays, if they can. Returns false, and changes nothing, when they have too little. */
  spend(amount: number, why: string): boolean {
    if (amount < 0 || amount > this.value) return false;
    this.value -= amount;
    this.record(-amount, why);
    return true;
  }

  /**
   * Step S1: something that must be paid whether the money is there or not (the lease, the other driver's damage):
   * it is taken from what the player has, and what is missing becomes debt. Returns how much became debt.
   */
  charge(amount: number, why: string): number {
    if (amount <= 0) return 0;
    const paid = Math.min(this.value, amount), owed = Math.round((amount - paid) * 100) / 100;
    this.value = Math.round((this.value - paid) * 100) / 100;
    this.debt = Math.round((this.debt + owed) * 100) / 100;
    this.shown = '';
    this.record(-amount, owed > 0 ? `${why} (${lari(owed)} owed)` : why, why);
    return owed;
  }

  /** Pays off as much of the debt as the money allows. Returns what was paid. */
  settle(why: string): number {
    const paid = Math.min(this.value, this.debt);
    if (paid <= 0) return 0;
    this.value = Math.round((this.value - paid) * 100) / 100;
    this.debt = Math.round((this.debt - paid) * 100) / 100;
    this.shown = '';
    this.note(`−${lari(paid)}`, why, 'lost');
    this.show();
    this.onChange?.();
    return paid;
  }

  /** Sets what the player owes, with a note of why when it changes. */
  owe(debt: number, why = ''): void {
    if (debt === this.debt) return;
    const was = this.debt;
    this.debt = Math.max(0, debt);
    if (why) this.note(`${this.debt > was ? 'debt +' : 'debt −'}${lari(Math.abs(this.debt - was))}`, why, this.debt > was ? 'lost' : 'got');
    this.show();
    this.onChange?.();
  }

  /** Puts the sums back as they were saved, without notes. */
  restore(value: number, debt: number): void {
    this.value = Math.max(0, value);
    this.debt = Math.max(0, debt);
    this.show();
  }

  private record(amount: number, why: string, kind = why): void {
    this.history.push({ amount, why });
    this.onMoved?.(amount, kind);
    this.note(`${amount > 0 ? '+' : '−'}${lari(Math.abs(amount))}`, why, amount > 0 ? 'got' : 'lost');
    this.show();
    this.onChange?.();
  }

  private note(sum: string, why: string, kind: 'got' | 'lost'): void {
    const row = Object.assign(document.createElement('div'), { className: `note ${kind}` });
    row.append(Object.assign(document.createElement('span'), { className: 'mono', textContent: sum }));
    if (why) row.append(Object.assign(document.createElement('span'), { className: 'why', textContent: why }));
    this.notesEl.prepend(row);
    // At most three at a time; each fades out on its own.
    while (this.notesEl.children.length > 3) this.notesEl.lastElementChild!.remove();
    row.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none', offset: 0.06 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: NOTE * 1000, easing: 'ease-out' })
      .finished.then(() => row.remove(), () => {});
  }

  private show(): void {
    const key = `${this.value}|${this.debt}`;
    if (key === this.shown) return;
    this.shown = key;
    this.sumEl.textContent = lari(this.value);
    this.debtEl.textContent = this.debt > 0 ? `debt −${lari(this.debt)}` : '';
    this.debtEl.hidden = this.debt <= 0;
  }
}
