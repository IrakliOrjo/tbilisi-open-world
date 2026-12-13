// The game: walk and drive the streets of the district.
import * as THREE from 'three/webgpu';
import { Atmosphere } from './game/atmosphere.ts';
import { StreetEnvironment } from './game/streetEnvironment.ts';
import { Character } from './game/character.ts';
import { Driving } from './game/driving.ts';
import type { CharacterVisual, MoveInput } from './game/character.ts';
import { Figure, defaultCharacter, loadFigure } from './game/figure/load.ts';
import { FollowCamera } from './game/followCamera.ts';
import { Inspector } from './game/inspect.ts';
import { Mannequin } from './game/mannequin.ts';
import { loadMaterials } from './game/materials.ts';
import { Physics } from './game/physics.ts';
import type { Collider } from './game/physics.ts';
import { Fists } from './game/fists.ts';
import { Fighters, GIZHA, LASHA, bodyStrike, dressFromLook, tracksuit } from './game/fighters.ts';
import type { Seat } from './game/fighters.ts';
import { GROUPS } from './game/outfit.ts';
import type { Group } from './game/outfit.ts';
import { onGlass } from './game/glass.ts';
import type { Fighter } from './game/fightSim.ts';
import { FULL as FIGHTER_FULL, OUT as FIGHTER_OUT, PLAYER_PUNCH } from './game/fightSim.ts';
import { BOARD, DOWN, FLOORED, HURT } from './game/peopleSim.ts';
import type { Walker } from './game/peopleSim.ts';
import { FULL as FULL_HEALTH, Health } from './game/health.ts';
import { DOG_FOOD_PRICE, FOOD, FOOD_PRICE, KIOSKS, Kiosks, counter } from './game/kiosks.ts';
import { Props } from './game/props.ts';
import { YardGate } from './game/yardGate.ts';
import { Money } from './game/money.ts';
import { CRIMES, Heat, LEVELS } from './game/heat.ts';
import type { Crime, Onlooker } from './game/heat.ts';
import { Police } from './game/police.ts';
import { Minimap } from './game/minimap.ts';
import { person } from './game/people.ts';
import { Markers } from './game/markers.ts';
import { Router } from './game/route.ts';
import { Words } from './game/words.ts';
import { Shop } from './game/shop.ts';
import { Smoke } from './game/smoke.ts';
import { QUALITIES, QUALITY, keepQuality, readQuality } from './game/quality.ts';
import type { Quality } from './game/quality.ts';
import { Vehicle, WORN } from './game/vehicle.ts';
import { CAR_PAINTS, CAR_SHAPES, POLICE_PAINT } from './game/cars.ts';
import type { CarParts } from './game/cars.ts';
import { MAGAZINE } from './game/weapon.ts';
import { clearSave, newGame, readSave, writeSave } from './game/save.ts';
import type { SaveData } from './game/save.ts';
import { Actions, BOMBORA, STORY_PLACES, storyPlace } from './game/spots.ts';
import { FOLLOW } from './game/strays.ts';
import type { Stray } from './game/strays.ts';
import { Pistol, Streaks } from './game/weapon.ts';
import { Population } from './game/population.ts';
import { World } from './game/world.ts';
import { ANIMALS, listAnimals } from './game/animal.ts';
import { Gesturer, gestureSet } from './game/figure/gestures.ts';
import { Hero, Scenes } from './game/scenes.ts';
import { Phone } from './game/phone.ts';
import { Cast } from './game/cast.ts';
import { FIRST_MISSION, HEAT_RULE, MISSIONS } from './game/missions/index.ts';
import { Missions } from './game/missions/runner.ts';
import type { CarSnap, CarSpec, PersonSnap, PersonSpec, SavedMission, Snapshot, Stage, Where } from './game/missions/types.ts';
import { Wipers } from './game/wipers.ts';
import { Sound, soundControls, type Playing } from './game/sound.ts';
import { CarSound } from './game/carSound.ts';
import { StreetSound } from './game/streetSound.ts';
import type { AnimalConfig } from './game/animal.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const msg = $('msg');

/**
 * The player's looks: the character named in the address (?character=…), else
 * the one public/characters/characters.json says to use. If it cannot be
 * loaded the built-in figure stands in, and `problem` says why.
 */
async function loadPlayer(asked: string | null): Promise<{ visual: CharacterVisual; problem: string | null }> {
  const id = asked ?? (await defaultCharacter());
  try {
    const figure = await loadFigure(id);
    for (const note of figure.report.notes) console.info(`Character "${id}": ${note}`);
    return { visual: figure, problem: null };
  } catch (e) {
    console.warn(e);
    return { visual: new Mannequin(), problem: `Character "${id}" could not be loaded, so the built-in figure is used. ${e instanceof Error ? e.message : String(e)}` };
  }
}

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const districtId = params.get('district') ?? 'vake';
  const canvas = $<HTMLCanvasElement>('view');
  msg.hidden = false;
  msg.textContent = 'Loading…';

  // How costly a picture to draw (quality.ts): what was chosen, or kept from an earlier visit; high until the frame rate says otherwise.
  const chosen = readQuality(params);
  let quality = chosen.level, look = QUALITY[quality];
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: look.antialias });
  await renderer.init();
  renderer.setPixelRatio(look.pixels(window.devicePixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = look.shadows !== null;
  const anisotropy = Math.min(8, renderer.getMaxAnisotropy());

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 14000);
  const [physics, materials, player] = await Promise.all([Physics.create(), loadMaterials(anisotropy), loadPlayer(params.get('character'))]);
  const world = await World.load(districtId, scene, physics, materials, anisotropy);
  const manifest = world.manifest;
  const atmosphere = new Atmosphere(scene, manifest.origin.lat, look.shadows);
  // What the cars made from model files reflect (the G-Class): a street at the time of day.
  const streetEnvironment = world.life.cars.hasModels ? new StreetEnvironment(renderer, atmosphere) : null;
  if (streetEnvironment) world.life.cars.setEnvironment(streetEnvironment.texture);
  // The minimap (step 10.3) draws the building outlines too: they come from the same file the E key reads.
  const outlines = await fetch(`/world/${districtId}/${manifest.buildings}`).then((r) => r.json() as Promise<{ outer: number[] }[]>).then((b) => b.map((o) => o.outer), () => []);
  const minimap = new Minimap($<HTMLCanvasElement>('minimap'), world.overview, outlines);
  // Markers and the line along the streets to one of them (step 10.4).
  const router = world.nav ? new Router(world.nav) : null;
  const markers = new Markers(scene, minimap, router, (x, z) => world.heightAt(x, z));
  // Subtitles, the objective line, the mission card and the phone (step 10.5).
  const words = new Words(document.body);
  words.hours = () => atmosphere.hours;
  // Phase S: the sound engine, and the sounds of the phone, the mission card and the lists.
  const sound = new Sound();
  // Step S.4: the player's car, and every car's knocks and burst tyres.
  const carSound = new CarSound(sound);
  // Step S.6: the street's background; the guitarist plays 12 m along the pavement from the shawarma kiosk.
  const busker = StreetSound.along(world.overview.streets, KIOSKS[1], 12);
  const streetSound = new StreetSound(sound, world.overview.streets, { x: busker.x, y: world.heightAt(busker.x, -busker.y) + 1, z: -busker.y }, () => population?.people?.walkers ?? []);
  const knockedAt = new WeakMap<Vehicle, number>();
  Vehicle.heard.knock = (car, strength) => {
    // One sound for one knock: the motion can change over a few steps of the physics.
    const now = performance.now();
    if (now - (knockedAt.get(car) ?? -1e9) < 150) return;
    knockedAt.set(car, now);
    const o = car.object.position, at = { x: o.x, y: o.y + 0.5, z: o.z };
    if (strength < 3) sound.play('car-knock', { at, volume: 0.35 + 0.2 * strength });
    else sound.play('car-crash', { at, volume: Math.min(1, 0.45 + strength / 12) });
  };
  Vehicle.heard.burst = (car) => sound.play('tyre-burst', { at: car.object.position });
  let ringing: Playing | null = null;
  words.speak = (voice, phone) => sound.speak(voice, phone);
  words.onEvent = (e) => {
    if (e === 'message') sound.play('phone-message');
    else if (e === 'ring') ringing = sound.play('phone-ring');
    else if (e === 'calling') ringing = sound.play('phone-calling');
    else if (e === 'hang-up') { ringing?.stop(0.05); ringing = null; sound.play('phone-hang-up'); }
    else if (e === 'passed') sound.play('mission-passed');
    else if (e === 'failed') sound.play('mission-failed');
    else if (e === 'pick') sound.play('click');
    else if (e === 'objective') sound.play('objective');
  };
  $('start').querySelector('.card')!.append(soundControls(sound));
  // In play the sliders are a small panel on the right, shown with the key help (H).
  const soundPanel = Object.assign(document.createElement('div'), { id: 'sound-panel', className: 'panel' });
  soundPanel.append(soundControls(sound));
  // Under the sliders: the picture's quality. Choosing one keeps it and loads the page again (smoothed edges and shadows are set up once).
  const qualityRow = Object.assign(document.createElement('label'), { className: 'quality-row', textContent: 'Graphics ' });
  const qualitySelect = document.createElement('select');
  for (const q of QUALITIES) qualitySelect.append(Object.assign(document.createElement('option'), { value: q, textContent: q[0].toUpperCase() + q.slice(1), selected: q === quality }));
  qualitySelect.addEventListener('change', () => { keepQuality(qualitySelect.value as Quality, 'player'); location.reload(); });
  // (The keys of the game must not change the choice while the list has the keyboard.)
  qualitySelect.addEventListener('keydown', (e) => e.preventDefault());
  qualityRow.append(qualitySelect);
  soundPanel.append(qualityRow);
  document.body.append(soundPanel);
  const qualityNote = Object.assign(document.createElement('div'), { id: 'quality-note', className: 'panel', hidden: true });
  document.body.append(qualityNote);
  /**
   * The game lowers the quality by itself, one level at a time, when the picture stays under SLOW frames a second for
   * two counts of COUNT seconds in a row (in play, on loaded ground, the page in view), unless the player or the
   * address chose the level. What can change in play changes at once: the picture points and the crowd, and at the
   * lowest level the shadows; the rest (smoothed edges, lighter shadows) from the next visit, since the level is kept.
   */
  const autoQuality = { on: chosen.by === 'nobody' || chosen.by === 'game', slow: 27, count: 6, time: 0, frames: 0, strikes: 0, rest: 10, lowered: 0 };
  const lower = (): void => {
    const next = QUALITIES[QUALITIES.indexOf(quality) + 1];
    if (!next) return;
    quality = next;
    look = QUALITY[next];
    keepQuality(next, 'game');
    autoQuality.lowered++;
    renderer.setPixelRatio(look.pixels(window.devicePixelRatio));
    resize();
    amounts.traffic = asked.traffic * look.crowd; amounts.people = asked.people * look.crowd; amounts.dogs = asked.dogs * look.crowd;
    if (!look.shadows) atmosphere.sun.castShadow = false;
    qualitySelect.value = next;
    qualityNote.textContent = `The picture was slow: graphics set to ${next}. Change it with H.`;
    qualityNote.hidden = false;
    setTimeout(() => { qualityNote.hidden = true; }, 8000);
  };
  if (params.has('t')) atmosphere.setTime(Number(params.get('t')));
  // F steps through normal, 4× and 10× speed, for looking over the map quickly. ?speed=6 sets any value.
  const SPEEDS = [1, 4, 10];

  const character = new Character(physics, player.visual, player.visual instanceof Figure ? player.visual.capsule : undefined);
  scene.add(character.visual.object);
  const follow = new FollowCamera(camera);
  follow.eye = character.eyeHeight;
  const driving = new Driving(scene, physics, world, character, follow);
  const pistol = new Pistol(scene, physics, character, follow);
  // People and traffic. ?traffic=0&people=0 turns them off; other numbers scale them (0.5 half, 2 double).
  const amount = (name: string): number => (params.has(name) ? Math.min(3, Math.max(0, Number(params.get(name)) || 0)) : 1);
  const asked = { traffic: amount('traffic'), people: amount('people'), dogs: amount('dogs') };
  /** What the population is given: what the address asks for, thinned by the quality (it reads these as it goes, so they can change in play). */
  const amounts = { traffic: asked.traffic * look.crowd, people: asked.people * look.crowd, dogs: asked.dogs * look.crowd };
  const population = world.nav ? new Population(scene, physics, world, world.nav, character, driving, atmosphere, amounts) : null;
  /** The real cars there are (the one driven and those left about), for the smoke and the bullets (step 11.4). */
  const realCars = (): Vehicle[] => (driving.car ? [driving.car, ...driving.left] : driving.left);
  const smoke = new Smoke(scene);
  /** What any shot does besides the hole it leaves: to cars it strikes, and to the people and drivers who hear it. */
  const shotHeard = (from: THREE.Vector3, to: THREE.Vector3, hit: { collider: Collider } | null): void => {
    // A bullet into a real car wears it, or lets the air out of a tyre.
    if (hit) realCars().find((c) => c.collider.handle === hit.collider.handle)?.shot(to);
    // A car of the traffic that is struck speeds off, or its driver runs for it; the others near the shot hurry away.
    if (hit) population?.carShot(hit.collider, from.x, from.z);
    population?.shot(from.x, from.z);
    // Anyone sitting in a car near the shot, or near where it struck, gets out (step 12.5).
    fighters?.heard(from.x, from.z);
    fighters?.heard(to.x, to.z);
  };
  // Step 12.5: a bullet that strikes a real car's glass goes on into the car, where it can strike whoever sits there.
  const local = new THREE.Vector3(), facing = new THREE.Vector3(), unturn = new THREE.Quaternion();
  pistol.glass = (collider, at, normal) => {
    const car = realCars().find((c) => c.collider.handle === collider.handle);
    if (!car) return 0;
    car.object.updateMatrixWorld();
    car.object.worldToLocal(local.copy(at));
    facing.copy(normal).applyQuaternion(unturn.copy(car.object.quaternion).invert());
    return onGlass(car.shape.glass, local.x, local.y, local.z, facing.x, facing.y) ? 2 * car.shape.halfWidth + 0.6 : 0;
  };
  /** Whether the player's last bullet struck someone off the street, and how many had fallen before it. */
  let struck = false, fallenBefore = 0;
  /** Set once there are police: they have heard the player fire (step 13.4). */
  let policeHeard: (() => void) | null = null;
  // Phase S, step S.3: what a shot sounds like where it is fired and where it lands.
  const carMatrix = new THREE.Matrix4();
  const carInverse = new THREE.Matrix4(), glassAt = new THREE.Vector3(), glassFacing = new THREE.Vector3();
  /** What a bullet struck at `at`: a car's glass, a car's body, or anything else (a wall, the ground). */
  const struckOn = (c: Collider, at: THREE.Vector3, normal: THREE.Vector3 | null): 'glass' | 'metal' | 'wall' => {
    let kind = world.life.parkedCar(c, carMatrix) ?? population?.trafficCar(c, carMatrix) ?? null;
    let shape = kind !== null ? CAR_SHAPES[kind] : null;
    if (kind === null) {
      const mine = realCars().find((v) => v.collider.handle === c.handle);
      if (!mine) return 'wall';
      mine.object.updateMatrixWorld();
      carMatrix.copy(mine.object.matrixWorld);
      shape = mine.shape;
    }
    if (!shape || !normal) return 'metal';
    carInverse.copy(carMatrix).invert();
    glassAt.copy(at).applyMatrix4(carInverse);
    glassFacing.copy(normal).transformDirection(carInverse);
    return onGlass(shape.glass, glassAt.x, glassAt.y, glassAt.z, glassFacing.x, glassFacing.y) ? 'glass' : 'metal';
  };
  const shotSound = (from: THREE.Vector3, to: THREE.Vector3, hit: { collider: Collider } | null, normal: THREE.Vector3 | null, body: boolean, glass: boolean): void => {
    // From further off the recording made at a distance is used (it sounds different, not only fainter).
    sound.play(from.distanceTo(driving.focus) > 40 ? 'pistol-shot-far' : 'pistol-shot', { at: from });
    if (body) { sound.play('bullet-body', { at: to }); sound.play('cry', { at: to }); }
    else if (glass) sound.play('bullet-glass', { at: to });
    else if (hit) sound.play(`bullet-${struckOn(hit.collider, to, normal)}`, { at: to });
  };
  /** A place given as the game's map coordinates (x east, y north, z up), as a point in the scene. */
  const scenePoint = (x: number, y: number, z: number) => ({ x, y: z + 1.2, z: -y });
  pistol.onReload = () => sound.play('pistol-reload', { at: character.position });
  pistol.onEmpty = () => sound.play('pistol-empty', { at: character.position });
  pistol.onDraw = (out) => sound.play(out ? 'pistol-draw' : 'pistol-holster', { at: character.position });
  pistol.onShot = (shot) => {
    shotSound(shot.from, shot.to, shot.hit, shot.hit?.normal ?? null, shot.body, shot.glass);
    shotHeard(shot.from, shot.to, shot.hit);
    // A shot is a crime when somebody notices it; worse when it struck a person off the street (step 13.1).
    const fell = population?.people?.fallen ?? 0;
    crime(struck ? (fell > fallenBefore ? 'kill' : 'wound') : 'shot', true);
    struck = false;
    policeHeard?.();
  };
  // Bullets land on a car as it is drawn, not on the plain box that makes it solid.
  const placed = new THREE.Matrix4();
  pistol.surface = (collider, from, direction, reach) => {
    let kind = world.life.parkedCar(collider, placed) ?? population?.trafficCar(collider, placed) ?? null;
    if (kind === null) {
      const mine = [driving.car, ...driving.left].find((c) => c && c.collider.handle === collider.handle);
      if (!mine) return undefined;
      mine.object.updateMatrixWorld();
      placed.copy(mine.object.matrixWorld);
      kind = mine.kind;
    }
    return world.life.cars.strike(kind, placed, from, direction, reach);
  };
  if (population) {
    population.solidFreed = (body) => pistol.dropMarks(body);
    population.solidMoved = (from, to) => pistol.rebase(from, to);
    driving.traffic = (p, reach, make) => population.takeable(p, reach, make);
  }
  // People who fight back (Phase 12): they come once their model is ready; the game does not wait for them.
  let fighters: Fighters | null = null;
  // The nearest body on the bullet's line is the one hit: someone in a fight, or someone off the street.
  pistol.flesh = (from, direction, reach) => {
    const fighter = fighters?.bullet(from, direction, reach) ?? null;
    fallenBefore = population?.people?.fallen ?? 0;
    const walker = population?.bullet(from, direction, fighter ? fighter.distance : reach) ?? null;
    if (walker !== null) { struck = true; return walker; }
    fighter?.strike();
    return fighter ? fighter.distance : null;
  };
  const fists = new Fists(character, () => population?.people ?? null, () => fighters);
  const health = new Health(character, driving, manifest.places, $('health-fill'), $('fade'));
  health.car = (x, z) => population?.carUpon(x, z) ?? null;

  // ---------------------------------------------------------------- the named people (step 15.3)
  // Tako at her garage, Nika on the avenue, Temo dzia on his bench: each comes when their model has loaded.
  const cast = new Cast(scene, world, physics, {
    lanes: (x, y, tx, ty, heading) => router?.find(x, y, tx, ty, true, heading)?.pts ?? null,
    walkways: (x, y, tx, ty) => router?.find(x, y, tx, ty, false)?.pts ?? null,
    traffic: () => population?.traffic?.cars ?? [],
    walkers: () => population?.people?.walkers ?? [],
    player: () => ({ x: character.position.x, y: -character.position.z, onFoot: driving.stage === 'foot' }),
  });
  cast.reflections = streetEnvironment?.texture ?? null;
  cast.onCredit = (credit) => peopleCredits([credit]);
  // The chairs story: what a mission brings (the mover's van, the chairs), and the yard's fence and gate.
  const props = new Props(scene, world, physics, streetEnvironment?.texture ?? null);
  props.onCredit = (credit) => { $('credits').textContent += ` ${credit}.`; };
  const yardGate = new YardGate(scene, world, physics);
  /** Props waiting for whoever is to carry them to load. */
  const carries = new Map<string, string>();
  const takeUp = (who: string, prop: string): boolean => {
    const a = cast.actors.get(who), object = props.get(prop), hold = props.hold(prop);
    if (!a || !object || !hold) return false;
    for (const other of cast.actors.values()) if (other.carrying === object) other.carry(null);
    props.free(prop);
    object.visible = true;
    a.carry(object, hold);
    return true;
  };
  void gestureSet().then((set) => { if (set.credit) peopleCredits([set.credit]); });
  driving.boarding = (car) => cast.makeRoom(car);

  // ---------------------------------------------------------------- police heat (step 13.1)
  // Step 13.6: what it costs. Arrested, the police keep the pistol with every round and a tenth of the money, and the
  // heat is off. Killed, a twentieth goes on being patched up, and the police lose interest too.
  const forfeit = (part: number, why: string): number => {
    const loss = Math.floor(money.value * part);
    if (loss > 0) money.spend(loss, why);
    return loss;
  };
  health.onArrested = () => {
    heat.set(0);
    const loss = forfeit(0.1, 'arrested'), had = pistol.owned;
    pistol.putAway();
    pistol.owned = false;
    pistol.rounds = pistol.spare = 0;
    words.message('Patrol police', `${had ? 'Pistol and rounds kept as evidence. ' : ''}${loss > 0 ? `${loss} lari "for the paperwork". ` : ''}You are free to go.`, 9);
    keep();
    missions.fail('You were arrested.');
  };
  health.onKilled = () => {
    heat.set(0);
    const loss = forfeit(0.05, 'patched up');
    if (loss > 0) words.message('Clinic', `Stitches, a drip, no questions: ${loss} lari.`, 8);
    keep();
    missions.fail('You did not make it.');
  };
  const heat = new Heat();
  heat.on = params.get('police') !== '0';
  /** How far off an ordinary person makes out what the player is doing, metres; a shot is noticed from further. */
  const SEEN = 40, HEARD = 60;
  const watchers = new Map<Walker, Onlooker>();
  /** More who can see a spot, beside the people of the street: the patrols (step 13.2). */
  const patrolsSeeing: ((x: number, y: number, loud: boolean) => Onlooker[])[] = [];
  /** Can someone whose eyes are at (ex, ey, ez), game space, see a spot at chest height at (x, z)? */
  const inSight = (ex: number, ey: number, ez: number, x: number, y: number, z: number): boolean => {
    const dx = x - ex, dy = y + 1.2 - ey, dz = z - ez, far = Math.hypot(dx, dy, dz);
    if (far < 1.5) return true;
    const hit = physics.raycast(ex, ey, ez, dx / far, dy / far, dz / far, far, character.collider);
    // (A car the player is in or beside may be what the line meets first.)
    return hit === null || hit > far - 2.6;
  };
  heat.onlookers = (x, y, loud) => {
    const out: Onlooker[] = [], py = world.heightAt(x, -y);
    for (const w of population?.people?.walkers ?? []) {
      const ox = x - w.x, oy = y - w.y, d = Math.hypot(ox, oy);
      if (d > (loud ? HEARD : SEEN) || w.state === DOWN || w.state === FLOORED) continue;
      // What makes no noise is seen only by those turned toward it (a little more than half the circle), or right beside it.
      if (!loud && d > 3) {
        const off = Math.atan2(ox, oy) - w.heading;
        if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > 1.9) continue;
      }
      if (!inSight(w.x, w.z + w.lift + 1.55, -w.y, x, py, -y)) continue;
      let o = watchers.get(w);
      if (!o) watchers.set(w, (o = { key: w, patrol: false, gone: () => !w.alive || w.state === DOWN || w.state === FLOORED, dazed: () => w.state === HURT }));
      out.push(o);
    }
    for (const more of patrolsSeeing) out.push(...more(x, y, loud));
    return out;
  };
  // The police on foot (step 13.2).
  const police = population?.people && world.nav ? new Police(population.people, () => fighters, heat, world.nav, router, { say: (who, text, seconds) => void words.say(who, text, seconds) }) : null;
  if (police) {
    police.on = heat.on;
    police.sight = (ex, ey, ez, x, y, z) => inSight(ex, ez, -ey, x, z, -y);
    police.hidden = (x, y) => population!.outOfSight(x, y);
    police.pay = (amount) => { const a = Math.min(amount, money.value); if (a > 0) money.spend(a, 'police fine'); return a; };
    patrolsSeeing.push((x, y, loud) => police.seeing(x, y, world.heightAt(x, -y), loud));
    policeHeard = () => police.fired();
    // Patrol cars (step 13.3): the saloon in police paint, with somebody else at the wheel.
    police.streets = {
      car: (x, y, z, heading, pitch, unmarked) => {
        // (Unmarked, at level 5: the black four-by-four.)
        const cars = world.life.cars, body = unmarked ? cars.bodyNamed('g-class') ?? 2 : 0, shape = CAR_SHAPES[body];
        const ground = physics.raycast(x, z + 2, -y, 0, -1, 0, 5, undefined, true);
        const made = new Vehicle(physics, cars.makeLive(body, unmarked ? CAR_PAINTS.indexOf('black') : POLICE_PAINT, Math.floor(Math.random() * 900) + 7), shape, body, x, (ground === null ? z : z + 2 - ground) + 0.02, -y, heading, pitch);
        driving.adopt(made);
        return made;
      },
      put: (made, x, y, z, heading, speed) => {
        const ground = physics.raycast(x, z + 2, -y, 0, -1, 0, 5, made.collider, true);
        made.place(x, (ground === null ? z : z + 2 - ground) + 0.05, -y, heading);
        made.body.setLinvel({ x: Math.sin(heading) * speed, y: 0, z: -Math.cos(heading) * speed }, true);
      },
      scrap: (made) => driving.discard(made),
      ray: (x, y, z, dx, dy, dz, max, but) => physics.raycast(x, y, z, dx, dy, dz, max, but.collider),
      traffic: () => population?.traffic?.cars ?? [],
      ready: (x, y) => world.groundState(x, -y) === 'ready',
    };
    // Arrested (step 13.3): the picture goes dark, and the player is let go at the courtyard with the heat off.
    police.onArrest = () => { const c = storyPlace('courtyard'); health.arrest({ name: 'Courtyard', x: c.x, y: c.y, heading: c.heading }); };
  }
  /** Dots on the minimap for the officers. */
  const policeBlips: { x: number; y: number; colour: string }[] = [];
  /** The player has done this where they stand. */
  const crime = (kind: Crime, loud = false, act?: number): number => heat.commit(kind, character.position.x, -character.position.z, loud, act);
  // A punch on someone off the street; a fight with Rezo's men is their own business.
  // (A punch on an officer is counted where the officer feels it.)
  fists.onThrow = () => sound.play('punch-swing', { at: character.position });
  fists.onLanded = (walker, fighter) => {
    const who = walker ?? fighter;
    if (who) {
      const at = scenePoint(who.x, who.y, who.z);
      sound.play('punch-hit', { at });
      if (Math.random() < 0.4) sound.play('cry', { at });
    }
    if (!walker?.officer && !fighter?.officer && (walker || fighter?.fromStreet || fighter?.side === 'friend')) crime('punch');
  };
  // A car that is not the player's: taken from where it stood, or from its driver.
  driving.taken = (_car, jacked) => { crime(jacked ? 'carjack' : 'theft'); };
  if (population?.people) population.people.onRunDown = (_w, killed) => { crime(killed ? 'kill' : 'rundown', true); };
  /** A pistol held in the open is one thing for as long as it is out. */
  let pistolAct = 0, pistolLook = 0;
  const heatEl = $('heat');
  heatEl.replaceChildren(...Array.from({ length: LEVELS }, () => document.createElement('i')));
  let heatShown = '';
  /** Dots on the minimap for the people phoning the police. */
  const callBlips: { x: number; y: number; colour: string }[] = [];
  // About one person in four off the street hits back when punched (step 12.1): they become a fighter, in the same clothes.
  fists.fightsBack = (w) => {
    const people = population?.people;
    // An officer on a round turns on whoever punches them (step 13.2).
    if (w.officer) return police?.enlist(w) ?? null;
    if (!fighters || !people || w.id % 4 !== 1 || w.state === DOWN || w.state === FLOORED || w.state === BOARD || w.stop >= 0) return null;
    const p = character.position;
    const f = fighters.spawn('foe', w.x, w.y, Math.atan2(p.x - w.x, -p.z - w.y), dressFromLook(w.look), w.look);
    f.fromStreet = true;
    f.target = 'player';
    // The punches they have already taken count.
    f.health -= (w.punches % 3) * PLAYER_PUNCH;
    people.remove(w);
    return f;
  };
  /** The makers of named people (Nika, Gizha), on one "People:" entry of the credits line, whichever loads first. */
  const namedPeople: string[] = [];
  const peopleCredits = (more: string[]): void => {
    const el = $('credits'), before = namedPeople.length ? ` People: ${namedPeople.join('; ')}.` : '';
    namedPeople.push(...more.filter((c) => !namedPeople.includes(c)));
    el.textContent = (el.textContent ?? '').replace(before, '') + ` People: ${namedPeople.join('; ')}.`;
  };
  // The passers-by of the street (passersby.ts): one who fights keeps their own body.
  const passersby = new Map<string, Figure>();
  if (population) population.onPasserby = (id, figure) => {
    passersby.set(id, figure);
    fighters?.adopt(id, figure);
    if (figure.report.credit) peopleCredits([figure.report.credit]);
  };
  Fighters.create(scene, physics, world).then((made) => {
    fighters = made;
    for (const [id, figure] of passersby) made.adopt(id, figure);
    peopleCredits(made.credits);
    // Phase S: their punches land, and they reload.
    made.sim.onStruck = (_by, x, y, z) => sound.play('punch-hit', { at: scenePoint(x, y, z) });
    made.sim.onReload = (f) => sound.play('pistol-reload', { at: scenePoint(f.x, f.y, f.z) });
    made.sim.onPlayerPunched = (amount, fx, fy) => {
      const p = character.position, dx = p.x - fx, dz = p.z + fy, d = Math.hypot(dx, dz) || 1;
      health.struck(amount, 'punch', Math.random() < 0.5 ? 'hitHead' : 'hitChest', (dx / d) * 1.4, (dz / d) * 1.4);
    };
    made.sim.onBlow = (x, y) => population?.people?.alarm(x, y, 7, 18);
    // An officer struck by the player, with a fist, a bullet or a car: the police know it at once (step 13.2).
    made.sim.onHurt = (f, by, out) => { if (f.officer && by === 'player') heat.raise(out ? 'officerDown' : 'officer'); };
    // Step 12.2: their shots.
    made.sim.onPlayerShot = (amount, part, fx, fy) => {
      const p = character.position, dx = p.x - fx, dz = p.z + fy, d = Math.hypot(dx, dz) || 1;
      health.struck(amount, 'shot', part === 'head' ? 'hitHead' : 'hitChest', (dx / d) * 0.6, (dz / d) * 0.6);
    };
    const eye = new THREE.Vector3(), chest = new THREE.Vector3();
    /** Where on a target a fighter aims: the middle of the chest (game space). */
    const chestOf = (t: Fighter | 'player', out: THREE.Vector3): THREE.Vector3 => (t === 'player'
      ? out.set(character.position.x, character.position.y + 1.25, character.position.z)
      : out.set(t.x, t.z + 1.25, -t.y));
    made.sim.sees = (f, t) => {
      eye.set(f.x, f.z + 1.5, -f.y);
      const d = chestOf(t, chest).sub(eye), far = d.length();
      if (far < 0.5) return true;
      d.divideScalar(far);
      const hit = physics.raycast(eye.x, eye.y, eye.z, d.x, d.y, d.z, far, character.collider);
      return hit === null || hit > far - 0.4;
    };
    const muzzle = new THREE.Vector3();
    made.sim.onFire = (f, t, spread) => {
      made.muzzle(f, muzzle);
      const dir = chestOf(t, chest).sub(muzzle).normalize();
      const up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3().crossVectors(dir, up).normalize();
      up.crossVectors(right, dir);
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
      dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      // Whoever is nearest on the line is hit: the player, another fighter, or someone off the street.
      const flesh = (from: THREE.Vector3, direction: THREE.Vector3, reach: number): number | null => {
        let me: { distance: number; part: 'head' | 'torso' | 'arm' | 'leg' } | null = null;
        // (A friend's bullets pass the player by.)
        if (driving.stage === 'foot' && !health.out && f.side === 'foe') {
          const fig = character.visual instanceof Figure ? character.visual : null;
          fig?.object.updateMatrixWorld(true);
          me = fig ? bodyStrike(fig.rig.humanoid, 1, from, direction, reach) : null;
        }
        const other = made.bullet(from, direction, me ? me.distance : reach, f);
        const walker = population?.bullet(from, direction, other ? other.distance : me ? me.distance : reach) ?? null;
        if (walker !== null) return walker;
        if (other) { other.strike(); return other.distance; }
        if (me) { made.sim.playerShot(f, me.part); return me.distance; }
        return null;
      };
      // (Through the player's plain capsule: the body inside it is what a bullet strikes.)
      const shot = pistol.cast(muzzle, dir, character.collider, flesh);
      if (shot.hit && shot.normal) pistol.mark(shot.to, shot.normal, shot.hit.collider);
      if (shot.pane) pistol.mark(shot.pane.to, shot.pane.normal, shot.pane.collider);
      streaks.show(muzzle, shot.to);
      shotSound(muzzle, shot.to, shot.hit, shot.normal, shot.body, shot.glass);
      shotHeard(muzzle, shot.to, shot.hit);
    };
    if (population) population.fighters = () => made.sim.fighters;
    // Step 12.6: a moving car runs into them as into the player, the car the player drives as well.
    made.cars = (x, z) => population?.carUpon(x, z, true) ?? null;
    (window as unknown as { game: Record<string, unknown> }).game.fighters = made;
    Object.assign((window as unknown as { game: Record<string, unknown> }).game, { gizha: () => gizha(), lasha: () => lasha() });
    // Step 12.3: whoever rides with the player takes the same knocks in a crash.
    health.crashed = (amount) => { if (driving.car) made.jolt(driving.car, amount); };
    // Step 12.5: whoever sits at the wheel of the car the player gets into makes room.
    driving.boarding = (car) => { made.evict(car, 0); cast.makeRoom(car); };
    // ?test=fight: three of Rezo's men come at you from a little way ahead (the check for step 12.1); ?test=gunfight: two, armed, further off (12.2).
    // ?friend: Gizha is with you from the start (12.3); it goes with either.
    const test = params.get('test');
    // ?test=carfight: three of them sitting in a black four-by-four ahead (12.5).
    // ?test=brawl and ?test=shootout: three against three, you, Gizha and a second friend against three of them, with fists or pistols (12.6).
    if (test === 'fight' || test === 'gunfight' || test === 'carfight' || test === 'brawl' || test === 'shootout' || params.has('friend') || params.has('lasha')) {
      const begin = (): void => {
        if (!playing || world.groundState(character.position.x, character.position.z) !== 'ready') { window.setTimeout(begin, 500); return; }
        if (params.has('friend')) gizha();
        if (params.has('lasha')) lasha();
        if (test === 'fight') testFight(3); else if (test === 'gunfight') testFight(2, true); else if (test === 'carfight') testCar();
        else if (test === 'brawl' || test === 'shootout') testThrees(test === 'shootout');
      };
      begin();
    }
  }).catch((e) => console.warn('Nobody will fight back: the fighters could not be made ready.', e));
  const streaks = new Streaks(scene);
  /**
   * Puts `n` men in front of the player, coming at them: about ten metres off, or twenty when `armed`. They are Rezo's, or
   * of the group `?group=` names (step 16.2: police, rezo, security, builders, otar).
   */
  const testFight = (n: number, armed = false, group: Group = (params.get('group') ?? '') in GROUPS ? params.get('group') as Group : 'rezo'): void => {
    if (!fighters) return;
    const p = character.position, h = character.facing;
    for (let k = 0; k < n; k++) {
      const side = (k - (n - 1) / 2) * (armed ? 4 : 1.6), ahead = (armed ? 20 : 10) + (k % 2) * 1.5;
      const x = p.x + Math.sin(h) * ahead + Math.cos(h) * side, y = -p.z + Math.cos(h) * ahead - Math.sin(h) * side;
      fighters.spawn('foe', x, y, h + Math.PI, GROUPS[group].dress(k * 3 + 1), 0, armed).target = 'player';
    }
  };
  /**
   * Step 12.6: three against three. Gizha and a second friend (in a grey shirt, only for this check) come with the player,
   * and three of Rezo's men come at them from ahead, with fists, or with pistols when `armed` (the friends carry pistols too).
   */
  const testThrees = (armed = false): void => {
    if (!fighters) return;
    gizha();
    const p = character.position, h = character.facing;
    // (The second friend is Lasha, armed for this check.)
    if (!fighters.named('lasha')) {
      const second = fighters.spawn('friend', p.x - Math.sin(h) * 2.5 - Math.cos(h) * 1.6, -p.z - Math.cos(h) * 2.5 + Math.sin(h) * 1.6, h, LASHA, 0, true);
      second.follows = true;
    }
    testFight(3, armed);
  };
  /**
   * Step 12.5, until the missions bring such cars (Phase 15): Rezo's black four-by-four stands across the way `ahead` metres in
   * front of the player, with three of his men in it, the driver armed. They sit tight until the player comes within twelve
   * metres, a shot is heard, or the car or one of them is hurt; then they get out and fight.
   */
  const testCar = (ahead = 18): Vehicle | null => {
    if (!fighters) return null;
    const cars = world.life.cars, body = cars.bodyNamed('g-class') ?? 2, shape = CAR_SHAPES[body];
    const p = character.position, h = character.facing, x = p.x + Math.sin(h) * ahead, z = p.z - Math.cos(h) * ahead;
    // (The ground there, not a roof or a tree over it.)
    const ground = physics.raycast(x, world.heightAt(x, z) + 2, z, 0, -1, 0, 4, character.collider);
    const y = ground === null ? world.heightAt(x, z) : world.heightAt(x, z) + 2 - ground;
    const car = new Vehicle(physics, cars.makeLive(body, CAR_PAINTS.indexOf('black'), 7), shape, body, x, y + 0.02, z, h + Math.PI / 2);
    driving.adopt(car);
    car.abandoned = false;
    const seats: Seat[] = shape.rear === null ? [0, 1] : [0, 1, 2];
    seats.forEach((seat, k) => fighters!.seat(fighters!.spawn('foe', x, -z, h, tracksuit(k * 3 + 2), 0, seat === 0), car, seat));
    return car;
  };
  /** Gizha, a few steps behind the player (step 12.3): until the missions bring him (Phase 15), he comes with ?friend or game.gizha(). */
  const gizha = (): Fighter | null => {
    if (!fighters) return null;
    const there = fighters.named('gizha');
    if (there) return there;
    const p = character.position, h = character.facing;
    const f = fighters.spawn('friend', p.x - Math.sin(h) * 2.5, -p.z - Math.cos(h) * 2.5, h, GIZHA, 0, true);
    f.follows = true;
    return f;
  };
  /** Lasha, the clever friend, unarmed, on the player's left (the second follower): until the missions bring him, he comes with ?lasha or game.lasha(). */
  const lasha = (): Fighter | null => {
    if (!fighters) return null;
    const there = fighters.named('lasha');
    if (there) return there;
    const p = character.position, h = character.facing;
    const f = fighters.spawn('friend', p.x - Math.sin(h) * 2.5 - Math.cos(h) * 1.6, -p.z - Math.cos(h) * 2.5 + Math.sin(h) * 1.6, h, LASHA);
    f.follows = true;
    return f;
  };
  const money = new Money($('money'));
  money.onMoved = (amount) => sound.play(amount > 0 ? 'money-in' : 'money-out');
  const inspector = new Inspector(`/world/${districtId}/${manifest.buildings}`, physics);
  const pickEl = $('pick');
  let pickTimer = 0;
  /** Says which building the dot in the middle of the screen is on, and puts the same words on the clipboard. */
  const identify = async (): Promise<void> => {
    const p = character.position;
    const sighting = await inspector.look(camera, p, character.collider, world.streets.nearest(p.x, -p.z)?.nameEn ?? '');
    const rows = sighting.lines.map((line) => Object.assign(document.createElement('div'), { textContent: line }));
    rows[0].className = 'title';
    const status = Object.assign(document.createElement('div'), { className: 'copied', textContent: '' });
    rows.push(status);
    // The words show at once; copying can be refused or slow, so it is not waited for.
    navigator.clipboard.writeText(sighting.note).then(
      () => (status.textContent = 'Copied — paste it into your note.'),
      () => (status.textContent = 'Could not copy; select the text above.'),
    );
    pickEl.replaceChildren(...rows);
    pickEl.hidden = false;
    clearTimeout(pickTimer);
    pickTimer = window.setTimeout(() => (pickEl.hidden = true), 12000);
  };
  if (player.problem) {
    pickEl.replaceChildren(Object.assign(document.createElement('div'), { textContent: player.problem }));
    pickEl.hidden = false;
    pickTimer = window.setTimeout(() => (pickEl.hidden = true), 20000);
  }
  if (params.has('speed')) character.speedScale = Math.min(20, Math.max(0.2, Number(params.get('speed')) || 1));

  const place = (x: number, y: number, headingDeg: number): void => {
    const h = (headingDeg * Math.PI) / 180;
    // At the wheel, the car comes too.
    if (driving.stage === 'driving') driving.place(x, world.heightAt(x, -y) + 1, -y, h);
    else if (driving.stage === 'foot') character.teleport(x, world.heightAt(x, -y) + 1.2, -y, h);
    else return;
    follow.heading = h;
  };
  // ?x=…&y=… (map metres) starts somewhere else.
  if (params.has('x') && params.has('y')) place(Number(params.get('x')), Number(params.get('y')), Number(params.get('h') ?? 0));
  else place(manifest.spawn.x, manifest.spawn.y, manifest.spawn.heading);

  health.restart = (v) => {
    place(v.x, v.y, v.heading);
    // Gizha comes round where you do.
    fighters?.bring(v.x, v.y, (v.heading * Math.PI) / 180);
  };

  // ---------------------------------------------------------------- saving (step 10.2)
  const toastEl = $('toast');
  let toastTimer = 0;
  /** A short line in the middle of the screen, e.g. "Game saved". */
  const toast = (text: string, seconds = 2.5): void => {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toastEl.hidden = true), seconds * 1000);
  };
  const spawn = { ...manifest.spawn, name: manifest.places[0]?.name ?? 'start' };
  /** The game as it stands; written to the browser whenever something in it changes. */
  let progress: SaveData = newGame(spawn, atmosphere.hours);
  let playing = false;
  let written = '';
  /** A mission the save was in the middle of: gone on with once the streets are there (step 15.1). */
  let resume: SavedMission | null = null;
  /** Copies what the player has now into `progress` and writes it if anything changed. */
  const keep = (): void => {
    if (!playing) return;
    progress.money = money.value;
    progress.debt = money.debt;
    progress.weapon = { has: pistol.owned, rounds: pistol.rounds, spare: pistol.spare };
    progress.hours = Math.round(atmosphere.hours * 100) / 100;
    const now = JSON.stringify({ ...progress, savedAt: '' });
    if (now === written) return;
    written = now;
    writeSave(progress);
  };
  /** Saves with this as the place to continue from: the bench, or where a mission ended. */
  const saveAt = (at: SaveData['at']): void => {
    progress.at = at;
    keep();
    toast('Game saved');
  };
  money.onChange = keep;
  /** Starts play from saved data (or a new game). */
  // (Made further down, once there are missions: job offers and calls, step 15.6.)
  let phone: Phone | null = null;
  const begin = (d: SaveData): void => {
    progress = d;
    phone?.reset();
    money.restore(d.money, d.debt);
    pistol.owned = d.weapon.has;
    pistol.rounds = d.weapon.rounds;
    pistol.spare = d.weapon.spare;
    if (!params.has('t')) atmosphere.setTime(d.hours);
    if (!params.has('x')) place(d.at.x, d.at.y, d.at.heading);
    resume = d.mission ?? null;
    playing = true;
    written = '';
    keep();
    startEl.hidden = true;
  };
  const startEl = $('start');
  /** The start screen: continue the saved game, if there is one, or begin again. */
  const offerStart = (): void => {
    const saved = readSave();
    const cont = $<HTMLButtonElement>('start-continue');
    cont.hidden = !saved;
    if (saved) {
      const when = new Date(saved.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      $('start-saved').textContent = `${saved.at.name} · ${saved.money.toLocaleString('en-US')} ₾ · saved ${when}`;
      cont.onclick = () => { sound.play('click'); begin(saved); };
    }
    $('start-saved').hidden = !saved;
    $<HTMLButtonElement>('start-new').onclick = () => {
      // Beginning again over a saved game needs a second press.
      const b = $<HTMLButtonElement>('start-new');
      sound.play('click');
      if (saved && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Start over? Press again'; return; }
      clearSave();
      begin(freshGame(newGame(spawn, params.has('t') ? atmosphere.hours : 15)));
    };
    startEl.hidden = false;
    (saved ? cont : $('start-new')).focus();
  };
  // ?start=new or ?start=continue skips the start screen (for checks).
  // The key help opens by itself the first time, for a new game.
  const freshGame = (d: SaveData): SaveData => { $('help').hidden = false; return d; };
  const startParam = params.get('start');
  if (startParam === 'new') { clearSave(); begin(newGame(spawn, atmosphere.hours)); }
  else if (startParam === 'continue') begin(readSave() ?? newGame(spawn, atmosphere.hours));
  else offerStart();
  // The time of day and the rounds change without a payment: looked at every two seconds.
  window.setInterval(keep, 2000);

  // ?test=money: a marker near the start pays 100 ₾, then the line leads to Vano (the check for Phase 10).
  if (params.get('test') === 'money') {
    const vano = storyPlace('vano');
    const s = manifest.spawn, h = (s.heading * Math.PI) / 180;
    const test = markers.add({ x: s.x + Math.sin(h) * 25, y: s.y + Math.cos(h) * 25, colour: '#5ad16a', letter: '₾',
      onReach: () => {
        money.pay(100, 'test marker');
        markers.remove(test);
        void words.talk([{ speaker: 'Stranger', text: 'This is yours. Somebody owed somebody, and now it is you.' }, { speaker: 'Sandro', text: 'Who are you?' }, { speaker: 'Stranger', text: 'Nobody. Go and see Vano before you spend it.' }]);
        window.setTimeout(() => words.message('Vano', 'Rounds in the boot, 50 a magazine. End of Dariali Lane, by the park. Cash only.'), 6500);
        words.objective('Go to Vano at the end of Dariali Lane');
        const boot = markers.list.find((m) => m.letter === 'V') ?? markers.add({ x: vano.x, y: vano.y, colour: '#f2c14e', letter: 'V' });
        boot.reach = 3;
        boot.onReach = () => { markers.lead(null); words.objective(null); };
        markers.lead(boot);
      } });
    markers.lead(test);
    words.objective('Walk into the green light');
  }

  // ---------------------------------------------------------------- things to do with E
  const actions = new Actions();
  const bench = storyPlace('courtyard');
  /** Gizha, when he is with the player and standing (step 12.4): within this many metres. */
  const friendNear = (reach: number): Fighter | null => {
    const f = fighters?.named('gizha') ?? fighters?.sim.fighters.find((o) => o.follows), p = character.position;
    return f && f.state !== FIGHTER_OUT && !f.riding && Math.hypot(f.x - p.x, f.y + p.z) < reach ? f : null;
  };
  // Resting on the bench brings health back in full, Gizha's too if he is there (step 12.4), and saves.
  actions.add({ x: bench.x, y: bench.y, reach: 2.5, label: 'rest and save', act: () => {
    health.heal(FULL_HEALTH);
    const f = friendNear(15);
    if (f) f.health = FIGHTER_FULL;
    saveAt({ x: bench.x, y: bench.y, heading: bench.heading, name: 'Courtyard' });
  } });
  markers.add({ x: bench.x, y: bench.y, colour: '#5ad16a', letter: 'H', low: true });

  // ---------------------------------------------------------------- the dogs and the player (step 14.5)
  const strays = population?.strays ?? null;
  // Bombora sleeps in the courtyard's parking space and follows the player round the yard.
  const bombora = strays?.addHome('Bombora', BOMBORA.x, BOMBORA.y, world.heightAt(BOMBORA.x, -BOMBORA.y), (BOMBORA.heading * Math.PI) / 180, BOMBORA.yard, BOMBORA.looks) ?? null;
  const pickLine = (lines: string[]): string => lines[Math.floor(Math.random() * lines.length)];
  const STROKED = ['It leans into your hand.', 'The tail goes, slowly.', 'It checks your pocket for food. Nothing. It forgives you.', 'It shuts its eyes and lets you.', 'It sighs, as if you are the hundredth today.'];
  const STROKED_BOMBORA = ['Bombora sighs and leans on your leg.', 'Bombora rolls half over. Only half.', 'Bombora sniffs you for news of the yard.', 'Bombora thumps the tarmac with the tail twice. That is a lot, for Bombora.'];
  /** The dog E would stroke now: the nearest one within reach of a player on foot (set each frame). */
  let strokable: Stray | null = null;
  const strokeAction = actions.add({ x: 0, y: 0, reach: 2.4, label: 'stroke the dog', when: () => strokable !== null, act: () => {
    if (!strokable || !strays) return;
    strays.stroke(strokable);
    toast(strokable === bombora ? pickLine(STROKED_BOMBORA) : pickLine(STROKED), 3);
  } });
  /** The dog nearest the player that will take food from them, within `reach` metres. */
  const hungryDog = (reach: number): Stray | null => (strays ? strays.near(character.position.x, -character.position.z, reach) : null);

  // ---------------------------------------------------------------- places to spend (step 10.6)
  const shop = new Shop($('shop'), money);
  shop.onRefused = () => sound.play('refuse');
  // Food kiosks on Chavchavadze (step 12.4): 5 ₾ for 40 health, and as much again for Gizha when he is with you.
  const kiosks = new Kiosks(scene, physics, world);
  for (const k of KIOSKS) {
    const at = counter(k);
    markers.add({ x: at.x, y: at.y, colour: '#ff8a3d', letter: 'F', low: true, flat: true });
    const open = (): void => shop.open(`${k.food} kiosk`, [
      { label: `${k.food} (+${FOOD} health)`, price: FOOD_PRICE, blocked: () => (health.value >= FULL_HEALTH ? 'You are not hungry.' : null), buy: () => {
        health.heal(FOOD);
        return `You eat it standing up. Health ${Math.ceil(health.value)}.`;
      } },
      { label: `${k.food} for Gizha (+${FOOD} his health)`, price: FOOD_PRICE, blocked: () => {
        const f = friendNear(10);
        return !f ? 'Gizha is not here.' : f.health >= FIGHTER_FULL ? 'Gizha: "Later. Maybe two."' : null;
      }, buy: () => {
        const f = friendNear(10)!;
        f.health = Math.min(FIGHTER_FULL, f.health + FOOD);
        return 'Gizha eats it in three bites and looks at yours.';
      } },
      // Step 14.5: a dog fed follows the player for a few minutes.
      { label: 'Something for a dog', price: DOG_FOOD_PRICE, blocked: () => {
        const d = hungryDog(10);
        return !d ? 'There is no dog about to give it to.' : d.state === FOLLOW && (d.fed > 0 || d === bombora) ? 'That one is already following you.' : null;
      }, buy: () => {
        const d = hungryDog(10)!;
        strays!.feed(d);
        return d === bombora ? 'Bombora eats it without chewing and comes along, wherever this is going.' : 'Gone in one bite. The dog has decided you are its person. For now.';
      } },
    ], 'Hot, and only a little yesterday\'s.');
    actions.add({ x: at.x, y: at.y, reach: 2.2, label: `buy ${k.food.toLowerCase()}`, act: open });
  }
  /** Where the player stood when a list was opened: walking off closes it. */
  const shopAt = new THREE.Vector3();
  // Tako's garage: drive a car onto the mark. Repair mends what knocks and bullets did (step 11.4), takes the bullet holes out and sets it upright.
  const tako = storyPlace('tako');
  // (It opens with mission 4, "Poti Special": until then there is no mark and nothing to do there. Step 15.7.)
  let takoMarker: ReturnType<typeof markers.add> | null = null;
  /** The car being driven, if its paint can be changed (a car of the street, not a bus). */
  const paintable = (): CarParts | null => {
    const parts = driving.stage === 'driving' ? driving.car?.parts : null;
    return parts && world.life.cars.paintable(parts as CarParts) ? (parts as CarParts) : null;
  };
  const noCar = (): string | null => (driving.stage === 'driving' ? null : 'Drive a car onto the mark first.');
  const openTako = (): void => shop.open("Tako's garage", [
    { label: 'Repair', price: 150, blocked: () => noCar() ?? (driving.car!.condition >= 1 && !driving.car!.flat.includes(true) ? 'Tako: "There is nothing wrong with it. Yet."' : null), buy: () => {
      const car = driving.car!, o = car.object.position;
      car.repair();
      pistol.dropMarks(car.body.handle);
      driving.place(o.x, world.heightAt(o.x, o.z) + 0.6, o.z, car.heading);
      return 'Repaired. "It drives like new. Well. Like it did."';
    } },
    { label: 'Respray', price: 300, blocked: () => noCar() ?? (paintable() ? null : 'That one cannot be resprayed here.'), buy: () => {
      const parts = paintable()!, was = world.life.cars.paintOf(parts);
      let next = Math.floor(Math.random() * (CAR_PAINTS.length - 1));
      if (next >= was) next++;
      world.life.cars.repaint(parts, next);
      // A patrol car resprayed is a patrol car no more.
      driving.car!.beacons = false;
      pistol.dropMarks(driving.car!.body.handle);
      // A car of another colour is not the one they are looking for (step 13.5): levels 1 and 2 are gone, unless they watched it done.
      if (heat.level >= 1 && heat.level <= 2) {
        if (police?.seen) return `Resprayed ${CAR_PAINTS[next]}. "They are standing right there. That will not fool anyone."`;
        heat.set(0);
        return `Resprayed ${CAR_PAINTS[next]}. "Nobody is looking for a ${CAR_PAINTS[next]} one."`;
      }
      if (heat.level >= 3) return `Resprayed ${CAR_PAINTS[next]}. "Paint will not help you with that lot."`;
      return `Resprayed ${CAR_PAINTS[next]}.`;
    } },
  ], driving.stage === 'driving' ? 'Tako looks at the car, then at you.' : 'Tako: "Bring me a car, not your feet."');
  actions.add({ x: tako.x, y: tako.y, reach: 7, inCar: true, label: "Tako's garage", when: () => !missions.locked('tako') && missions.state === 'idle', act: openTako });
  // Vano sells rounds from the boot of his car.
  const vano = storyPlace('vano');
  markers.add({ x: vano.x, y: vano.y, colour: '#e0a84f', letter: 'V', low: true });
  const openVano = (): void => shop.open("Vano's car boot", [
    // After an arrest (step 13.6): another pistol, free and empty.
    ...(pistol.owned ? [] : [{ label: 'A pistol (empty)', price: 0, blocked: () => (pistol.owned ? 'You have one.' : null), buy: () => { pistol.owned = true; keep(); return 'Vano: "They took it? Here. Same model, fewer memories. Rounds you pay for."'; } }]),
    { label: `A magazine (${MAGAZINE} rounds)`, price: 50, buy: () => { pistol.spare += MAGAZINE; return `You carry ${pistol.spare} rounds.`; } },
    { label: `Five magazines (${5 * MAGAZINE} rounds)`, price: 225, buy: () => { pistol.spare += 5 * MAGAZINE; return `You carry ${pistol.spare} rounds. Vano: "Hobbies are important."`; } },
  ], 'Vano: "Cash. No receipts."');
  actions.add({ x: vano.x, y: vano.y, reach: 3.5, inCar: true, label: "Vano's boot", act: openVano });

  // ---------------------------------------------------------------- missions (step 15.1)
  /** The car the last checkpoint was reached in, while it still stands somewhere. */
  let checkpointCar: Vehicle | null = null;
  const spotOf = (at: Where): { x: number; y: number } => (typeof at === 'string' ? storyPlace(at) : at);
  /** A real car as a checkpoint remembers it. */
  const carSnap = (car: Vehicle, id?: string): CarSnap => {
    const o = car.object.position;
    return { id, body: car.kind, ...world.life.cars.lookOf(car.parts as CarParts), x: o.x, y: -o.z, z: o.y, heading: car.heading, condition: car.condition, flat: [...car.flat] };
  };
  /** Makes a car's wear and tyres as a checkpoint has them. */
  const wearAs = (car: Vehicle, condition: number, flat: boolean[]): void => {
    car.repair();
    flat.forEach((f, i) => { if (f) car.deflate(i); });
    car.condition = condition;
    pistol.dropMarks(car.body.handle);
  };
  /** Step 15.2: the cars a mission brings. Each is made once the ground where it waits is loaded. */
  const missionCars = new Map<string, { spec: CarSpec; as: CarSnap | null; car: Vehicle | null; wipers: Wipers | null }>();
  /** A mission's car the player is to be sat in as soon as it is made (see `restore`). */
  let seatWaits: string | null = null;
  /**
   * Makes room for a car that is put down at a spot (map metres, heading in radians): a parked car standing in that
   * space is seen no more. A checkpoint remembers where a car stood, not which parked cars were gone by then, and after
   * the page is loaded again they are all back: without this a car put back as a checkpoint has it could stand inside
   * the one whose place it took, or one the player had shoved aside.
   */
  const SPACES: { x: number; y: number; heading: number; body: number }[] = [];
  const clearSpace = (x: number, y: number, heading: number, body: number): void => {
    // (The parked cars come with their ground: where that is still loading, it is looked at again when it is there.)
    if (world.groundState(x, -y) !== 'ready') { SPACES.push({ x, y, heading, body }); return; }
    const a = CAR_SHAPES[body], sin = Math.sin(heading), cos = Math.cos(heading);
    for (let i = 0; i < 4; i++) {
      const parked = world.life.cars.nearest(x, -y, 6);
      if (!parked) return;
      const b = CAR_SHAPES[parked.body], dx = parked.x - x, dy = parked.y - y, turn = parked.heading - heading;
      const along = Math.abs(Math.cos(turn)) * b.halfLength + Math.abs(Math.sin(turn)) * b.halfWidth, across = Math.abs(Math.sin(turn)) * b.halfLength + Math.abs(Math.cos(turn)) * b.halfWidth;
      if (Math.abs(dx * sin + dy * cos) >= a.halfLength + along - 0.05 || Math.abs(dx * cos - dy * sin) >= a.halfWidth + across - 0.05) return;
      world.life.takeCar(parked);
    }
  };
  const makeMissionCar = (m: { spec: CarSpec; as: CarSnap | null; car: Vehicle | null; wipers: Wipers | null }): void => {
    const s = m.spec, at = m.as ?? { ...spotOf(s.at), heading: (s.heading * Math.PI) / 180 };
    if (world.groundState(at.x, -at.y) !== 'ready') return;
    // In a row of parked cars it stands exactly where one of them stood (which is gone for the whole mission, also
    // when the car itself is put somewhere else, as a later checkpoint has it).
    if (s.swap) {
      const first = spotOf(s.at), parked = world.groundState(first.x, -first.y) === 'ready' ? world.life.cars.nearest(first.x, -first.y, 4) : null;
      if (parked) {
        world.life.takeCar(parked);
        if (!m.as) { at.x = parked.x; at.y = parked.y; at.heading = parked.heading; }
      }
    }
    const cars = world.life.cars, body = typeof s.model === 'number' ? s.model : cars.bodyNamed(s.model) ?? 0;
    clearSpace(at.x, at.y, at.heading, body);
    // (The ground there, not a roof or a tree over it.)
    const top = world.heightAt(at.x, -at.y) + 2, ground = physics.raycast(at.x, top, -at.y, 0, -1, 0, 5, character.collider, true);
    const car = new Vehicle(physics, cars.makeLive(body, Math.max(0, CAR_PAINTS.indexOf(s.paint ?? 'white')), 300 + missionCars.size * 37), CAR_SHAPES[body], body, at.x, (ground === null ? top - 2 : top - ground) + 0.03, -at.y, at.heading);
    driving.adopt(car);
    // (The mission's to take: getting into it is no theft, and it is not cleared away.)
    car.story = car.owned = true;
    car.abandoned = false;
    Object.assign(car.faults, { pull: 0, brakes: 1, wipers: false, miles: false }, s.faults);
    wearAs(car, m.as?.condition ?? s.condition ?? 1, m.as?.flat ?? []);
    if (car.faults.wipers) m.wipers = new Wipers(car);
    m.car = car;
  };
  /** Step 15.3: the people a mission has taken, and where each is to be put once they (and their car) are there. */
  const missionPeople = new Map<string, { spec: PersonSpec; as: PersonSnap | null; put: boolean }>();
  const personSnap = (who: string): PersonSnap | null => {
    const a = cast.actors.get(who), r = a?.riding;
    if (!a) return null;
    // In one of the mission's cars, or on the way to its door (the player was quicker to the wheel): in it, for the checkpoint.
    const seated = r && r.stage !== 'out' ? r : a.boarding;
    const car = seated ? [...missionCars].find(([, m]) => m.car === seated.car)?.[0] : undefined;
    return { x: a.x, y: a.y, heading: a.facing, car, seat: car ? seated!.seat : undefined };
  };
  /** Puts one of them where the mission's file or a checkpoint says; false while they or their car are not there yet. */
  const putPerson = (who: string, m: { spec: PersonSpec; as: PersonSnap | null }): boolean => {
    const a = cast.actors.get(who), s = m.spec, as = m.as;
    if (!a) return false;
    const inCar = as ? as.car : s.car;
    if (inCar) {
      const car = missionCars.get(inCar)?.car;
      if (!car) return false;
      a.board(car, (as ? as.seat : s.seat) ?? 0, true);
    } else if (as) a.place(as.x, as.y, as.heading);
    else if (s.at) { const at = spotOf(s.at); a.place(at.x, at.y, ((s.heading ?? 0) * Math.PI) / 180); }
    a.face(null);
    return true;
  };
  // Scenes (step 15.5): the bars and the camera, and the player as one of the people in them.
  const scenes = new Scenes(document.body);
  const hero = new Hero(character, (x, y, heading) => { character.teleport(x, world.heightAt(x, -y) + 0.05, -y, heading); });
  if (character.visual instanceof Figure) void Gesturer.for(character.visual).then((g) => { hero.gesturer = g; });
  hero.others = () => cast.afoot;
  scenes.where = (who) => {
    if (who === 'player') return { x: character.position.x, y: -character.position.z, z: character.position.y, facing: character.facing };
    if (typeof who !== 'string') return { x: who.x, y: who.y, z: world.heightAt(who.x, -who.y), facing: 0 };
    // (One of the mission's cars may be looked at too.)
    const car = missionCars.get(who)?.car;
    if (car) return { x: car.object.position.x, y: -car.object.position.z, z: car.object.position.y - 0.5, facing: car.heading };
    const a = cast.actors.get(who);
    if (a) return { x: a.x, y: a.y, z: a.z, facing: a.facing };
    // (Or one of its props: the van.)
    const o = props.get(who);
    return o ? { x: o.position.x, y: -o.position.z, z: o.position.y, facing: -o.rotation.y } : null;
  };
  scenes.onSkip = () => words.hush();
  scenes.onEnd = () => { hero.release(); follow.heading = character.facing; };
  /** Step 15.8: the men a mission has sent at the player, and the friends it has brought (true once they are there). */
  const missionFoes: Fighter[] = [];
  const missionFriends = new Map<string, boolean>();
  const bringFriend = (who: string): boolean => {
    if (!fighters) return false;
    // (Made anew: whole, on his feet, and beside the player.)
    const there = fighters.named(who);
    if (there) fighters.remove(there);
    return (who === 'lasha' ? lasha() : gizha()) !== null;
  };
  /** The mission's cars that come later, by id; and the earbuds' sound when one is heard. */
  const laterCars = new Map<string, CarSpec>();
  let leaking: { stop(seconds?: number): void } | null = null;
  const stage: Stage = {
    words, markers, money, actions, scenes, hero,
    fail: (why) => missions.fail(why),
    owe: (debt, why) => { money.owe(debt, why); keep(); },
    heat: { level: () => heat.level, set: (level) => heat.set(level) },
    fights: {
      friend: (who) => { missionFriends.set(who, bringFriend(who)); },
      down: (who) => fighters?.named(who)?.state === FIGHTER_OUT,
      foes: (count, from, armed, group = 'rezo') => {
        if (!fighters || world.groundState(from.x, -from.y) !== 'ready') return false;
        // In a line across the way to the player, facing them.
        const p = character.position, h = Math.atan2(p.x - from.x, -p.z - from.y);
        for (let k = 0; k < count; k++) {
          const side = (k - (count - 1) / 2) * (armed ? 3 : 1.6);
          const f = fighters.spawn('foe', from.x + Math.cos(h) * side, from.y - Math.sin(h) * side, h, GROUPS[group].dress(k * 3 + 1), 0, armed);
          f.target = 'player';
          missionFoes.push(f);
        }
        return true;
      },
      standing: () => missionFoes.filter((f) => f.state !== FIGHTER_OUT).length,
      clear: () => {
        for (const f of missionFoes) fighters?.remove(f);
        missionFoes.length = 0;
      },
      over: () => { missionFoes.length = 0; missionFriends.clear(); },
    },
    answer: (id, n) => { (progress.choices ??= {})[id] = n; },
    answered: (id) => progress.choices?.[id],
    people: {
      put: (spec, as) => {
        cast.take(spec.who);
        const m = { spec, as: as ?? null, put: false };
        missionPeople.set(spec.who, m);
        m.put = putPerson(spec.who, m);
      },
      get: (who) => (missionPeople.get(who)?.put ? cast.actors.get(who) ?? null : null),
      clear: () => { cast.release(); missionPeople.clear(); },
    },
    props: {
      put: (spec) => {
        const at = spec.at === undefined ? { x: 0, y: 0 } : spotOf(spec.at);
        const object = props.put(spec.id, spec.kind, at.x, at.y, ((spec.heading ?? 0) * Math.PI) / 180);
        for (const a of cast.actors.values()) if (a.carrying === object) a.carry(null);
        carries.delete(spec.id);
        if (spec.by) { props.hide(spec.id); carries.set(spec.id, spec.by); }
      },
      carry: (who, prop) => { carries.delete(prop); return takeUp(who, prop); },
      set: (prop, at, up = 0, heading = 0) => {
        const object = props.get(prop);
        if (!object) return;
        carries.delete(prop);
        for (const a of cast.actors.values()) if (a.carrying === object) a.carry(null);
        if (at) props.move(prop, at.x, at.y, (heading * Math.PI) / 180, up); else props.hide(prop);
      },
      sit: (who, prop) => {
        const a = cast.actors.get(who), object = props.get(prop);
        if (!a || !object || !object.visible) return false;
        a.sit(object, 0, 0.47);
        a.face(null);
        return true;
      },
      clear: () => {
        carries.clear();
        for (const a of cast.actors.values()) a.carry(null);
        props.clear();
      },
    },
    leak: (voice, volume, once) => { leaking?.stop(); leaking = voice ? sound.leak(voice, volume, once) : null; },
    gate: (_id, open) => { yardGate.held = open; return open === null || yardGate.open === open; },
    spot: spotOf,
    driven: () => (driving.stage === 'driving' ? driving.car : null),
    cars: {
      put: (spec, as) => {
        let m = missionCars.get(spec.id);
        if (!m) missionCars.set(spec.id, (m = { spec, as: null, car: null, wipers: null }));
        m.as = as ?? null;
        const car = m.car;
        if (!car) { makeMissionCar(m); return; }
        // Already there: back to where the checkpoint has it, or to where it waited at the start.
        const at = as ?? { ...spotOf(spec.at), z: world.heightAt(spotOf(spec.at).x, -spotOf(spec.at).y), heading: (spec.heading * Math.PI) / 180 };
        wearAs(car, as?.condition ?? spec.condition ?? 1, as?.flat ?? []);
        if (driving.car === car) driving.bail();
        car.setMoving(true);
        clearSpace(at.x, at.y, at.heading, car.kind);
        car.place(at.x, at.z + 0.08, -at.y, at.heading);
      },
      list: (specs) => { laterCars.clear(); for (const c of specs) if (c.later) laterCars.set(c.id, c); },
      bring: (id) => { const spec = laterCars.get(id); if (spec && !missionCars.has(id)) stage.cars.put(spec); },
      move: (id, at, heading) => {
        const car = missionCars.get(id)?.car, h = (heading * Math.PI) / 180;
        if (!car || driving.car === car) return;
        clearSpace(at.x, at.y, h, car.kind);
        car.place(at.x, world.heightAt(at.x, -at.y) + 0.08, -at.y, h);
        for (const a of cast.actors.values()) if (a.riding?.car === car) a.driveOn();
      },
      get: (id) => missionCars.get(id)?.car ?? null,
      spot: (id) => {
        const m = missionCars.get(id);
        if (!m) throw new Error(`This mission has no car "${id}"`);
        return m.car ? { x: m.car.object.position.x, y: -m.car.object.position.z } : m.as ?? spotOf(m.spec.at);
      },
      clear: () => {
        seatWaits = null;
        for (const m of missionCars.values()) {
          m.wipers?.remove();
          if (m.car) { m.car.story = false; Object.assign(m.car.faults, { pull: 0, brakes: 1, wipers: false, miles: false }); }
        }
        missionCars.clear();
      },
    },
    player: () => ({ x: character.position.x, y: -character.position.z, driving: driving.stage === 'driving' }),
    snapshot: (): Snapshot => {
      const p = character.position, car = driving.stage === 'driving' ? driving.car : null;
      checkpointCar = car;
      const made = [...missionCars].filter(([, m]) => m.car), mine = made.find(([, m]) => m.car === car)?.[0];
      return {
        money: money.value, debt: money.debt,
        weapon: { has: pistol.owned, rounds: pistol.rounds, spare: pistol.spare },
        health: health.value, hours: atmosphere.hours,
        at: { x: p.x, y: -p.z, z: p.y, heading: car ? car.heading : character.facing },
        car: car ? carSnap(car, mine) : null,
        cars: Object.fromEntries(made.map(([id, m]) => [id, carSnap(m.car!, id)])),
        people: Object.fromEntries([...missionPeople.keys()].flatMap((who) => { const s = personSnap(who); return s ? [[who, s]] : []; })),
      };
    },
    restore: (s) => {
      heat.set(0);
      money.restore(s.money, s.debt);
      pistol.putAway();
      pistol.owned = s.weapon.has;
      pistol.rounds = s.weapon.rounds;
      pistol.spare = s.weapon.spare;
      health.value = s.health;
      atmosphere.setTime(s.hours);
      const c = s.car;
      seatWaits = null;
      if (c?.id && missionCars.has(c.id) && !missionCars.get(c.id)!.car) {
        // At the wheel of one of the mission's cars that is not made yet (a game just loaded, its ground still to come):
        // the player waits where it will stand, and is sat in it when it is there (step 15.9).
        driving.bail();
        character.teleport(c.x, c.z + 0.3, -c.y, c.heading);
        seatWaits = c.id;
      } else if (c) {
        // One of the mission's cars (already put back as it was); or the same car if it still stands somewhere; else one made like it.
        let car = c.id ? missionCars.get(c.id)?.car ?? null : checkpointCar && (driving.car === checkpointCar || driving.left.includes(checkpointCar)) ? checkpointCar : null;
        if (!car) {
          car = new Vehicle(physics, world.life.cars.makeLive(c.body, c.paint, c.plate), CAR_SHAPES[c.body], c.body, c.x, c.z + 0.05, -c.y, c.heading);
          driving.adopt(car);
          checkpointCar = car;
        }
        wearAs(car, c.condition, c.flat);
        clearSpace(c.x, c.y, c.heading, c.body);
        driving.board(car);
        driving.place(c.x, c.z + 0.05, -c.y, c.heading);
      } else {
        driving.bail();
        character.teleport(s.at.x, s.at.z + 0.1, -s.at.y, s.at.heading);
      }
      follow.heading = s.at.heading;
      keep();
    },
    passed: () => progress.missions,
    record: (id, title) => {
      if (!progress.missions.includes(id)) progress.missions.push(id);
      const p = character.position;
      saveAt({ x: Math.round(p.x), y: Math.round(-p.z), heading: Math.round((character.facing * 180) / Math.PI), name: `After "${title}"` });
    },
    hold: (m) => { progress.mission = m; keep(); },
    toast: (text) => toast(text),
  };
  const missions = new Missions(stage);
  /** Step 15.9: the story's limit on the heat, in force only when HEAT_RULE says so or with ?test=cap. */
  const heatRule = HEAT_RULE.on || params.get('test') === 'cap';
  // The phone between missions: jobs on offer (a message, and a lettered marker to walk into) and calls. ?test=offers offers the check missions too.
  phone = new Phone({
    words, markers, missions, spot: spotOf,
    player: () => ({ x: character.position.x, y: -character.position.z, driving: driving.stage !== 'foot' }),
    passed: () => progress.missions,
    memory: () => ({ offered: (progress.offered ??= []), calls: (progress.calls ??= []) }),
    quiet: () => playing && !scenes.active && !shop.isOpen && !health.out && !words.choosing && heat.level === 0,
  }, params.get('test') === 'offers');
  // ?mission=poti starts a mission directly; otherwise a mission the save was in the middle of goes on from its checkpoint.
  {
    // A game in which nothing is passed yet opens with mission 1 (not with ?story=0, nor in a check: ?test=…, ?x=…).
    let wanted = params.get('mission'), put = false;
    const go = (): void => {
      if (!playing) { window.setTimeout(go, 500); return; }
      if (!wanted && !resume && progress.missions.length === 0 && params.get('story') !== '0' && !params.has('test') && !params.has('x')) wanted = FIRST_MISSION;
      // A mission that begins somewhere: the player is put there, and it starts once that ground has loaded.
      const from = wanted ? MISSIONS[wanted]?.begin : undefined;
      if (from && !put) {
        put = true;
        place(from.at.x, from.at.y, from.heading);
        if (from.hours !== undefined && !params.has('t')) atmosphere.setTime(from.hours);
      }
      if (world.groundState(character.position.x, character.position.z) !== 'ready') { window.setTimeout(go, 500); return; }
      if (wanted) { if (!missions.start(wanted)) toast(`There is no mission "${wanted}".`, 5); }
      else if (resume) missions.resume(resume);
    };
    go();
  }

  // ---------------------------------------------------------------- input
  const held = new Set<string>();
  const input: MoveInput = { forward: 0, right: 0, run: false, jump: false };
  /** Extra input set from outside (used for automated checks). */
  /**
   * Step 13.5: Kakha, who makes the police forget, at a price for each level of heat. He takes calls after mission 9
   * (Phase 15 sets `open`); `?test=kakha` opens him now.
   */
  const kakha = {
    get open(): boolean { return params.get('test') === 'kakha' || !missions.locked('kakha'); },
    price: 500,
    calls: 0,
    call(): boolean {
      if (!this.open) return false;
      const level = heat.level, cost = level * this.price;
      this.calls++;
      // A call (step 15.6): it rings, he answers, and what he does is done when he hangs up.
      if (words.calling) return false;
      const K = 'Kakha', S = 'Sandro';
      if (level === 0) { void words.call(K, [{ speaker: K, text: 'Why are you calling me? Nobody is looking for you.' }], true); return false; }
      if (money.value < cost) { void words.call(K, [{ speaker: S, text: 'Kakha. I have a problem.' }, { speaker: K, text: `That is ${cost} lari. Call me when you have it.` }], true); return false; }
      void words.call(K, [{ speaker: S, text: 'Kakha. I have a problem.' }, { speaker: K, text: `Done. They never saw you. ${cost} lari, and do not make it a habit.` }], true)
        .then(() => { if (money.spend(cost, K)) heat.set(0); });
      return true;
    },
  };
  const auto: MoveInput = { forward: 0, right: 0, run: false, jump: false };
  let hudVisible = true;
  const bigmap = $('bigmap'), bigCanvas = $<HTMLCanvasElement>('bigmap-canvas');
  bigmap.addEventListener('wheel', (e) => { e.preventDefault(); minimap.bigZoom(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  bigmap.addEventListener('pointerdown', (e) => { bigmap.setPointerCapture(e.pointerId); });
  bigmap.addEventListener('pointermove', (e) => { if (e.buttons & 1) minimap.bigDrag(e.movementX, e.movementY, character.position.x, -character.position.z); });
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey) return;
    held.add(e.code);
    if (e.code === 'KeyN' && !e.repeat) sound.toggleMute();
    if (health.out) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.code === 'BracketRight') atmosphere.setTime(atmosphere.hours + 1);
    if (e.code === 'BracketLeft') atmosphere.setTime(atmosphere.hours - 1);
    if (!playing) return;
    // A list to pick from (Retry or Leave) takes every key while it is up.
    if (words.key(e)) { e.preventDefault(); return; }
    // A scene takes every key too: Enter skips it.
    if (scenes.key(e)) { e.preventDefault(); return; }
    // The shop's list takes E, Esc and the number keys while it is open.
    if (shop.key(e)) { e.preventDefault(); return; }
    if (e.code === 'KeyE' && !e.repeat) {
      const a = actions.at(character.position.x, -character.position.z, driving.stage === 'driving');
      if (a && (driving.stage === 'foot' || (a.inCar && driving.stage === 'driving'))) { shopAt.copy(character.position); a.act(); }
      else void identify();
    }
    if (e.code === 'KeyG' && !e.repeat) driving.toggle();
    // A patrol car's beacons (step 11.5).
    if (e.code === 'KeyB' && !e.repeat && driving.stage === 'driving' && driving.car && world.life.cars.paintable(driving.car.parts as CarParts) && world.life.cars.paintOf(driving.car.parts as CarParts) === POLICE_PAINT) driving.car.beacons = !driving.car.beacons;
    if (e.code === 'KeyQ' && !e.repeat && driving.stage === 'foot') { if (pistol.owned) pistol.toggle(); else toast('No pistol: the police kept it. Vano has another.'); }
    if (e.code === 'KeyR' && !e.repeat) pistol.reload();
    if (e.code === 'KeyP' && !e.repeat) words.togglePhone();
    if (e.code === 'KeyK' && !e.repeat && !health.out) kakha.call();
    if (e.code === 'Enter' && !e.repeat) words.skip();
    if (e.code === 'KeyF') character.speedScale = SPEEDS[(SPEEDS.indexOf(character.speedScale) + 1) % SPEEDS.length];
    // The big map: M opens and closes it, Esc closes it. The game goes on under it.
    if ((e.code === 'KeyM' && !e.repeat) || (e.code === 'Escape' && !bigmap.hidden)) {
      bigmap.hidden = e.code === 'Escape' ? true : !bigmap.hidden;
      if (!bigmap.hidden) { minimap.bigOpen(); document.exitPointerLock?.(); }
    }
    if (e.code === 'KeyH' && !e.repeat && hudVisible) $('help').hidden = !$('help').hidden;
    if (e.code === 'KeyU' && !e.repeat) {
      hudVisible = !hudVisible;
      for (const id of ['hud', 'aim', 'health', 'money', 'minimap', 'help-hint']) $(id).hidden = !hudVisible;
      heatShown = '?';
      carShown = '?';
      if (!hudVisible) $('help').hidden = true;
      document.body.classList.toggle('bare', !hudVisible);
      ammoShown = '?';
    }
    const n = Number(e.key);
    if (n >= 1 && n <= views.length) {
      const v = views[n - 1];
      place(v.x, v.y, v.heading);
    }
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => { held.clear(); pistol.wantAim = false; });
  canvas.addEventListener('click', () => {
    if (document.pointerLockElement !== canvas) void canvas.requestPointerLock();
  });
  // The left button fires and the right one aims, once the mouse belongs to the game; before that, dragging looks around.
  let dragging = false;
  canvas.addEventListener('mousedown', (e) => {
    const locked = document.pointerLockElement === canvas;
    if (health.out) return;
    if (e.button === 2) pistol.wantAim = true;
    else if (e.button === 0 && locked && pistol.drawn) pistol.trigger(camera);
    else if (e.button === 0 && locked && driving.stage === 'foot') fists.punch();
    else if (e.button === 0) dragging = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) pistol.wantAim = false;
    else dragging = false;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas || dragging) follow.rotate(e.movementX * 0.0026, e.movementY * 0.0026);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    follow.zoom(Math.exp(e.deltaY * 0.0015));
  }, { passive: false });

  /** The number keys: the manifest's views, then the places of the story. */
  const views = [...manifest.places, ...STORY_PLACES];

  function resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    atmosphere.resize();
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------- HUD
  $('district').textContent = `${manifest.district.name.ka} · ${manifest.district.name.en}`;
  $('credits').textContent = `${manifest.credits} Textures: Poly Haven (CC0).`;
  // Models made on Meshy's free plan are CC BY 4.0: each animal's and car's maker is named here (see public/animals/<id>/animal.json, public/vehicles/<id>/vehicle.json).
  const carCredits = [...new Set(world.life.cars.credits)];
  if (carCredits.length) $('credits').textContent += ` Cars: ${carCredits.join('; ')}.`;
  void sound.ready.then(() => { const c = sound.credits(); if (c.length) $('credits').textContent += ` Sounds: ${c.join('; ')}.`; });
  listAnimals().then(async (list) => {
    const credits = await Promise.all(Object.values(list).flat().map(async (id) => ((await (await fetch(`${ANIMALS}/${id}/animal.json`)).json()) as AnimalConfig).credit));
    const named = [...new Set(credits.filter(Boolean))];
    if (named.length) $('credits').textContent += ` Animals: ${named.join('; ')}.`;
  }).catch(() => {});
  // ?debug shows where you stand and how fast the picture is drawn.
  const debug = params.has('debug');
  $('spot').hidden = $('perf').hidden = !debug;
  const streetEl = $('street'), streetEnEl = $('street-en'), perfEl = $('perf'), spotEl = $('spot');
  const promptEl = $('prompt'), speedEl = $('speed'), promptKey = $('prompt-key'), promptText = $('prompt-text');
  const actKey = $('act-key'), actText = $('act-text');
  let promptShown = '', ammoShown = '', carShown = '', friendShown = '';
  const friendEl = $('friend-state'), friendFill = $('friend-fill');
  const carStateEl = $('car-state'), carFill = $('car-fill'), carNote = $('car-note');
  const ammoEl = $('ammo'), aimEl = $('aim');
  const FOV = camera.fov;
  $('views').replaceChildren(...views.map((v, i) => {
    const b = document.createElement('button');
    b.textContent = `${i + 1} ${v.name}`;
    b.onclick = () => place(v.x, v.y, v.heading);
    return b;
  }));

  // For checking the game from the browser console or automated tests.
  Object.assign(window, { game: { quality: { auto: autoQuality, lower, get level() { return quality; } }, props, yardGate, sound, carSound, streetSound, missions, missionCars, cast, scenes, hero, phone, smoke, world, character, follow, atmosphere, auto, place, renderer, scene, camera, inspector, driving, physics, population, pistol, fists, health, heat, police, kakha, testFight, testCar, testThrees, money, actions, minimap, markers, router, words, shop, save: { begin, keep, saveAt, get progress() { return progress; }, newGame: () => newGame(spawn, atmosphere.hours) } } });

  // ---------------------------------------------------------------- loop
  const timer = new THREE.Timer();
  let frames = 0, fpsTime = 0, fps = 0, hudTime = 0;
  msg.textContent = 'Loading the streets around you…';
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 1 / 20);
    const key = (c: string): number => (held.has(c) ? 1 : 0);
    input.forward = key('KeyW') - key('KeyS') + auto.forward;
    input.right = key('KeyD') - key('KeyA') + auto.right;
    input.run = held.has('ShiftLeft') || held.has('ShiftRight') || auto.run;
    input.jump = held.has('Space') || auto.jump;
    // Down and out, or at the start screen: nothing the player presses does anything.
    if (shop.isOpen && character.position.distanceTo(shopAt) > 9) shop.close();
    if (health.out || !playing || shop.isOpen || words.choosing) { input.forward = input.right = 0; input.run = input.jump = false; pistol.wantAim = false; }
    // In a scene the player's legs are the scene's.
    if (scenes.active) { hero.steer(follow.heading, input); pistol.wantAim = false; }
    follow.rotate((key('ArrowRight') - key('ArrowLeft')) * 1.8 * dt, (key('ArrowUp') - key('ArrowDown')) * 1.2 * dt);

    const p = character.position;
    const car = driving.stage === 'driving' ? driving.car : null;
    if (car) {
      // At speed the streets ahead are asked for a little early.
      const v = car.body.linvel();
      world.update(p.x + v.x * 1.5, p.z + v.z * 1.5);
    } else world.update(p.x, p.z);
    if (population) population.pistolRaised = pistol.aiming && driving.stage === 'foot' ? follow.heading : null;
    if (population) { population.staged = scenes.active; population.bystanders = cast.standing; }
    population?.update(dt, camera);
    cast.update(dt);
    props.update();
    for (const [prop, who] of carries) if (missionPeople.get(who)?.put && takeUp(who, prop)) carries.delete(prop);
    yardGate.update(dt, { x: character.position.x, y: -character.position.z, onFoot: driving.stage === 'foot' }, cast.actors.values());
    kiosks.update();
    if (police) {
      const cv = car?.body.linvel(), was = police.suspect;
      // (On foot the way they move is taken from where they were a moment ago.)
      const vx = cv ? cv.x : was && dt > 0 ? (p.x - was.x) / dt : 0, vy = cv ? -cv.z : was && dt > 0 ? (-p.z - was.y) / dt : 0;
      police.suspect = { x: p.x, y: -p.z, z: p.y, speed: car ? Math.abs(car.speed) : character.state.speed, onFoot: driving.stage === 'foot', down: health.out, vx: Math.abs(vx) < 40 ? vx : 0, vy: Math.abs(vy) < 40 ? vy : 0 };
      police.update(dt);
    }
    if (fighters) {
      const onFoot = driving.stage === 'foot';
      fighters.sim.player = onFoot ? { x: p.x, y: -p.z, z: p.y, heading: character.facing, down: health.out, speed: character.state.speed } : null;
      fighters.escort(dt, driving.stage, driving.car);
      fighters.update(dt, p.x, p.z);
    }
    driving.update(dt, input, follow.heading);
    driving.step(dt, input);
    hero.update(dt);
    pistol.update(dt, driving.stage === 'foot');
    streaks.update(dt);
    fists.update(dt, driving.stage === 'foot');
    health.staged ??= () => scenes.active;
    health.update(dt);
    // The pistol in the open is looked at twice a second (step 13.1).
    if (pistol.drawn && driving.stage === 'foot') {
      if (!pistolAct) pistolAct = heat.act();
      if ((pistolLook -= dt) <= 0) { pistolLook = 0.5; crime('pistol', false, pistolAct); }
    } else pistolAct = 0;
    heat.update(dt);
    const inCar = driving.stage === 'driving' || driving.stage === 'in';
    // A scene's shot places the camera; otherwise the game's own.
    scenes.asking = words.choosing;
    if (!scenes.update(dt, camera)) {
      follow.update(dt, driving.focus, physics, inCar ? driving.car!.collider : character.collider, (x, z) => world.heightAt(x, z), inCar);
      // Aiming narrows the view a little.
      const fov = FOV - 13 * follow.aim;
      if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    }
    atmosphere.update(camera);
    streetEnvironment?.update();
    world.life.update(camera.position);
    // A mission's cars: made when their ground has loaded, and their wipers.
    // Spaces to be cleared of parked cars that were waiting for their ground.
    for (let i = SPACES.length - 1; i >= 0; i--) { const w = SPACES[i]; if (world.groundState(w.x, -w.y) === 'ready') { SPACES.splice(i, 1); clearSpace(w.x, w.y, w.heading, w.body); } }
    for (const [id, m] of missionCars) {
      if (!m.car) {
        makeMissionCar(m);
        if (m.car && seatWaits === id) { seatWaits = null; driving.board(m.car); }
      }
      m.wipers?.update(dt);
    }
    for (const [who, m] of missionPeople) if (!m.put) m.put = putPerson(who, m);
    // (A friend a mission asked for before the fighters were loaded.)
    for (const [who, there] of missionFriends) if (!there) missionFriends.set(who, bringFriend(who));
    missions.update(dt);
    phone?.update(dt);
    if (heatRule) heat.cap = missions.heatCap(5);
    if (!takoMarker && !missions.locked('tako')) takoMarker = markers.add({ x: tako.x, y: tako.y, colour: '#4fa3e0', letter: 'T', low: true });
    words.update(dt);
    // Whoever is saying the line on screen moves their head a little.
    const speaking = words.speaking;
    if (hero.gesturer) hero.gesturer.talking = speaking !== null && speaking === person('georgian')?.ka;
    for (const [id, a] of cast.actors) a.gestures.talking = speaking !== null && speaking === person(id)?.ka;
    smoke.update(dt, realCars(), camera);
    markers.update(dt, p.x, -p.z, driving.stage === 'driving', car ? car.heading : character.facing);
    // (No columns of light in a scene's picture.)
    if (scenes.active) for (const m of markers.list) m.object.visible = false;
    if (!bigmap.hidden) { const c = driving.stage === 'driving' ? driving.car : null; minimap.drawBig(bigCanvas, p.x, -p.z, c ? c.heading : character.facing); }
    if (hudVisible) minimap.draw(p.x, -p.z, follow.heading, car ? car.heading : character.facing, car ? Math.abs(driving.kmh) / 3.6 : 0);
    carSound.update(dt, driving.stage, driving.car, driving.stage === 'driving' && held.has('KeyC'));
    streetSound.update(dt, driving.focus, atmosphere.hours, driving.stage === 'driving' || driving.stage === 'in');
    sound.update(camera, driving.focus);
    renderer.render(scene, camera);

    const waiting = world.groundState(p.x, p.z) === 'pending';
    if (msg.hidden === waiting) msg.hidden = !waiting;

    // The line at the bottom: the speed while driving, and what G would do right now.
    const speed = !car ? '' : car.faults.miles ? `${Math.round(driving.kmh * 0.621)} mph` : `${Math.round(driving.kmh)} km/h`;
    const offer = !driving.canToggle ? '' : driving.stage === 'foot' ? 'get in' : 'get out';
    // And what E would do here, if anything.
    // A dog within reach can be stroked (step 14.5): the action stands where the nearest one is.
    strokable = playing && driving.stage === 'foot' && strays ? strays.near(p.x, -p.z, strokeAction.reach) : null;
    if (strokable) {
      strokeAction.x = strokable.x;
      strokeAction.y = strokable.y;
      strokeAction.label = strokable === bombora ? 'stroke Bombora' : 'stroke the dog';
    }
    const act = playing ? actions.at(p.x, -p.z, driving.stage === 'driving') : null;
    const doing = act && (driving.stage === 'foot' || (act.inCar && driving.stage === 'driving')) ? act.label : '';
    const prompt = hudVisible && playing ? `${speed}|${offer}|${doing}` : '||';
    if (prompt !== promptShown) {
      promptShown = prompt;
      promptEl.hidden = prompt === '||';
      speedEl.textContent = speed;
      speedEl.hidden = !speed;
      promptKey.hidden = promptText.hidden = !offer;
      promptText.textContent = offer;
      actKey.hidden = actText.hidden = !doing;
      actText.textContent = doing;
    }

    // The driven car's condition (step 11.4): a bar above the health bar, and what is wrong in words.
    const flats = car ? car.flat.filter(Boolean).length : 0;
    const carState = car && hudVisible ? `${Math.ceil(car.condition * 50)}|${flats}|${car.dead}` : '';
    if (carState !== carShown) {
      carShown = carState;
      carStateEl.hidden = !carState;
      if (car) {
        carFill.style.width = `${Math.max(2, car.condition * 100)}%`;
        carFill.className = car.condition < WORN ? 'bad' : car.condition < 0.7 ? 'worn' : '';
        carNote.textContent = car.dead ? 'engine dead' : flats ? (flats === 1 ? 'flat tyre' : `${flats} flat tyres`) : '';
      }
    }

    // Gizha's health (step 12.3): a bar above the others while he is with you.
    const friend = fighters?.named('gizha') ?? fighters?.sim.fighters.find((f) => f.follows);
    const friendState = friend && hudVisible ? `${Math.ceil(friend.health / 2)}|${friend.state === FIGHTER_OUT}|${!!carState}` : '';
    if (friendState !== friendShown) {
      friendShown = friendState;
      friendEl.hidden = !friendState;
      if (friend) {
        friendFill.style.width = `${Math.max(0, friend.health)}%`;
        friendFill.className = friend.state === FIGHTER_OUT ? 'out' : friend.health <= 30 ? 'low' : '';
        friendEl.style.bottom = carState ? '62px' : '46px';
      }
    }

    // Heat (step 13.1): five marks above the minimap, lit to the level; they blink while somebody is phoning.
    const heatState = hudVisible && playing && (heat.level > 0 || heat.calls.length) ? `${heat.level}|${heat.calls.length > 0}` : '';
    if (heatState !== heatShown) {
      heatShown = heatState;
      heatEl.hidden = !heatState;
      heatEl.classList.toggle('calling', heat.calls.length > 0);
      heatEl.title = heat.last ? `Police heat ${heat.level}: ${CRIMES[heat.last].words}` : 'Somebody is phoning the police';
      for (let k = 0; k < LEVELS; k++) heatEl.children[k].classList.toggle('on', k < heat.level);
    }
    minimap.search = police?.search ?? null;
    for (const b of policeBlips.splice(0)) minimap.blips.splice(minimap.blips.indexOf(b), 1);
    for (const o of police?.places ?? []) {
      const b = { x: o.x, y: o.y, colour: '#4d8dff' };
      policeBlips.push(b);
      minimap.blips.push(b);
    }
    for (const b of callBlips.splice(0)) minimap.blips.splice(minimap.blips.indexOf(b), 1);
    for (const c of heat.calls) {
      const w = c.who.key as Walker;
      if (typeof w.x !== 'number') continue;
      const b = { x: w.x, y: w.y, colour: '#ff5a4d' };
      callBlips.push(b);
      minimap.blips.push(b);
    }

    // The crosshair and the rounds left, in the pistol and carried, while the pistol is out.
    const ammo = !pistol.drawn || !hudVisible ? '' : pistol.reloading ? 'reloading' : `${pistol.rounds} / ${pistol.spare}`;
    if (ammo !== ammoShown) {
      ammoShown = ammo;
      ammoEl.hidden = !ammo;
      ammoEl.textContent = ammo;
      ammoEl.classList.toggle('empty', pistol.rounds === 0 && !pistol.reloading);
      ammoEl.title = 'rounds in the pistol / rounds carried';
      aimEl.classList.toggle('cross', pistol.drawn);
    }

    // The frame rate over a longer count, for lowering the quality (see `autoQuality`). Real time, not the game's: a slow frame is cut short there.
    if (autoQuality.on && playing && !waiting && !document.hidden) {
      const real = timer.getDelta();
      if (autoQuality.rest > 0) autoQuality.rest -= real;
      else {
        autoQuality.time += real;
        autoQuality.frames++;
        if (autoQuality.time >= autoQuality.count) {
          autoQuality.strikes = autoQuality.frames / autoQuality.time < autoQuality.slow ? autoQuality.strikes + 1 : 0;
          autoQuality.time = autoQuality.frames = 0;
          if (autoQuality.strikes >= 2) { autoQuality.strikes = 0; autoQuality.rest = 4; lower(); }
        }
      }
    } else { autoQuality.time = autoQuality.frames = 0; }
    frames++;
    fpsTime += dt;
    hudTime += dt;
    if (fpsTime >= 0.5) {
      fps = frames / fpsTime;
      frames = 0;
      fpsTime = 0;
    }
    if (hudTime >= 0.25 && hudVisible) {
      hudTime = 0;
      const s = world.streets.nearest(p.x, -p.z);
      streetEl.textContent = s?.name ?? '';
      streetEnEl.textContent = s?.nameEn ?? '';
      if (debug) spotEl.textContent = `x ${Math.round(p.x)}, y ${Math.round(-p.z)} · facing ${Math.round((((follow.heading * 180) / Math.PI) % 360 + 360) % 360)}°`;
      const info = renderer.info.render;
      const hh = Math.floor(atmosphere.hours), mm = String(Math.round((atmosphere.hours - hh) * 60)).padStart(2, '0');
      if (debug) perfEl.textContent = `${fps.toFixed(0)} fps · ${quality} · ${(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL'} · ${(info.triangles / 1000).toFixed(0)}k triangles · ${info.drawCalls} draws · ${world.loadedTiles} tiles${population ? ` · ${population.counts.cars} cars, ${population.counts.buses} buses, ${population.counts.walkers} people, ${population.counts.dogs} dogs` : ''} · ${Math.round(p.y)} m · ${hh}:${mm}${character.speedScale === 1 ? '' : ` · speed ×${character.speedScale}`}`;
    }
  });
}

start().catch((err) => {
  console.error(err);
  msg.hidden = false;
  msg.textContent = `Could not start: ${err instanceof Error ? err.message : String(err)}`;
});
