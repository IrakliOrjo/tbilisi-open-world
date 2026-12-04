import proj4 from 'proj4';
import type { WorldConfig } from './config.ts';

export interface Projection {
  /** lon/lat (WGS84) -> local metres [east, north] */
  toLocal(lon: number, lat: number): [number, number];
  /** local metres -> [lon, lat] */
  toLonLat(x: number, y: number): [number, number];
}

export function makeProjection(world: WorldConfig): Projection {
  const def =
    `+proj=tmerc +lat_0=${world.origin.lat} +lon_0=${world.origin.lon} ` +
    `+k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs`;
  const p = proj4('WGS84', def);
  return {
    toLocal: (lon, lat) => p.forward([lon, lat]) as [number, number],
    toLonLat: (x, y) => p.inverse([x, y]) as [number, number],
  };
}
