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
      speed: 3800, // Constant scroll speed (world units per second)
      playerX: 0,
    };
  }

update(deltaTime) {
    const dt = Math.max(0, Math.min(deltaTime || 0, 0.05));
    const { trackLength, speed } = this.state;

    this.state.position =
      (((this.state.position + speed * dt) % trackLength) + trackLength) %
      trackLength;
  }

  render() {
    this.renderer.render(this.state);
  }
}