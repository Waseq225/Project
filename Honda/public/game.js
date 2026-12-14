import { buildTrack, SEGMENT_LENGTH, START_SEGMENT } from './track.js';

export const COMBAT_CONFIG = {
  cooldown: 0.4,
  punchDuration: 0.18,
  rangeZ: 240,
  rangeX: 0.48,
  centerToleranceX: 0.05,
  wobbleDuration: 1.0,
  slowdownFactor: 0.42,
  wobbleSpeedCap: 0.55,
  wobbleAmplitude: 0.35,
  knockbackX: 0.16,
  hitFlashDuration: 0.18,
};

export const BIKE_CONFIG = {
  maxSpeed: 6400,
  offRoadMaxSpeed: 2000,
  accel: 2600,
  brakeDecel: 5400,
  coastDecel: 1100,
  offRoadDecel: 5800,
  steerSpeed: 2.0,
  centrifugal: 0.45,
};

const INTERP_DELAY_MS = 65;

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
    this.localName = 'Player 1';
    this.localColor = '#e63946';
    this.localAccentColor = '#f8fafc';
    this.localSpawnX = -0.52;

    this.inputSeq = 0;
    this.pendingInputs = [];
    this.sendTimer = 0;
    this.latchedPunchLeft = false;
    this.latchedPunchRight = false;

    this.remotePlayers = new Map();
    this.state = this.createInitialState();

    this.setupNetwork();
  }

  createInitialState() {
    const startLineZ = START_SEGMENT * SEGMENT_LENGTH;
    const gridZ = (START_SEGMENT - 8) * SEGMENT_LENGTH;

    return {
      segments: this.segments,
      trackLength: this.trackLength,
      segmentLength: SEGMENT_LENGTH,
      startLineZ,
      totalLaps: this.totalLaps,

      phase: 'waiting',
      countdownTimer: 0,
      goTimer: 0,
      raceTime: 0,
      roomFull: false,

      playerName: this.localName,
      playerColor: this.localColor,
      playerAccentColor: this.localAccentColor,
      position: gridZ,
      raceDistance: gridZ - startLineZ,
      speed: 0,
      maxSpeed: BIKE_CONFIG.maxSpeed,
      playerX: this.localSpawnX,
      lean: 0,
      isBraking: false,
      isOffRoad: false,

      punchCooldown: 0,
      punchTimer: 0,
      punchSide: 0,
      wobbleTimer: 0,
      hitFlashTimer: 0,
      prevPunchLeft: false,
      prevPunchRight: false,
      prevRestart: false,

      lap: 1,
      finished: false,
      finishTime: null,

      remotePlayers: [],
      onlineCount: 1,
      playerRank: 1,
      standings: [],
    };
  }

  setupNetwork() {
    if (!this.socket) return;

    this.socket.on('init', (info) => {
      this.localId = info.id;
      this.localName = info.name;
      this.localColor = info.color;
      this.localAccentColor = info.accentColor;
      this.localSpawnX = info.spawnX;

      this.state.playerName = info.name;
      this.state.playerColor = info.color;
      this.state.playerAccentColor = info.accentColor;
      this.state.playerX = info.spawnX;
    });

    this.socket.on('roomFull', () => {
      this.state.roomFull = true;
    });

    this.socket.on('state', (snapshot) => {
      this.applyServerSnapshot(snapshot);
    });
  }

  applyServerSnapshot(snapshot) {
    const s = this.state;
    const now = performance.now();
    const prevPhase = s.phase;

    s.phase = snapshot.phase;
    s.countdownTimer = snapshot.countdownTimer;
    s.goTimer = snapshot.goTimer;
    s.raceTime = snapshot.raceTime;
    s.totalLaps = snapshot.totalLaps;

    if (prevPhase !== 'countdown' && snapshot.phase === 'countdown') {
      this.pendingInputs = [];
    }

    const activeRemoteIds = new Set();

    for (const sp of snapshot.players) {
      if (sp.id === this.localId) {
        this.reconcileLocalPlayer(sp);
      } else {
        activeRemoteIds.add(sp.id);
        let remote = this.remotePlayers.get(sp.id);

        if (!remote) {
          remote = {
            id: sp.id,
            name: sp.name,
            color: sp.color,
            accentColor: sp.accentColor,
            position: sp.position,
            x: sp.x,
            speed: sp.speed,
            lean: sp.lean,
            punchSide: sp.punchSide,
            punchTimer: sp.punchTimer,
            wobbleTimer: sp.wobbleTimer,
            hitFlashTimer: sp.hitFlashTimer,
            lap: sp.lap,
            finished: sp.finished,
            finishTime: sp.finishTime,
            rank: sp.rank,
            buffer: [],
          };
          this.remotePlayers.set(sp.id, remote);
        }

        remote.buffer.push({
          t: now,
          position: sp.position,
          x: sp.x,
          speed: sp.speed,
          lean: sp.lean,
        });
        if (remote.buffer.length > 12) {
          remote.buffer.shift();
        }

        remote.punchSide = sp.punchSide;
        remote.punchTimer = sp.punchTimer;
        remote.wobbleTimer = sp.wobbleTimer;
        remote.hitFlashTimer = sp.hitFlashTimer;
        remote.lap = sp.lap;
        remote.finished = sp.finished;
        remote.finishTime = sp.finishTime;
        remote.rank = sp.rank;
      }
    }

    for (const id of this.remotePlayers.keys()) {
      if (!activeRemoteIds.has(id)) {
        this.remotePlayers.delete(id);
      }
    }

    // Play audio cues for server combat events involving the local player
    if (snapshot.events) {
      for (const ev of snapshot.events) {
        if (ev.type === 'hit' && (ev.attackerId === this.localId || ev.targetId === this.localId)) {
          this.playSound('hit');
        } else if (ev.type === 'swing' && ev.attackerId === this.localId) {
          this.playSound('swing');
        }
      }
    }

    // Build standings from authoritative server snapshot
    s.standings = [...snapshot.players]
      .sort((a, b) => a.rank - b.rank)
      .map((p) => ({
        id: p.id,
        name: p.id === this.localId ? `${p.name} (You)` : p.name,
        isPlayer: p.id === this.localId,
        color: p.color,
        lap: p.lap,
        finished: p.finished,
        finishTime: p.finishTime,
      }));

    s.onlineCount = snapshot.players.length;
  }

  reconcileLocalPlayer(sp) {
    const s = this.state;

    // Authoritative server race & combat flags
    s.raceDistance = sp.raceDistance;
    s.lap = sp.lap;
    s.finished = sp.finished;
    s.finishTime = sp.finishTime;
    s.playerRank = sp.rank;
    s.wobbleTimer = sp.wobbleTimer;
    s.hitFlashTimer = sp.hitFlashTimer;

    if (s.phase === 'countdown' || s.phase === 'finished' || s.finished) {
      s.position = sp.position;
      s.speed = sp.speed;
      s.playerX = sp.x;
      s.lean = sp.lean;
      s.isBraking = sp.isBraking;
      s.isOffRoad = sp.isOffRoad;
      this.pendingInputs = [];
      return;
    }

    // Discard acknowledged inputs, then re-simulate unacknowledged ones for prediction
    this.pendingInputs = this.pendingInputs.filter((item) => item.seq > sp.lastInputSeq);

    const reconciled = {
      position: sp.position,
      speed: sp.speed,
      x: sp.x,
      lean: sp.lean,
      wobbleTimer: sp.wobbleTimer,
      isBraking: sp.isBraking,
      isOffRoad: sp.isOffRoad,
    };

    for (const item of this.pendingInputs) {
      this.stepPredictedBike(reconciled, item.controls, item.dt);
    }

    // Smoothly correct tiny drift; snap immediately if server diverges sharply (e.g. hit/reset)
    const dx = reconciled.x - s.playerX;
    let dz = reconciled.position - s.position;
    if (dz > this.trackLength / 2) dz -= this.trackLength;
    if (dz < -this.trackLength / 2) dz += this.trackLength;

    if (Math.abs(dx) > 0.45 || Math.abs(dz) > 600) {
      s.playerX = reconciled.x;
      s.position = reconciled.position;
      s.speed = reconciled.speed;
      s.lean = reconciled.lean;
    } else {
      s.playerX += dx * 0.25;
      s.position = (((s.position + dz * 0.25) % this.trackLength) + this.trackLength) % this.trackLength;
      s.speed += (reconciled.speed - s.speed) * 0.25;
    }
  }

  stepPredictedBike(bike, controls, dt) {
    bike.isBraking = controls.brake && bike.speed > 0;

    if (controls.brake) {
      bike.speed -= BIKE_CONFIG.brakeDecel * dt;
    } else if (controls.accelerate) {
      bike.speed += BIKE_CONFIG.accel * dt;
    } else {
      bike.speed -= BIKE_CONFIG.coastDecel * dt;
    }

    bike.speed = Math.max(0, Math.min(BIKE_CONFIG.maxSpeed, bike.speed));

    if (bike.wobbleTimer > 0) {
      const wobbleCap = BIKE_CONFIG.maxSpeed * COMBAT_CONFIG.wobbleSpeedCap;
      if (bike.speed > wobbleCap) {
        bike.speed = Math.max(wobbleCap, bike.speed - BIKE_CONFIG.brakeDecel * 0.6 * dt);
      }
    }

    bike.isOffRoad = Math.abs(bike.x) > 1.0;
    if (bike.isOffRoad && bike.speed > BIKE_CONFIG.offRoadMaxSpeed) {
      bike.speed = Math.max(
        BIKE_CONFIG.offRoadMaxSpeed,
        bike.speed - BIKE_CONFIG.offRoadDecel * dt
      );
    }

    const steerInput = controls.steer;
    const speedPercent = bike.speed / BIKE_CONFIG.maxSpeed;
    const steerFactor = Math.min(1, bike.speed / 1000);

    bike.x += steerInput * BIKE_CONFIG.steerSpeed * steerFactor * dt;

    if (bike.wobbleTimer > 0) {
      const wobbleWave = Math.sin(bike.wobbleTimer * 24);
      bike.x += wobbleWave * COMBAT_CONFIG.wobbleAmplitude * dt;
      bike.lean = wobbleWave * 0.95;
    } else {
      const targetLean = steerInput * steerFactor;
      bike.lean += (targetLean - bike.lean) * Math.min(1, 10 * dt);
    }

    const safePos = ((bike.position % this.trackLength) + this.trackLength) % this.trackLength;
    const baseIndex = Math.floor(safePos / SEGMENT_LENGTH) % this.segments.length;
    const baseSegment = this.segments[baseIndex];

    bike.x -= dt * speedPercent * baseSegment.curve * BIKE_CONFIG.centrifugal;
    bike.x = Math.max(-2.2, Math.min(2.2, bike.x));

    bike.position = (safePos + bike.speed * dt) % this.trackLength;
  }

  requestRestart() {
    if (this.socket && this.socket.connected) {
      this.socket.emit('requestRestart');
    }
  }

  update(deltaTime) {
    const dt = Math.max(0, Math.min(deltaTime || 0, 0.05));
    const raw = this.input.getControls();
    const s = this.state;

    const pressedRestart = raw.restart && !s.prevRestart;
    s.prevRestart = raw.restart;
    if (pressedRestart) {
      this.requestRestart();
    }

    this.interpolateRemotePlayers();

    if (s.roomFull) return;

    // Local timers for instant punch visual feedback
    s.punchCooldown = Math.max(0, s.punchCooldown - dt);
    s.punchTimer = Math.max(0, s.punchTimer - dt);
    if (s.punchTimer === 0) s.punchSide = 0;
    s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
    s.wobbleTimer = Math.max(0, s.wobbleTimer - dt);

    const pressedLeft = raw.punchLeft && !s.prevPunchLeft;
    const pressedRight = raw.punchRight && !s.prevPunchRight;
    s.prevPunchLeft = raw.punchLeft;
    s.prevPunchRight = raw.punchRight;

    if (s.phase === 'racing' && !s.finished && s.punchCooldown <= 0 && s.wobbleTimer <= 0) {
      if (pressedLeft) {
        s.punchSide = -1;
        s.punchTimer = COMBAT_CONFIG.punchDuration;
        s.punchCooldown = COMBAT_CONFIG.cooldown;
        this.latchedPunchLeft = true;
      } else if (pressedRight) {
        s.punchSide = 1;
        s.punchTimer = COMBAT_CONFIG.punchDuration;
        s.punchCooldown = COMBAT_CONFIG.cooldown;
        this.latchedPunchRight = true;
      }
    }

    const controls = {
      accelerate: raw.accelerate,
      brake: raw.brake,
      steer: (raw.right ? 1 : 0) - (raw.left ? 1 : 0),
    };

    // Predict local player immediately for instant steering
    if (s.phase === 'waiting' || (s.phase === 'racing' && !s.finished)) {
      const seq = ++this.inputSeq;
      this.pendingInputs.push({ seq, dt, controls });
      if (this.pendingInputs.length > 60) {
        this.pendingInputs.shift();
      }

      const bike = {
        position: s.position,
        speed: s.speed,
        x: s.playerX,
        lean: s.lean,
        wobbleTimer: s.wobbleTimer,
        isBraking: s.isBraking,
        isOffRoad: s.isOffRoad,
      };
      this.stepPredictedBike(bike, controls, dt);
      s.position = bike.position;
      s.speed = bike.speed;
      s.playerX = bike.x;
      s.lean = bike.lean;
      s.isBraking = bike.isBraking;
      s.isOffRoad = bike.isOffRoad;
    } else if (s.phase === 'finished' || s.finished) {
      s.speed = Math.max(0, s.speed - BIKE_CONFIG.coastDecel * 1.5 * dt);
      s.lean += (0 - s.lean) * Math.min(1, 8 * dt);
      s.position = (s.position + s.speed * dt) % this.trackLength;
    }

    // Send only inputs to the server at 30 Hz (or immediately on punch)
    this.sendTimer -= dt;
    if (
      this.socket &&
      this.socket.connected &&
      (this.sendTimer <= 0 || this.latchedPunchLeft || this.latchedPunchRight)
    ) {
      this.sendTimer = 1 / 30;
      this.socket.emit('playerInput', {
        seq: this.inputSeq,
        accelerate: controls.accelerate,
        brake: controls.brake,
        steer: controls.steer,
        punchLeft: this.latchedPunchLeft,
        punchRight: this.latchedPunchRight,
      });
      this.latchedPunchLeft = false;
      this.latchedPunchRight = false;
    }
  }

  interpolateRemotePlayers() {
    const renderTime = performance.now() - INTERP_DELAY_MS;
    const len = this.trackLength;

    for (const remote of this.remotePlayers.values()) {
      const buf = remote.buffer;
      if (buf.length === 0) continue;

      if (renderTime <= buf[0].t) {
        const s0 = buf[0];
        remote.position = s0.position;
        remote.x = s0.x;
        remote.speed = s0.speed;
        remote.lean = s0.lean;
      } else if (renderTime >= buf[buf.length - 1].t) {
        const latest = buf[buf.length - 1];
        const extraDt = Math.min(0.15, (renderTime - latest.t) / 1000);
        remote.position = (latest.position + latest.speed * extraDt) % len;
        remote.x = latest.x;
        remote.speed = latest.speed;
        remote.lean = latest.lean;
      } else {
        for (let i = 0; i < buf.length - 1; i++) {
          const s0 = buf[i];
          const s1 = buf[i + 1];
          if (renderTime >= s0.t && renderTime <= s1.t) {
            const span = s1.t - s0.t || 1;
            const alpha = (renderTime - s0.t) / span;

            let dz = s1.position - s0.position;
            if (dz > len / 2) dz -= len;
            if (dz < -len / 2) dz += len;

            remote.position = (((s0.position + dz * alpha) % len) + len) % len;
            remote.x = s0.x + (s1.x - s0.x) * alpha;
            remote.speed = s0.speed + (s1.speed - s0.speed) * alpha;
            remote.lean = s0.lean + (s1.lean - s0.lean) * alpha;
            break;
          }
        }
      }
    }

    this.state.remotePlayers = Array.from(this.remotePlayers.values());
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
      // Ignore audio errors before user interaction
    }
  }

  render() {
    this.renderer.render(this.state);
  }
}