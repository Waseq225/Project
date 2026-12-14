import { buildTrack, SEGMENT_LENGTH, START_SEGMENT } from './track.js';

export class Game {
  constructor(input, renderer) {
    this.input = input;
    this.renderer = renderer;

    const { segments, trackLength } = buildTrack();
    this.segments = segments;
    this.trackLength = trackLength;
    this.totalLaps = 3;

    this.state = this.createInitialState();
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

      // Player state
      position: playerStartZ,
      raceDistance: playerStartZ - startLineZ,
      speed: 0,
      maxSpeed: 6400,
      offRoadMaxSpeed: 2000,
      accel: 2600,
      brakeDecel: 5400,
      coastDecel: 1100,
      offRoadDecel: 5800,

      playerX: -0.35,
      steerSpeed: 2.0,
      centrifugal: 0.45,
      lean: 0,
      isBraking: false,
      isOffRoad: false,

      lap: 1,
      lapTime: 0,
      lastLapTime: null,
      bestLapTime: null,
      finished: false,
      finishTime: null,

      // 3 AI rival bikes
      rivals: [
        this.createRival('Viper', '#06b6d4', '#0e7490', 10, 0.45, 6050, 0.8, 0.0),
        this.createRival('Blaze', '#f97316', '#c2410c', 8, -0.45, 5750, 1.1, 2.1),
        this.createRival('Volt', '#a855f7', '#7e22ce', 6, 0.25, 5420, 0.95, 4.2),
      ],

      playerRank: 4,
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
      finished: false,
      finishTime: null,
    };
  }

  restart() {
    this.state = this.createInitialState();
  }

  update(deltaTime) {
    const dt = Math.max(0, Math.min(deltaTime || 0, 0.05));
    const s = this.state;

    if (s.phase === 'countdown') {
      s.countdownTimer -= dt;
      if (s.countdownTimer <= 0) {
        s.phase = 'racing';
        s.countdownTimer = 0;
        s.goTimer = 0.9;
      }
      this.updateStandings();
      return;
    }

    if (s.goTimer > 0) {
      s.goTimer = Math.max(0, s.goTimer - dt);
    }

    if (s.phase === 'racing') {
      s.raceTime += dt;
      this.updatePlayer(dt);
      this.updateRivals(dt);
      this.resolveRivalBumps();
      this.updateStandings();

      if (s.finished) {
        s.phase = 'finished';
        this.finalizeResults();
      }
    } else if (s.phase === 'finished') {
      // Coast gently to a stop behind the results screen
      s.speed = Math.max(0, s.speed - s.coastDecel * 1.5 * dt);
      s.lean += (0 - s.lean) * Math.min(1, 8 * dt);
      s.position = (s.position + s.speed * dt) % s.trackLength;
      this.updateRivals(dt);
    }
  }

  updatePlayer(dt) {
    const controls = this.input.getControls();
    const s = this.state;

    s.isBraking = controls.brake && s.speed > 0;

    if (controls.brake) {
      s.speed -= s.brakeDecel * dt;
    } else if (controls.accelerate) {
      s.speed += s.accel * dt;
    } else {
      s.speed -= s.coastDecel * dt;
    }

    s.speed = Math.max(0, Math.min(s.maxSpeed, s.speed));

    s.isOffRoad = Math.abs(s.playerX) > 1.0;
    if (s.isOffRoad && s.speed > s.offRoadMaxSpeed) {
      s.speed = Math.max(s.offRoadMaxSpeed, s.speed - s.offRoadDecel * dt);
    }

    const steerInput = (controls.right ? 1 : 0) - (controls.left ? 1 : 0);
    const speedPercent = s.speed / s.maxSpeed;
    const steerFactor = Math.min(1, s.speed / 1000);

    s.playerX += steerInput * s.steerSpeed * steerFactor * dt;

    const targetLean = steerInput * steerFactor;
    s.lean += (targetLean - s.lean) * Math.min(1, 10 * dt);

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

  updateRivals(dt) {
    const s = this.state;
    const lanes = [-0.62, -0.22, 0.22, 0.62];

    for (const rival of s.rivals) {
      // Gentle speed variation so rivals battle naturally
      const speedWave = Math.sin(s.raceTime * rival.laneFreq + rival.phaseOffset) * 260;
      const targetSpeed = rival.baseSpeed + speedWave;

      if (rival.speed < targetSpeed) {
        rival.speed = Math.min(targetSpeed, rival.speed + rival.accel * dt);
      } else {
        rival.speed = Math.max(targetSpeed, rival.speed - 900 * dt);
      }

      // Periodically pick a new lane to drift into
      rival.laneTimer -= dt;
      if (rival.laneTimer <= 0) {
        rival.laneTimer = 2.0 + Math.random() * 2.2;
        rival.targetX = lanes[Math.floor(Math.random() * lanes.length)];
      }

      // Smoothly drift toward target lane
      const dx = rival.targetX - rival.x;
      const maxDrift = 0.55 * dt;
      let steerDir = 0;

      if (Math.abs(dx) > 0.01) {
        const move = Math.sign(dx) * Math.min(Math.abs(dx), maxDrift);
        rival.x += move;
        steerDir = Math.sign(dx);
      }

      rival.lean += (steerDir * 0.7 - rival.lean) * Math.min(1, 8 * dt);

      const step = rival.speed * dt;
      rival.position = (rival.position + step) % s.trackLength;
      rival.raceDistance += step;

      if (!rival.finished && rival.raceDistance >= s.totalRaceDistance) {
        rival.finished = true;
        rival.finishTime = s.raceTime;
      }
    }
  }

  resolveRivalBumps() {
    const s = this.state;

    for (const rival of s.rivals) {
      // Shortest wrapped Z distance along the track
      let dz = rival.position - s.position;
      if (dz > s.trackLength / 2) dz -= s.trackLength;
      if (dz < -s.trackLength / 2) dz += s.trackLength;

      if (Math.abs(dz) < 130 && Math.abs(rival.x - s.playerX) < 0.19) {
        const pushDir = s.playerX <= rival.x ? -1 : 1;
        s.playerX = Math.max(-2.1, Math.min(2.1, s.playerX + pushDir * 0.08));
        s.speed *= 0.88;
      }
    }
  }

  updateStandings() {
    const s = this.state;
    const racers = [
      {
        name: 'You',
        isPlayer: true,
        color: '#e63946',
        raceDistance: s.raceDistance,
        finished: s.finished,
        finishTime: s.finishTime,
        speed: s.speed,
      },
      ...s.rivals.map((r) => ({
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