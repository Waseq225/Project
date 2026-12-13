export class Game {
  constructor(input, renderer) {
    this.input = input;
    this.renderer = renderer;

    this.state = {
      world: {
        width: 2400,
        height: 1600,
      },
      roadBounds: {
        left: 120,
        top: 120,
        right: 2280,
        bottom: 1480,
      },
      centerBlock: {
        left: 520,
        top: 520,
        right: 1880,
        bottom: 1080,
      },
      player: {
        x: 1120,
        y: 1280,
        angle: 0,
        speed: 0,
        radius: 18,
        maxSpeed: 540,
        boostMaxSpeed: 760,
        maxReverseSpeed: -220,
        accel: 680,
        reverseAccel: 420,
        brakeDecel: 900,
        friction: 260,
        turnSpeed: 3.1,
        boost: 100,
        isBoosting: false,
        isBraking: false,
      },
    };
  }

  update(deltaTime) {
    // Clamp deltaTime so tab-switching doesn't cause huge position jumps
    const dt = Math.min(deltaTime, 0.05);
    const controls = this.input.getControls();
    const car = this.state.player;

    // Handle boost
    car.isBoosting = controls.boost && controls.forward && car.boost > 0;
    if (car.isBoosting) {
      car.boost = Math.max(0, car.boost - 38 * dt);
    } else {
      car.boost = Math.min(100, car.boost + 18 * dt);
    }

    const activeMaxSpeed = car.isBoosting ? car.boostMaxSpeed : car.maxSpeed;
    const activeAccel = car.isBoosting ? car.accel * 1.45 : car.accel;
    car.isBraking = false;

    // Acceleration, braking, reverse, and passive friction
    if (controls.forward) {
      if (car.speed < 0) {
        car.speed += car.brakeDecel * dt;
      } else {
        car.speed += activeAccel * dt;
      }
    } else if (controls.backward) {
      if (car.speed > 0) {
        car.speed -= car.brakeDecel * dt;
        car.isBraking = true;
      } else {
        car.speed -= car.reverseAccel * dt;
      }
    } else {
      if (car.speed > 0) {
        car.speed = Math.max(0, car.speed - car.friction * dt);
      } else if (car.speed < 0) {
        car.speed = Math.min(0, car.speed + car.friction * dt);
      }
    }

    // Clamp speed smoothly (allows gradual slowdown after boost ends)
    if (car.speed > activeMaxSpeed) {
      car.speed = Math.max(activeMaxSpeed, car.speed - car.friction * 1.5 * dt);
    }
    if (car.speed < car.maxReverseSpeed) {
      car.speed = car.maxReverseSpeed;
    }

    // Steering (scaled by speed so you can't spin in place)
    const steerInput = (controls.right ? 1 : 0) - (controls.left ? 1 : 0);
    if (steerInput !== 0 && Math.abs(car.speed) > 5) {
      const steerFactor = Math.min(Math.abs(car.speed) / 140, 1);
      const direction = car.speed >= 0 ? 1 : -1;
      car.angle += steerInput * car.turnSpeed * steerFactor * direction * dt;
    }

    // Move car
    car.x += Math.cos(car.angle) * car.speed * dt;
    car.y += Math.sin(car.angle) * car.speed * dt;

    this.resolveCollisions(car);
  }

  resolveCollisions(car) {
    const { roadBounds, centerBlock } = this.state;
    const r = car.radius;

    // Outer street boundaries
    let hitWall = false;
    if (car.x < roadBounds.left + r) {
      car.x = roadBounds.left + r;
      hitWall = true;
    } else if (car.x > roadBounds.right - r) {
      car.x = roadBounds.right - r;
      hitWall = true;
    }

    if (car.y < roadBounds.top + r) {
      car.y = roadBounds.top + r;
      hitWall = true;
    } else if (car.y > roadBounds.bottom - r) {
      car.y = roadBounds.bottom - r;
      hitWall = true;
    }

    // Inner city block collision
    const left = centerBlock.left - r;
    const right = centerBlock.right + r;
    const top = centerBlock.top - r;
    const bottom = centerBlock.bottom + r;

    if (car.x > left && car.x < right && car.y > top && car.y < bottom) {
      const overlapLeft = car.x - left;
      const overlapRight = right - car.x;
      const overlapTop = car.y - top;
      const overlapBottom = bottom - car.y;

      const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

      if (minOverlap === overlapLeft) car.x = left;
      else if (minOverlap === overlapRight) car.x = right;
      else if (minOverlap === overlapTop) car.y = top;
      else car.y = bottom;

      hitWall = true;
    }

    if (hitWall) {
      car.speed *= 0.55;
    }
  }

  render() {
    this.renderer.render(this.state);
  }
}