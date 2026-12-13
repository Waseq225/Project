export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  resize() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  render(state) {
    const { width, height } = this.canvas;
    const ctx = this.ctx;
    const { world, roadBounds, centerBlock, player } = state;

    // Background outside the world
    ctx.fillStyle = '#0e1014';
    ctx.fillRect(0, 0, width, height);

    // Camera centered on the player
    const camX = player.x - width / 2;
    const camY = player.y - height / 2;

    ctx.save();
    ctx.translate(-camX, -camY);

    // Outer sidewalk
    ctx.fillStyle = '#2d323b';
    ctx.fillRect(0, 0, world.width, world.height);

    // Road asphalt
    ctx.fillStyle = '#1b1f26';
    ctx.fillRect(
      roadBounds.left,
      roadBounds.top,
      roadBounds.right - roadBounds.left,
      roadBounds.bottom - roadBounds.top
    );

    // Outer curb border
    ctx.strokeStyle = '#505866';
    ctx.lineWidth = 6;
    ctx.strokeRect(
      roadBounds.left,
      roadBounds.top,
      roadBounds.right - roadBounds.left,
      roadBounds.bottom - roadBounds.top
    );

    // Dashed yellow street centerline
    ctx.strokeStyle = '#e0a82e';
    ctx.lineWidth = 4;
    ctx.setLineDash([36, 28]);
    ctx.strokeRect(320, 320, 1760, 960);
    ctx.setLineDash([]);

    // Start / Finish line on bottom straight
    this.drawStartLine(ctx, 1200, centerBlock.bottom, roadBounds.bottom);

    // Center city block
    ctx.fillStyle = '#262b33';
    ctx.fillRect(
      centerBlock.left,
      centerBlock.top,
      centerBlock.right - centerBlock.left,
      centerBlock.bottom - centerBlock.top
    );
    ctx.strokeStyle = '#505866';
    ctx.lineWidth = 6;
    ctx.strokeRect(
      centerBlock.left,
      centerBlock.top,
      centerBlock.right - centerBlock.left,
      centerBlock.bottom - centerBlock.top
    );

    // Player car
    this.drawCar(ctx, player);

    ctx.restore();

    // Screen-space HUD
    this.drawHUD(ctx, player);
  }

  drawStartLine(ctx, x, topY, bottomY) {
    const squareSize = 20;
    const rows = Math.floor((bottomY - topY) / squareSize);

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < 2; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? '#ffffff' : '#111111';
        ctx.fillRect(x + col * squareSize, topY + row * squareSize, squareSize, squareSize);
      }
    }
  }

  drawCar(ctx, car) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(-22, -12, 48, 28);

    // Boost flame
    if (car.isBoosting) {
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath();
      ctx.moveTo(-22, -6);
      ctx.lineTo(-38 - Math.random() * 10, 0);
      ctx.lineTo(-22, 6);
      ctx.closePath();
      ctx.fill();
    }

    // Car body
    ctx.fillStyle = '#e63946';
    ctx.fillRect(-22, -13, 44, 26);

    // Hood stripe
    ctx.fillStyle = '#f1faee';
    ctx.fillRect(6, -3, 14, 6);

    // Windshield
    ctx.fillStyle = '#1d3557';
    ctx.fillRect(-2, -10, 12, 20);

    // Headlights
    ctx.fillStyle = '#fff3b0';
    ctx.fillRect(19, -11, 3, 5);
    ctx.fillRect(19, 6, 3, 5);

    // Taillights / Brake lights
    ctx.fillStyle = car.isBraking ? '#ff2a2a' : '#7a1219';
    ctx.fillRect(-22, -11, 3, 6);
    ctx.fillRect(-22, 5, 3, 6);

    ctx.restore();
  }

  drawHUD(ctx, player) {
    const speedDisplay = Math.round(Math.abs(player.speed) * 0.25);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(16, 16, 260, 96);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('HONDA WARS', 28, 26);

    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`Speed: ${speedDisplay} km/h`, 28, 50);

    // Boost bar
    ctx.fillText('Boost:', 28, 74);
    ctx.fillStyle = '#334155';
    ctx.fillRect(80, 75, 175, 12);
    ctx.fillStyle = player.isBoosting ? '#ff9f1c' : '#38bdf8';
    ctx.fillRect(80, 75, 175 * (player.boost / 100), 12);

    // Controls hint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.font = '13px sans-serif';
    ctx.fillText('Drive: WASD / Arrows   |   Boost: Space', 16, 124);
  }
}