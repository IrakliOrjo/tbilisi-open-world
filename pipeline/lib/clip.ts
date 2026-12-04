// Polygon operations in metres, backed by Clipper (which works on integer
// centimetres). A "Region" is a set of closed integer paths; convert to
// polygons with holes only when it is time to triangulate.
import ClipperLib from 'clipper-lib';
import type { Pt } from '../../src/shared/geom.ts';

export type Region = ClipperLib.Paths;
export interface Polygon { outer: Pt[]; holes: Pt[][] }

const SCALE = 100;
const ARC_TOLERANCE = 8; // cm
const FILL = ClipperLib.PolyFillType.pftNonZero;

const toPath = (pts: Pt[]): ClipperLib.Path => pts.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));

/** A closed ring as a region (orientation is normalised). */
export function ringRegion(pts: Pt[]): Region {
  const p = toPath(pts);
  if (!ClipperLib.Clipper.Orientation(p)) p.reverse();
  return [p];
}

export function rectRegion(x0: number, y0: number, x1: number, y1: number): Region {
  return [toPath([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])];
}

/** The area within `half` metres of a line. Round joins; ends are round or cut square. */
export function bufferLine(pts: Pt[], half: number, ends: 'round' | 'butt' = 'round'): Region {
  const co = new ClipperLib.ClipperOffset(2, ARC_TOLERANCE);
  co.AddPath(toPath(pts), ClipperLib.JoinType.jtRound, ends === 'round' ? ClipperLib.EndType.etOpenRound : ClipperLib.EndType.etOpenButt);
  const out: Region = [];
  co.Execute(out, half * SCALE);
  return out;
}

/** Grows (positive) or shrinks (negative) a region with rounded corners. */
export function grow(region: Region, metres: number): Region {
  if (!region.length) return [];
  const co = new ClipperLib.ClipperOffset(2, ARC_TOLERANCE);
  co.AddPaths(region, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out: Region = [];
  co.Execute(out, metres * SCALE);
  return out;
}

/** Grows or shrinks a region keeping corners sharp, the way roof planes meet. */
export function offsetSharp(region: Region, metres: number): Region {
  if (!region.length) return [];
  const co = new ClipperLib.ClipperOffset(4, ARC_TOLERANCE);
  co.AddPaths(region, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const out: Region = [];
  co.Execute(out, metres * SCALE);
  return out;
}

/** The key of a region vertex, for telling which outline a triangulated point came from. */
export const vertexKeys = (region: Region): Set<string> => {
  const out = new Set<string>();
  for (const p of region) for (const { X, Y } of p) out.add(`${X},${Y}`);
  return out;
};
export const keyOf = ([x, y]: Pt): string => `${Math.round(x * SCALE)},${Math.round(y * SCALE)}`;

function op(type: ClipperLib.ClipType, a: Region, b: Region): Region {
  const c = new ClipperLib.Clipper();
  c.PreserveCollinear = true;
  if (a.length) c.AddPaths(a, ClipperLib.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const out: Region = [];
  c.Execute(type, out, FILL, FILL);
  return out;
}

export const union = (...regions: Region[]): Region => op(ClipperLib.ClipType.ctUnion, regions.flat(), []);
export const difference = (a: Region, b: Region): Region => (a.length && b.length ? op(ClipperLib.ClipType.ctDifference, a, b) : a);
export const intersect = (a: Region, b: Region): Region => (a.length && b.length ? op(ClipperLib.ClipType.ctIntersection, a, b) : []);

/** Converts a region to polygons with holes, dropping pieces smaller than minArea (m²). */
export function toPolygons(region: Region, minArea = 0.3): Polygon[] {
  if (!region.length) return [];
  const c = new ClipperLib.Clipper();
  c.PreserveCollinear = true;
  c.AddPaths(region, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctUnion, tree, FILL, FILL);
  const back = (p: ClipperLib.Path): Pt[] => p.map(({ X, Y }) => [X / SCALE, Y / SCALE] as Pt);
  const out: Polygon[] = [];
  for (const ex of ClipperLib.JS.PolyTreeToExPolygons(tree)) {
    if (Math.abs(ClipperLib.Clipper.Area(ex.outer)) / (SCALE * SCALE) < minArea || ex.outer.length < 3) continue;
    out.push({ outer: back(ex.outer), holes: ex.holes.filter((h) => h.length >= 3).map(back) });
  }
  return out;
}

/** Removes vertices that sit within `cm` centimetres of the line through their neighbours. */
export function clean(region: Region, cm = 4): Region {
  return ClipperLib.Clipper.CleanPolygons(region, cm).filter((p) => p.length >= 3);
}

/** A raw closed path (may self-intersect; filled wherever the winding is non-zero). */
export function rawRegion(pts: Pt[]): Region {
  return [toPath(pts)];
}

export function area(region: Region): number {
  let a = 0;
  for (const p of region) a += ClipperLib.Clipper.Area(p);
  return a / (SCALE * SCALE);
}
