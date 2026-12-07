#!/usr/bin/env bash
set -euo pipefail

npm run seed:emulator
python3 -m http.server 5000 --bind 127.0.0.1 > /tmp/fg-mantenimientos-http.log 2>&1 &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT

for attempt in $(seq 1 30); do
  if curl --silent --fail http://127.0.0.1:5000/ > /dev/null; then
    break
  fi
  sleep 1
done

npx playwright test
