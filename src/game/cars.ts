// Step 3.3: parked cars. Three simple body shapes built here in code, painted
// in the colours Tbilisi streets are full of, each with a Georgian number
// plate. All the cars of a body shape are drawn in one go.
// Step 6.1 adds the car you drive: the same body with its wheels as separate
// parts, so they can turn and steer.
import * as THREE from 'three/webgpu';
import { clamp, dot, float, floor, mix, mod, normalLocal, normalView, normalize, positionGeometry, positionLocal, positionViewDirection, pow, reflectVector, smoothstep, step, texture, transformNormalToView, uniformArray, uv, varying, vec2, vec3 } from 'three/tsl';
import { facadeLight } from './facade.ts';
import { Pool, Shape, farness, ia, ib, paint, randomStream, rgb, tipped, turned } from './instancing.ts';
import type { Rgba, V3 } from './instancing.ts';
import { lit } from './light.ts';
import { BODY_BUS } from './trafficSim.ts';
import type { VehicleModel } from './vehicles.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const RANGE = 280;
// Nine car colours, then the liveries of the city's buses: blue, green, and the blue of the minibuses (BUS_PAINTS in buses.ts).
/** How many of PAINTS are car colours (the rest are bus liveries), and what they are called. */
export const CAR_PAINTS = ['white', 'silver', 'grey', 'black', 'dark blue', 'dark red', 'dark green', 'beige', 'pale blue'];
const PAINTS = ['#e9e9e6', '#b9bcc0', '#6d7074', '#17181a', '#1e2f4d', '#8e1b1b', '#23402f', '#b5a88a', '#7fa3c7', '#2a78bd', '#5c9f34', '#2e88ad'];
const PLATE_COLUMNS = 2, PLATE_ROWS = 8;

interface Body {
  /** Sections along the car from nose to tail: where, half-width, underside, top of the metal. */
  sections: [z: number, half: number, bottom: number, top: number][];
  /** The glasshouse: windscreen foot, roof front, roof back, rear window foot, each [z, height]; half-widths at the waist and roof. */
  cabin: { a: [number, number]; b: [number, number]; c: [number, number]; d: [number, number]; waist: number; roof: number };
  wheel: number;
  axles: [number, number];
}
/** Half-length, half-width and height of each body, for the thing you bump into: the three cars, then the bus and the minibus. */
export const CAR_SIZE: [number, number, number][] = [[2.25, 0.9, 1.42], [2.0, 0.88, 1.47], [2.3, 0.94, 1.7], [6, 1.27, 3.05], [3.45, 1.02, 2.62]];
const BODIES: Body[] = [
  { // saloon
    sections: [[-2.25, 0.78, 0.27, 0.68], [-2.1, 0.87, 0.22, 0.79], [-1.0, 0.89, 0.2, 0.93], [0.9, 0.89, 0.2, 0.97], [1.9, 0.87, 0.22, 0.96], [2.25, 0.8, 0.28, 0.86]],
    cabin: { a: [-1.0, 0.93], b: [-0.25, 1.44], c: [0.75, 1.44], d: [1.6, 0.96], waist: 0.85, roof: 0.68 },
    wheel: 0.31, axles: [-1.4, 1.35],
  },
  { // hatchback
    sections: [[-2.0, 0.76, 0.27, 0.7], [-1.85, 0.85, 0.22, 0.8], [-0.9, 0.87, 0.2, 0.94], [1.45, 0.87, 0.2, 0.98], [1.9, 0.85, 0.24, 0.96], [2.0, 0.8, 0.3, 0.88]],
    cabin: { a: [-0.88, 0.94], b: [-0.15, 1.48], c: [1.3, 1.46], d: [1.92, 0.97], waist: 0.83, roof: 0.67 },
    wheel: 0.3, axles: [-1.25, 1.25],
  },
  { // tall four-by-four
    sections: [[-2.3, 0.82, 0.34, 0.86], [-2.15, 0.91, 0.3, 0.98], [-1.0, 0.94, 0.28, 1.08], [1.7, 0.94, 0.28, 1.1], [2.18, 0.91, 0.32, 1.06], [2.3, 0.85, 0.38, 0.96]],
    cabin: { a: [-0.98, 1.08], b: [-0.22, 1.7], c: [1.66, 1.68], d: [2.18, 1.08], waist: 0.9, roof: 0.73 },
    wheel: 0.37, axles: [-1.42, 1.42],
  },
];

// The fourth colour number says what a surface is: 1 body paint, 0.5 glass, 0.1 a headlamp, 0.2 a tail lamp, 0 anything else.
const PAINT: Rgba = [1, 1, 1, 1], GLASS: Rgba = [0.03, 0.04, 0.05, 0.5];
const TRIM = rgb('#1b1c1e'), TYRE = rgb('#121212'), HUB = rgb('#6f7275'), LIGHT = rgb('#e6e4d8', 0.1), RED = rgb('#7a0f0f', 0.2);

/** How far the middle of a tyre sits inside the widest part of the body. */
const WHEEL_INSET = 0.094, TYRE_HALF = 0.106, WHEEL_SIDES = 12;

/** What the driving code needs to know about a body: where its wheels are. Lengths in metres, nose towards -z. */
export interface CarShape { halfLength: number; halfWidth: number; height: number; wheel: number; axles: [front: number, rear: number]; track: number; /** How far behind the middle of the car the driver sits. */ seat: number }
export const CAR_SHAPES: CarShape[] = BODIES.map((b, i) => ({
  halfLength: CAR_SIZE[i][0], halfWidth: CAR_SIZE[i][1], height: CAR_SIZE[i][2], wheel: b.wheel, axles: b.axles, track: b.sections[2][1] - WHEEL_INSET, seat: b.cabin.b[0] + 0.45,
}));

/** One wheel on its own, centred, with its axle along x. */
function wheelModel(body: Body): THREE.BufferGeometry {
  const s = new Shape(), r = body.wheel;
  const ring = (x: number, rad: number, k: number): V3 => {
    const ang = (k / WHEEL_SIDES) * Math.PI * 2;
    return [x, Math.cos(ang) * rad, Math.sin(ang) * rad];
  };
  for (let k = 0; k < WHEEL_SIDES; k++) {
    const n = k + 1, x = TYRE_HALF;
    s.face(ring(-x, r, k), ring(-x, r, n), ring(x, r, n), ring(x, r, k), TYRE);
    // A tyre wall and a hub on both faces, so the same wheel serves either side of the car.
    s.flat([x, 0, 0], ring(x, r, k), ring(x, r, n), TYRE);
    s.flat([x + 0.004, 0, 0], ring(x + 0.004, r * 0.52, k), ring(x + 0.004, r * 0.52, n), HUB);
    s.flat([-x, 0, 0], ring(-x, r, n), ring(-x, r, k), TYRE);
    s.flat([-x - 0.004, 0, 0], ring(-x - 0.004, r * 0.52, n), ring(-x - 0.004, r * 0.52, k), HUB);
  }
  // A dark bar across each hub, so a turning wheel can be seen to turn.
  for (const side of [-1, 1]) {
    const x = side * (TYRE_HALF + 0.008), a = r * 0.5, b = r * 0.09;
    if (side > 0) s.face([x, -a, -b], [x, -a, b], [x, a, b], [x, a, -b], TRIM);
    else s.face([x, -a, b], [x, -a, -b], [x, a, -b], [x, a, b], TRIM);
  }
  return s.build();
}

const ALLOY = rgb('#a7abb0'), WELL = rgb('#17181a');

/**
 * A clean wheel for a car made from a model file (a remeshed model's own are many-sided and smeared): a round tyre
 * of the size the import measured, and a silver rim of ten spokes on a dark well, on both faces so it serves either
 * side. Centred, axle along x.
 */
function alloyWheel(r: number, width: number): THREE.BufferGeometry {
  const s = new Shape(), SIDES = 24, x = width / 2;
  const at = (xx: number, rad: number, ang: number): V3 => [xx, Math.cos(ang) * rad, Math.sin(ang) * rad];
  const step = (Math.PI * 2) / SIDES;
  for (const side of [-1, 1]) {
    // A ring between two radii, a little in from the tyre's face (on +x the corners go round the way `flat` faces +x).
    const ring = (inset: number, r0: number, r1: number, color: Rgba, k: number): void => {
      const xx = side * (x - inset), a0 = k * step, a1 = (k + 1) * step;
      if (side > 0) s.face(at(xx, r0, a0), at(xx, r1, a0), at(xx, r1, a1), at(xx, r0, a1), color);
      else s.face(at(xx, r0, a1), at(xx, r1, a1), at(xx, r1, a0), at(xx, r0, a0), color);
    };
    for (let k = 0; k < SIDES; k++) {
      ring(0, r * 0.74, r, TYRE, k);
      ring(0.005, r * 0.66, r * 0.74, ALLOY, k);
      ring(0.05, r * 0.2, r * 0.66, WELL, k);
      ring(0.012, 0, r * 0.2, ALLOY, k);
    }
    for (let k = 0; k < 10; k++) {
      const mid = (k / 10) * Math.PI * 2, xx = side * (x - 0.02);
      // Narrower towards the hub, as on the real car.
      const c: V3[] = [at(xx, r * 0.18, mid - 0.09), at(xx, r * 0.67, mid - 0.06), at(xx, r * 0.67, mid + 0.06), at(xx, r * 0.18, mid + 0.09)];
      if (side > 0) s.face(c[0], c[1], c[2], c[3], ALLOY); else s.face(c[3], c[2], c[1], c[0], ALLOY);
    }
  }
  for (let k = 0; k < SIDES; k++) s.face(at(-x, r, k * step), at(-x, r, (k + 1) * step), at(x, r, (k + 1) * step), at(x, r, k * step), TYRE);
  return s.build();
}

/** `wheels: false` leaves the wheels out (the dark arches behind them stay), for the car that is driven. */
function carModel(body: Body, wheels = true): THREE.BufferGeometry {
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
  /** Width of the sign over the windscreen, and where the small number signs go: on the right side (from z, to z) and at the back (from x, to x). */
  sign: number;
  sideSign?: [number, number];
  backSign: [number, number];
  /** A box on the roof for the air conditioning: from z to z. */
  pod?: [number, number];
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
const SIGN_COLUMNS = 4, SIGN_ROWS = 40;
const WHITE = rgb('#e6e6e2'), FRAME = rgb('#101113');

function coachModel(c: Coach): THREE.BufferGeometry {
  const s = new Shape();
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
          s.face(ring(x0, r, k), ring(x0, r, n), ring(x1, r, n), ring(x1, r, k), TYRE);
          s.flat([x1, r, z], ring(x1, r, k), ring(x1, r, n), TYRE);
          s.flat([hub, r, z], ring(hub, r * 0.5, k), ring(hub, r * 0.5, n), HUB);
        } else {
          s.flat([arch, r, z], ring(arch, r * 1.2, n), ring(arch, r * 1.2, k), TRIM);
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
  const sw = c.sign / 2, sh = c.sign / 6, sy = (top[1] + brow[1]) / 2, sz = (top[0] + brow[0]) / 2 - 2 * e;
  panel([[sw, sy - sh / 2, sz], [-sw, sy - sh / 2, sz], [-sw, sy + sh / 2, sz], [sw, sy + sh / 2, sz]], [0, 0, -1], [1, 1, 1, 0], UV);
  // Bumper, lamps and a pale plate.
  const lampY = c.floor + 0.42;
  panel([[w, c.floor, z0 - e], [-w, c.floor, z0 - e], [-w, c.floor + 0.2, z0 - e], [w, c.floor + 0.2, z0 - e]], [0, 0, -1], TRIM);
  for (const side of [-1, 1]) {
    const a = side * (w - 0.5), b = side * (w - 0.12), lo = Math.min(a, b), hi = Math.max(a, b);
    panel([[hi, lampY - 0.08, z0 - e], [lo, lampY - 0.08, z0 - e], [lo, lampY + 0.08, z0 - e], [hi, lampY + 0.08, z0 - e]], [0, 0, -1], LIGHT);
    // Tail lamps: upright, at the corners.
    panel([[lo, c.floor + 0.6, c.tail + e], [hi, c.floor + 0.6, c.tail + e], [hi, c.floor + 1.05, c.tail + e], [lo, c.floor + 1.05, c.tail + e]], [0, 0, 1], RED);
  }
  panel([[0.26, c.floor + 0.24, z0 - 2 * e], [-0.26, c.floor + 0.24, z0 - 2 * e], [-0.26, c.floor + 0.35, z0 - 2 * e], [0.26, c.floor + 0.35, z0 - 2 * e]], [0, 0, -1], WHITE);

  // The back: painted, with a window high up, the line number beside it, and a dark bumper.
  const zt = c.tail;
  panel([[-w, c.floor, zt], [w, c.floor, zt], [w, c.roof, zt], [-w, c.roof, zt]], [0, 0, 1], PAINT);
  panel([[-w, c.floor, zt + e], [w, c.floor, zt + e], [w, c.floor + 0.2, zt + e], [-w, c.floor + 0.2, zt + e]], [0, 0, 1], TRIM);
  panel([[-(w - 0.12), c.waist + 0.35, zt + e], [w - 0.12, c.waist + 0.35, zt + e], [w - 0.12, c.head, zt + e], [-(w - 0.12), c.head, zt + e]], [0, 0, 1], GLASS);
  const [bx0, bx1] = c.backSign, bh = (bx1 - bx0) / 1.8, by = c.head + 0.1;
  panel([[bx0, by, zt + 2 * e], [bx1, by, zt + 2 * e], [bx1, by + bh, zt + 2 * e], [bx0, by + bh, zt + 2 * e]], [0, 0, 1], [1, 1, 1, 0], NUMBER);
  panel([[-0.26, c.floor + 0.3, zt + 2 * e], [0.26, c.floor + 0.3, zt + 2 * e], [0.26, c.floor + 0.41, zt + 2 * e], [-0.26, c.floor + 0.41, zt + 2 * e]], [0, 0, 1], WHITE);

  // Roof, pale against the sun, and the box on it.
  panel([[-w, c.roof, brow[0]], [w, c.roof, brow[0]], [w, c.roof, zt], [-w, c.roof, zt]], [0, 1, 0], WHITE);
  if (c.pod) s.box(-(w - 0.32), w - 0.32, c.roof, c.roof + 0.24, c.pod[0], c.pod[1], WHITE);
  return s.build();
}

/**
 * The signs the buses carry, one per line and destination: the line number in
 * the left part of each, where it is going in the rest, amber on black like
 * the lit signs on the real buses. Sign 0 is at the bottom left of the sheet.
 */
function signPicture(signs: readonly { ref: string; to: string }[]): THREE.CanvasTexture {
  const W = 384, H = 64, c = document.createElement('canvas');
  c.width = W * SIGN_COLUMNS; c.height = H * SIGN_ROWS;
  const g = c.getContext('2d')!;
  g.fillStyle = '#050505';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffab1f';
  g.textBaseline = 'middle';
  signs.slice(0, SIGN_COLUMNS * SIGN_ROWS).forEach((sign, n) => {
    const x = (n % SIGN_COLUMNS) * W, y = (SIGN_ROWS - 1 - Math.floor(n / SIGN_COLUMNS)) * H, split = W * SIGN_NUMBER;
    g.textAlign = 'center';
    g.font = 'bold 52px "DIN Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    g.fillText(sign.ref, x + split / 2, y + H / 2 + 3, split - 10);
    g.textAlign = 'left';
    g.font = '600 30px "Helvetica Neue", "Noto Sans Georgian", system-ui, sans-serif';
    // Only as much of the name as fits: the first part of it says enough.
    const to = sign.to.replace(/\s*\(.*$/, '').replace(/,.*$/, '');
    g.fillText(to, x + split + 6, y + H / 2 + 2, W - split - 14);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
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
  if (!live) {
    const shown: Node = step(farness(), RANGE);
    m.positionNode = ia.xyz.add(turned(tipped(positionLocal, ib.x), ia.w).mul(shown));
    m.normalNode = transformNormalToView(normalize(varying(turned(tipped(normalLocal, ib.x), ia.w))));
  }
  const isPaint: Node = step(0.75, paint.a), isGlass: Node = step(0.25, paint.a).mul(isPaint.oneMinus()), isPlate: Node = step(0, uv().x);
  const paints = uniformArray(PAINTS.map((p) => new THREE.Color(p)));
  const coat: Node = (paints as Node).element(ib.y.add(0.5).toInt());
  const n: Node = ib.z.add(0.5).floor();
  const plateUv: Node = vec2(uv().x.add(mod(n, columns)).div(columns), uv().y.add(floor(n.div(columns))).div(rows));
  let color: Node = mix(paint.rgb, coat, isPaint);
  // Windows show a little of the sky.
  color = mix(color, mix(paint.rgb, facadeLight.sky, 0.16), isGlass);
  const sheet: Node = texture(plates, plateUv).rgb;
  color = mix(color, sheet, isPlate);
  m.colorNode = color;
  m.roughnessNode = mix(mix(0.75, 0.32, isPaint), 0.08, isGlass);
  // Lamps: white at the nose when the lights are on; red at the tail, brighter under braking.
  const isHead: Node = step(0.05, paint.a).mul(step(paint.a, 0.15)), isTail: Node = step(0.15, paint.a).mul(step(paint.a, 0.25));
  const braking: Node = step(1.5, ib.w), lightsOn: Node = step(0.5, ib.w.sub(braking.mul(2)));
  let glow: Node = vec3(1, 0.93, 0.78).mul(isHead.mul(lightsOn).mul(2.6)).add(vec3(1, 0.04, 0.02).mul(isTail.mul(lightsOn.mul(0.55).add(braking.mul(2.4)))));
  // A bus's signs are lit from inside, day and night.
  if (lit_) glow = glow.add(sheet.mul(isPlate).mul(1.5));
  m.emissiveNode = glow;
  return lit(m, color);
}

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

/**
 * A car made from a model file (vehicles.ts): its own colour picture instead of a paint number, placed per copy
 * as the other cars are (or, `live`, as a driven car is). Its headlamps are the discs the import laid on its nose
 * (marked by u = 3, beyond the picture); its tail lamps are the red parts of the picture at its tail. They glow
 * when the lights are on (ib.w), as the drawn cars' do.
 */
function modelMaterial(map: THREE.Texture | null, shine: THREE.Texture | null, halfLength: number, live = false): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  if (!live) {
    const shown: Node = step(farness(), RANGE);
    m.positionNode = ia.xyz.add(turned(tipped(positionLocal, ib.x), ia.w).mul(shown));
    m.normalNode = transformNormalToView(normalize(varying(turned(tipped(normalLocal, ib.x), ia.w))));
  }
  const head: Node = step(2.5, uv().x);
  const color: Node = mix(map ? texture(map, uv()).rgb : vec3(0.1, 0.1, 0.11), vec3(0.85, 0.85, 0.8), head);
  m.colorNode = color;
  // Glossy where the model says (its paint is nearly a mirror), with the sky and the street in it: the game has no
  // reflections of its own, and a glossy black with nothing to reflect is a flat black. Brighter at a glancing angle.
  const rough: Node = mix(shine ? texture(shine, uv()).g.max(0.06) : float(0.45), float(0.3), head);
  m.roughnessNode = rough;
  const up: Node = smoothstep(-0.2, 0.45, reflectVector.y), sky: Node = facadeLight.sky;
  const seen: Node = mix(sky.mul(0.22), sky, up), facing: Node = clamp(dot(normalView, positionViewDirection), 0, 1);
  const fresnel: Node = float(0.04).add(float(0.96).mul(pow(float(1).sub(facing), 5)));
  const mirror: Node = seen.mul(fresnel).mul(pow(float(1).sub(rough), 2)).mul(0.9);
  // Where on the car, as the file has it (positionLocal is already moved into place by now).
  const tail: Node = step(halfLength - 0.35, varying(positionGeometry).z);
  const braking: Node = step(1.5, ib.w), lightsOn: Node = step(0.5, ib.w.sub(braking.mul(2)));
  const reddish: Node = step(color.g.add(color.b).mul(0.75), color.r);
  m.emissiveNode = vec3(1, 0.93, 0.78).mul(head.mul(lightsOn).mul(2.6))
    .add(vec3(1, 0.04, 0.02).mul(reddish.mul(tail).mul(lightsOn.mul(0.55).add(braking.mul(2.4))))).add(mirror);
  return lit(m, color);
}

/** A parked car, as the map file lists it. `y` is map north; `id` tells it from every other car. */
export interface ParkedCar { id: string; x: number; y: number; ground: number; heading: number; pitch: number; body: number; paint: number; plate: number }
/** The drawn parts of a car that is driven: the body, then the wheels front-left, front-right, rear-left, rear-right. */
export interface CarParts { body: THREE.Mesh; wheels: THREE.Mesh[] }

/** A car in traffic, as it is drawn. `y` is map north. */
export interface MovingCar { x: number; y: number; z: number; heading: number; pitch: number; body: number; paint: number; plate: number; braking: boolean; /** Metres driven, and how far the front wheels are turned (radians, right positive). */ rolled: number; steer: number }

const EULER = new THREE.Euler();

export class Cars {
  /** Parked cars, one pool per body. Body numbers 3 and 4 are the buses, which never park: no pool there. */
  private readonly pools: Pool[];
  /** Cars in traffic: few, and all of them move every frame, so they are kept apart from the parked thousands. */
  private readonly moving: Pool[];
  /** Their wheels, for each kind of car a pool for the left side and one for the right (the same pool for a car drawn here). Buses keep the wheels that are part of their bodies. */
  private readonly movingWheels: [Pool, Pool][];
  /** The cars made from model files, by body number. */
  private readonly models = new Map<number, { model: VehicleModel; live: THREE.Material; wheel: THREE.BufferGeometry }>();
  /** The wheels of the parked cars made from model files (their bodies come without), by body number. */
  private readonly parkedWheels = new Map<number, [Pool, Pool]>();
  private readonly wheelPoolMaterial: THREE.Material;
  private readonly scene: THREE.Scene;
  private readonly tiles = new Map<string, number[]>();
  /** Parked cars that have been driven away: they are no longer drawn where they stood. */
  private readonly gone = new Set<string>();
  private readonly liveMaterial: THREE.Material;
  private readonly wheelMaterial: THREE.Material;
  private readonly liveBodies: THREE.BufferGeometry[];
  /** The shape of each kind of car and bus, for finding where on it a bullet lands. */
  private readonly shapes: THREE.Mesh[] = [];
  private readonly ray = new THREE.Raycaster();
  private readonly wheels: THREE.BufferGeometry[];

  constructor(scene: THREE.Scene, vehicles: readonly VehicleModel[] = []) {
    this.scene = scene;
    const plates = platePicture();
    const material = carMaterial(plates);
    const models = BODIES.map((b) => carModel(b));
    this.pools = models.map((model) => new Pool(model, material, 1400, true));
    models.forEach((model, n) => this.addShape(model, n));
    this.liveMaterial = carMaterial(plates, true);
    this.liveBodies = BODIES.map((b) => carModel(b, false));
    this.wheels = BODIES.map(wheelModel);
    // Cars in traffic are drawn without wheels, and their wheels apart, so that they turn.
    this.moving = this.liveBodies.map((model) => new Pool(model, material, 96, true));
    const wheelMaterial = this.wheelPoolMaterial = wheelPoolMaterial();
    this.movingWheels = this.wheels.map((model) => {
      const pool = new Pool(model, wheelMaterial, 96 * 4, true);
      return [pool, pool];
    });
    for (const p of [...this.pools, ...this.moving, ...this.movingWheels.map((w) => w[0])]) scene.add(p.mesh);
    this.wheelMaterial = lit(new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.8, colorNode: paint.rgb }), paint.rgb);
    for (const v of vehicles) this.addModel(v);
  }

  /** A car made from a model file: parked, in traffic, driven and shot at like the others. Rare: see `adopt`. */
  private addModel(model: VehicleModel): void {
    const n = model.body, half = model.config.length / 2;
    const material = modelMaterial(model.map, model.shine, half), c = model.config;
    const wheel = alloyWheel(c.wheel, c.tyre ?? 0.26);
    this.pools[n] = new Pool(model.shell, material, 96, true);
    this.moving[n] = new Pool(model.shell, material, 16, true);
    const parked = new Pool(wheel, this.wheelPoolMaterial, 96 * 4, true), moving = new Pool(wheel, this.wheelPoolMaterial, 16 * 4, true);
    this.parkedWheels.set(n, [parked, parked]);
    this.movingWheels[n] = [moving, moving];
    for (const p of [this.pools[n], this.moving[n], parked, moving]) this.scene.add(p.mesh);
    this.addShape(model.shell, n);
    this.models.set(n, { model, live: modelMaterial(model.map, model.shine, half, true), wheel });
  }

  /**
   * Turns a few of a tile's parked cars into the cars made from model files, each as often as its `share` says
   * and only where it has room: the same ones every time the tile arrives. Changes the body numbers in `cars`.
   */
  adopt(cars: number[]): void {
    if (!this.models.size) return;
    for (let i = 0; i + 6 < cars.length; i += 7) {
      if (cars[i + 5] >= BODY_BUS) continue;
      // A number in 0..1 that belongs to this spot.
      const h = Math.abs(Math.sin(cars[i] * 12.9898 + cars[i + 1] * 78.233) * 43758.5453) % 1;
      let edge = 0;
      for (const { model } of this.models.values()) {
        edge += model.config.share;
        if (h >= edge) continue;
        if (this.roomFor(cars, i, model.body)) cars[i + 5] = model.body;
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

  private redraw(): void {
    this.pools.forEach((p) => p.clear());
    for (const [w] of this.parkedWheels.values()) w.clear();
    for (const list of this.tiles.values()) {
      for (let i = 0; i + 6 < list.length; i += 7) {
        const c = Cars.car(list, i);
        if (this.gone.has(c.id)) continue;
        this.pools[c.body]?.add(c.x, c.ground, -c.y, -c.heading, c.pitch, c.paint, c.plate, 0);
        const wheels = this.parkedWheels.get(c.body);
        if (wheels) Cars.placeWheels(wheels, CAR_SHAPES[c.body], c.x, c.ground, -c.y, c.heading, c.pitch, 0, 0);
      }
    }
    this.pools.forEach((p) => p.commit());
    for (const [w] of this.parkedWheels.values()) w.commit();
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
    const made = this.models.get(body);
    if (made) {
      // Its own picture, no paint or plate; only its lamps are set per car.
      const g = new THREE.InstancedBufferGeometry();
      const shell = made.model.shell;
      for (const name of Object.keys(shell.attributes)) g.setAttribute(name, shell.getAttribute(name));
      g.setIndex(shell.index);
      g.setAttribute('ia', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
      g.setAttribute('ib', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
      g.instanceCount = 1;
      g.computeBoundingSphere();
      // Its colours are in its picture: no paint number to change.
      g.userData.picture = true;
      const mesh = new THREE.Mesh(g, made.live);
      mesh.castShadow = mesh.receiveShadow = true;
      const wheels = [0, 1, 2, 3].map(() => {
        const m = new THREE.Mesh(made.wheel, this.wheelMaterial);
        m.castShadow = true;
        return m;
      });
      return { body: mesh, wheels };
    }
    const g = new THREE.InstancedBufferGeometry();
    const model = this.liveBodies[body];
    for (const name of Object.keys(model.attributes)) g.setAttribute(name, model.getAttribute(name));
    g.setIndex(model.index);
    // One copy, carrying its paint and plate the way the parked cars do.
    g.setAttribute('ia', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
    g.setAttribute('ib', new THREE.InstancedBufferAttribute(new Float32Array([0, paintNumber, plate, 0]), 4));
    g.instanceCount = 1;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.liveMaterial);
    mesh.castShadow = mesh.receiveShadow = true;
    const wheels = [0, 1, 2, 3].map(() => {
      const w = new THREE.Mesh(this.wheels[body], this.wheelMaterial);
      w.castShadow = true;
      return w;
    });
    return { body: mesh, wheels };
  }

  /** Who made the cars from model files, as their files say. */
  get credits(): string[] {
    return [...this.models.values()].map((m) => m.model.config.credit).filter(Boolean);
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

  /** Gives a car made by `makeLive` another of the car colours (step 10.6, Tako's respray). */
  repaint(parts: CarParts, paintNumber: number): void {
    const ib = (parts.body.geometry as THREE.BufferGeometry).getAttribute('ib') as THREE.InstancedBufferAttribute;
    ib.setY(0, paintNumber);
    ib.needsUpdate = true;
  }

  /** Turns the lamps of a car made by `makeLive` on or off, and its brake lights. */
  setLamps(parts: CarParts, on: boolean, braking: boolean): void {
    const ib = (parts.body.geometry as THREE.BufferGeometry).getAttribute('ib') as THREE.InstancedBufferAttribute, lamps = (on ? 1 : 0) + (braking ? 2 : 0);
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
    const material = carMaterial(signPicture(signs), false, SIGN_COLUMNS, SIGN_ROWS, true);
    COACHES.forEach((coach, k) => {
      const model = coachModel(coach), pool = new Pool(model, material, 24, true);
      this.addShape(model, BODY_BUS + k);
      this.moving[BODY_BUS + k] = pool;
      scene.add(pool.mesh);
    });
  }

  /** Draws the cars in traffic where they are this frame. `lift` is added to each car's height; `lights` turns their lamps on. */
  drawMoving(cars: readonly MovingCar[], lift: (car: MovingCar) => number, lights: boolean): void {
    this.moving.forEach((p) => p.clear());
    this.movingWheels.forEach((w) => { w[0].clear(); w[1].clear(); });
    for (const c of cars) {
      const y = c.z + lift(c);
      this.moving[c.body]?.add(c.x, y, -c.y, -c.heading, c.pitch, c.paint, c.plate, (lights ? 1 : 0) + (c.braking ? 2 : 0));
      const wheels = this.movingWheels[c.body], shape = CAR_SHAPES[c.body];
      if (wheels && shape) Cars.placeWheels(wheels, shape, c.x, y, -c.y, c.heading, c.pitch, -c.rolled / shape.wheel, c.steer);
    }
    this.moving.forEach((p) => p.commit());
    // A car drawn here has the one pool for both sides: committed twice, which does no harm.
    this.movingWheels.forEach((w) => { w[0].commit(); w[1].commit(); });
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
