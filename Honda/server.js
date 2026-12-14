const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const ROOM_ID = 'main-race';
const TICK_RATE = 30;
const TICK_DT = 1 / TICK_RATE;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const TOTAL_LAPS = 3;

app.use(
  express.static(path.join(__dirname, 'public'), {
    etag: false,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

const PLAYER_SLOTS = [
  { label: 'Player 1', color: '#e63946', accentColor: '#f8fafc', spawnX: -0.52 },
  { label: 'Player 2', color: '#10b981', accentColor: '#f8fafc', spawnX: -0.18 },
  { label: 'Player 3', color: '#eab308', accentColor: '#1e293b', spawnX: 0.18 },
  { label: 'Player 4', color: '#ec4899', accentColor: '#f8fafc', spawnX: 0.52 },
];

async function start() {
  const { buildTrack, SEGMENT_LENGTH, START_SEGMENT } = await import('./public/track.js');
  const { COMBAT_CONFIG, BIKE_CONFIG } = await import('./public/game.js');

  const { segments, trackLength } = buildTrack();
  const startLineZ = START_SEGMENT * SEGMENT_LENGTH;
  const gridZ = (START_SEGMENT - 8) * SEGMENT_LENGTH;
  const totalRaceDistance = TOTAL_LAPS * trackLength;

  const room = {
    phase: 'waiting', // 'waiting' | 'countdown' | 'racing' | 'finished'
    countdownTimer: 0,
    goTimer: 0,
    raceTime: 0,
    players: new Map(),
    events: [],
  };

  function getNextAvailableSlot() {
    const used = new Set([...room.players.values()].map((p) => p.slot));
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!used.has(i)) return i;
    }
    return -1;
  }

  function resetPlayerToGrid(p) {
    p.position = gridZ;
    p.raceDistance = gridZ - startLineZ;
    p.speed = 0;
    p.x = p.spawnX;
    p.lean = 0;
    p.isBraking = false;
    p.isOffRoad = false;
    p.punchSide = 0;
    p.punchTimer = 0;
    p.punchCooldown = 0;
    p.wobbleTimer = 0;
    p.hitFlashTimer = 0;
    p.lap = 1;
    p.finished = false;
    p.finishTime = null;
    p.rank = 1;
  }

  function startCountdown() {
    room.phase = 'countdown';
    room.countdownTimer = 3.0;
    room.goTimer = 0;
    room.raceTime = 0;
    for (const p of room.players.values()) {
      resetPlayerToGrid(p);
    }
  }

  function stepBike(p, dt) {
    const input = p.input;

    p.isBraking = input.brake && p.speed > 0;

    if (input.brake) {
      p.speed -= BIKE_CONFIG.brakeDecel * dt;
    } else if (input.accelerate) {
      p.speed += BIKE_CONFIG.accel * dt;
    } else {
      p.speed -= BIKE_CONFIG.coastDecel * dt;
    }

    p.speed = Math.max(0, Math.min(BIKE_CONFIG.maxSpeed, p.speed));

    if (p.wobbleTimer > 0) {
      const wobbleCap = BIKE_CONFIG.maxSpeed * COMBAT_CONFIG.wobbleSpeedCap;
      if (p.speed > wobbleCap) {
        p.speed = Math.max(wobbleCap, p.speed - BIKE_CONFIG.brakeDecel * 0.6 * dt);
      }
    }

    p.isOffRoad = Math.abs(p.x) > 1.0;
    if (p.isOffRoad && p.speed > BIKE_CONFIG.offRoadMaxSpeed) {
      p.speed = Math.max(
        BIKE_CONFIG.offRoadMaxSpeed,
        p.speed - BIKE_CONFIG.offRoadDecel * dt
      );
    }

    const steerInput = input.steer;
    const speedPercent = p.speed / BIKE_CONFIG.maxSpeed;
    const steerFactor = Math.min(1, p.speed / 1000);

    p.x += steerInput * BIKE_CONFIG.steerSpeed * steerFactor * dt;

    if (p.wobbleTimer > 0) {
      const wobbleWave = Math.sin(p.wobbleTimer * 24);
      p.x += wobbleWave * COMBAT_CONFIG.wobbleAmplitude * dt;
      p.lean = wobbleWave * 0.95;
    } else {
      const targetLean = steerInput * steerFactor;
      p.lean += (targetLean - p.lean) * Math.min(1, 10 * dt);
    }

    const safePos = ((p.position % trackLength) + trackLength) % trackLength;
    const baseIndex = Math.floor(safePos / SEGMENT_LENGTH) % segments.length;
    const baseSegment = segments[baseIndex];

    p.x -= dt * speedPercent * baseSegment.curve * BIKE_CONFIG.centrifugal;
    p.x = Math.max(-2.2, Math.min(2.2, p.x));

    const step = p.speed * dt;
    p.position = (safePos + step) % trackLength;
    p.raceDistance += step;
  }

  function isTargetInSideRange(attacker, target, side) {
    let dz = target.position - attacker.position;
    if (dz > trackLength / 2) dz -= trackLength;
    if (dz < -trackLength / 2) dz += trackLength;

    if (Math.abs(dz) > COMBAT_CONFIG.rangeZ) return false;

    const dx = target.x - attacker.x;
    if (side < 0) {
      return dx <= COMBAT_CONFIG.centerToleranceX && dx >= -COMBAT_CONFIG.rangeX;
    }
    return dx >= -COMBAT_CONFIG.centerToleranceX && dx <= COMBAT_CONFIG.rangeX;
  }

  function performPunch(attacker, side) {
    attacker.punchSide = side;
    attacker.punchTimer = COMBAT_CONFIG.punchDuration;
    attacker.punchCooldown = COMBAT_CONFIG.cooldown;

    let landedHit = false;

    for (const target of room.players.values()) {
      if (target.id === attacker.id) continue;
      if (isTargetInSideRange(attacker, target, side)) {
        target.speed *= COMBAT_CONFIG.slowdownFactor;
        target.wobbleTimer = COMBAT_CONFIG.wobbleDuration;
        target.hitFlashTimer = COMBAT_CONFIG.hitFlashDuration;
        target.x = Math.max(-2.1, Math.min(2.1, target.x + side * COMBAT_CONFIG.knockbackX));
        landedHit = true;

        room.events.push({
          type: 'hit',
          attackerId: attacker.id,
          targetId: target.id,
        });
      }
    }

    if (!landedHit) {
      room.events.push({
        type: 'swing',
        attackerId: attacker.id,
      });
    }
  }

  function resolvePlayerBumps() {
    const list = Array.from(room.players.values());
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];

        let dz = b.position - a.position;
        if (dz > trackLength / 2) dz -= trackLength;
        if (dz < -trackLength / 2) dz += trackLength;

        if (Math.abs(dz) < 130 && Math.abs(b.x - a.x) < 0.19) {
          const pushDir = a.x <= b.x ? -1 : 1;
          a.x = Math.max(-2.1, Math.min(2.1, a.x + pushDir * 0.05));
          b.x = Math.max(-2.1, Math.min(2.1, b.x - pushDir * 0.05));
          a.speed *= 0.92;
          b.speed *= 0.92;
        }
      }
    }
  }

  function updateRankings() {
    const sorted = Array.from(room.players.values()).sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.raceDistance - a.raceDistance;
    });

    sorted.forEach((p, idx) => {
      p.rank = idx + 1;
    });
  }

  function tick() {
    if (room.players.size === 0) return;

    if (room.goTimer > 0) {
      room.goTimer = Math.max(0, room.goTimer - TICK_DT);
    }

    if (room.phase === 'waiting') {
      // Allow solo player to test driving while waiting for opponent
      for (const p of room.players.values()) {
        stepBike(p, TICK_DT);
        p.input.punchLeft = false;
        p.input.punchRight = false;
      }
    } else if (room.phase === 'countdown') {
      room.countdownTimer -= TICK_DT;
      for (const p of room.players.values()) {
        p.input.punchLeft = false;
        p.input.punchRight = false;
      }
      if (room.countdownTimer <= 0) {
        room.phase = 'racing';
        room.countdownTimer = 0;
        room.goTimer = 0.9;
      }
    } else if (room.phase === 'racing') {
      room.raceTime += TICK_DT;

      for (const p of room.players.values()) {
        p.punchCooldown = Math.max(0, p.punchCooldown - TICK_DT);
        p.punchTimer = Math.max(0, p.punchTimer - TICK_DT);
        if (p.punchTimer === 0) p.punchSide = 0;
        p.hitFlashTimer = Math.max(0, p.hitFlashTimer - TICK_DT);
        p.wobbleTimer = Math.max(0, p.wobbleTimer - TICK_DT);

        if (!p.finished && p.punchCooldown <= 0 && p.wobbleTimer <= 0) {
          if (p.input.punchLeft) {
            performPunch(p, -1);
          } else if (p.input.punchRight) {
            performPunch(p, 1);
          }
        }
        p.input.punchLeft = false;
        p.input.punchRight = false;

        if (p.finished) {
          p.speed = Math.max(0, p.speed - BIKE_CONFIG.coastDecel * 1.5 * TICK_DT);
          p.lean += (0 - p.lean) * Math.min(1, 8 * TICK_DT);
          p.position = (p.position + p.speed * TICK_DT) % trackLength;
          continue;
        }

        stepBike(p, TICK_DT);

        if (p.raceDistance >= 0) {
          const newLap = Math.floor(p.raceDistance / trackLength) + 1;
          if (newLap > TOTAL_LAPS) {
            p.lap = TOTAL_LAPS;
            p.finished = true;
            p.finishTime = room.raceTime;
          } else {
            p.lap = newLap;
          }
        }
      }

      resolvePlayerBumps();
      updateRankings();

      const allFinished = [...room.players.values()].every((p) => p.finished);
      if (allFinished) {
        room.phase = 'finished';
      }
    } else if (room.phase === 'finished') {
      for (const p of room.players.values()) {
        p.speed = Math.max(0, p.speed - BIKE_CONFIG.coastDecel * 1.5 * TICK_DT);
        p.lean += (0 - p.lean) * Math.min(1, 8 * TICK_DT);
        p.punchTimer = Math.max(0, p.punchTimer - TICK_DT);
        p.hitFlashTimer = Math.max(0, p.hitFlashTimer - TICK_DT);
        p.wobbleTimer = Math.max(0, p.wobbleTimer - TICK_DT);
        p.position = (p.position + p.speed * TICK_DT) % trackLength;
        p.input.punchLeft = false;
        p.input.punchRight = false;
      }
    }

    const snapshot = {
      phase: room.phase,
      countdownTimer: room.countdownTimer,
      goTimer: room.goTimer,
      raceTime: room.raceTime,
      totalLaps: TOTAL_LAPS,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        accentColor: p.accentColor,
        position: p.position,
        raceDistance: p.raceDistance,
        x: p.x,
        speed: p.speed,
        lean: p.lean,
        isBraking: p.isBraking,
        isOffRoad: p.isOffRoad,
        punchSide: p.punchSide,
        punchTimer: p.punchTimer,
        wobbleTimer: p.wobbleTimer,
        hitFlashTimer: p.hitFlashTimer,
        lap: p.lap,
        finished: p.finished,
        finishTime: p.finishTime,
        rank: p.rank,
        lastInputSeq: p.lastInputSeq,
      })),
      events: room.events,
    };

    room.events = [];
    io.to(ROOM_ID).emit('state', snapshot);
  }

  io.on('connection', (socket) => {
    const slot = getNextAvailableSlot();
    if (slot === -1) {
      socket.emit('roomFull', { maxPlayers: MAX_PLAYERS });
      socket.disconnect(true);
      return;
    }

    const slotConfig = PLAYER_SLOTS[slot];
    const player = {
      id: socket.id,
      slot,
      name: slotConfig.label,
      color: slotConfig.color,
      accentColor: slotConfig.accentColor,
      spawnX: slotConfig.spawnX,
      position: gridZ,
      raceDistance: gridZ - startLineZ,
      speed: 0,
      x: slotConfig.spawnX,
      lean: 0,
      isBraking: false,
      isOffRoad: false,
      punchSide: 0,
      punchTimer: 0,
      punchCooldown: 0,
      wobbleTimer: 0,
      hitFlashTimer: 0,
      lap: 1,
      finished: false,
      finishTime: null,
      rank: room.players.size + 1,
      lastInputSeq: 0,
      input: {
        accelerate: false,
        brake: false,
        steer: 0,
        punchLeft: false,
        punchRight: false,
      },
    };

    socket.join(ROOM_ID);
    room.players.set(socket.id, player);
    console.log(`${player.name} joined (${room.players.size}/${MAX_PLAYERS})`);

    socket.emit('init', {
      id: player.id,
      name: player.name,
      color: player.color,
      accentColor: player.accentColor,
      spawnX: player.spawnX,
    });

    // Auto-start 3-2-1-GO countdown once 2+ players are in the room
    if (room.phase === 'waiting' && room.players.size >= MIN_PLAYERS) {
      startCountdown();
    } else {
      updateRankings();
    }

    socket.on('playerInput', (data) => {
      const p = room.players.get(socket.id);
      if (!p || !data) return;

      p.lastInputSeq = Number(data.seq) || p.lastInputSeq;
      p.input.accelerate = Boolean(data.accelerate);
      p.input.brake = Boolean(data.brake);
      p.input.steer = Math.max(-1, Math.min(1, Number(data.steer) || 0));
      p.input.punchLeft = p.input.punchLeft || Boolean(data.punchLeft);
      p.input.punchRight = p.input.punchRight || Boolean(data.punchRight);
    });

    socket.on('requestRestart', () => {
      if (room.players.size >= MIN_PLAYERS) {
        startCountdown();
      } else {
        room.phase = 'waiting';
        for (const p of room.players.values()) {
          resetPlayerToGrid(p);
        }
      }
    });

    socket.on('disconnect', () => {
      const removed = room.players.get(socket.id);
      room.players.delete(socket.id);
      if (removed) {
        console.log(`${removed.name} left (${room.players.size}/${MAX_PLAYERS})`);
      }

      if (room.players.size < MIN_PLAYERS && (room.phase === 'countdown' || room.phase === 'racing')) {
        room.phase = 'waiting';
        for (const p of room.players.values()) {
          resetPlayerToGrid(p);
        }
      } else {
        updateRankings();
      }
    });
  });

  setInterval(tick, 1000 / TICK_RATE);

  server.listen(PORT, () => {
    console.log(`Street Brawl Racers running at http://localhost:${PORT}`);
  });
}

start();