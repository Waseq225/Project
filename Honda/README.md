# Street Brawl Racers

A 2–4 player pseudo-3D OutRun-style motorbike combat racer built with Node.js, Express, Socket.IO, and HTML5 Canvas.

## Features

- Authoritative 30-tick-per-second server simulation over Socket.IO
- Client-side movement/steering prediction and smooth snapshot interpolation for other players
- Pre-race lobby with 4-letter room codes, per-player Ready toggles, and optional `ROOM_PASSWORD` protection
- 3-lap races with curves, hills, roadside props, melee combat (`Z`/`X`), live positions, and on-screen ping display
- In-memory room storage (no database required)

## Requirements

- Node.js 18 or newer

## Running Locally

1. Install dependencies:
   ```bash```
      npm install

2. Start server:
    ```bash```
     npm start
3. Open http://localhost:3000 in 2 to 4 browser tabs to create or join a room.


Optional Room Password

Set the ROOM_PASSWORD environment variable (or Replit Secret named ROOM_PASSWORD) to require a password when creating a room:
Bash

ROOM_PASSWORD=mysecret npm start

Controls

    Accelerate: Up Arrow or W

    Brake: Down Arrow or S

    Steer Left / Right: Left / Right Arrows or A / D

    Punch Left / Right: Z / X

    Restart (after race ends): R or click Race Again

Deployment Notes

    The server binds to 0.0.0.0 on process.env.PORT (defaults to 3000).

    A health check endpoint is available at GET /health.

    Rooms are stored in memory only and automatically cleaned up when empty.

Code

---

### Verify

Restart the server (`npm start`), open 2+ tabs to `http://localhost:3000`, and test:
* **Ping display:** Each player's live ping appears both in the lobby and in the top-right **PING** panel during the race.
* **Host disconnect:** Close the host's browser tab mid-race — the remaining players see `"RACE ENDED"` with the host disconnect reason and can click **Back to Lobby** (or **Race Again** if 2+ players remain).

