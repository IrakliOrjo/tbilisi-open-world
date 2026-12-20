// Why the game is slow on this computer: a report the player can make (the button under the graphics level, in
// the panel the H key shows) and send. It says which graphics chip draws the game and in which way, how long a
// frame takes and how much of that the processor is busy, and it tries the picture at half its points for a few
// seconds: what gets faster with fewer points is the graphics chip filling them; what does not is the processor
// or the number of triangles.

/** Times of the last frames, kept by the game's loop. */
export class FrameTimes {
  /** Real time from one frame to the next, the processor's time in the game's own code, and in handing the picture to the graphics chip (ms). */
  private readonly whole: number[] = [];
  private readonly logic: number[] = [];
  private readonly draw: number[] = [];
  private last = 0;
  private begun = 0;
  private drawing = 0;
  private drew = 0;

  /** At the start of a frame's work. */
  begin(): void {
    const now = performance.now();
    if (this.last) this.whole.push(now - this.last);
    this.last = this.begun = now;
  }

  /** Round the call that draws the picture. */
  drawBegin(): void { this.drawing = performance.now(); }
  drawEnd(): void { this.drew = performance.now() - this.drawing; }

  /** At the end of a frame's work. */
  end(): void {
    this.draw.push(this.drew);
    this.logic.push(performance.now() - this.begun - this.drew);
    this.drew = 0;
    if (this.whole.length > 1200) for (const list of [this.whole, this.logic, this.draw]) list.splice(0, 600);
  }

  clear(): void {
    this.whole.length = this.logic.length = this.draw.length = 0;
    this.last = 0;
  }

  /** Over the frames kept: frames a second, the usual frame and the slow one in twenty (ms), the processor's two shares (ms). */
  read(): { frames: number; fps: number; usual: number; slow: number; logic: number; draw: number } {
    const w = [...this.whole].sort((a, b) => a - b), n = w.length;
    const mean = (list: number[]): number => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
    return { frames: n, fps: n ? 1000 / mean(w) : 0, usual: n ? w[n >> 1] : 0, slow: n ? w[Math.min(n - 1, Math.floor(n * 0.95))] : 0, logic: mean(this.logic), draw: mean(this.draw) };
  }
}

/** What draws the game: the chip as WebGPU names it, and as the older WebGL names it (the same chip, often said more fully). */
async function graphicsChip(): Promise<string[]> {
  const out: string[] = [];
  try {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<{ info?: Record<string, unknown>; isFallbackAdapter?: boolean } | null> } }).gpu;
    if (!gpu) out.push('WebGPU: this browser does not have it');
    else {
      const adapter = await gpu.requestAdapter();
      if (!adapter) out.push('WebGPU: no graphics chip offered');
      else {
        const i = adapter.info ?? {};
        const software = adapter.isFallbackAdapter === true || i.isFallbackAdapter === true;
        out.push(`WebGPU chip: ${[i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' · ') || 'not named'}${software ? ' · SOFTWARE (drawn by the processor, no graphics chip)' : ''}`);
      }
    }
  } catch (e) { out.push(`WebGPU: ${e instanceof Error ? e.message : String(e)}`); }
  try {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    if (!gl) out.push('WebGL: none');
    else {
      const names = gl.getExtension('WEBGL_debug_renderer_info');
      const name = names ? String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
      out.push(`WebGL chip: ${name}${/swiftshader|llvmpipe|software|basic render/i.test(name) ? ' · SOFTWARE (drawn by the processor, no graphics chip)' : ''}`);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch (e) { out.push(`WebGL: ${e instanceof Error ? e.message : String(e)}`); }
  return out;
}

export interface ReportSource {
  times: FrameTimes;
  /** The line of counts the game already keeps (level, triangles, draws, cars, people). */
  counts(): string;
  /** 'WebGPU' or 'WebGL': how the picture is in fact drawn. */
  way(): string;
  /** The picture's size in points, as drawn. */
  size(): { width: number; height: number };
  /** Draws the picture with this many times its points each way (1: as the level says), for the trial. */
  scale(k: number): void;
  level(): string;
}

const wait = (s: number): Promise<void> => new Promise((r) => setTimeout(r, s * 1000));

/** Makes the report: takes about ten seconds, during which the picture is drawn at half its points for a while. */
export async function makeReport(src: ReportSource, say: (progress: string) => void): Promise<string> {
  const lines: string[] = [];
  const nav = navigator as { deviceMemory?: number; hardwareConcurrency?: number; userAgent: string };
  lines.push(`Browser: ${nav.userAgent}`);
  lines.push(`Computer: ${nav.hardwareConcurrency ?? '?'} processor threads, ${nav.deviceMemory ? `${nav.deviceMemory} GB or more memory` : 'memory not told'}, screen ${screen.width}×${screen.height} at ×${window.devicePixelRatio}`);
  lines.push(...(await graphicsChip()));
  lines.push(`Drawn with: ${src.way()}, graphics level ${src.level()}`);

  const measure = async (label: string): Promise<ReturnType<FrameTimes['read']>> => {
    say(label);
    await wait(1);
    src.times.clear();
    await wait(4);
    return src.times.read();
  };
  const full = await measure('Measuring… (1 of 2)'), at = src.size();
  src.scale(0.5);
  const half = await measure('Measuring at half the picture points… (2 of 2)'), small = src.size();
  src.scale(1);

  const row = (r: ReturnType<FrameTimes['read']>, s: { width: number; height: number }): string =>
    `${r.fps.toFixed(0)} frames a second at ${s.width}×${s.height} (a frame ${r.usual.toFixed(0)} ms, the slow ones ${r.slow.toFixed(0)} ms); the processor busy ${(r.logic + r.draw).toFixed(1)} ms of it: ${r.logic.toFixed(1)} in the game, ${r.draw.toFixed(1)} handing the picture over`;
  lines.push(`As played: ${row(full, at)}`);
  lines.push(`Half the points: ${row(half, small)}`);
  lines.push(`Counts: ${src.counts()}`);

  // What the figures say. A frame cannot be shorter than the screen's own beat (16.7 ms at 60 a second).
  const busy = full.logic + full.draw, frame = 1000 / Math.max(1, full.fps);
  let verdict: string;
  if (full.fps >= 50) verdict = 'Fast enough here: nothing to find.';
  else if (busy > frame * 0.7) verdict = 'The processor is the limit: it is busy for most of each frame. Fewer cars and people, and less work in the game\'s own code, is what helps.';
  else if (half.fps > full.fps * 1.3) verdict = 'The graphics chip is the limit, and it is the number of picture points: with half of them the game ran much faster. A smaller picture or simpler surfaces is what helps.';
  else verdict = 'The graphics chip is the limit, and not by the number of picture points: fewer triangles and fewer things drawn is what helps.';
  lines.push(`Reading: ${verdict}`);
  return lines.join('\n');
}
