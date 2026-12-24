// Step 3.3: parked cars. Three simple body shapes built here in code, painted
// in the colours Tbilisi streets are full of, each with a Georgian number
// plate. All the cars of a body shape are drawn in one go.
// Step 6.1 adds the car you drive: the same body with its wheels as separate
// parts, so they can turn and steer.
import * as THREE from 'three/webgpu';
import { abs, floor, mix, mod, normalGeometry, normalLocal, normalize, positionGeometry, positionLocal, sin, step, texture, time, transformNormalToView, uniformArray, uv, varying, vec2, vec3 } from 'three/tsl';
import { facadeLight } from './facade.ts';
import { Pool, Shape, farness, ia, ib, paint, randomStream, rgb, tipped, turned } from './instancing.ts';
import type { Rgba, V3 } from './instancing.ts';
import { glassLayer, openUp, sitHeight } from './glass.ts';
import type { Glass } from './glass.ts';
import { lit } from './light.ts';
import { ModelCar } from './modelCars.ts';
import { BODY_BUS, BODY_GERMAN, BODY_MINIBUS, BODY_OLD, BODY_TIPPER, BODY_TOW, BODY_VAN, CODE_KINDS, POLICE_PAINT, POLICE_SHARE, isBus, kindPaint } from './trafficSim.ts';
export { POLICE_PAINT } from './trafficSim.ts';
import { CARS, FIRST, arrive } from './arrivals.ts';
import { carDetail, loadVehicle } from './vehicles.ts';
import type { VehicleKind, VehicleModel } from './vehicles.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const RANGE = 280;
/**
 * Step O3.1: the model of a kind of car is fetched when one of that kind is this near the camera (m). Until it is there
 * the car is drawn as the kind drawn in code that is nearest to it in size (`standIn`), and it changes only where
 * nobody would see it: out of view, or further off than `change`.
 */
const COMING = { near: 160, change: 90 };
// Nine car colours, then the liveries of the city's buses: blue, green, and the blue of the minibuses (BUS_PAINTS in buses.ts);
// then the patrol car's (step 11.5): white, with a dark blue band along each side and a light bar on the roof; then the yellow of
// tow trucks and old marshrutkas and a builder's orange (YELLOW_PAINT, ORANGE_PAINT).
/** How many of PAINTS are car colours (the rest are bus liveries), and what they are called. */
export const CAR_PAINTS = ['white', 'silver', 'grey', 'black', 'dark blue', 'dark red', 'dark green', 'beige', 'pale blue'];
const PAINTS = ['#e9e9e6', '#b9bcc0', '#6d7074', '#17181a', '#1e2f4d', '#8e1b1b', '#23402f', '#b5a88a', '#7fa3c7', '#2a78bd', '#5c9f34', '#2e88ad', '#eeeeea', '#d9a51f', '#e2771c'];
const BAND = new THREE.Color('#1d3c86');
const PLATE_COLUMNS = 2, PLATE_ROWS = 8;

interface Body {
  /** Sections along the car from nose to tail: where, half-width, underside, top of the metal. */
  sections: [z: number, half: number, bottom: number, top: number][];
  /** The glasshouse: windscreen foot, roof front, roof back, rear window foot, each [z, height]; half-widths at the waist and roof. */
  cabin: { a: [number, number]; b: [number, number]; c: [number, number]; d: [number, number]; waist: number; roof: number };
  wheel: number;
  axles: [number, number];
}
/**
 * Half-length, half-width and height of each body, for the thing you bump into: the three cars, the bus and the minibus,
 * then Phase 11's kinds drawn in code (old saloon, German saloon, van, tow truck, tipper; see trafficSim.ts).
 */
export const CAR_SIZE: [number, number, number][] = [[2.25, 0.9, 1.42], [2.0, 0.88, 1.47], [2.3, 0.94, 1.7], [6, 1.27, 3.05], [3.45, 1.02, 2.62],
  [2.05, 0.82, 1.44], [2.38, 0.9, 1.43], [2.95, 1.0, 2.45], [3.25, 1.05, 2.5], [4.0, 1.25, 2.8]];
/** The cars, by body number. */
const BODIES: Record<number, Body> = {
  0: { // saloon
    sections: [[-2.25, 0.78, 0.27, 0.68], [-2.1, 0.87, 0.22, 0.79], [-1.0, 0.89, 0.2, 0.93], [0.9, 0.89, 0.2, 0.97], [1.9, 0.87, 0.22, 0.96], [2.25, 0.8, 0.28, 0.86]],
    cabin: { a: [-1.0, 0.93], b: [-0.25, 1.44], c: [0.75, 1.44], d: [1.6, 0.96], waist: 0.85, roof: 0.68 },
    wheel: 0.31, axles: [-1.4, 1.35],
  },
  1: { // hatchback
    sections: [[-2.0, 0.76, 0.27, 0.7], [-1.85, 0.85, 0.22, 0.8], [-0.9, 0.87, 0.2, 0.94], [1.45, 0.87, 0.2, 0.98], [1.9, 0.85, 0.24, 0.96], [2.0, 0.8, 0.3, 0.88]],
    cabin: { a: [-0.88, 0.94], b: [-0.15, 1.48], c: [1.3, 1.46], d: [1.92, 0.97], waist: 0.83, roof: 0.67 },
    wheel: 0.3, axles: [-1.25, 1.25],
  },
  2: { // tall four-by-four
    sections: [[-2.3, 0.82, 0.34, 0.86], [-2.15, 0.91, 0.3, 0.98], [-1.0, 0.94, 0.28, 1.08], [1.7, 0.94, 0.28, 1.1], [2.18, 0.91, 0.32, 1.06], [2.3, 0.85, 0.38, 0.96]],
    cabin: { a: [-0.98, 1.08], b: [-0.22, 1.7], c: [1.66, 1.68], d: [2.18, 1.08], waist: 0.9, roof: 0.73 },
    wheel: 0.37, axles: [-1.42, 1.42],
  },
  // Step 11.1, until their models come: a small boxy saloon of the seventies, narrow, flat-sided, upright glass, a flat bonnet and boot.
  [BODY_OLD]: {
    sections: [[-2.05, 0.74, 0.3, 0.72], [-1.97, 0.8, 0.26, 0.81], [-0.95, 0.81, 0.24, 0.84], [0.95, 0.81, 0.24, 0.86], [1.96, 0.8, 0.26, 0.86], [2.05, 0.76, 0.31, 0.83]],
    cabin: { a: [-0.86, 0.85], b: [-0.32, 1.43], c: [0.84, 1.43], d: [1.22, 0.87], waist: 0.77, roof: 0.67 },
    wheel: 0.29, axles: [-1.25, 1.17],
  },
  // An old German saloon of the eighties: long and square, a long bonnet, a high deck at the back.
  [BODY_GERMAN]: {
    sections: [[-2.38, 0.8, 0.28, 0.7], [-2.26, 0.87, 0.23, 0.8], [-1.1, 0.88, 0.21, 0.88], [1.0, 0.88, 0.21, 0.92], [2.16, 0.87, 0.23, 0.93], [2.38, 0.82, 0.29, 0.86]],
    cabin: { a: [-1.06, 0.88], b: [-0.32, 1.42], c: [0.82, 1.42], d: [1.56, 0.93], waist: 0.84, roof: 0.7 },
    wheel: 0.31, axles: [-1.45, 1.35],
  },
};

// The fourth colour number says what a surface is: 1 body paint, 0.5 glass, 0.1 a headlamp, 0.2 a tail lamp, 0.3 and 0.4 the
// red and blue halves of a patrol car's light bar, 0 anything else.
const PAINT: Rgba = [1, 1, 1, 1], GLASS: Rgba = [0.03, 0.04, 0.05, 0.5];
const BEACON_RED = rgb('#5e0b0b', 0.3), BEACON_BLUE = rgb('#0b1d5e', 0.4);
const TRIM = rgb('#1b1c1e'), TYRE = rgb('#121212'), HUB = rgb('#6f7275'), LIGHT = rgb('#e6e4d8', 0.1), RED = rgb('#7a0f0f', 0.2);

/** How far the middle of a tyre sits inside the widest part of the body. */
const WHEEL_INSET = 0.094, TYRE_HALF = 0.106, WHEEL_SIDES = 12;

/** What the driving code needs to know about a body: where its wheels are. Lengths in metres, nose towards -z. */
export interface CarShape {
  halfLength: number; halfWidth: number; height: number; wheel: number; axles: [front: number, rear: number]; track: number;
  /** How far behind the middle of the car the driver sits. */
  seat: number;
  /** Step 12.5: where the glass is (glass.ts), how high a seated figure's feet are, and how far back the rear seats are (null: none). */
  glass: Glass;
  sit: number;
  rear: number | null;
}

/** The rear seats sit this far behind the front ones, when the glasshouse reaches that far back. */
const REAR_ROW = 0.85;

/** One wheel on its own, centred, with its axle along x: `r` its radius, `half` half its width. */
function wheelModel(r: number, half = TYRE_HALF): THREE.BufferGeometry {
  const s = new Shape();
  const ring = (x: number, rad: number, k: number): V3 => {
    const ang = (k / WHEEL_SIDES) * Math.PI * 2;
    return [x, Math.cos(ang) * rad, Math.sin(ang) * rad];
  };
  for (let k = 0; k < WHEEL_SIDES; k++) {
    const n = k + 1, x = half;
    s.face(ring(-x, r, k), ring(-x, r, n), ring(x, r, n), ring(x, r, k), TYRE);
    // A tyre wall and a hub on both faces, so the same wheel serves either side of the car.
    s.flat([x, 0, 0], ring(x, r, k), ring(x, r, n), TYRE);
    s.flat([x + 0.004, 0, 0], ring(x + 0.004, r * 0.52, k), ring(x + 0.004, r * 0.52, n), HUB);
    s.flat([-x, 0, 0], ring(-x, r, n), ring(-x, r, k), TYRE);
    s.flat([-x - 0.004, 0, 0], ring(-x - 0.004, r * 0.52, n), ring(-x - 0.004, r * 0.52, k), HUB);
  }
  // A dark bar across each hub, so a turning wheel can be seen to turn.
  for (const side of [-1, 1]) {
    const x = side * (half + 0.008), a = r * 0.5, b = r * 0.09;
    if (side > 0) s.face([x, -a, -b], [x, -a, b], [x, a, b], [x, a, -b], TRIM);
    else s.face([x, -a, b], [x, -a, -b], [x, a, -b], [x, a, b], TRIM);
  }
  return s.build();
}

/**
 * `wheels: false` leaves the wheels out (the dark arches behind them stay), for the car that is driven. `bar` adds a
 * light bar on the roof, which the shader shows only on a patrol car.
 */
function carModel(body: Body, wheels = true, bar = false): THREE.BufferGeometry {
  const s = new Shape(), S = body.sections;
  const SILL = 0.15;
  for (let i = 1; i < S.length; i++) {
    const [z0, w0, b0, t0] = S[i - 1], [z1, w1, b1, t1] = S[i];
    for (const side of [-1, 1]) {
      // Each side is a dark sill under a painted panel that leans in a little toward the top.
      const p = (z: number, w: number, y: number, lean: number): V3 => [side * (w - lean), y, z];
      const quad = (a: V3, b: V3, c: V3, d: V3, color: Rgba): void => (side > 0 ? s.face(a, b, c, d, color) : s.face(b, a, d, c, color));
      quad(p(z1, w1, b1, 0), p(z0, w0, b0, 0), p(z0, w0, b0 + SILL, 0), p(z1, w1, b1 + SILL, 0), TRIM);
      quad(p(z1, w1, b1 + SILL, 0), p(z0, w0, b0 + SILL, 0), p(z0, w0, t0, 0.05), p(z1, w1, t1, 0.05), PAINT);
    }
    // Bonnet, boot and the deck under the glass.
    s.face([-(w0 - 0.05), t0, z0], [-(w1 - 0.05), t1, z1], [w1 - 0.05, t1, z1], [w0 - 0.05, t0, z0], PAINT);
  }
  // Nose and tail.
  const [zf, wf, bf, tf] = S[0], [zr, wr, br, tr] = S[S.length - 1];
  s.face([wf, bf, zf], [-wf, bf, zf], [-wf, bf + SILL, zf], [wf, bf + SILL, zf], TRIM);
  s.face([wf, bf + SILL, zf], [-wf, bf + SILL, zf], [-(wf - 0.05), tf, zf], [wf - 0.05, tf, zf], PAINT);
  s.face([-wr, br, zr], [wr, br, zr], [wr, br + SILL, zr], [-wr, br + SILL, zr], TRIM);
  s.face([-wr, br + SILL, zr], [wr, br + SILL, zr], [wr - 0.05, tr, zr], [-(wr - 0.05), tr, zr], PAINT);

  // Glasshouse.
  const { a, b, c, d, waist, roof } = body.cabin;
  // Windscreen, roof, rear window. (Until Phase 6 these three faced inward: the cars had no roof, which only showed from above.)
  s.face([waist, a[1], a[0]], [-waist, a[1], a[0]], [-roof, b[1], b[0]], [roof, b[1], b[0]], GLASS);
  s.face([roof, b[1], b[0]], [-roof, b[1], b[0]], [-roof, c[1], c[0]], [roof, c[1], c[0]], PAINT);
  s.face([roof, c[1], c[0]], [-roof, c[1], c[0]], [-waist, d[1], d[0]], [waist, d[1], d[0]], GLASS);
  // Step 12.5: a dark floor across the foot of the glasshouse, the inside seen through the glass of a real car.
  const floor = Math.max(a[1], d[1]) + 0.012, za = a[0] + ((floor - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), zd = d[0] + ((floor - d[1]) / (c[1] - d[1])) * (c[0] - d[0]);
  s.face([-(waist - 0.03), floor, za], [-(waist - 0.03), floor, zd], [waist - 0.03, floor, zd], [waist - 0.03, floor, za], TRIM);
  for (const side of [-1, 1]) {
    const A: V3 = [side * waist, a[1], a[0]], B: V3 = [side * roof, b[1], b[0]], C: V3 = [side * roof, c[1], c[0]], D: V3 = [side * waist, d[1], d[0]];
    if (side > 0) s.face(D, A, B, C, GLASS); else s.face(A, D, C, B, GLASS);
    // The door pillar.
    const zm = (b[0] + c[0]) / 2 + 0.1, x0 = side * (waist + 0.004), x1 = side * (roof + 0.004), ym = (a[1] + d[1]) / 2;
    const P: [V3, V3, V3, V3] = [[x0, ym, zm + 0.06], [x0, ym, zm - 0.06], [x1, b[1], zm - 0.06], [x1, b[1], zm + 0.06]];
    if (side > 0) s.face(P[0], P[1], P[2], P[3], PAINT); else s.face(P[1], P[0], P[3], P[2], PAINT);
  }

  // Wheels: a tyre, a hub, and the dark arch behind them.
  const SIDES = 12, r = body.wheel;
  for (const z of body.axles) {
    for (const side of [-1, 1]) {
      const half = S[2][1], x1 = side * (half + 0.012), x0 = side * (half - 0.2);
      const ring = (x: number, rad: number, k: number): V3 => {
        const ang = (k / SIDES) * Math.PI * 2;
        return [x, r + Math.cos(ang) * rad, z + Math.sin(ang) * rad];
      };
      for (let k = 0; k < SIDES; k++) {
        const n = k + 1;
        // Tread, tyre wall, hub.
        if (side > 0) {
          if (wheels) {
            s.face(ring(x0, r, k), ring(x0, r, n), ring(x1, r, n), ring(x1, r, k), TYRE);
            s.flat([x1, r, z], ring(x1, r, k), ring(x1, r, n), TYRE);
            s.flat([x1 + 0.004, r, z], ring(x1 + 0.004, r * 0.52, k), ring(x1 + 0.004, r * 0.52, n), HUB);
          }
          s.flat([x1 - 0.006, r, z], ring(x1 - 0.006, r * 1.22, k), ring(x1 - 0.006, r * 1.22, n), TRIM);
        } else {
          if (wheels) {
            s.face(ring(x0, r, n), ring(x0, r, k), ring(x1, r, k), ring(x1, r, n), TYRE);
            s.flat([x1, r, z], ring(x1, r, n), ring(x1, r, k), TYRE);
            s.flat([x1 - 0.004, r, z], ring(x1 - 0.004, r * 0.52, n), ring(x1 - 0.004, r * 0.52, k), HUB);
          }
          s.flat([x1 + 0.006, r, z], ring(x1 + 0.006, r * 1.22, n), ring(x1 + 0.006, r * 1.22, k), TRIM);
        }
      }
    }
  }

  // Lamps, grille and plates sit a hair proud of the nose and tail.
  const e = 0.006, yl = (bf + SILL + tf) / 2 + 0.06;
  for (const side of [-1, 1]) {
    const x0 = side * (wf - 0.36), x1 = side * (wf - 0.06), lo = Math.min(x0, x1), hi = Math.max(x0, x1);
    s.face([hi, yl - 0.06, zf - e], [lo, yl - 0.06, zf - e], [lo, yl + 0.06, zf - e], [hi, yl + 0.06, zf - e], LIGHT);
    const yr = (br + SILL + tr) / 2 + 0.1, r0 = side * (wr - 0.34), r1 = side * (wr - 0.05), rl = Math.min(r0, r1), rh = Math.max(r0, r1);
    s.face([rl, yr - 0.06, zr + e], [rh, yr - 0.06, zr + e], [rh, yr + 0.06, zr + e], [rl, yr + 0.06, zr + e], RED);
  }
  s.face([wf - 0.42, yl - 0.07, zf - e], [-(wf - 0.42), yl - 0.07, zf - e], [-(wf - 0.42), yl + 0.05, zf - e], [wf - 0.42, yl + 0.05, zf - e], TRIM);
  const py = bf + SILL + 0.02;
  s.face([0.26, py, zf - 2 * e], [-0.26, py, zf - 2 * e], [-0.26, py + 0.112, zf - 2 * e], [0.26, py + 0.112, zf - 2 * e], [1, 1, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const ry = br + SILL + 0.04;
  s.face([-0.26, ry, zr + 2 * e], [0.26, ry, zr + 2 * e], [0.26, ry + 0.112, zr + 2 * e], [-0.26, ry + 0.112, zr + 2 * e], [1, 1, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  if (bar) {
    // Across the roof a little ahead of its middle: a dark foot, and a red half on the left and a blue one on the right.
    const { b: rb, c: rc, roof } = body.cabin, z = rb[0] + (rc[0] - rb[0]) * 0.3, y = rb[1], w = roof - 0.08;
    s.box(-w, w, y, y + 0.04, z - 0.14, z + 0.14, TRIM);
    s.box(-w, -0.02, y + 0.04, y + 0.13, z - 0.12, z + 0.12, BEACON_RED);
    s.box(0.02, w, y + 0.04, y + 0.13, z - 0.12, z + 0.12, BEACON_BLUE);
  }
  return s.build();
}

// ---------------------------------------------------------------- buses (step 7.4)

/** A bus or minibus, described from the side. Lengths in metres, nose towards -z, doors on the right (+x). */
interface Coach {
  half: number;
  nose: number;
  tail: number;
  /** Heights: underside, foot of the windows, top of the windows, roof. */
  floor: number;
  waist: number;
  head: number;
  roof: number;
  /** A bonnet in front of the windscreen: how long and how high. Without one the front is flat. */
  bonnet?: [length: number, height: number];
  /** How far the windscreen leans back, and how far its foot sits above the waist. */
  screen: [lean: number, lift: number];
  wheel: number;
  axles: [number, number];
  /** Doors on the right-hand side, each from z to z. */
  doors: [number, number][];
  /** The first and last window along each side. */
  glass: [number, number];
  /** Width of the sign over the windscreen, and where the small number signs go: on the right side (from z, to z) and at the back (from x, to x). None on a van or a truck. */
  sign?: number;
  sideSign?: [number, number];
  backSign?: [number, number];
  /** A box on the roof for the air conditioning: from z to z. */
  pod?: [number, number];
  /** The roof in the body's paint, not pale. */
  paintedRoof?: boolean;
  /** Only the cab of a truck: no lamps, plate or bumper at its back, where the load is. */
  cab?: boolean;
}
const COACHES: Coach[] = [
  { // a 12 m low-floor city bus
    half: 1.27, nose: -6, tail: 6, floor: 0.3, waist: 1.02, head: 2.3, roof: 2.86, screen: [0.14, -0.1], wheel: 0.48, axles: [-3.3, 2.6],
    doors: [[-5.35, -4.1], [-1.05, 0.35], [3.45, 4.7]], glass: [-5.6, 5.5], sign: 1.9, sideSign: [-3.95, -3.3], backSign: [-1.05, -0.45], pod: [-1.2, 3.4],
  },
  { // a minibus: a long van with a high roof
    half: 1.02, nose: -3.45, tail: 3.45, floor: 0.4, waist: 1.28, head: 2.06, roof: 2.62, bonnet: [0.8, 1.02], screen: [0.85, -0.08], wheel: 0.36, axles: [-2.3, 1.45],
    doors: [[-2.42, -1.66], [-1.45, -0.2]], glass: [-2.45, 3.2], sign: 1.3, backSign: [-0.3, 0.3],
  },
];
/** The share of a sign's width that holds the line number; the rest is where the bus is going. */
const SIGN_NUMBER = 0.3;
const SIGN_COLUMNS = 4;
const SIGN_AMBER = new THREE.Color('#ffab1f');
const WHITE = rgb('#e6e6e2'), FRAME = rgb('#101113');

/** A bus, a minibus or a van; `wheels: false` leaves the tyres out (their dark arches stay), for one that is driven or in traffic. */
function coachModel(c: Coach, wheels = true): THREE.BufferGeometry {
  const s = new Shape();
  drawCoach(s, c, wheels);
  return s.build();
}

function drawCoach(s: Shape, c: Coach, wheels: boolean): void {
  /** A four-cornered face that looks the way `out` points, whichever way round its corners were given. */
  const panel = (p: [V3, V3, V3, V3], out: V3, color: Rgba, uv?: [number, number][]): void => {
    const [a, b, , d] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const facing = (uy * vz - uz * vy) * out[0] + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * out[2];
    if (facing >= 0) s.face(p[0], p[1], p[2], p[3], color, uv);
    else s.face(p[0], p[3], p[2], p[1], color, uv && [uv[0], uv[3], uv[2], uv[1]]);
  };
  const UV: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]], NUMBER: [number, number][] = [[0, 0], [SIGN_NUMBER, 0], [SIGN_NUMBER, 1], [0, 1]];
  const w = c.half, e = 0.012;
  // The front, from the bumper up: [z, y] points. Bonnet (if any), windscreen, the band that carries the sign, the roof.
  const z0 = c.nose, bonnet = c.bonnet, foot: [number, number] = bonnet ? [z0 + bonnet[0], c.waist + c.screen[1]] : [z0, c.waist + c.screen[1]];
  const top: [number, number] = [foot[0] + c.screen[0], c.head + 0.06], brow: [number, number] = [top[0] + 0.05, c.roof];
  const front: [number, number][] = bonnet ? [[z0, c.floor], [z0, bonnet[1]], foot, top, brow] : [[z0, c.floor], foot, top, brow];

  // Sides: one painted sheet in the outline of the bus, with the windows, doors and wheels laid on it.
  const outline: [number, number][] = [...front, [c.tail, c.roof], [c.tail, c.floor]];
  for (const side of [-1, 1]) {
    const x = side * w, out: V3 = [side, 0, 0];
    for (let i = 1; i + 1 < outline.length; i++) {
      const [a, b, d] = [outline[0], outline[i], outline[i + 1]];
      const A: V3 = [x, a[1], a[0]], B: V3 = [x, b[1], b[0]], D: V3 = [x, d[1], d[0]];
      const flip = ((B[1] - A[1]) * (D[2] - A[2]) - (B[2] - A[2]) * (D[1] - A[1])) * side < 0;
      if (flip) s.flat(A, D, B, PAINT); else s.flat(A, B, D, PAINT);
    }
    const lay = (za: number, zb: number, ya: number, yb: number, lift: number, color: Rgba, uv?: [number, number][]): void => {
      const xx = side * (w + lift);
      // Corners as seen from outside: on the right-hand side the nose is to the viewer's right.
      const [l, r] = side > 0 ? [zb, za] : [za, zb];
      panel([[xx, ya, l], [xx, ya, r], [xx, yb, r], [xx, yb, l]], out, color, uv);
    };
    lay(c.nose + 0.02, c.tail - 0.02, c.floor, c.floor + 0.13, e, TRIM);
    // Windows in a row, with a pillar between each two; none where a door is.
    const doors = side > 0 ? c.doors : [];
    const [g0, g1] = c.glass, count = Math.max(1, Math.round((g1 - g0) / 1.45)), step = (g1 - g0) / count;
    for (let k = 0; k < count; k++) {
      const a = g0 + k * step + 0.05, b = g0 + (k + 1) * step - 0.05;
      const clear = doors.every(([da, db]) => b < da - 0.02 || a > db + 0.02);
      if (clear) lay(a, b, c.waist, c.head, e, GLASS);
      else {
        // Beside a door only the part of the window that the door leaves.
        let from = a;
        for (const [da, db] of doors) {
          if (db < from || da > b) continue;
          if (da - 0.08 > from + 0.2) lay(from, da - 0.08, c.waist, c.head, e, GLASS);
          from = Math.max(from, db + 0.08);
        }
        if (b > from + 0.2) lay(from, b, c.waist, c.head, e, GLASS);
      }
    }
    for (const [da, db] of doors) {
      lay(da - 0.05, db + 0.05, c.floor + 0.05, c.head + 0.07, e, FRAME);
      const mid = (da + db) / 2, split = db - da > 1 ? 0.03 : 0;
      // Glass nearly to the floor, in two leaves where the door is a double one.
      lay(da + 0.04, mid - split, c.floor + 0.3, c.head, 2 * e, GLASS);
      if (split) lay(mid + split, db - 0.04, c.floor + 0.3, c.head, 2 * e, GLASS);
    }
    if (side > 0 && c.sideSign) lay(c.sideSign[0], c.sideSign[1], c.head + 0.1, c.head + 0.1 + (c.sideSign[1] - c.sideSign[0]) / 1.8, e, [1, 1, 1, 0], NUMBER);
    // Wheels: the dark arch, the tyre, the hub.
    const SIDES = 14, r = c.wheel;
    for (const z of c.axles) {
      const x1 = side * (w + 0.014), x0 = side * (w - 0.3);
      const ring = (xx: number, rad: number, k: number): V3 => {
        const ang = (k / SIDES) * Math.PI * 2;
        return [xx, r + Math.cos(ang) * rad, z + Math.sin(ang) * rad];
      };
      for (let k = 0; k < SIDES; k++) {
        const n = k + 1, arch = side * (w + 0.007), hub = side * (w + 0.02);
        if (side > 0) {
          s.flat([arch, r, z], ring(arch, r * 1.2, k), ring(arch, r * 1.2, n), TRIM);
          if (!wheels) continue;
          s.face(ring(x0, r, k), ring(x0, r, n), ring(x1, r, n), ring(x1, r, k), TYRE);
          s.flat([x1, r, z], ring(x1, r, k), ring(x1, r, n), TYRE);
          s.flat([hub, r, z], ring(hub, r * 0.5, k), ring(hub, r * 0.5, n), HUB);
        } else {
          s.flat([arch, r, z], ring(arch, r * 1.2, n), ring(arch, r * 1.2, k), TRIM);
          if (!wheels) continue;
          s.face(ring(x0, r, n), ring(x0, r, k), ring(x1, r, k), ring(x1, r, n), TYRE);
          s.flat([x1, r, z], ring(x1, r, n), ring(x1, r, k), TYRE);
          s.flat([hub, r, z], ring(hub, r * 0.5, n), ring(hub, r * 0.5, k), HUB);
        }
      }
    }
  }

  // The front, strip by strip up its outline.
  const across = (a: [number, number], b: [number, number], color: Rgba, inset = 0): void =>
    panel([[w - inset, a[1], a[0]], [-(w - inset), a[1], a[0]], [-(w - inset), b[1], b[0]], [w - inset, b[1], b[0]]], [0, 0.35, -1], color);
  front.forEach((p, i) => {
    if (i === 0) return;
    const a = front[i - 1], glass = p === top;
    across(a, p, PAINT);
    // The windscreen sits in the painted frame, a hair proud of it.
    if (glass) panel([[w - 0.09, a[1] + 0.05, a[0] - e], [-(w - 0.09), a[1] + 0.05, a[0] - e], [-(w - 0.09), p[1] - 0.03, p[0] - e], [w - 0.09, p[1] - 0.03, p[0] - e]], [0, 0.35, -1], GLASS);
  });
  // The sign over the windscreen: the line number and where the bus is going.
  if (c.sign) {
    const sw = c.sign / 2, sh = c.sign / 6, sy = (top[1] + brow[1]) / 2, sz = (top[0] + brow[0]) / 2 - 2 * e;
    panel([[sw, sy - sh / 2, sz], [-sw, sy - sh / 2, sz], [-sw, sy + sh / 2, sz], [sw, sy + sh / 2, sz]], [0, 0, -1], [1, 1, 1, 0], UV);
  }
  // Bumper, lamps and a pale plate.
  const lampY = c.floor + 0.42;
  panel([[w, c.floor, z0 - e], [-w, c.floor, z0 - e], [-w, c.floor + 0.2, z0 - e], [w, c.floor + 0.2, z0 - e]], [0, 0, -1], TRIM);
  for (const side of [-1, 1]) {
    const a = side * (w - 0.5), b = side * (w - 0.12), lo = Math.min(a, b), hi = Math.max(a, b);
    panel([[hi, lampY - 0.08, z0 - e], [lo, lampY - 0.08, z0 - e], [lo, lampY + 0.08, z0 - e], [hi, lampY + 0.08, z0 - e]], [0, 0, -1], LIGHT);
    // Tail lamps: upright, at the corners.
    if (!c.cab) panel([[lo, c.floor + 0.6, c.tail + e], [hi, c.floor + 0.6, c.tail + e], [hi, c.floor + 1.05, c.tail + e], [lo, c.floor + 1.05, c.tail + e]], [0, 0, 1], RED);
  }
  panel([[0.26, c.floor + 0.24, z0 - 2 * e], [-0.26, c.floor + 0.24, z0 - 2 * e], [-0.26, c.floor + 0.35, z0 - 2 * e], [0.26, c.floor + 0.35, z0 - 2 * e]], [0, 0, -1], c.sign ? WHITE : [1, 1, 1, 0], c.sign ? undefined : UV);

  // The back: painted, with a window high up, the line number beside it, and a dark bumper.
  const zt = c.tail;
  panel([[-w, c.floor, zt], [w, c.floor, zt], [w, c.roof, zt], [-w, c.roof, zt]], [0, 0, 1], PAINT);
  if (!c.cab) panel([[-w, c.floor, zt + e], [w, c.floor, zt + e], [w, c.floor + 0.2, zt + e], [-w, c.floor + 0.2, zt + e]], [0, 0, 1], TRIM);
  // A truck's cab has a small window at the back; a bus or van a wide one, high up.
  const backGlass = c.cab ? 0.45 : w - 0.12;
  panel([[-backGlass, c.waist + 0.35, zt + e], [backGlass, c.waist + 0.35, zt + e], [backGlass, c.head, zt + e], [-backGlass, c.head, zt + e]], [0, 0, 1], GLASS);
  if (c.backSign) {
    const [bx0, bx1] = c.backSign, bh = (bx1 - bx0) / 1.8, by = c.head + 0.1;
    panel([[bx0, by, zt + 2 * e], [bx1, by, zt + 2 * e], [bx1, by + bh, zt + 2 * e], [bx0, by + bh, zt + 2 * e]], [0, 0, 1], [1, 1, 1, 0], NUMBER);
  }
  // A bus's back plate is plain; a van's carries its number.
  if (!c.cab) panel([[-0.26, c.floor + 0.3, zt + 2 * e], [0.26, c.floor + 0.3, zt + 2 * e], [0.26, c.floor + 0.41, zt + 2 * e], [-0.26, c.floor + 0.41, zt + 2 * e]], [0, 0, 1], c.sign ? WHITE : [1, 1, 1, 0], c.sign ? undefined : UV);

  // Roof, pale against the sun (or painted), and the box on it.
  panel([[-w, c.roof, brow[0]], [w, c.roof, brow[0]], [w, c.roof, zt], [-w, c.roof, zt]], [0, 1, 0], c.paintedRoof ? PAINT : WHITE);
  if (c.pod) s.box(-(w - 0.32), w - 0.32, c.roof, c.roof + 0.24, c.pod[0], c.pod[1], WHITE);
}

// ---------------------------------------------------------------- van and trucks (steps 11.1 and 11.3, until their models come)

/** A plain panel van with a high roof: glass only in the cab doors. */
const VAN: Coach = {
  half: 1.0, nose: -2.95, tail: 2.95, floor: 0.38, waist: 1.18, head: 1.86, roof: 2.45, bonnet: [0.85, 1.08], screen: [0.72, -0.06], wheel: 0.36, axles: [-1.85, 1.81],
  doors: [], glass: [-1.33, -0.4], paintedRoof: true,
};
/** A truck: a flat-fronted cab, and behind it a load on a dark chassis to `tail`, `half` wide, from `bed[0]` up to `bed[1]`. */
interface Truck { cab: Coach; tail: number; half: number; bed: [number, number]; load: 'flatbed' | 'tipper' }
const TRUCKS: Record<'tow' | 'tipper', Truck> = {
  // A light truck with a flat bed to carry a car on, and an amber lamp on the cab.
  tow: {
    cab: { half: 1.0, nose: -3.25, tail: -1.5, floor: 0.55, waist: 1.35, head: 2.08, roof: 2.4, screen: [0.18, -0.05], wheel: 0.4, axles: [-2.25, 1.65], doors: [], glass: [-3.0, -1.65], cab: true, paintedRoof: true },
    tail: 3.25, half: 1.05, bed: [1.0, 1.12], load: 'flatbed',
  },
  // A building-site tipper on two axles: a big cab, and a steel box with ribbed sides.
  tipper: {
    cab: { half: 1.2, nose: -4.0, tail: -2.15, floor: 0.62, waist: 1.5, head: 2.35, roof: 2.75, screen: [0.2, -0.05], wheel: 0.5, axles: [-2.7, 1.9], doors: [], glass: [-3.75, -2.3], cab: true, paintedRoof: true },
    tail: 3.95, half: 1.25, bed: [1.35, 2.6], load: 'tipper',
  },
};
const STEEL = rgb('#45484c'), AMBER = rgb('#e08a12');

function truckModel(t: Truck, wheels = true): THREE.BufferGeometry {
  const s = new Shape(), c = t.cab, r = c.wheel, w = t.half, e = 0.012, z0 = c.tail + 0.12, z1 = t.tail, [y0, y1] = t.bed;
  drawCoach(s, c, wheels);
  // The chassis under the load: two dark rails from under the cab to the tail, and a bumper with the lamps and the plate.
  for (const side of [-1, 1]) s.box(side * 0.55 - 0.09, side * 0.55 + 0.09, r * 0.75, r * 0.75 + 0.24, c.tail - 0.3, z1 - 0.1, TRIM);
  // The frame the load sits on, between the rails and the load.
  s.box(-0.7, 0.7, r * 0.75 + 0.24, y0, z0 + 0.1, z1 - 0.25, TRIM);
  const by = r * 0.55;
  s.box(-(w - 0.1), w - 0.1, by, by + 0.2, z1 - 0.12, z1, TRIM);
  for (const side of [-1, 1]) {
    const a = side * (w - 0.42), b = side * (w - 0.12), lo = Math.min(a, b), hi = Math.max(a, b);
    s.face([lo, by + 0.03, z1 + e], [hi, by + 0.03, z1 + e], [hi, by + 0.17, z1 + e], [lo, by + 0.17, z1 + e], RED);
  }
  s.face([-0.26, by + 0.04, z1 + 2 * e], [0.26, by + 0.04, z1 + 2 * e], [0.26, by + 0.152, z1 + 2 * e], [-0.26, by + 0.152, z1 + 2 * e], [1, 1, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  if (t.load === 'flatbed') {
    // A painted bed with a grey steel top, a headboard behind the cab, a winch at its front.
    s.box(-w, w, y0, y1, z0, z1, PAINT, true);
    s.face([-(w - 0.03), y1 + 0.004, z1], [w - 0.03, y1 + 0.004, z1], [w - 0.03, y1 + 0.004, z0], [-(w - 0.03), y1 + 0.004, z0], STEEL);
    s.box(-(w - 0.05), w - 0.05, y1, c.roof - 0.15, z0, z0 + 0.08, STEEL);
    s.box(-0.3, 0.3, y1, y1 + 0.26, z0 + 0.12, z0 + 0.42, TRIM);
    s.box(-0.35, 0.35, c.roof, c.roof + 0.1, c.tail - 0.5, c.tail - 0.3, AMBER);
  } else {
    // An open steel box: a dark floor, painted walls, and ribs down its sides.
    const th = 0.07, f = y0 + 0.12;
    s.box(-w, w, y0, f, z0, z1, TRIM, true);
    s.box(-w, -w + th, f, y1, z0, z1, PAINT);
    s.box(w - th, w, f, y1, z0, z1, PAINT);
    s.box(-w + th, w - th, f, y1 + 0.12, z0, z0 + th, PAINT);
    s.box(-w + th, w - th, f, y1, z1 - th, z1, PAINT);
    for (let z = z0 + 0.6; z < z1 - 0.3; z += 1.15) {
      s.box(w, w + 0.035, f, y1, z - 0.045, z + 0.045, PAINT);
      s.box(-w - 0.035, -w, f, y1, z - 0.045, z + 0.045, PAINT);
    }
  }
  return s.build();
}

/** Where the driver sits, the glass, and the seats, from a car's glasshouse (step 12.5). */
function cabinOf(b: Body): Pick<CarShape, 'seat' | 'glass' | 'sit' | 'rear'> {
  const { a, b: f, c, d, waist } = b.cabin, seat = f[0] + 0.45, rear = seat + REAR_ROW;
  // (The door pillar, as carModel draws it.)
  const pillar = (f[0] + c[0]) / 2 + 0.1;
  return { seat, glass: { outline: [a, f, c, d], pillars: [[pillar - 0.06, pillar + 0.06]], half: waist }, sit: sitHeight(f[1]), rear: rear < d[0] - 0.15 ? rear : null };
}

/** A kind of vehicle drawn in code: its body with or without its wheels, one wheel by itself, and the shape the driving needs. */
interface Drawn { model: (wheels: boolean) => THREE.BufferGeometry; wheel: () => THREE.BufferGeometry; shape: CarShape }
/** By body number: the cars, the minibus (which is driven, but drawn in traffic as buses are), the van and the trucks. */
const DRAWN: Record<number, Drawn> = {};
for (const [key, b] of Object.entries(BODIES)) {
  const body = Number(key), [halfLength, halfWidth, height] = CAR_SIZE[body];
  DRAWN[body] = {
    model: (wheels) => carModel(b, wheels, body === 0),
    wheel: () => wheelModel(b.wheel),
    shape: { halfLength, halfWidth, height, wheel: b.wheel, axles: b.axles, track: b.sections[2][1] - WHEEL_INSET, ...cabinOf(b) },
  };
}
/** A coach's or truck's tyre: half its width, and how far in from the side its middle is. */
const COACH_TYRE = 0.15, COACH_INSET = 0.143;
const coachShape = (body: number, c: Coach, seat: number): CarShape => {
  const [halfLength, halfWidth, height] = CAR_SIZE[body];
  // The glass: from the windscreen to the last window, between the foot and the top of the windows.
  const front = c.nose + (c.bonnet ? c.bonnet[0] : 0), back = c.cab ? c.tail : c.glass[1];
  const glass: Glass = { outline: [[front, c.waist], [front, c.head], [back, c.head], [back, c.waist]], half: c.half };
  return { halfLength, halfWidth, height, wheel: c.wheel, axles: c.axles, track: c.half - COACH_INSET, seat, glass, sit: Math.max(c.floor, sitHeight(c.head)), rear: c.cab ? null : seat + 1.0 };
};
DRAWN[BODY_MINIBUS] = { model: (wheels) => coachModel(COACHES[1], wheels), wheel: () => wheelModel(COACHES[1].wheel, COACH_TYRE), shape: coachShape(BODY_MINIBUS, COACHES[1], -1.6) };
DRAWN[BODY_VAN] = { model: (wheels) => coachModel(VAN, wheels), wheel: () => wheelModel(VAN.wheel, COACH_TYRE), shape: coachShape(BODY_VAN, VAN, -0.95) };
DRAWN[BODY_TOW] = { model: (wheels) => truckModel(TRUCKS.tow, wheels), wheel: () => wheelModel(TRUCKS.tow.cab.wheel, COACH_TYRE), shape: coachShape(BODY_TOW, TRUCKS.tow.cab, -2.35) };
DRAWN[BODY_TIPPER] = { model: (wheels) => truckModel(TRUCKS.tipper, wheels), wheel: () => wheelModel(TRUCKS.tipper.cab.wheel, COACH_TYRE + 0.03), shape: coachShape(BODY_TIPPER, TRUCKS.tipper.cab, -3.0) };

/** What the driving needs to know of each kind that can be driven, by body number. The buses have none; the model cars add theirs (vehicles.ts). */
export const CAR_SHAPES: CarShape[] = [];
for (const [key, d] of Object.entries(DRAWN)) CAR_SHAPES[Number(key)] = d.shape;

/**
 * The signs the buses carry, one per line and destination: the line number in
 * the left part of each, where it is going in the rest, amber on black like
 * the lit signs on the real buses. Sign 0 is at the bottom left of the sheet.
 * The sheet says only how brightly each point is lit (carMaterial gives it the amber), a quarter of the memory of a coloured one.
 */
function signPicture(signs: readonly { ref: string; to: string }[], rows: number): THREE.DataTexture {
  const W = 384, H = 64, c = document.createElement('canvas');
  c.width = W * SIGN_COLUMNS; c.height = H * rows;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#050505';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  signs.forEach((sign, n) => {
    const x = (n % SIGN_COLUMNS) * W, y = (rows - 1 - Math.floor(n / SIGN_COLUMNS)) * H, split = W * SIGN_NUMBER;
    g.textAlign = 'center';
    g.font = 'bold 52px "DIN Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    g.fillText(sign.ref, x + split / 2, y + H / 2 + 3, split - 10);
    g.textAlign = 'left';
    g.font = '600 30px "Helvetica Neue", "Noto Sans Georgian", system-ui, sans-serif';
    // Only as much of the name as fits: the first part of it says enough.
    const to = sign.to.replace(/\s*\(.*$/, '').replace(/,.*$/, '');
    g.fillText(to, x + split + 6, y + H / 2 + 2, W - split - 14);
  });
  // One number a point, as an amount of light, from the bottom row up.
  const { width, height } = c, drawn = g.getImageData(0, 0, width, height).data, light = new Uint8Array(width * height);
  const amount = Uint8Array.from({ length: 256 }, (_, v) => Math.round(new THREE.Color().setRGB(v / 255, 0, 0, THREE.SRGBColorSpace).r * 255));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) light[(height - 1 - y) * width + x] = amount[drawn[(y * width + x) * 4]];
  const t = new THREE.DataTexture(light, width, height, THREE.RedFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.anisotropy = 4;
  return t;
}

/** A sheet of Georgian number plates: two letters, three digits, two letters, with the flag and GE at the left. */
function platePicture(): THREE.CanvasTexture {
  const W = 256, H = 56, c = document.createElement('canvas');
  c.width = W * PLATE_COLUMNS; c.height = H * PLATE_ROWS;
  const g = c.getContext('2d')!, rand = randomStream(2024);
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const pick = (from: string): string => from[Math.floor(rand() * from.length)];
  for (let row = 0; row < PLATE_ROWS; row++) {
    for (let col = 0; col < PLATE_COLUMNS; col++) {
      const x = col * W, y = row * H;
      g.fillStyle = '#111';
      g.fillRect(x, y, W, H);
      g.fillStyle = '#f4f4f0';
      g.fillRect(x + 3, y + 3, W - 6, H - 6);
      // The flag: a red cross on white with a small cross in each quarter.
      const fx = x + 9, fy = y + 9, fw = 24, fh = 16;
      g.fillStyle = '#fff';
      g.fillRect(fx, fy, fw, fh);
      g.fillStyle = '#d5202a';
      g.fillRect(fx + fw / 2 - 1.5, fy, 3, fh);
      g.fillRect(fx, fy + fh / 2 - 1.5, fw, 3);
      for (const [qx, qy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) g.fillRect(fx + fw * qx - 1.5, fy + fh * qy - 1.5, 3, 3);
      g.fillStyle = '#111';
      g.font = 'bold 15px "Helvetica Neue", Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('GE', fx + fw / 2, y + H - 15);
      const text = `${pick(LETTERS)}${pick(LETTERS)}-${Math.floor(rand() * 1000).toString().padStart(3, '0')}-${pick(LETTERS)}${pick(LETTERS)}`;
      g.font = 'bold 38px "DIN Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
      g.fillText(text, x + 38 + (W - 44) / 2, y + H / 2 + 2, W - 52);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Per car: ia = x, y, z, turn; ib = nose-up tilt, paint number, plate number, lamps (1 lights on, plus 2 braking).
 * A driven car (`live`) is placed like any other object instead, and reads only its paint, plate and lamps.
 */
function carMaterial(plates: THREE.Texture, live = false, columns = PLATE_COLUMNS, rows = PLATE_ROWS, lit_ = false): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  // A patrol car (step 11.5): its light bar is drawn; on any other car the bar is folded away to nothing.
  const isPolice: Node = step(POLICE_PAINT - 0.5, ib.y).mul(step(ib.y, POLICE_PAINT + 0.5));
  const isRed: Node = step(0.27, paint.a).mul(step(paint.a, 0.35)), isBlue: Node = step(0.35, paint.a).mul(step(paint.a, 0.45));
  const local: Node = positionLocal.mul(isRed.add(isBlue).mul(isPolice.oneMinus()).oneMinus());
  if (!live) {
    const shown: Node = step(farness(), RANGE);
    m.positionNode = ia.xyz.add(turned(tipped(local, ib.x), ia.w).mul(shown));
    m.normalNode = transformNormalToView(normalize(varying(turned(tipped(normalLocal, ib.x), ia.w))));
  } else m.positionNode = local;
  const isPaint: Node = step(0.75, paint.a), isGlass: Node = step(0.45, paint.a).mul(isPaint.oneMinus()), isPlate: Node = step(0, uv().x);
  const paints = uniformArray(PAINTS.map((p) => new THREE.Color(p)));
  let coat: Node = (paints as Node).element(ib.y.add(0.5).toInt());
  // The patrol car's band: along both sides, between the sill and the windows. (The car's own shape: positionLocal
  // is where the copy stands once it has been placed.)
  const side: Node = varying(abs(normalGeometry.x)), height: Node = varying(positionGeometry.y);
  coat = mix(coat, vec3(BAND.r, BAND.g, BAND.b), isPolice.mul(step(0.6, side)).mul(step(0.5, height)).mul(step(height, 0.7)));
  const n: Node = ib.z.add(0.5).floor();
  const plateUv: Node = vec2(uv().x.add(mod(n, columns)).div(columns), uv().y.add(floor(n.div(columns))).div(rows));
  let color: Node = mix(paint.rgb, coat, isPaint);
  // Windows show a little of the sky.
  color = mix(color, mix(paint.rgb, facadeLight.sky, 0.16), isGlass);
  const seen: Node = texture(plates, plateUv);
  // (A bus's sheet says only how brightly its signs are lit.)
  const sheet: Node = lit_ ? vec3(SIGN_AMBER.r, SIGN_AMBER.g, SIGN_AMBER.b).mul(seen.r) : seen.rgb;
  color = mix(color, sheet, isPlate);
  m.colorNode = color;
  m.roughnessNode = mix(mix(0.75, 0.32, isPaint), 0.08, isGlass);
  // Lamps: white at the nose when the lights are on; red at the tail, brighter under braking.
  const isHead: Node = step(0.05, paint.a).mul(step(paint.a, 0.15)), isTail: Node = step(0.15, paint.a).mul(step(paint.a, 0.25));
  // ib.w: 1 lights on, plus 2 braking, plus 4 the beacons flashing.
  const flashing: Node = step(3.5, ib.w), lamps: Node = ib.w.sub(flashing.mul(4));
  const braking: Node = step(1.5, lamps), lightsOn: Node = step(0.5, lamps.sub(braking.mul(2)));
  let glow: Node = vec3(1, 0.93, 0.78).mul(isHead.mul(lightsOn).mul(2.6)).add(vec3(1, 0.04, 0.02).mul(isTail.mul(lightsOn.mul(0.55).add(braking.mul(2.4)))));
  // The beacons: red and blue in turn, a double flash each, about twice a second.
  const beat: Node = sin(time.mul(Math.PI * 2 * 2.1)), flick: Node = step(0, sin(time.mul(Math.PI * 2 * 8.4)));
  glow = glow.add(vec3(1, 0.02, 0.01).mul(isRed.mul(step(0, beat)).mul(flick).mul(flashing).mul(3)));
  glow = glow.add(vec3(0.02, 0.12, 1).mul(isBlue.mul(step(beat, 0)).mul(flick).mul(flashing).mul(3.5)));
  // A bus's signs are lit from inside, day and night.
  if (lit_) glow = glow.add(sheet.mul(isPlate).mul(1.5));
  m.emissiveNode = glow;
  lit(m, color);
  // Step 12.5: a real car's glass is drawn by its glass layer, and through it shows the dark inside.
  if (live) openUp(m, isGlass);
  return m;
}

/** 1 where a car drawn in code has glass (its colours say so), as in carMaterial. */
const glassOf = (): Node => step(0.45, paint.a).mul(step(0.75, paint.a).oneMinus());

/**
 * The wheels of the cars in traffic, each one a copy that rolls and steers by itself (step 8.7).
 * Per wheel: ia = x, y, z of its middle, the car's turn; ib = the car's tilt, how far the wheel has rolled, how far it is steered.
 */
function wheelPoolMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.8 });
  const place = (v: Node): Node => turned(tipped(turned(tipped(v, ib.y), ib.z), ib.x), ia.w);
  m.positionNode = ia.xyz.add(place(positionLocal).mul(step(farness(), RANGE)));
  m.normalNode = transformNormalToView(normalize(varying(place(normalLocal))));
  m.colorNode = paint.rgb;
  return lit(m, paint.rgb);
}

/** A parked car, as the map file lists it. `y` is map north; `id` tells it from every other car. */
export interface ParkedCar { id: string; x: number; y: number; ground: number; heading: number; pitch: number; body: number; paint: number; plate: number }
/** The drawn parts of a car that is driven: the body, then the wheels front-left, front-right, rear-left, rear-right. */
export interface CarParts { body: THREE.Mesh; wheels: THREE.Mesh[] }

/** A car in traffic, as it is drawn. `y` is map north. */
export interface MovingCar { x: number; y: number; z: number; heading: number; pitch: number; body: number; paint: number; plate: number; braking: boolean; /** Metres driven, and how far the front wheels are turned (radians, right positive). */ rolled: number; steer: number }

const EULER = new THREE.Euler();

export class Cars {
  /** Parked cars, one pool per kind drawn in code. Body numbers 3 and 4 are the buses, which never park: no pool there. */
  private readonly pools: Pool[];
  /** Cars in traffic: few, and all of them move every frame, so they are kept apart from the parked thousands. */
  private readonly moving: Pool[];
  /** Their wheels, for each kind of car a pool for the left side and one for the right (the same pool for a car drawn here). Buses keep the wheels that are part of their bodies. */
  private readonly movingWheels: [Pool, Pool][];
  /** The kinds of car that have a model file, by body number, and those whose model has been asked for, or could not be loaded. */
  private readonly kinds = new Map<number, VehicleKind>();
  private readonly asked = new Set<number>();
  private readonly failed = new Set<number>();
  /** The cars made from model files, by body number, once the model is there: drawn as their makers made them (modelCars.ts). */
  private readonly models = new Map<number, ModelCar>();
  /** Cars still drawn as their stand-in though their model has come, because the player is looking at them: parked (by id, with their places) and in traffic. */
  private readonly plain = new Map<string, [number, number]>();
  private readonly plainMoving = new Set<MovingCar>();
  private traffic: readonly MovingCar[] = [];
  /** The camera, for telling what is in view (set by the game). Before play begins cars may change where they stand. */
  camera: THREE.PerspectiveCamera | null = null;
  playing = false;
  private environment: THREE.Texture | null;
  private readonly scene: THREE.Scene;
  private readonly tiles = new Map<string, number[]>();
  /** Where the camera is (game x and z), and where it was when the parked model cars were last told near from far. */
  private readonly eye = { x: 0, z: 0, splitX: 1e9, splitZ: 1e9 };
  /** Parked cars that have been driven away: they are no longer drawn where they stood. */
  private readonly gone = new Set<string>();
  private readonly liveMaterial: THREE.Material;
  /** Step 12.5: the see-through glass of a real car drawn in code. */
  private readonly liveGlass: THREE.Material;
  /** The material of a minibus that is driven: the buses' own, with their signs (made with them, in addBuses). */
  private liveBusMaterial: THREE.Material | null = null;
  private readonly wheelMaterial: THREE.Material;
  /** The kinds a parked car may be instead of one of the common three, each with the part of the parked cars it is: Phase 11's kinds drawn in code, then the model cars. */
  private readonly rare: { body: number; share: number }[] = [];
  private readonly liveBodies: THREE.BufferGeometry[];
  /** The shape of each kind of car and bus, for finding where on it a bullet lands. */
  private readonly shapes: THREE.Mesh[] = [];
  private readonly ray = new THREE.Raycaster();
  private readonly wheels: THREE.BufferGeometry[];

  /**
   * `vehicles`: the kinds that have a model file; the model of each comes when it is needed, or is given with it.
   * `environment` is what those cars reflect (streetEnvironment.ts).
   */
  constructor(scene: THREE.Scene, vehicles: readonly (VehicleKind | VehicleModel)[] = [], environment: THREE.Texture | null = null) {
    this.scene = scene;
    this.environment = environment;
    const plates = platePicture();
    const material = carMaterial(plates);
    this.liveMaterial = carMaterial(plates, true);
    this.liveGlass = glassLayer(glassOf());
    const wheelMaterial = wheelPoolMaterial();
    // Every kind drawn in code, by body number (the arrays have gaps: the buses' pools come with addBuses).
    this.pools = []; this.liveBodies = []; this.wheels = []; this.moving = []; this.movingWheels = [];
    for (const [key, d] of Object.entries(DRAWN)) {
      const body = Number(key), common = body < BODY_BUS;
      this.liveBodies[body] = d.model(false);
      this.wheels[body] = d.wheel();
      if (isBus(body)) continue;
      const model = d.model(true);
      this.pools[body] = new Pool(model, material, common ? 1400 : 240, true);
      this.addShape(model, body);
      // Cars in traffic are drawn without wheels, and their wheels apart, so that they turn.
      const many = common ? 96 : 24;
      this.moving[body] = new Pool(this.liveBodies[body], material, many, true);
      const wheels = new Pool(this.wheels[body], wheelMaterial, many * 4, true);
      this.movingWheels[body] = [wheels, wheels];
    }
    this.pools.forEach((p) => scene.add(p.mesh));
    this.moving.forEach((p) => scene.add(p.mesh));
    this.movingWheels.forEach((w) => scene.add(w[0].mesh));
    for (const k of CODE_KINDS) this.rare.push({ body: k.body, share: k.parked });
    this.wheelMaterial = lit(new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.8, colorNode: paint.rgb }), paint.rgb);
    // The cars made from model files: parked, in traffic, driven and shot at like the others. Rare: see `adopt`.
    for (const v of vehicles) {
      this.kinds.set(v.body, v);
      if ('shell' in v) this.arrived(v);
      else this.addShape(this.liveBodies[v.standIn], v.body);
      this.rare.push({ body: v.body, share: v.config.share });
    }
  }

  /** Asks for the model of a kind of car, once. */
  private ask(body: number, rank = CARS): void {
    const kind = this.kinds.get(body);
    if (!kind || this.asked.has(body) || this.models.has(body)) return;
    this.asked.add(body);
    arrive(rank, async () => {
      try {
        this.arrived(await loadVehicle(kind));
      } catch (e) {
        this.failed.add(body);
        console.warn(`The car "${kind.id}" could not be loaded; a simple one stands for it.`, e);
      }
    });
  }

  /** Fetches the model of a car before any other: the player's own. */
  want(id: string): void {
    for (const k of this.kinds.values()) if (k.id === id) this.ask(k.body, FIRST);
  }

  /** Whether a car of this kind can be drawn as it will stay: its model is there, or it has none or will never have it. */
  ready(body: number): boolean {
    return !this.kinds.has(body) || this.models.has(body) || this.failed.has(body);
  }

  /** A model is there. The cars of its kind the player is looking at from near by keep their stand-in until they are looked away from. */
  private arrived(model: VehicleModel): void {
    const made = new ModelCar(this.scene, model, this.environment), body = model.body;
    if (this.playing) {
      const seen = this.watcher();
      for (const list of this.tiles.values()) for (let i = 0; i + 6 < list.length; i += 7) {
        if (list[i + 5] === body && seen(list[i], -list[i + 1])) this.plain.set(`${list[i]},${list[i + 1]}`, [list[i], -list[i + 1]]);
      }
      for (const c of this.traffic) if (c.body === body && seen(c.x, -c.y)) this.plainMoving.add(c);
    }
    this.models.set(body, made);
    this.addShape(model.shell, body);
    this.redraw();
  }

  /** Tells whether a car at a spot (game x and z) is in plain view: near enough and in the picture. */
  private watcher(): (x: number, z: number) => boolean {
    const camera = this.camera;
    if (!camera) return () => false;
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const ball = new THREE.Sphere(new THREE.Vector3(), 4), eye = camera.position;
    return (x, z) => {
      if (Math.hypot(x - eye.x, z - eye.z) > COMING.change) return false;
      // (As high as the camera, less a car's height or so: the ground there is not looked up.)
      ball.center.set(x, eye.y - 1, z);
      return frustum.intersectsSphere(ball);
    };
  }

  /** Lets the cars that kept their stand-in change once nobody is looking. */
  private changeUnseen(): void {
    if (!this.plain.size && !this.plainMoving.size) return;
    const seen = this.watcher();
    let changed = false;
    for (const [id, [x, z]] of this.plain) if (!seen(x, z)) { this.plain.delete(id); changed = true; }
    const there = new Set(this.traffic);
    for (const c of this.plainMoving) if (!there.has(c) || !seen(c.x, -c.y)) this.plainMoving.delete(c);
    if (changed) this.redraw();
  }

  /** The kinds drawn just now by their model, for the checks: here, still to come, and cars that wait to change. */
  get coming(): { here: string[]; asked: string[]; plain: number } {
    const ids = (list: Iterable<number>): string[] => [...list].map((b) => this.kinds.get(b)!.id);
    return { here: ids(this.models.keys()), asked: ids([...this.asked].filter((b) => !this.models.has(b))), plain: this.plain.size + this.plainMoving.size };
  }

  /**
   * Turns a few of a tile's parked cars into the rarer kinds (Phase 11's drawn in code, the cars made from model
   * files), each as often as its share says and only where it has room: the same ones every time the tile arrives.
   * Changes the body numbers in `cars`, and the paint of a kind that has its own colours.
   */
  adopt(cars: number[]): void {
    for (let i = 0; i + 6 < cars.length; i += 7) {
      if (cars[i + 5] >= BODY_BUS) continue;
      // A number in 0..1 that belongs to this spot.
      const h = Math.abs(Math.sin(cars[i] * 12.9898 + cars[i + 1] * 78.233) * 43758.5453) % 1;
      // A few saloons are patrol cars (step 11.5): taken from the far end of the same number, so the model cars stay where they were.
      if (cars[i + 5] === 0 && h > 1 - 1 / POLICE_SHARE) { cars[i + 6] = POLICE_PAINT; continue; }
      let edge = 0;
      for (const { body, share } of this.rare) {
        edge += share;
        if (h >= edge) continue;
        if (this.roomFor(cars, i, body)) { cars[i + 5] = body; cars[i + 6] = kindPaint(body, cars[i + 6]); }
        break;
      }
    }
  }

  /** Whether the car `i` of a tile's list could be of body `body` without touching its neighbours. */
  private roomFor(cars: number[], i: number, body: number): boolean {
    const [hl, hw] = CAR_SIZE[body], x = cars[i], y = cars[i + 1], a = cars[i + 3], s = Math.sin(a), c = Math.cos(a);
    for (let j = 0; j + 6 < cars.length; j += 7) {
      if (j === i) continue;
      const dx = cars[j] - x, dy = cars[j + 1] - y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) continue;
      // The neighbour in this car's frame: along it and across it. Parked cars mostly stand parallel.
      const along = dx * s + dy * c, across = dx * c - dy * s, [ol, ow] = CAR_SIZE[cars[j + 5]] ?? CAR_SIZE[0];
      if (Math.abs(along) < hl + ol + 0.15 && Math.abs(across) < hw + ow + 0.05) return false;
    }
    return true;
  }

  private static car(list: number[], i: number): ParkedCar {
    const x = list[i], y = list[i + 1];
    // Every car keeps its own plate.
    const plate = Math.abs(Math.round(x * 7 + y * 13)) % (PLATE_COLUMNS * PLATE_ROWS);
    return { id: `${x},${y}`, x, y, ground: list[i + 2], heading: list[i + 3], pitch: list[i + 4], body: list[i + 5], paint: list[i + 6], plate };
  }

  /** `cars` holds seven numbers per car: x, map y, ground height, heading, tilt, body, paint. */
  setTile(id: string, cars: number[] | null): void {
    if (cars && cars.length) this.tiles.set(id, cars); else if (!this.tiles.delete(id)) return;
    this.redraw();
  }

  /**
   * Call every frame with the camera's place. The model cars near it are drawn with all their triangles, the rest
   * with their light models (`carDetail`): the parked ones are told apart again when the camera has moved a few metres.
   */
  update(x: number, z: number): void {
    const e = this.eye;
    e.x = x; e.z = z;
    this.changeUnseen();
    if (Math.hypot(x - e.splitX, z - e.splitZ) > 6) this.redrawModels();
  }

  private redrawModels(): void {
    const e = this.eye, near = carDetail.near;
    e.splitX = e.x; e.splitZ = e.z;
    for (const m of this.models.values()) { m.parked.clear(); m.parkedFar.clear(); }
    /** The kinds whose model is not there yet, and how near the nearest of each is. */
    const missing = new Map<number, number>();
    for (const list of this.tiles.values()) {
      for (let i = 0; i + 6 < list.length; i += 7) {
        const body = list[i + 5], x = list[i], z = -list[i + 1], made = this.models.get(body);
        if (!made) {
          if (this.kinds.has(body) && !this.asked.has(body)) missing.set(body, Math.min(missing.get(body) ?? COMING.near, Math.hypot(x - e.x, z - e.z)));
          continue;
        }
        const id = `${x},${list[i + 1]}`;
        if (this.gone.has(id) || this.plain.has(id)) continue;
        (Math.hypot(x - e.x, z - e.z) < near ? made.parked : made.parkedFar).add(x, list[i + 2], z, list[i + 3], list[i + 4], 0, 0, 0);
      }
    }
    for (const m of this.models.values()) { m.parked.commit(); m.parkedFar.commit(); }
    for (const [body, d] of [...missing].sort((a, b) => a[1] - b[1])) if (d < COMING.near) this.ask(body);
  }

  private redraw(): void {
    this.pools.forEach((p) => p.clear());
    for (const list of this.tiles.values()) {
      for (let i = 0; i + 6 < list.length; i += 7) {
        const c = Cars.car(list, i);
        if (this.gone.has(c.id)) continue;
        // A car whose model is not there yet, or that is being looked at: its stand-in.
        const body = this.models.has(c.body) && !this.plain.has(c.id) ? -1 : this.kinds.get(c.body)?.standIn ?? c.body;
        this.pools[body]?.add(c.x, c.ground, -c.y, -c.heading, c.pitch, c.paint, c.plate, 0);
      }
    }
    this.pools.forEach((p) => p.commit());
    this.redrawModels();
  }

  /** The parked car nearest to a spot on the ground (game x and z), no farther than `reach` from its middle. */
  nearest(x: number, z: number, reach: number): ParkedCar | null {
    let best: ParkedCar | null = null, bestD = reach;
    for (const list of this.tiles.values()) {
      for (let i = 0; i + 6 < list.length; i += 7) {
        const d = Math.hypot(list[i] - x, -list[i + 1] - z);
        if (d >= bestD) continue;
        const c = Cars.car(list, i);
        if (!this.gone.has(c.id)) { best = c; bestD = d; }
      }
    }
    return best;
  }

  /** Stops drawing a parked car: it is about to be driven. */
  take(id: string): void {
    this.gone.add(id);
    this.redraw();
  }

  isGone(id: string): boolean {
    return this.gone.has(id);
  }

  /** The parts of a car to drive, in the same paint and with the same plate as the parked one it replaces. */
  makeLive(body: number, paintNumber: number, plate: number): CarParts {
    // A car from a model file: its own pictures, no paint or plate.
    const made = this.models.get(body);
    if (made) return made.makeLive();
    // (One whose model is not there: its stand-in, wheels and all.)
    const drawn = this.kinds.get(body)?.standIn ?? body;
    const g = new THREE.InstancedBufferGeometry();
    const model = this.liveBodies[drawn];
    for (const name of Object.keys(model.attributes)) g.setAttribute(name, model.getAttribute(name));
    g.setIndex(model.index);
    // One copy, carrying its paint and plate the way the parked cars do.
    g.setAttribute('ia', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
    g.setAttribute('ib', new THREE.InstancedBufferAttribute(new Float32Array([0, paintNumber, plate, 0]), 4));
    g.instanceCount = 1;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, isBus(drawn) && this.liveBusMaterial ? this.liveBusMaterial : this.liveMaterial);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.add(new THREE.Mesh(g, this.liveGlass));
    const wheels = [0, 1, 2, 3].map(() => {
      const w = new THREE.Mesh(this.wheels[drawn], this.wheelMaterial);
      w.castShadow = true;
      return w;
    });
    return { body: mesh, wheels };
  }

  /** What the cars from model files reflect, from now on (streetEnvironment.ts). */
  setEnvironment(environment: THREE.Texture): void {
    this.environment = environment;
    for (const m of this.models.values()) m.setEnvironment(environment);
  }

  /** The body number of the car made from the model file in public/vehicles/<id>, or null when there is none. */
  bodyNamed(id: string): number | null {
    for (const k of this.kinds.values()) if (k.id === id) return k.body;
    return null;
  }

  /** Whether any car is made from a model file. */
  get hasModels(): boolean {
    return this.kinds.size > 0;
  }

  /** Who made the cars from model files, as their files say. */
  get credits(): string[] {
    return [...this.kinds.values()].map((k) => k.config.credit).filter(Boolean);
  }

  /** Whether a car made by `makeLive` takes a paint number (a car from a model file does not). */
  paintable(parts: CarParts): boolean {
    const g = parts.body.geometry as THREE.BufferGeometry;
    return !!g.getAttribute('ib') && !g.userData.picture;
  }

  /** The paint number of a car made by `makeLive`. */
  paintOf(parts: CarParts): number {
    return ((parts.body.geometry as THREE.BufferGeometry).getAttribute('ib') as THREE.InstancedBufferAttribute).getY(0);
  }

  /** The paint and plate numbers a car made by `makeLive` was given, to make it again (0 and 0 for one from a model file). */
  lookOf(parts: CarParts): { paint: number; plate: number } {
    if (!this.paintable(parts)) return { paint: 0, plate: 0 };
    const ib = (parts.body.geometry as THREE.BufferGeometry).getAttribute('ib') as THREE.InstancedBufferAttribute;
    return { paint: ib.getY(0), plate: ib.getZ(0) };
  }

  /** Gives a car made by `makeLive` another of the car colours (step 10.6, Tako's respray). */
  repaint(parts: CarParts, paintNumber: number): void {
    const ib = (parts.body.geometry as THREE.BufferGeometry).getAttribute('ib') as THREE.InstancedBufferAttribute;
    ib.setY(0, paintNumber);
    ib.needsUpdate = true;
  }

  /** Turns the lamps of a car made by `makeLive` on or off, its brake lights, and a patrol car's beacons. */
  setLamps(parts: CarParts, on: boolean, braking: boolean, beacons = false): void {
    const g = parts.body.geometry as THREE.BufferGeometry, ib = g.getAttribute('ib') as THREE.InstancedBufferAttribute;
    const lamps = (on ? 1 : 0) + (braking ? 2 : 0) + (beacons && !g.userData.picture ? 4 : 0);
    if (ib.getW(0) === lamps) return;
    ib.setW(0, lamps);
    ib.needsUpdate = true;
  }

  private addShape(model: THREE.BufferGeometry, body: number): void {
    const mesh = new THREE.Mesh(model, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.matrixAutoUpdate = false;
    this.shapes[body] = mesh;
  }

  /**
   * Where a straight line first meets the drawn surface of a car of kind `body` standing as `placed` says
   * (the same numbers it is drawn with, or the matrix of a car that is driven). Null when it passes the car by.
   */
  strike(body: number, placed: THREE.Matrix4, from: THREE.Vector3, direction: THREE.Vector3, reach: number): { distance: number; normal: THREE.Vector3 } | null {
    const mesh = this.shapes[body];
    if (!mesh) return null;
    mesh.matrixWorld.copy(placed);
    this.ray.set(from, direction);
    this.ray.far = reach;
    const hit = this.ray.intersectObject(mesh, false)[0];
    if (!hit || !hit.face) return null;
    const normal = hit.face.normal.clone().transformDirection(placed);
    if (normal.dot(direction) > 0) normal.negate();
    return { distance: hit.distance, normal };
  }

  /** Where a car drawn at (x, y, z), turned by `turn` and tipped by `pitch`, stands: for `strike`. */
  static placed(x: number, y: number, z: number, turn: number, pitch: number, into: THREE.Matrix4): THREE.Matrix4 {
    return into.makeRotationFromEuler(EULER.set(pitch, turn, 0, 'YXZ')).setPosition(x, y, z);
  }

  /** Makes the buses ready to draw: `signs` lists what each sign number says (see BusService.signs). */
  addBuses(scene: THREE.Scene, signs: readonly { ref: string; to: string }[]): void {
    if (this.moving[BODY_BUS]) return;
    const rows = Math.max(1, Math.ceil(signs.length / SIGN_COLUMNS)), sheet = signPicture(signs, rows), material = carMaterial(sheet, false, SIGN_COLUMNS, rows, true);
    this.liveBusMaterial = carMaterial(sheet, true, SIGN_COLUMNS, rows, true);
    COACHES.forEach((coach, k) => {
      // (The minibus made from a model file, the marshrutka, is drawn so until its model is there.)
      const model = coachModel(coach), pool = new Pool(model, material, 24, true);
      if (!this.models.has(BODY_BUS + k)) this.addShape(model, BODY_BUS + k);
      this.moving[BODY_BUS + k] = pool;
      scene.add(pool.mesh);
    });
  }

  /** Draws the cars in traffic where they are this frame. `lift` is added to each car's height; `lights` turns their lamps on. */
  drawMoving(cars: readonly MovingCar[], lift: (car: MovingCar) => number, lights: boolean): void {
    this.moving.forEach((p) => p.clear());
    this.movingWheels.forEach((w) => { w[0].clear(); w[1].clear(); });
    for (const m of this.models.values()) { m.moving.clear(); m.movingFar.clear(); }
    this.traffic = cars;
    const e = this.eye, near = carDetail.near;
    for (const c of cars) {
      const kind = this.kinds.get(c.body);
      if (kind && !this.asked.has(c.body) && Math.hypot(c.x - e.x, -c.y - e.z) < COMING.near) this.ask(c.body);
      const y = c.z + lift(c), made = this.plainMoving.has(c) ? undefined : this.models.get(c.body), lamps = (lights ? 1 : 0) + (c.braking ? 2 : 0);
      if (made) {
        (Math.hypot(c.x - e.x, -c.y - e.z) < near ? made.moving : made.movingFar).add(c.x, y, -c.y, c.heading, c.pitch, lamps, -c.rolled / made.model.config.wheel, c.steer);
        continue;
      }
      const body = kind?.standIn ?? c.body;
      this.moving[body]?.add(c.x, y, -c.y, -c.heading, c.pitch, c.paint, c.plate, (lights ? 1 : 0) + (c.braking ? 2 : 0));
      const wheels = this.movingWheels[body], shape = DRAWN[body]?.shape;
      if (wheels && shape) Cars.placeWheels(wheels, shape, c.x, y, -c.y, c.heading, c.pitch, -c.rolled / shape.wheel, c.steer);
    }
    this.moving.forEach((p) => p.commit());
    // A car drawn here has the one pool for both sides: committed twice, which does no harm.
    this.movingWheels.forEach((w) => { w[0].commit(); w[1].commit(); });
    for (const m of this.models.values()) { m.moving.commit(); m.movingFar.commit(); }
  }

  /** Adds the four wheels of a car standing at (x, y, z) game metres, `heading` (map, clockwise) and `pitch`: rolled by `spin`, the front ones steered by `steer`. */
  private static placeWheels(pools: [Pool, Pool], shape: CarShape, x: number, y: number, z: number, heading: number, pitch: number, spin: number, steer: number): void {
    const sp = Math.sin(pitch), cp = Math.cos(pitch), st = Math.sin(-heading), ct = Math.cos(-heading);
    for (let k = 0; k < 2; k++) {
      // Where the middle of each wheel is: tipped with the car, then turned with it.
      const az = shape.axles[k], ty = shape.wheel * cp - az * sp, tz = shape.wheel * sp + az * cp;
      for (const side of [-1, 1]) {
        const tx = side * shape.track;
        pools[side < 0 ? 0 : 1].add(x + tx * ct + tz * st, y + ty, z + tz * ct - tx * st, -heading, pitch, spin, k === 0 ? -steer : 0, 0);
      }
    }
  }

  get shown(): number {
    return this.pools.reduce((n, p) => n + p.count, 0);
  }
}
