// How much the picture costs to draw. The game was tuned on one fast laptop; on a weaker graphics chip it
// drops to a lighter picture by itself (see the loop in main.ts), and the player can choose in the panel
// shown with the key help. `?quality=low` (or medium, high) in the address chooses for one visit.

export type Quality = 'high' | 'medium' | 'low';
export const QUALITIES: readonly Quality[] = ['high', 'medium', 'low'];

export interface QualitySettings {
  /** Smoothed edges (cannot be changed once the picture is set up: it takes a reload). */
  antialias: boolean;
  /** How many picture points are drawn for each point of the screen, given what the screen has. */
  pixels: (screen: number) => number;
  /** The sun's shadows: the size of each shadow picture, how many of them at growing distance, how far they reach (m); null for none. */
  shadows: { size: number; cascades: number; distance: number } | null;
  /** Cars, people and animals, against the usual amount. */
  crowd: number;
  /** How far from the camera (m) a car made from a model file is drawn with all its triangles (vehicles.ts); beyond it, its light model. */
  cars: number;
  /** How near (m) the middle of a tile of streets must be to be loaded in detail: kerbs, balconies, parked cars (world.ts). */
  streets: number;
  /**
   * How much memory the pictures take on the graphics card (see pictures.ts; they cannot be changed once loaded: it
   * takes a reload): the models' pictures and the ground's textures against the size in their files (0.5: half as
   * wide and high, a quarter of the memory), and how many points wide the picture of the far ground is.
   */
  pictures: { models: number; ground: number; farGround: number };
  /** About half the kinds of car, passer-by and animal (kinds.ts). Chosen as the game starts: in play it stays as it is. */
  fewKinds: boolean;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  high: { antialias: true, pixels: (s) => Math.min(s, 2), shadows: { size: 2048, cascades: 3, distance: 320 }, crowd: 1, cars: 70, streets: 300, pictures: { models: 1, ground: 1, farGround: 4096 }, fewKinds: false },
  medium: { antialias: false, pixels: (s) => Math.min(s, 1.25), shadows: { size: 2048, cascades: 1, distance: 110 }, crowd: 0.75, cars: 45, streets: 300, pictures: { models: 0.5, ground: 1, farGround: 2048 }, fewKinds: false },
  low: { antialias: false, pixels: (s) => Math.min(s, 1) * 0.75, shadows: null, crowd: 0.5, cars: 28, streets: 230, pictures: { models: 0.5, ground: 0.5, farGround: 2048 }, fewKinds: true },
};

const KEY = 'taxi.quality';
const isQuality = (v: unknown): v is Quality => QUALITIES.includes(v as Quality);

/** The level to start with, and who chose it: the address, the player (in the panel), the game itself on an earlier visit, or nobody yet. */
export function readQuality(params: URLSearchParams): { level: Quality; by: 'address' | 'player' | 'game' | 'nobody' } {
  const asked = params.get('quality');
  if (isQuality(asked)) return { level: asked, by: 'address' };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { level?: unknown; by?: unknown } | null;
    if (kept && isQuality(kept.level)) return { level: kept.level, by: kept.by === 'player' ? 'player' : 'game' };
  } catch { /* nothing kept, or it cannot be read */ }
  return { level: 'high', by: 'nobody' };
}

/**
 * The level to begin at on a computer nobody has chosen for yet. The game was tuned on a laptop whose graphics
 * chip has memory to spare; one that draws with the processor's own chip (Intel) takes the pictures' memory out of
 * the computer's own, and is slower: it begins at medium, a computer with little memory at low. If the picture is
 * still slow the game goes lower by itself, and the player can choose any level in the panel.
 */
export async function guessQuality(): Promise<Quality> {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  if (memory !== undefined && memory <= 4) return 'low';
  try {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string } } | null> } }).gpu;
    // No WebGPU: an older browser or graphics chip, which draws the game the slower way.
    if (!gpu) return 'medium';
    const adapter = await gpu.requestAdapter();
    if (!adapter) return 'medium';
    if (/intel/i.test(adapter.info?.vendor ?? '')) return 'medium';
  } catch { /* nothing can be found out: begin as usual */ }
  return 'high';
}

export function keepQuality(level: Quality, by: 'player' | 'game'): void {
  try { localStorage.setItem(KEY, JSON.stringify({ level, by })); } catch { /* private browsing: it lasts for this visit only */ }
}
