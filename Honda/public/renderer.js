export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.roadWidth = 2000;
    this.cameraHeight = 1000;
    this.fov = 100;
    this.cameraDepth = 1 / Math.tan(((this.fov / 2) * Math.PI) / 180);
    this.drawDistance = 180;
  }

  resize() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  render(state) {
    const { width, height } = this.canvas;
    const ctx = this.ctx;
    const { segments, trackLength, segmentLength, position, playerX } = state;

    if (!segments || segments.length === 0) return;

    this.drawSky(ctx, width, height);

const totalSegments = segments.length;
    const safePos = ((position % trackLength) + trackLength) % trackLength;
    const baseIndex = Math.floor(safePos / segmentLength) % totalSegments;
    const baseSegment = segments[baseIndex];
    const basePercent = (safePos % segmentLength) / segmentLength;

    // Interpolate camera elevation along the current segment
    const playerY =
      baseSegment.p1.world.y +
      (baseSegment.p2.world.y - baseSegment.p1.world.y) * basePercent;

    const cameraX = playerX * this.roadWidth;
    const cameraY = playerY + this.cameraHeight;
    const cameraZ = safePos;

    const nearZ = 20;
    const drawCount = Math.min(this.drawDistance, totalSegments - 1);

    let x = 0;
    let dx = -(baseSegment.curve * basePercent);
    let maxY = height;
    const visibleSegments = [];

    // Pass 1: Project and draw road segments front-to-back
    for (let n = 0; n < drawCount; n++) {
      const segment = segments[(baseIndex + n) % totalSegments];
      const looped = segment.index < baseIndex;
      const zShift = looped ? trackLength : 0;

      const p1CamZ = segment.p1.world.z + zShift - cameraZ;
      const p2CamZ = segment.p2.world.z + zShift - cameraZ;

      const p1OffsetX = cameraX - x;
      x += dx;
      dx += segment.curve;
      const p2OffsetX = cameraX - x;

      if (p2CamZ <= nearZ) {
        continue;
      }

      // Clip p1 to near plane if behind camera
      if (p1CamZ < nearZ) {
        const t = (nearZ - p1CamZ) / (p2CamZ - p1CamZ);
        const nearWorldY =
          segment.p1.world.y + (segment.p2.world.y - segment.p1.world.y) * t;
        const p1CamX =
          (segment.p1.world.x - p1OffsetX) +
          ((segment.p2.world.x - p2OffsetX) - (segment.p1.world.x - p1OffsetX)) * t;

        this.projectCamSpace(
          segment.p1.screen,
          p1CamX,
          nearWorldY - cameraY,
          nearZ,
          width,
          height
        );
      } else {
        this.projectCamSpace(
          segment.p1.screen,
          segment.p1.world.x - p1OffsetX,
          segment.p1.world.y - cameraY,
          p1CamZ,
          width,
          height
        );
      }

      this.projectCamSpace(
        segment.p2.screen,
        segment.p2.world.x - p2OffsetX,
        segment.p2.world.y - cameraY,
        p2CamZ,
        width,
        height
      );

      // Cull segments hidden below the horizon / hill crest
      if (
        segment.p2.screen.y >= segment.p1.screen.y ||
        segment.p2.screen.y >= maxY
      ) {
        continue;
      }

      segment.clip = maxY;
      this.drawSegment(ctx, width, segment);
      visibleSegments.push(segment);

      maxY = segment.p2.screen.y;
    }

    // Pass 2: Draw roadside objects back-to-front so closer props overlap farther ones
    for (let i = visibleSegments.length - 1; i >= 0; i--) {
      const segment = visibleSegments[i];
      for (const sprite of segment.sprites) {
        this.drawSprite(ctx, width, segment, sprite);
      }
    }
  }

  projectCamSpace(screenOut, camX, camY, camZ, width, height) {
    const scale = this.cameraDepth / camZ;
    screenOut.scale = scale;
    screenOut.x = width / 2 + scale * camX * (width / 2);
    screenOut.y = height / 2 - scale * camY * (height / 2);
    screenOut.w = scale * this.roadWidth * (width / 2);
  }

  drawSky(ctx, width, height) {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0.0, '#162447');
    grad.addColorStop(0.32, '#2d6a9f');
    grad.addColorStop(0.49, '#8ecae6');
    grad.addColorStop(0.55, '#ffd194');
    grad.addColorStop(1.0, '#1f5f3b');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  drawSegment(ctx, width, segment) {
    const { p1, p2, color } = segment;
    const isLight = color === 'light';

    const grassColor = isLight ? '#2e8b44' : '#237035';
    const rumbleColor = isLight ? '#e63946' : '#f1f5f9';
    const roadColor = isLight ? '#5a6270' : '#4a515e';

    const x1 = p1.screen.x;
    const y1 = p1.screen.y + 0.75; // Slight overlap prevents subpixel seams
    const w1 = p1.screen.w;

    const x2 = p2.screen.x;
    const y2 = p2.screen.y;
    const w2 = p2.screen.w;

    const r1 = w1 * 0.16;
    const r2 = w2 * 0.16;

    // Grass across full width
    ctx.fillStyle = grassColor;
    ctx.fillRect(0, y2, width, y1 - y2 + 0.5);

    // Rumble strips (left and right edges)
    this.drawPolygon(ctx, x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, rumbleColor);
    this.drawPolygon(ctx, x1 + w1, y1, x1 + w1 + r1, y1, x2 + w2 + r2, y2, x2 + w2, y2, rumbleColor);

    // Road surface
    this.drawPolygon(ctx, x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, roadColor);

    // Dashed lane dividers on light stripes
    if (isLight) {
      const laneW1 = w1 * 0.03;
      const laneW2 = w2 * 0.03;
      const laneOffset1 = w1 * 0.34;
      const laneOffset2 = w2 * 0.34;

      this.drawPolygon(
        ctx,
        x1 - laneOffset1 - laneW1, y1,
        x1 - laneOffset1 + laneW1, y1,
        x2 - laneOffset2 + laneW2, y2,
        x2 - laneOffset2 - laneW2, y2,
        '#f8fafc'
      );
      this.drawPolygon(
        ctx,
        x1 + laneOffset1 - laneW1, y1,
        x1 + laneOffset1 + laneW1, y1,
        x2 + laneOffset2 + laneW2, y2,
        x2 + laneOffset2 - laneW2, y2,
        '#f8fafc'
      );
    }
  }

  drawPolygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fill();
  }

  drawSprite(ctx, width, segment, sprite) {
    const p1 = segment.p1.screen;
    const screenX = p1.x + sprite.offset * p1.w;
    const screenY = p1.y;
    const scale = p1.scale * (width / 2);

    if (screenY <= 0 || segment.clip <= 0) return;

    if (sprite.type === 'tree') {
      const treeW = 420 * scale;
      const treeH = 740 * scale;
      if (treeW < 1.5 || screenY - treeH >= segment.clip) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, segment.clip);
      ctx.clip();

      // Trunk
      const trunkW = treeW * 0.16;
      const trunkH = treeH * 0.36;
      ctx.fillStyle = '#5c3a21';
      ctx.fillRect(screenX - trunkW / 2, screenY - trunkH, trunkW, trunkH);

      // Foliage layers
      ctx.fillStyle = '#1b5e20';
      ctx.beginPath();
      ctx.arc(screenX, screenY - treeH * 0.56, treeW * 0.44, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#2e7d32';
      ctx.beginPath();
      ctx.arc(screenX, screenY - treeH * 0.72, treeW * 0.36, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    } else if (sprite.type === 'pole') {
      const poleW = Math.max(1.5, 22 * scale);
      const poleH = 660 * scale;
      if (poleH < 4 || screenY - poleH >= segment.clip) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, segment.clip);
      ctx.clip();

      // Vertical post
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(screenX - poleW / 2, screenY - poleH, poleW, poleH);

      // Lamp arm pointing toward the road
      const armDir = sprite.offset < 0 ? 1 : -1;
      const armLen = 150 * scale;
      const armH = Math.max(1.5, 16 * scale);
      ctx.fillRect(
        armDir > 0 ? screenX : screenX - armLen,
        screenY - poleH,
        armLen,
        armH
      );

      // Lamp head
      const lampR = Math.max(1.5, 28 * scale);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(screenX + armDir * armLen, screenY - poleH + armH, lampR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }
}