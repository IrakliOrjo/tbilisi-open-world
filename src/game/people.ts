// Step 16.1: the named people of the story (the plan's story tab, "Characters"), in one list. Each has a folder name
// under public/characters. When the folder is there, they are their own model; until it is, they wear the stand-in's
// body in colours and a build of their own, under their name, so a mission can use them before the model arrives. The
// model swaps in by itself: add it with `npm run add:character -- <file> --name <id> --keep`.
import * as THREE from 'three/webgpu';
import { SKINS, HAIRS } from './crowd.ts';
import { STAND_IN, hasCharacter, loadFigure } from './figure/load.ts';
import type { Figure } from './figure/load.ts';
import { GIZHA, LASHA, markParts, putOn } from './outfit.ts';
import type { Dress } from './outfit.ts';

export interface Person {
  /** The folder under public/characters, and the name missions call them by. */
  id: string;
  name: string;
  /** The name as the game's talk shows it. */
  ka: string;
  /** The first mission they are seen in. */
  from: number;
  /** What they wear as a stand-in. */
  dress: Dress;
}

const d = (shirt: string, trousers: string, skin: number, hair: string, size: number, more: Partial<Dress> = {}): Dress => ({ shirt, trousers, skin: SKINS[skin], hair, shortSleeves: false, size, ...more });

export const PEOPLE: Person[] = [
  { id: 'georgian', name: 'Sandro', ka: 'სანდრო', from: 1, dress: d('#22324a', '#2f3f5c', 1, HAIRS[0], 1) },
  { id: 'gizha', name: 'Gizha', ka: 'გიჟა', from: 1, dress: GIZHA },
  { id: 'lasha', name: 'Lasha', ka: 'ლაშა', from: 1, dress: LASHA },
  { id: 'tako', name: 'Tako', ka: 'თაკო', from: 4, dress: d('#3f5a78', '#3f5a78', 0, HAIRS[1], 0.96) },
  { id: 'temo', name: 'Temo dzia', ka: 'თემო ძია', from: 1, dress: d('#4a4338', '#2c2a28', 1, '#3a3a3c', 0.97, { wide: 0.94 }) },
  // Heavy; a polo shirt.
  { id: 'rezo', name: 'Rezo "Lombardi"', ka: 'რეზო', from: 2, dress: d('#7a2230', '#22252b', 1, HAIRS[4], 1, { wide: 1.2, shortSleeves: true }) },
  // Very large; a leather jacket a size too small.
  { id: 'bondo', name: 'Bondo', ka: 'ბონდო', from: 1, dress: d('#2a2019', '#1c1d21', 0, HAIRS[0], 1.08, { wide: 1.14 }) },
  // A cheap suit.
  { id: 'kakha', name: 'Major Kakha', ka: 'კახა', from: 9, dress: d('#5c5f66', '#5c5f66', 1, HAIRS[1], 1) },
  // A padded vest, pale trousers, white trainers.
  { id: 'zaza', name: 'Zaza Mkheidze', ka: 'ზაზა', from: 5, dress: d('#1e2f45', '#c9c3b5', 0, HAIRS[2], 1.02, { shoes: '#f1f1ee' }) },
  { id: 'nika', name: 'Nika', ka: 'ნიკა', from: 13, dress: d('#20242c', '#20242c', 0, HAIRS[0], 0.99, { wide: 0.94 }) },
  // Tall, silver hair, a long dark coat.
  { id: 'otar', name: 'Batoni Otar', ka: 'ბატონი ოთარი', from: 17, dress: d('#17181c', '#17181c', 0, '#c9c9c4', 1.04, { wide: 0.96 }) },
  // A cardigan over a house dress.
  { id: 'nana', name: 'Nana', ka: 'ნანა', from: 1, dress: d('#8a5a6a', '#5c6e7a', 0, HAIRS[2], 0.93) },
  // Small; a house coat, and a headscarf where the hair is.
  { id: 'tsitso', name: 'Tsitso deida', ka: 'ციცო დეიდა', from: 1, dress: d('#6a5a8a', '#6a5a8a', 1, '#d9cfc0', 0.86) },
  // Sandro's grandmother (the chairs story): tiny and upright; a dark blue dress, white hair.
  { id: 'bebo', name: 'Bebo', ka: 'ბებო', from: 1, dress: d('#26304a', '#26304a', 0, '#e8e6e0', 0.84) },
  // Round; a fishing vest with many pockets.
  { id: 'vano', name: 'Vano "Bagazhniki"', ka: 'ვანო', from: 7, dress: d('#7a7355', '#3a3d33', 2, HAIRS[5], 0.97, { wide: 1.22, shortSleeves: true }) },
];

export function person(id: string): Person | undefined {
  return PEOPLE.find((p) => p.id === id);
}

/**
 * The figure of a character by folder name. One of the named people whose folder is not there yet comes as the
 * stand-in in their own colours (`report.standIn`); anybody else without a folder is an error, as before.
 */
export async function loadPerson(id: string): Promise<Figure> {
  const who = person(id);
  if (!who || id === STAND_IN || await hasCharacter(id)) return loadFigure(id);
  const figure = await loadFigure(STAND_IN);
  markParts(figure);
  putOn(figure.object, who.dress);
  const r = figure.report;
  r.id = id;
  r.name = who.name;
  r.height *= who.dress.size;
  r.standIn = true;
  delete r.credit;
  r.notes.push(`There is no public/characters/${id} yet, so this is the stand-in's body in ${who.name}'s colours.`);
  return figure;
}

/** A name on a small plate, to float `height` metres over the feet of a stand-in. It always faces the camera. */
export function nameTag(text: string, height: number): THREE.Sprite {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!;
  const font = '600 44px system-ui, sans-serif';
  c.font = font;
  canvas.width = Math.ceil(c.measureText(text).width) + 40;
  canvas.height = 64;
  c.fillStyle = 'rgba(20, 24, 30, 0.72)';
  c.beginPath();
  c.roundRect(0, 0, canvas.width, canvas.height, 18);
  c.fill();
  c.font = font;
  c.fillStyle = '#ffffff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  tag.scale.set((0.2 * canvas.width) / canvas.height, 0.2, 1);
  tag.position.y = height + 0.22;
  return tag;
}
