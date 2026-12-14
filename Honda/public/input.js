export class Input {
  constructor() {
    this.keys = new Set();

    window.addEventListener('keydown', (event) => {
      const tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
        event.preventDefault();
      }
      this.keys.add(event.code);
    });

    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }

  isPressed(code) {
    return this.keys.has(code);
  }

  getControls() {
    return {
      accelerate: this.isPressed('ArrowUp') || this.isPressed('KeyW'),
      brake: this.isPressed('ArrowDown') || this.isPressed('KeyS'),
      left: this.isPressed('ArrowLeft') || this.isPressed('KeyA'),
      right: this.isPressed('ArrowRight') || this.isPressed('KeyD'),
      punchLeft: this.isPressed('KeyZ'),
      punchRight: this.isPressed('KeyX'),
      restart: this.isPressed('KeyR'),
    };
  }
}