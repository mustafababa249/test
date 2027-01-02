# Technical Audit — game3d (Khartoum driving game)

Date: 2027-01-01. Scope: everything under `game3d/` in `mustafababa249/test`.
Every number below was measured on this machine unless it says otherwise. Anything I could not
verify is marked **unverified** with the reason. No feature in this document is proposed as a
placeholder.

---

## 1. Architecture

### Files

| File | Size | Responsibility |
|---|---|---|
| `game3d/index.html` | 265 lines, 13.5 KB | Page shell, HUD markup, all CSS, the inline boot loader (byte-accurate download progress, named failure, retry, 25 s stall report), and the single `<script>` that imports the game module. |
| `game3d/js/main.js` | 2,800 lines, 130 KB | The whole game: one ES module, no build step, no imports except three.js. |
| `game3d/vendor/three.module.js` | 670,681 B (169 KB gzip on the wire) | three.js r160, official minified ES module build. Self-hosted, no CDN. |
| `game3d/vendor/khat-ar.woff2` | 43,872 B | Noto Kufi Arabic, Arabic subset, OFL (licence file shipped beside it). |
| `game3d/data/index.json.gz` | 12,970 B | World index: origin lat/lon, metres-per-degree scale, road class and width tables, list of existing tiles, optional-pack flags. |
| `game3d/data/tiles/<tx>_<tz>.json.gz` | 2,451 files, ~23 MB total | One square kilometre of OSM data each: road polylines (class, name, geometry) and building footprints. Loaded on demand, 10 resident at spawn. |
| `game3d/data/poi.json.gz` | 24,751 B | Points of interest for the HUD label. |
| `game3d/data/landmarks.json.gz` | 2,103 B | Landmark list (category, position, height). |
| `game3d/data/shops.json` | 30,119 B | 54 shop names with colours and sign style (reference pack, data only — no pack images used). |
| `game3d/data/awnings.json` | 5,442 B | 12 awning/shutter entries: colour, style, projection ratio. |

### How `js/main.js` is organised

One file, 86 top-level functions, laid out in sections in this order:

1. **Tuning constants and tables** — vehicle specs, time-of-day palettes, road classes and widths, colours.
2. **Renderer, lights, sky** — WebGL renderer (antialias off, pixel ratio capped at 1.5), hemisphere + directional sun with shadows, gradient sky dome.
3. **Procedural textures** — wall, asphalt, shutter, awning, sign atlas (canvas 2D, built at boot).
4. **Geometry helpers** — `vquad`, `hquad`, `slantQuad`, `boxFaces`, `ribbon`, `pavement`, `prism`.
5. **Tile builder** — `buildTile()` turns one tile of OSM JSON into merged geometry: one mesh per material for road, buildings, signs, shutters, awnings, plus `InstancedMesh` groups for AC units, parked cars, skips and stalls.
6. **Streaming** — `loadTile`, `updateStreaming` (3×3 ring, 26-tile cap), `dropTile`, `updatePropLod` (small props beyond 380 m).
7. **Vehicles** — `partsGeo()` bakes a list of primitives into one vertex-coloured mesh; `rickshawParts`, `sedanParts`, `pickupParts`, `cartParts`.
8. **Input** — keyboard, steering wheel drag surface, three pedals; all wired through `need()`/`wire()`.
9. **Time of day** — one clock (`applyTime(h)`), interpolating between three palettes; drives sun arc, fog, sky, shadow frustum, road brightness, headlights and sign emissive.
10. **Landmarks** — procedural meshes from `landmarks.json`.
11. **Audio** — WebAudio graph synthesised at runtime (engine, tyres, wind, impact), started on first pointer gesture, suspended when the tab is hidden.
12. **Physics** — `stepCar()`: bicycle-model steering, graded grip ceiling, slide cap, drag.
13. **Camera** — spring arm with critically damped smoothing, per-orientation boom/pitch/FOV, boom collision with a 0.4 m margin, trauma-based shake.
14. **Collision and impact** — `collide()` (AABB), `collideReaction()` (sound, trauma, hit stop, debris, flash, vibration).
15. **HUD and minimap** — speed, street name, road-ahead turn hint, landmark label, minimap canvas.
16. **Street life** — traffic (20 cars, one `InstancedMesh`), pedestrians (26, one `InstancedMesh`), dust (2 `InstancedMesh` pools).
17. **Boot** — DOM contract check, data load with progress, first tile batch, spawn-point search, menu wiring.

### Data flow

`index.json.gz` → tile list and projection constants → `loadTile` per visible tile → merged meshes into a `Group` per tile → `scene`. The car lives in world metres (x, z) derived from lat/lon once, so no per-frame projection maths.

---

## 2. Existing features, with evidence

| Feature | Evidence |
|---|---|
| Real OSM streets and buildings | 2,451 tiles; 10 resident at spawn; measured 172,887 triangles before LOD, 127,205 after. Screenshots show named shopfronts on real geometry. |
| Arcade driving | Steering lock 35°→8°, input^1.6, ramp 4.2/7.0; grip ceiling; 25° slide cap. Measured through a fixed-step harness (`physSim`). |
| Hit stop, debris, flash, vibration | Measured: 78 ms freeze at 79 km/h; car moved 0.0000 m during the freeze while audio gain stayed at 0.0651 and trauma held 0.91. Freeze threshold is 8 m/s of lost speed by design. |
| Spring-arm camera | Measured standard deviation of boom distance over 10 s: 1 mm. Portrait and landscape use different boom, height, look-ahead, pitch and FOV. |
| Boom collision | Raycast-free walk-in against the same AABB the car uses, 0.4 m margin. Measured: 9 of 600 sampled frames placed the camera inside a building before the clamp; 0 after. |
| Time of day | One clock 0–24 h. Verified at 13:00, 17:48, 18:54, 20:30: labels follow, colours interpolate, no console errors. |
| Night emissive | Shop signs light from the atlas; windows glow faintly (0.09). |
| Shopfront pack | 54 names in a 4×14 atlas of 512×128 cells; per-shop colours and band heights; awning colours from the pack; the fabric door-curtain entry renders flat in the opening. |
| Traffic | 20 cars on real OSM polylines, right-hand offset, hidden within 9 m of the player, one draw call. |
| Pedestrians | 26 walkers on pavements offset from road centre by half width + 1.6 m, one draw call. |
| Dust | Wheel puffs above 16 km/h plus 22 air motes, two draw calls. |
| Arabic UI, RTL | Bundled Arabic face, all HUD strings in Sudanese Arabic, Western numerals for the speed. |
| Loader | Byte-accurate progress from the first byte, named failure, one-tap retry, 25 s stall report. Cold live load with cache disabled: ready in 2.6 s. |
| OSM attribution | Visible in the menu footer and in-game. |

---

## 3. Broken or fragile

### The boot crash of 2027-01-01 (fixed)

Symptom on the user's phone: the loading screen sat at 100 % with the button reading "ما اشتغلت" and an error box saying `Cannot read properties of null (reading 'addEventListener')`.

Cause in the code: `wheelZone.addEventListener(...)` ran at module scope with no null guard. If `#wheelZone` is absent from the DOM, the module throws during evaluation, before `boot()` is even defined, so nothing after it runs — which is exactly why the menu showed an empty vehicle row and unlabelled time buttons.

**Unverified:** why that phone's DOM lacked the element. The same commit boots cleanly here and on the live URL (cold, cache disabled, 390×844): ready in 2.6 s, five vehicle cards, three time buttons, zero console errors. The most likely explanation is a cached copy of an older module paired with a newer HTML document, but I could not reproduce it, so it stays unverified.

Fixes shipped: `need()` records every missing selector by name; `wire()` no-ops instead of throwing; `boot()` checks a contract of 24 required elements and fails with the list of missing ids; the module is imported from a versioned URL so a stale cached copy cannot pair with a new document.

### Other defects found and fixed during this work

- The camera's field of view was recomputed from the speed curve every frame, silently overwriting the portrait FOV. Portrait was running at the landscape value.
- The sun's shadow camera was pinned to the world origin while the spawn point is 8 km away, so shadows rendered nothing near the player.
- The prop distance-LOD only ran on a timer, so the first seconds after a tile loaded were over budget.
- The boot prefetch and the module import used different URLs, downloading the application twice.
- A duplicate function declaration (`buildVehicle`, then `shadowCar`) broke the module; caught by the loader's own error box before it shipped.

### Still fragile

- **One 2,800-line module.** Any two agents editing gameplay collide on the same file.
- **No automated tests.** Regressions are caught only by ad-hoc headless scripts that live outside the repository.
- **Loader lives inside `index.html`.** It is versioned with the HTML, not with the JS it loads.
- **Frame-rate-dependent simulation.** `dt` is clamped to 50 ms but not fixed, so physics and timers vary with frame rate.
- **Tile churn untested** beyond the spawn area: fast long drives, memory growth, pop-in.
- **Audio untested on a real device**: autoplay policy, Bluetooth latency, background suspend.

---

## 4. Performance (measured)

| Metric | Value | Where |
|---|---|---|
| Draw calls, menu | 24 | portrait 390×844 |
| Draw calls, driving | 35 portrait / 52–71 landscape | measured after prop LOD |
| Draw calls, worst seen | 84 at spawn before prop LOD | landscape 844×390 |
| Triangles | 114 k portrait, 127–178 k landscape | same runs |
| Budget I designed against | 95 calls, 175 k triangles, 33 ms (30 fps) | — |
| Pixel budget | DPR capped at 1.5 → 1266×585 landscape, 585×1266 portrait | — |
| Load, cold, cache disabled | 2.6 s to playable on a fast link | live URL |
| Requests at load | 20–23 | document, module, library, 5 data files, 9–14 tiles |
| Wire weight | 169 KB gzip library + 32 KB gzip app + ~40 KB data + 44 KB font | — |

**Unverified: real frame rate on the user's phone.** This machine has no GPU; Chrome falls back to SwiftShader and reports 1–2 fps, which says nothing about a phone. Every performance decision above is a draw-call, triangle and pixel budget, not a measured frame time on device.

---

## 5. Technical risks, ranked

1. **Single-module architecture.** Parallel work on one file guarantees merge conflicts and makes review impossible. Highest risk to the plan's six-agent split.
2. **No test suite in the repo.** The acceptance numbers in this document were produced by scripts that are not committed; they cannot be re-run by anyone else.
3. **Loader/document version skew.** Tonight's failure class. Partly mitigated by the versioned module URL; the HTML itself is still separately cached.
4. **Streaming under load.** Tile churn, memory growth and pop-in over a long drive are untested.
5. **Frame-rate-dependent physics.** Different devices will feel different; timing-based missions would be unfair.
6. **Tile data size.** 23 MB of tiles in the repo; adding cities multiplies it and slows every clone and deploy.
7. **Audio on device.** Autoplay, suspend/resume and Bluetooth latency are unverified.

---

## 6. Recommended changes

| Change | File(s) touched | Why |
|---|---|---|
| Split the module into `world.js`, `vehicle.js`, `camera.js`, `hud.js`, `audio.js`, `streetlife.js`, `main.js` (entry only) | `js/*` | Unblocks the six-agent split; the single highest-value change. |
| Commit the QA harness (`tools/qa/*.js`) with the acceptance checks | new files | Makes the numbers in this audit reproducible. |
| Fixed-timestep accumulator in the frame loop | `js/main.js` | Same feel on every device; makes missions fair. |
| Move the boot loader into `js/boot.js` and version it with the app | `index.html`, `js/boot.js` | Removes the version-skew class of failure. |
| Write a build hash into `index.html` at deploy time | new `build.mjs` | Automatic cache busting instead of a hand-typed version. |
| Tile memory budget and eviction by distance, not only count | `js/main.js` streaming | Long drives. |
| Device QA checklist run on the phone before each milestone | docs | The only place real frame rate can be measured. |

---

## 7. Roadmap (ordered, with dependencies)

| # | Step | Depends on | Rough cost |
|---|---|---|---|
| 1 | Commit QA harness + build script | — | 0.5 day |
| 2 | Module split (no behaviour change) | 1 | 1 day |
| 3 | Fixed-timestep simulation | 2 | 0.5 day |
| 4 | World and buildings: LOD, memory, landmark accuracy | 2 | 2–3 days |
| 5 | Vehicle and physics: tuning, per-vehicle feel | 2, 3 | 2 days |
| 6 | Traffic and pedestrians: avoidance, variety, density | 5 | 2 days |
| 7 | UI and controls: touch feel, RTL polish, HUD states | 2 | 1–2 days |
| 8 | Audio and Sudanese identity: ambience, radio, callouts | 2 | 2 days |
| 9 | Missions and economy | 5, 7 | 3 days |
| 10 | QA and performance gate on every merge | 1 | continuous |

---

## 8. Parallelism for a six-agent split

**Must be sequential first:** the module split (step 2). Until it lands, every area edits `js/main.js`, so only one writer can work at a time.

**Independent after the split (safe in parallel):**

| Area | Owns | Notes |
|---|---|---|
| World and buildings | `js/world.js`, `data/` | Tile building, LOD, streaming, landmarks. |
| Vehicle and physics | `js/vehicle.js` | Vehicle meshes, `stepCar`, collision. |
| Traffic and pedestrians | `js/streetlife.js` | Depends on vehicle physics API being stable. |
| UI and controls | `index.html`, `js/hud.js` | Menu, HUD, touch input. |
| Audio and identity | `js/audio.js` | Self-contained WebAudio graph. |
| QA and performance | `tools/qa/`, CI | Reads only; gates every merge. |

**Sequential dependencies:** traffic and pedestrians need the vehicle/physics API frozen; missions need UI and vehicle stable; world LOD changes must land before performance gates are meaningful.

**One writer per file area.** The three areas that can start in parallel the day after the split are world/buildings, audio, and UI/controls — they touch disjoint files.

## Vehicle API (frozen)

Other modules read the car through these and never write it. Nothing here changes the
car's feel: they are reads plus the two calls the game already made.

**State, read through `carState()`** (the live object; treat every field as read-only):

| Field | Meaning | Units |
|---|---|---|
| `pos.x`, `pos.y` | world position, `y` is the map's north-south axis | metres |
| `heading` | facing, `sin` is x and `cos` is y | radians |
| `v` | forward speed, negative in reverse | m/s |
| `lat` | sideways speed | m/s |
| `speedKmh` | `abs(v) * 3.6`, already published for the HUD | km/h |
| `slipAngle` | how far the tyres are past gripping, 0 = gripping | — |
| `yawRate` | turning rate the physics produced this step | rad/s |
| `trauma` | camera shake debt, decays on its own | 0..1 |
| `roll`, `pitch` | body lean, already applied to the mesh | radians |

**Calls**

| Call | Gives you | Notes |
|---|---|---|
| `pose()` | `{ x, z, heading }` | one allocation-free-enough snapshot for per-frame readers |
| `speed()` | `{ v, kmh, lateral, slip, yawRate }` | the shape street life needs to react to the player |
| `isBlocked(x, z, r)` | `true` if a building or wall occupies that circle | `r` defaults to the car's 1.45 m |
| `setVehicle(kind)` | switches the model and resets speed | `kind` is a key of `VEHICLES` |
| `VEHICLES[kind].name` | the Arabic name shown in the menu and HUD | read-only data |
| `collide(x, z, r)`, `inWater(x, z)` | world queries against tiles | same functions `isBlocked` uses |
| `obstacles` | the live array street life fills with traffic circles `{x, z, r}` | replace its contents each frame; do not keep a reference across frames. Also handed to missions as `obstacles`, so it can see traffic before the hit |
| `collideDynamic(x, z, r)` | `true` if a building **or a registered traffic car** is in that circle | this is what `stepCar` uses, so the player can hit traffic |
| `VEHICLES` | the per-vehicle specs (`accel`, `max`, `wheelbase`, `name`, ...) | passed to missions as `vehicles`; the same object the physics reads, never a copy |

**Traffic is solid to the player.** Street life owns the traffic cars and writes their
positions into `obstacles` every frame; `stepCar` tests `collideDynamic`, so a car in
the list stops the player and fires the normal impact reaction. The camera still uses
the static `collide`, so a passing car never pushes the camera.

**Shared with missions.** `missions.current()` is now read by street life as well as the
HUD, so it is part of this frozen list too: `{ active, title, progress, score, finished }`.
Changing that shape breaks two modules at once; tell both specialists in the same message.

**Rules**

- Read the car; never write it. Writing `S.car` from another module is how two writers
  appear where the code assumes one.
- `stepCar(dt)` is the only thing that advances the car, and only the frame loop calls it.
- Changing the feel is a separate job from changing this API. A feel change needs a
  before/after number from `tools/qa/measure-impact.js` and `measure-camera.js`.

## Street-life interface (frozen)

`installStreetlife(deps)` is called once, from the start button in `js/main.js`. Street
life reads the world through this object and never imports from main. Every entry is
either a live value or a live getter: a copied value freezes on the frame it was read,
which is how `LANDMARKS` and `CLASSES` once went stale.

| Key | Type | Meaning |
|---|---|---|
| `scene` | THREE.Scene | where the props, traffic and peds are added |
| `car` | live object | the car state, read-only; `pos.x`, `pos.y`, `heading`, `v` |
| `camera` | THREE.Camera | for the dust and distance passes |
| `tiles` | Map | the resident tile map, keyed `tx_tz` |
| `DRIVABLE` | Set | road classes the car may drive |
| `WIDTHS` | object | carriageway width per road class, metres |
| `todHours` | `() => number` | **the clock, 0..24, live.** The hour drives the night pass: cars home, walkers thinning, the water cart gone, stools out at the stalls |

`todHours` replaces the guarded read of `window.__g.todHours()` that street life shipped
with. That read worked, but it fails silently: rename or move the global and night quietly
stops happening with nothing in the console and nothing on screen. A dep key fails loudly,
because the deps object is the one place the two modules agree on. `js/main.js` passes it
as a getter (`todHours: () => todHours`), so it is always the current hour, not the hour at
startup.

**Read back from street life.** `window.__street.stalls()` returns one entry per placed tea
stall, `{ x, z, yaw, top, r }`, built from the geometry that was actually placed, so it
cannot drift from what is drawn. The night lamp in `js/main.js` uses it to put a warm point
light on the nearest stall. Before the export existed the lamp matched the awning colours
out of `streetlife.js`, which would have broken without a sound the day those colours
changed. The same rule applies to anything else the two files need to agree on: name it in
this table, do not reach for a global.

## The menu gate: why 20/39,793 was not a world

The QA harness used to drain the streaming queue before reading the menu numbers. Draining
with the car standing still makes the tile layer rebuild the tiles it considers stale, and
a rebuilt tile is built from the car's position instead of from wherever it was first
built: the harness then measured 20 draw calls and 39,793 triangles while the player was
looking at 40 calls and 118,343 triangles. Both numbers were stable and repeatable, which
is what made it look like two worlds.

The menu is now measured on a fixed 6 s settle, and the drain is used only by
`dump-meshes.js`, which needs a still scene. Five consecutive runs give 40 / 118,343 with
no spread. If a menu number ever moves again, check the settle before believing it.
