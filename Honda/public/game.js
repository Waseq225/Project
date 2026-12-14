import { buildTrack, SEGMENT_LENGTH } from './track.js';

export class Game {
  constructor(input, renderer) {
    this.input = input;
    this.renderer = renderer;

    const { segments, trackLength } = buildTrack();

    this.state = {
      segments,
      trackLength,
      segmentLength: SEGMENT_LENGTH,
      position: 0,

      // Bike physics state
      speed: 0,
      maxSpeed: 6400,
      offRoadMaxSpeed: 2000,
      accel: 2600,
      brakeDecel: 5400,
      coastDecel: 1100,
      offRoadDecel: 5800,

      // Horizontal position across road (-1 = left edge, 0 = center, +1 = right edge)
      playerX: 0,
      steerSpeed: 2.0,
      centrifugal: 0.45,
      lean: 0,
      isBraking: false,
      isOffRoad: false,

      // Lap timing
      raceStarted: false,
      lap: 1,
      lapTime: 0,
      lastLapTime: null,
      bestLapTime: null,
    };
  }

  update(deltaTime) {
    const dt = Math.max(0, Math.min(deltaTime || 0, 0.05));
    const controls = this.input.getControls();
    const s = this.state;

    // 1. Acceleration, braking, and coasting
    s.isBraking = controls.brake && s.speed > 0;

    if (controls.brake) {
      s.speed -= s.brakeDecel * dt;
    } else if (controls.accelerate) {
      s.speed += s.accel * dt;
      s.raceStarted = true;
    } else {
      s.speed -= s.coastDecel * dt;
    }

    s.speed = Math.max(0, Math.min(s.maxSpeed, s.speed));

    // 2. Off-road slowdown
    s.isOffRoad = Math.abs(s.playerX) > 1.0;
    if (s.isOffRoad && s.speed > s.offRoadMaxSpeed) {
      s.speed = Math.max(s.offRoadMaxSpeed, s.speed - s.offRoadDecel * dt);
    }

    // 3. Steering & bike lean
    const steerInput = (controls.right ? 1 : 0) - (controls.left ? 1 : 0);
    const speedPercent = s.speed / s.maxSpeed;
    const steerFactor = Math.min(1, s.speed / 1000);

    s.playerX += steerInput * s.steerSpeed * steerFactor * dt;

    // Smooth visual lean angle (-1 to +1)
    const targetLean = steerInput * steerFactor;
    s.lean += (targetLean - s.lean) * Math.min(1, 10 * dt);

    // 4. Centrifugal force on curves pushes the bike outward
    const safePos = ((s.position % s.trackLength) + s.trackLength) % s.trackLength;
    const baseIndex = Math.floor(safePos / s.segmentLength) % s.segments.length;
    const baseSegment = s.segments[baseIndex];

    s.playerX -= dt * speedPercent * baseSegment.curve * s.centrifugal;

    // Keep bike within outer grass boundaries
    s.playerX = Math.max(-2.2, Math.min(2.2, s.playerX));

    // 5. Advance road position & track lap completion
    const nextRawPos = safePos + s.speed * dt;
    if (nextRawPos >= s.trackLength) {
      if (s.raceStarted) {
        s.lastLapTime = s.lapTime;
        if (s.bestLapTime === null || s.lapTime < s.bestLapTime) {
          s.bestLapTime = s.lapTime;
        }
        s.lap += 1;
        s.lapTime = 0;
      }
      s.position = nextRawPos % s.trackLength;
    } else {
      s.position = nextRawPos;
    }

    if (s.raceStarted) {
      s.lapTime += dt;
    }
  }

  render() {
    this.renderer.render(this.state);
  }
}