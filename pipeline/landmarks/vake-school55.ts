// Public School No. 55, 38 Ilia Chavchavadze Avenue, across the avenue from Mziuri: four storeys round a yard,
// set well back behind planes and cedars. Read from visitors' street photographs of 2018 and 2022 (Google's own
// car has not photographed this stretch); sizes are estimates.
//
// The generator draws the house: cream plaster over a ground storey of banded grey, a light band between them,
// windows in small panes behind white frames, a grey tin roof. By hand: the way in at the east end of the front
// (a terrace a metre above the pavement with steps down to the avenue, the brown double door in its white frame,
// the school's name in letters over it), the cornice, the rainwater pipes, and the railing at the west end.
import { FINISH, MAT, STYLE } from '../../src/shared/facadeStyles.ts';
import type { Pt } from '../../src/shared/geom.ts';
import { block, box, hex, linear, railQuad, shade } from '../lib/buildings.ts';
import { PLINTH } from '../lib/features.ts';
import { faceOf, p3, solidIn } from '../lib/landmarks.ts';
import type { Landmark } from '../lib/landmarks.ts';

const CREAM = hex('#d8ccb0'), WHITE = hex('#e9e6dd'), IRON = hex('#2b2d2e');
const PALE = hex('#d3d0c8'), DOOR = hex('#7b4a2b'), PIPE = hex('#8f918e'), STEP = hex('#5f5c58');
/** Window bays along the avenue front, and which one (counted from the east corner) the door is in. */
const BAYS = 15, DOOR_BAY = 1;
/** The terrace before the door: how far it stands out from the wall, and how far along the front it and its steps run. */
/** The lot rises to the south; the house is seated this far below its average ground, so the terrace is a metre above the avenue's pavement. */
const SINK = 1;
const TERRACE = { out: 3.1, from: 0.25, to: 3.3, stepsTo: 10.6, landing: 1.15 };

const nearest = (ring: Pt[], x: number, y: number): Pt =>
  ring.reduce((best, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(best[0] - x, best[1] - y) ? p : best));

export const school55: Landmark = (f, env, out, generate) => {
  const NE = nearest(f.outer, -2738.1, 1771.5), NW = nearest(f.outer, -2786.2, 1782.0);
  // The avenue front, from its east corner to its west: x runs along it, d out toward the avenue.
  const front = faceOf(NE, NW), fr = front.f, bay = front.len / BAYS;
  const H = (p: Pt): number => env.ground(p[0], p[1]);
  const at = (x: number, d: number): Pt => [fr.o[0] + fr.tx * x + fr.nx * d, fr.o[1] + fr.ty * x + fr.ny * d];
  // The generator counts storeys from the mean ground at the outline's corners, less what the house is sunk.
  const groundLevel = f.outer.reduce((sum, p) => sum + H(p), 0) / f.outer.length - SINK;
  const base = groundLevel + PLINTH, top = groundLevel + f.b.h;
  const doorX = (DOOR_BAY + 0.5) * bay;

  generate({
    look: { style: STYLE.avenue, material: MAT.plaster, wall: CREAM, trim: WHITE, roof: 'hip', roofColor: linear(hex('#8a8e90')), bay },
    finish: FINISH.lattice | FINISH.light,
    doors: [at(doorX, 0)],
    tidy: true,
    sink: SINK,
  });

  // ---- the school's name over the door, in pale letters on the grey
  if (out.signs) {
    const q = p3(fr, doorX, 0.06, 0);
    out.signs.push({ id: -550001, dist: 0, x: q[0], y: q[1], h: base + 2.74, w: 5.6, height: 0.5, nx: fr.nx, ny: fr.ny, name: '55-ე საჯარო სკოლა', kind: 1, colors: ['#9a958c', '#f1efe9'] });
  }

  const detail = out.detail;
  if (!detail) return;

  // ---- cornice under the eaves, all the way round the outside
  const ring = f.outer;
  // Which way round the outline runs decides which side is out.
  let twice = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; twice += a[0] * b[1] - b[0] * a[1]; }
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const face = twice > 0 ? faceOf(a, b) : faceOf(b, a);
    if (face.len < 0.3) continue;
    box(detail, face.f, -0.3, face.len + 0.3, 0, 0.3, top - 0.42, top, WHITE);
    box(detail, face.f, -0.18, face.len + 0.18, 0, 0.16, top - 0.62, top - 0.42, shade(WHITE, 0.94));
  }

  // ---- rainwater pipes down the front, between bays
  for (const k of [3, 6, 9, 12]) {
    const x = k * bay, g = H(at(x, 0.1));
    box(detail, fr, x - 0.06, x + 0.06, 0.03, 0.15, g - 0.2, top - 0.6, PIPE, false);
  }

  // ---- the way in: a terrace at floor level before the easternmost window, and steps down to the avenue before the door
  const T = TERRACE;
  const gOut = Math.min(H(at(T.from, T.out)), H(at(T.stepsTo, T.out)), H(at(T.from, 0.2)), H(at(T.stepsTo, 0.2)));
  const floor = base - 0.02;
  // The terrace: a block of pale render under a grey coping; the bronze group stands on its corner (see props.json).
  block(detail, fr, T.from, T.to, 0, T.out, gOut - 0.5, floor - 0.08, PALE);
  block(detail, fr, T.from - 0.05, T.to, 0, T.out + 0.05, floor - 0.08, floor, shade(PALE, 0.86));
  solidIn(out.solids, fr, T.from, T.to, 0, T.out, gOut - 0.5, floor);
  // The landing before the door, as wide as the steps.
  block(detail, fr, T.to, T.stepsTo, 0, T.landing, gOut - 0.5, floor, STEP);
  solidIn(out.solids, fr, T.to, T.stepsTo, 0, T.landing, gOut - 0.5, floor);
  // Steps from the landing down to the pavement, as many as the height asks for.
  const rise = floor - gOut, count = Math.max(2, Math.round(rise / 0.165)), tread = (T.out - T.landing) / count;
  for (let i = 1; i <= count; i++) {
    const y = floor - (rise * i) / count, d0 = T.landing + tread * (i - 1), d1 = T.landing + tread * i;
    block(detail, fr, T.to, T.stepsTo, d0, d1, gOut - 0.5, y, shade(STEP, i % 2 ? 1.06 : 0.98));
    solidIn(out.solids, fr, T.to, T.stepsTo, d0, d1, gOut - 0.5, y);
  }
  // A low cheek wall closing the far end of the steps.
  block(detail, fr, T.stepsTo, T.stepsTo + 0.3, 0, T.out, gOut - 0.5, floor + 0.3, PALE);
  solidIn(out.solids, fr, T.stepsTo, T.stepsTo + 0.3, 0, T.out, gOut - 0.5, floor + 0.3);

  // ---- the door: two brown leaves in a white frame, with a board either side
  const half = 0.92, headY = floor + 2.3;
  box(detail, fr, doorX - half, doorX + half, 0, 0.05, floor, headY, DOOR);
  box(detail, fr, doorX - 0.015, doorX + 0.015, 0.05, 0.065, floor, headY, shade(DOOR, 0.55));
  for (const side of [-1, 1]) {
    // A panel on each leaf and a handle by the middle.
    box(detail, fr, doorX + side * 0.5 - 0.3, doorX + side * 0.5 + 0.3, 0.05, 0.07, floor + 0.25, floor + 1.95, shade(DOOR, 0.9));
    box(detail, fr, doorX + side * 0.1 - 0.02, doorX + side * 0.1 + 0.02, 0.07, 0.11, floor + 0.95, floor + 1.25, hex('#b9a26a'));
    // The jambs.
    box(detail, fr, doorX + side * (half + 0.11) - 0.11, doorX + side * (half + 0.11) + 0.11, 0, 0.12, floor, headY + 0.2, WHITE);
  }
  box(detail, fr, doorX - half - 0.22, doorX + half + 0.22, 0, 0.14, headY, headY + 0.2, WHITE);
  // Two small lamps over the door.
  for (const side of [-1, 1]) box(detail, fr, doorX + side * 0.28 - 0.06, doorX + side * 0.28 + 0.06, 0.14, 0.22, headY + 0.04, headY + 0.14, hex('#f1ead2'));
  // The boards: the school's on the left as you face the door, the art school's on the right.
  box(detail, fr, doorX + half + 0.42, doorX + half + 0.82, 0, 0.04, floor + 1.2, floor + 1.75, hex('#6f5a2c'));
  box(detail, fr, doorX - half - 0.82, doorX - half - 0.42, 0, 0.04, floor + 1.2, floor + 1.75, hex('#e4e1d8'));
  box(detail, fr, doorX - half - 0.78, doorX - half - 0.46, 0.04, 0.045, floor + 1.26, floor + 1.69, hex('#2f4d7a'));

  // ---- the flag on the pier beside the door, on a short pole standing out from the wall above the ground storey
  {
    const x = (DOOR_BAY + 1) * bay, y = floor + 3.55, red = hex('#c8102e'), cloth = hex('#f2f0ea');
    box(detail, fr, x - 0.02, x + 0.02, 0, 1.3, y + 0.66, y + 0.7, hex('#b9b9b4'));
    box(detail, fr, x - 0.008, x + 0.008, 0.3, 1.26, y, y + 0.66, cloth);
    box(detail, fr, x - 0.012, x + 0.012, 0.3, 1.26, y + 0.29, y + 0.37, red);
    box(detail, fr, x - 0.012, x + 0.012, 0.74, 0.82, y, y + 0.66, red);
    for (const [d, h] of [[0.52, 0.5], [1.04, 0.5], [0.52, 0.16], [1.04, 0.16]]) {
      box(detail, fr, x - 0.012, x + 0.012, d - 0.06, d + 0.06, y + h - 0.015, y + h + 0.015, red);
      box(detail, fr, x - 0.012, x + 0.012, d - 0.015, d + 0.015, y + h - 0.06, y + h + 0.06, red);
    }
  }

  // ---- the west end: an iron railing round the way down to the cellar
  if (out.rail) {
    const x0 = front.len - 8.6, x1 = front.len - 3.4, d1 = 2.1;
    const g = Math.max(H(at(x0, d1)), H(at(x1, d1)));
    railQuad(out.rail, fr, x0, d1, x1, d1, g - 0.15, g + 1.0, IRON, 0);
    railQuad(out.rail, fr, x1, d1, x1, 0.05, g - 0.15, g + 1.0, IRON, 0);
    box(detail, fr, x0, x1, d1 - 0.03, d1 + 0.03, g + 0.98, g + 1.04, IRON);
    box(detail, fr, x1 - 0.03, x1 + 0.03, 0.05, d1, g + 0.98, g + 1.04, IRON);
    for (let k = 0; k <= 4; k++) {
      const x = x0 + ((x1 - x0) * k) / 4;
      block(detail, fr, x - 0.03, x + 0.03, d1 - 0.03, d1 + 0.03, g - 0.3, g + 1.04, IRON);
    }
    solidIn(out.solids, fr, x0, x1, d1 - 0.06, d1 + 0.06, g - 0.3, g + 1.04);
    solidIn(out.solids, fr, x1 - 0.06, x1 + 0.06, 0.05, d1, g - 0.3, g + 1.04);
  }
};
