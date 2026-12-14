import { Input } from './input.js';
import { Renderer } from './renderer.js';
import { Game } from './game.js';

const canvas = document.getElementById('gameCanvas');
const resultsActions = document.getElementById('resultsActions');
const restartBtn = document.getElementById('restartBtn');
const backToLobbyBtn = document.getElementById('backToLobbyBtn');

const lobbyOverlay = document.getElementById('lobbyOverlay');
const lobbyEntry = document.getElementById('lobbyEntry');
const lobbyRoom = document.getElementById('lobbyRoom');
const lobbyError = document.getElementById('lobbyError');

const playerNameInput = document.getElementById('playerNameInput');
const passwordGroup = document.getElementById('passwordGroup');
const roomPasswordInput = document.getElementById('roomPasswordInput');
const createRoomBtn = document.getElementById('createRoomBtn');
const roomCodeInput = document.getElementById('roomCodeInput');
const joinRoomBtn = document.getElementById('joinRoomBtn');

const roomCodeDisplay = document.getElementById('roomCodeDisplay');
const roomCountDisplay = document.getElementById('roomCountDisplay');
const playerList = document.getElementById('playerList');
const roomStatusText = document.getElementById('roomStatusText');
const startRaceBtn = document.getElementById('startRaceBtn');
const leaveRoomBtn = document.getElementById('leaveRoomBtn');

const socket = typeof window.io === 'function' ? window.io() : null;
const input = new Input();
const renderer = new Renderer(canvas);
const game = new Game(input, renderer, socket);

let localPlayerId = null;
let currentRoom = null;

function showError(msg) {
  if (!msg) {
    lobbyError.hidden = true;
    lobbyError.textContent = '';
    return;
  }
  lobbyError.textContent = msg;
  lobbyError.hidden = false;
}

function renderLobby(room) {
  currentRoom = room;

  if (!room) {
    lobbyOverlay.hidden = false;
    lobbyEntry.hidden = false;
    lobbyRoom.hidden = true;
    game.setLobbyMode();
    return;
  }

  if (room.phase !== 'lobby') {
    lobbyOverlay.hidden = true;
    return;
  }

  lobbyOverlay.hidden = false;
  lobbyEntry.hidden = true;
  lobbyRoom.hidden = false;
  game.setLobbyMode();

  if (room.notice) {
    showError(room.notice);
  }

  roomCodeDisplay.textContent = room.code;
  roomCountDisplay.textContent = `${room.players.length} / ${room.maxPlayers}`;

  playerList.innerHTML = '';
  for (const p of room.players) {
    const li = document.createElement('li');
    li.className = 'player-row';

    const info = document.createElement('div');
    info.className = 'player-info';

    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.backgroundColor = p.color;

    const nameSpan = document.createElement('span');
    nameSpan.className = 'player-name';
    nameSpan.textContent = p.name;

    info.appendChild(dot);
    info.appendChild(nameSpan);

    if (p.isHost || p.id === localPlayerId) {
      const tag = document.createElement('span');
      tag.className = 'player-tag';
      const labels = [];
      if (p.isHost) labels.push('HOST');
      if (p.id === localPlayerId) labels.push('YOU');
      tag.textContent = `(${labels.join(', ')})`;
      info.appendChild(tag);
    }

    const right = document.createElement('div');
    right.className = 'player-right';

    const pingSpan = document.createElement('span');
    pingSpan.className = 'ping-badge';
    pingSpan.textContent = p.ping != null ? `${p.ping}ms` : '--ms';

    const readyBtn = document.createElement('button');
    readyBtn.type = 'button';
    const isSelf = p.id === localPlayerId;
    readyBtn.className = `ready-btn${p.ready ? ' is-ready' : ''}${isSelf ? ' is-self' : ''}`;
    readyBtn.textContent = p.ready ? 'READY' : 'NOT READY';

    if (isSelf) {
      readyBtn.addEventListener('click', () => {
        socket.emit('toggleReady');
      });
    } else {
      readyBtn.disabled = true;
    }

    right.appendChild(pingSpan);
    right.appendChild(readyBtn);

    li.appendChild(info);
    li.appendChild(right);
    playerList.appendChild(li);
  }

  const isHost = room.hostId === localPlayerId;
  const enoughPlayers = room.players.length >= room.minPlayers;
  const everyoneReady = room.players.every((p) => p.ready);

  startRaceBtn.hidden = !isHost;
  startRaceBtn.disabled = !(enoughPlayers && everyoneReady);

  if (!enoughPlayers) {
    roomStatusText.textContent = `Waiting for players (need at least ${room.minPlayers})...`;
  } else if (!everyoneReady) {
    roomStatusText.textContent = 'Click Ready when you are set to race!';
  } else if (isHost) {
    roomStatusText.textContent = 'All players are ready! Start the race whenever you are set.';
  } else {
    roomStatusText.textContent = 'All players ready! Waiting for host to start...';
  }
}

if (socket) {
  socket.on('lobbyConfig', (cfg) => {
    passwordGroup.hidden = !cfg.requiresPassword;
  });

  socket.on('roomState', (room) => {
    renderLobby(room);
  });

  socket.on('pingReq', (ack) => {
    if (typeof ack === 'function') ack();
  });

  socket.on('disconnect', () => {
    localPlayerId = null;
    renderLobby(null);
    showError('Disconnected from server.');
  });
}

createRoomBtn.addEventListener('click', () => {
  showError('');
  const name = playerNameInput.value.trim();
  const password = roomPasswordInput.value.trim();

  if (!name) {
    showError('Please enter your name.');
    return;
  }

  socket.emit('createRoom', { name, password }, (res) => {
    if (!res || !res.ok) {
      showError((res && res.error) || 'Failed to create room.');
      return;
    }
    localPlayerId = res.player.id;
    game.setLocalPlayerInfo(res.player);
    renderLobby(res.room);
  });
});

joinRoomBtn.addEventListener('click', () => {
  showError('');
  const name = playerNameInput.value.trim();
  const code = roomCodeInput.value.trim().toUpperCase();

  if (!name) {
    showError('Please enter your name.');
    return;
  }

  socket.emit('joinRoom', { name, code }, (res) => {
    if (!res || !res.ok) {
      showError((res && res.error) || 'Failed to join room.');
      return;
    }
    localPlayerId = res.player.id;
    game.setLocalPlayerInfo(res.player);
    renderLobby(res.room);
  });
});

roomCodeInput.addEventListener('input', () => {
  roomCodeInput.value = roomCodeInput.value.toUpperCase().replace(/[^A-Z]/g, '');
});

startRaceBtn.addEventListener('click', () => {
  showError('');
  socket.emit('startRace', (res) => {
    if (res && !res.ok) {
      showError(res.error);
    }
  });
});

leaveRoomBtn.addEventListener('click', () => {
  showError('');
  socket.emit('leaveRoom');
  renderLobby(null);
});

restartBtn.addEventListener('click', () => {
  game.requestRestart();
});

backToLobbyBtn.addEventListener('click', () => {
  showError('');
  if (socket && socket.connected) {
    socket.emit('returnToLobby');
  }
});

function handleResize() {
  renderer.resize();
}

window.addEventListener('resize', handleResize);
handleResize();

let lastTime = performance.now();

function loop(now) {
  const deltaTime = Math.max(0, (now - lastTime) / 1000);
  lastTime = now;

  game.update(deltaTime);
  game.render();

  const inRace = currentRoom && currentRoom.phase !== 'lobby';
  const showResults = inRace && (game.state.phase === 'finished' || game.state.finished);
  resultsActions.hidden = !showResults;
  restartBtn.hidden = game.state.onlineCount < 2;

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);