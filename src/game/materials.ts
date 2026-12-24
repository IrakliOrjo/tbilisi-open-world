// Step 1.5: the shared material library. Tiles name their materials
// ("asphalt", "sidewalk", …) and get the real ones from here, so every tile
// shares the same few textures. Surfaces carry no texture coordinates:
// textures are laid out from world position, which keeps them continuous
// across tile borders.
import * as THREE from 'three/webgpu';
import { makeBuildingMaterials } from './facade.ts';
import { lit } from './light.ts';
import { fitPacked, packedLoader, pictures, releaseOnceDrawn } from './pictures.ts';
import { attribute, dot, mix, mx_fractal_noise_float, mx_noise_float, normalWorldGeometry, normalize, positionWorld, smoothstep, step, texture, time, transformNormalToView, vec2, vec3 } from 'three/tsl';

/** Texture sets in public/textures (downloaded by pipeline/fetch-textures.ts) and the ground size one repeat covers. */
const SETS = {
  clean_asphalt: 2.1, concrete_pavers: 1.92, rectangular_paving: 2, park_dirt: 3, sparse_grass: 2, forest_floor: 2.14, rough_concrete: 1.23,
} as const;
type SetName = keyof typeof SETS;
interface TextureSet { color: THREE.Texture; normal: THREE.Texture; size: number; average: [number, number, number] }
/** Wall textures: colour only. They add grain; the tone of each building comes from its own colour. */
const WALL_SETS = { plaster: 'painted_plaster_wall', weathered: 'grey_plaster', brick: 'yellow_brick', stone: 'white_sandstone_blocks_02' } as const;

export interface Materials {
  byName: Record<string, THREE.Material>;
  /** Average colour of each ground kind, for painting the distant ground. */
  averages: Record<'asphalt' | 'sidewalk' | 'footpath' | 'dirt' | 'grass' | 'wood' | 'concrete', string>;
  makeFarTerrain(picture: THREE.Texture, extent: [number, number, number, number]): THREE.Material;
}

/** How a texture is adjusted where it is used: greyed by `mute`, then multiplied by `tint` (in linear light). */
interface Look { mute?: number; tint?: [number, number, number] }
const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
/** The average colour of a texture after its look is applied, as a CSS colour. */
function lookColor(set: TextureSet, look: Look = {}): string {
  let rgb = set.average.map((v) => toLinear(v / 255));
  if (look.mute) {
    const grey = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    rgb = rgb.map((v) => v + (grey - v) * look.mute!);
  }
  if (look.tint) rgb = rgb.map((v, i) => v * look.tint![i]);
  return `rgb(${rgb.map((v) => Math.round(toSrgb(Math.min(1, v)) * 255)).join(', ')})`;
}

/** Mean colour of each texture, as 0–255 sRGB (textures.json, from the pipeline: a packed picture cannot be read here). */
type Averages = Record<string, [number, number, number]>;

/** One packed picture of a texture, made smaller if this visit's level says so, and repeated without end. */
async function loadPicture(name: string, kind: 'color' | 'normal', anisotropy: number): Promise<THREE.Texture> {
  const t = await packedLoader().loadAsync(`/textures/${name}/${kind}.ktx2`);
  fitPacked(t, pictures.ground);
  releaseOnceDrawn(t);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

async function loadSet(name: SetName, anisotropy: number, averages: Averages): Promise<TextureSet> {
  const [color, normal] = await Promise.all([loadPicture(name, 'color', anisotropy), loadPicture(name, 'normal', anisotropy)]);
  return { color, normal, size: SETS[name], average: averages[name] };
}

// Shader-graph nodes are typed loosely here; their exact types add nothing to this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** 1 on walls and other steep faces, 0 on ground. */
const steep: Node = step((normalWorldGeometry as Node).y.abs(), 0.5);
/** Texture coordinates from world position: laid flat on the ground, and wrapped around walls. */
const worldUv = (size: number): Node =>
  mix(vec2(positionWorld.x, positionWorld.z), vec2(positionWorld.x.add(positionWorld.z), positionWorld.y), steep).div(size);

/**
 * Turns a normal-map sample into a view-space normal for a surface textured
 * from above: the texture's u runs east and its v runs south. Walls keep
 * their plain normal.
 */
function bumped(sample: Node, strength: number): Node {
  const t = sample.mul(2).sub(1);
  const n: Node = normalWorldGeometry;
  const k: Node = steep.oneMinus().mul(strength);
  const world = normalize(vec3(t.x.mul(k).add(n.x.mul(t.z)), n.y.mul(t.z), t.y.mul(k).add(n.z.mul(t.z))));
  return transformNormalToView(world);
}

/** Pulls a colour toward grey: 0 leaves it alone, 1 removes all colour. */
const muted = (rgb: Node, amount: number): Node => mix(rgb, vec3(dot(rgb, vec3(0.2126, 0.7152, 0.0722))), amount);

interface GroundOptions extends Look { roughness: number; bump?: number }
function ground(set: TextureSet, o: GroundOptions): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  const uv = worldUv(set.size);
  const rgb: Node = texture(set.color, uv).rgb;
  const greyed: Node = o.mute ? muted(rgb, o.mute) : rgb;
  m.colorNode = o.tint ? greyed.mul(vec3(...o.tint)) : greyed;
  m.normalNode = bumped(texture(set.normal, uv).rgb, o.bump ?? 1);
  m.roughness = o.roughness;
  m.metalness = 0;
  return lit(m, m.colorNode);
}

/**
 * The road. One scan of fine, even asphalt (like Chavchavadze's) repeats every
 * 2 m, which the eye picks up along a straight street. So the scan is read twice,
 * the second time larger and turned, and noise decides which one shows where;
 * a broad, faint light-and-dark on top stands for wear, stains and resurfaced stretches.
 */
function road(set: TextureSet, o: GroundOptions): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  const p: Node = vec2(positionWorld.x, positionWorld.z);
  const turn = 0.63, c = Math.cos(turn), s = Math.sin(turn);
  const uvA: Node = p.div(set.size);
  const uvB: Node = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).div(set.size * 1.37);
  const pick: Node = smoothstep(-0.25, 0.25, mx_noise_float(p.mul(0.19)));
  const rgb: Node = mix(texture(set.color, uvA).rgb, texture(set.color, uvB).rgb, pick);
  // Broad patches about 20 m across, and smaller blotches a few metres across.
  const broad: Node = mx_fractal_noise_float(p.mul(0.045).add(vec2(31.7, -12.3)), 3);
  const blotch: Node = mx_noise_float(p.mul(0.33).add(vec2(-7.1, 5.9)));
  const shade: Node = broad.mul(0.9).add(blotch.mul(0.25)).add(1);
  const greyed: Node = o.mute ? muted(rgb, o.mute) : rgb;
  m.colorNode = (o.tint ? greyed.mul(vec3(...o.tint)) : greyed).mul(shade);
  m.normalNode = bumped(mix(texture(set.normal, uvA).rgb, texture(set.normal, uvB).rgb, pick), o.bump ?? 1);
  m.roughness = o.roughness;
  m.metalness = 0;
  return lit(m, m.colorNode);
}

export async function loadMaterials(anisotropy: number): Promise<Materials> {
  const names = Object.keys(SETS) as SetName[];
  const wallNames = Object.keys(WALL_SETS) as (keyof typeof WALL_SETS)[];
  const answer = await fetch('/textures/textures.json');
  // (The development server answers a missing file with the game's own page.)
  if (!answer.ok || !(answer.headers.get('content-type') ?? '').includes('json')) throw new Error('The ground textures are missing or from before they were packed: run "npm run fetch:textures".');
  const averages = (await answer.json()) as Averages;
  const [loaded, wallColors] = await Promise.all([
    Promise.all(names.map((n) => loadSet(n, anisotropy, averages))),
    Promise.all(wallNames.map((n) => loadPicture(WALL_SETS[n], 'color', anisotropy))),
  ]);
  const set = Object.fromEntries(names.map((n, i) => [n, loaded[i]])) as Record<SetName, TextureSet>;
  const linearAverage = (name: string): [number, number, number] => {
    const [r, g, b] = averages[name];
    return [toLinear(r / 255), toLinear(g / 255), toLinear(b / 255)];
  };
  const wall = Object.fromEntries(wallNames.map((n, i) => [n, wallColors[i]])) as Record<keyof typeof WALL_SETS, THREE.Texture>;
  const buildings = makeBuildingMaterials({
    ...wall, concrete: set.rough_concrete.color,
    average: {
      plaster: linearAverage(WALL_SETS.plaster), weathered: linearAverage(WALL_SETS.weathered), brick: linearAverage(WALL_SETS.brick),
      stone: linearAverage(WALL_SETS.stone), concrete: linearAverage('rough_concrete'),
    },
  });

  const LOOK = {
    // The scan is darker than a city road in daylight (about 0.14 of the light back, a shade darker than the pavement).
    asphalt: { tint: [2.3, 2.3, 2.3] },
    sidewalk: { tint: [1.25, 1.25, 1.25] },
    // Dark worn stones.
    cobbles: { mute: 0.45, tint: [0.98, 0.96, 0.95] },
    curb: { tint: [0.8, 0.8, 0.8] },
    footpath: {},
    dirtpath: { mute: 0.3, tint: [1.25, 1.2, 1.1] },
    // Bare city ground is dusty grey-brown, not the orange of the source texture.
    bare: { mute: 0.5, tint: [1.05, 1.03, 1] },
    grass: { tint: [1.15, 1.5, 0.95] },
    wood: { tint: [1, 1.15, 0.9] },
  } satisfies Record<string, Look>;
  const shaded = (rgb: Node, look: Look): Node => {
    const out = look.mute ? muted(rgb, look.mute) : rgb;
    return look.tint ? out.mul(vec3(...look.tint)) : out;
  };

  // Terrain blends bare ground, grass and forest floor by the weights the
  // pipeline stored in the vertex colours (red = grass, green = woodland).
  const terrain = new THREE.MeshStandardNodeMaterial();
  {
    const w: Node = attribute('color', 'vec3');
    const dirt = set.park_dirt, grass = set.sparse_grass, wood = set.forest_floor;
    const colour = (s: TextureSet, look: Look): Node => shaded(texture(s.color, worldUv(s.size)).rgb, look);
    const normal = (s: TextureSet): Node => texture(s.normal, worldUv(s.size)).rgb;
    terrain.colorNode = mix(mix(colour(dirt, LOOK.bare), colour(grass, LOOK.grass), w.x), colour(wood, LOOK.wood), w.y);
    terrain.normalNode = bumped(mix(mix(normal(dirt), normal(grass), w.x), normal(wood), w.y), 1);
    terrain.roughness = 1;
    terrain.metalness = 0;
    lit(terrain, terrain.colorNode);
  }

  const marking = new THREE.MeshStandardNodeMaterial({ color: 0xd8d8d2, roughness: 0.55, metalness: 0 });
  marking.polygonOffset = true;
  marking.polygonOffsetFactor = -2;
  marking.polygonOffsetUnits = -4;
  lit(marking, vec3(0.68, 0.68, 0.64));

  const concrete = ground(set.rough_concrete, { roughness: 0.9 });
  // The rock of a gorge: the colour of each bed comes with the mesh; the grain from the concrete scan, read large, and noise.
  const rock = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  {
    const grain: Node = dot(texture(set.rough_concrete.color, worldUv(3.1)).rgb, vec3(0.3333)).mul(1.5).add(0.35);
    const stain: Node = mx_fractal_noise_float((positionWorld as Node).mul(vec3(0.5, 0.16, 0.5)), 3).mul(0.35).add(1);
    rock.colorNode = (attribute('color', 'vec3') as Node).mul(grain).mul(stain);
    rock.normalNode = bumped(texture(set.rough_concrete.normal, worldUv(3.1)).rgb, 1.4);
    lit(rock, rock.colorNode);
  }
  // Falling water: white streaks running down over a thin sheet.
  const waterfall = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  {
    const along: Node = (positionWorld as Node).x.add((positionWorld as Node).z);
    const streaks: Node = mx_noise_float(vec3(along.mul(5), (positionWorld as Node).y.mul(0.45).add((time as Node).mul(2.6)), 0.5)).mul(0.5).add(0.5);
    waterfall.colorNode = mix(vec3(0.62, 0.7, 0.72), vec3(0.95, 0.97, 0.97), streaks);
    waterfall.opacityNode = smoothstep(0.15, 0.75, streaks).mul(0.6).add(0.28);
    lit(waterfall, waterfall.colorNode);
  }
  const byName: Record<string, THREE.Material> = {
    terrain,
    asphalt: road(set.clean_asphalt, { roughness: 0.92, ...LOOK.asphalt }),
    sidewalk: ground(set.concrete_pavers, { roughness: 0.85, ...LOOK.sidewalk }),
    cobbles: ground(set.concrete_pavers, { roughness: 0.75, bump: 1.7, ...LOOK.cobbles }),
    curb: ground(set.rough_concrete, { roughness: 0.8, ...LOOK.curb }),
    footpath: ground(set.rectangular_paving, { roughness: 0.85, ...LOOK.footpath }),
    dirtpath: ground(set.park_dirt, { roughness: 1, ...LOOK.dirtpath }),
    steps: concrete,
    concrete,
    water: new THREE.MeshStandardNodeMaterial({ color: 0x2f5560, roughness: 0.12, metalness: 0 }),
    marking,
    rock,
    waterfall,
    ...buildings,
  };

  return {
    byName,
    averages: {
      asphalt: lookColor(set.clean_asphalt, LOOK.asphalt), sidewalk: lookColor(set.concrete_pavers, LOOK.sidewalk),
      footpath: lookColor(set.rectangular_paving, LOOK.footpath), dirt: lookColor(set.park_dirt, LOOK.bare),
      grass: lookColor(set.sparse_grass, LOOK.grass),
      // Seen from afar, woodland is tree canopy rather than forest floor.
      wood: 'rgb(62, 82, 50)', concrete: lookColor(set.rough_concrete),
    },
    makeFarTerrain(picture, [x0, y0, x1, y1]) {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
      // The picture has north at the top; map y is -z.
      m.colorNode = texture(picture, vec2(positionWorld.x.sub(x0).div(x1 - x0), positionWorld.z.negate().sub(y0).div(y1 - y0))).rgb;
      return lit(m, m.colorNode);
    },
  };
}
