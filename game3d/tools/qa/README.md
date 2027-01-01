# QA harness

Every acceptance number quoted in `TECHNICAL_AUDIT.md` comes from these scripts. They are the
only way to re-run those numbers, and the gate for any change to the game.

## Setup

```
npm i puppeteer-core            # anywhere on the machine
cd game3d
python3 -m http.server 8811     # serve the game
```

## Run everything

```
URL=http://127.0.0.1:8811/ CHROME=/usr/bin/google-chrome ./tools/qa/run-all.sh
```

Environment:

| Variable | Default | Meaning |
|---|---|---|
| `URL` | `http://127.0.0.1:8811/` | page under test (a live URL works too) |
| `CHROME` | `/usr/bin/google-chrome` | Chrome binary |
| `W`, `H` | `844`, `390` | viewport (the game switches layout on orientation) |
| `DPR` | `2` | device pixel ratio |

## The scripts

| Script | What it proves |
|---|---|
| `measure-load.js` | Cold load with the cache disabled: time to playable, request count, console errors. |
| `check-dom.js` | Every element the game wires up exists; and if one is removed, the game names it instead of throwing `null.addEventListener`. |
| `measure-render.js` | Draw calls, triangles, geometry and texture counts at spawn, in both orientations, after the distance LOD settles. |
| `measure-camera.js` | Boom distance stability over ten seconds at speed, camera-inside-geometry sampling, and how much of the frame the vehicle occupies in each orientation. |
| `measure-collision.js` | Hit stop duration per impact speed, and proof that the car freezes while audio and trauma keep running. |

Each script prints a human table and a final JSON line for diffing between runs.

## Known limits

- There is no GPU on a CI box. Chrome falls back to SwiftShader, so frame *rate* from these runs
  means nothing. Every budget here is draw calls, triangles and pixels.
- Real device behaviour (frame rate, touch feel, audio autoplay, font rendering) can only be
  checked on a phone.
