// Steps 2.3 and 2.5–2.7: the materials that draw buildings.
//
// A wall is a flat face. The pipeline stores on each vertex where it sits in
// a grid of window bays and storeys, plus a few style bytes (see
// src/shared/facadeStyles.ts). The facade shader turns that into windows set
// back in the wall, doors, shopfronts, arches, loggias and stairwells, picks
// the wall material and tints it. Because it is all computed per pixel, a
// building costs the same few triangles near and far, and far away the
// pattern fades into its average colour instead of shimmering.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, dot, float, floor, fract, fwidth, hash, max, min, mix, mod, normalWorldGeometry, normalize,
  positionWorld, pow, smoothstep, step, texture, uniform, uniformArray, uv, vec2, vec3,
} from 'three/tsl';
import { FINISH, FLOOR, GROUND, MAT, STYLE, WINDOWS } from '../shared/facadeStyles.ts';
import { lampGlow, lit } from './light.ts';

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export interface WallTextures {
  plaster: THREE.Texture;
  weathered: THREE.Texture;
  brick: THREE.Texture;
  concrete: THREE.Texture;
  stone: THREE.Texture;
  /** Average colour of each, in linear light, so a texture only adds grain and the vertex colour sets the tone. */
  average: Record<'plaster' | 'weathered' | 'brick' | 'concrete' | 'stone', [number, number, number]>;
}

/** Values the sky and clock feed into the building materials. */
export const facadeLight = {
  /** 0 by day, 1 at night. */
  night: uniform(0),
  /** Share of home windows that are lit. */
  lit: uniform(0.3),
  /** What windows reflect. */
  sky: uniform(new THREE.Color(0.6, 0.72, 0.9)),
};

const one = (n: Node): Node => float(1).sub(n);
/** 1 where a whole number stored as a float equals k. */
const is = (n: Node, k: number): Node => step(abs(n.sub(k)), 0.5);
const sat = (n: Node): Node => clamp(n, 0, 1);
/** 1 inside the rectangle lo…hi, with edges softened over the pixel footprint w. */
function rect(p: Node, lo: Node, hi: Node, w: Node): Node {
  const a = sat(p.sub(lo).div(w).add(0.5)), b = sat(hi.sub(p).div(w).add(0.5));
  return a.x.mul(a.y).mul(b.x).mul(b.y);
}
const linear = (srgb: Node): Node => pow(srgb, vec3(2.2));

export interface BuildingMaterials { facade: THREE.Material; rail: THREE.Material; roof: THREE.Material; trim: THREE.Material; tintglass: THREE.Material }

export function makeBuildingMaterials(tex: WallTextures): BuildingMaterials {
  // ------------------------------------------------------------ what the vertex says
  const fa: Node = attribute('facade', 'vec4').mul(255).round();
  const fb: Node = attribute('facade2', 'vec4').mul(255).round();
  const tint: Node = linear(attribute('color', 'vec3'));
  const grid: Node = uv();
  const style: Node = mod(fa.x, 16), groundKind: Node = floor(fa.x.div(16));
  const seed: Node = fa.y;
  const levels: Node = fb.x;
  const bayW: Node = fb.y.div(255).mul(6).add(1.5);
  const material: Node = mod(fb.z, 8);
  const loggias: Node = step(0.5, mod(floor(fb.z.div(8)), 2));
  const plain: Node = step(9.5, style);
  // Finishes asked for by hand-built walls (see FINISH); 0 everywhere else.
  const finish = (bit: number): Node => step(0.5, mod(floor(fb.w.div(bit)), 2));
  const fAshlar: Node = finish(FINISH.ashlar), fLattice: Node = finish(FINISH.lattice);
  const fLouvre: Node = finish(FINISH.louvre), fFrieze: Node = finish(FINISH.frieze);

  const table = (pick: (w: (typeof WINDOWS)[number]) => THREE.Vector4): Node => uniformArray(WINDOWS.map(pick), 'vec4').element(min(style, WINDOWS.length - 1).toInt());
  const A: Node = table((w) => new THREE.Vector4(w.w, w.h, w.sill, w.recess));
  const B: Node = table((w) => new THREE.Vector4(w.trim, w.bars, w.dark, 0));
  const W: Node = A.x, Hh: Node = A.y, S: Node = A.z, bars: Node = B.y;
  const trimmed: Node = B.x.mul(one(plain));
  const hasWindows: Node = step(0.01, W).mul(one(plain));
  const soviet: Node = sat(is(style, STYLE.block).add(is(style, STYLE.tower)));

  // ------------------------------------------------------------ which cell of the grid
  const c: Node = grid.x, v: Node = grid.y;
  const column: Node = floor(c), fx: Node = fract(c), storey: Node = floor(v), fy: Node = fract(v);
  const marked = (pattern: Node): Node => {
    const period = mod(pattern, 16), phase = floor(pattern.div(16));
    return step(0.5, period).mul(step(mod(column.sub(phase).add(period.mul(64)), max(period, 1)), 0.5));
  };
  const balconyColumn: Node = marked(fa.z), entranceColumn: Node = marked(fa.w);
  const stairColumn: Node = entranceColumn.mul(soviet);
  const cellId: Node = column.add(storey.add(4).mul(131)).add(seed.mul(1009));
  const rnd = (salt: number): Node => hash(cellId.add(salt * 7919));
  const rndColumn = (salt: number): Node => hash(column.add(seed.mul(1009)).add(salt * 7919));

  // Storeys with windows, the ground storey (which reaches down to the pavement), and the stairwell strip.
  const groundTop: Node = mix(float(1), float(0.6), stairColumn);
  const upper: Node = step(groundTop, v).mul(step(v, levels.sub(0.001))).mul(one(plain));
  const ground: Node = step(-0.3, v).mul(one(step(groundTop, v))).mul(one(plain));
  const gHomes: Node = ground.mul(is(groundKind, GROUND.homes));
  const gShops: Node = ground.mul(is(groundKind, GROUND.shops));
  const gArcade: Node = ground.mul(is(groundKind, GROUND.arcade));
  const gGarage: Node = ground.mul(is(groundKind, GROUND.garage));

  // ------------------------------------------------------------ the opening in this cell
  const pickv = (cur: Node, next: Node, m: Node): Node => mix(cur, next, m);
  let lo: Node = vec2(W.mul(-0.5).add(0.5), S), hi: Node = vec2(W.mul(0.5).add(0.5), S.add(Hh));
  let depth: Node = A.w;
  let y: Node = fy;
  let active: Node = upper.mul(hasWindows);
  let panes: Node = float(1).add(step(0.5, bars)).add(step(2.5, bars));
  let darkFrames: Node = sat(step(rnd(1), B.z).mul(one(fLattice)).add(finish(FINISH.dark))).mul(one(finish(FINISH.light)));

  // Balcony door: wider, down to the floor.
  const mDoorWin: Node = upper.mul(balconyColumn).mul(one(stairColumn)).mul(one(loggias)).mul(hasWindows);
  const doorW: Node = min(W.add(0.14), 0.72);
  lo = pickv(lo, vec2(doorW.mul(-0.5).add(0.5), 0.02), mDoorWin);
  hi = pickv(hi, vec2(doorW.mul(0.5).add(0.5), S.add(Hh)), mDoorWin);
  // Loggia: a deep recess behind a solid front; some are glazed in.
  const mLoggia: Node = upper.mul(balconyColumn).mul(one(stairColumn)).mul(loggias);
  const loggiaGlazed: Node = step(rnd(2), 0.42);
  lo = pickv(lo, vec2(0.07, 0.36), mLoggia);
  hi = pickv(hi, vec2(0.93, 0.9), mLoggia);
  depth = pickv(depth, mix(float(1.1), float(0.06), loggiaGlazed), mLoggia);
  panes = pickv(panes, float(3), mLoggia);
  active = sat(active.add(mLoggia));
  // Stairwell: small windows half a storey out of step.
  const mStair: Node = upper.mul(stairColumn);
  y = pickv(y, fract(v.add(0.5)), mStair);
  lo = pickv(lo, vec2(0.36, 0.3), mStair);
  hi = pickv(hi, vec2(0.64, 0.7), mStair);
  depth = pickv(depth, float(0.1), mStair);
  panes = pickv(panes, float(1), mStair);
  active = sat(active.add(mStair));

  // Ground storey.
  y = pickv(y, v, ground);
  const mHomeWin: Node = gHomes.mul(one(entranceColumn)).mul(hasWindows);
  lo = pickv(lo, vec2(W.mul(-0.45).add(0.5), S.add(0.03)), mHomeWin);
  hi = pickv(hi, vec2(W.mul(0.45).add(0.5), S.add(Hh)), mHomeWin);
  const mEntrance: Node = gHomes.mul(entranceColumn);
  const doorHalf: Node = float(0.6).div(bayW);
  lo = pickv(lo, vec2(doorHalf.negate().add(0.5), -0.25), mEntrance);
  hi = pickv(hi, vec2(doorHalf.add(0.5), 0.47), mEntrance);
  lo = pickv(lo, vec2(0.05, -0.2), gShops);
  hi = pickv(hi, vec2(0.95, 0.7), gShops);
  lo = pickv(lo, vec2(0.14, -0.2), gArcade);
  hi = pickv(hi, vec2(0.86, 0.9), gArcade);
  lo = pickv(lo, vec2(0.08, -0.25), gGarage);
  hi = pickv(hi, vec2(0.92, 0.72), gGarage);
  depth = pickv(depth, float(0.18), mEntrance);
  depth = pickv(depth, float(0.12), gShops);
  depth = pickv(depth, float(0.35), gArcade);
  depth = pickv(depth, float(0.06), gGarage);
  panes = pickv(panes, float(2), sat(gShops.add(gArcade)));
  darkFrames = sat(darkFrames.add(gShops).add(gArcade));
  const solidDoor: Node = sat(mEntrance.add(gGarage));
  active = pickv(active, sat(mHomeWin.add(mEntrance).add(gShops).add(gArcade).add(gGarage)), ground);

  // ------------------------------------------------------------ set the glass back into the wall
  const cellSize: Node = vec2(bayW, FLOOR);
  const view: Node = normalize(positionWorld.sub(cameraPosition));
  const nrm: Node = normalize(normalWorldGeometry);
  const facing: Node = max(dot(view, nrm).negate(), 0.12);
  const alongWall: Node = vec3(nrm.z, 0, nrm.x.negate());
  const p: Node = vec2(fx, y);
  const p2: Node = p.add(vec2(dot(view, alongWall), view.y).mul(depth).div(facing).div(cellSize));
  const footprint: Node = max(fwidth(grid), vec2(1e-5));
  // The arcade opening has a round top.
  const arch = (q: Node): Node => {
    const r = bayW.mul(0.36), dx = q.x.sub(0.5).mul(bayW), ym = q.y.mul(FLOOR), centre = float(0.9 * FLOOR).sub(r);
    return sat(step(ym, centre).add(step(dx.mul(dx).add(ym.sub(centre).mul(ym.sub(centre))), r.mul(r))));
  };
  const opening = (q: Node): Node => rect(q, lo, hi, footprint).mul(mix(float(1), arch(q), gArcade));
  const inFront: Node = opening(p).mul(active);
  const behind: Node = opening(p2);
  const glassMask: Node = inFront.mul(behind);
  const revealMask: Node = inFront.mul(one(behind));

  // ------------------------------------------------------------ the wall itself
  const metres: Node = vec2(c.mul(bayW), positionWorld.y);
  const grain = (t: THREE.Texture, size: number, avg: [number, number, number]): Node => texture(t, metres.div(size)).rgb.div(vec3(...avg));
  const plaster: Node = grain(tex.plaster, 2, tex.average.plaster);
  const weatheredRaw: Node = grain(tex.weathered, 2.6, tex.average.weathered);
  // Keep the blotches of old render but not the photograph's moss.
  const weathered: Node = mix(vec3(1), mix(weatheredRaw, vec3(dot(weatheredRaw, vec3(0.2126, 0.7152, 0.0722))), 0.6), 0.7);
  const brickRaw: Node = grain(tex.brick, 2.8, tex.average.brick);
  const brick: Node = mix(brickRaw, vec3(dot(brickRaw, vec3(0.2126, 0.7152, 0.0722))), 0.45);
  const concrete: Node = grain(tex.concrete, 2.4, tex.average.concrete);
  // Cut tuff facing: bigger, smoother blocks than the photograph's rubble.
  const stone: Node = mix(vec3(1), grain(tex.stone, 3.4, tex.average.stone), 0.65);
  const ribs: Node = smoothstep(0.08, 0.5, abs(fract(metres.x.div(0.15)).sub(0.5)).mul(2));
  const ribbed: Node = vec3(mix(float(0.74), float(1.04), ribs)).mul(mix(vec3(1), weathered, 0.6));
  const joints: Node = max(step(fract(metres.x.div(1.2)), 0.012), step(fract(metres.y.div(0.62)), 0.03));
  const cladding: Node = vec3(one(joints.mul(0.35)));
  let surface: Node = plaster;
  surface = mix(surface, weathered, is(material, MAT.weathered));
  surface = mix(surface, brick, is(material, MAT.brick));
  surface = mix(surface, concrete, is(material, MAT.panel));
  surface = mix(surface, stone, is(material, MAT.stone));
  surface = mix(surface, ribbed, is(material, MAT.ribbed));
  surface = mix(surface, cladding, is(material, MAT.cladding));
  const flatPaint: Node = is(material, MAT.flat);
  surface = mix(surface, vec3(1), flatPaint);
  // Rusticated stone on the ground storey of the avenue buildings.
  const courses: Node = one(step(fract(metres.y.div(0.46)), 0.06).mul(0.28));
  const arcadeZone: Node = sat(is(groundKind, GROUND.arcade).add(is(style, STYLE.avenue).mul(is(groundKind, GROUND.shops)))).mul(step(v, 1)).mul(one(plain));
  surface = mix(surface, stone.mul(courses).mul(1.06), arcadeZone);
  // Weather: big soft stains, and grime rising from the pavement.
  const stains: Node = texture(tex.weathered, metres.div(11)).g.div(tex.average.weathered[1]);
  const aged: Node = mix(float(1), stains, 0.26).mul(mix(float(0.8), float(1), smoothstep(-0.3, 0.55, v)));
  let wall: Node = tint.mul(surface).mul(mix(aged, float(1), flatPaint));

  // Joints between concrete panels.
  const far: Node = smoothstep(0.2, 0.55, fwidth(v));
  const near: Node = one(smoothstep(0.02, 0.09, fwidth(v)));
  const seam: Node = sat(step(fx, 0.012).add(step(0.988, fx)).add(step(fy, 0.014)).add(step(0.986, fy)));
  wall = wall.mul(one(seam.mul(0.3).mul(is(material, MAT.panel)).mul(sat(upper.add(ground))).mul(near)));
  // Rusticated stone: blocks a metre long in courses of half a metre, each row offset by half a block,
  // with deep joints, a lit top edge and a shadowed bottom edge, and a slightly different tone per block.
  {
    const ay: Node = metres.y.div(0.5), row: Node = floor(ay);
    const ax: Node = metres.x.add(mod(row, 2).mul(0.5)), col: Node = floor(ax);
    const fyB: Node = fract(ay), fxB: Node = fract(ax);
    // Banded render has the courses without the upright joints, and one tone along each course.
    const banded: Node = finish(FINISH.bands);
    const joint: Node = sat(step(fxB, 0.035).add(step(0.985, fxB)).mul(one(banded)).add(step(fyB, 0.08)).add(step(0.97, fyB)));
    const relief: Node = mix(float(0.9), float(1.06), smoothstep(0.08, 0.9, fyB));
    const tone: Node = mix(mix(float(0.93), float(1.06), hash(col.add(row.mul(131)).add(seed))), float(1), banded);
    const blocks: Node = mix(tone, relief.mul(tone).mul(one(joint.mul(0.5))), near);
    wall = mix(wall, wall.mul(blocks), fAshlar);
  }
  // Louvred shutters: a frame round slats that catch the light on top and fall into shadow below.
  {
    const slat: Node = fract(positionWorld.y.div(0.075));
    const rim: Node = sat(step(fx, 0.1).add(step(0.9, fx)).add(step(fy, 0.05)).add(step(0.95, fy)).add(step(abs(fy.sub(0.5)), 0.025)));
    const slats: Node = mix(float(0.97), mix(float(0.68), float(1.1), smoothstep(0.05, 0.75, slat)), near).mul(one(rim)).add(rim.mul(1.04));
    wall = mix(wall, wall.mul(slats), fLouvre);
  }
  // A frieze of running waves between two fillets.
  {
    const wave: Node = float(0.5).add(fract(metres.x.div(0.42)).mul(6.2832).sin().mul(0.26));
    const line: Node = step(abs(fy.sub(wave)), 0.09).mul(step(0.16, fy)).mul(step(fy, 0.84));
    const fillets: Node = sat(step(fy, 0.1).add(step(0.9, fy)));
    const pattern: Node = mix(float(0.86), one(line.mul(0.38)).mul(one(fillets.mul(0.18))), near);
    wall = mix(wall, wall.mul(pattern), fFrieze);
  }
  // Lighter surrounds, a band above the ground storey and a frieze under the roof on older masonry buildings.
  const trimColor: Node = tint.mul(plaster).mul(1.22);
  const margin: Node = vec2(0.1).div(cellSize);
  const surround: Node = rect(p, lo.sub(margin), hi.add(margin), footprint).mul(active).mul(one(solidDoor)).mul(one(sat(gShops.add(gArcade))));
  const bands: Node = sat(step(0.95, v).mul(step(v, 1.03)).add(step(levels.sub(0.03), v).mul(step(v, levels.add(0.16)))));
  wall = mix(wall, trimColor, sat(surround.add(bands)).mul(trimmed));
  // Window sill.
  const sillZone: Node = rect(p, vec2(lo.x.sub(0.02), lo.y.sub(0.035)), vec2(hi.x.add(0.02), lo.y), footprint);
  const hasSill: Node = active.mul(one(solidDoor)).mul(one(sat(gShops.add(gArcade).add(mLoggia)))).mul(one(is(style, STYLE.glazing)));
  wall = mix(wall, vec3(0.5, 0.49, 0.46), sillZone.mul(hasSill));
  // The solid front of a loggia, painted by the building.
  const accent: Node = mix(tint.mul(0.8), mix(vec3(0.42, 0.5, 0.55), vec3(0.6, 0.5, 0.36), hash(seed.add(77))), step(hash(seed.add(78)), 0.5));
  wall = mix(wall, accent.mul(concrete), rect(p, vec2(0.07, 0.03), vec2(0.93, 0.36), footprint).mul(mLoggia));
  // Shop sign band above the shopfront.
  const signHue: Node = rndColumn(5);
  let sign: Node = vec3(0.03, 0.03, 0.035);
  sign = mix(sign, vec3(0.16, 0.03, 0.03), step(0.3, signHue));
  sign = mix(sign, vec3(0.03, 0.08, 0.05), step(0.45, signHue));
  sign = mix(sign, vec3(0.03, 0.05, 0.13), step(0.58, signHue));
  sign = mix(sign, vec3(0.42, 0.41, 0.38), step(0.7, signHue));
  sign = mix(sign, vec3(0.3, 0.2, 0.04), step(0.93, signHue));
  // One shop in four has no sign board at all.
  const signZone: Node = rect(p, vec2(0.04, 0.77), vec2(0.96, 0.93), footprint).mul(gShops).mul(step(rndColumn(6), 0.75));
  // Rows of blocks stand in for the lettering.
  const letterX: Node = fx.mul(bayW).div(0.17);
  const letters: Node = rect(p, vec2(0.14, 0.815), vec2(0.86, 0.885), footprint)
    .mul(step(fract(letterX), 0.7)).mul(step(0.3, hash(floor(letterX).add(column.mul(57)).add(seed.mul(13)))))
    .mul(step(0.12, rndColumn(7))).mul(one(smoothstep(0.02, 0.07, fwidth(v))));
  const ink: Node = mix(vec3(0.72, 0.7, 0.64), vec3(0.08, 0.07, 0.07), step(0.7, signHue).mul(step(signHue, 0.93)));
  sign = mix(sign, ink, letters);
  wall = mix(wall, sign, signZone);

  // ------------------------------------------------------------ glass, frames and doors
  const span: Node = max(hi.sub(lo), vec2(1e-4));
  const g: Node = p2.sub(lo).div(span);
  const frameW: Node = vec2(0.055).div(cellSize.mul(span));
  const upright: Node = step(abs(fract(g.x.mul(panes).add(0.5)).sub(0.5)), frameW.x.mul(panes).mul(0.55));
  const topLight: Node = step(1.5, bars).mul(step(bars, 2.5)).mul(one(sat(ground.add(mStair).add(mLoggia)))).mul(step(abs(g.y.sub(0.72)), frameW.y.mul(0.5)));
  // Small panes: glazing bars about every 30 cm each way.
  const latN: Node = max(floor(span.mul(cellSize).div(vec2(0.3, 0.34)).add(0.5)), vec2(1));
  const lattice: Node = sat(step(abs(fract(g.x.mul(latN.x).add(0.5)).sub(0.5)), frameW.x.mul(latN.x).mul(0.32))
    .add(step(abs(fract(g.y.mul(latN.y).add(0.5)).sub(0.5)), frameW.y.mul(latN.y).mul(0.32)))).mul(fLattice).mul(one(ground));
  const frameMask: Node = sat(upright.add(step(g.y, frameW.y)).add(step(float(1).sub(frameW.y), g.y)).add(topLight).add(lattice)).mul(near);
  const frameColor: Node = mix(mix(vec3(0.72, 0.71, 0.68), vec3(0.9, 0.9, 0.87), finish(FINISH.light)), mix(vec3(0.07, 0.045, 0.03), vec3(0.03, 0.03, 0.035), step(rnd(3), 0.5)), darkFrames);

  const day: Node = one(facadeLight.night);
  // Windows mirror the sky when you look up at them and the street when you look down.
  // The lower part of a pane picks up the dark street, the upper part the sky; no two panes are quite alike.
  const mirrored: Node = mix(vec3(0.05, 0.05, 0.05).mul(day), facadeLight.sky, smoothstep(-0.3, 0.2, view.y.add(g.y.sub(0.5).mul(0.3)))).mul(mix(float(0.78), float(1.12), rnd(14)));
  const fresnel: Node = float(0.34).add(pow(one(sat(facing)), 3).mul(0.64));
  // Curtains and blinds, different in every window.
  const drawn: Node = step(rnd(4), 0.6);
  const sideWidth: Node = rnd(5).mul(0.3);
  const curtain: Node = sat(step(float(0.5).sub(sideWidth), abs(g.x.sub(0.5))).add(step(one(rnd(6).mul(0.5)), g.y).mul(step(rnd(7), 0.3)))).mul(drawn).mul(one(sat(gShops.add(gArcade))));
  const cloth: Node = mix(vec3(0.5, 0.48, 0.44), vec3(0.42, 0.34, 0.26), rnd(8));
  const room: Node = mix(vec3(0.02, 0.022, 0.026), cloth.mul(0.6), curtain).mul(mix(float(0.25), float(1), day));
  // Lamps come on at night, warm in most homes, cold in a few.
  const lampOn: Node = step(rnd(9), mix(facadeLight.lit, float(0.8), sat(gShops.add(gArcade)))).mul(one(mStair.mul(0.6)));
  const lamp: Node = mix(vec3(1, 0.6, 0.28), vec3(0.55, 0.68, 1), step(0.88, rnd(10))).mul(mix(float(0.3), float(0.85), rnd(11))).mul(mix(float(0.65), float(1), g.y))
    // A shop is lit from its ceiling: bright above, goods and counters darker below.
    .mul(mix(float(1), mix(float(0.35), float(0.9), smoothstep(0.05, 0.6, g.y)).mul(mix(float(0.8), float(1), step(fract(g.x.mul(3).add(rnd(15))), 0.5))), sat(gShops.add(gArcade))));
  const inside: Node = mix(room, lamp.mul(mix(float(0.9), float(0.45), curtain)), lampOn.mul(facadeLight.night));
  let glass: Node = mix(inside, mirrored, fresnel.mul(mix(float(1), float(0.35), lampOn.mul(facadeLight.night))));
  // An open loggia shows its back wall and a dark doorway.
  const openLoggia: Node = mLoggia.mul(one(loggiaGlazed));
  glass = mix(glass, mix(wall.mul(0.45), glass, step(abs(p2.x.sub(0.5)), 0.2).mul(step(p2.y, 0.84))), openLoggia);
  // Doors: wood or painted metal; garage doors are ribbed sheet.
  const doorPaint: Node = mix(mix(vec3(0.1, 0.055, 0.03), vec3(0.09, 0.11, 0.1), step(rndColumn(12), 0.4)), mix(vec3(0.3, 0.1, 0.07), vec3(0.17, 0.24, 0.3), rndColumn(13)), gGarage);
  const doorRibs: Node = mix(float(1), mix(float(0.82), float(1), step(fract(p2.y.mul(FLOOR).div(0.3)), 0.5)), gGarage);
  const doorColor: Node = doorPaint.mul(doorRibs).mul(mix(float(1), stains, 0.5));

  const filled: Node = mix(mix(glass, frameColor, frameMask.mul(one(openLoggia))), doorColor, solidDoor);
  const lightOut: Node = glassMask.mul(one(frameMask)).mul(one(solidDoor)).mul(one(openLoggia)).mul(lampOn).mul(facadeLight.night);

  let color: Node = mix(wall, wall.mul(0.55), revealMask);
  color = mix(color, filled, glassMask);
  // Far away, a storey is smaller than a pixel: show the average instead.
  const share: Node = span.x.mul(span.y).mul(active).mul(0.85);
  const averageGlass: Node = mix(vec3(0.03), mirrored, 0.45);
  color = mix(color, mix(wall, averageGlass, share), far);
  const glow: Node = lamp.mul(lightOut).mul(mix(float(1), float(0.5), curtain));
  const farGlow: Node = vec3(1, 0.62, 0.3).mul(share).mul(facadeLight.lit).mul(facadeLight.night).mul(0.5);

  // ------------------------------------------------------------ glass curtain wall (office towers)
  // The whole face is glass in a thin metal grid: two panes to a bay, a darker band where each
  // floor slab passes behind. The building's colour is the tint of the glass.
  const mCurtain: Node = is(style, STYLE.curtain);
  const paneX: Node = fract(c.mul(2));
  const paneRnd = (salt: number): Node => hash(floor(c.mul(2)).add(storey.add(4).mul(131)).add(seed.mul(1009)).add(salt * 7919));
  const gridLine: Node = sat(
    step(paneX, float(0.06).div(bayW)).add(step(float(1).sub(float(0.06).div(bayW)), paneX))
      .add(step(fy, 0.035 / FLOOR)).add(step(1 - 0.035 / FLOOR, fy)),
  ).mul(near);
  const slabBand: Node = step(fy, 0.27).mul(one(far));
  const skyInGlass: Node = mix(vec3(0.05).mul(day), facadeLight.sky, smoothstep(-0.35, 0.3, view.y.add(fy.sub(0.5).mul(0.15)))).mul(mix(float(0.84), float(1.1), paneRnd(1)));
  const shine: Node = float(0.5).add(pow(one(sat(facing)), 3).mul(0.45));
  const tintedSky: Node = skyInGlass.mul(mix(vec3(1), tint.mul(2.4), 0.55));
  let curtainColor: Node = mix(tint.mul(0.4), tintedSky, shine);
  curtainColor = mix(curtainColor, tint.mul(0.5), slabBand.mul(0.55));
  curtainColor = mix(curtainColor, mix(vec3(0.3, 0.33, 0.38), tint, 0.3), gridLine);
  // A dark stone foot below the ground-storey floor.
  curtainColor = mix(curtainColor, vec3(0.085, 0.085, 0.09), step(v, 0));
  // Office lights: whole bays stay lit into the evening, cold white.
  const officeLit: Node = step(rnd(9), facadeLight.lit.mul(0.7)).mul(one(slabBand)).mul(one(gridLine)).mul(step(0, v));
  const curtainGlow: Node = vec3(0.72, 0.84, 1).mul(mix(float(0.25), float(0.6), rnd(11))).mul(officeLit).mul(facadeLight.night);
  // Glass mirrors the sky whether or not the sun is on it, so a share of the reflection does not depend on the lighting.
  const mirrorLight: Node = tintedSky.mul(shine).mul(0.3).mul(day).mul(one(gridLine)).mul(one(slabBand.mul(0.5))).mul(step(0, v));
  color = mix(color, curtainColor, mCurtain);

  // ------------------------------------------------------------ dark stone with scattered square windows (a landmark wall)
  // Stone slabs on a 1.9 m module; square openings one or two modules wide, thick in some
  // places and thin in others, none in the bottom of the wall.
  const mScatter: Node = is(style, STYLE.scatter);
  const sm: Node = vec2(c.mul(bayW), v.mul(FLOOR));
  const sq: Node = sm.div(1.9);
  const sqW: Node = max(fwidth(sq), vec2(1e-5));
  // How thick the openings are around a spot on the wall; read once per opening, so each is either whole or absent.
  const densityAt = (spot: Node): Node => sat(texture(tex.weathered, spot.div(46)).g.div(tex.average.weathered[1]).sub(1).mul(1.7).add(0.2)).mul(step(1.2, spot.y));
  const density: Node = densityAt(sm);
  const punched = (cells: number, size: number, salt: number, share: number): Node => {
    const q: Node = sq.div(cells), id: Node = floor(q);
    const open: Node = step(hash(id.x.add(id.y.mul(57.3)).add(seed.mul(13.7)).add(salt)), densityAt(id.add(0.5).mul(cells * 1.9)).mul(share));
    return rect(fract(q), vec2(0.5 - size / 2), vec2(0.5 + size / 2), sqW.div(cells)).mul(open);
  };
  const holes: Node = max(punched(1, 0.56, 3, 1), punched(2, 0.52, 91, 0.4));
  const slabId: Node = floor(sq.mul(vec2(1, 2)));
  const slabTone: Node = mix(float(0.9), float(1.08), hash(slabId.x.add(slabId.y.mul(31.7)).add(seed)));
  const slabJoint: Node = max(step(fract(sq.x), 0.012), step(fract(sq.y.mul(2)), 0.03)).mul(near);
  const darkStone: Node = tint.mul(mix(vec3(1), concrete, 0.7)).mul(slabTone).mul(one(slabJoint.mul(0.35)));
  const deepGlass: Node = mix(vec3(0.012, 0.013, 0.016), facadeLight.sky.mul(0.3), pow(one(sat(facing)), 3).mul(0.5).add(0.08));
  const holesShown: Node = mix(holes, density.mul(0.3), far);
  const holeId: Node = floor(sq.div(2));
  const holeLit: Node = step(hash(holeId.x.add(holeId.y.mul(57.3)).add(seed).add(400)), facadeLight.lit.mul(0.55));
  const scatterGlow: Node = vec3(1, 0.72, 0.42).mul(0.5).mul(holes).mul(holeLit).mul(facadeLight.night).mul(one(far));
  color = mix(color, mix(darkStone, deepGlass, holesShown), mScatter);

  const facade = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  facade.colorNode = color;
  facade.roughnessNode = mix(mix(float(0.92), float(0.1), glassMask.mul(one(frameMask)).mul(one(solidDoor)).mul(one(far))), mix(float(0.12), float(0.5), sat(gridLine.add(slabBand.mul(0.5)))), mCurtain).mul(one(mScatter)).add(mix(float(0.85), float(0.15), holes.mul(one(far))).mul(mScatter));
  facade.emissiveNode = mix(mix(mix(glow, farGlow, far), curtainGlow.add(mirrorLight), mCurtain), scatterGlow, mScatter).add(sign.mul(signZone).mul(facadeLight.night).mul(0.8)).add(lampGlow(color));

  // ------------------------------------------------------------ railings, laundry, glass balcony fronts
  const rail = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.7, side: THREE.DoubleSide });
  {
    const kind: Node = fa.x, u: Node = grid.x, h: Node = grid.y;
    const bar = (spacing: number, width: Node | number): Node => step(abs(fract(u.div(spacing)).sub(0.5)), float(width).div(spacing).mul(0.5));
    const iron: Node = sat(bar(0.115, 0.02).add(step(0.96, h)).add(step(h, 0.1).mul(step(0.06, h))));
    const bulge: Node = float(0.04).add(float(0.06).mul(pow(abs(h.sub(0.42).div(0.4).mul(1.5708).cos()), 2)));
    const stone: Node = sat(bar(0.21, bulge).mul(step(h, 0.84)).add(step(0.82, h)).add(step(h, 0.09)));
    const wood: Node = sat(bar(0.14, 0.055).add(step(0.93, h)).add(step(h, 0.07)));
    let solid: Node = iron;
    solid = mix(solid, stone, is(kind, 1));
    solid = mix(solid, wood, is(kind, 2));
    solid = mix(solid, float(1), step(2.5, kind));
    const pane: Node = is(kind, 4);
    rail.colorNode = mix(tint, mix(vec3(0.06, 0.08, 0.09), facadeLight.sky, 0.5), pane);
    rail.roughnessNode = mix(float(0.75), float(0.08), pane);
    rail.opacityNode = solid;
    rail.alphaTest = 0.5;
    lit(rail, tint);
  }

  // ------------------------------------------------------------ roofs (step 2.4)
  const roof = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  {
    const paint: Node = attribute('color', 'vec3');
    const pitched: Node = step(0.2, nrm.y).mul(step(nrm.y, 0.985));
    // Standing seams run down the slope, every 55 cm along the eaves.
    const eaveDir: Node = vec2(nrm.z.negate(), nrm.x).div(max(vec2(nrm.x, nrm.z).length(), 1e-4));
    const acrossSeams: Node = positionWorld.x.mul(eaveDir.x).add(positionWorld.z.mul(eaveDir.y));
    const seamLine: Node = step(abs(fract(acrossSeams.div(0.55)).sub(0.5)), 0.045).mul(one(smoothstep(0.03, 0.12, fwidth(acrossSeams.div(0.55)))));
    const sheet: Node = fract(floor(acrossSeams.div(0.55)).mul(0.618)).mul(0.1).add(0.95);
    const gravel: Node = texture(tex.concrete, vec2(positionWorld.x, positionWorld.z).div(3)).rgb.div(vec3(...tex.average.concrete));
    const blotch: Node = texture(tex.weathered, vec2(positionWorld.x, positionWorld.z).div(9)).g.div(tex.average.weathered[1]);
    roof.colorNode = paint.mul(mix(gravel, vec3(sheet).mul(one(seamLine.mul(0.35))), pitched)).mul(mix(float(1), blotch, 0.35));
    roof.roughnessNode = mix(float(0.95), float(0.5), pitched);
    lit(roof, roof.colorNode);
  }

  // Balcony slabs, cornices, pipes, air conditioners: plain painted surfaces.
  const trim = lit(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }), attribute('color', 'vec3'));
  // Tinted glass one can see through (the canopy of the Bridge of Peace): the colour is the mesh's own.
  const tintglass = lit(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }), attribute('color', 'vec3'));
  return { facade, rail, roof, trim, tintglass };
}
