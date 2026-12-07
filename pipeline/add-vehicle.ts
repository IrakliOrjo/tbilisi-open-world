// A car from a model file: put it where the game looks for it, measured and with its wheels cut free.
// Usage: npm run add:vehicle -- <model.glb> --length <metres> [--name <id>] [--share <0..1>] [--mass <kg>] [--handling <kind>] [--nose -x|+x|-z|+z] [--credit "<text>"]
//   The model is a plain .glb, not rigged (Meshy: Text or Image to 3D, remeshed to some 10-30 thousand triangles).
//   It must stand on its four wheels with the doors shut; whatever else it carries (a spare wheel, a roof rack) stays part of the body.
//   --length  nose to tail, metres, the real car's (a G-Class is 4.82 with its spare wheel)
//   --name    folder name under public/vehicles (default: the model's file name)
//   --share   how many of the cars in the street are this one, 0..1 (default 0.007: one in about 150)
//   --mass    kilograms, for the driving (default 1600)
//   --handling how it drives (step 11.2): saloon, hatchback, suv, old-saloon, taxi, german, pickup, luxury, van, minibus, police,
//             truck or bus. Left out, it is guessed from the weight and height. The numbers are in src/game/vehicle.ts (HANDLINGS).
//   --nose    which way the model's nose points in its file; found by itself when left out (the bonnet is lower than the roof)
//   --credit  who made it and under what licence, shown on screen with the other credits
// Output: public/vehicles/<id>/{model.glb,vehicle.json}, and the car listed in public/vehicles/vehicles.json.
//
// What is done to the model:
//   - turned so its nose points to -z, scaled to --length, its wheels on y = 0 and its middle over x = z = 0, as the game's own cars are;
//   - its wheels found (where it touches the ground, and the circle of the tyre), measured and cut out of the body, with the loose
//     bits of arch the cut leaves, so that the game can turn and steer them. The rims of the back ones are kept (a model's front
//     wheels are often turned), one for each side, centred on the hub and cut round inside a drawn tyre; they serve for all four;
//   - a dark disc put behind each wheel (the cut leaves holes there), and a pale disc for each headlamp, which the game shows and
//     lights only at night. Better, once the car has been looked at: "lamps" in its vehicle.json, where its own lamps are
//     (see LampArea in src/game/vehicles.ts); the discs are then hidden, and the lamps' own glass glows;
//   - its pictures kept, smaller: the colour (2048 pixels), the shine (how rough and how much metal each part is) and the fine
//     bumps (1024 each), as JPEG. The resizing is done by macOS's own `sips`.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ROOT } from './lib/config.ts';

const PICTURE = 2048;
const args = process.argv.slice(2);
const files: string[] = [];
const options: Record<string, string> = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) options[args[i].slice(2)] = args[++i] ?? '';
  else files.push(args[i]);
}
const model = files[0];
const fail = (why: string): never => { console.error(why); process.exit(1); };
if (!model || !options.length) fail('Give the model and the real car\'s length: npm run add:vehicle -- path/to/model.glb --length 4.8 [--name g-class]');
if (!existsSync(model)) fail(`There is no file at ${model}`);
if (extname(model).toLowerCase() !== '.glb') fail(`${model}: only a .glb file can be used.`);
const length = Number(options.length), share = Number(options.share ?? 0.007), mass = Number(options.mass ?? 1600);
if (!(length > 2.5 && length < 12)) fail('--length is in metres, nose to tail, for example 4.8');
if (!(share >= 0 && share <= 0.2)) fail('--share is the part of all cars, for example 0.007');
if (!(mass > 500 && mass < 20000)) fail('--mass is in kilograms, for example 1600');
const HANDLINGS = ['saloon', 'hatchback', 'suv', 'old-saloon', 'taxi', 'german', 'pickup', 'luxury', 'van', 'minibus', 'police', 'truck', 'bus'];
if (options.handling !== undefined && !HANDLINGS.includes(options.handling)) fail(`--handling is one of ${HANDLINGS.join(', ')}`);
const id = String(options.name ?? basename(model, extname(model))).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'car';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const source = await io.read(model);
const prims = source.getRoot().listNodes().flatMap((n) => (n.getMesh()?.listPrimitives() ?? []).map((p) => ({ n, p })));
if (prims.length !== 1) fail(`${model} has ${prims.length} meshes; one is expected (a Meshy model is one).`);
const { n: node, p: prim } = prims[0];
if (source.getRoot().listSkins().length) console.log('The model is rigged; the skeleton is left out (a car needs none).');
const posIn = prim.getAttribute('POSITION')!.getArray()!, normIn = prim.getAttribute('NORMAL')?.getArray(), uvIn = prim.getAttribute('TEXCOORD_0')?.getArray();
if (!normIn || !uvIn) fail(`${model}: the model has no ${normIn ? 'texture coordinates' : 'normals'}.`);
const count = posIn.length / 3;
const index = prim.getIndices()?.getArray() ?? Uint32Array.from({ length: count }, (_, i) => i);
const world = node.getWorldMatrix();

// ---- into the game's frame: x right, y up, nose towards -z
let P = new Float32Array(count * 3), Nr = new Float32Array(count * 3), uv: ArrayLike<number> = uvIn!;
for (let i = 0; i < count; i++) {
  const [x, y, z] = [posIn[3 * i], posIn[3 * i + 1], posIn[3 * i + 2]];
  P[3 * i] = world[0] * x + world[4] * y + world[8] * z + world[12];
  P[3 * i + 1] = world[1] * x + world[5] * y + world[9] * z + world[13];
  P[3 * i + 2] = world[2] * x + world[6] * y + world[10] * z + world[14];
  const [a, b, c] = [normIn![3 * i], normIn![3 * i + 1], normIn![3 * i + 2]];
  Nr[3 * i] = world[0] * a + world[4] * b + world[8] * c;
  Nr[3 * i + 1] = world[1] * a + world[5] * b + world[9] * c;
  Nr[3 * i + 2] = world[2] * a + world[6] * b + world[10] * c;
}
const extent = (axis: number): [number, number] => {
  let lo = Infinity, hi = -Infinity;
  for (let i = axis; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
  return [lo, hi];
};
let nose = options.nose;
if (!nose) {
  // The long way is x or z; the nose is the end where the top is lower (the bonnet).
  const [x0, x1] = extent(0), [z0, z1] = extent(2), along = x1 - x0 >= z1 - z0 ? 0 : 2, [a0, a1] = along === 0 ? [x0, x1] : [z0, z1];
  let low = -Infinity, high = -Infinity;
  for (let i = 0; i < count; i++) {
    const t = (P[3 * i + along] - a0) / (a1 - a0), y = P[3 * i + 1];
    if (t < 0.2) low = Math.max(low, y);
    if (t > 0.8) high = Math.max(high, y);
  }
  nose = (low < high ? '-' : '+') + (along === 0 ? 'x' : 'z');
  console.log(`The nose points to ${nose} in the file (the top at that end is lower). If that is wrong, give --nose.`);
}
if (!/^[+-][xz]$/.test(nose)) fail('--nose is one of -x, +x, -z, +z');
// Forward in the file, and the turn that takes it to -z (right-handed: x stays right of the nose).
const f = nose[1] === 'x' ? [nose[0] === '-' ? -1 : 1, 0] : [0, nose[0] === '-' ? -1 : 1];
const turn = (v: Float32Array): void => {
  for (let i = 0; i < count; i++) {
    const x = v[3 * i], z = v[3 * i + 2];
    // Along = how far toward the nose; right = up × back.
    const along = x * f[0] + z * f[1], right = -(x * f[1]) + z * f[0];
    v[3 * i] = right; v[3 * i + 2] = -along;
  }
};
turn(P); turn(Nr);
{
  const [x0, x1] = extent(0), [y0] = extent(1), [z0, z1] = extent(2), s = length / (z1 - z0);
  for (let i = 0; i < count; i++) {
    P[3 * i] = (P[3 * i] - (x0 + x1) / 2) * s;
    P[3 * i + 1] = (P[3 * i + 1] - y0) * s;
    P[3 * i + 2] = (P[3 * i + 2] - (z0 + z1) / 2) * s;
  }
}
for (let i = 0; i < count; i++) {
  const l = Math.hypot(Nr[3 * i], Nr[3 * i + 1], Nr[3 * i + 2]) || 1;
  Nr[3 * i] /= l; Nr[3 * i + 1] /= l; Nr[3 * i + 2] /= l;
}
const height = extent(1)[1];

// ---- the wheels: where the outer half of the car touches the ground, front and back
const BIN = 0.02, bins = Math.ceil(length / BIN), lowest = new Array<number>(bins).fill(Infinity);
const half = Math.max(...[0, 1].map((k) => Math.abs(extent(0)[k])));
for (let i = 0; i < count; i++) {
  if (Math.abs(P[3 * i]) < half * 0.5) continue;
  const b = Math.min(bins - 1, Math.floor((P[3 * i + 2] + length / 2) / BIN));
  lowest[b] = Math.min(lowest[b], P[3 * i + 1]);
}
const runs: [number, number][] = [];
for (let b = 0; b < bins; b++) {
  if (lowest[b] > 0.03) continue;
  const last = runs[runs.length - 1];
  // A tyre meets the ground along a short patch, found in pieces where the model has few points: pieces closer than 30 cm are one.
  if (last && (b - last[1]) * BIN <= 0.3) last[1] = b; else runs.push([b, b]);
}
if (runs.length !== 2) fail(`Expected the car to stand on two axles, found ${runs.length} places where it touches the ground. Is it standing on its wheels?`);
const axles = runs.map(([a, b]) => -length / 2 + ((a + b + 1) / 2) * BIN) as [number, number];
// The tyre's radius: a circle through the lowest points around each axle, where they rise off the ground.
const radii: number[] = [];
for (const az of axles) {
  for (let b = 0; b < bins; b++) {
    const dz = -length / 2 + (b + 0.5) * BIN - az, h = lowest[b];
    if (Math.abs(dz) < 0.12 || Math.abs(dz) > 0.5 || !(h > 0.02 && h < 0.25)) continue;
    radii.push((dz * dz + h * h) / (2 * h));
  }
}
radii.sort((a, b) => a - b);
const wheel = radii[Math.floor(radii.length / 2)];
if (!(wheel > 0.2 && wheel < 0.6)) fail(`The wheels do not look like wheels (radius ${wheel?.toFixed(2)} m).`);
// How far out the tyres are: their outer and inner faces where they meet the ground.
const faces = [-1, 1].map((side) => {
  let outer = 0, inner = Infinity;
  for (let i = 0; i < count; i++) {
    const x = P[3 * i] * side, y = P[3 * i + 1], z = P[3 * i + 2];
    if (x <= 0 || y > wheel * 0.5 || !axles.some((az) => Math.abs(z - az) < wheel * 0.9)) continue;
    outer = Math.max(outer, x);
    if (y < 0.04) inner = Math.min(inner, x);
  }
  return [outer, inner];
});
const outer = (faces[0][0] + faces[1][0]) / 2, inner = Math.min(faces[0][1], faces[1][1]), tyre = Math.max(0.18, Math.min(0.34, outer - inner));
const track = outer - tyre / 2;
console.log(`Axles at ${axles.map((a) => a.toFixed(2)).join(' and ')} m (wheelbase ${(axles[1] - axles[0]).toFixed(2)}), tyres ${(2 * wheel).toFixed(2)} m across and ${tyre.toFixed(2)} wide, ${track.toFixed(2)} m out from the middle.`);

// ---- cut them out: every triangle with all its corners inside a tyre. A remeshed model is one skin, so some triangles
// join a tyre to the body; they would hang in the arch and not turn with the wheel, and are left out of both.
const inWheel = (i: number): number => {
  const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2];
  if (Math.abs(x) < outer - tyre * 1.6) return -1;
  for (let k = 0; k < 2; k++) {
    const dz = z - axles[k], dy = y - wheel;
    if (dz * dz + dy * dy < (wheel * 1.04) ** 2) return k * 2 + (x < 0 ? 0 : 1);
  }
  return -1;
};
const wheelOf = Int8Array.from({ length: count }, (_, i) => inWheel(i));
const bodyTris: number[] = [], wheelTris: number[][] = [[], [], [], []];
let joins = 0;
for (let t = 0; t < index.length; t += 3) {
  const a = index[t], b = index[t + 1], c = index[t + 2], w = wheelOf[a];
  if (w >= 0 && wheelOf[b] === w && wheelOf[c] === w) wheelTris[w].push(a, b, c);
  else if (wheelOf[a] < 0 && wheelOf[b] < 0 && wheelOf[c] < 0) bodyTris.push(a, b, c);
  else joins++;
}
console.log(`Body ${bodyTris.length / 3} triangles; wheels ${wheelTris.map((w) => w.length / 3).join(', ')}; ${joins} joining a wheel to the body left out.`);
if (wheelTris.some((w) => w.length < 60)) fail('A wheel came out with almost nothing in it: the wheels could not be cut out cleanly.');

// ---- what the cut leaves loose round the arches: small pieces of the body, joined to nothing, near a wheel (bits of tyre
// and arch). Points at the same place are one (the model splits them where its picture is cut).
{
  const weld = new Map<string, number>(), root = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(P[3 * i] * 500)},${Math.round(P[3 * i + 1] * 500)},${Math.round(P[3 * i + 2] * 500)}`;
    root[i] = weld.get(key) ?? i;
    if (!weld.has(key)) weld.set(key, i);
  }
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let t = 0; t < bodyTris.length; t += 3) {
    const a = find(root[bodyTris[t]]);
    for (const v of [bodyTris[t + 1], bodyTris[t + 2]]) { const b = find(root[v]); if (a !== b) parent[b] = a; }
  }
  const pieces = new Map<number, number[]>();
  for (let t = 0; t < bodyTris.length; t += 3) {
    const k = find(root[bodyTris[t]]);
    const list = pieces.get(k) ?? [];
    list.push(t);
    pieces.set(k, list);
  }
  const nearWheel = (v: number): boolean => Math.abs(P[3 * v]) > outer - tyre * 2.2 &&
    axles.some((az) => (P[3 * v + 2] - az) ** 2 + (P[3 * v + 1] - wheel) ** 2 < (wheel * 1.6) ** 2);
  const drop = new Set<number>();
  let loose = 0;
  for (const list of pieces.values()) {
    if (list.length > 150) continue;
    if (!list.every((t) => nearWheel(bodyTris[t]) && nearWheel(bodyTris[t + 1]) && nearWheel(bodyTris[t + 2]))) continue;
    for (const t of list) drop.add(t);
    loose++;
  }
  const kept: number[] = [];
  for (let t = 0; t < bodyTris.length; t += 3) if (!drop.has(t)) kept.push(bodyTris[t], bodyTris[t + 1], bodyTris[t + 2]);
  console.log(`${loose} loose pieces round the arches (${drop.size} triangles) left out; the body is ${pieces.size - loose} pieces.`);
  bodyTris.length = 0;
  bodyTris.push(...kept);
}

// The seat: some way behind the top of the windscreen, where the roof begins.
let roofFront = 0;
for (let b = 0; b < bins; b++) {
  const z = -length / 2 + (b + 0.5) * BIN;
  let top = 0;
  for (let i = 0; i < count; i++) if (Math.abs(P[3 * i + 2] - z) < BIN) top = Math.max(top, P[3 * i + 1]);
  if (top > height * 0.9) { roofFront = z; break; }
}
const seat = roofFront + 0.45;
// How wide the body is below the mirrors: the box you bump into.
let halfWidth = 0;
for (let i = 0; i < count; i++) if (P[3 * i + 1] < height * 0.55) halfWidth = Math.max(halfWidth, Math.abs(P[3 * i]));

// ---- what is added to the model: points with their normals and places in the picture, appended after its own.
{
  const addP: number[] = [], addN: number[] = [], addUv: number[] = [];
  const vert = (p: number[], n: number[], u: number[]): number => {
    addP.push(...p); addN.push(...n); addUv.push(...u);
    return count + addP.length / 3 - 1;
  };
  // Rubber: marked by u = 5 (beyond the picture), which the game paints a matt black.
  const rubber = [5, 0.5];

  // Behind each wheel a dark disc, as the drawn cars have: the cut leaves holes there, through which the far wheels showed.
  const SIDES = 16;
  for (let k = 0; k < 4; k++) {
    const side = k % 2 ? 1 : -1, az = axles[k < 2 ? 0 : 1], x = side * (outer - tyre * 1.6), n = [side, 0, 0];
    const centre = vert([x, wheel, az], n, rubber), ring: number[] = [];
    for (let j = 0; j < SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      // Kept above the ground, which it would otherwise poke through below the tyre.
      ring.push(vert([x, Math.max(0.03, wheel + Math.cos(a) * wheel * 1.15), az + Math.sin(a) * wheel * 1.15], n, rubber));
    }
    // Facing out from the car.
    for (let j = 0; j < SIDES; j++) {
      const p = ring[j], q = ring[(j + 1) % SIDES];
      if (side > 0) bodyTris.push(centre, p, q); else bodyTris.push(centre, q, p);
    }
  }

  // A round tyre for the two wheels that are kept: a remeshed model's own is many-sided, and its outline is what shows.
  // The model's rim stays, cut round at RIM of the radius; round it a smooth tread and two tyre walls.
  const RIM = 0.6;
  // The rims are taken from the back wheels: a model's front wheels are often turned a little, as a parked car's are,
  // and a turned rim spun on a straight axle wobbles. Only what lies within the tyre's width is kept: further in are
  // bits of the arch and the suspension, cut out with the wheel, which turned with it and showed as broken discs.
  const pair = wheelTris[2].length >= 180 && wheelTris[3].length >= 180 ? 2 : 0;
  for (const k of [0, 1]) {
    const from = pair + k, side = k ? 1 : -1, az = axles[pair ? 1 : 0], before = wheelTris[from].length;
    const across = (v: number): boolean => side * P[3 * v] >= outer - tyre - 0.02 && side * P[3 * v] <= outer + 0.06;
    const near: number[] = [];
    for (let t = 0; t < wheelTris[from].length; t += 3) {
      const tri = wheelTris[from].slice(t, t + 3);
      if (tri.every((v) => across(v) && Math.hypot(P[3 * v + 2] - az, P[3 * v + 1] - wheel) < wheel * 0.8)) near.push(...tri);
    }
    // Its middle: the hub and the spokes round it, on the rim's outer face, which are even all round, as its edge, its
    // inside and the tyre wall (with lettering on one side) often are not. A rim a few centimetres off the axle the
    // wheel turns about runs out of true.
    const used = [...new Set(near)];
    let cy = wheel, cz = az;
    for (let pass = 0; pass < 4; pass++) {
      const hub = used.filter((v) => Math.hypot(P[3 * v + 2] - cz, P[3 * v + 1] - cy) < wheel * 0.45);
      const face = Math.max(...hub.map((v) => side * P[3 * v]));
      const front = hub.filter((v) => side * P[3 * v] > face - 0.04);
      if (!front.length) break;
      cy = front.reduce((n, v) => n + P[3 * v + 1], 0) / front.length;
      cz = front.reduce((n, v) => n + P[3 * v + 2], 0) / front.length;
    }
    const off = Math.hypot(cy - wheel, cz - az), centred = off < 0.06;
    // Put on the front axle, where the drawn wheels are made, centred on it.
    for (const v of used) {
      P[3 * v + 1] += centred ? wheel - cy : 0;
      P[3 * v + 2] += axles[0] - (centred ? cz : az);
    }
    // Cut round: beyond this the model's rim meets its own tyre wall, which the drawn tyre stands in for.
    const kept: number[] = [];
    for (let t = 0; t < near.length; t += 3) {
      const tri = near.slice(t, t + 3);
      if (tri.every((v) => Math.hypot(P[3 * v + 2] - axles[0], P[3 * v + 1] - wheel) < wheel * RIM)) kept.push(...tri);
    }
    wheelTris[k] = kept;
    console.log(`Wheel ${k ? 'right' : 'left'}: the ${pair ? 'back' : 'front'} rim (${kept.length / 3} of ${before / 3} triangles), ${(off * 100).toFixed(1)} cm off its axle${centred ? ' and put back on it' : ': too far to be a mistake, left so'}, in a round tyre.`);
    // The tyre's cross-section, from the rim on the outside round to the rim on the inside: (how far in from its outer
    // face, how far out from the axle as a share of the radius). Its walls bulge a little and its shoulders are round.
    const R = wheel, w = tyre;
    const profile: [number, number][] = [
      [0.012, RIM - 0.02], [0, 0.78], [0.004, 0.92], [0.03, 0.985], [0.065, 1],
      [w - 0.065, 1], [w - 0.03, 0.985], [w - 0.004, 0.92], [w, 0.78], [w - 0.012, RIM - 0.02],
    ];
    const TYRE_SIDES = 40, mid = [w / 2, 0.82];
    const at = (d: number, r: number, a: number): number[] => [side * (outer - d), wheel + Math.cos(a) * r * R, axles[0] + Math.sin(a) * r * R];
    for (let q = 0; q + 1 < profile.length; q++) {
      const [d0, r0] = profile[q], [d1, r1] = profile[q + 1];
      // The segment's normal in the (outwards along the axle, out from the axle) plane, pointing away from the middle of the section.
      let na = r1 * R - r0 * R, nr = d1 - d0;
      const len = Math.hypot(na, nr) || 1;
      na /= len; nr /= len;
      const ca = -((d0 + d1) / 2 - mid[0]), cr = ((r0 + r1) / 2 - mid[1]) * R;
      if (na * ca + nr * cr < 0) { na = -na; nr = -nr; }
      for (let j = 0; j < TYRE_SIDES; j++) {
        const a0 = (j / TYRE_SIDES) * Math.PI * 2, a1 = ((j + 1) / TYRE_SIDES) * Math.PI * 2;
        const n = (a: number): number[] => [side * na, Math.cos(a) * nr, Math.sin(a) * nr];
        const c = [at(d0, r0, a0), at(d1, r1, a0), at(d1, r1, a1), at(d0, r0, a1)];
        const v = [vert(c[0], n(a0), rubber), vert(c[1], n(a0), rubber), vert(c[2], n(a1), rubber), vert(c[3], n(a1), rubber)];
        // Wound so that the face looks along its normal.
        const e1 = [0, 1, 2].map((i) => c[1][i] - c[0][i]), e2 = [0, 1, 2].map((i) => c[2][i] - c[0][i]);
        const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const nm = n((a0 + a1) / 2);
        if (cross[0] * nm[0] + cross[1] * nm[1] + cross[2] * nm[2] > 0) wheelTris[k].push(v[0], v[1], v[2], v[0], v[2], v[3]);
        else wheelTris[k].push(v[0], v[2], v[1], v[0], v[3], v[2]);
      }
    }
  }

  // Headlamps: the model's own are only painted on, often dark, so a pale disc is laid on each side of the nose, about halfway
  // up and three quarters of the way out, where the front of the car is. Marked by u = 3 (beyond the picture): the game shows
  // and lights them only at night.
  for (const side of [-1, 1]) {
    const lx = side * halfWidth * 0.72, ly = height * 0.5;
    let front = Infinity;
    for (let i = 0; i < count; i++) if (Math.abs(P[3 * i] - lx) < 0.12 && Math.abs(P[3 * i + 1] - ly) < 0.12) front = Math.min(front, P[3 * i + 2]);
    if (!Number.isFinite(front)) continue;
    const R = 0.1, n = [0, 0, -1], mark = [3, 0.5];
    const centre = vert([lx, ly, front - 0.012], n, mark), ring: number[] = [];
    for (let j = 0; j < SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      ring.push(vert([lx + Math.cos(a) * R, ly + Math.sin(a) * R, front - 0.012], n, mark));
    }
    // Facing forward (-z).
    for (let j = 0; j < SIDES; j++) bodyTris.push(centre, ring[(j + 1) % SIDES], ring[j]);
  }
  const grownP = new Float32Array(P.length + addP.length), grownN = new Float32Array(Nr.length + addN.length), grownUv = new Float32Array(count * 2 + addUv.length);
  grownP.set(P); grownP.set(addP, P.length);
  grownN.set(Nr); grownN.set(addN, Nr.length);
  for (let i = 0; i < count * 2; i++) grownUv[i] = uv[i];
  grownUv.set(addUv, count * 2);
  P = grownP; Nr = grownN; uv = grownUv;
}

// ---- a new file: the body, and a left and a right wheel centred on their hubs
const doc = new Document();
const buffer = doc.createBuffer();
const sourceMaterial = prim.getMaterial();
const material = doc.createMaterial('paint').setMetallicFactor(0).setRoughnessFactor(0.5);
const picture = (from: { getImage(): Uint8Array | null; getMimeType(): string }, size: number, name: string) => {
  const scratch = mkdtempSync(join(tmpdir(), 'vehicle-'));
  try {
    const input = join(scratch, `in${from.getMimeType() === 'image/jpeg' ? '.jpg' : '.png'}`), output = join(scratch, 'out.jpg');
    writeFileSync(input, from.getImage()!);
    execFileSync('sips', ['-Z', String(size), '-s', 'format', 'jpeg', '-s', 'formatOptions', '85', input, '--out', output], { stdio: 'ignore' });
    return doc.createTexture(name).setImage(new Uint8Array(readFileSync(output))).setMimeType('image/jpeg');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};
const color = sourceMaterial?.getBaseColorTexture(), shine = sourceMaterial?.getMetallicRoughnessTexture(), bumps = sourceMaterial?.getNormalTexture();
if (color) material.setBaseColorTexture(picture(color, PICTURE, 'paint'));
// How rough (green) and how much metal (blue) each part is; without it the paint is half-matt and the chrome grey.
if (shine) material.setMetallicRoughnessTexture(picture(shine, 1024, 'shine')).setRoughnessFactor(1).setMetallicFactor(1);
else console.log('The model has no shine picture: the paint will look half-matt.');
if (bumps) material.setNormalTexture(picture(bumps, 1024, 'bumps'));
const part = (name: string, tris: number[], shift: [number, number, number]): void => {
  const remap = new Map<number, number>(), keep: number[] = [];
  const idx = Uint32Array.from(tris, (v) => {
    let m = remap.get(v);
    if (m === undefined) { m = keep.length; remap.set(v, m); keep.push(v); }
    return m;
  });
  const pos = new Float32Array(keep.length * 3), nor = new Float32Array(keep.length * 3), uvs = new Float32Array(keep.length * 2);
  keep.forEach((v, k) => {
    for (let j = 0; j < 3; j++) { pos[3 * k + j] = P[3 * v + j] - shift[j]; nor[3 * k + j] = Nr[3 * v + j]; }
    uvs[2 * k] = uv[2 * v]; uvs[2 * k + 1] = uv[2 * v + 1];
  });
  const acc = (array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>, type: 'VEC3' | 'VEC2' | 'SCALAR') => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  const p = doc.createPrimitive().setMaterial(material).setIndices(acc(idx, 'SCALAR'))
    .setAttribute('POSITION', acc(pos, 'VEC3')).setAttribute('NORMAL', acc(nor, 'VEC3')).setAttribute('TEXCOORD_0', acc(uvs, 'VEC2'));
  doc.createScene().addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)));
};
part('body', bodyTris, [0, 0, 0]);
part('wheel-left', wheelTris[0], [-track, wheel, axles[0]]);
part('wheel-right', wheelTris[1], [track, wheel, axles[0]]);
// One scene holding the three.
const [first, ...rest] = doc.getRoot().listScenes();
for (const s of rest) { for (const c of s.listChildren()) first.addChild(c); s.dispose(); }

const dir = resolve(ROOT, 'public/vehicles', id);
mkdirSync(dir, { recursive: true });
const bytes = await io.writeBinary(doc);
writeFileSync(resolve(dir, 'model.glb'), bytes);
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
// Added again: what was set by hand in its vehicle.json (where its lamps are, handling of its own) is kept.
const before = existsSync(resolve(dir, 'vehicle.json')) ? JSON.parse(readFileSync(resolve(dir, 'vehicle.json'), 'utf8')) : {};
const config = {
  name: String(options.name ?? basename(model, extname(model))), model: 'model.glb',
  length: r3(length), halfWidth: r3(halfWidth), height: r3(height), wheel: r3(wheel), axles: axles.map(r3), track: r3(track), tyre: r3(tyre), seat: r3(seat),
  mass, share, credit: options.credit ?? '',
  ...(options.handling ? { handling: options.handling } : typeof before.handling === 'object' ? { handling: before.handling } : {}),
  ...(before.lamps ? { lamps: before.lamps } : {}),
};
writeFileSync(resolve(dir, 'vehicle.json'), `${JSON.stringify(config, null, 2)}\n`);
const listFile = resolve(ROOT, 'public/vehicles/vehicles.json');
const list: string[] = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : [];
writeFileSync(listFile, `${JSON.stringify([...new Set([...list, id])], null, 2)}\n`);
console.log(`Added the car "${id}" in ${dir}: ${(bytes.byteLength / 1e6).toFixed(1)} MB (was ${(readFileSync(model).byteLength / 1e6).toFixed(1)} MB), ${length} × ${(2 * halfWidth).toFixed(2)} × ${height.toFixed(2)} m.`);
console.log(`Look at it: http://localhost:5173/tools/vehicle.html?vehicle=${id}`);
