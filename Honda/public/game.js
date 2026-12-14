import { buildTrack, SEGMENT_LENGTH, START_SEGMENT } from './track.js';

export const COMBAT_CONFIG = {
  cooldown: 0.4,               // Seconds between player punches
  punchDuration: 0.18,         // Visual punch swing duration (seconds)
  rangeZ: 240,                 // Forward/back hit reach along the road
  rangeX: 0.48,                // Sideways reach beside the bike (road-width units)
  centerToleranceX: 0.05,      // Slight overlap tolerance when shoulder-to-shoulder
  wobbleDuration: 1.0,         // Off-balance wobble duration (seconds)
  slowdownFactor: 0.42,        // Instant speed multiplier on hit
  wobbleSpeedCap: 0.55,        // Max speed fraction allowed while wobbling
  wobbleAmplitude: 0.35,       // Lateral wobble intensity while off balance
  knockbackX: 0.16,            // Slight sideways push on hit
  hitFlashDuration: 0.18,      // Visual hit flash duration (seconds)
  rivalPunchCooldown: 0.85,    // Cooldown between rival punches
  rivalCheckIntervalMin: 1.3,  // Min seconds between rival AI punch checks
  rivalCheckIntervalMax: 2.8,  // Max seconds between rival AI punch checks
  rivalPunchChance: 0.55,      // Probability a rival swings when in range
};

export class Game {
  constructor(input, renderer, socket = null) {
    this.input = input;
    this.renderer = renderer;
    this.socket = socket;

    const { segments, trackLength } = buildTrack();
    this.segments = segments;
    this.trackLength = trackLength;
    this.totalLaps = 3;
    this.audioCtx = null;

    this.localId = null;
    this.localName = 'You';
    this.localColor = '#e63946';
    this.localAccentColor = '#f8fafc';
    this.localSpawnX = -0.35;

    this.remotePlayers = new Map();
    this.networkSendTimer = 0;

    this.state = this.createInitialState();
    this.setupNetwork();
  }

  setupNetwork() {
    if (!this.socket) return;

    this.socket.on('init', (payload) => {
      this.localId = payload.id;
      this.localName = payload.name || 'You';
      this.localColor = payload.color || '#e63946';
      this.localAccentColor = payload.accentColor || '#f8fafc';
      this.localSpawnX = payload.spawnX ?? -0.35;

      this.state.playerName = this.localName;
      this.state.playerColor = this.localColor;
      this.state.playerAccentColor = this.localAccentColor;

      if (this.state.phase === 'countdown') {
        this.state.playerX = this.localSpawnX;
      }

      this.syncRemotePlayers(payload.players || []);
    });

    this.socket.on('playersState', (serverPlayers) => {
      this.syncRemotePlayers(serverPlayers);
    });

    this.socket.on('playerLeft', (id) => {
      this.remotePlayers.delete(id);
    });

    this.socket.on('gotHit', ({ side }) => {
      if (this.state.phase === 'racing') {
        this.applyHitToPlayer(side);
      }
    });

    this.socket.on('restartRace', () => {
      this.restart();
    });
  }

  syncRemotePlayers(serverPlayers) {
    const activeIds = new Set();

    for (const p of serverPlayers) {
      if (p.id === this.localId) continue;
      activeIds.add(p.id);

      const existing = this.remotePlayers.get(p.id);
      if (!existing) {
        this.remotePlayers.set(p.id, {
          id: p.id,
          name: p.name,
          color: p.color,
          accentColor: p.accentColor,
          position: p.position,
          targetPosition: p.position,
          raceDistance: p.raceDistance,
          x: p.x,
          targetX: p.x,
          speed: p.speed,
          lean: p.lean,
          targetLean: p.lean,
          punchSide: p.punchSide || 0,
          punchTimer: p.punchTimer || 0,
          wobbleTimer: p.wobbleTimer || 0,
          hitFlashTimer: p.hitFlashTimer || 0,
          lap: p.lap || 1,
          finished: Boolean(p.finished),
          finishTime: p.finishTime ?? null,
        });
      } else {
        existing.targetPosition = p.position;
        existing.raceDistance = p.raceDistance;
        existing.targetX = p.x;
        existing.speed = p.speed;
        existing.targetLean = p.lean;
        existing.punchSide = p.punchSide || 0;
        existing.punchTimer = Math.max(existing.punchTimer, p.punchTimer || 0);
        existing.wobbleTimer = p.wobbleTimer || 0;
        existing.hitFlashTimer = Math.max(existing.hitFlashTimer, p.hitFlashTimer || 0);
        existing.lap = p.lap || 1;
        existing.finished = Boolean(p.finished);
        existing.finishTime = p.finishTime ?? null;
      }
    }

    for (const id of this.remotePlayers.keys()) {
      if (!activeIds.has(id)) {
        this.remotePlayers.delete(id);
      }
    }

    this.state.remotePlayers = Array.from(this.remotePlayers.values());
    this.state.onlineCount = this.remotePlayers.size + 1;
  }

  createInitialState() {
    const startLineZ = START_SEGMENT * SEGMENT_LENGTH;
    const playerStartZ = (START_SEGMENT - 8) * SEGMENT_LENGTH;

    return {
      segments: this.segments,
      trackLength: this.trackLength,
      segmentLength: SEGMENT_LENGTH,
      startLineZ,
      totalLaps: this.totalLaps,
      totalRaceDistance: this.totalLaps * this.trackLength,

      // Race flow: 'countdown' -> 'racing' -> 'finished'
      phase: 'countdown',
      countdownTimer: 3.0,
      goTimer: 0,
      raceTime: 0,

      // Local player state
      playerName: this.localName,
      playerColor: this.localColor,
      playerAccentColor: this.localAccentColor,
      position: playerStartZ,
      raceDistance: playerStartZ - startLineZ,
      speed: 0,
      maxSpeed: 6400,
      offRoadMaxSpeed: 2000,
      accel: 2600,
      brakeDecel: 5400,
      coastDecel: 1100,
      offRoadDecel: 5800,

      playerX: this.localSpawnX,
      steerSpeed: 2.0,
      centrifugal: 0.45,
      lean: 0,
      isBraking: false,
      isOffRoad: false,

      // Combat state
      punchCooldown: 0,
      punchTimer: 0,
      punchSide: 0,
      wobbleTimer: 0,
      hitFlashTimer: 0,
      prevPunchLeft: false,
      prevPunchRight: false,
      prevRestart: false,

      lap: 1,
      lapTime: 0,
      lastLapTime: null,
      bestLapTime: null,
      finished: false,
      finishTime: null,

      // Solo AI rivals (active when no remote human players are connected)
      rivals: [
        this.createRival('Viper', '#06b6d4', '#0e7490', 10, 0.45, 6050, 0.8, 0.0),
        this.createRival('Blaze', '#f97316', '#c2410c', 8, -0.45, 5750, 1.1, 2.1),
        this.createRival('Volt', '#a855f7', '#7e22ce', 6, 0.25, 5420, 0.95, 4.2),
      ],

      remotePlayers: Array.from(this.remotePlayers.values()),
      onlineCount: this.remotePlayers.size + 1,
      playerRank: 1,
      standings: [],
    };
  }

  createRival(name, color, accentColor, startSegment, startX, baseSpeed, laneFreq, phaseOffset) {
    const startZ = startSegment * SEGMENT_LENGTH;
    const startLineZ = START_SEGMENT * SEGMENT_LENGTH;

    return {
      name,
      color,
      accentColor,
      position: startZ,
      raceDistance: startZ - startLineZ,
      x: startX,
      targetX: startX,
      speed: 0,
      baseSpeed,
      accel: 2400,
      lean: 0,
      laneTimer: 1.2 + phaseOffset * 0.4,
      laneFreq,
      phaseOffset,
      punchCooldown: 0,
      punchTimer: 0,
      punchSide: 0,
      wobbleTimer: 0,
      hitFlashTimer: 0,
      aiPunchTimer:
        COMBAT_CONFIG.rivalCheckIntervalMin +
        Math.random() * (COMBAT_CONFIG.rivalCheckIntervalMax - COMBAT_CONFIG.rivalCheckIntervalMin),
      finished: false,
      finishTime: null,
    };
  }

  requestRestart() {
    if (this.socket && this.socket.connected) {
      this.socket.emit('requestRestart');
    } else {
      this.restart();
    }
  }

  restart() {
    const startLineZ = START_SEGMENT * SEGMENT_LENGTH;
    const playerStartZ = (START_SEGMENT - 8) * SEGMENT_LENGTH;

    for (const remote of this.remotePlayers.values()) {
      remote.position = playerStartZ;
      remote.targetPosition = playerStartZ;
      remote.raceDistance = playerStartZ - startLineZ;
      remote.speed = 0;
      remote.lean = 0;
      remote.targetLean = 0;
      remote.punchSide = 0;
      remote.punchTimer = 0;
      remote.wobbleTimer = 0;
      remote.hitFlashTimer = 0;
      remote.lap = 1;
      remote.finished = false;
      remote.finishTime = null;
    }

    this.state = this.createInitialState();
  }

  update(deltaTime) {
    const dt = Math.max(0, Math.min(deltaTime || 0, 0.05));
    const controls = this.input.getControls();
    const s = this.state;

    // Press R to restart (syncs across all connected Socket.IO tabs)
    const pressedRestart = controls.restart && !s.prevRestart;
    s.prevRestart = controls.restart;
    if (pressedRestart) {
      this.requestRestart();
      return;
    }

    this.updateRemotePlayers(dt);

    if (s.phase === 'countdown') {
      s.countdownTimer -= dt;
      if (s.countdownTimer <= 0) {
        s.phase = 'racing';
        s.countdownTimer = 0;
        s.goTimer = 0.9;
      }
      this.updateStandings();
      this.sendNetworkUpdate(dt);
      return;
    }

    if (s.goTimer > 0) {
      s.goTimer = Math.max(0, s.goTimer - dt);
    }

    const isSolo = this.remotePlayers.size === 0;

    if (s.phase === 'racing') {
      s.raceTime += dt;
      this.updatePlayer(dt, controls);
      if (isSolo) {
        this.updateRivals(dt);
      }
      this.resolveBikeBumps(isSolo);
      this.updateStandings();

      if (s.finished) {
        s.phase = 'finished';
        this.finalizeResults();
      }
    } else if (s.phase === 'finished') {
      s.speed = Math.max(0, s.speed - s.coastDecel * 1.5 * dt);
      s.lean += (0 - s.lean) * Math.min(1, 8 * dt);
      s.punchTimer = Math.max(0, s.punchTimer - dt);
      s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
      s.wobbleTimer = Math.max(0, s.wobbleTimer - dt);
      s.position = (s.position + s.speed * dt) % s.trackLength;
      if (isSolo) {
        this.updateRivals(dt);
      }
    }

    this.sendNetworkUpdate(dt);
  }

  sendNetworkUpdate(dt) {
    if (!this.socket || !this.socket.connected) return;

    this.networkSendTimer -= dt;
    if (this.networkSendTimer > 0) return;
    this.networkSendTimer = 0.033; // ~30 Hz

    const s = this.state;
    this.socket.emit('playerUpdate', {
      position: s.position,
      raceDistance: s.raceDistance,
      x: s.playerX,
      speed: s.speed,
      lean: s.lean,
      punchSide: s.punchSide,
      punchTimer: s.punchTimer,
      wobbleTimer: s.wobbleTimer,
      hitFlashTimer: s.hitFlashTimer,
      lap: s.lap,
      finished: s.finished,
      finishTime: s.finishTime,
    });
  }

  updateRemotePlayers(dt) {
    const s = this.state;

    for (const remote of this.remotePlayers.values()) {
      remote.punchTimer = Math.max(0, remote.punchTimer - dt);
      if (remote.punchTimer === 0) remote.punchSide = 0;
      remote.hitFlashTimer = Math.max(0, remote.hitFlashTimer - dt);

      // Predict forward motion between packets and smoothly reconcile
      remote.position = (remote.position + remote.speed * dt) % s.trackLength;

      let dz = remote.targetPosition - remote.position;
      if (dz > s.trackLength / 2) dz -= s.trackLength;
      if (dz < -s.trackLength / 2) dz += s.trackLength;

      if (Math.abs(dz) > 1500) {
        remote.position = remote.targetPosition;
      } else {
        remote.position =
          (((remote.position + dz * Math.min(1, 12 * dt)) % s.trackLength) + s.trackLength) %
          s.trackLength;
      }

      remote.x += (remote.targetX - remote.x) * Math.min(1, 14 * dt);
      remote.lean += (remote.targetLean - remote.lean) * Math.min(1, 14 * dt);
    }

    s.remotePlayers = Array.from(this.remotePlayers.values());
    s.onlineCount = this.remotePlayers.size + 1;
  }

  updatePlayer(dt, controls) {
    const s = this.state;

    s.punchCooldown = Math.max(0, s.punchCooldown - dt);
    s.punchTimer = Math.max(0, s.punchTimer - dt);
    if (s.punchTimer === 0) s.punchSide = 0;
    s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
    s.wobbleTimer = Math.max(0, s.wobbleTimer - dt);

    const pressedLeft = controls.punchLeft && !s.prevPunchLeft;
    const pressedRight = controls.punchRight && !s.prevPunchRight;
    s.prevPunchLeft = controls.punchLeft;
    s.prevPunchRight = controls.punchRight;

    if (s.punchCooldown <= 0 && s.wobbleTimer <= 0) {
      if (pressedLeft) {
        this.performPlayerPunch(-1);
      } else if (pressedRight) {
        this.performPlayerPunch(1);
      }
    }

    s.isBraking = controls.brake && s.speed > 0;

    if (controls.brake) {
      s.speed -= s.brakeDecel * dt;
    } else if (controls.accelerate) {
      s.speed += s.accel * dt;
    } else {
      s.speed -= s.coastDecel * dt;
    }

    s.speed = Math.max(0, Math.min(s.maxSpeed, s.speed));

    if (s.wobbleTimer > 0) {
      const wobbleCap = s.maxSpeed * COMBAT_CONFIG.wobbleSpeedCap;
      if (s.speed > wobbleCap) {
        s.speed = Math.max(wobbleCap, s.speed - s.brakeDecel * 0.6 * dt);
      }
    }

    s.isOffRoad = Math.abs(s.playerX) > 1.0;
    if (s.isOffRoad && s.speed > s.offRoadMaxSpeed) {
      s.speed = Math.max(s.offRoadMaxSpeed, s.speed - s.offRoadDecel * dt);
    }

    const steerInput = (controls.right ? 1 : 0) - (controls.left ? 1 : 0);
    const speedPercent = s.speed / s.maxSpeed;
    const steerFactor = Math.min(1, s.speed / 1000);

    s.playerX += steerInput * s.steerSpeed * steerFactor * dt;

    if (s.wobbleTimer > 0) {
      const wobbleWave = Math.sin(s.wobbleTimer * 24);
      s.playerX += wobbleWave * COMBAT_CONFIG.wobbleAmplitude * dt;
      s.lean = wobbleWave * 0.95;
    } else {
      const targetLean = steerInput * steerFactor;
      s.lean += (targetLean - s.lean) * Math.min(1, 10 * dt);
    }

    const safePos = ((s.position % s.trackLength) + s.trackLength) % s.trackLength;
    const baseIndex = Math.floor(safePos / s.segmentLength) % s.segments.length;
    const baseSegment = s.segments[baseIndex];

    s.playerX -= dt * speedPercent * baseSegment.curve * s.centrifugal;
    s.playerX = Math.max(-2.2, Math.min(2.2, s.playerX));

    const step = s.speed * dt;
    s.position = (safePos + step) % s.trackLength;
    s.raceDistance += step;

    if (s.raceDistance >= 0) {
      s.lapTime += dt;
      const newLap = Math.floor(s.raceDistance / s.trackLength) + 1;

      if (newLap > s.lap) {
        s.lastLapTime = s.lapTime;
        if (s.bestLapTime === null || s.lapTime < s.bestLapTime) {
          s.bestLapTime = s.lapTime;
        }
        s.lapTime = 0;

        if (newLap > s.totalLaps) {
          s.lap = s.totalLaps;
          s.finished = true;
          s.finishTime = s.raceTime;
        } else {
          s.lap = newLap;
        }
      }
    }
  }

  performPlayerPunch(side) {
    const s = this.state;
    s.punchSide = side;
    s.punchTimer = COMBAT_CONFIG.punchDuration;
    s.punchCooldown = COMBAT_CONFIG.cooldown;

    let landedHit = false;

    if (this.remotePlayers.size === 0) {
      for (const rival of s.rivals) {
        if (this.isTargetInSideRange(s.position, s.playerX, rival.position, rival.x, side)) {
          this.applyHitToRival(rival, side);
          landedHit = true;
        }
      }
    } else if (this.socket && this.socket.connected) {
      for (const remote of this.remotePlayers.values()) {
        if (this.isTargetInSideRange(s.position, s.playerX, remote.position, remote.x, side)) {
          remote.hitFlashTimer = COMBAT_CONFIG.hitFlashDuration;
          this.socket.emit('punchHit', { targetId: remote.id, side });
          landedHit = true;
        }
      }
    }

    this.playSound(landedHit ? 'hit' : 'swing');
  }

  isTargetInSideRange(attackerPos, attackerX, targetPos, targetX, side) {
    let dz = targetPos - attackerPos;
    if (dz > this.trackLength / 2) dz -= this.trackLength;
    if (dz < -this.trackLength / 2) dz += this.trackLength;

    if (Math.abs(dz) > COMBAT_CONFIG.rangeZ) return false;

    const dx = targetX - attackerX;
    if (side < 0) {
      return dx <= COMBAT_CONFIG.centerToleranceX && dx >= -COMBAT_CONFIG.rangeX;
    }
    return dx >= -COMBAT_CONFIG.centerToleranceX && dx <= COMBAT_CONFIG.rangeX;
  }

  applyHitToRival(rival, side) {
    rival.speed *= COMBAT_CONFIG.slowdownFactor;
    rival.wobbleTimer = COMBAT_CONFIG.wobbleDuration;
    rival.hitFlashTimer = COMBAT_CONFIG.hitFlashDuration;
    rival.x = Math.max(-1.1, Math.min(1.1, rival.x + side * COMBAT_CONFIG.knockbackX));
    rival.targetX = rival.x;
  }

  applyHitToPlayer(side) {
    const s = this.state;
    s.speed *= COMBAT_CONFIG.slowdownFactor;
    s.wobbleTimer = COMBAT_CONFIG.wobbleDuration;
    s.hitFlashTimer = COMBAT_CONFIG.hitFlashDuration;
    s.playerX = Math.max(-2.1, Math.min(2.1, s.playerX + side * COMBAT_CONFIG.knockbackX));
    this.playSound('hit');
  }

  updateRivals(dt) {
    const s = this.state;
    const lanes = [-0.62, -0.22, 0.22, 0.62];

    for (const rival of s.rivals) {
      rival.punchCooldown = Math.max(0, rival.punchCooldown - dt);
      rival.punchTimer = Math.max(0, rival.punchTimer - dt);
      if (rival.punchTimer === 0) rival.punchSide = 0;
      rival.hitFlashTimer = Math.max(0, rival.hitFlashTimer - dt);
      rival.wobbleTimer = Math.max(0, rival.wobbleTimer - dt);

      const speedWave = Math.sin(s.raceTime * rival.laneFreq + rival.phaseOffset) * 260;
      let targetSpeed = rival.baseSpeed + speedWave;

      if (rival.wobbleTimer > 0) {
        targetSpeed = Math.min(targetSpeed, rival.baseSpeed * COMBAT_CONFIG.wobbleSpeedCap);
      }

      if (rival.speed < targetSpeed) {
        rival.speed = Math.min(targetSpeed, rival.speed + rival.accel * dt);
      } else {
        rival.speed = Math.max(targetSpeed, rival.speed - 1400 * dt);
      }

      if (rival.wobbleTimer > 0) {
        const wobbleWave = Math.sin(rival.wobbleTimer * 24);
        rival.x = Math.max(
          -1.1,
          Math.min(1.1, rival.x + wobbleWave * COMBAT_CONFIG.wobbleAmplitude * dt)
        );
        rival.lean = wobbleWave * 0.95;
      } else {
        rival.laneTimer -= dt;
        if (rival.laneTimer <= 0) {
          rival.laneTimer = 2.0 + Math.random() * 2.2;
          rival.targetX = lanes[Math.floor(Math.random() * lanes.length)];
        }

        const dx = rival.targetX - rival.x;
        const maxDrift = 0.55 * dt;
        let steerDir = 0;

        if (Math.abs(dx) > 0.01) {
          const move = Math.sign(dx) * Math.min(Math.abs(dx), maxDrift);
          rival.x += move;
          steerDir = Math.sign(dx);
        }

        rival.lean += (steerDir * 0.7 - rival.lean) * Math.min(1, 8 * dt);
      }

      if (s.phase === 'racing' && rival.wobbleTimer <= 0 && rival.punchCooldown <= 0) {
        rival.aiPunchTimer -= dt;
        if (rival.aiPunchTimer <= 0) {
          rival.aiPunchTimer =
            COMBAT_CONFIG.rivalCheckIntervalMin +
            Math.random() *
              (COMBAT_CONFIG.rivalCheckIntervalMax - COMBAT_CONFIG.rivalCheckIntervalMin);

          const sideToPlayer = s.playerX < rival.x ? -1 : 1;
          if (
            this.isTargetInSideRange(rival.position, rival.x, s.position, s.playerX, sideToPlayer) &&
            Math.random() < COMBAT_CONFIG.rivalPunchChance
          ) {
            rival.punchSide = sideToPlayer;
            rival.punchTimer = COMBAT_CONFIG.punchDuration;
            rival.punchCooldown = COMBAT_CONFIG.rivalPunchCooldown;
            this.applyHitToPlayer(sideToPlayer);
          }
        }
      }

      const step = rival.speed * dt;
      rival.position = (rival.position + step) % s.trackLength;
      rival.raceDistance += step;

      if (!rival.finished && rival.raceDistance >= s.totalRaceDistance) {
        rival.finished = true;
        rival.finishTime = s.raceTime;
      }
    }
  }

  resolveBikeBumps(isSolo) {
    const s = this.state;
    const others = isSolo ? s.rivals : Array.from(this.remotePlayers.values());

    for (const other of others) {
      let dz = other.position - s.position;
      if (dz > s.trackLength / 2) dz -= s.trackLength;
      if (dz < -s.trackLength / 2) dz += s.trackLength;

      if (Math.abs(dz) < 130 && Math.abs(other.x - s.playerX) < 0.19) {
        const pushDir = s.playerX <= other.x ? -1 : 1;
        s.playerX = Math.max(-2.1, Math.min(2.1, s.playerX + pushDir * 0.08));
        s.speed *= 0.88;
      }
    }
  }

  playSound(type) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      if (type === 'hit') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(170, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.12);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.12);
      } else if (type === 'swing') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(120, now + 0.07);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.07);
      }
    } catch {
      // Ignore audio errors if blocked before user interaction
    }
  }

  updateStandings() {
    const s = this.state;
    const isSolo = this.remotePlayers.size === 0;
    const opponents = isSolo ? s.rivals : Array.from(this.remotePlayers.values());

    const racers = [
      {
        name: `${s.playerName} (You)`,
        isPlayer: true,
        color: s.playerColor,
        raceDistance: s.raceDistance,
        finished: s.finished,
        finishTime: s.finishTime,
        speed: s.speed,
      },
      ...opponents.map((r) => ({
        name: r.name,
        isPlayer: false,
        color: r.color,
        raceDistance: r.raceDistance,
        finished: r.finished,
        finishTime: r.finishTime,
        speed: r.speed,
      })),
    ];

    racers.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.raceDistance - a.raceDistance;
    });

    s.standings = racers;
    s.playerRank = racers.findIndex((r) => r.isPlayer) + 1;
  }

  finalizeResults() {
    const s = this.state;

    for (const racer of s.standings) {
      if (!racer.finished) {
        const remaining = Math.max(0, s.totalRaceDistance - racer.raceDistance);
        racer.finishTime = s.raceTime + remaining / Math.max(racer.speed, 2200);
      }
    }

    s.standings.sort((a, b) => a.finishTime - b.finishTime);
    s.playerRank = s.standings.findIndex((r) => r.isPlayer) + 1;
  }

  render() {
    this.renderer.render(this.state);
  }
}