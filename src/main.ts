// The game: drive a taxi through the streets of the district.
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
import { DOG_FOOD_PRICE, KIOSKS, Kiosks, counter } from './game/kiosks.ts';
import { Sculptures } from './game/sculptures.ts';
import { Ropeways } from './game/ropeway.ts';
import { Money, lari } from './game/money.ts';
import { Minimap } from './game/minimap.ts';
import { Markers } from './game/markers.ts';
import { Router } from './game/route.ts';
import { Words } from './game/words.ts';
import { Shop } from './game/shop.ts';
import { Smoke } from './game/smoke.ts';
import { QUALITIES, QUALITY, guessQuality, keepQuality, readQuality } from './game/quality.ts';
import { off } from './game/off.ts';
import { pictures, preparePictures } from './game/pictures.ts';
import { carDetail } from './game/vehicles.ts';
import { FrameTimes, makeReport } from './game/report.ts';
import type { Quality } from './game/quality.ts';
import { Events } from './game/events.ts';
import { Hails } from './game/hails.ts';
import type { EventKind } from './game/events.ts';
import { Rides } from './game/rides.ts';
import { TaxiApp } from './game/taxiApp.ts';
import { Career } from './game/career.ts';
import { Day } from './game/day.ts';
import { Battery } from './game/battery.ts';
import { Rain, WET_GRIP } from './game/weather.ts';
import { Rules } from './game/rules.ts';
import { drawSpeedCameras } from './game/speedCameras.ts';
import { Talk } from './game/talk.ts';
import { pointInRing } from './shared/geom.ts';
import { STORIES } from './game/stories/index.ts';
import { Vehicle, WORN } from './game/vehicle.ts';
import { CAR_PAINTS, CAR_SHAPES } from './game/cars.ts';
import type { CarParts } from './game/cars.ts';
import { START_MONEY, clearSave, newGame, readSave, writeSave } from './game/save.ts';
import type { SaveData } from './game/save.ts';
import { Actions, BOMBORA, PLACES, placeNamed } from './game/spots.ts';
import { FOLLOW } from './game/strays.ts';
import type { Stray } from './game/strays.ts';
import { Population } from './game/population.ts';
import { World, streetDetail } from './game/world.ts';
import { ANIMALS, listAnimals } from './game/animal.ts';
import { Sound, soundControls, type Playing } from './game/sound.ts';
import { CarSound } from './game/carSound.ts';
import { StreetSound } from './game/streetSound.ts';
import type { AnimalConfig } from './game/animal.ts';
import { shareBuffers } from './game/sharedBuffers.ts';
import { arrivals, openArrivals } from './game/arrivals.ts';
import { kinds } from './game/kinds.ts';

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
  // A first visit: the level is guessed from the computer (a lighter one where the graphics chip is the processor's own).
  let quality = chosen.by === 'nobody' ? await guessQuality() : chosen.level, look = QUALITY[quality];
  Object.assign(pictures, look.pictures);
  if (off('farground')) pictures.farGround = 64;
  carDetail.near = look.cars;
  streetDetail.near = look.streets;
  kinds.few = look.fewKinds;
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: look.antialias });
  await renderer.init();
  const card = (renderer.backend as { device?: GPUDevice }).device;
  if (card && params.get('share') !== '0') shareBuffers(card);
  preparePictures(renderer);
  renderer.setPixelRatio(look.pixels(window.devicePixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  const shadows = off('shadows') ? null : look.shadows;
  renderer.shadowMap.enabled = shadows !== null;
  const anisotropy = Math.min(8, renderer.getMaxAnisotropy());

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 14000);
  const [physics, materials, player] = await Promise.all([Physics.create(), loadMaterials(anisotropy), loadPlayer(params.get('character'))]);
  const world = await World.load(districtId, scene, physics, materials, anisotropy);
  const manifest = world.manifest;
  world.life.cars.camera = camera;
  const atmosphere = new Atmosphere(scene, manifest.origin.lat, shadows);
  // What the cars made from model files reflect (the G-Class): a street at the time of day.
  const streetEnvironment = world.life.cars.hasModels ? new StreetEnvironment(renderer, atmosphere) : null;
  if (streetEnvironment) world.life.cars.setEnvironment(streetEnvironment.texture);
  // The minimap (step 10.3) draws the building outlines too: they come from the same file the E key reads.
  const outlines = await fetch(`/world/${districtId}/${manifest.buildings}`).then((r) => r.json() as Promise<{ outer: number[] }[]>).then((b) => b.map((o) => o.outer), () => []);
  const minimap = new Minimap($<HTMLCanvasElement>('minimap'), world.overview, outlines);
  // Markers and the line along the streets to one of them (step 10.4).
  const router = world.nav ? new Router(world.nav) : null;
  const markers = new Markers(scene, minimap, router, (x, z) => world.heightAt(x, z));
  // Subtitles, the objective line and the phone's messages (step 10.5).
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
    // Step S1.7: a bump is a thud (it was a light metal click); a crash has the thud under it.
    sound.play('car-bump', { at, volume: Math.min(1, 0.5 + 0.17 * strength) });
    if (strength >= 3) sound.play('car-crash', { at, volume: Math.min(1, 0.45 + strength / 12) });
  };
  /**
   * Step S1.5: what running into another car costs, lari, by how fast the two cars closed when they met. The user's
   * figures: a little hit is 100 to 200 ₾, a hard one 400 to 600 ₾. Under `hard` km/h it is a little hit, growing from
   * `gentle` km/h up; from `hard` on it is a hard one, growing up to `worst` km/h. Each car run into is paid for once.
   */
  const DAMAGE = { gentle: 5, hard: 25, worst: 55, little: [100, 200], heavy: [400, 600] };
  const damage = (kmh: number): number => {
    const [from, to, low, high] = kmh < DAMAGE.hard ? [DAMAGE.gentle, DAMAGE.hard, ...DAMAGE.little] : [DAMAGE.hard, DAMAGE.worst, ...DAMAGE.heavy];
    const t = Math.min(1, Math.max(0, (kmh - from) / (to - from)));
    return Math.round((low + (high - low) * t) / 10) * 10;
  };
  /** For the checks: what has been paid for other cars, how many, and the last time. */
  const damages: { paid: number; cars: number; last: { kmh: number; sum: number; parked: boolean } | null } = { paid: 0, cars: 0, last: null };
  Vehicle.heard.burst = (car) => sound.play('tyre-burst', { at: car.object.position });
  // A driver whose car is run into leans on the horn a moment after (wired below, once the streets have their people).
  const angryHorn = (car: Vehicle): void => {
    setTimeout(() => {
      const o = car.object.position, horn = sound.loop(car.handling.mass >= 3000 ? 'horn-low' : 'horn', { volume: 0.5, at: { x: o.x, y: o.y + 0.8, z: o.z } });
      if (horn) setTimeout(() => horn.stop(0.08), 500 + Math.random() * 900);
    }, 350 + Math.random() * 400);
  };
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
  // And under that: the report on why the game is slow here (report.ts), to copy and send.
  const times = new FrameTimes();
  let reporting = false;
  const reportButton = Object.assign(document.createElement('button'), { className: 'report-button', textContent: 'Performance report' });
  const reportPanel = Object.assign(document.createElement('div'), { id: 'report', className: 'panel', hidden: true });
  const reportText = Object.assign(document.createElement('textarea'), { readOnly: true });
  const reportCopy = Object.assign(document.createElement('button'), { textContent: 'Copy' });
  const reportClose = Object.assign(document.createElement('button'), { textContent: 'Close' });
  reportPanel.append(reportText, reportCopy, reportClose);
  reportCopy.addEventListener('click', () => {
    reportText.select();
    void navigator.clipboard?.writeText(reportText.value).then(() => { reportCopy.textContent = 'Copied'; }, () => { reportCopy.textContent = 'Select all and copy'; });
  });
  reportClose.addEventListener('click', () => { reportPanel.hidden = true; });
  reportText.addEventListener('keydown', (e) => e.stopPropagation());
  reportButton.addEventListener('click', () => {
    if (reporting) return;
    reporting = true;
    reportCopy.textContent = 'Copy';
    reportPanel.hidden = false;
    void makeReport({
      times,
      counts: perfLine,
      way: () => ((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL'),
      size: () => ({ width: canvas.width, height: canvas.height }),
      scale: (k) => { renderer.setPixelRatio(look.pixels(window.devicePixelRatio) * k); resize(); },
      level: () => `${quality}${autoQuality.lowered ? ' (lowered by the game on this visit)' : chosen.by === 'nobody' ? ' (guessed from the computer)' : ` (chosen by ${chosen.by === 'game' ? 'the game on an earlier visit' : `the ${chosen.by}`})`}`,
    }, (progress) => { reportText.value = progress; }).then((text) => { reportText.value = text; }, (e: unknown) => { reportText.value = `The report could not be made: ${e instanceof Error ? e.message : String(e)}`; }).finally(() => { reporting = false; });
  });
  soundPanel.append(reportButton);
  document.body.append(soundPanel, reportPanel);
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
    carDetail.near = look.cars;
    streetDetail.near = look.streets;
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
  // People and traffic. ?traffic=0&people=0 turns them off; other numbers scale them (0.5 half, 2 double).
  const amount = (name: string): number => (params.has(name) ? Math.min(3, Math.max(0, Number(params.get(name)) || 0)) : 1);
  const asked = { traffic: off('traffic') ? 0 : amount('traffic'), people: off('people') ? 0 : amount('people'), dogs: off('animals') ? 0 : amount('dogs') };
  /** What the population is given: what the address asks for, thinned by the quality (it reads these as it goes, so they can change in play). */
  const amounts = { traffic: asked.traffic * look.crowd, people: asked.people * look.crowd, dogs: asked.dogs * look.crowd };
  const population = world.nav ? new Population(scene, physics, world, world.nav, character, driving, atmosphere, amounts) : null;
  if (population) population.onRam = (car, parked, kmh) => {
    if (!parked) angryHorn(car);
    if (!taxi || driving.stage !== 'driving' || driving.car !== taxi) return;
    // The taxi ran into it: its driver is paid by how fast the two met.
    const sum = damage(kmh);
    money.charge(sum, parked ? 'Damage to a parked car' : 'Damage to another car');
    damages.paid += sum;
    damages.cars++;
    damages.last = { kmh: Math.round(kmh), sum, parked };
  };
  /** The real cars there are (the one driven and those left about), for the smoke. */
  const realCars = (): Vehicle[] => (driving.car ? [driving.car, ...driving.left] : driving.left);
  const smoke = new Smoke(scene);
  /** The makers of the people of the street, on one "People:" entry of the credits line. */
  const namedPeople: string[] = [];
  const peopleCredits = (more: string[]): void => {
    const el = $('credits'), before = namedPeople.length ? ` People: ${namedPeople.join('; ')}.` : '';
    namedPeople.push(...more.filter((c) => !namedPeople.includes(c)));
    el.textContent = (el.textContent ?? '').replace(before, '') + ` People: ${namedPeople.join('; ')}.`;
  };
  if (population) population.onMaker = (credit) => peopleCredits([credit]);
  const money = new Money($('money'));
  money.onMoved = (amount, why) => { sound.play(amount > 0 ? 'money-in' : 'money-out'); if (amount < 0) day?.spent(why, -amount); };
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
  // A new game begins on the avenue.
  const first = manifest.places[1] ?? manifest.places[0] ?? { ...manifest.spawn, name: 'start' };
  const spawn = { x: first.x, y: first.y, heading: first.heading, name: first.name };
  /** The game as it stands; written to the browser whenever something in it changes. */
  let progress: SaveData = newGame(spawn, atmosphere.hours);
  let playing = false;
  let written = '';

  // ---------------------------------------------------------------- things to do with E
  const actions = new Actions();

  // ---------------------------------------------------------------- the battery (step S1.4)
  const battery = new Battery(scene, physics, world, markers, actions, money, words);
  battery.onChange = () => keep();
  battery.onEmpty = () => { if (!rides?.stranded()) words.message('Taxi', 'The battery is empty. Call a tow truck with E.'); };
  battery.onTow = (x, y, heading) => {
    const h = (heading * Math.PI) / 180;
    driving.place(x, world.heightAt(x, -y) + 0.6, -y, h);
    follow.heading = h;
  };

  // ---------------------------------------------------------------- rides (step T2)
  // People of the street who want taking somewhere, one at a time. ?rides=0 turns them off.
  const rides = router && world.nav && params.get('rides') !== '0' ? new Rides(scene, world, physics, world.nav, router, {
    lanes: (x, y, tx, ty, heading) => router.find(x, y, tx, ty, true, heading)?.pts ?? null,
    walkways: (x, y, tx, ty) => router.find(x, y, tx, ty, false)?.pts ?? null,
    traffic: () => population?.traffic?.cars ?? [],
    walkers: () => population?.people?.walkers ?? [],
    player: () => ({ x: character.position.x, y: -character.position.z, onFoot: driving.stage === 'foot' }),
  }, markers, words, money, driving, () => taxi) : null;
  if (rides) rides.heard = (what) => { sound.play(what === 'request' ? 'phone-ring' : 'click'); };
  const taxiApp = rides ? new TaxiApp(rides) : null;
  // Step S1.1: the working day: a shift with an end.
  // Step S3.4: experience and levels.
  const career = rides ? new Career(rides, words) : null;
  const day = rides ? new Day(rides, words, money, career) : null;
  if (taxiApp) { taxiApp.day = day; taxiApp.career = career; }
  // Step S4.1: the hour and the day of the week say how many ask for a taxi; and the shift's clock is the time of day (?t=… holds the sky at an hour all the same).
  if (rides && day) rides.demand = () => day.demand;
  const skyHeld = params.has('t') || !day;
  // Step S4.3: rain, when the day has it (?rain=1 makes it rain all the time, for looking at it).
  const rain = new Rain(scene, sound);
  // Step T8.2: what passengers say on the way. ?story=<id> makes the next request come from somebody who tells that story.
  const talk = rides ? new Talk(rides, words, () => taxi, () => limit) : null;
  if (rides && talk && params.has('story')) { const asked = STORIES.find((s) => s.id === params.get('story')); rides.forceId = asked?.who[0] ?? null; rides.forceName = asked?.name ?? null; talk.force = params.get('story'); }
  // Step S4.2: who gets in depends on the hour; and a drunk passenger who is sick leaves the driver a seat to clean.
  if (talk) { talk.hour = () => day?.hour ?? atmosphere.hours; talk.onMess = (cost) => { money.charge(cost, 'Cleaning the back seat'); words.message('Taxi', `Your passenger was sick in the car. Cleaning the back seat cost ${lari(cost)}.`); }; }
  // Phase S2: the rules of the road: red lights are watched, and the fine comes by message.
  const rules = world.nav && population?.traffic ? new Rules(world.nav, words, money, () => population.traffic?.time ?? null, (x, y) => world.streets.nearest(x, y)?.nameEn ?? '', (x, y) => world.groundState(x, -y) !== 'none') : null;
  // Step S2.2: the speed cameras: a pole each, and a red mark with the limit on the map.
  if (rules) { drawSpeedCameras(scene, rules.cameras); for (const c of rules.cameras) minimap.blips.push({ x: c.x, y: c.y, colour: '#d8362b', letter: String(c.limit) }); }
  // (Step S2.3: a passenger on board has something to say about it.)
  // Step S5.3: things that happen on a ride. ?event=redirect|wait|wallet|phone|couple makes the next ride have one.
  const events = rides && talk && router && world.nav ? new Events(rides, talk, words, markers, world.nav, router, () => taxi) : null;
  if (events && params.has('event')) events.force = params.get('event') as EventKind;
  // Step S5.4: people who wave the taxi down in the street. ?hails=0 turns them off.
  const hails = rides && talk && router && params.get('hails') !== '0' ? new Hails(rides, talk, words, markers, router, driving, () => taxi, () => ({ x: character.position.x, y: -character.position.z, onFoot: driving.stage === 'foot' })) : null;
  if (rules) rules.onCaught = (o) => { sound.play('camera-flash'); talk?.caught(o.kind); };
  /**
   * The driver stays with the taxi: on foot they can go no further than this from it (metres). Walking on is not
   * stopped dead: the part of each step that leads away is taken off, so they slide along the edge.
   */
  const LEASH = 20;
  const leashNote = Object.assign(document.createElement('div'), { id: 'leash-note', className: 'panel', textContent: 'Stay with your taxi', hidden: true });
  document.body.append(leashNote);
  const leash = (): void => {
    let near = true;
    // (Step S5.4: not while running after somebody who has not paid.)
    if (taxi && driving.stage === 'foot' && !hails?.chasing) {
      const p = character.position, o = taxi.object.position, ox = p.x - o.x, oz = p.z - o.z, d = Math.hypot(ox, oz);
      near = d < LEASH - 2;
      if (d > LEASH) {
        // The step the keys ask for, in the world (as character.ts works it out), less what leads away from the taxi.
        const sin = Math.sin(follow.heading), cos = Math.cos(follow.heading);
        let wx = sin * input.forward + cos * input.right, wz = -cos * input.forward + sin * input.right;
        const out = (wx * ox + wz * oz) / d;
        if (out > 0) { wx -= (out * ox) / d; wz -= (out * oz) / d; input.forward = sin * wx - cos * wz; input.right = cos * wx + sin * wz; }
      }
    }
    if (leashNote.hidden !== near) leashNote.hidden = near;
  };

  // ---------------------------------------------------------------- the taxi
  /** The player's own car: the only one they can drive. */
  let taxi: Vehicle | null = null;
  /** Where the taxi is to be put once that ground has loaded (map metres, heading in degrees); `kerb`: in the place of the nearest parked car. */
  let taxiAt: { x: number; y: number; heading: number; kerb: boolean } | null = null;
  /** Makes room for a car put down at a spot (map metres, heading in radians): a parked car standing in that space is seen no more. */
  const clearSpace = (x: number, y: number, heading: number, body: number): void => {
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
  /** Step O3.1: the models of the cars parked round about are waited for this long, s, before play begins; one that comes later changes only out of the player's sight. */
  const CARS_WAIT = 4;
  let groundAt = 0;
  /** The ground is there and the player's car, or those round about, are not yet. */
  let carsPending = false;
  /** Puts the taxi where `taxiAt` says, with the player at its wheel, once the ground there and the car's model are loaded. */
  const placeTaxi = (): void => {
    const want = taxiAt;
    carsPending = false;
    if (!want || world.groundState(want.x, -want.y) !== 'ready') return;
    const cars = world.life.cars, body = cars.bodyNamed('taxi') ?? 0;
    if (!taxi) {
      groundAt ||= performance.now();
      carsPending = !cars.ready(body) || (arrivals.cars > 0 && performance.now() - groundAt < CARS_WAIT * 1000);
      if (carsPending) return;
      cars.playing = true;
    }
    taxiAt = null;
    let x = want.x, y = want.y, heading = (want.heading * Math.PI) / 180;
    // A new game: in the place of a car parked nearby, or else in the nearest lane, pointing the way it runs.
    const parked = want.kerb ? cars.nearest(x, -y, 30) : null, lane = want.kerb && !parked ? router?.lane(x, y) : null;
    if (parked) { x = parked.x; y = parked.y; heading = parked.heading; world.life.takeCar(parked); }
    else if (lane) { x = lane.x; y = lane.y; heading = lane.heading; }
    clearSpace(x, y, heading, body);
    // (The ground there, not a roof or a tree over it.)
    const top = world.heightAt(x, -y) + 2, ground = physics.raycast(x, top, -y, 0, -1, 0, 5, character.collider, true);
    const z = (ground === null ? top - 2 : top - ground) + 0.05;
    if (!taxi) {
      taxi = new Vehicle(physics, cars.makeLive(body, Math.max(0, CAR_PAINTS.indexOf('white')), 777), CAR_SHAPES[body], body, x, z, -y, heading);
      driving.adopt(taxi);
      // (The player's own, and never cleared away.)
      taxi.story = taxi.owned = true;
      taxi.abandoned = false;
      // Step S1.5: as it was left: a visit to the page mends nothing.
      if (typeof progress.condition === 'number') taxi.condition = Math.min(1, Math.max(0, progress.condition));
      progress.flat?.forEach((flat, i) => { if (flat) taxi!.deflate(i); });
    }
    driving.board(taxi);
    driving.place(x, z, -y, heading);
    follow.heading = heading;
  };
  /** Copies what the player has now into `progress` and writes it if anything changed. */
  const keep = (): void => {
    if (!playing) return;
    progress.money = money.value;
    progress.debt = money.debt;
    progress.hours = Math.round(atmosphere.hours * 100) / 100;
    if (day) progress.day = day.state;
    progress.battery = Math.round(battery.level * 1000) / 1000;
    if (taxi) { progress.condition = Math.round(taxi.condition * 1000) / 1000; progress.flat = taxi.flat.some(Boolean) ? [...taxi.flat] : undefined; }
    // Continue puts the taxi where it stands now.
    if (taxi && !taxiAt) {
      const o = taxi.object.position;
      if (world.groundState(o.x, o.z) === 'ready' && taxi.upright > 0.8) progress.at = { x: Math.round(o.x * 10) / 10, y: Math.round(-o.z * 10) / 10, heading: Math.round((taxi.heading * 180) / Math.PI), name: world.streets.nearest(o.x, -o.z)?.nameEn ?? '' };
    }
    const now = JSON.stringify({ ...progress, savedAt: '' });
    if (now === written) return;
    written = now;
    writeSave(progress);
  };
  money.onChange = keep;
  if (day) day.onChange = keep;
  // Step S1.3: the car was taken back: the driver starts again on the avenue with the first day's money and a sound car.
  if (day) day.onRestart = () => {
    money.restore(START_MONEY, 0);
    taxi?.repair();
    progress.condition = 1;
    progress.flat = undefined;
    battery.restore(1);
    place(spawn.x, spawn.y, spawn.heading);
    taxiAt = { x: spawn.x, y: spawn.y, heading: spawn.heading, kerb: true };
  };
  /** Starts play from saved data (or a new game). */
  const begin = (d: SaveData, kerb = false): void => {
    progress = d;
    money.restore(d.money, d.debt);
    day?.restore(d.day);
    battery.restore(d.battery);
    if (!params.has('t')) atmosphere.setTime(d.hours);
    const at = params.has('x') && params.has('y') ? { x: Number(params.get('x')), y: Number(params.get('y')), heading: Number(params.get('h') ?? 0) } : d.at;
    place(at.x, at.y, at.heading);
    taxiAt = { x: at.x, y: at.y, heading: at.heading, kerb: kerb && !params.has('x') };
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
      rides?.reset();
      talk?.reset();
      career?.reset();
      begin(freshGame(newGame(spawn, params.has('t') ? atmosphere.hours : 15)), true);
    };
    startEl.hidden = false;
    (saved ? cont : $('start-new')).focus();
  };
  // ?start=new or ?start=continue skips the start screen (for checks).
  // The key help opens by itself the first time, for a new game.
  const freshGame = (d: SaveData): SaveData => { $('help').hidden = false; return d; };
  const startParam = params.get('start');
  if (startParam === 'new') { clearSave(); rides?.reset(); talk?.reset(); career?.reset(); begin(newGame(spawn, atmosphere.hours), true); }
  else if (startParam === 'continue') { const saved = readSave(); begin(saved ?? newGame(spawn, atmosphere.hours), !saved); }
  else offerStart();
  // The time of day and where the taxi stands change without a payment: looked at every two seconds.
  window.setInterval(keep, 2000);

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
  // Food kiosks on Chavchavadze: something for a dog.
  const kiosks = new Kiosks(scene, physics, world);
  // Sculptures made in Meshy that the world file stands in the street (the Mziuri entrance).
  const sculptures = new Sculptures(scene, world, physics, streetEnvironment?.texture ?? null);
  // The cable car from Vake Park up to Turtle Lake: its ropes, its tower and two cabins going to and fro.
  const ropeways = new Ropeways(scene, world);
  for (const k of KIOSKS) {
    const at = counter(k);
    markers.add({ x: at.x, y: at.y, colour: '#ff8a3d', letter: 'F', low: true, flat: true });
    const open = (): void => shop.open(`${k.food} kiosk`, [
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
  // The garage: drive the taxi onto the mark. Repair mends what knocks did (step 11.4) and sets it upright.
  const garage = placeNamed('garage');
  markers.add({ x: garage.x, y: garage.y, colour: '#4fa3e0', letter: 'G', low: true });
  /** The car being driven, if its paint can be changed (a car of the street, not a bus). */
  const paintable = (): CarParts | null => {
    const parts = driving.stage === 'driving' ? driving.car?.parts : null;
    return parts && world.life.cars.paintable(parts as CarParts) ? (parts as CarParts) : null;
  };
  const noCar = (): string | null => (driving.stage === 'driving' ? null : 'Drive a car onto the mark first.');
  /** Step S1.5: a repair costs by what is wrong: so much for a car worn right down, and so much a flat tyre. */
  const REPAIR = { whole: 40, tyre: 4, least: 1 };
  const repairPrice = (): number => {
    const car = driving.stage === 'driving' ? driving.car : null;
    return car ? Math.max(REPAIR.least, Math.round((1 - car.condition) * REPAIR.whole) + REPAIR.tyre * car.flat.filter(Boolean).length) : REPAIR.least;
  };
  const openGarage = (): void => shop.open('Garage', [
    { label: 'Repair', price: repairPrice(), blocked: () => noCar() ?? (driving.car!.condition >= 1 && !driving.car!.flat.includes(true) ? 'There is nothing wrong with it. Yet.' : null), buy: () => {
      const car = driving.car!, o = car.object.position;
      car.repair();
      driving.place(o.x, world.heightAt(o.x, o.z) + 0.6, o.z, car.heading);
      return 'Repaired. It drives like new. Well. Like it did.';
    } },
    { label: 'Respray', price: 25, blocked: () => noCar() ?? (paintable() ? null : 'That one cannot be resprayed here.'), buy: () => {
      const parts = paintable()!, was = world.life.cars.paintOf(parts);
      let next = Math.floor(Math.random() * (CAR_PAINTS.length - 1));
      if (next >= was) next++;
      world.life.cars.repaint(parts, next);
      return `Resprayed ${CAR_PAINTS[next]}.`;
    } },
  ], driving.stage === 'driving' ? 'The mechanic looks at the car, then at you.' : 'Bring a car, not your feet.');
  actions.add({ x: garage.x, y: garage.y, reach: 7, inCar: true, label: 'garage', act: openGarage });

  // ---------------------------------------------------------------- input
  const held = new Set<string>();
  const input: MoveInput = { forward: 0, right: 0, run: false, jump: false };
  /** Extra input set from outside (used for automated checks). */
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
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    // (The hour is the shift's own unless the address holds it: then the brackets move it.)
    if (e.code === 'BracketRight' && skyHeld) atmosphere.setTime(atmosphere.hours + 1);
    if (e.code === 'BracketLeft' && skyHeld) atmosphere.setTime(atmosphere.hours - 1);
    if (!playing) return;
    // A list to pick from (Retry or Leave) takes every key while it is up.
    if (words.key(e)) { e.preventDefault(); return; }
    // The shop's list takes E, Esc and the number keys while it is open.
    if (shop.key(e)) { e.preventDefault(); return; }
    // The day's screen waits for Enter and lets nothing else through.
    if (day?.key(e)) { e.preventDefault(); return; }
    if (e.code === 'KeyE' && !e.repeat) {
      const a = actions.at(character.position.x, -character.position.z, driving.stage === 'driving');
      if (a && (driving.stage === 'foot' || (a.inCar && driving.stage === 'driving'))) { shopAt.copy(character.position); a.act(); }
      else void identify();
    }
    if (playing && (talk?.key(e) || events?.key(e) || rides?.key(e) || taxiApp?.key(e))) return;
    if (e.code === 'KeyG' && !e.repeat) driving.toggle();
    if (e.code === 'KeyP' && !e.repeat) words.togglePhone();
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
      for (const id of ['hud', 'aim', 'money', 'minimap', 'help-hint']) $(id).hidden = !hudVisible;
      carShown = '?';
      if (!hudVisible) $('help').hidden = true;
      document.body.classList.toggle('bare', !hudVisible);
    }
    const v = e.key.length === 1 ? views[viewKeys.indexOf(e.key)] : undefined;
    if (v) place(v.x, v.y, v.heading);
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());
  canvas.addEventListener('click', () => {
    if (document.pointerLockElement !== canvas) void canvas.requestPointerLock();
  });
  // Before the mouse belongs to the game, dragging looks around.
  let dragging = false;
  canvas.addEventListener('mousedown', (e) => { if (e.button === 0 && document.pointerLockElement !== canvas) dragging = true; });
  window.addEventListener('mouseup', () => { dragging = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas || dragging) follow.rotate(e.movementX * 0.0026, e.movementY * 0.0026);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    follow.zoom(Math.exp(e.deltaY * 0.0015));
  }, { passive: false });

  /** The number keys: the manifest's views, then the garage. */
  const views = [...manifest.places, ...PLACES];
  /** The key of each view: the garage keeps `-` however many places there are; a place past the keys is only in the list. */
  const viewKeys = views.map((_, i) => (i >= manifest.places.length ? '-'[i - manifest.places.length] : '1234567890='[i]) ?? '');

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
  // The neighbourhood the player is in (Vake, Vera, Mtatsminda, the Old Town); between and beyond them, the last one entered stays named.
  const areas = (manifest.areas ?? []).map((a) => ({ name: a.name, ring: Array.from({ length: a.ring.length / 2 }, (_, i) => [a.ring[2 * i], a.ring[2 * i + 1]] as [number, number]) }));
  let areaName = manifest.district.name;
  const districtEl = $('district');
  const nameArea = (x: number, y: number): void => {
    areaName = areas.find((a) => pointInRing([x, y], a.ring))?.name ?? areaName;
    const text = `${areaName.ka} · ${areaName.en}`;
    if (districtEl.textContent !== text) districtEl.textContent = text;
  };
  districtEl.textContent = `${areaName.ka} · ${areaName.en}`;
  $('credits').textContent = `${manifest.credits} Textures: Poly Haven (CC0).`;
  // Models made on Meshy's free plan are CC BY 4.0: each animal's and car's maker is named here (see public/animals/<id>/animal.json, public/vehicles/<id>/vehicle.json).
  const carCredits = [...new Set(world.life.cars.credits)];
  if (carCredits.length) $('credits').textContent += ` Cars: ${carCredits.join('; ')}.`;
  if (manifest.models?.length) $('credits').textContent += ' Sculptures: made with Meshy AI (meshy.ai), CC BY 4.0.';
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
  const limitEl = $('limit');
  /** Step T1.4: the limit of the street the taxi is on, km/h (0: none known), looked up a few times a second and kept for a while through junctions and yards. */
  let limit = 0, limitIn = 0, limitLost = 0;
  const promptEl = $('prompt'), speedEl = $('speed'), promptKey = $('prompt-key'), promptText = $('prompt-text');
  const actKey = $('act-key'), actText = $('act-text');
  let promptShown = '', carShown = '';
  const carStateEl = $('car-state'), carFill = $('car-fill'), carNote = $('car-note');
  $('views').replaceChildren(...views.map((v, i) => {
    const b = document.createElement('button');
    b.textContent = `${viewKeys[i]} ${v.name}`.trim();
    b.onclick = () => place(v.x, v.y, v.heading);
    return b;
  }));

  // For checking the game from the browser console or automated tests.
  Object.assign(window, { game: { arrivals, sound, carSound, streetSound, smoke, world, ropeways, character, follow, atmosphere, auto, place, renderer, scene, camera, inspector, driving, physics, population, money, actions, minimap, markers, router, words, shop, rides, taxiApp, talk, events, hails, day, career, battery, rules, rain, damages, quality: { auto: autoQuality, lower, cars: carDetail, get level() { return quality; } }, get taxi() { return taxi; }, save: { begin, keep, get progress() { return progress; }, newGame: () => newGame(spawn, atmosphere.hours) } } });

  // ---------------------------------------------------------------- loop
  const timer = new THREE.Timer();
  let frames = 0, fpsTime = 0, fps = 0, hudTime = 0;
  msg.textContent = 'Loading the streets around you…';
  /** The line of counts shown with ?debug, and put in the performance report. */
  const perfLine = (): string => {
    const info = renderer.info.render, p = character.position;
    const hh = Math.floor(atmosphere.hours), mm = String(Math.round((atmosphere.hours - hh) * 60)).padStart(2, '0');
    return `${fps.toFixed(0)} fps · ${quality} · ${(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL'} · ${(info.triangles / 1000).toFixed(0)}k triangles · ${info.drawCalls} draws · ${world.loadedTiles} tiles${population ? ` · ${population.counts.cars} cars, ${population.counts.buses} buses, ${population.counts.walkers} people, ${population.counts.dogs} dogs` : ''} · ${Math.round(p.y)} m · ${hh}:${mm}${character.speedScale === 1 ? '' : ` · speed ×${character.speedScale}`}`;
  };
  renderer.setAnimationLoop(() => {
    times.begin();
    timer.update();
    const dt = Math.min(timer.getDelta(), 1 / 20);
    const key = (c: string): number => (held.has(c) ? 1 : 0);
    input.forward = key('KeyW') - key('KeyS') + auto.forward;
    input.right = key('KeyD') - key('KeyA') + auto.right;
    input.run = held.has('ShiftLeft') || held.has('ShiftRight') || auto.run;
    input.jump = held.has('Space') || auto.jump;
    // At the start screen, or with a list open: nothing the player presses does anything.
    if (shop.isOpen && character.position.distanceTo(shopAt) > 9) shop.close();
    if (!playing || shop.isOpen || words.choosing || day?.showing) { input.forward = input.right = 0; input.run = input.jump = false; }
    follow.rotate((key('ArrowRight') - key('ArrowLeft')) * 1.8 * dt, (key('ArrowUp') - key('ArrowDown')) * 1.2 * dt);

    const p = character.position;
    const car = driving.stage === 'driving' ? driving.car : null;
    if (car) {
      // At speed the streets ahead are asked for a little early.
      const v = car.body.linvel();
      world.update(p.x + v.x * 1.5, p.z + v.z * 1.5);
    } else world.update(p.x, p.z);
    if (!arrivals.opened && world.groundState(p.x, p.z) !== 'pending') openArrivals();
    placeTaxi();
    population?.update(dt, camera);
    kiosks.update();
    sculptures.update();
    ropeways.update(dt);
    leash();
    if (!rides) driving.hold = false;
    rides?.update(dt);
    battery.update(dt, taxi, driving.stage === 'driving' && driving.car === taxi, playing && hudVisible);
    // The car stands while it charges.
    if (battery.charging) driving.hold = true;
    // (Before the day: a fine still on its way when the shift ends comes at once, so that it is in the day's summary.)
    if (playing) rules?.update(dt, driving.stage === 'driving' && driving.car === taxi ? taxi : null, !!day?.over);
    if (playing) day?.update(dt);
    if (day && playing && !skyHeld && Math.abs(day.hour - atmosphere.hours) > 0.002) atmosphere.setTime(day.hour);
    // Step S4.3: the rain: seen and heard, the sky grey with it, and the taxi's tyres holding less.
    rain.update(dt, playing && (params.get('rain') === '1' || (!!day?.raining && !day.showing)), camera, driving.stage === 'driving' || driving.stage === 'in');
    if (Math.abs(rain.amount - atmosphere.overcast) > 0.01 || (rain.amount === 0) !== (atmosphere.overcast === 0)) { atmosphere.overcast = rain.amount; atmosphere.setTime(atmosphere.hours); }
    if (taxi) taxi.wet = 1 - (1 - WET_GRIP) * rain.amount;
    // With the day's screen up the taxi stands.
    if (day?.showing) driving.hold = true;
    taxiApp?.update(playing && hudVisible);
    talk?.update(dt);
    events?.update(dt);
    hails?.update(dt);
    driving.update(dt, input, follow.heading);
    driving.step(dt, input);
    const inCar = driving.stage === 'driving' || driving.stage === 'in';
    follow.update(dt, driving.focus, physics, inCar ? driving.car!.collider : character.collider, (x, z) => world.heightAt(x, z), inCar);
    atmosphere.update(camera);
    streetEnvironment?.update();
    world.life.update(camera.position);
    words.update(dt);
    smoke.update(dt, realCars(), camera);
    markers.update(dt, p.x, -p.z, driving.stage === 'driving', car ? car.heading : character.facing);
    if (!bigmap.hidden) { const c = driving.stage === 'driving' ? driving.car : null; minimap.drawBig(bigCanvas, p.x, -p.z, c ? c.heading : character.facing); }
    if (hudVisible) minimap.draw(p.x, -p.z, follow.heading, car ? car.heading : character.facing, car ? Math.abs(driving.kmh) / 3.6 : 0);
    carSound.update(dt, driving.stage, driving.car, driving.stage === 'driving' && held.has('KeyC'));
    streetSound.update(dt, driving.focus, atmosphere.hours, driving.stage === 'driving' || driving.stage === 'in');
    sound.update(camera, driving.focus);
    times.drawBegin();
    renderer.render(scene, camera);
    times.drawEnd();

    const waiting = world.groundState(p.x, p.z) === 'pending' || carsPending;
    if (msg.hidden === waiting) msg.hidden = !waiting;

    // The line at the bottom: the speed while driving, and what G would do right now.
    if (!car) limit = 0;
    else if ((limitIn -= dt) <= 0 && world.nav) {
      limitIn = 0.3;
      const found = world.nav.limitAt(p.x, -p.z, p.y);
      if (found > 0) { limit = Math.max(20, Math.round((found * 3.6) / 10) * 10); limitLost = 0; }
      else if ((limitLost += 0.3) > 5) limit = 0;
    }
    const over = limit > 0 && driving.kmh > limit + 5;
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
    const prompt = hudVisible && playing ? `${speed}|${offer}|${doing}|${limit}|${over}` : '||';
    if (prompt !== promptShown) {
      promptShown = prompt;
      promptEl.hidden = prompt === '||';
      limitEl.hidden = !speed || !limit;
      limitEl.textContent = String(limit);
      speedEl.classList.toggle('over', over);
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

    // The frame rate over a longer count, for lowering the quality (see `autoQuality`). Real time, not the game's: a slow frame is cut short there.
    if (autoQuality.on && playing && !waiting && !document.hidden && !reporting) {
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
      nameArea(p.x, -p.z);
      const s = world.streets.nearest(p.x, -p.z);
      streetEl.textContent = s?.name ?? '';
      streetEnEl.textContent = s?.nameEn ?? '';
      if (debug) spotEl.textContent = `x ${Math.round(p.x)}, y ${Math.round(-p.z)} · facing ${Math.round((((follow.heading * 180) / Math.PI) % 360 + 360) % 360)}°`;
      if (debug) perfEl.textContent = perfLine();
    }
    times.end();
  });
}

start().catch((err) => {
  console.error(err);
  msg.hidden = false;
  msg.textContent = `Could not start: ${err instanceof Error ? err.message : String(err)}`;
});
