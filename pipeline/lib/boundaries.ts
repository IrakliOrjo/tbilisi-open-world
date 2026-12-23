// The neighbourhoods of a district that are built in detail, each with its own name and outline: those the map has as
// a relation (Vake, Vera), then those drawn by hand in district.json (Mtatsminda round Rustaveli Avenue).
import type { Ring } from '../../src/shared/geom.ts';
import { signedArea } from '../../src/shared/geom.ts';
import type { DistrictConfig } from './config.ts';
import type { Osm } from './osm.ts';
import type { Projection } from './projection.ts';

export interface Neighbourhood { name: { en: string; ka: string }; ring: Ring }

export function loadBoundaries(district: DistrictConfig, osm: Osm, proj: Projection): Neighbourhood[] {
  const mapped = [district.boundaryRelation].flat().map((id) => {
    const rel = osm.relations.find((r) => r.id === id);
    if (!rel) throw new Error(`Boundary relation ${id} is not in the snapshot`);
    const rings = osm.polygons(rel).sort((a, b) => Math.abs(signedArea(b.outer)) - Math.abs(signedArea(a.outer)));
    if (!rings.length) throw new Error(`Boundary relation ${id} does not close into a ring (is the fetch box too small?)`);
    const tags = rel.tags ?? {};
    return { name: { en: tags['name:en'] ?? tags.name ?? district.name.en, ka: tags.name ?? district.name.ka }, ring: rings[0].outer };
  });
  const drawn = (district.drawnBoundaries ?? []).map((b) => ({ name: b.name, ring: b.ring.map(([lon, lat]) => proj.toLocal(lon, lat)) }));
  return [...mapped, ...drawn];
}
