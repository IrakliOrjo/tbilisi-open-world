# Tbilisi open world

A browser open-world game set in real districts of Tbilisi, starting with Vake.
Streets, buildings and terrain are generated from OpenStreetMap and SRTM elevation data.

## Run

```
npm install
npm run fetch:dem        # elevation tile (once)
npm run fetch:textures   # ground and wall textures, CC0 from Poly Haven (once)
npm run build:world      # convert the saved map snapshot into the game world
npm run dev              # http://localhost:5173
```

- Game: http://localhost:5173
- 2D debug map: http://localhost:5173/tools/map.html (needs `npm run build:greybox`)
- Grey-box viewer: http://localhost:5173/tools/greybox.html (needs `npm run build:greybox`)
- Renderer benchmark: http://localhost:5173/tools/bench.html

`npm run fetch:osm` downloads a fresh map snapshot into `data/raw/<district>/`.
`npm run pipeline` runs every step in order.

In the game: `W` `A` `S` `D` walk, `Shift` run, `Space` jump, click and move the mouse to look,
`[` `]` change the time of day, number keys jump to named places, `F` steps through ×4 and ×10 speed
for looking over the map quickly (`?speed=6` in the address sets any value). `E` names the building under
the dot in the middle of the screen (its id for the corrections file, what it is drawn as, where it is) and
copies that as one line of text. The top-left panel always shows your position.
`?x=…&y=…&h=…` in the address starts at a map position (metres from the origin) and heading,
`?t=18.5` sets the time of day.

## Layout

- `districts/` – one folder per district: boundary, places, hand corrections (`overrides/`)
- `pipeline/` – offline scripts that turn raw data into game data
  - `build-world.ts` – streets, kerbs, sidewalks, stairs, markings, terrain and buildings, cut into 128 m tiles
  - `lib/streets.ts` – street widths and heights; `lib/ground.ts` – terrain shaped around streets
  - `lib/archetypes.ts` – decides which kind of Tbilisi building each footprint is
  - `lib/buildings.ts` – walls, roofs, balconies and wall clutter for one building; the colour palette
  - `lib/streetlife.ts` – where trees, lamps, benches, bus stops and parked cars go
  - `lib/furniture.ts` – the shapes of benches, bins, drinking fountains, bus shelters and park gates
- `src/game/` – the game: tile streaming, materials, physics, character, camera, sky
  - `facade.ts` – the shader that draws windows, doors, shopfronts and wall materials on flat walls
  - `streetlife.ts` – ties together everything that stands in the streets:
    `trees.ts` (four kinds of tree, three levels of detail), `lamps.ts`, `cars.ts` (parked cars and number plates),
    `signs.ts` (shop signs and street name plates), `instancing.ts` (drawing one model thousands of times)
  - `light.ts` – street-lamp light at night, shared by every material
- `src/shared/` – code used by both the game and the pipeline
  - `facadeStyles.ts` – window sizes per building type and the meaning of the bytes stored on each wall
- `tools/` – debug map, grey-box viewer and benchmark pages
- `public/world/`, `public/textures/` – generated; not committed

## Correcting the map by hand

- `pipeline/landmarks/<id>.ts` – hand-built buildings: for one OSM id, walls written out by hand in place of the
  generated ones (a leaning wall, a hollow corner), plus any ground that must be levelled under them
- `districts/<id>/overrides/streets.json` – lanes, carriageway and sidewalk widths per street name or way id
- `districts/<id>/overrides/buildings.json` – per OSM id (press `E` in the game to read it off a building):
  `material` (plaster, weathered, brick, panel, stone, ribbed, cladding), `facade: "glass"` for a glass
  office tower (its `color` is then the tint of the glass), `height` or `levels`, `archetype` (the kind of
  building it is drawn as) and `color` (wall paint, `#rrggbb`), for example
  `{ "w123456": { "archetype": "block", "color": "#c9b596" } }`

The kinds are `avenue` (1940s–50s stone and plaster), `block` (1960s five-storey), `tower` (1970s–80s panel),
`old` (2–3 storey houses), `modern` (new high-rises), `private`, `garage` and `public`. The map says when a
building was built for almost none of them, so the kind is guessed from use, storeys, shape and street.
To see the guess, open the 2D debug map and choose "Colour buildings by: building type"; click a building for its id.

Rebuild with `npm run build:world` (and `npm run build:greybox` for the 2D map) after editing either file.

## Street life

Trees come from the map where it has them (single trees and tree rows). Everywhere else they are planted by
rule: along sidewalks wide enough for them, and scattered through parks, woods and courtyards. Lamps and parked
cars are placed by rule along the streets; benches, bins, drinking fountains and bus stops stand where the map
has them. Shop signs show the real names from the map, in Georgian with the Latin name underneath.

The build writes `trees.bin` and `lamps.bin` (whole district) and puts each tile's cars, signs and
solid boxes into the tile file. Number plates on cars are random.

`gates` in `districts/<id>/district.json` adds a placeholder park entrance: a stone portal at a position and
heading. With `through`, a passage that many metres long is cut through any building standing in the way.

## Swapping the character

The player's looks are separate from movement. `src/game/character.ts` defines `CharacterVisual`
(an object to draw with its feet at the origin, facing −z, plus an `update` function that receives
speed, running, grounded). `src/game/mannequin.ts` is the placeholder; a rigged model plugs in the same way.

## Data credits

Map data © OpenStreetMap contributors (ODbL). Elevation: NASA SRTM via AWS Terrain Tiles.
Ground and wall textures: Poly Haven (CC0).
