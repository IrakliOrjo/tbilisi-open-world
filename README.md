# Tbilisi open world

A browser open-world game set in real districts of Tbilisi: Vake, Vera beside it to the east, and Mtatsminda beyond
Vera (Rustaveli Avenue, from First Republic Square to Freedom Square), and the Old Town (Sololaki, Kala, Abanotubani), built as one world, so the streets and the traffic
run on from one into the other. `districts/vake/district.json` names the boundaries: `boundaryRelation` those the map has,
`drawnBoundaries` those drawn by hand where the map has none that fits.
Streets, buildings and terrain are generated from OpenStreetMap and SRTM elevation data.

## Run

```
npm install
npm run fetch:dem        # elevation tile (once)
npm run fetch:textures   # ground and wall textures, CC0 from Poly Haven (once)
npm run fetch:character  # the stand-in character and its animations, CC0 from Quaternius (once)
npm run build:world      # convert the saved map snapshot into the game world
npm run dev              # http://localhost:5173
```

- Game: http://localhost:5173
- 2D debug map: http://localhost:5173/tools/map.html (needs `npm run build:greybox`). Its "lanes", "walkways" and "bus routes" layers show what the cars, people and buses follow, and "lights" the traffic lights (a colour for each group of streets that go together, the poles, the crossings a light runs); `?layers=lanes,bus routes&x=…&y=…&zoom=…` opens it on a place.
- Grey-box viewer: http://localhost:5173/tools/greybox.html (needs `npm run build:greybox`)
- Renderer benchmark: http://localhost:5173/tools/bench.html
- Character check: http://localhost:5173/tools/character.html

## Put it online

The game is hosted on Cloudflare (Workers static assets, `wrangler.jsonc`). `npm run deploy` builds what is
committed on `main` and publishes it as the live site; `npm run deploy -- <branch>` publishes a branch as
a preview at its own address. Uncommitted work never goes online. The world, textures and stand-in
character are taken from this checkout's `public/`, so run the pipeline first if it changed.
The first time on a computer, sign in with `npx wrangler login`.

`npm run fetch:osm` downloads a fresh map snapshot into `data/raw/<district>/`. After the box in `district.json`
has grown (a district added beside it), `npm run fetch:osm -- vake --keep` merges the download into the newest snapshot
and keeps every element that snapshot already had as it was, so nothing corrected by hand moves.
`npm run pipeline` runs every step in order.

In the game: `W` `A` `S` `D` walk, `Shift` run, `Space` jump, click and move the mouse to look.
`G` gets into the parked car you are standing beside, and out of it again once it has all but stopped; at the
wheel `W` is the accelerator, `S` the brake and then reverse, `A` `D` steer and `Space` is the handbrake.
`[` `]` change the time of day, number keys jump to named places (`0` is the tenth, `=` the eleventh, `-` the garage), `F` steps through ×4 and ×10 speed
for looking over the map quickly (`?speed=6` in the address sets any value). `E` names the building under
the dot in the middle of the screen (its id for the corrections file, what it is drawn as, where it is) and
copies that as one line of text. The top-left panel always shows your position.
`?x=…&y=…&h=…` in the address starts at a map position (metres from the origin) and heading,
`?t=18.5` sets the time of day, `?character=<folder>` plays as another character from `public/characters`.
`?traffic=0&people=0` turns the moving cars and the pedestrians off; other numbers scale them (`0.5` half, `2` double).
`?near=250` loads the detailed streets within 250 m instead of 300 m (230 m at low), for measuring what that distance costs.

## Layout

- `districts/` – one folder per district: boundary, places, hand corrections (`overrides/`)
- `pipeline/` – offline scripts that turn raw data into game data
  - `build-world.ts` – streets, kerbs, sidewalks, stairs, markings, terrain and buildings, cut into 128 m tiles
  - `lib/streets.ts` – street widths and heights; `lib/ground.ts` – terrain shaped around streets
  - `lib/archetypes.ts` – decides which kind of Tbilisi building each footprint is
  - `lib/buildings.ts` – walls, roofs, balconies and wall clutter for one building; the colour palette
  - `lib/streetlife.ts` – where trees, lamps, benches, bus stops and parked cars go
  - `lib/nav.ts` – the lanes cars follow, the bus lanes and bus routes, and the walkways people follow, written to `nav.json` and `nav.bin`
  - `lib/islands.ts` – the bus-stop platforms in the middle of an avenue
  - `lib/signals.ts` – the traffic lights: which junctions and crossings have them and how they run
  - `check-traffic.ts` – runs the traffic and pedestrians with nobody watching and reports jams and collisions
  - `lib/furniture.ts` – the shapes of benches, bins, drinking fountains, bus shelters and park gates
- `src/game/` – the game: tile streaming, materials, physics, character, camera, sky
  - `driving.ts` – getting into a parked car, driving it and getting out; `vehicle.ts` – the car's physics
    (a box on four sprung, ray-cast wheels) and the numbers that decide how it feels
  - `figure/` – the player's model: `load.ts` reads a character folder, `rig.ts` fits any model to the game
    (size, facing, feet on the ground), `humanoid.ts` works out which bone is which, `retarget.ts` plays one
    skeleton's animation on another, `clips.ts` measures clips (walking speed, footfalls, the parts of a jump),
    `animator.ts` blends standing, walking, running, jumping and landing
  - `facade.ts` – the shader that draws windows, doors, shopfronts and wall materials on flat walls
  - `streetlife.ts` – ties together everything that stands in the streets:
    `trees.ts` (four kinds of tree, three levels of detail), `lamps.ts`, `cars.ts` (the car models, parked and driven, and number plates),
    `signs.ts` (shop signs and street name plates), `instancing.ts` (drawing one model thousands of times)
  - `light.ts` – street-lamp light at night, shared by every material
  - `population.ts` – ties the moving cars and the pedestrians to the player, the camera and the physics;
    `nav.ts` reads the lanes and walkways, `trafficSim.ts` moves the cars and buses, `buses.ts` is the bus timetable, `signalHeads.ts` draws the traffic lights, `peopleSim.ts` moves the walkers,
    `crowd.ts` draws all the walkers in two draw calls
- `src/shared/` – code used by both the game and the pipeline
  - `facadeStyles.ts` – window sizes per building type and the meaning of the bytes stored on each wall
- `tools/` – debug map, grey-box viewer, benchmark and character check pages
- `public/world/`, `public/textures/`, `public/characters/standin/` – generated or downloaded; not committed
- `public/characters/` – one folder per character; `characters.json` says which one the game starts with

## Correcting the map by hand

- `pipeline/landmarks/<id>.ts` – hand-built buildings: for one OSM id, walls written out by hand in place of the
  generated ones (a leaning wall, a hollow corner), plus any ground that must be levelled under them (`pads`) or
  left out (`pits`: a hole the landmark fills itself, such as a ramp down to a garage). A landmark that lets the
  generator draw most of the house can give it another `outline`, `cuts` (openings in a wall, between two points
  and up to a height), `passages: false`, `signs` (the real colours of the boards over its mapped shops), a `look`
  of its own (walls, roof, bay width), a `finish` for every wall (small panes, white frames), `doors` (the points
  on the walls where the entrances are), `tidy` (no air conditioners, dishes or laundry on the walls) and `sink`
  (metres to seat the house lower than its lot's average ground, on a slope)
- `districts/<id>/overrides/streets.json` – lanes, carriageway and sidewalk widths per street name or way id,
  `turn` (the arrows on the lanes at the far end of a one-way street, left lane first: `left|through|through`),
  `trees` (`plane` or `broadleaf` for an unbroken row of street trees, `none` for none), `walk: false` to keep
  people on foot off a yard lane, a path or a stair, `cars: false` to keep the traffic off a street, `noTurnTo` (way ids)
  for turns nobody makes that the map does not forbid, and `half` (metres each side of its line) for the width of a path or a stair;
  `deck: "arch"` carries a bridge on one stone arch instead of a slab on piers, and `surface` (`setts` or `asphalt`)
  corrects what a carriageway is paved with (the map's sett and cobblestone streets are laid in setts by themselves).
  A footbridge is built only where its way, and those of the stairs up to it, have a `profile`: the height of the deck along it
  as `[metres from the way's first point, metres above the sea]`, `null` for the ground there. People then walk over it and its
  stairs are made; the deck itself is drawn by a hand-built landmark (`pipeline/landmarks/oldtown-bridge-of-peace.ts`),
  or as plain planks and railings with `"deck": "timber"`
- `districts/<id>/overrides/cafes.json` – café terraces the map does not know about: for a building id and a point at its
  shopfront, an awning with the café's name on it (plain or striped), tables and chairs, planter boxes round the
  terrace, umbrellas and benches, in the real colours (fields in `pipeline/lib/cafes.ts`)
- `districts/<id>/overrides/props.json` – single things set down by hand at a place and heading: `hedge` (a kerbside
  bed of clipped shrubs), `shrub` (one clipped ball), `bistro` (a folding café table with chairs), `statue`, `cone`,
  `wastepoint`, `paving`, and the bench, bin, fountain, planter, umbrella and table the map also places; `wall` (a low
  wall of stone setts, along a `line` of points), `truss` (a lattice girder of painted steel on posts) and `model`
  (a sculpture made elsewhere: `public/props/<model>/<model>.glb`, front at +z, stood by the game at its `height`,
  `lift` above the ground, solid if given a `width` and `depth`; a shrub much taller than wide is drawn as a conifer);
  `bed` (a kerbed bed of bare earth for shrubs and trees to stand in: `width` along its front, `depth` at its
  right-hand end and `depth2` at its left, so it can taper; `color` the earth, `color2` the kerb), `tree` (one tree
  planted by hand: `species` plane, broadleaf, pine or cypress, its `height`, and `clear`, the radius within which
  the trees the rules planted are taken out, 5 m unless given) and `clear` (only takes those trees out; with `cars: true` also
  the cars the rules parked within it, and with `trees: false` it leaves the trees standing)
- `districts/<id>/overrides/paving.json` – outlines of ground to pave and raise like a sidewalk where the map leaves
  it bare (a forecourt between the sidewalk and the shopfronts); with `"as": "setts"`, paved flush with the ground
  instead, slopes included (a park plaza and its banks); with `"as": "island"`, a raised island cut out of the carriageway; with `"as": "striped"`,
  nothing is paved but the kerbs inside the outline are painted black and white
- `districts/<id>/overrides/ground.json` – outlines where the land is cut or filled by hand: to a `level` (metres,
  or relative to the ground at a `rel` point), or sloping `from` one point `to` another between two `levels`,
  blending back over a `margin` (2 m unless given). Paths and stairs are solved on the reshaped ground; a stair cut
  into a bank gets stone cheeks. The ground is a 2 m grid, so a cut has sloping banks, not upright walls. `rivers` gives a river's
  fall across the map by its id (`from`, `to` and the water's `levels` at the two, metres above the sea)
- `districts/<id>/overrides/gorges.json` – gorges cut out of the land along an exact outline, with upright rock between the
  floor and the rim (`lib/gorge.ts`): `ring` (the top edge) and/or `along` a stream, the `floor` as points with their heights,
  `exits` where the floor runs out level on to the land, `water`, `pools`, a `rail` along the edge, and `falls`. A later gorge
  is cut into those before it. Houses beside one keep their ground
- `bareLand` in `districts/<id>/district.json` – corners of the box left as bare ground, without streets, buildings or
  trees: backdrop that would only cost memory
- `districts/<id>/overrides/cover.json` – land cover drawn by hand over the map's own: outlines of `wood` (trees close
  together on a forest floor), `grass` or `bare`, drawn in order so a later one cuts into an earlier one (the forest round
  Turtle Lake that the map does not have, and the lawns of its promenade)
- `detailZones` in `districts/<id>/district.json` – places outside the district boundary that are still built at full
  detail: everything within `margin` metres of the listed OSM ways (Turtle Lake, its road and its cable car). A lake or big
  pond gets its shore levelled to one water height, a few metres below any road that runs beside it
- Piers (`man_made=pier`) on a lake are built as timber decks on posts, railed where they stand over the water, and
  an aerial tramway (`aerialway=cable_car`) whose line is built in detail gets its ropes, its towers (as tall as the
  ropes need to clear the slope) and two cabins that shuttle to and fro in the game (`src/game/ropeway.ts`,
  `game.ropeways.cabins`); trees under the ropes are cleared
- `districts/<id>/overrides/buildings.json` – per OSM id (press `E` in the game to read it off a building):
  `material` (plaster, weathered, brick, panel, stone, ribbed, cladding), `facade: "glass"` for a glass
  office tower (its `color` is then the tint of the glass), `height` or `levels`, `archetype` (the kind of
  building it is drawn as), `color` (wall paint, `#rrggbb`), `base` (a rusticated stone base under the paint:
  `{ "levels": 2, "color": "#7f766d" }`, one storey when `levels` is left out; with `"as": "bands"` it is smooth
  render scored in level bands instead of stone blocks) and `ground` (what the street side of
  the ground floor is: `shops`, `homes` or `arcade`), or `skip: true` for an outline that is no house (the canopy
  over the Bridge of Peace, which its landmark draws), for example
  `{ "w123456": { "archetype": "block", "color": "#c9b596" } }`

Where the map runs a lane or path through a building at street level (`tunnel=building_passage`), the
build cuts an archway through it one storey high, lined inside, so you can walk or drive into the yard.

The kinds are `avenue` (1940s–50s stone and plaster), `block` (1960s five-storey), `tower` (1970s–80s panel),
`old` (2–3 storey houses), `modern` (new high-rises), `private`, `garage` and `public`. The map says when a
building was built for almost none of them, so the kind is guessed from use, storeys, shape and street.
To see the guess, open the 2D debug map and choose "Colour buildings by: building type"; click a building for its id.

Rebuild with `npm run build:world` (and `npm run build:greybox` for the 2D map) after editing either file.

## Reviewing streets against Google Maps

`districts/<id>/review/<area>-steps.json` lists the steps of a street review (which streets, which side, which landmarks).
`npm run review:stops` turns it into `<area>-stops.json`: a place to stand every 35 m (70 m in small lanes), with its
map position, its Street View links and its spot in the game. With `GOOGLE_MAPS_KEY=…` in `.env` it also asks Google's
Street View metadata service which stops were photographed, when, and whether by Google's own car.

`npm run review:match -- V1.1-03` takes the game's picture at a stop, framed as Street View frames it (the game must be
running: `npm run dev -- --port 5183 --strictPort`). Given the address of an open Street View instead, in quotes, it uses
exactly that spot, heading, tilt and field of view. More at the top of `tools/review/match.mjs`. The pictures go to
`.review/`, which is not committed; Google's pictures are only looked at in the browser, never saved.

## Street life

Trees come from the map where it has them (single trees and tree rows). Everywhere else they are planted by
rule: along sidewalks wide enough for them, and scattered through parks, woods and courtyards. Lamps and parked
cars are placed by rule along the streets; benches, bins, drinking fountains, bus stops and the steel columns
of underground rubbish containers stand where the map has them. Shop signs show the real names from the map, in Georgian with the Latin name underneath.

The build writes `trees.bin` and `lamps.bin` (whole district) and puts each tile's cars, signs and
solid boxes into the tile file. Number plates on cars are random.

`gates` in `districts/<id>/district.json` adds a placeholder park entrance: a stone portal at a position and
heading. With `through`, a passage that many metres long is cut through any building standing in the way.

## Driving

Any parked car can be driven. Parked cars are drawn thousands at a time and cannot move, so the one you get
into is swapped on the spot for a real car with its own physics, in the same paint and with the same plate.
A car you have driven stays a real car where you leave it (the nearest six are kept) and can be taken again.

The camera swings round behind the car a moment after you stop moving the mouse. The number keys take the car
with you. At the edge of the built district the car is put back on the road.

How a car feels is set by the `TUNING` numbers at the top of `src/game/vehicle.ts`: acceleration, top speed,
braking, grip, how far the wheels turn, and the springs. The three bodies share them and differ by weight.

## People and traffic

The build works out two networks from the map. **Lanes**: every street that carries traffic (not yard lanes, and
not streets too narrow for two cars to pass) gets its lanes, clear of the cars parked at the kerb, joined across
each junction by a curve for every turn the map allows (its turn restrictions are followed; there are no U-turns).
**Walkways**: the sidewalks beside the streets, the sidewalk lines, paths and stairs the map has, yard lanes, and
crossings where the map marks one or the street is narrow enough to cross anywhere.

About 40 cars and 70 walkers are kept around the player at the busiest hours, fewer in the evening and a handful
at night. New ones appear only out of sight or far off, and those left behind are dropped. Cars keep their
distance, slow for bends, give way at junctions (the bigger street first, a left turn after oncoming traffic, and
nobody enters a junction they cannot leave), stop for people on a crossing and for the player. At a zebra the
cars stop for people waiting, in turns, so a busy crossing does not hold the street up for good; elsewhere
people wait for a gap. Walkers keep to the right, step round the player and jump clear of the car the player drives.
People wait at the bus stops. The nearest ten cars are solid; walkers are not.

**Buses** run on their real lines. The build reads the bus lanes the map marks (on Chavchavadze Avenue the two
middle lanes, with the stops on islands between them) and the route of every line through the area, and gives
each route the lanes it drives and the places it stops. In the game every line has buses on it all along its
route, most of them only counted; one becomes a real bus when it comes within about 250 m, out of sight. A bus
shows its line number and where it is going, pulls up at each stop for some seconds while the people waiting
there get on and one or two get off, and drives on. There are two models, the 12 m city bus (blue or green) and
the blue minibus, both built in code like the cars. Cars keep out of the bus lanes. `src/game/buses.ts` is the
timetable; the numbers at its top set how near a bus becomes real and how many there can be.

Where junctions stand a few metres apart (the two sides of an avenue, the triangle at Vake Park) the short lanes
between them count as part of the crossing: a car takes the whole way through in one go or waits outside it. A
car that has stood at its line for twenty seconds is let in by the others.

Where two streets leave a point at a narrow angle (a slip road peeling off, the two halves of a divided avenue
coming together, the bus road joining Chavchavadze Avenue) their lanes would lie on top of each other for the
first twenty or thirty metres. They are cut back to where they are clear of each other (`CLEAR`, `FAN` in
`pipeline/lib/nav.ts`), and the ground before that is part of the junction, crossed on longer curves that take
turns. The build report counts the lanes still lying within a car's width of each other without being joined;
`NAV_DEBUG=1 npm run build:world` lists them. Those left are bridges that cross a road with no height between the
two: the bridge heights are at fault there, not the lanes.

**Traffic lights** stand where the map has them: 47 sets for 93 junctions, and 37 crossings on their own. The map says
where the signals are, not how they run, so the build works that out (`pipeline/lib/signals.ts`): junctions a
few metres apart share one set of lights; the two directions of a street get their green together and the
street across goes next; a crossing for people walks while the cars that would drive straight over it are held
(cars that have turned on the way give way, as at any crossing); a signalled crossing away from a junction
alternates between the cars and the people. The timings are a guess, the same everywhere: 40 s of green for an
avenue, 20 s for a side street, 3 s of amber, 2 s with everything red, 14 s for people on a crossing of their
own; they are the numbers at the top of that file. Cars stop at the painted line, people wait for their green,
and the lamps on the poles show what both obey. A car waiting at red, or in the queue behind one, does not
count as stuck. Where a street is full, the room that opens in it goes to whoever has waited longest for it.

Where the map lists a street's lanes one by one, the game follows it: more lanes one way than the other (four
up to the lights at Vake Park, two coming back), the arrows that keep a lane for one turn, no parking at the
kerb there. The line beside a bus lane is unbroken and the lane has BUS painted on it. People who get off a bus
at an island in the middle of the avenue walk along it to the nearest crossing and wait there for their green.

**People and the kerb.** Nobody on foot should be where a car's side sweeps past. The build keeps them clear
(`buildWalkways` in `pipeline/lib/nav.ts`): a walkway stops 0.6 m short of the carriageway and 1.5 m from the
middle of the nearest lane, further back where it meets the street at a slant; one that runs close beside a lane is
narrowed; a few metres of sidewalk that lead only into the mouth of a side street are left out; the short links
kept for buses are not walked down the middle. A crossing counts as over a lane from the place where a car
would first meet somebody on it to the place where it would last (a few metres apart when it goes over at a
slant), also when it only comes right up to the lane. In the
game, people draw in to the line of the walkway as they come up to a crossing, look over the whole way across
before stepping off the kerb (not only the first half, where the map joins two halves in the middle of the
road), and no new car appears just before a crossing somebody is on. `npm run check:traffic` prints the times a
moving car came within 1.1 m of a walker as "hits": it should be 0 at every place.

**Coming and going.** New cars appear out of sight or more than 150 m off, and a car more than 260 m from you
is taken away; buses come on top of the number of cars asked for. A car that leaves the map (the lanes end a few
hundred metres beyond the built streets) drives straight on past the end of its lane until nobody can see it.

**Going round.** A car that comes up behind a bus standing at its stop, or behind a car you have left in the
road, stops a little further back than in a queue and then drives round it: into the lane beside it when that
runs the same way, otherwise over the middle of the street when nobody is coming the other way, nor about to
turn in from the next junction. It waits for a gap in the lane beside it like any driver, taking a smaller one
the longer it has stood, and comes back into its own lane beyond. On a street with one lane and nothing beside
it (most one-way side streets) there is no way round and the cars wait, as they would. Nobody drives round a
queue, a red light or a car that is only waiting to turn. A car is let into a junction only when there is room
beyond it after those still rolling up to the queue there have stopped, so the queue behind a left car does not
stand across the junction before it.

`npm run check:traffic` runs both simulations for ten simulated minutes at each named place and prints the
average speed, how long cars stood (time at a red light is counted apart), any overlaps, what the buses did, and
for the first vehicles that stand two minutes what each was waiting for. Then it leaves a car in a busy lane at
each place for three minutes and counts how many got past it, how long the longest wait behind it was, and
whether anybody touched it or each other on the way round (both must be 0). `WHY=<lane number> npm run check:traffic`
adds what the cars standing on that lane were waiting for, `SHOW=1` which two vehicles overlapped, and `SEED=<number>`
runs it with other random traffic (one run is one sample: rare faults need several). The numbers at the top of `src/game/population.ts` set how
many cars and people there are; those at the top of `src/game/trafficSim.ts` set how the cars drive.

## Your own character

```
npm run add:character -- path/to/model.glb --name me
```

copies the model to `public/characters/me/`, writes a `character.json` beside it and makes it the character the
game starts with. Then open http://localhost:5173/tools/character.html?character=me : it shows the model on a
moving floor with buttons for each movement, and lists what was found in the file.

The model can be `.glb`, `.gltf` or `.fbx`, any size, facing any way, modelled with its arms out or down. It needs a
skeleton (a bare mesh can be rigged for free at mixamo.com). It does not need animations: every movement it has
no clip for is borrowed from the stand-in and fitted to its skeleton. If it has its own, they are used: clips are
matched to movements by name ("Idle", "Walking", "Run", "Jump"…). Animations saved as separate files (as Mixamo
gives them) go on the same command line after the model:

```
npm run add:character -- me.fbx Walking.fbx Running.fbx Jump.fbx --name me --height 1.8
```

`character.json` – only `model` is required:

- `model` – the file name
- `height` – standing height in metres; the model is scaled to it. Left out, a model between 1.2 and 2.3 units
  tall is taken to be in metres and kept, anything else is scaled to 1.75 m
- `capsule` – `{ "radius": 0.3, "height": 1.7 }`, the shape used for collisions; left out, it is fitted to the height
- `animationFiles` – more files to take clips from
- `animations` – which clip plays for which movement, when the names do not say: `idle`, `walk`, `run`, `sprint`,
  `jump`, `fall`, `land`, `enterCar`, `exitCar`, `drive`. Each is a clip name, or `{ "clip": "Run", "speed": 4.2 }`
  to state the ground speed in m/s the clip is drawn for (otherwise measured from the feet)
- `borrow` – the character to borrow missing movements from (default `standin`), or `false` for none
- `bones` – for skeletons with unusual bone names, body part → bone name: `hips`, `head`, `leftHand`, `rightHand`,
  `leftFoot`, `rightFoot` are usually enough; the upper and lower arm and leg, shoulders and toes can be named too

A jump that is one clip from crouch to landing is split into push-off, a held pose in the air and the landing.
Walks and runs that travel forward are made to stay on the spot. If the character cannot be loaded, the game
says why and uses a built-in figure (`src/game/mannequin.ts`).

To go back to the stand-in, set `"use": "standin"` in `public/characters/characters.json`.

## Data credits

Map data © OpenStreetMap contributors (ODbL). Elevation: NASA SRTM via AWS Terrain Tiles.
Ground and wall textures: Poly Haven (CC0).
Stand-in character and animations: Universal Animation Library by Quaternius (CC0).
