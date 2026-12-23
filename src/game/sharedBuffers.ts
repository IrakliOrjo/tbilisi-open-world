// Small buffers on the graphics card, many to a page (step O4.1).
// Every mesh has a buffer for each thing its corners carry, and every object a few numbers of its own: some 2,500
// buffers when standing, most of them far under 64 KB. On Windows each buffer takes 64 KB at the least, so they held
// several times what is in them, and more with every building seen for the first time. Here the drawing library asks
// for buffers as before and gets a share of a large one instead. Whatever takes such a share (binding it, writing
// to it) is told the page and the place in it.

/** Buffers larger than this get one of their own: what is lost by rounding up is little against their size. */
const LARGEST = 1024 * 1024;
/** Numbers for the shaders must begin at a multiple of 256; the rest does too, to keep to one rule. */
const STEP = 256;

type Hole = [start: number, size: number];
interface Page { buffer: GPUBuffer; size: number; holes: Hole[]; free: number }
type Room = { page: Page; at: number };

/** The pages of one kind of buffer. */
class Pages {
  private readonly pages: Page[] = [];
  private readonly make: (size: number) => GPUBuffer;
  private readonly size: number;

  constructor(make: (size: number) => GPUBuffer, size: number) {
    this.make = make;
    this.size = size;
  }

  take(bytes: number): Room {
    // The tightest hole that fits, so that large ones stay whole for what is large.
    let best: Page | null = null, which = -1, over = Infinity;
    for (const page of this.pages) {
      if (page.free < bytes) continue;
      for (let i = 0; i < page.holes.length; i++) {
        const left = page.holes[i][1] - bytes;
        if (left >= 0 && left < over) { best = page; which = i; over = left; }
      }
    }
    if (!best) {
      best = { buffer: this.make(this.size), size: this.size, holes: [[0, this.size]], free: this.size };
      this.pages.push(best);
      which = 0;
    }
    const hole = best.holes[which], at = hole[0];
    if (hole[1] === bytes) best.holes.splice(which, 1);
    else { hole[0] += bytes; hole[1] -= bytes; }
    best.free -= bytes;
    return { page: best, at };
  }

  give(page: Page, at: number, bytes: number): void {
    const holes = page.holes;
    let i = 0;
    while (i < holes.length && holes[i][0] < at) i++;
    holes.splice(i, 0, [at, bytes]);
    if (i + 1 < holes.length && at + bytes === holes[i + 1][0]) { holes[i][1] += holes[i + 1][1]; holes.splice(i + 1, 1); }
    if (i > 0 && holes[i - 1][0] + holes[i - 1][1] === at) { holes[i - 1][1] += holes[i][1]; holes.splice(i, 1); }
    page.free += bytes;
    // An empty page goes, unless it is the last one with room.
    if (page.free === page.size && this.pages.some((p) => p !== page && p.free > p.size / 4)) {
      this.pages.splice(this.pages.indexOf(page), 1);
      page.buffer.destroy();
    }
  }
}

/** A share of a page. It has what the drawing library uses of a real buffer. */
class Share {
  readonly buffer: GPUBuffer;
  readonly at: number;
  readonly size: number;
  private readonly queue: GPUQueue;
  private readonly giveBack: () => void;
  private filling: ArrayBuffer | null = null;
  private gone = false;

  constructor(queue: GPUQueue, buffer: GPUBuffer, at: number, size: number, mapped: boolean, giveBack: () => void) {
    this.queue = queue;
    this.buffer = buffer;
    this.at = at;
    this.size = size;
    this.giveBack = giveBack;
    // A new buffer holds noughts; a share may hold what was there before.
    if (mapped) this.filling = new ArrayBuffer(size);
    else queue.writeBuffer(buffer, at, new Uint8Array(size));
  }

  getMappedRange(): ArrayBuffer { return this.filling!; }
  unmap(): void {
    if (this.filling) this.queue.writeBuffer(this.buffer, this.at, this.filling);
    this.filling = null;
  }
  destroy(): void {
    if (!this.gone) this.giveBack();
    this.gone = true;
  }
}

/** Has everything drawn on this graphics card share its small buffers. Called once, before anything is drawn. */
export function shareBuffers(device: GPUDevice): void {
  const usage = (globalThis as unknown as { GPUBufferUsage: Record<'VERTEX' | 'INDEX' | 'UNIFORM' | 'COPY_DST' | 'COPY_SRC', number> }).GPUBufferUsage, queue = device.queue, create = device.createBuffer.bind(device);
  const corners = usage.VERTEX | usage.INDEX | usage.COPY_DST | usage.COPY_SRC, numbers = usage.UNIFORM | usage.COPY_DST;
  // Apart, because the numbers are written every picture and the corners hardly ever.
  const cornerPages = new Pages((size) => create({ label: 'shared corners', size, usage: corners }), 4 * 1024 * 1024);
  const numberPages = new Pages((size) => create({ label: 'shared numbers', size, usage: numbers }), 256 * 1024);

  device.createBuffer = (d: GPUBufferDescriptor): GPUBuffer => {
    const kind = d.size > LARGEST || d.size === 0 ? null : (d.usage & ~numbers) === 0 && d.size <= 65536 ? numberPages : (d.usage & ~corners) === 0 ? cornerPages : null;
    if (!kind) return create(d);
    const room = Math.ceil(d.size / STEP) * STEP, { page, at } = kind.take(room);
    return new Share(queue, page.buffer, at, d.size, d.mappedAtCreation === true, () => kind.give(page, at, room)) as unknown as GPUBuffer;
  };

  const write = queue.writeBuffer.bind(queue) as (buffer: GPUBuffer, at: number, data: AllowSharedBufferSource, from?: number, size?: number) => void;
  queue.writeBuffer = ((buffer: GPUBuffer | Share, at: number, data: AllowSharedBufferSource, from?: number, size?: number) => {
    if (buffer instanceof Share) write(buffer.buffer, buffer.at + at, data, from, size);
    else write(buffer, at, data, from, size);
  }) as typeof queue.writeBuffer;

  const bind = device.createBindGroup.bind(device);
  device.createBindGroup = (d: GPUBindGroupDescriptor): GPUBindGroup => {
    const entries = [...d.entries].map((e) => {
      const r = e.resource as GPUBufferBinding, share = r.buffer as unknown;
      return share instanceof Share ? { binding: e.binding, resource: { buffer: share.buffer, offset: share.at + (r.offset ?? 0), size: r.size ?? share.size } } : e;
    });
    return bind({ label: d.label, layout: d.layout, entries });
  };

  for (const pass of [GPURenderPassEncoder.prototype, GPURenderBundleEncoder.prototype] as GPURenderPassEncoder[]) {
    const vertex = pass.setVertexBuffer, index = pass.setIndexBuffer;
    pass.setVertexBuffer = function (this: GPURenderPassEncoder, slot: number, buffer: GPUBuffer | Share | null | undefined, offset?: number, size?: number) {
      if (buffer instanceof Share) vertex.call(this, slot, buffer.buffer, buffer.at + (offset ?? 0), size ?? buffer.size);
      else vertex.call(this, slot, buffer as GPUBuffer, offset, size);
    } as typeof vertex;
    pass.setIndexBuffer = function (this: GPURenderPassEncoder, buffer: GPUBuffer | Share, format: GPUIndexFormat, offset?: number, size?: number) {
      if (buffer instanceof Share) index.call(this, buffer.buffer, format, buffer.at + (offset ?? 0), size ?? buffer.size);
      else index.call(this, buffer, format, offset, size);
    } as typeof index;
  }
}
