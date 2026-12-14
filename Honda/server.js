const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Serve static files from /public (no-store prevents stale ES module caching)
app.use(
  express.static(path.join(__dirname, 'public'), {
    etag: false,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

const PLAYER_SLOTS = [
  { label: 'P1', color: '#e63946', accentColor: '#f8fafc', spawnX: -0.5 },
  { label: 'P2', color: '#10b981', accentColor: '#f8fafc', spawnX: -0.18 },
  { label: 'P3', color: '#eab308', accentColor: '#1e293b', spawnX: 0.18 },
  { label: 'P4', color: '#ec4899', accentColor: '#f8fafc', spawnX: 0.5 },
];

const players = new Map();

function getNextAvailableSlot() {
  const usedSlots = new Set([...players.values()].map((p) => p.slot));
  let slot = 0;
  while (usedSlots.has(slot)) {
    slot++;
  }
  return slot;
}

function getSlotConfig(slot) {
  if (slot < PLAYER_SLOTS.length) {
    return PLAYER_SLOTS[slot];
  }
  return {
    label: `P${slot + 1}`,
    color: '#38bdf8',
    accentColor: '#f8fafc',
    spawnX: ((slot % 4) - 1.5) * 0.32,
  };
}

io.on('connection', (socket) => {
  const slot = getNextAvailableSlot();
  const config = getSlotConfig(slot);

  const player = {
    id: socket.id,
    slot,
    name: config.label,
    color: config.color,
    accentColor: config.accentColor,
    spawnX: config.spawnX,
    position: 0,
    raceDistance: -1600,
    x: config.spawnX,
    speed: 0,
    lean: 0,
    punchSide: 0,
    punchTimer: 0,
    wobbleTimer: 0,
    hitFlashTimer: 0,
    lap: 1,
    finished: false,
    finishTime: null,
  };

  players.set(socket.id, player);
  console.log(`${player.name} connected (${socket.id}). Online: ${players.size}`);

  socket.emit('init', {
    id: socket.id,
    slot: player.slot,
    name: player.name,
    color: player.color,
    accentColor: player.accentColor,
    spawnX: player.spawnX,
    players: Array.from(players.values()),
  });

  socket.on('playerUpdate', (data) => {
    const p = players.get(socket.id);
    if (!p || !data) return;

    p.position = Number(data.position) || 0;
    p.raceDistance = Number(data.raceDistance) || 0;
    p.x = Number(data.x) || 0;
    p.speed = Number(data.speed) || 0;
    p.lean = Number(data.lean) || 0;
    p.punchSide = Number(data.punchSide) || 0;
    p.punchTimer = Number(data.punchTimer) || 0;
    p.wobbleTimer = Number(data.wobbleTimer) || 0;
    p.hitFlashTimer = Number(data.hitFlashTimer) || 0;
    p.lap = Number(data.lap) || 1;
    p.finished = Boolean(data.finished);
    p.finishTime = data.finishTime ?? null;
  });

  socket.on('punchHit', ({ targetId, side }) => {
    if (!players.has(targetId)) return;
    io.to(targetId).emit('gotHit', {
      fromId: socket.id,
      side: side < 0 ? -1 : 1,
    });
  });

  socket.on('requestRestart', () => {
    for (const p of players.values()) {
      p.x = p.spawnX;
      p.speed = 0;
      p.lean = 0;
      p.punchSide = 0;
      p.punchTimer = 0;
      p.wobbleTimer = 0;
      p.hitFlashTimer = 0;
      p.lap = 1;
      p.finished = false;
      p.finishTime = null;
    }
    io.emit('restartRace');
  });

  socket.on('disconnect', () => {
    const removed = players.get(socket.id);
    players.delete(socket.id);
    if (removed) {
      console.log(`${removed.name} disconnected. Online: ${players.size}`);
    }
    io.emit('playerLeft', socket.id);
  });
});

// Broadcast authoritative player snapshots at 30 Hz
setInterval(() => {
  if (players.size === 0) return;
  io.emit('playersState', Array.from(players.values()));
}, 33);

server.listen(PORT, () => {
  console.log(`Street Brawl Racers running at http://localhost:${PORT}`);
});