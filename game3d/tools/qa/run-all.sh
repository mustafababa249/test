#!/usr/bin/env bash
# Runs every acceptance check against a running copy of the game.
#   cd game3d && python3 -m http.server 8811 &
#   URL=http://127.0.0.1:8811/ CHROME=/usr/bin/google-chrome ./tools/qa/run-all.sh
set -u
cd "$(dirname "$0")"
for s in measure-load.js check-dom.js measure-render.js measure-camera.js measure-collision.js; do
  echo
  echo "=== $s"
  node "$s" || echo "!! $s failed"
done
