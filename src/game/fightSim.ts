// Phase 12: people who fight back. This file decides what each fighter does;
// fighters.ts draws them and moves them through the physics world. Nothing
// here draws or touches the physics, so the headless traffic check can run a
// fight too (step 12.6).
//
// Step 12.1: fists. An opponent walks up to whoever it is fighting, raises its
// guard and throws a jab or a cross now and then. At most two close in on one
// target at a time; the rest wait their turn a few steps off. A punch that
// lands makes the one it lands on reel, and costs health. At nothing they go
// down and stay down.
//
// Step 12.2: pistols. An armed fighter draws when it is within thirty metres,
// keeps between seven and sixteen metres off, sidestepping, and fires when it
// can see its target. It misses more the further off the target is and the
// faster it moves; after twelve rounds it reloads. Walls stop the bullets: the
// game decides where each one goes (`onFire`); the headless check only rolls
// the dice.
//
// Step 12.3: a friend (Gizha). With nobody to fight he keeps two or three
// metres from the player, walking or running to keep up. He goes for whoever
// is fighting the player or him, but not for anyone more than thirty metres
// from the player. The game can send him somewhere (`goal`: a car door) and
// seat him (`riding`), where nobody can reach him. Punched down he gets up
// again after a while; shot down he stays down. He carries a pistol, which
// he draws only on someone armed.
//
// Step 12.6: a car that runs into a fighter pushes him aside, or at speed
// throws him and hurts him as it would anyone else (`car`).
//
// Positions are map metres (x east, y north) and headings are radians
// clockwise from north, as in peopleSim.ts.

export type Side = 'foe' | 'friend';
/** Walking or running up to the target; standing guard in reach; throwing a punch; reeling from one; down and out. */
export const CLOSE = 0, GUARD = 1, SWING = 2, REEL = 3, OUT = 4, WAIT = 5, AIM = 6;
export type BodyPart = 'head' | 'torso' | 'arm' | 'leg';

export const FULL = 100;
/** What a punch takes: from the player, from another fighter. Three of the player's put someone down. */
export const PLAYER_PUNCH = 34, FIGHTER_PUNCH = 22;
/** A friend hits as hard as the player, and takes less from a punch than an opponent does, so he lasts about ten seconds against two (step 12.3). */
const FRIEND_PUNCH = PLAYER_PUNCH, PUNCH_ON_FRIEND = 9;
/** What one of their punches takes from the player. */
export const PUNCH_ON_PLAYER = 6;
/** What a bullet takes, by where it lands. */
const BULLET: Record<BodyPart, number> = { head: 200, torso: 70, arm: 35, leg: 40 };
/** What a bullet takes from a friend: like the player, he can take several (step 12.3). */
const BULLET_ON_FRIEND: Record<BodyPart, number> = { head: 45, torso: 15, arm: 10, leg: 10 };
/** How close a fighter stands to throw a punch, how far it reaches, and how wide (radians either side of straight ahead). */
const STAND_OFF = 0.95, REACH = 1.45, WIDE = 0.8;
/** Those waiting their turn stand about this far off. Past this distance a fighter runs to close in. */
const WAITING = 2.9, RUN_FROM = 5;
/** How many close in on one target at once. */
const ENGAGED = 2;
/** From the start of a punch to the moment it lands, and from then until the fighter can act again; seconds. */
const WIND = 0.32, RECOVER = 0.45;
/** Seconds of guard between punches: the least, and how much more at random. */
const GUARD_MIN = 0.8, GUARD_MORE = 1.3;
/** How long a punch makes someone reel, seconds. */
const REEL_TIME = 0.55;
/** A friend shakes a punch off sooner, so two on him do not keep him from hitting back. */
const FRIEND_REEL = 0.2;
/** Walking and running speeds, m/s; and how near to each other fighters let themselves come. */
const WALK = 1.5, RUN = 4.6, PERSONAL = 0.75;
/** What a bullet from a fighter takes from the player, by where it lands. */
export const SHOT_ON_PLAYER: Record<BodyPart, number> = { head: 22, torso: 10, arm: 7, leg: 7 };
/** Rounds in a fighter's magazine, and seconds to reload. */
export const ROUNDS = 12;
const RELOAD = 1.7;
/** An armed fighter draws within DRAW metres, and keeps between NEAR_GUN and FAR_GUN metres off; past RUN_GUN it runs. */
const DRAW = 30, NEAR_GUN = 7, FAR_GUN = 16, RUN_GUN = 24;
/** Seconds of taking aim once the target comes into view; seconds between shots, the least and how much more at random. */
const TAKE_AIM = 0.7, SHOT_MIN = 0.65, SHOT_MORE = 0.75;
/** Beyond this distance (metres) a fighter gives up on the player: they have got away, or come round somewhere else. */
const LOSE = 70;
/**
 * A friend keeps to the player's right, BESIDE metres out and BEHIND metres back, where he is not between the player and
 * the camera. He sets off for that spot when he is FOLLOW_START metres from it, stops within FOLLOW_STOP, and runs past FOLLOW_RUN.
 */
const BESIDE = 1.6, BEHIND = 1.2, FOLLOW_START = 1.5, FOLLOW_STOP = 0.5, FOLLOW_RUN = 5;
/** A friend does not fight anyone further than this from the player, metres. */
const LEASH = 30;
/** Seconds a friend punched down lies there, and the health he gets up with. */
const GET_UP = 12, UP_HEALTH = 30;
/**
 * The cars keep this far from anyone standing in a fight (metres, as an obstacle's radius; step 12.6): more than from a
 * walker, because a fighter steps, reels and is pushed about, sometimes into the next lane.
 */
export const FIGHTER_ROOM = 1.1;
/**
 * Step 12.6: a car slower than CAR_KNOCK (m/s, as for the people off the street) only pushes a fighter aside. Faster, each
 * m/s over CAR_FREE costs an opponent CAR_COST (so about 30 km/h puts him down) and a friend CAR_ON_FRIEND, as it costs
 * the player; he is thrown some way along and reels for CAR_REEL seconds. After a hit a car leaves him alone for CAR_SPARED.
 */
const CAR_KNOCK = 3, CAR_FREE = 2, CAR_COST = 16, CAR_ON_FRIEND = 7, CAR_REEL = 1.1, CAR_SPARED = 1;

/** The player as the fight sees them: null when not on foot. */
export interface Player { x: number; y: number; z: number; heading: number; down: boolean; /** m/s */ speed: number }

export class Fighter {
  id = 0;
  side: Side = 'foe';
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  health = FULL;
  state = CLOSE;
  /** Seconds left in this state (guard, swing, reel). */
  timer = 0;
  /** Whom this one is fighting: another fighter, the player, or nobody. */
  target: Fighter | 'player' | null = null;
  /** What it wants this frame, for the body to carry out: a speed and a heading to move along, a heading to face, and whether to run. */
  wantSpeed = 0;
  wantHeading = 0;
  face: number | null = null;
  running = false;
  /** Which punch comes next, and whether the one being thrown has landed yet. */
  jab = true;
  landed = false;
  /** Has a pistol (step 12.2); has it in hand; rounds left in it; seconds left of reloading, of taking aim, and until the next shot. */
  armed = false;
  drawn = false;
  rounds = ROUNDS;
  reloadLeft = 0;
  aimLeft = 0;
  shotLeft = 0;
  /** Which way it is sidestepping (-1 left, 1 right, 0 standing) and for how much longer; whether it can see its target, and when it looks again. */
  strafe = 0;
  strafeLeft = 0;
  seen = false;
  lookLeft = 0;
  /** Set for one frame when it fires or starts to reload, for the body to show; cleared by the body. */
  firedNow = false;
  reloadNow = false;
  /** Clothes and build, packed as the crowd's are (see crowd.ts). */
  look = 0;
  /** Has knocked the player out: it leaves them alone from then on, and walks off. */
  satisfied = false;
  /** Was this one of the people on the street until punched (they are drawn in that person's clothes). */
  fromStreet = false;
  /** A push from a blow (map m/s), for the body to take up; cleared once it has. */
  shoveX = 0;
  shoveY = 0;
  /** Step 12.3: a friend who keeps with the player; whether he is walking after them just now. */
  follows = false;
  trailing = false;
  /** Where the game wants it to go instead of fighting (a car door), map metres; null when nowhere. */
  goal: { x: number; y: number } | null = null;
  /** Sitting in a car: out of the fight, and nobody can reach it. */
  riding = false;
  /** Went down from a bullet: a friend does not get up from that. */
  shotDown = false;
  /** Seconds since it went down, for clearing it away later. */
  since = 0;
  /** Seconds before a car can strike it again (step 12.6). */
  spared = 0;
  /** Set when the body should play a motion once: the name of it. Cleared by whoever plays it. */
  motion: 'jab' | 'cross' | 'hitHead' | 'hitChest' | 'die' | 'guard' | null = null;
  /**
   * Step 13.2: a police officer. The game (police.ts) decides whom an officer goes for and where it walks: it picks no
   * fights of its own, a friend leaves it alone, and it uses its pistol only when `lethal`.
   */
  officer = false;
  lethal = false;
  /** Sent to a `goal`, it walks there however far it is; or with `rush` runs there however near. */
  stroll = false;
  rush = false;
  /** With nothing else to do, it stands facing this spot (map metres). */
  watch: { x: number; y: number } | null = null;
}

const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class FightSim {
  readonly fighters: Fighter[] = [];
  /** Set by the game each frame. */
  player: Player | null = null;
  /** Called when a punch lands on the player: how much it takes, and where from (map metres). */
  onPlayerPunched: ((amount: number, fromX: number, fromY: number) => void) | null = null;
  /** Called when a punch lands on anyone, for the people round about to take fright: where (map metres). */
  onBlow: ((x: number, y: number) => void) | null = null;
  /** Called when anyone in the fight is hurt (a punch, a bullet, a car): who, by whom (null: by nobody), and whether it put them down (step 13.2). */
  onHurt: ((f: Fighter, by: Fighter | 'player' | null, out: boolean) => void) | null = null;
  /** Called when a fighter's bullet strikes the player: how much it takes, where it struck, and where it came from (map metres). */
  onPlayerShot: ((amount: number, part: BodyPart, fromX: number, fromY: number) => void) | null = null;
  /**
   * Set by the game: a fighter fires at its target, its aim off by up to `spread` radians. The game flies the bullet
   * and calls `playerShot` or `shot` for whoever it strikes. Without it (the headless check) the dice decide.
   */
  onFire: ((f: Fighter, target: Fighter | 'player', spread: number) => void) | null = null;
  /** Phase S: a punch lands (on the player or a fighter, where they stand), and a fighter begins to reload. */
  onStruck: ((by: Fighter, x: number, y: number, z: number) => void) | null = null;
  onReload: ((f: Fighter) => void) | null = null;
  /** Set by the game: can this fighter see that target (nothing solid between their eyes and its chest)? Without it, always. */
  sees: ((f: Fighter, target: Fighter | 'player') => boolean) | null = null;
  /** For the checks: shots fired by fighters, and how many struck the player. */
  fired = 0;
  playerHits = 0;
  /** With no bodies to move them (the headless check), the fighters move themselves straight along what they want. */
  selfMoving = false;
  /** For the checks: punches thrown and landed by fighters, and how many fighters have gone down. */
  thrown = 0;
  landed = 0;
  downed = 0;
  /** For the checks: fighters a car has run into hard enough to hurt (step 12.6), and how many of those it put down. */
  runOver = 0;
  runDown = 0;
  private nextId = 1;
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  add(side: Side, x: number, y: number, z: number, heading: number, look = 0): Fighter {
    const f = new Fighter();
    f.id = this.nextId++;
    f.side = side;
    f.x = x; f.y = y; f.z = z;
    f.heading = f.wantHeading = heading;
    f.look = look;
    this.fighters.push(f);
    return f;
  }

  remove(f: Fighter): void {
    const i = this.fighters.indexOf(f);
    if (i >= 0) this.fighters.splice(i, 1);
    for (const o of this.fighters) if (o.target === f) o.target = null;
  }

  /** Still in the fight. */
  static standing(f: Fighter): boolean {
    return f.state !== OUT;
  }

  /** Where a target is: x, y, z. */
  private where(t: Fighter | 'player'): { x: number; y: number; z: number } | null {
    if (t === 'player') return this.player;
    return t;
  }

  /** Is this target still worth fighting for `f`? */
  private live(f: Fighter, t: Fighter | 'player' | null): boolean {
    if (t === null) return false;
    if (t === 'player') return !!this.player && !this.player.down && Math.hypot(this.player.x - f.x, this.player.y - f.y) < LOSE;
    if (t.state === OUT || t.riding || !this.fighters.includes(t)) return false;
    return !this.tooFar(f, t);
  }

  /** A friend leaves alone anyone well away from the player. */
  private tooFar(f: Fighter, o: Fighter): boolean {
    return f.follows && !!this.player && Math.hypot(o.x - this.player.x, o.y - this.player.y) > LEASH;
  }

  /** The nearest enemy a fighter can see: for foes the player and the friends; for friends the foes. */
  private choose(f: Fighter): Fighter | 'player' | null {
    let best: Fighter | 'player' | null = null, bd = Infinity;
    if (f.side === 'foe' && this.player && !this.player.down && !f.satisfied) {
      const d = Math.hypot(this.player.x - f.x, this.player.y - f.y);
      if (d < LOSE) { best = 'player'; bd = d; }
    }
    for (const o of this.fighters) {
      if (o.side === f.side || o.state === OUT || o.riding) continue;
      // A friend goes for those who are fighting someone (the player, or one of his side), near the player.
      if (f.side === 'friend' && (o.satisfied || o.officer || o.target === null || this.tooFar(f, o))) continue;
      // A little in favour of the one already being fought, so it does not swap back and forth.
      const d = Math.hypot(o.x - f.x, o.y - f.y) - (o === f.target ? 1.5 : 0);
      if (d < bd) { best = o; bd = d; }
    }
    return best;
  }

  /** A punch from (x, y) lands on this fighter: from the player, or from another fighter (`by`). */
  punch(f: Fighter, x: number, y: number, amount: number, by: Fighter | 'player' = 'player'): void {
    if (f.state === OUT) return;
    this.hurt(f, amount, by, this.random() < 0.5 ? 'hitHead' : 'hitChest');
    // Pushed back a little.
    const ox = f.x - x, oy = f.y - y, d = Math.hypot(ox, oy) || 1;
    if (this.selfMoving) { f.x += (ox / d) * 0.25; f.y += (oy / d) * 0.25; } else { f.shoveX += (ox / d) * 1.6; f.shoveY += (oy / d) * 1.6; }
    this.onBlow?.(f.x, f.y);
  }

  /** A bullet strikes this fighter, fired by the player or by another fighter (`by`). */
  shot(f: Fighter, part: BodyPart, by: Fighter | 'player' = 'player'): void {
    if (f.state === OUT) return;
    this.hurt(f, (f.follows ? BULLET_ON_FRIEND : BULLET)[part], by, part === 'head' ? 'hitHead' : 'hitChest');
    if (f.state === OUT) f.shotDown = true;
  }

  /** A knock with nobody behind it (a crash, sitting in the car): it costs health, and at nothing it is out. */
  knock(f: Fighter, amount: number): void {
    if (f.state === OUT) return;
    f.health = Math.max(0, f.health - amount);
    if (f.health > 0) return;
    f.state = OUT;
    f.since = 0;
    f.motion = 'die';
    f.wantSpeed = 0;
    this.downed++;
  }

  /**
   * Step 12.6: a car going `speed` m/s the way (dx, dy) points (map, length 1) runs into this fighter. `by` is who drives it:
   * an opponent struck by the player's car turns on the player. Returns whether it struck (not while spared after a hit).
   */
  car(f: Fighter, speed: number, dx: number, dy: number, by: 'player' | null): boolean {
    if (f.state === OUT || f.riding || f.spared > 0) return false;
    f.spared = CAR_SPARED;
    const shove = Math.min(9, speed + 1.5);
    if (this.selfMoving) { f.x += dx * shove * 0.3; f.y += dy * shove * 0.3; } else { f.shoveX += dx * shove; f.shoveY += dy * shove; }
    if (speed < CAR_KNOCK) return true;
    this.runOver++;
    this.hurt(f, (speed - CAR_FREE) * (f.follows ? CAR_ON_FRIEND : CAR_COST), by ?? f, 'hitChest');
    if (f.state === OUT) this.runDown++;
    else f.timer = Math.max(f.timer, CAR_REEL);
    this.onBlow?.(f.x, f.y);
    return true;
  }

  /** A fighter's bullet strikes the player. */
  playerShot(f: Fighter, part: BodyPart): void {
    this.playerHits++;
    this.onPlayerShot?.(SHOT_ON_PLAYER[part], part, f.x, f.y);
  }

  private hurt(f: Fighter, amount: number, by: Fighter | 'player', motion: 'hitHead' | 'hitChest'): void {
    f.health = Math.max(0, f.health - amount);
    // Hit by an enemy it was not fighting: it turns on them.
    if (!f.officer && (by === 'player' ? f.side === 'foe' : by.side !== f.side)) f.target = by;
    this.onHurt?.(f, by === f ? null : by, f.health <= 0);
    if (f.health <= 0) {
      f.state = OUT;
      f.since = 0;
      f.motion = 'die';
      f.wantSpeed = 0;
      f.face = null;
      this.downed++;
      return;
    }
    f.state = REEL;
    f.timer = f.follows ? FRIEND_REEL : REEL_TIME;
    f.motion = motion;
    f.wantSpeed = 0;
  }

  update(dt: number): void {
    // The player is down: those who were after them have made their point.
    if (this.player?.down) for (const f of this.fighters) if (f.side === 'foe' && f.target === 'player') { f.satisfied = true; f.target = null; }
    // Who is fighting whom, and in what order they close in.
    for (const f of this.fighters) {
      if (f.spared > 0) f.spared -= dt;
      if (f.state === OUT) {
        f.since += dt;
        f.target = null;
        // A friend punched down gets up again.
        if (f.follows && !f.shotDown && !f.riding && f.since > GET_UP) { f.state = CLOSE; f.health = UP_HEALTH; }
        continue;
      }
      if (f.riding) { f.target = null; continue; }
      if (f.officer) { if (f.target !== null && !this.live(f, f.target)) f.target = null; continue; }
      if (!this.live(f, f.target) || this.random() < dt * 0.5) f.target = this.choose(f);
    }
    for (const f of this.fighters) this.think(f, dt);
    if (this.selfMoving) for (const f of this.fighters) {
      f.x += Math.sin(f.wantHeading) * f.wantSpeed * dt;
      f.y += Math.cos(f.wantHeading) * f.wantSpeed * dt;
      f.heading = f.face ?? (f.wantSpeed > 0.1 ? f.wantHeading : f.heading);
    }
  }

  /**
   * Is this fighter one of the first ENGAGED to reach its target? Those already squared up to it (in guard or swinging)
   * keep their places: one still closing in does not take a place from them, however near it comes (step 12.6: with three
   * on one, about as near each, the places went back and forth from frame to frame and nobody ever threw a punch).
   */
  private engaged(f: Fighter, d: number): boolean {
    let nearer = 0;
    const holding = f.state === GUARD || f.state === SWING;
    for (const o of this.fighters) {
      if (o === f || o.target !== f.target || o.state === OUT || o.riding || o.side !== f.side) continue;
      const other = o.state === GUARD || o.state === SWING;
      if (holding !== other) { if (other) nearer++; continue; }
      const t = this.where(o.target!);
      if (t && Math.hypot(t.x - o.x, t.y - o.y) < d) nearer++;
    }
    return nearer < ENGAGED;
  }

  private think(f: Fighter, dt: number): void {
    f.face = null;
    f.running = false;
    f.wantSpeed = 0;
    if (f.state === OUT || f.riding) return;
    if (f.state === REEL) {
      f.timer -= dt;
      if (f.timer <= 0) f.state = CLOSE;
      return;
    }
    if (f.goal) {
      // Sent somewhere by the game: off there, fight or not.
      f.state = CLOSE;
      f.drawn = false;
      const dx = f.goal.x - f.x, dy = f.goal.y - f.y, d = Math.hypot(dx, dy);
      if (d > 0.15) {
        f.running = f.rush || (d > 3 && !f.stroll);
        f.wantSpeed = f.running ? RUN : WALK;
        f.wantHeading = Math.atan2(dx, dy);
      } else if (f.watch) f.face = Math.atan2(f.watch.x - f.x, f.watch.y - f.y);
      return;
    }
    const t = f.target ? this.where(f.target) : null;
    if (!t) {
      f.state = CLOSE;
      if (f.follows) { this.follow(f); return; }
      if (f.watch) f.face = Math.atan2(f.watch.x - f.x, f.watch.y - f.y);
      // Done with the player: walking off, until well away.
      const p = this.player;
      if (f.satisfied && p) {
        const ox = f.x - p.x, oy = f.y - p.y, d = Math.hypot(ox, oy);
        if (d < 30 && d > 1e-3) { f.wantSpeed = WALK; f.wantHeading = Math.atan2(ox, oy); }
      }
      return;
    }
    const dx = t.x - f.x, dy = t.y - f.y, d = Math.hypot(dx, dy), toward = Math.atan2(dx, dy);
    // A friend draws only on someone armed; against fists he uses his own (step 12.3).
    if (f.armed && (!f.officer || f.lethal) && (f.side === 'foe' || (f.target !== 'player' && f.target!.armed))) { this.gun(f, dt, f.target!, d, toward); return; }
    f.drawn = false;

    if (f.state === SWING) {
      f.face = toward;
      f.timer -= dt;
      if (!f.landed && f.timer <= RECOVER) {
        f.landed = true;
        this.strike(f);
      }
      if (f.timer <= 0) { f.state = GUARD; f.timer = GUARD_MIN + this.random() * GUARD_MORE; }
      return;
    }

    const first = this.engaged(f, d);
    const want = first ? STAND_OFF : WAITING;
    // Keep a little apart from the others in the fight, so they do not stand in one another.
    let ax = 0, ay = 0;
    for (const o of this.fighters) {
      if (o === f || o === f.target || o.state === OUT) continue;
      const ox = f.x - o.x, oy = f.y - o.y, od = Math.hypot(ox, oy);
      if (od < PERSONAL * 1.6 && od > 1e-3) { ax += (ox / od) * (PERSONAL * 1.6 - od); ay += (oy / od) * (PERSONAL * 1.6 - od); }
    }

    // (Once in guard, a little further before it counts as out of reach: pushed about, it would otherwise go in and out of
    // guard and start its wait for the next punch over each time.)
    if (d > want + (!first ? 0.35 : f.state === GUARD ? 0.45 : 0.2)) {
      // Close in.
      f.state = first ? CLOSE : WAIT;
      const run = d > RUN_FROM;
      const speed = run ? RUN : WALK;
      const mx = (dx / d) * speed + ax * 2, my = (dy / d) * speed + ay * 2;
      f.wantSpeed = Math.min(speed, Math.hypot(mx, my));
      f.wantHeading = Math.atan2(mx, my);
      f.running = run;
      if (!run && d < WAITING + 1) f.face = toward;
      return;
    }
    if (d < want - 0.35 || Math.hypot(ax, ay) > 0.15) {
      // Too close (or crowding another): step back, still facing them.
      const mx = -(dx / d) * 0.6 + ax * 2, my = -(dy / d) * 0.6 + ay * 2;
      f.wantSpeed = Math.min(1.2, Math.hypot(mx, my));
      f.wantHeading = Math.atan2(mx, my);
    } else if (first && d > want + 0.2) {
      // In guard but a little out of reach: edging in.
      f.wantSpeed = 0.8;
      f.wantHeading = toward;
    }
    f.face = toward;
    if (!first) { f.state = WAIT; return; }
    if (f.state !== GUARD) {
      f.state = GUARD;
      f.motion = 'guard';
      f.timer = GUARD_MIN * 0.5 + this.random() * GUARD_MORE * 0.6;
      return;
    }
    f.timer -= dt;
    // Only when facing them nearly square on.
    if (f.timer <= 0 && Math.abs(angle(toward - f.heading)) < 0.5) {
      f.state = SWING;
      f.timer = WIND + RECOVER;
      f.landed = false;
      f.motion = f.jab ? 'jab' : 'cross';
      f.jab = !f.jab;
      this.thrown++;
    }
  }

  /** A friend with nobody to fight keeps a few steps from the player, walking or running to keep up. */
  private follow(f: Fighter): void {
    f.drawn = false;
    const p = this.player;
    if (!p) { f.trailing = false; return; }
    const s = Math.sin(p.heading), c = Math.cos(p.heading);
    // (A second friend keeps to the left, a little further back, or the two would stand in the same spot; step 12.6.)
    const second = this.fighters.find((o) => o.follows && o.state !== OUT && !o.riding) !== f;
    const beside = second ? -BESIDE : BESIDE, behind = second ? BEHIND + 0.8 : BEHIND;
    const dx = p.x - s * behind + c * beside - f.x, dy = p.y - c * behind - s * beside - f.y, d = Math.hypot(dx, dy);
    if (d > FOLLOW_START) f.trailing = true;
    else if (d < FOLLOW_STOP) f.trailing = false;
    if (!f.trailing) { if (Math.hypot(p.x - f.x, p.y - f.y) < 6) f.face = p.heading; return; }
    f.running = d > FOLLOW_RUN || (p.speed > 2.5 && d > FOLLOW_START);
    f.wantSpeed = f.running ? RUN : WALK;
    // Keep apart from anyone else of the fight standing about.
    let mx = dx / d, my = dy / d;
    for (const o of this.fighters) {
      if (o === f || o.state === OUT || o.riding) continue;
      const ox = f.x - o.x, oy = f.y - o.y, od = Math.hypot(ox, oy);
      if (od < PERSONAL * 1.6 && od > 1e-3) { mx += (ox / od) * 0.8; my += (oy / od) * 0.8; }
    }
    f.wantHeading = Math.atan2(mx, my);
  }

  /** An armed fighter: keeping its distance, sidestepping, taking aim, firing and reloading. */
  private gun(f: Fighter, dt: number, target: Fighter | 'player', d: number, toward: number): void {
    f.drawn = d < DRAW;
    if (f.reloadLeft > 0 && (f.reloadLeft -= dt) <= 0) f.rounds = ROUNDS;
    f.shotLeft -= dt;
    f.aimLeft -= dt;
    if ((f.lookLeft -= dt) <= 0) {
      f.lookLeft = 0.25;
      const was = f.seen;
      f.seen = d < DRAW + 10 && (this.sees ? this.sees(f, target) : true);
      if (f.seen && !was) f.aimLeft = TAKE_AIM + this.random() * 0.4;
    }
    // ---- where to stand
    if (!f.seen || d > FAR_GUN) {
      // Closer, or round to where it can see them.
      f.state = CLOSE;
      f.running = d > RUN_GUN;
      f.wantSpeed = f.running ? RUN : WALK;
      f.wantHeading = toward;
      if (!f.running && f.seen) f.face = toward;
      return;
    }
    f.state = AIM;
    f.face = toward;
    if (d < NEAR_GUN) {
      f.wantSpeed = WALK;
      f.wantHeading = toward + Math.PI;
    } else {
      if ((f.strafeLeft -= dt) <= 0) {
        const r = this.random();
        f.strafe = r < 0.35 ? 0 : r < 0.675 ? -1 : 1;
        f.strafeLeft = 1.2 + this.random() * 1.8;
      }
      f.wantSpeed = f.strafe ? WALK : 0;
      f.wantHeading = toward + (f.strafe * Math.PI) / 2;
    }
    // ---- firing
    if (f.reloadLeft > 0 || f.aimLeft > 0 || f.shotLeft > 0 || Math.abs(angle(toward - f.heading)) > 0.25) return;
    if (f.rounds === 0) { f.reloadLeft = RELOAD; f.reloadNow = true; this.onReload?.(f); return; }
    f.rounds--;
    f.shotLeft = SHOT_MIN + this.random() * SHOT_MORE;
    f.firedNow = true;
    this.fired++;
    const speed = target === 'player' ? this.player!.speed : target.wantSpeed;
    const spread = 0.008 + 0.0018 * d + (speed > 3 ? 0.035 : speed > 1 ? 0.015 : 0) + (f.wantSpeed > 0.1 ? 0.01 : 0);
    if (this.onFire) { this.onFire(f, target, spread); return; }
    // No bullets to fly: about as likely to strike as one flown at a person's chest would be.
    if (this.random() < Math.min(0.85, 0.25 / (spread * d + 0.05))) {
      if (target === 'player') this.playerShot(f, 'torso');
      else this.shot(target, 'torso', f);
    }
  }

  /** The moment a punch would land: on whoever of its enemies stands in reach in front. */
  private strike(f: Fighter): void {
    const inFront = (x: number, y: number, z: number): number => {
      const ox = x - f.x, oy = y - f.y, d = Math.hypot(ox, oy);
      if (d > REACH || Math.abs(z - f.z) > 1.2) return Infinity;
      return Math.abs(angle(Math.atan2(ox, oy) - f.heading)) <= WIDE ? d : Infinity;
    };
    let best: Fighter | 'player' | null = null, bd = Infinity;
    if (f.side === 'foe' && this.player && !this.player.down && !f.satisfied) {
      const d = inFront(this.player.x, this.player.y, this.player.z);
      if (d < bd) { best = 'player'; bd = d; }
    }
    for (const o of this.fighters) {
      if (o.side === f.side || o.state === OUT || o.riding) continue;
      const d = inFront(o.x, o.y, o.z);
      if (d < bd) { best = o; bd = d; }
    }
    if (!best) return;
    this.landed++;
    if (best === 'player') this.onStruck?.(f, this.player!.x, this.player!.y, this.player!.z);
    else this.onStruck?.(f, best.x, best.y, best.z);
    if (best === 'player') {
      this.onPlayerPunched?.(PUNCH_ON_PLAYER, f.x, f.y);
      this.onBlow?.(f.x, f.y);
    } else this.punch(best, f.x, f.y, f.side === 'friend' ? FRIEND_PUNCH : best.side === 'friend' ? PUNCH_ON_FRIEND : FIGHTER_PUNCH, f);
  }
}
