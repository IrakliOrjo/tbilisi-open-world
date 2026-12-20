// Step T8.2: passengers talk. During a ride the passenger greets the driver, may tell a story (stories/: a short
// conversation in which the driver can answer with the number keys), remarks on hard braking, speeding, knocks, red
// lights and speed cameras (step S2.3),
// and says goodbye. What they made of it all (their mood) becomes a small tip. Subtitles only: no voices yet.
//
// Step S4.2: passengers are of kinds (stories/kinds.ts): in a hurry, wanting to sleep, wanting to talk, in a good
// mood, drunk at night. They say which as they get in, the meter says it too, and the ride is judged their way.
import { lari } from './money.ts';
import { TOWN_SPEED } from './rides.ts';
import type { Rides } from './rides.ts';
import { MANNER, REACTIONS, STORIES } from './stories/index.ts';
import type { Manner, Moment } from './stories/index.ts';
import { CHATS, DRUNK, ENDINGS, KINDS, OPENERS, RAMBLES, kindAt } from './stories/kinds.ts';
import type { Kind } from './stories/kinds.ts';
import type { Beat, Reply, Story } from './stories/types.ts';
import type { Vehicle } from './vehicle.ts';
import type { Words } from './words.ts';

/** What the driver is called under a line of their own. */
const YOU = 'შენ';
/** Seconds before the story begins, between its lines at the least and at the most, and how long an answer may take. */
const PACE = { first: 5, least: 1.6, most: 5, answer: 10, turn: 0.4 };
/** The share of rides (of somebody who has a story untold) that get it. All of them while there are only a few to judge. */
const CHANCE = 1;
/** Remarks: braking harder than this (m/s²) for this long (s); this many km/h over the limit for this long; a knock taking this much off the car; and the rest between two remarks, s. */
const REMARK = { brake: 7.5, brakeFor: 0.2, over: 20, overFor: 3, knock: 0.01, rest: 14 };
/** The tip: a lari for each point of good mood, up to this many (times what the driver's standing makes of it: rides.tipRate). */
const TIP_MOST = 3;
/**
 * The rating a passenger gives at the end, out of five stars. A ride or the wait for the taxi counts as too long when
 * it took more than `slow` times what the way should take in town, and `grace` seconds more. What they write: one or
 * two of the worst things, in their order here; or, after a faultless ride, a kind word from a few of them. In
 * Georgian, as passengers write (my draft, for the user to refine).
 */
const RATING = { late: 2, lateGrace: 45, kind: 0.4, muchLate: 1.5 };
const REVIEWS = {
  knock: ['მანქანას დაეჯახა, როცა შიგ ვიჯექი.', 'ავარიაში მოვყევით. მეორედ აღარ ჩავჯდები.', 'გზაში რაღაცას დაეჯახა.'],
  red: ['წითელზე გაიარა.', 'შუქნიშანს ყურადღებას არ აქცევს. საშიშია.', 'წითელ შუქზე გავიდა, როცა მანქანაში ვიჯექი.'],
  fast: ['ძალიან სწრაფად დადის.', 'მთელი გზა სიჩქარეს აჭარბებდა.', 'ძალიან ჩქარობდა, თავს უსაფრთხოდ ვერ ვგრძნობდი.'],
  brake: ['მკვეთრად ამუხრუჭებს, მშვიდი მგზავრობა არ იყო.', 'ბიძგებით ატარებს.'],
  slow: ['ძალიან დიდხანს ვიარეთ.', 'ნელა მიდიოდა. დამაგვიანდა.'],
  late: ['მანქანას დიდხანს ველოდე.', 'მძღოლმა მოსვლა დააგვიანა.'],
  kind: ['მშვიდი მგზავრობა იყო.', 'ზრდილობიანი მძღოლი, სუფთა მანქანა.', 'სწრაფად და მშვიდად მიმიყვანა.', 'კიდევ ვიმგზავრებდი.'],
  chat: ['კარგი მოსაუბრეა.', 'სასიამოვნო მძღოლია, სიამოვნებით ვისაუბრეთ.'],
};

/** What a passenger marks a ride down for. */
export type Fault = 'knock' | 'red' | 'fast' | 'brake' | 'slow' | 'late';

/** Where what passengers were told and answered is kept in the browser, and how often a regular who could ask for this driver does. */
const KEPT = 'taxi.talk', REGULAR = 0.6;

/** A passenger who has told this driver a story: who they are on the app. */
interface Person { id: string; name: string; ka: string; rating: number; rides: number; note?: string }

export class Talk {
  /** The story being told, whether it was told to its end, and the mood of the passenger so far. */
  story: Story | null = null;
  finished = false;
  mood = 0;
  /**
   * What is remembered between rides and visits: the stories told (none is told twice), the answers given
   * ('<story>.<fact>'), who told each story, and how many rides have been paid since the last one.
   */
  readonly told = new Set<string>();
  readonly facts = new Set<string>();
  people: Record<string, Person> = {};
  since = 0;
  /** For the checks (?story=<id>): the story the next passenger who can tell it tells, told before or not. */
  force: string | null = null;
  /** Step S4.2: what kind of passenger is riding; and for the checks, the kind the next ones are. */
  kind: Kind = 'plain';
  forceKind: Kind | null = null;
  /** Set by the game: the hour on the town's clock (who gets in depends on it). */
  hour: (() => number) | null = null;
  /** Set by the game: a drunk passenger has been sick in the car, and cleaning it costs this much, lari. */
  onMess: ((cost: number) => void) | null = null;
  /** The drunk passenger of this ride has been sick. */
  sick = false;
  /**
   * Step S5.3: set before a ride begins, for that ride only: a conversation it is to have whatever else would be told
   * (two people arguing: `other` is what the second of them is called); and no story at all (something else is to happen).
   */
  script: Story | null = null;
  other = '';
  noStory = false;
  /** Step S5.3: the passenger of this ride has no money on them: no tip, whatever their mood. */
  broke = false;
  /** Step S5.3: what the passenger of this ride writes on the app, with five stars, whatever the ride was like (for something the driver did for them). */
  praise: string | null = null;
  /** For the checks: every line said, newest last. */
  readonly log: string[] = [];

  private readonly rides: Rides;
  private readonly words: Words;
  private readonly taxi: () => Vehicle | null;
  private readonly limit: () => number;
  private run = 0;
  private stage = '';
  private paid = 0;
  private who: { id: string; name: string; first: string } | null = null;
  private manner: Manner = 'adult';
  private sleeps: { left: number; done: () => void }[] = [];
  private choice: { replies: Reply[]; left: number; done: (n: number) => void } | null = null;
  private readonly replyEl: HTMLElement;
  private rest = 0;
  private braking = 0;
  private over = 0;
  private before = 0;
  private hooked: Vehicle | null = null;
  private knocked = false;
  /** This ride, for the rating: what the passenger remarked on and how often, how long the taxi took to come, and what the ride and the wait should take, s. */
  private seen = { brake: 0, fast: 0, knock: 0, red: 0 };
  private came = 0;
  private fair = { ride: 0, wait: 0 };
  /** Seconds of the ride that do not count against the driver (step S5.3). */
  private spare = 0;
  /** Step S5.1: the story whose companion has come to the kerb with the passenger, and the request they were sought for. */
  private along: Story | null = null;
  private sought: unknown = null;
  /** For the checks: the last rating given, and why. */
  last: { stars: number; review: string; why: string[] } | null = null;

  constructor(rides: Rides, words: Words, taxi: () => Vehicle | null, limit: () => number) {
    this.rides = rides;
    this.words = words;
    this.taxi = taxi;
    this.limit = limit;
    this.paid = rides.paid;
    this.restore();
    rides.regular = () => this.regular();
    rides.comfort = () => (this.who && rides.stage === 'riding' ? { ...this.judge(), tag: this.tag } : null);
    this.replyEl = Object.assign(document.createElement('div'), { id: 'reply', className: 'panel', hidden: true });
    document.body.append(this.replyEl);
  }

  /** The number keys answer a question. True when the key was an answer. */
  key(e: KeyboardEvent): boolean {
    const c = this.choice, n = /^Digit([1-9])$/.exec(e.code);
    if (!c || !n || e.repeat) return false;
    const i = Number(n[1]) - 1;
    if (i >= c.replies.length) return false;
    this.answer(i);
    return true;
  }

  /** For the checks: answers the question on the screen (-1: says nothing). */
  answer(i: number): void {
    const c = this.choice;
    if (!c) return;
    this.choice = null;
    this.replyEl.hidden = true;
    c.done(i);
  }

  /** Call every frame, after the rides. */
  update(dt: number): void {
    const R = this.rides, taxi = this.taxi();
    for (const s of this.sleeps) if ((s.left -= dt) <= 0) s.done();
    if (this.sleeps.length) this.sleeps = this.sleeps.filter((s) => s.left > 0);
    if (this.choice && (this.choice.left -= dt) <= 0) this.answer(-1);
    if (taxi && taxi !== this.hooked) {
      // Told of the taxi's knocks, after whoever was told before.
      const was = taxi.onDamage;
      taxi.onDamage = (amount, cause) => { was?.(amount, cause); if (cause === 'crash' && amount > REMARK.knock) this.knocked = true; };
      this.hooked = taxi;
    }
    if (R.stage === 'pickup' && R.waitLeft <= 0) this.came += dt;
    // Step S5.1: somebody who rides along for the story a regular has come back to tell waits at the kerb with them.
    if (R.stage === 'pickup' && R.passenger && R.request && this.sought !== R.request) this.bring();
    if (R.stage !== this.stage) {
      const from = this.stage;
      if (R.stage === 'pickup') this.came = 0;
      this.stage = R.stage;
      // (Step S5.3: somebody who gets out for a moment and back in is still on the same ride.)
      if (R.stage === 'riding' && from !== 'errand' && R.request) this.begin(R.request.id, R.request.name, R.request.ka);
      else if ((from === 'riding' && R.stage !== 'errand') || (from === 'errand' && R.stage !== 'riding')) this.stop();
    }
    if (R.paid !== this.paid) {
      // Paid: the last words, and the tip. (Step S5.3: not for a fare that was owed and has only now come.)
      this.paid = R.paid;
      if (R.quiet) R.quiet = false;
      else this.farewell();
    }
    // (Step S5.3: the time they are out of the car is their own, not the driver's.)
    if (R.stage === 'errand') this.spare += dt;
    if (R.stage === 'riding' && taxi && this.who) this.remarks(dt, taxi);
    else { this.braking = this.over = 0; this.knocked = false; }
    this.before = taxi?.speed ?? 0;
  }

  /** A new game: nobody has been met. */
  reset(): void {
    this.told.clear();
    this.facts.clear();
    this.people = {};
    this.since = 0;
    this.keep();
  }

  private keep(): void {
    try { localStorage.setItem(KEPT, JSON.stringify({ told: [...this.told], facts: [...this.facts], people: this.people, since: this.since })); } catch { /* no room, or not allowed: it is only forgotten */ }
  }

  private restore(): void {
    try {
      const k = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as { told?: string[]; facts?: string[]; people?: Record<string, Person>; since?: number } | null;
      if (!k) return;
      for (const t of k.told ?? []) this.told.add(t);
      for (const f of k.facts ?? []) this.facts.add(f);
      this.people = k.people ?? {};
      this.since = k.since ?? 0;
    } catch { /* unreadable: start afresh */ }
  }

  /** The story that goes on from one already told, by the passenger who told it, once enough rides have passed. */
  private due(): { story: Story; person: Person } | null {
    for (const s of STORIES) {
      // (Step S5.1: or of somebody that passenger has sent.)
      const person = s.after ? (this.people[s.after] ? s.as ?? this.people[s.after] : undefined) : undefined;
      // (Not while whoever rides along for it is still walking off from a ride of their own.)
      if (s.with && this.rides.walkingOff(s.with.id)) continue;
      if (person && !this.told.has(s.id) && this.told.has(s.after!) && this.since >= (s.gap ?? 2)) return { story: s, person };
    }
    return null;
  }

  /** For the rides: the regular who asks for this driver now, if one is due and the dice say so. */
  private regular(): Person | null {
    const d = this.due();
    return d && Math.random() < REGULAR ? d.person : null;
  }

  /** Step S5.1: a regular has asked for this driver to go on with a story somebody rides along for: they come to the kerb too. */
  private bring(): void {
    const R = this.rides, q = R.request!;
    this.along = null;
    const s = q.known ? STORIES.find((s) => s.with && s.after && s.who.includes(q.id) && !this.told.has(s.id) && this.told.has(s.after) && (s.as ?? this.people[s.after])?.name === q.name) : undefined;
    // (Somebody still walking off from a ride of their own comes when they can: asked again next frame.)
    if (s && R.walkingOff(s.with!.id)) return;
    this.sought = q;
    if (!s) return;
    void R.join(s.with!.id).then((ok) => { if (ok && R.request === q && R.stage === 'pickup') this.along = s; });
  }

  private begin(id: string, name: string, first: string): void {
    const along = this.along;
    this.along = null;
    if (along) { const w = along.with!; this.other = (w.teller && this.people[w.teller]?.ka) || w.ka; }
    this.who = { id, name, first };
    this.manner = MANNER[id] ?? 'adult';
    this.mood = 0;
    this.finished = false;
    this.seen = { brake: 0, fast: 0, knock: 0, red: 0 };
    const q = this.rides.request;
    this.fair = { ride: (q?.trip ?? 0) / TOWN_SPEED, wait: (q?.away ?? 0) / TOWN_SPEED };
    this.rest = 6;
    this.sick = false;
    this.spare = 0;
    this.broke = false;
    this.praise = null;
    const script = this.script, quiet = this.noStory;
    this.script = null;
    this.noStory = false;
    // (Step S5.4: somebody taken up in the street has said their hello at the window.)
    // (Step S5.1: nor does somebody who was sent to this driver and has their first words ready.)
    const sent = STORIES.some((s) => s.as?.name === name && !this.told.has(s.id) && !!s.after && this.told.has(s.after));
    if (!this.rides.request?.hail && !sent) this.say('hello');
    // A story that goes on from an earlier one is for the passenger who told that one, and comes before any other.
    // (Step S5.1: a story somebody rides along for is told whenever they came, and never without them.)
    const forced = along ?? STORIES.find((s) => s.id === this.force && s.who.includes(id) && !s.with);
    const mine = STORIES.filter((s) => s.who.includes(id) && !s.with && (!s.name || s.name[1] === first) && !this.told.has(s.id) && (!s.after || (this.told.has(s.after) && (s.as ?? this.people[s.after])?.name === name)));
    const next = mine.filter((s) => s.after), pool = next.length ? next : mine;
    // Step S4.2: what kind of passenger this is. Somebody come back to go on with their story is as they were.
    this.kind = forced || script || next.length ? 'plain' : this.forceKind ?? kindAt(this.hour?.() ?? 12, this.manner, Math.random());
    const ways = KINDS[this.kind], opener = this.kind === 'plain' ? [] : OPENERS[this.kind][this.manner];
    if (opener.length) void this.line(first, opener[Math.floor(Math.random() * opener.length)]);
    this.story = forced ?? (ways.story && pool.length && Math.random() < CHANCE ? pool[Math.floor(Math.random() * pool.length)] : null);
    // (Asked for once in the address, a story is told once: after it the requests come as they would.)
    if (forced) { this.force = null; this.rides.forceId = null; this.rides.forceName = null; }
    // (Somebody who knows the driver already is glad to see them.)
    if (this.story?.after) this.mood = 1;
    const my = ++this.run;
    // (Step S5.3: a conversation this ride was given is had, and nothing of it is remembered; or nothing is told at all.)
    if (script) { void this.tell(this.story = script, my); return; }
    if (quiet) { this.story = null; if (this.kind === 'talkative') this.kind = 'plain'; }
    // (Somebody who wants to talk and has no story makes small talk; somebody drunk talks to themselves.)
    if (!this.story && this.kind === 'talkative') void this.tell(this.story = CHATS[Math.floor(Math.random() * CHATS.length)], my);
    else if (this.kind === 'drunk') void this.ramble(my);
    else if (this.story) {
      this.told.add(this.story.id);
      const R = this.rides.request;
      this.people[this.story.id] = { id, name, ka: first, rating: R?.rating ?? 5, rides: R?.rides ?? 1 };
      this.since = -1;
      this.keep();
      void this.tell(this.story, my);
    }
  }

  /** The ride is over, however it ended: no more of the story. */
  private stop(): void {
    this.run++;
    for (const s of this.sleeps) s.done();
    this.sleeps = [];
    this.answer(-1);
  }

  private async tell(story: Story, my: number): Promise<void> {
    const alive = (): boolean => my === this.run;
    // The lines are spread over the ride as it is expected to go.
    const count = (beats: Beat[]): number => beats.reduce((n, b) => n + ('when' in b ? Math.max(count(b.then), count(b.else ?? [])) : 1 + ('ask' in b ? 1 + Math.max(0, ...b.replies.map((r) => count(r.then ?? []))) : 0)), 0);
    const lines = count(story.beats), ride = (this.rides.request?.trip ?? 900) / 6;
    const gap = Math.min(PACE.most, Math.max(PACE.least, (ride * 0.8 - PACE.first - lines * 4) / lines));
    // An answer follows its question at once, and so does what is said back to it; the rest is spread out.
    const play = async (beats: Beat[], answering = false): Promise<void> => {
      for (let i = 0; i < beats.length; i++) {
        const b = beats[i];
        if (!alive()) return;
        if ('when' in b) { await play(this.facts.has(b.when) ? b.then : b.else ?? [], answering && i === 0); continue; }
        await this.sleep((answering && i === 0) || 'you' in b || (i > 0 && 'you' in beats[i - 1]) ? PACE.turn : gap);
        if (!alive()) return;
        if ('say' in b) await this.line(b.by === 'other' ? this.other : this.who!.first, b.say, b.voice);
        else if ('you' in b) await this.line(YOU, b.you, b.voice);
        else {
          await this.line(b.by === 'other' ? this.other : this.who!.first, b.ask, b.voice);
          if (!alive()) return;
          const n = await this.ask(b.ask, b.replies);
          if (!alive()) return;
          const r = b.replies[n];
          const fact = r ? r.fact : b.silentFact;
          if (fact) { this.facts.add(`${story.id}.${fact}`); this.keep(); }
          // (Step S4.2: to somebody who wants to talk, any answer is welcome and silence is not.)
          if (this.kind === 'talkative') this.mood += r ? 1 : -1;
          if (r) {
            this.mood += r.mood ?? 0;
            await this.line(YOU, r.text, r.voice);
            await play(r.then ?? [], true);
          } else await play(b.silent ?? [], true);
        }
      }
    };
    await this.sleep(PACE.first);
    await play(story.beats);
    if (alive()) this.finished = true;
  }

  /** Somebody drunk says a thing or two on the way. */
  private async ramble(my: number): Promise<void> {
    const lines = [...RAMBLES].sort(() => Math.random() - 0.5).slice(0, 2);
    for (const text of lines) {
      await this.sleep(12 + Math.random() * 10);
      if (my !== this.run || !this.who || this.sick) return;
      await this.line(this.who.first, text);
    }
  }

  /** Step S4.2: what the meter says of the passenger: their kind, and for one in a hurry the time left to be in time. */
  private get tag(): string {
    const tag = KINDS[this.kind].tag;
    if (this.kind === 'hurry') { const left = this.allowed - this.rides.seconds; return left > 0 ? `${tag} · ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : `${tag} · late`; }
    return this.sick ? 'Sick: the seat needs cleaning' : tag;
  }

  /** The ride is too long for this passenger after this many seconds. */
  private get allowed(): number {
    const K = KINDS[this.kind];
    return this.fair.ride * K.slow + K.grace + this.spare;
  }

  /** Step S5.3: the passenger has changed where they are going: the ride is fair from here on by the new way (`metres` by road). */
  rerouted(metres: number): void {
    this.spare += this.rides.seconds;
    this.fair.ride = metres / TOWN_SPEED;
  }

  /**
   * Step S5.4: somebody who is no passenger (yet) says something to the driver through the window, and the driver may
   * answer by number key: `shown` is what stands over the answers. Gives the answer picked, -1 for none; the driver's
   * words are said. With no `replies`, only the line is said.
   */
  async put(speaker: string, text: string, replies: Reply[] = [], shown = text): Promise<number> {
    await this.line(speaker, text);
    if (!replies.length) return -1;
    this.answer(-1);
    const n = await this.ask(shown, replies);
    if (replies[n]) await this.line(YOU, replies[n].text);
    return n;
  }

  /** Step S5.3: the passenger of the ride under way says something that is no part of a story; false when nobody is riding. */
  async speak(text: string): Promise<boolean> {
    if (!this.who) return false;
    await this.line(this.who.first, text);
    return true;
  }

  /**
   * Step S5.3: the passenger asks the driver something that is no part of a story (which is cut short: they have other
   * things on their mind now). Gives the answer picked, -1 for none; the driver's words are said.
   */
  async question(text: string, replies: Reply[]): Promise<number> {
    if (!this.who) return -1;
    this.stop();
    const my = this.run;
    await this.line(this.who.first, text);
    if (my !== this.run) return -1;
    const n = await this.ask(text, replies);
    if (my !== this.run || !replies[n]) return -1;
    this.mood += replies[n].mood ?? 0;
    await this.line(YOU, replies[n].text);
    return n;
  }

  private line(speaker: string, text: string, voice?: string): Promise<void> {
    this.log.push(`${speaker}: ${text}`);
    return this.words.say(speaker, text, undefined, voice);
  }

  private sleep(seconds: number): Promise<void> {
    return new Promise((done) => this.sleeps.push({ left: seconds, done }));
  }

  /** The answers to pick from, by number key; -1 when none is picked in time. */
  private ask(question: string, replies: Reply[]): Promise<number> {
    // The question stays above the answers: its subtitle is gone by the time they are read.
    this.replyEl.replaceChildren(Object.assign(document.createElement('div'), { className: 'question', textContent: question }), ...replies.map((r, i) => {
      const row = Object.assign(document.createElement('div'), { className: 'row' });
      row.append(Object.assign(document.createElement('kbd'), { textContent: String(i + 1) }), ` ${r.text}`);
      return row;
    }));
    this.replyEl.hidden = false;
    return new Promise((done) => { this.choice = { replies, left: PACE.answer, done }; });
  }

  /** One of the passenger's ready remarks. */
  private say(moment: Moment): void {
    const list = REACTIONS[moment][this.manner];
    if (!this.who || !list.length) return;
    // (Its recording, if this person's remarks have been voiced: 'talk/<person>-<moment>-<n>'.)
    const i = Math.floor(Math.random() * list.length);
    void this.line(this.who.first, list[i], `talk/${this.who.id}-${moment}-${i + 1}`);
  }

  /** What the driving draws from them: each remark costs a point of mood. */
  private remarks(dt: number, taxi: Vehicle): void {
    this.rest -= dt;
    const slowing = dt > 0 ? (this.before - taxi.speed) / dt : 0, K = KINDS[this.kind];
    this.braking = this.before > 4 && slowing > REMARK.brake * K.brake ? this.braking + dt : 0;
    const limit = this.limit();
    this.over = limit > 0 && Math.abs(taxi.speed) * 3.6 > limit + K.over ? this.over + dt : 0;
    const what: Moment | null = this.knocked ? 'knock' : this.braking >= REMARK.brakeFor ? 'brake' : this.over >= REMARK.overFor ? 'fast' : null;
    this.knocked = false;
    if (!what || this.rest > 0) return;
    this.rest = REMARK.rest;
    this.braking = this.over = 0;
    this.mood--;
    this.seen[what]++;
    this.say(what);
    this.jolt();
  }

  /** Step S4.2: somebody drunk is sick after a few jolts: the seat is the driver's to clean. */
  private jolt(): void {
    const S = this.seen;
    if (this.kind !== 'drunk' || this.sick || S.brake + S.fast + S.knock + S.red < DRUNK.jolts) return;
    this.sick = true;
    const bad = ENDINGS.drunk.bad;
    void this.line(this.who!.first, bad[Math.floor(Math.random() * bad.length)]);
    this.onMess?.(DRUNK.cleaning);
  }

  /**
   * Step S2.3: the taxi was caught at a red light or by a speed camera. A passenger on board says so at once and
   * remembers it for the rating: a red light weighs as much as a knock, a camera as much as a remark on the speed.
   */
  caught(kind: 'red' | 'speed'): void {
    if (this.rides.stage !== 'riding' || !this.who) return;
    this.mood -= kind === 'red' ? 2 : 1;
    this.seen[kind === 'red' ? 'red' : 'fast']++;
    this.rest = REMARK.rest;
    this.over = 0;
    this.say(kind === 'red' ? 'red' : 'flash');
    this.jolt();
  }

  /** At the end of a paid ride: the story's last line, or its cut, or a plain goodbye; and the tip. */
  private farewell(): void {
    const who = this.who, story = this.story;
    if (!who) return;
    this.since++;
    this.keep();
    const last = story ? (this.finished ? story.end : story.cut) : undefined;
    // Step S4.2: a ride as this kind of passenger wanted it pleases them, and they say so (in time; asleep all the way; not sick).
    const kind = this.kind, S = this.seen, clean = !(S.brake + S.fast + S.knock + S.red);
    const pleased = kind === 'hurry' ? this.rides.seconds <= this.allowed : kind === 'sleepy' ? clean : kind === 'drunk' ? !this.sick : kind === 'generous' ? this.judge().stars >= 4 : false;
    if (pleased) this.mood = Math.max(0, this.mood) + KINDS[kind].thanks;
    else if (kind === 'drunk') this.mood = 0;
    const ending = kind === 'plain' || kind === 'talkative' || (kind === 'drunk' && this.sick) ? null : ENDINGS[kind][pleased ? 'good' : 'bad'];
    if (last && story) {
      // (Step S5.1: said by whoever rides along, or by both of them, one after the other.)
      const by = (b?: 'other'): string => (b === 'other' ? this.other : who.first);
      const more = this.finished ? story.endMore ?? [] : [];
      void (async () => {
        await this.line(by(this.finished ? story.endBy : story.cutBy), last, this.finished ? story.endVoice : story.cutVoice);
        for (const m of more) await this.line(by(m.by), m.say, m.voice);
      })();
    } else if (ending) void this.line(who.first, ending[Math.floor(Math.random() * ending.length)]);
    else this.say('bye');
    // (Step S3.3: a top driver's tips are bigger. To the half lari.)
    const tip = Math.round(Math.min(TIP_MOST, Math.max(0, this.mood)) * this.rides.tipRate * 2) / 2;
    if (tip > 0 && !this.broke) this.rides.tip(tip, `${who.name} left a tip of ${lari(tip)}.`);
    this.rate();
    this.who = null;
    this.story = null;
    this.kind = 'plain';
  }

  /**
   * Step S3.2: what the ride stands at now: the stars it would get if it ended here, and what for (the worst first).
   * The bar by the meter shows this all the way, so the rating at the end is no surprise.
   */
  judge(): { stars: number; why: Fault[] } {
    const S = this.seen, why: Fault[] = [], K = KINDS[this.kind];
    let stars = 5;
    if (S.knock) { stars -= S.knock > 1 ? 3 : 2; why.push('knock'); }
    if (S.red) { stars -= S.red > 1 ? 3 : 2; why.push('red'); }
    if (S.fast) { stars -= S.fast > 2 ? 2 : 1; why.push('fast'); }
    // (One hard stop can be anybody's fault.)
    // (Step S4.2: not to somebody who wants to sleep: the first one wakes them.)
    if (S.brake > (K.strict ? 0 : 1)) { stars -= S.brake > (K.strict ? 2 : 3) ? 2 : 1; why.push('brake'); }
    // (Somebody in a hurry has less time to spare, and being much late costs them two.)
    if (this.fair.ride > 0 && this.rides.seconds > this.allowed) { stars -= this.kind === 'hurry' && this.rides.seconds > this.fair.ride * RATING.muchLate + K.grace ? 2 : 1; why.push('slow'); }
    if (this.came > this.fair.wait * RATING.late + RATING.lateGrace) { stars--; why.push('late'); }
    // Somebody who enjoyed the talk forgives one thing.
    if (stars < 5 && this.mood + S.brake + S.fast + S.knock + S.red * 2 > 0) stars++;
    return { stars: Math.max(1, Math.min(5, stars)), why };
  }

  /** The stars and the words the passenger leaves on the app. */
  private rate(): void {
    const { stars, why } = this.judge();
    const pick = (list: string[]): string => list[Math.floor(Math.random() * list.length)];
    const liked = this.mood > 0 && this.story;
    const review = why.length ? why.slice(0, 2).map((w) => pick(REVIEWS[w])).join(' ') : Math.random() < RATING.kind || liked ? pick(liked ? REVIEWS.chat : REVIEWS.kind) : '';
    if (this.praise) { this.last = { stars: 5, review: this.praise, why: [] }; this.rides.rate(5, this.praise); return; }
    this.last = { stars, review, why };
    this.rides.rate(stars, review);
  }
}
