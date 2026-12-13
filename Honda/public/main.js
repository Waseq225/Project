import { Input } from './input.js';
import { Renderer } from './renderer.js';
import { Game } from './game.js';

const canvas = document.getElementById('gameCanvas');
const input = new Input();
const renderer = new Renderer(canvas);
const game = new Game(input, renderer);

function handleResize() {
  renderer.resize();
}

window.addEventListener('resize', handleResize);
handleResize();

let lastTime = performance.now();

function loop(now) {
  const deltaTime = (now - lastTime) / 1000;
  lastTime = now;

  game.update(deltaTime);
  game.render();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);