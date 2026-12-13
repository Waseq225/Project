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
      forward: this.isPressed('KeyW') || this.isPressed('ArrowUp'),
      backward: this.isPressed('KeyS') || this.isPressed('ArrowDown'),
      left: this.isPressed('KeyA') || this.isPressed('ArrowLeft'),
      right: this.isPressed('KeyD') || this.isPressed('ArrowRight'),
      boost: this.isPressed('Space') || this.isPressed('ShiftLeft'),
    };
  }
}