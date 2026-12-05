// Step 7.5: the traffic lights you see. Every signal head in the district is
// one copy of the same small model, all drawn in a single call. Which lamp of
// a head is lit is worked out by the graphics card from the traffic's clock
// and the head's place in its controller's round, so the lamps always show
// exactly what the cars obey and cost the processor nothing.
import * as THREE from 'three/webgpu';
import { mod, normalLocal, normalize, positionLocal, step, transformNormalToView, uniform, uv, varying, vec3 } from 'three/tsl';
import { Pool, Shape, farness, ia, ib, paint, rgb, turned } from './instancing.ts';
import type { V3 } from './instancing.ts';
import { lit } from './light.ts';
import { AMBER } from './nav.ts';
import type { Nav } from './nav.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const RANGE = 380;
/** The traffic's clock, seconds (TrafficSim.time). */
export const signalClock = uniform(0);

/** A pole with a three-lamp head near its top, lamps facing -z. Lamp faces are marked by uv.x: 2 red, 3 amber, 4 green. */
function headModel(): THREE.BufferGeometry {
  const s = new Shape(), post = rgb('#3a3f42'), box = rgb('#1b1d1f');
  s.tube([{ p: [0, -0.3, 0], r: 0.075 }, { p: [0, 1.2, 0], r: 0.065 }, { p: [0, 3.55, 0], r: 0.055 }], 6, post);
  s.box(-0.17, 0.17, 2.5, 3.5, -0.3, -0.06, box, true);
  // A hood over each lamp, and the lamp itself: an eight-sided disc.
  [3.33, 3.0, 2.67].forEach((y, k) => {
    s.box(-0.14, 0.14, y + 0.11, y + 0.13, -0.44, -0.3, box, true);
    const centre: V3 = [0, y, -0.305], u = k + 2;
    const c = s.vert(centre, [0, 0, -1], [1, 1, 1, 0], u, 0);
    const ring: number[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ring.push(s.vert([Math.cos(a) * 0.1, y + Math.sin(a) * 0.1, -0.305], [0, 0, -1], [1, 1, 1, 0], u, 0));
    }
    // Seen from in front (from -z) the corners go anticlockwise.
    for (let i = 0; i < 8; i++) s.tri(c, ring[(i + 1) % 8], ring[i]);
  });
  return s.build();
}

/** Per head: ia = x, y, z, turn; ib = seconds into its green at time zero, length of its green, length of the whole round. */
function headMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0 });
  m.positionNode = ia.xyz.add(turned(positionLocal, ia.w).mul(step(farness(), RANGE)));
  m.normalNode = transformNormalToView(normalize(varying(turned(normalLocal, ia.w))));
  const lamp: Node = uv().x, isLamp: Node = step(1.5, lamp);
  const at: Node = mod((signalClock as Node).add(ib.x), ib.z);
  const green: Node = step(at, ib.y), amber: Node = step(at, ib.y.add(AMBER)).mul(green.oneMinus()), red: Node = green.oneMinus().mul(amber.oneMinus());
  const isRed: Node = step(1.5, lamp).mul(step(lamp, 2.5)), isAmber: Node = step(2.5, lamp).mul(step(lamp, 3.5)), isGreen: Node = step(3.5, lamp);
  const colour: Node = vec3(1, 0.07, 0.04).mul(isRed).add(vec3(1, 0.5, 0.02).mul(isAmber)).add(vec3(0.04, 1, 0.4).mul(isGreen));
  const on: Node = isRed.mul(red).add(isAmber.mul(amber)).add(isGreen.mul(green));
  // A lamp that is off is a dull glass of its colour.
  const body: Node = paint.rgb.mul(isLamp.oneMinus()).add(colour.mul(0.1).mul(isLamp));
  m.colorNode = body;
  m.emissiveNode = colour.mul(on).mul(1.5);
  return lit(m, body);
}

export class SignalHeads {
  readonly count: number;

  constructor(scene: THREE.Scene, nav: Nav) {
    const S = nav.signals, n = S.heads.length / 6;
    this.count = n;
    if (n === 0) return;
    const pool = new Pool(headModel(), headMaterial(), n, true);
    for (let i = 0; i < n; i++) {
      const [x, y, z, heading, controller, phase] = S.heads.slice(i * 6, i * 6 + 6);
      const start = S.phases[controller][phase * 2], green = S.phases[controller][phase * 2 + 1], cycle = S.cycle[controller];
      // The model's lamps face -z; turned by minus the heading they face the way the map file says.
      pool.add(x, z + 0.1, -y, -heading, (((S.offset[controller] - start) % cycle) + cycle) % cycle, green, cycle, 0);
    }
    pool.commit();
    scene.add(pool.mesh);
  }

  /** Call every frame with the traffic's clock. */
  update(time: number): void {
    signalClock.value = time;
  }
}
