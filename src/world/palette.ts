// Colours shared by the 2D debug map and the 3D grey-box viewer.
import type { GbArea, HeightSource } from '../shared/greybox.ts';

export const AREA_COLORS: Record<GbArea['kind'], string> = {
  park: '#b5d29a',
  green: '#c6dba9',
  wood: '#8fb87a',
  water: '#8ec3e6',
  pitch: '#9fcf9a',
  play: '#e3d6a3',
  plaza: '#dedad0',
  parking: '#cfcfd4',
  cemetery: '#b9c9aa',
  construction: '#d8c9a8',
};

export const GROUND_COLOR = '#d9d5c9';

export const SOURCE_COLORS: Record<HeightSource, string> = {
  height: '#3f9a5b', // measured height on the map
  levels: '#6f86a8', // storey count on the map
  override: '#8b6fb8', // corrected by hand
  rule: '#e08a2e', // guessed
};

export const SOURCE_LABELS: Record<HeightSource, string> = {
  height: 'Height mapped',
  levels: 'Storeys mapped',
  override: 'Corrected by hand',
  rule: 'Guessed',
};

export interface RoadStyle { color: string; lift: number; order: number }

export function roadStyle(cls: string): RoadStyle {
  switch (cls) {
    case 'motorway': case 'trunk': case 'primary': case 'secondary':
    case 'motorway_link': case 'trunk_link': case 'primary_link': case 'secondary_link':
      return { color: '#3f4046', lift: 0.36, order: 6 };
    case 'tertiary': case 'tertiary_link':
      return { color: '#4c4d54', lift: 0.33, order: 5 };
    case 'residential': case 'unclassified': case 'living_street':
      return { color: '#5d5e66', lift: 0.3, order: 4 };
    case 'service':
      return { color: '#77787f', lift: 0.27, order: 3 };
    case 'crossing':
      return { color: '#f2f2ee', lift: 0.4, order: 7 };
    case 'steps':
      return { color: '#c9792b', lift: 0.25, order: 2 };
    case 'track':
      return { color: '#9a8a6c', lift: 0.2, order: 0 };
    default: // footway, sidewalk, path, pedestrian, cycleway
      return { color: '#b3ada0', lift: 0.23, order: 1 };
  }
}
