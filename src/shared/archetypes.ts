// The kinds of Tbilisi building the world is made of. Shared by the pipeline,
// which decides the kind of each footprint, and the 2D map, which shows it.

export type Archetype = 'avenue' | 'block' | 'tower' | 'old' | 'modern' | 'private' | 'garage' | 'public';

/** Order matters: the position in this list is the style number stored in the building meshes. */
export const ARCHETYPES: { id: Archetype; label: string; color: string }[] = [
  { id: 'avenue', label: '1940s–50s avenue building', color: '#c58a4a' },
  { id: 'block', label: '1960s five-storey block', color: '#d4c15a' },
  { id: 'tower', label: '1970s–80s block or tower', color: '#8b98a8' },
  { id: 'old', label: 'Older 2–3 storey house', color: '#b0563f' },
  { id: 'modern', label: '2000s–2020s high-rise', color: '#4a7fc0' },
  { id: 'private', label: 'Private house', color: '#7fae6a' },
  { id: 'garage', label: 'Garage, shed or kiosk', color: '#9a9a9a' },
  { id: 'public', label: 'Public or commercial building', color: '#9a6fb5' },
];
