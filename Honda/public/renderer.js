import { COMBAT_CONFIG } from './game.js';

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

    const playerY =
      baseSegment.p1.world.y +
      (baseSegment.p2.world.y - baseSegment.p1.world.y) * basePercent;

    const cameraX = playerX * this.roadWidth;
    const cameraY = playerY + this.cameraHeight;
    const cameraZ = safePos;

    const nearZ = 20;
    const drawCount = Math.min(this.drawDistance, totalSegments - 1);

    const racersBySegment = new Map();
    for (const racer of state.remotePlayers) {
      const racerPos = ((racer.position % trackLength) + trackLength) % trackLength;
      const segIndex = Math.floor(racerPos / segmentLength) % totalSegments;
      const percent = (racerPos % segmentLength) / segmentLength;
      const zShift = segIndex < baseIndex ? trackLength : 0;
      const racerCamZ = racerPos + zShift - cameraZ;

      if (racerCamZ < 450) continue;

      if (!racersBySegment.has(segIndex)) {
        racersBySegment.set(segIndex, []);
      }
      racersBySegment.get(segIndex).push({ racer, percent });
    }

    let x = 0;
    let dx = -(baseSegment.curve * basePercent);
    let maxY = height;
    const visibleSegments = [];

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

      if (p2CamZ <= nearZ) continue;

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

    for (let i = visibleSegments.length - 1; i >= 0; i--) {
      const segment = visibleSegments[i];

      for (const sprite of segment.sprites) {
        this.drawSprite(ctx, width, segment, sprite);
      }

      if (segment.isBanner) {
        this.drawStartFinishBanner(ctx, width, segment, state);
      }

      const segmentRacers = racersBySegment.get(segment.index);
      if (segmentRacers) {
        segmentRacers.sort((a, b) => b.percent - a.percent);
        for (const item of segmentRacers) {
          this.drawOtherBike(ctx, width, height, segment, item.racer, item.percent);
        }
      }
    }

    if (state.phase === 'lobby') return;

    this.drawPlayerBike(ctx, width, height, state);
    this.drawHUD(ctx, width, state);
    this.drawCountdownOverlay(ctx, width, height, state);

    if (state.phase === 'finished' || state.finished) {
      this.drawResultsScreen(ctx, width, height, state);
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
    const { p1, p2, color, isStartLine } = segment;
    const isLight = color === 'light';

    const grassColor = isLight ? '#2e8b44' : '#237035';
    const rumbleColor = isLight ? '#e63946' : '#f1f5f9';
    const roadColor = isLight ? '#5a6270' : '#4a515e';

    const x1 = p1.screen.x;
    const y1 = p1.screen.y + 0.75;
    const w1 = p1.screen.w;

    const x2 = p2.screen.x;
    const y2 = p2.screen.y;
    const w2 = p2.screen.w;

    const r1 = w1 * 0.16;
    const r2 = w2 * 0.16;

    ctx.fillStyle = grassColor;
    ctx.fillRect(0, y2, width, y1 - y2 + 0.5);

    this.drawPolygon(ctx, x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, rumbleColor);
    this.drawPolygon(ctx, x1 + w1, y1, x1 + w1 + r1, y1, x2 + w2 + r2, y2, x2 + w2, y2, rumbleColor);

    if (isStartLine) {
      const cols = 10;
      const offset = segment.index % 2;
      for (let c = 0; c < cols; c++) {
        const tLeft = -1 + (2 * c) / cols;
        const tRight = -1 + (2 * (c + 1)) / cols;
        const checkColor = (c + offset) % 2 === 0 ? '#f8fafc' : '#0f172a';

        this.drawPolygon(
          ctx,
          x1 + tLeft * w1, y1,
          x1 + tRight * w1, y1,
          x2 + tRight * w2, y2,
          x2 + tLeft * w2, y2,
          checkColor
        );
      }
      return;
    }

    this.drawPolygon(ctx, x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, roadColor);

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

  drawStartFinishBanner(ctx, width, segment, state) {
    const p1 = segment.p1.screen;
    const scale = p1.scale * (width / 2);
    const screenY = p1.y;

    if (screenY <= 0 || segment.clip <= 0) return;

    const archH = 920 * scale;
    const bannerH = 220 * scale;
    const postW = Math.max(2, 55 * scale);
    const leftX = p1.x - p1.w * 1.15;
    const rightX = p1.x + p1.w * 1.15;

    if (screenY - archH >= segment.clip || archH < 8) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, segment.clip);
    ctx.clip();

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(leftX - postW / 2, screenY - archH, postW, archH);
    ctx.fillRect(rightX - postW / 2, screenY - archH, postW, archH);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(leftX - postW / 2, screenY - archH, rightX - leftX + postW, bannerH);

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(1, 10 * scale);
    ctx.strokeRect(leftX - postW / 2, screenY - archH, rightX - leftX + postW, bannerH);

    const fontSize = Math.floor(130 * scale);
    if (fontSize >= 8) {
      const label =
        state.lap >= state.totalLaps && state.raceDistance > 0 ? 'FINISH' : 'START';
      ctx.fillStyle = '#facc15';
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, p1.x, screenY - archH + bannerH / 2);
    }

    ctx.restore();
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

      const trunkW = treeW * 0.16;
      const trunkH = treeH * 0.36;
      ctx.fillStyle = '#5c3a21';
      ctx.fillRect(screenX - trunkW / 2, screenY - trunkH, trunkW, trunkH);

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

      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(screenX - poleW / 2, screenY - poleH, poleW, poleH);

      const armDir = sprite.offset < 0 ? 1 : -1;
      const armLen = 150 * scale;
      const armH = Math.max(1.5, 16 * scale);
      ctx.fillRect(
        armDir > 0 ? screenX : screenX - armLen,
        screenY - poleH,
        armLen,
        armH
      );

      const lampR = Math.max(1.5, 28 * scale);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(screenX + armDir * armLen, screenY - poleH + armH, lampR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  drawOtherBike(ctx, width, height, segment, racer, percent) {
    const p1 = segment.p1.screen;
    const p2 = segment.p2.screen;

    const roadX = p1.x + (p2.x - p1.x) * percent;
    const roadW = p1.w + (p2.w - p1.w) * percent;
    const screenX = roadX + racer.x * roadW;
    const screenY = p1.y + (p2.y - p1.y) * percent;
    const scale = (p1.scale + (p2.scale - p1.scale) * percent) * (width / 2);

    const bikeScale = scale * 1.7;
    const bikeHeight = 110 * bikeScale;

    if (
      bikeScale <= 0.015 ||
      screenY <= 0 ||
      screenY > height + 140 ||
      segment.clip <= 0 ||
      screenY - bikeHeight >= segment.clip
    ) {
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, segment.clip);
    ctx.clip();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(screenX, screenY + 2 * bikeScale, 26 * bikeScale, 7 * bikeScale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(screenX, screenY);
    ctx.scale(bikeScale, bikeScale);
    ctx.rotate(racer.lean * 0.22);

    const punchProgress =
      racer.punchTimer > 0
        ? Math.sin((racer.punchTimer / COMBAT_CONFIG.punchDuration) * Math.PI)
        : 0;

    this.drawBikeShape(
      ctx,
      racer.color,
      racer.accentColor,
      false,
      racer.punchSide,
      punchProgress,
      racer.hitFlashTimer > 0
    );
    ctx.restore();

    if (bikeScale >= 0.08) {
      const tagY = screenY - 128 * bikeScale;
      this.drawNameTag(ctx, racer.name, screenX, tagY, racer.color);
    }

    ctx.restore();
  }

  drawPlayerBike(ctx, width, height, state) {
    const speedRatio = state.speed / state.maxSpeed;
    const bounceAmp = state.isOffRoad ? 4.5 : 1.5;
    const bounce = speedRatio > 0.02 ? Math.sin(state.position * 0.05) * bounceAmp * speedRatio : 0;

    const baseX = width / 2;
    const baseY = height - 28 + bounce;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(baseX, height - 22, 28, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(baseX, baseY);
    ctx.rotate(state.lean * 0.22);

    const punchProgress =
      state.punchTimer > 0
        ? Math.sin((state.punchTimer / COMBAT_CONFIG.punchDuration) * Math.PI)
        : 0;

    this.drawBikeShape(
      ctx,
      state.playerColor,
      state.playerAccentColor,
      state.isBraking,
      state.punchSide,
      punchProgress,
      state.hitFlashTimer > 0
    );

    ctx.restore();

    this.drawNameTag(ctx, state.playerName, baseX, baseY - 128, state.playerColor);
  }

  drawNameTag(ctx, name, x, y, accentColor) {
    ctx.save();
    ctx.font = 'bold 12px monospace';
    const textW = ctx.measureText(name).width;
    const padX = 8;
    const boxW = textW + padX * 2;
    const boxH = 20;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.fillRect(x - boxW / 2, y - boxH / 2, boxW, boxH);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - boxW / 2, y - boxH / 2, boxW, boxH);

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x, y + 0.5);
    ctx.restore();
  }

  drawBikeShape(ctx, bodyColor, stripeColor, isBraking, punchSide, punchProgress, isFlashing) {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-16, -34, 6, 22);
    ctx.fillRect(10, -34, 6, 22);

    ctx.fillStyle = '#111827';
    ctx.fillRect(-10, -34, 20, 34);
    ctx.fillStyle = '#374151';
    ctx.fillRect(-5, -30, 10, 26);

    ctx.fillStyle = isFlashing ? '#ffffff' : bodyColor;
    ctx.beginPath();
    ctx.moveTo(-16, -30);
    ctx.lineTo(16, -30);
    ctx.lineTo(12, -62);
    ctx.lineTo(-12, -62);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = stripeColor;
    ctx.fillRect(-3, -60, 6, 28);

    ctx.fillStyle = isBraking ? '#ff2a2a' : '#7f1d1d';
    ctx.fillRect(-8, -36, 16, 6);

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-28, -74, 56, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-32, -75, 10, 7);
    ctx.fillRect(22, -75, 10, 7);

    ctx.fillStyle = isFlashing ? '#fef08a' : '#1e293b';
    ctx.beginPath();
    ctx.moveTo(-18, -44);
    ctx.lineTo(18, -44);
    ctx.lineTo(14, -84);
    ctx.lineTo(-14, -84);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isFlashing ? '#ffffff' : bodyColor;
    ctx.fillRect(-15, -80, 6, 14);
    ctx.fillRect(9, -80, 6, 14);

    if (punchSide !== 0 && punchProgress > 0) {
      const shoulderX = punchSide * 14;
      const shoulderY = -76;
      const fistX = shoulderX + punchSide * (34 * punchProgress);
      const fistY = -78;

      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY);
      ctx.lineTo(fistX, fistY);
      ctx.stroke();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(fistX, fistY, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fistX - punchSide * 12, fistY - 5);
      ctx.lineTo(fistX + punchSide * 6, fistY);
      ctx.lineTo(fistX - punchSide * 12, fistY + 5);
      ctx.stroke();
    }

    ctx.fillStyle = isFlashing ? '#ffffff' : '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, -96, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = bodyColor;
    ctx.fillRect(-2, -110, 4, 26);

    if (isFlashing) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.75)';
      ctx.beginPath();
      ctx.arc(0, -64, 34, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawHUD(ctx, width, state) {
    const kmh = Math.round((state.speed / state.maxSpeed) * 240);

    // Top-left panel: Speed, Lap, Time
    ctx.fillStyle = 'rgba(15, 23, 42, 0.74)';
    ctx.fillRect(16, 16, 250, 108);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(`${kmh} km/h`, 28, 24);

    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = '#facc15';
    ctx.fillText(`LAP   ${state.lap} / ${state.totalLaps}`, 28, 60);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`TIME  ${this.formatTime(state.raceTime)}`, 28, 86);

    // Top-right panel: Position
    const rankLabel = this.formatOrdinal(state.playerRank);
    const rankColors = {
      1: '#facc15',
      2: '#e2e8f0',
      3: '#fb923c',
      4: '#94a3b8',
    };

    ctx.fillStyle = 'rgba(15, 23, 42, 0.74)';
    ctx.fillRect(width - 216, 16, 200, 90);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('POSITION', width - 116, 24);

    ctx.fillStyle = rankColors[state.playerRank] || '#f8fafc';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(`${rankLabel}`, width - 116, 42);

    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(`RACERS: ${state.onlineCount}`, width - 116, 84);

    // Top-right Ping log for every player
    if (state.pings && state.pings.length > 0) {
      const panelW = 200;
      const panelX = width - panelW - 16;
      const panelY = 116;
      const rowH = 20;
      const panelH = 30 + state.pings.length * rowH;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.74)';
      ctx.fillRect(panelX, panelY, panelW, panelH);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('PING', panelX + 12, panelY + 8);

      state.pings.forEach((p, idx) => {
        const y = panelY + 26 + idx * rowH;

        ctx.fillStyle = p.color;
        ctx.fillRect(panelX + 12, y + 2, 8, 8);

        ctx.fillStyle = '#e2e8f0';
        ctx.font = '12px monospace';
        ctx.textAlign = 'left';
        const label = p.name.length > 14 ? `${p.name.slice(0, 13)}…` : p.name;
        ctx.fillText(label, panelX + 26, y);

        ctx.textAlign = 'right';
        ctx.fillStyle = this.getPingColor(p.ping);
        ctx.fillText(p.ping != null ? `${p.ping}ms` : '--ms', panelX + panelW - 12, y);
      });
    }

    if (state.wobbleTimer > 0 && state.phase === 'racing') {
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('KNOCKED OFF BALANCE!', width / 2, 24);
    } else if (state.isOffRoad && state.speed > 200 && state.phase === 'racing') {
      ctx.fillStyle = '#ef4444';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('OFF ROAD!', width / 2, 24);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.font = '13px sans-serif';
    ctx.fillText(
      'Up: Accel | Down: Brake | Left/Right: Steer | Z/X: Punch | R: Restart',
      16,
      134
    );
  }

  getPingColor(ping) {
    if (ping == null) return '#94a3b8';
    if (ping < 80) return '#4ade80';
    if (ping < 160) return '#facc15';
    return '#ef4444';
  }

  drawCountdownOverlay(ctx, width, height, state) {
    let text = null;
    let color = '#facc15';

    if (state.phase === 'countdown') {
      text = String(Math.max(1, Math.ceil(state.countdownTimer)));
      color = '#facc15';
    } else if (state.phase === 'racing' && state.goTimer > 0) {
      text = 'GO!';
      color = '#4ade80';
    }

    if (!text) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 110px sans-serif';

    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillText(text, width / 2 + 4, height * 0.34 + 4);

    ctx.fillStyle = color;
    ctx.fillText(text, width / 2, height * 0.34);
    ctx.restore();
  }

  drawResultsScreen(ctx, width, height, state) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.68)';
    ctx.fillRect(0, 0, width, height);

    const panelW = Math.min(480, width - 32);
    const panelH = 340;
    const panelX = (width - panelW) / 2;
    const panelY = (height - panelH) / 2;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(panelX, panelY, panelW, panelH);

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3;
    ctx.strokeRect(panelX, panelY, panelW, panelH);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    ctx.fillStyle = state.endReason ? '#fb923c' : '#facc15';
    ctx.font = 'bold 28px sans-serif';
    const headline = state.endReason
      ? 'RACE ENDED'
      : `FINISHED ${this.formatOrdinal(state.playerRank).toUpperCase()}!`;
    ctx.fillText(headline, width / 2, panelY + 22);

    ctx.fillStyle = state.endReason ? '#fecaca' : '#94a3b8';
    ctx.font = '14px monospace';
    ctx.fillText(
      state.endReason || '3-LAP MULTIPLAYER RACE',
      width / 2,
      panelY + 58
    );

    const rowStartY = panelY + 94;
    const rowH = 38;

    state.standings.slice(0, 4).forEach((racer, idx) => {
      const y = rowStartY + idx * rowH;

      if (racer.isPlayer) {
        ctx.fillStyle = 'rgba(230, 57, 70, 0.25)';
        ctx.fillRect(panelX + 20, y - 4, panelW - 40, 32);
      }

      ctx.textAlign = 'left';
      ctx.font = racer.isPlayer ? 'bold 16px monospace' : '15px monospace';
      ctx.fillStyle = racer.isPlayer ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(`${this.formatOrdinal(idx + 1)}`, panelX + 34, y + 4);

      ctx.fillStyle = racer.color;
      ctx.fillRect(panelX + 86, y + 5, 14, 14);

      ctx.fillStyle = racer.isPlayer ? '#ffffff' : '#e2e8f0';
      ctx.fillText(racer.name, panelX + 112, y + 4);

      ctx.textAlign = 'right';
      ctx.fillStyle = racer.finished ? '#facc15' : '#94a3b8';
      const timeText = racer.finished
        ? this.formatTime(racer.finishTime || 0)
        : `LAP ${racer.lap}/${state.totalLaps}`;
      ctx.fillText(timeText, panelX + panelW - 34, y + 4);
    });
  }

  formatOrdinal(n) {
    if (n === 1) return '1st';
    if (n === 2) return '2nd';
    if (n === 3) return '3rd';
    return `${n}th`;
  }

  formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const hundredths = Math.floor((seconds * 100) % 100);

    return (
      String(mins).padStart(2, '0') +
      ':' +
      String(secs).padStart(2, '0') +
      '.' +
      String(hundredths).padStart(2, '0')
    );
  }
}