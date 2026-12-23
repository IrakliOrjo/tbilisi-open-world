// Step S.1: the sound engine. One mixer: every sound goes through the volume
// of its group (effects, background, cars, phone), then the master volume, then
// a limiter that keeps the sum from distorting. A sound placed in the world is
// heard from where it is, from the player's position and the camera's angle,
// and fainter the further off. At most MAX_VOICES play at once: when another
// comes, the faintest of lower worth gives way. Browsers keep sound off until
// the first click or key, and here it also stops while the tab is hidden.
import type * as THREE from 'three/webgpu';
import { off } from './off.ts';
import { BUSES, SOUNDS, type Bus, type SoundDef, type SoundName } from './sounds.ts';
import { RATE, streetEcho } from './synth.ts';

export const MAX_VOICES = 24;
const STORE = 'birzha.sound';
/** Where the recordings are (made by npm run add:sound). */
export const SOUND_DIR = '/sounds';

/** One recording of a sound, as public/sounds/sounds.json lists it (pipeline/add-sound.ts). */
export interface Take { file: string; samples: number; lead?: number; source: string; licence: string; from: string; letter?: string }
export interface Recorded { loop?: boolean; takes: Take[]; candidates: Take[] }

export interface SoundSettings {
  /** Slider positions, 0–1. */
  master: number;
  volume: Record<Bus, number>;
  muted: boolean;
}

const DEFAULTS: SoundSettings = { master: 0.8, volume: { effects: 1, background: 0.8, cars: 0.9, phone: 0.9, voices: 1 }, muted: false };
/** Where the spoken lines are (cut by npm run add:voice). */
export const VOICE_DIR = '/voices';
/** One spoken line, as public/voices/voices.json lists it. */
export interface VoiceClip { seconds: number; source: string; licence: string; from: string }

/** A slider position to a gain: the square, so half way is a quarter (about −12 dB), which sounds like half. */
const gainOf = (v: number): number => Math.max(0, Math.min(1, v)) ** 2;

/** Where a sound is, in the scene's coordinates (y up). */
export interface Where { x: number; y: number; z: number }

export interface PlayOptions {
  at?: Where;
  /** Times the sound's own volume. */
  volume?: number;
  /** Times the speed (and so the pitch), on top of the sound's own random spread. */
  rate?: number;
}

/** What happened to a sound asked for: kept for the checks (game.sound.log). */
export interface Played {
  name: string;
  /** Seconds since the page opened. */
  t: number;
  /** Metres from the listener, or -1 for a sound with no place. */
  distance: number;
  /** About how loud it starts: its volume and the fall-off with distance, before the groups and master. */
  level: number;
  /** played, or why not: off (no click yet, or the tab hidden), muted, far, crowded, silent (nothing to play yet). */
  result: 'played' | 'off' | 'muted' | 'far' | 'crowded' | 'silent';
}

class Voice {
  ended = false;
  readonly name: string;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly panner: PannerNode | null;
  /** The extra nodes it went through (air, its share of the echo), let go when it ends. */
  readonly extra: AudioNode[] = [];
  readonly priority: number;
  readonly level: number;
  constructor(name: string, source: AudioBufferSourceNode, gain: GainNode, panner: PannerNode | null, priority: number, level: number) {
    this.name = name; this.source = source; this.gain = gain; this.panner = panner; this.priority = priority; this.level = level;
  }

  /** Fades out over `seconds` and stops. */
  stop(seconds = 0.04): void {
    if (this.ended) return;
    const t = this.source.context.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setValueAtTime(this.gain.gain.value, t);
    this.gain.gain.linearRampToValueAtTime(0, t + seconds);
    try { this.source.stop(t + seconds + 0.01); } catch { /* already stopped */ }
  }
}

/** A sound once started: it can be stopped early (a ring when the call is cut short). */
export interface Playing { stop(seconds?: number): void }

/** What a loop is told each frame: all optional, each change eased in over about 50 ms so nothing clicks. */
export interface LoopChange {
  /** Times the sound's own volume. */
  volume?: number;
  /** Times the speed (and so the pitch). */
  rate?: number;
  at?: Where;
  /** The top of a low-pass filter, Hz (only for a loop started with one). */
  cutoff?: number;
}

/**
 * Step S.4: a sound that goes round until stopped (an engine, tyres, a horn held down), its volume, speed and place
 * changed as it plays. Loops are kept apart from the one-off sounds: they are few, and never give way to them.
 */
export class Loop {
  stopped = false;
  readonly name: string;
  private readonly source: AudioBufferSourceNode;
  private readonly gain: GainNode;
  private readonly filter: BiquadFilterNode | null;
  private readonly panner: PannerNode | null;
  private readonly base: number;
  private readonly onEnd: () => void;
  constructor(ctx: AudioContext, name: string, buffer: AudioBuffer, out: AudioNode, def: SoundDef, o: LoopChange, onEnd: () => void) {
    this.name = name;
    this.onEnd = onEnd;
    this.base = def.volume ?? 1;
    this.source = new AudioBufferSourceNode(ctx, { buffer, loop: true, playbackRate: o.rate ?? 1 });
    this.gain = new GainNode(ctx, { gain: this.base * (o.volume ?? 1) });
    this.filter = o.cutoff !== undefined ? new BiquadFilterNode(ctx, { type: 'lowpass', frequency: o.cutoff, Q: 0.7 }) : null;
    this.panner = o.at ? new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: def.near ?? 2, rolloffFactor: 1, maxDistance: 10000, positionX: o.at.x, positionY: o.at.y, positionZ: o.at.z }) : null;
    let last: AudioNode = this.source;
    if (this.filter) last = last.connect(this.filter);
    last = last.connect(this.gain);
    if (this.panner) last = last.connect(this.panner);
    last.connect(out);
    // Starts at a random point, so two of the same loop together do not sound as one.
    this.source.start(0, Math.random() * buffer.duration);
  }

  set(o: LoopChange): void {
    if (this.stopped) return;
    const t = this.source.context.currentTime, k = 0.015;
    if (o.volume !== undefined) this.gain.gain.setTargetAtTime(this.base * o.volume, t, k);
    if (o.rate !== undefined) this.source.playbackRate.setTargetAtTime(Math.max(0.05, o.rate), t, k);
    if (o.cutoff !== undefined && this.filter) this.filter.frequency.setTargetAtTime(Math.max(40, Math.min(20000, o.cutoff)), t, k);
    if (o.at && this.panner) {
      this.panner.positionX.setTargetAtTime(o.at.x, t, k);
      this.panner.positionY.setTargetAtTime(o.at.y, t, k);
      this.panner.positionZ.setTargetAtTime(o.at.z, t, k);
    }
  }

  /** Fades out over `seconds` and stops. */
  stop(seconds = 0.08): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.source.context.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setValueAtTime(this.gain.gain.value, t);
    this.gain.gain.linearRampToValueAtTime(0, t + seconds);
    this.source.onended = () => { this.source.disconnect(); this.filter?.disconnect(); this.gain.disconnect(); this.panner?.disconnect(); };
    try { this.source.stop(t + seconds + 0.02); } catch { /* already stopped */ }
    this.onEnd();
  }
}

export class Sound {
  readonly ctx: AudioContext | null;
  readonly settings: SoundSettings;
  /** Each change of the settings, for the sliders shown in two places to keep alike. */
  readonly onSettings = new Set<(s: SoundSettings) => void>();
  /** The last sounds asked for, newest last (for the checks). */
  readonly log: Played[] = [];
  /** While true, the loudest sample leaving the mixer is kept in `peak` (for the checks). */
  metering = false;
  peak = 0;
  /** Samples at or over full scale since metering began. */
  clipped = 0;
  private readonly master: GainNode | null = null;
  private readonly buses = new Map<Bus, GainNode>();
  private readonly analyser: AnalyserNode | null = null;
  /** The street's echo (step S.3): a convolver that sounds such as shots feed a share of themselves into. */
  private readonly echo: ConvolverNode | null = null;
  private readonly scratch = new Float32Array(2048);
  private readonly buffers = new Map<SoundName, AudioBuffer[]>();
  /** The recordings listed in sounds.json, by sound. */
  recorded: Record<string, Recorded> = {};
  /** Recordings decoded so far, by sound: these are played in place of the sounds made in code. */
  private readonly decoded = new Map<string, AudioBuffer[]>();
  /** Settles when the list of recordings has been read and every take decoded (or failed). */
  readonly ready: Promise<void>;
  private readonly voices: Voice[] = [];
  /** The spoken lines listed in voices.json, by id ('<mission>/<scene>-<n>'), and those decoded so far. */
  lines: Record<string, VoiceClip> = {};
  private readonly lineBuffers = new Map<string, AudioBuffer>();
  /** The loops going round now (step S.4). */
  readonly loops = new Set<Loop>();
  /** Where the listener is (the player), kept for distances. */
  private readonly ear = { x: 0, y: 0, z: 0 };
  /** Until this time (ms) a resume asked for by a click counts as running: sounds asked for meanwhile are kept. */
  private waking = 0;

  constructor() {
    this.settings = load();
    this.ready = Promise.all([this.loadRecorded(), this.loadLines()]).then(() => undefined);
    const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    // Run at 48 kHz, the rate every sound is made and kept at, whatever the output device runs at (the browser
    // converts): at the device's own rate (44.1 kHz on some headphones) the echo below could not be built, and the game stopped.
    const open = (): AudioContext | null => {
      if (!AC) return null;
      try { return new AC({ latencyHint: 'interactive', sampleRate: RATE }); } catch { return new AC({ latencyHint: 'interactive' }); }
    };
    this.ctx = open();
    const ctx = this.ctx;
    if (!ctx) return;
    // The limiter: hardly touches anything below −3 dB, and stops the sum going over.
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.12 });
    this.master = new GainNode(ctx);
    this.master.connect(limiter);
    this.analyser = new AnalyserNode(ctx, { fftSize: 2048 });
    limiter.connect(this.analyser);
    limiter.connect(ctx.destination);
    for (const b of BUSES) {
      const g = new GainNode(ctx);
      g.connect(this.master);
      this.buses.set(b, g);
    }
    // The echo comes back through the effects group, so its slider turns it down with the shots.
    // (Made at the context's own rate: a convolver refuses an echo at any other. Played without one rather than not at all.)
    try {
      const [l, r] = streetEcho(), k = RATE / ctx.sampleRate;
      const ir = new AudioBuffer({ length: Math.floor(l.length / k), numberOfChannels: 2, sampleRate: ctx.sampleRate });
      for (const [c, src] of [l, r].entries()) {
        const out = k === 1 ? src : Float32Array.from({ length: ir.length }, (_, i) => src[Math.floor(i * k)]);
        ir.copyToChannel(out as Float32Array<ArrayBuffer>, c);
      }
      this.echo = new ConvolverNode(ctx, { buffer: ir });
      this.echo.connect(this.buses.get('effects')!);
    } catch (e) {
      console.warn('No street echo:', e);
    }
    this.apply();
    // Every sound made in code is built ahead, one at a time when the page is idle, so none costs a frame when first played.
    const names = Object.keys(SOUNDS) as SoundName[];
    const idle = (f: () => void): void => { if (window.requestIdleCallback) window.requestIdleCallback(f, { timeout: 2000 }); else window.setTimeout(f, 50); };
    const next = (): void => { const n = names.shift(); if (!n) return; this.takes(n, SOUNDS[n]); idle(next); };
    idle(next);
    // The first click or key lets sound start; a hidden tab stops it.
    const wake = (): void => {
      if (ctx.state !== 'suspended' || document.hidden) return;
      this.waking = performance.now() + 400;
      void ctx.resume();
    };
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void ctx.suspend();
      else if (navigator.userActivation?.hasBeenActive ?? true) void ctx.resume();
    });
  }

  /** True once sound can be heard (after the first click or key, and while the tab shows). */
  get on(): boolean {
    return this.ctx?.state === 'running';
  }

  /** How many sounds are playing now. */
  get playing(): number {
    return this.voices.length;
  }

  /** Changes a setting and keeps it for next time. */
  set(change: { master?: number; muted?: boolean; volume?: Partial<Record<Bus, number>> }): void {
    if (change.master !== undefined) this.settings.master = clamp01(change.master);
    if (change.muted !== undefined) this.settings.muted = change.muted;
    for (const [b, v] of Object.entries(change.volume ?? {}) as [Bus, number][]) this.settings.volume[b] = clamp01(v);
    this.apply();
    try { localStorage.setItem(STORE, JSON.stringify(this.settings)); } catch { /* private mode: not kept */ }
    for (const f of this.onSettings) f(this.settings);
  }

  /** M: sound off, or back on. */
  toggleMute(): void {
    this.set({ muted: !this.settings.muted });
  }

  private apply(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : gainOf(this.settings.master), t, 0.02);
    for (const [b, g] of this.buses) g.gain.setTargetAtTime(gainOf(this.settings.volume[b]), t, 0.02);
  }

  /** Plays a sound once. Returns it while it plays, or null when it was not started (see the log for why). */
  play(name: SoundName, o: PlayOptions = {}): Playing | null {
    const def: SoundDef = SOUNDS[name];
    const ctx = this.ctx;
    const distance = o.at ? Math.hypot(o.at.x - this.ear.x, o.at.y - this.ear.y, o.at.z - this.ear.z) : -1;
    const near = def.near ?? 2, reach = def.reach ?? 60, volume = (def.volume ?? 1) * (o.volume ?? 1);
    const level = volume * (o.at ? near / Math.max(near, distance) : 1);
    const priority = def.priority ?? 5;
    const note = (result: Played['result']): null => {
      this.log.push({ name, t: performance.now() / 1000, distance: Math.round(distance * 10) / 10, level: Math.round(level * 1000) / 1000, result });
      if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
      return null;
    };
    if (!ctx || !this.master) return note('off');
    if (ctx.state !== 'running' && performance.now() > this.waking) return note('off');
    if (this.settings.muted) return note('muted');
    if (o.at && distance > reach) return note('far');
    if (this.voices.length >= MAX_VOICES) {
      // The one to give way: the lowest worth, and of those the faintest.
      let weakest: Voice | null = null;
      for (const v of this.voices) if (!weakest || v.priority < weakest.priority || (v.priority === weakest.priority && v.level < weakest.level)) weakest = v;
      if (!weakest || weakest.priority > priority || (weakest.priority === priority && weakest.level >= level)) return note('crowded');
      weakest.stop(0.03);
      this.drop(weakest);
    }
    const takes = this.decoded.get(name) ?? this.takes(name, def);
    if (!takes.length) return note('silent');
    const source = new AudioBufferSourceNode(ctx, { buffer: takes[Math.floor(Math.random() * takes.length)] });
    source.playbackRate.value = (o.rate ?? 1) * (1 + (def.pitch ?? 0) * (Math.random() * 2 - 1));
    const gain = new GainNode(ctx, { gain: volume });
    let panner: PannerNode | null = null;
    const extra: AudioNode[] = [];
    let last: AudioNode = source;
    // Far off, the air takes the top off a sound: from 25 m the highs fall away, down to 1.5 kHz at 400 m.
    if (o.at && distance > 25) {
      const air = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: Math.max(1500, 20000 * (25 / distance) ** 0.95), Q: 0.5 });
      last.connect(air);
      last = air;
      extra.push(air);
    }
    last.connect(gain);
    let out: AudioNode = gain;
    if (o.at) {
      panner = new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: near, rolloffFactor: 1, maxDistance: 10000, positionX: o.at.x, positionY: o.at.y, positionZ: o.at.z });
      gain.connect(panner);
      out = panner;
    }
    out.connect(this.buses.get(def.bus)!);
    // Its share of the street's echo, which carries further than the sound itself fades (the inverse fall-off at half the rate).
    if (def.echo && this.echo) {
      // (Taken before the placing, so it is scaled here: by the square root of the sound's own fall-off.)
      const send = new GainNode(ctx, { gain: def.echo * (o.at ? Math.sqrt(near / Math.max(near, distance)) : 1) });
      gain.connect(send).connect(this.echo);
      extra.push(send);
    }
    const v = new Voice(name, source, gain, panner, priority, level);
    v.extra.push(...extra);
    source.onended = () => { v.ended = true; this.drop(v); source.disconnect(); gain.disconnect(); panner?.disconnect(); for (const x of v.extra) x.disconnect(); };
    source.start();
    this.voices.push(v);
    note('played');
    return v;
  }

  /**
   * Starts a loop (step S.4): its first take, going round until stopped. Null when there is no sound to play (no audio,
   * or nothing made or recorded for it). It is made even before the first click, and is heard once sound starts.
   */
  loop(name: SoundName, o: LoopChange = {}): Loop | null {
    const ctx = this.ctx, def: SoundDef = SOUNDS[name];
    if (!ctx || !this.master) return null;
    const takes = this.decoded.get(name) ?? this.takes(name, def);
    if (!takes.length) return null;
    const l: Loop = new Loop(ctx, name, takes[0], this.buses.get(def.bus)!, def, o, () => this.loops.delete(l));
    this.loops.add(l);
    return l;
  }

  private drop(v: Voice): void {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
  }

  /** The takes of a sound made in code, made the first time it is asked for (none when it is only recorded). */
  private takes(name: SoundName, def: SoundDef): AudioBuffer[] {
    let list = this.buffers.get(name);
    if (!list) {
      list = (def.make?.() ?? []).map((data) => {
        const b = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: RATE });
        b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
        return b;
      });
      this.buffers.set(name, list);
    }
    return list;
  }

  /** Reads the list of recordings and decodes every take of a sound the game knows, one after another. */
  private async loadRecorded(): Promise<void> {
    if (off('sounds')) return;
    try {
      const r = await fetch(`${SOUND_DIR}/sounds.json`);
      if (!r.ok) return;
      this.recorded = ((await r.json()) as { sounds: Record<string, Recorded> }).sounds ?? {};
    } catch { return; }
    for (const [name, e] of Object.entries(this.recorded)) {
      if (!(name in SOUNDS)) { console.warn(`sounds.json has "${name}", which the game does not know (src/game/sounds.ts).`); continue; }
      const list: AudioBuffer[] = [];
      for (const t of e.takes) {
        const b = await this.buffer(t);
        if (b) list.push(b);
      }
      if (list.length) this.decoded.set(name, list);
    }
  }

  /** Reads voices.json and decodes every spoken line (they are small: a mission's lines come to a few hundred KB). */
  private async loadLines(): Promise<void> {
    if (off('voices')) return;
    try {
      const r = await fetch(`${VOICE_DIR}/voices.json`);
      if (!r.ok) return;
      this.lines = ((await r.json()) as { voices: Record<string, VoiceClip> }).voices ?? {};
    } catch { return; }
    const ctx = this.ctx;
    if (!ctx) return;
    for (const id of Object.keys(this.lines)) {
      try {
        this.lineBuffers.set(id, await ctx.decodeAudioData(await (await fetch(`${VOICE_DIR}/${id}.m4a`)).arrayBuffer()));
      } catch (e) { console.warn(`Could not read the spoken line ${id}:`, e); }
    }
  }

  /**
   * Plays a spoken line (Words.speak). `phone`: heard through a phone, thin and narrow. Gives its length even when
   * nothing can be heard (muted, or before the first click), so the subtitle keeps the same pace; null when the line
   * has no recording yet (or it is still loading).
   */
  speak(id: string, phone = false): { seconds: number; stop(seconds?: number): void } | null {
    const buffer = this.lineBuffers.get(id), ctx = this.ctx;
    if (!buffer || !ctx) return null;
    const silent = { seconds: buffer.duration, stop: () => {} };
    if (this.settings.muted || (ctx.state !== 'running' && performance.now() > this.waking)) return silent;
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const gain = new GainNode(ctx, { gain: phone ? 1.1 : 1 });
    const chain: AudioNode[] = [source];
    if (phone) {
      // A phone line: nothing under 350 Hz or over 3.4 kHz, a little push in the middle, and lightly squeezed.
      chain.push(
        new BiquadFilterNode(ctx, { type: 'highpass', frequency: 350, Q: 0.7 }),
        new BiquadFilterNode(ctx, { type: 'highpass', frequency: 350, Q: 0.7 }),
        new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3400, Q: 0.7 }),
        new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3400, Q: 0.7 }),
        new BiquadFilterNode(ctx, { type: 'peaking', frequency: 1600, Q: 1, gain: 4 }),
        new DynamicsCompressorNode(ctx, { threshold: -24, ratio: 4, attack: 0.005, release: 0.1 }),
      );
    }
    chain.push(gain);
    for (let i = 0; i + 1 < chain.length; i++) chain[i].connect(chain[i + 1]);
    gain.connect(this.buses.get('voices')!);
    source.onended = () => { for (const n of chain) n.disconnect(); };
    source.start();
    return {
      seconds: buffer.duration,
      stop: (seconds = 0.08) => {
        gain.gain.setTargetAtTime(0, ctx.currentTime, seconds / 3);
        try { source.stop(ctx.currentTime + seconds); } catch { /* ended already */ }
      },
    };
  }

  /**
   * A spoken clip as it leaks from somebody's earbuds (the podcast Bondo listens to): thin, quiet, and round and
   * round until it is stopped. Null when the clip has no recording yet, or nothing can be heard just now.
   */
  leak(id: string, volume = 0.3, once = false): { stop(seconds?: number): void } | null {
    const buffer = this.lineBuffers.get(id), ctx = this.ctx;
    if (!buffer || !ctx || this.settings.muted || (ctx.state !== 'running' && performance.now() > this.waking)) return null;
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: !once });
    const gain = new GainNode(ctx, { gain: 0 });
    // Only the hiss of it: nothing under 1.8 kHz.
    const chain: AudioNode[] = [source, new BiquadFilterNode(ctx, { type: 'highpass', frequency: 1800, Q: 0.7 }), new BiquadFilterNode(ctx, { type: 'highpass', frequency: 1800, Q: 0.7 }), new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 6000, Q: 0.7 }), gain];
    for (let i = 0; i + 1 < chain.length; i++) chain[i].connect(chain[i + 1]);
    gain.connect(this.buses.get('voices')!);
    gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.15);
    source.onended = () => { for (const n of chain) n.disconnect(); };
    source.start();
    return {
      stop: (seconds = 0.05) => {
        gain.gain.setTargetAtTime(0, ctx.currentTime, seconds / 3);
        try { source.stop(ctx.currentTime + seconds); } catch { /* ended already */ }
      },
    };
  }

  /** Fetches and decodes one recording, cut to its true length. Null when it cannot be read. */
  async buffer(t: Take): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return null;
    try {
      const b = await ctx.decodeAudioData(await (await fetch(`${SOUND_DIR}/${t.file}`)).arrayBuffer());
      // The file has spare samples at each end (pipeline/add-sound.ts, LEAD): only the middle is the sound.
      // (Counted at 48 kHz; the browser may have decoded it at its own rate.)
      const k = b.sampleRate / 48000, lead = Math.round((t.lead ?? 0) * k), n = Math.min(Math.round(t.samples * k), b.length - lead);
      if (lead === 0 && n === b.length) return b;
      const cut = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: b.sampleRate });
      cut.copyToChannel(b.getChannelData(0).subarray(lead, lead + n), 0);
      return cut;
    } catch (e) {
      console.warn(`Could not read the recording ${t.file}:`, e);
      return null;
    }
  }

  /** Plays one recording as the sound `as` would be played (its group, volume and fall-off): for the listening page. */
  playBuffer(buffer: AudioBuffer, as: SoundName, o: PlayOptions = {}): Playing | null {
    const was = this.decoded.get(as);
    this.decoded.set(as, [buffer]);
    try { return this.play(as, o); } finally { if (was) this.decoded.set(as, was); else this.decoded.delete(as); }
  }

  /** The recordings whose licence asks for a credit, as "source (licence)". */
  credits(): string[] {
    const free = /^(cc0|own|public domain)/i, out = new Set<string>();
    for (const e of Object.values(this.recorded)) for (const t of e.takes) if (!free.test(t.licence.trim())) out.add(`${t.source} (${t.licence})`);
    for (const v of Object.values(this.lines)) if (!free.test(v.licence.trim())) out.add(`voices: ${v.source}`);
    return [...out];
  }

  /** What a sound is made of now: recorded takes, code, or nothing yet. */
  madeOf(name: SoundName): 'recorded' | 'code' | 'nothing' {
    return this.decoded.has(name) ? 'recorded' : (SOUNDS[name] as SoundDef).make ? 'code' : 'nothing';
  }

  /** Each frame: the listener stands where the player is and faces the way the camera looks. */
  update(camera: THREE.Camera, at: Where): void {
    // (A position not yet settled, as after a jump off the map, is skipped: the audio graph refuses it and the frame would stop.)
    if (!Number.isFinite(at.x + at.y + at.z)) return;
    const ctx = this.ctx;
    this.ear.x = at.x; this.ear.y = at.y; this.ear.z = at.z;
    if (!ctx || ctx.state !== 'running') return;
    const l = ctx.listener, e = camera.matrixWorld.elements;
    // The camera looks down its own −z; its up is +y.
    const fx = -e[8], fy = -e[9], fz = -e[10], ux = e[4], uy = e[5], uz = e[6];
    if (l.positionX) {
      l.positionX.value = at.x; l.positionY.value = at.y; l.positionZ.value = at.z;
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz;
      l.upX.value = ux; l.upY.value = uy; l.upZ.value = uz;
    } else {
      l.setPosition(at.x, at.y, at.z);
      l.setOrientation(fx, fy, fz, ux, uy, uz);
    }
    if (this.metering && this.analyser) {
      this.analyser.getFloatTimeDomainData(this.scratch);
      for (const s of this.scratch) {
        const a = Math.abs(s);
        if (a > this.peak) this.peak = a;
        if (a >= 0.999) this.clipped++;
      }
    }
  }
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

function load(): SoundSettings {
  const s: SoundSettings = { master: DEFAULTS.master, volume: { ...DEFAULTS.volume }, muted: DEFAULTS.muted };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<SoundSettings> | null;
    if (raw) {
      if (typeof raw.master === 'number') s.master = clamp01(raw.master);
      if (typeof raw.muted === 'boolean') s.muted = raw.muted;
      for (const b of BUSES) if (typeof raw.volume?.[b] === 'number') s.volume[b] = clamp01(raw.volume[b]);
    }
  } catch { /* nothing kept, or not readable: the defaults */ }
  return s;
}

/** The sound controls: on or off, and a slider each for the master volume and the four groups. Shown on the start screen and in the key help. */
export function soundControls(sound: Sound): HTMLElement {
  const box = Object.assign(document.createElement('div'), { className: 'sound-controls' });
  const toggle = Object.assign(document.createElement('button'), { type: 'button', className: 'sound-toggle' });
  toggle.onclick = () => { sound.toggleMute(); sound.play('click'); };
  box.append(toggle);
  const rows: [label: string, get: () => number, set: (v: number) => void][] = [
    ['Volume', () => sound.settings.master, (v) => sound.set({ master: v })],
    ['Effects', () => sound.settings.volume.effects, (v) => sound.set({ volume: { effects: v } })],
    ['Street', () => sound.settings.volume.background, (v) => sound.set({ volume: { background: v } })],
    ['Cars', () => sound.settings.volume.cars, (v) => sound.set({ volume: { cars: v } })],
    ['Phone', () => sound.settings.volume.phone, (v) => sound.set({ volume: { phone: v } })],
    ['Voices', () => sound.settings.volume.voices, (v) => sound.set({ volume: { voices: v } })],
  ];
  const inputs = rows.map(([label, get, set]) => {
    const row = Object.assign(document.createElement('label'), { className: 'sound-row' });
    const input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '100', step: '1' });
    input.oninput = () => set(Number(input.value) / 100);
    // A click when let go, at the new volume of the phone group, so the change can be judged.
    input.onchange = () => sound.play('click');
    // Keys pressed on a slider move it, not the player.
    input.onkeydown = (e) => e.stopPropagation();
    row.append(Object.assign(document.createElement('span'), { textContent: label }), input);
    box.append(row);
    return { input, get };
  });
  const draw = (): void => {
    toggle.textContent = sound.settings.muted ? 'Sound: off (M)' : 'Sound: on (M)';
    box.classList.toggle('muted', sound.settings.muted);
    for (const { input, get } of inputs) if (document.activeElement !== input) input.value = String(Math.round(get() * 100));
  };
  sound.onSettings.add(draw);
  draw();
  return box;
}
