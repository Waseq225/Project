const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = Number(process.env.PORT) || 3000;
const TICK_RATE = 30;
const TICK_DT = 1 / TICK_RATE;
const PING_INTERVAL_MS = 2000;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const TOTAL_LAPS = 3;

const REQUIRED_ROOM_PASSWORD = (process.env.ROOM_PASSWORD || '').trim();

app.use(
  express.static(path.join(__dirname, 'public'), {
    etag: false,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

const PLAYER_SLOTS = [
  { color: '#e63946', accentColor: '#f8fafc', spawnX: -0.52 },
  { color: '#10b981', accentColor: '#f8fafc', spawnX: -0.18 },
  { color: '#eab308', accentColor: '#1e293b', spawnX: 0.18 },
  { color: '#ec4899', accentColor: '#f8fafc', spawnX: 0.52 },
];

// In-memory room storage only
const rooms = new Map();

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    rooms: rooms.size,
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

function generateRoomCode() {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += letters[Math.floor(Math.random() * letters.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return null;
}

function sanitizeName(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 16);
}

async function start() {
  const { buildTrack, SEGMENT_LENGTH, START_SEGMENT } = await import('./public/track.js');
  const { COMBAT_CONFIG, BIKE_CONFIG } = await import('./public/game.js');

  const { segments, trackLength } = buildTrack();
  const startLineZ = START_SEGMENT * SEGMENT_LENGTH;
  const gridZ = (START_SEGMENT - 8) * SEGMENT_LENGTH;

  function getNextAvailableSlot(room) {
    const used = new Set([...room.players.values()].map((p) => p.slot));
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!used.has(i)) return i;
    }
    return -1;
  }

  function createPlayer(socketId, name, slot) {
    const slotConfig = PLAYER_SLOTS[slot];
    return {
      id: socketId,
      slot,
      name,
      color: slotConfig.color,
      accentColor: slotConfig.accentColor,
      spawnX: slotConfig.spawnX,
      ready: false,
      ping: null,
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
      rank: 1,
      lastInputSeq: 0,
      input: {
        accelerate: false,
        brake: false,
        steer: 0,
        punchLeft: false,
        punchRight: false,
      },
    };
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
    p.input.accelerate = false;
    p.input.brake = false;
    p.input.steer = 0;
    p.input.punchLeft = false;
    p.input.punchRight = false;
  }

  function serializeRoomState(room, notice = '') {
    return {
      code: room.code,
      phase: room.phase,
      hostId: room.hostId,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      notice,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        ready: p.ready,
        ping: p.ping,
        isHost: p.id === room.hostId,
      })),
    };
  }

  function emitRoomState(room, notice = '') {
    io.to(room.code).emit('roomState', serializeRoomState(room, notice));
  }

  function startCountdown(room) {
    room.phase = 'countdown';
    room.countdownTimer = 3.0;
    room.goTimer = 0;
    room.raceTime = 0;
    room.endReason = '';
    room.events = [];

    for (const p of room.players.values()) {
      resetPlayerToGrid(p);
    }

    emitRoomState(room);
    emitRaceSnapshot(room);
  }

  function returnRoomToLobby(room, notice = '') {
    room.phase = 'lobby';
    room.countdownTimer = 0;
    room.goTimer = 0;
    room.raceTime = 0;
    room.endReason = '';
    room.events = [];

    for (const p of room.players.values()) {
      resetPlayerToGrid(p);
      p.ready = false;
    }

    emitRoomState(room, notice);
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

  function performPunch(room, attacker, side) {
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

  function resolvePlayerBumps(room) {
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

  function updateRankings(room) {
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

  function emitRaceSnapshot(room) {
    const snapshot = {
      phase: room.phase,
      countdownTimer: room.countdownTimer,
      goTimer: room.goTimer,
      raceTime: room.raceTime,
      totalLaps: TOTAL_LAPS,
      endReason: room.endReason || '',
      hostId: room.hostId,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        accentColor: p.accentColor,
        ping: p.ping,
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
    io.to(room.code).emit('state', snapshot);
  }

  function tickRoom(room) {
    if (room.players.size === 0 || room.phase === 'lobby') return;

    if (room.goTimer > 0) {
      room.goTimer = Math.max(0, room.goTimer - TICK_DT);
    }

    if (room.phase === 'countdown') {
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
            performPunch(room, p, -1);
          } else if (p.input.punchRight) {
            performPunch(room, p, 1);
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

      resolvePlayerBumps(room);
      updateRankings(room);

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

    emitRaceSnapshot(room);
  }

  function measureSocketPing(socket) {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    const sentAt = performance.now();
    socket.timeout(3000).emit('pingReq', (err) => {
      if (err) return;
      player.ping = Math.max(1, Math.round(performance.now() - sentAt));
    });
  }

  function removePlayerFromRoom(socket) {
    const code = socket.data.roomCode;
    if (!code) return;

    const room = rooms.get(code);
    socket.leave(code);
    socket.data.roomCode = null;

    if (!room) return;

    const removed = room.players.get(socket.id);
    const removedName = removed ? removed.name : 'A player';
    const wasHost = room.hostId === socket.id;
    room.players.delete(socket.id);

    if (room.players.size === 0) {
      rooms.delete(code);
      console.log(`Room ${code} closed (empty).`);
      return;
    }

    let newHostName = '';
    if (wasHost) {
      const nextPlayer = room.players.values().next().value;
      room.hostId = nextPlayer.id;
      newHostName = nextPlayer.name;
    }

    // End active race gracefully if the host left or fewer than 2 players remain
    if (room.phase === 'countdown' || room.phase === 'racing') {
      if (wasHost) {
        room.phase = 'finished';
        room.endReason = `${removedName} (Host) disconnected — race ended.`;
        updateRankings(room);
        emitRaceSnapshot(room);
        emitRoomState(room, room.endReason);
        return;
      }

      if (room.players.size < MIN_PLAYERS) {
        room.phase = 'finished';
        room.endReason = `${removedName} disconnected — not enough players.`;
        updateRankings(room);
        emitRaceSnapshot(room);
        emitRoomState(room, room.endReason);
        return;
      }

      updateRankings(room);
      if ([...room.players.values()].every((p) => p.finished)) {
        room.phase = 'finished';
      }
      emitRaceSnapshot(room);
      return;
    }

    if (room.phase === 'finished') {
      updateRankings(room);
      emitRaceSnapshot(room);
      return;
    }

    // Lobby disconnect
    const notice = wasHost
      ? `${removedName} (Host) left. ${newHostName} is now host.`
      : `${removedName} left the room.`;
    emitRoomState(room, notice);
  }

  io.on('connection', (socket) => {
    socket.emit('lobbyConfig', {
      requiresPassword: Boolean(REQUIRED_ROOM_PASSWORD),
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
    });

    socket.on('createRoom', (payload, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const name = sanitizeName(payload && payload.name);
      const password = String((payload && payload.password) || '').trim();

      if (!name) {
        return ack({ ok: false, error: 'Please enter your name.' });
      }

      if (REQUIRED_ROOM_PASSWORD && password !== REQUIRED_ROOM_PASSWORD) {
        return ack({ ok: false, error: 'Invalid room password.' });
      }

      removePlayerFromRoom(socket);

      const code = generateRoomCode();
      if (!code) {
        return ack({ ok: false, error: 'Could not generate a room code. Try again.' });
      }

      const room = {
        code,
        hostId: socket.id,
        phase: 'lobby',
        countdownTimer: 0,
        goTimer: 0,
        raceTime: 0,
        endReason: '',
        players: new Map(),
        events: [],
      };

      const player = createPlayer(socket.id, name, 0);
      room.players.set(socket.id, player);
      rooms.set(code, room);

      socket.join(code);
      socket.data.roomCode = code;

      console.log(`Room ${code} created by ${name} (${socket.id})`);
      measureSocketPing(socket);

      ack({
        ok: true,
        room: serializeRoomState(room),
        player: {
          id: player.id,
          name: player.name,
          color: player.color,
          accentColor: player.accentColor,
          spawnX: player.spawnX,
        },
      });
      emitRoomState(room);
    });

    socket.on('joinRoom', (payload, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const name = sanitizeName(payload && payload.name);
      const code = String((payload && payload.code) || '')
        .trim()
        .toUpperCase();

      if (!name) {
        return ack({ ok: false, error: 'Please enter your name.' });
      }

      if (!/^[A-Z]{4}$/.test(code)) {
        return ack({ ok: false, error: 'Enter a valid 4-letter room code.' });
      }

      const room = rooms.get(code);
      if (!room) {
        return ack({ ok: false, error: `Room "${code}" does not exist.` });
      }

      if (room.phase !== 'lobby') {
        return ack({ ok: false, error: `Room "${code}" has already started racing.` });
      }

      if (room.players.size >= MAX_PLAYERS) {
        return ack({ ok: false, error: `Room "${code}" is full (max ${MAX_PLAYERS} players).` });
      }

      removePlayerFromRoom(socket);

      const slot = getNextAvailableSlot(room);
      const player = createPlayer(socket.id, name, slot);
      room.players.set(socket.id, player);

      socket.join(code);
      socket.data.roomCode = code;

      console.log(`${name} joined room ${code} (${room.players.size}/${MAX_PLAYERS})`);
      measureSocketPing(socket);

      ack({
        ok: true,
        room: serializeRoomState(room),
        player: {
          id: player.id,
          name: player.name,
          color: player.color,
          accentColor: player.accentColor,
          spawnX: player.spawnX,
        },
      });
      emitRoomState(room);
    });

    socket.on('toggleReady', () => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || room.phase !== 'lobby') return;

      const player = room.players.get(socket.id);
      if (!player) return;

      player.ready = !player.ready;
      emitRoomState(room);
    });

    socket.on('startRace', (callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const room = rooms.get(socket.data.roomCode);
      if (!room) return ack({ ok: false, error: 'Not in a room.' });
      if (room.hostId !== socket.id) return ack({ ok: false, error: 'Only the host can start.' });
      if (room.phase !== 'lobby') return ack({ ok: false, error: 'Race already started.' });

      if (room.players.size < MIN_PLAYERS) {
        return ack({ ok: false, error: `Need at least ${MIN_PLAYERS} players to race.` });
      }

      const allReady = [...room.players.values()].every((p) => p.ready);
      if (!allReady) {
        return ack({ ok: false, error: 'All players must be ready.' });
      }

      startCountdown(room);
      ack({ ok: true });
    });

    socket.on('leaveRoom', () => {
      removePlayerFromRoom(socket);
    });

    socket.on('returnToLobby', () => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return;
      returnRoomToLobby(room);
    });

    socket.on('playerInput', (data) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return;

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
      const room = rooms.get(socket.data.roomCode);
      if (!room) return;

      if (room.players.size >= MIN_PLAYERS) {
        startCountdown(room);
      } else {
        returnRoomToLobby(room, `Need at least ${MIN_PLAYERS} players to start a race.`);
      }
    });

    socket.on('disconnect', () => {
      removePlayerFromRoom(socket);
    });
  });

  const tickInterval = setInterval(() => {
    for (const room of rooms.values()) {
      tickRoom(room);
    }
  }, 1000 / TICK_RATE);

  const pingInterval = setInterval(() => {
    for (const socket of io.sockets.sockets.values()) {
      measureSocketPing(socket);
    }
    for (const room of rooms.values()) {
      if (room.phase === 'lobby') {
        emitRoomState(room);
      }
    }
  }, PING_INTERVAL_MS);

  function shutdown(signal) {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    clearInterval(tickInterval);
    clearInterval(pingInterval);
    io.close(() => {
      server.close(() => {
        process.exit(0);
      });
    });
    setTimeout(() => process.exit(1), 5000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err);
  });

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Street Brawl Racers listening on http://0.0.0.0:${PORT}`);
    if (REQUIRED_ROOM_PASSWORD) {
      console.log('ROOM_PASSWORD secret is active: password required to create rooms.');
    }
  });
}

start();