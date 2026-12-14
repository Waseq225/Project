export class Input {
  constructor() {
    this.keys = new Set();

    window.addEventListener('keydown', (event) => {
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
      accelerate: this.isPressed('ArrowUp') || this.isPressed('W'),
      brake: this.isPressed('ArrowDown') || this.isPressed('S'),
      left: this.isPressed('ArrowLeft') || this.isPressed('A'),
      right: this.isPressed('ArrowRight') || this.isPressed('D'),
    };
  }
}