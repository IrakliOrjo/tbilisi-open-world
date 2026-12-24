// Hand-built buildings of Vake. Each is made from the photographs the owner of
// the project sent, on the outline the map gives; see pipeline/lib/landmarks.ts.
import { FLOOR, GROUND, MAT, STYLE, bayCode } from '../../src/shared/facadeStyles.ts';
import { oriented } from '../../src/shared/geom.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { cap, hex, linear, shade } from '../lib/buildings.ts';
import { ringRegion } from '../lib/clip.ts';
import { PLINTH } from '../lib/features.ts';
import { patch } from '../lib/landmarks.ts';
import type { Footprint } from '../lib/features.ts';
import type { Landmark, Pads, Pits } from '../lib/landmarks.ts';
import type { Bytes4, P3 } from '../lib/mesh.ts';
import { antreHouse } from './vake-antre.ts';
import { chavchavadze37 } from './vake-chavchavadze37.ts';
import { chavchavadze23, chavchavadze23Pits, luiPavilion } from './vake-chavchavadze23.ts';
import { axisPodium } from './vake-axis-podium.ts';
import { czechEmbassy, whiteHouse } from './vake-czech-embassy.ts';
import { hausart } from './vake-hausart.ts';
import { house11 } from './vake-house11.ts';
import { school55 } from './vake-school55.ts';
import { taktakishvili16 } from './vake-taktakishvili16.ts';
import { trinity } from './vake-trinity.ts';
import { tsu1, tsu2, tsu2Dome } from './vake-tsu2.ts';
import { melikishviliWall } from './vera-melikishvili-wall.ts';
import { domedHouse, heroes } from './vera-heroes.ts';
import { artizan, folded, pavilions } from './vera-nikoladze.ts';
import { kostavaWall, kostavaWallPit } from './vera-kostava-wall.ts';
import { blueHall, slatted } from './vera-jugheli.ts';
import { meama, palace, portal, veranda } from './vera-sative.ts';
import { gulf, gulfKiosk, hilton, library } from './vera-kostava-east.ts';
import { shadrevani } from './vera-shadrevani.ts';
import { veraSeated } from './vera-seated.ts';
import { bridgeOfPeace } from './oldtown-bridge-of-peace.ts';
import { philharmonicDeck, philharmonicDrum, philharmonicEdge, philharmonicStairs } from './vera-philharmonic.ts';

/** The window grid stores bay widths in one byte; this is the width that byte really stands for. */
const bayOf = (metres: number): number => 1.5 + (bayCode(metres) * 6) / 255;

/**
 * The dark stone cube beside Liberty Tower, Chavchavadze Avenue 72a.
 * Seen from the avenue: square windows of two sizes scattered over dark stone;
 * the whole street corner hollowed out four storeys high, with a glass wall set
 * back inside; and the east wall leaning outward, so the roof is wider than the foot.
 */
const LEAN = 8; // how far the top of the north-east corner hangs out past its foot, metres
const DEPTH = 7; // how deep the hollow goes in from the avenue
const FIN = 0.6; // thickness of the walls left standing either side of the hollow
const HOLLOW = 0.38; // share of the height the hollow takes

const move = (p: Pt, dir: Pt, d: number): Pt => [p[0] + dir[0] * d, p[1] + dir[1] * d];
const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const span = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
const up = (p: Pt, h: number): P3 => [p[0], p[1], h];
const game = (d: Pt): [number, number, number] => [d[0], 0, -d[1]];

/** Where the cube's corners and its hollow lie on the map. */
function cubePlan(f: Footprint) {
  // The four main corners of the mapped outline, which is taken as the roof.
  const corner = (dx: number, dy: number): Pt => f.outer.reduce((best, p) => (p[0] * dx + p[1] * dy > best[0] * dx + best[1] * dy ? p : best));
  const NW = corner(-1, 1), NE = corner(1, 1), SE = corner(1, -1), SW = corner(-1, -1);
  const middle: Pt = [(NW[0] + NE[0] + SE[0] + SW[0]) / 4, (NW[1] + NE[1] + SE[1] + SW[1]) / 4];
  const northLen = span(NW, NE);
  const east: Pt = [(NE[0] - NW[0]) / northLen, (NE[1] - NW[1]) / northLen]; // along the avenue front
  let north: Pt = [-east[1], east[0]];
  if (north[0] * (NW[0] - middle[0]) + north[1] * (NW[1] - middle[1]) < 0) north = [-north[0], -north[1]];
  // The foot of the leaning corner, and how far along the east wall the back of the hollow lies.
  const NE0 = move(NE, east, -LEAN);
  const sBack = DEPTH / -((SE[0] - NW[0]) * north[0] + (SE[1] - NW[1]) * north[1]);
  const floorRing: Pt[] = [NW, NE0, mix(NE0, SE, sBack), move(NW, north, -DEPTH)];
  return { NW, NE, SE, SW, middle, east, north, NE0, sBack, floorRing };
}

/**
 * The hollow is a level paved forecourt at the height of the avenue's edge. The ground is drawn
 * in pieces several metres across, so it is levelled well beyond the part that can be seen.
 */
const cubePads: Pads = (f, ground) => {
  const { NW, NE0, east, north } = cubePlan(f);
  const end = move(NE0, east, 5), back = DEPTH + 10;
  return [{ ring: [NW, end, move(end, north, -back), move(NW, north, -back)], level: (ground(NW[0], NW[1]) + ground(NE0[0], NE0[1])) / 2 }];
};

const cube: Landmark = (f, env, out) => {
  const { NW, NE, SE, SW, middle, east, north, NE0, sBack, floorRing } = cubePlan(f);
  const grounds = [NW, NE, SE, SW].map((p) => env.ground(p[0], p[1]));
  const g = grounds.reduce((a, b) => a + b, 0) / 4, low = Math.min(...grounds) - 1;
  const H = f.b.h, top = g + H, zv = g + H * HOLLOW, base = g + PLINTH;
  const levels = Math.max(1, Math.round((H - PLINTH) / FLOOR));

  // The east wall: upright at its south end, leaning out by LEAN at the avenue end.
  const eastAt = (s: number, h: number): Pt => mix(mix(NE0, SE, s), mix(NE, SE, s), Math.max(0, (h - g) / H));

  const stone = hex('#827e79'), glassTint = hex('#3b4652');
  const seed = 77;
  const BAY = bayOf(2.5), GLASS_BAY = bayOf(3);
  const scatter: { a: Bytes4; b: Bytes4 } = { a: [STYLE.scatter + 16 * GROUND.blank, seed, 0, 0], b: [levels, bayCode(2.5), MAT.stone, 0] };
  const glass: { a: Bytes4; b: Bytes4 } = { a: [STYLE.curtain + 16 * GROUND.blank, seed, 0, 0], b: [levels, bayCode(3), MAT.flat, 0] };
  const v = (h: number): number => (h - base) / FLOOR;

  /** A flat face through four points given with their heights; `shift` moves the window pattern along so no two walls repeat. */
  const face = (pts: [P3, P3, P3, P3], outward: Pt, shift: number, code = scatter, color = stone, bay = BAY): void => {
    const along = (p: P3): number => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) / bay + shift;
    out.walls.quad(pts[0], pts[1], pts[2], pts[3], game(outward), color, {
      uv: [[along(pts[0]), v(pts[0][2])], [along(pts[1]), v(pts[1][2])], [along(pts[2]), v(pts[2][2])], [along(pts[3]), v(pts[3][2])]], a: code.a, b: code.b,
    });
  };
  const away = (a: Pt, b: Pt): Pt => {
    const n: Pt = [(b[1] - a[1]) / span(a, b), -(b[0] - a[0]) / span(a, b)];
    return n[0] * ((a[0] + b[0]) / 2 - middle[0]) + n[1] * ((a[1] + b[1]) / 2 - middle[1]) < 0 ? [-n[0], -n[1]] : n;
  };
  const upright = (a: Pt, b: Pt, h0: number, h1: number, shift: number): void => face([up(a, h0), up(b, h0), up(b, h1), up(a, h1)], away(a, b), shift);

  // ---- outside
  upright(NW, SW, low, top, 40);
  upright(SW, SE, low, top, 80);
  const eastLen = span(NE0, SE), outEast = away(NE, SE);
  upright(NE0, SE, low, g, 120);
  patch(out.walls, (s, t) => up(eastAt(s, g + H * t), g + H * t), (s, t) => [(s * eastLen) / BAY + 120, v(g + H * t)], [0, 1, 0, 1], [10, 10], game(outEast), stone, scatter);
  // The avenue front above the hollow: wider at the top than at the bottom.
  face([up(NW, zv), up(eastAt(0, zv), zv), up(NE, top), up(NW, top)], north, 0);

  // ---- the hollow
  const west0 = move(NW, east, FIN), westBack = move(west0, north, -DEPTH);
  const eastIn = (s: number, h: number): Pt => move(eastAt(s, h), east, -FIN);
  // West side: the inner face of the wall and its end toward the avenue.
  face([up(west0, low), up(westBack, low), up(westBack, zv), up(west0, zv)], east, 160);
  face([up(NW, low), up(west0, low), up(west0, zv), up(NW, zv)], north, 0);
  // East side: the inner face of the leaning wall and its end.
  const share = (zv - g) / H;
  patch(out.walls, (s, t) => up(eastIn(s, g + H * t), g + H * t), (s, t) => [(s * eastLen) / BAY + 200, v(g + H * t)], [0, sBack, 0, share], [3, 6], game([-east[0], -east[1]]), stone, scatter);
  face([up(eastIn(0, g), low), up(eastAt(0, g), low), up(eastAt(0, zv), zv), up(eastIn(0, zv), zv)], north, 0);
  // The glass wall at the back.
  face([up(westBack, low), up(eastIn(sBack, g), low), up(eastIn(sBack, zv), zv), up(westBack, zv)], north, 0, glass, glassTint, GLASS_BAY);
  // Ceiling and paved floor.
  cap(out.roofs, ringRegion(oriented([NW, eastAt(0, zv), eastAt(sBack, zv), move(NW, north, -DEPTH)], true)), zv, false, linear(shade(stone, 0.55)));
  // The paving lies on the level pad the ground was given under the hollow (see cubePads).
  const floor = env.ground((floorRing[0][0] + floorRing[2][0]) / 2, (floorRing[0][1] + floorRing[2][1]) / 2);
  cap(out.roofs, ringRegion(oriented(floorRing, true)), floor + 0.1, true, linear(hex('#8d8a85')));

  // ---- roof
  cap(out.roofs, ringRegion(oriented([NW, NE, SE, SW], true)), top, true, linear(hex('#4d4b49')));
};

export const landmarks: Record<string, Landmark> = {
  w432717173: cube,
  w1364506213: antreHouse, // 13 Otar Taktakishvili Street, café Antre (Entrée)
  w224228429: house11, // 11 Otar Taktakishvili Street, next to Antre's yard gate
  w1364506200: taktakishvili16, // 16 Otar Taktakishvili Street / 33 Abashidze, across from Antre
  w78390757: chavchavadze23, // 23 Chavchavadze Avenue, beside Mziuri: the open end with the garage ramp
  w1301855525: luiPavilion, // its one-storey pavilion on the park end, the Lui café
  r2233679: school55, // Public School No. 55, 38 Chavchavadze Avenue: the entrance terrace, the door and the name over it
  r17840563: tsu2, // Tbilisi State University, Building 2, 3 Chavchavadze Avenue: tall storeys, the columned porch and steps; Coffeesta before its west end
  w1301595675: tsu2Dome, // its low dome on the roof behind the porch
  ...chavchavadze37, // 37 Chavchavadze Avenue across from Hausart: the old yard houses' gabled roofs and wooden verandas, TESSUTO
  r20084524: axisPodium, // the Axis Towers podium's front on Chavchavadze Avenue: the glass arch, the brands' pier, Carrefour
  w78390125: trinity, // Vake Holy Trinity Church, 37 Chavchavadze Avenue: the cross-domed church; its gates and shrine on the avenue
  w1237381099: whiteHouse, // the little white house with the red roof seen through the Czech Embassy's gate
  w572041280: czechEmbassy, // the Czech Embassy, 37 Chavchavadze Avenue: louvres and antenna; its gate, guard booth, flags and bicycle stand on the avenue
  w1144545919: hausart, // Hausart Plaza, 60b Chavchavadze Avenue: the tower over the east part of its glass base, in its three bands
  r17840557: tsu1, // Tbilisi State University, Building 1, 1 Chavchavadze Avenue: grey stone ground storey, cream blocks above
  r18129600: philharmonicDrum, // Tbilisi Concert Hall, 1 Melikishvili Avenue: the glass drum under its disc of a roof
  r18129601: philharmonicStairs, // its stair tower
  r18129593: philharmonicDeck, // the deck it stands on, level with the avenue
  r18129594: philharmonicEdge, // the deck's edge over Kostava Street
  w1241446975: melikishviliWall, // the stone wall with shops in its arches, Melikishvili Avenue at Petriashvili Street
  w1237077709: kostavaWall, // the retaining wall by Kostava Street, where the map has a shed
  w189826190: library, // the Technical Library, 47 Kostava Street: concrete fins over a row of shops
  r7658964: hilton, // the Hilton on Kostava Street, still in its scaffolding
  w1167371837: gulf, // the Gulf filling station on Kostava Street: canopy, pumps, price board
  w1445866456: gulfKiosk, // its kiosk
  ...heroes, // the Heroes Memorial in the middle of Heroes' Square
  w802127545: domedHouse, // 6 Makharadze Street, the cream house with the domed tower above the square
  w281484246: artizan, // the Artizan hotel, 14 Nikoladze Street: brick fins over a glass ground floor (its front runs on over w281484245)
  w198115924: folded, // the white building beside it, its panels folded down to the pavement
  w1236714770: pavilions, // 1 Varaziskhevi Street: the restaurants' pavilions of dark brick
  w265042863: blueHall, // Jugheli Street: the blue hall with slanted concrete fins
  w189826206: slatted, // Jugheli Street: the white building with brown slats across its windows
  w264901967: veranda, // VeraNda, Sative Street: the sixteen-storey tower with the pale pier
  w58071221: palace, // Vere Basketball Palace, Sative Street: rough grey walls under a low metal cone
  w1032465226: portal, // Portal, the filling station on the embankment under the cliff
  w1530165998: meama, // Meama's container kiosk beside it
  ...veraSeated, // houses on the uphill side of Melikishvili Avenue, let down to its pavement
  w1207561125: bridgeOfPeace, // the Bridge of Peace, Erekle II Lane to Rike Park: deck, stairs, steel wave and glass
  w1079435996: shadrevani, // Shadrevani, 1 Petriashvili Street: the brick garden wall along the street
};

/** Ground a landmark needs levelled before anything is built on it. */
export const pads: Record<string, Pads> = {
  w432717173: cubePads,
};

/** Holes in the ground a landmark digs: the ground is left out there and the landmark draws what is in the hole. */
export const pits: Record<string, Pits> = {
  w78390757: chavchavadze23Pits,
  w1237077709: kostavaWallPit,
};
