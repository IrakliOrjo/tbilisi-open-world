// The numbers that describe how building walls are drawn. The pipeline writes
// them into the building meshes and the game's facade shader reads them back,
// so both sides must agree: that is why this file is shared.
//
// Every wall vertex carries its position in a grid: u counts window bays along
// the wall, v counts storeys up from the ground-floor floor level (v = 0).
// Two groups of four bytes say how to fill that grid:
//   a = [style + 16 × ground-floor kind, seed, balcony columns, stairwell columns]
//   b = [storeys, bay width code, wall material + 8 × flags, finishes]
// A column pattern byte is `period + 16 × phase`: column i is marked when
// (i − phase) is a multiple of period; period 0 means none.

/** Height of one storey in metres; v = 1 is this far above v = 0. */
export const FLOOR = 3.1;

export const STYLE = { avenue: 0, block: 1, tower: 2, old: 3, modern: 4, private: 5, garage: 6, public: 7, glazing: 8, glass: 9, curtain: 10, scatter: 11, plain: 15 } as const;
export const GROUND = { homes: 0, shops: 1, arcade: 2, garage: 3, blank: 4 } as const;
export const MAT = { plaster: 0, weathered: 1, brick: 2, panel: 3, stone: 4, ribbed: 5, cladding: 6, flat: 7 } as const;
/** Flag: the balcony columns are loggias set back into the wall, drawn by the shader alone. */
export const FLAG_LOGGIA = 1;
/**
 * Finishes a hand-built wall can ask for, added together in the fourth byte of b (0 on generated walls):
 * rusticated stone blocks with deep joints, windows glazed in small panes behind white frames,
 * louvred shutters (on a plain face), a band of running waves (a frieze, on a plain face), dark or white window frames,
 * and (with the stone blocks) smooth render scored in level bands, without the upright joints.
 */
export const FINISH = { ashlar: 1, lattice: 2, louvre: 4, frieze: 8, dark: 16, light: 32, bands: 64 } as const;

export interface WindowStyle {
  /** Window width as a share of the bay, height and sill height as shares of the storey. */
  w: number;
  h: number;
  sill: number;
  /** How far the glass sits behind the wall face, metres. */
  recess: number;
  /** 1 draws a lighter surround and floor bands (older masonry buildings). */
  trim: number;
  /** Glazing bars: 0 none, 1 one upright, 2 upright and a top light, 3 wide modern panes. */
  bars: number;
  /** 0 light frames, 1 dark frames, 0.5 a mix by window. */
  dark: number;
}

/** Indexed by style number. */
export const WINDOWS: WindowStyle[] = [
  { w: 0.40, h: 0.60, sill: 0.27, recess: 0.22, trim: 1, bars: 2, dark: 0.5 }, // avenue
  { w: 0.46, h: 0.47, sill: 0.29, recess: 0.12, trim: 0, bars: 1, dark: 0.3 }, // block
  { w: 0.50, h: 0.47, sill: 0.29, recess: 0.10, trim: 0, bars: 1, dark: 0.2 }, // tower
  { w: 0.36, h: 0.62, sill: 0.22, recess: 0.20, trim: 1, bars: 2, dark: 0.6 }, // old
  { w: 0.78, h: 0.72, sill: 0.14, recess: 0.10, trim: 0, bars: 3, dark: 1 }, // modern
  { w: 0.38, h: 0.46, sill: 0.30, recess: 0.12, trim: 0, bars: 1, dark: 0.3 }, // private
  { w: 0, h: 0, sill: 0, recess: 0.05, trim: 0, bars: 0, dark: 0 }, // garage
  { w: 0.55, h: 0.58, sill: 0.26, recess: 0.15, trim: 0, bars: 2, dark: 0.4 }, // public
  { w: 0.94, h: 0.94, sill: 0.03, recess: 0.03, trim: 0, bars: 0, dark: 0.3 }, // glazing of a closed-in balcony
  { w: 0, h: 0, sill: 0, recess: 0, trim: 0, bars: 0, dark: 0 }, // glass panel
  { w: 0, h: 0, sill: 0, recess: 0, trim: 0, bars: 0, dark: 0 }, // curtain wall: the whole face is glass, drawn by the shader
];

/** Bay width is stored in one byte. */
export const bayCode = (metres: number): number => Math.max(0, Math.min(255, Math.round(((metres - 1.5) / 6) * 255)));
export const columnPattern = (period: number, phase: number): number => (period <= 0 ? 0 : Math.min(15, period) + 16 * (((phase % period) + period) % period));
export const inPattern = (pattern: number, column: number): boolean => {
  const period = pattern % 16;
  return period > 0 && (((column - (pattern >> 4)) % period) + period) % period === 0;
};
