# Tbilisi open world

A browser open-world game set in real districts of Tbilisi, starting with Vake.
Streets, buildings and terrain are generated from OpenStreetMap and SRTM elevation data.

## Run

```
npm install
npm run fetch:dem        # elevation tile (once)
npm run build:greybox    # convert the saved map snapshot into game data
npm run dev              # http://localhost:5173
```

- 3D view: http://localhost:5173
- 2D debug map: http://localhost:5173/tools/map.html
- Renderer benchmark: http://localhost:5173/tools/bench.html

`npm run fetch:osm` downloads a fresh map snapshot into `data/raw/<district>/`.

## Layout

- `districts/` – one folder per district: boundary, viewpoints, hand corrections
- `pipeline/` – offline scripts that turn raw data into game data
- `src/` – the game (`shared/` is used by both the game and the pipeline)
- `tools/` – debug map and benchmark pages

## Data credits

Map data © OpenStreetMap contributors (ODbL). Elevation: NASA SRTM via AWS Terrain Tiles.
