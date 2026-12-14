import { Input } from './input.js';
import { Renderer } from './renderer.js';
import { Game } from './game.js';

const canvas = document.getElementById('gameCanvas');
const restartBtn = document.getElementById('restartBtn');

const socket = typeof window.io === 'function' ? window.io() : null;
const input = new Input();
const renderer = new Renderer(canvas);
const game = new Game(input, renderer, socket);

restartBtn.addEventListener('click', () => {
  game.requestRestart();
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

  const showRestart = game.state.phase === 'finished' || game.state.finished;
  restartBtn.hidden = !showRestart;

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);