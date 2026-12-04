# Tbilisi open world

A browser open-world game set in real districts of Tbilisi, starting with Vake.
Streets, buildings and terrain are generated from OpenStreetMap and SRTM elevation data.

## Run

```
npm install
npm run fetch:dem        # elevation tile (once)
npm run fetch:textures   # ground textures, CC0 from Poly Haven (once)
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
`[` `]` change the time of day, number keys jump to named places.
`?x=…&y=…&h=…` in the address starts at a map position (metres from the origin) and heading,
`?t=18.5` sets the time of day.

## Layout

- `districts/` – one folder per district: boundary, places, hand corrections (`overrides/`)
- `pipeline/` – offline scripts that turn raw data into game data
  - `build-world.ts` – streets, kerbs, sidewalks, stairs, markings and terrain, cut into 128 m tiles
  - `lib/streets.ts` – street widths and heights; `lib/ground.ts` – terrain shaped around streets
- `src/game/` – the game: tile streaming, materials, physics, character, camera, sky
- `src/shared/` – code used by both the game and the pipeline
- `tools/` – debug map, grey-box viewer and benchmark pages
- `public/world/`, `public/textures/` – generated; not committed

## Correcting the map by hand

- `districts/<id>/overrides/streets.json` – lanes, carriageway and sidewalk widths per street name or way id
- `districts/<id>/overrides/buildings.json` – building heights or storey counts per OSM id

Rebuild with `npm run build:world` after editing either file.

## Swapping the character

The player's looks are separate from movement. `src/game/character.ts` defines `CharacterVisual`
(an object to draw with its feet at the origin, facing −z, plus an `update` function that receives
speed, running, grounded). `src/game/mannequin.ts` is the placeholder; a rigged model plugs in the same way.

## Data credits

Map data © OpenStreetMap contributors (ODbL). Elevation: NASA SRTM via AWS Terrain Tiles.
Ground textures: Poly Haven (CC0).
