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
}

export const QUALITY: Record<Quality, QualitySettings> = {
  high: { antialias: true, pixels: (s) => Math.min(s, 2), shadows: { size: 2048, cascades: 3, distance: 320 }, crowd: 1 },
  medium: { antialias: false, pixels: (s) => Math.min(s, 1.25), shadows: { size: 2048, cascades: 1, distance: 110 }, crowd: 0.75 },
  low: { antialias: false, pixels: (s) => Math.min(s, 1) * 0.75, shadows: null, crowd: 0.5 },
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

export function keepQuality(level: Quality, by: 'player' | 'game'): void {
  try { localStorage.setItem(KEY, JSON.stringify({ level, by })); } catch { /* private browsing: it lasts for this visit only */ }
}
