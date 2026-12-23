// Points of the whole district filed by the square of the map they lie in, to find those near a place (step O4.3).
// The lanes alone have hundreds of thousands. As a list for every square, each with a name and numbers of its own,
// they held some 37 MB of the page's memory; here they are one list of plain numbers, square after square.

/** A square as one number: up to 16,384 of them either way from the middle of the map. */
const key = (i: number, j: number): number => (i + 16384) * 32768 + j + 16384;

export class Filed {
  /** The rows, `width` numbers each. */
  readonly rows: Float32Array;
  readonly width: number;
  /** Set by `find`: the square's numbers are rows[from] up to rows[to]. */
  from = 0;
  to = 0;
  /** Which square, in the order they are stored, and where in `rows` each begins (one more entry than there are). */
  private readonly squares = new Map<number, number>();
  private readonly starts: Int32Array;

  /** `each` is called once with a function that files one row under square (i, j); a square keeps its rows in that order. */
  constructor(width: number, each: (put: (i: number, j: number, a: number, b?: number, c?: number, d?: number) => void) => void) {
    this.width = width;
    const numbers: number[] = [], where: number[] = [], counts: number[] = [], row = [0, 0, 0, 0];
    each((i, j, a, b = 0, c = 0, d = 0) => {
      const k = key(i, j);
      let n = this.squares.get(k);
      if (n === undefined) { this.squares.set(k, (n = counts.length)); counts.push(0); }
      counts[n]++;
      where.push(n);
      row[0] = a; row[1] = b; row[2] = c; row[3] = d;
      for (let m = 0; m < width; m++) numbers.push(row[m]);
    });
    this.starts = new Int32Array(counts.length + 1);
    counts.forEach((n, i) => { this.starts[i + 1] = this.starts[i] + n * width; });
    this.rows = new Float32Array(numbers.length);
    const next = this.starts.slice();
    for (let r = 0; r < where.length; r++) for (let m = 0; m < width; m++) this.rows[next[where[r]]++] = numbers[r * width + m];
  }

  /** Looks up square (i, j); false when nothing is filed there (and `from` and `to` are then the same). */
  find(i: number, j: number): boolean {
    const n = this.squares.get(key(i, j));
    this.from = n === undefined ? 0 : this.starts[n];
    this.to = n === undefined ? 0 : this.starts[n + 1];
    return n !== undefined;
  }
}
