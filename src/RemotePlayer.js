import { drawSnowboarder } from "./Player.js";
import { getPlayerPalette } from "./PlayerStyles.js";

export class RemotePlayer {
  constructor(summary) {
    this.id = summary.id;
    this.name = summary.name || "Rider";
    this.colorIndex = summary.colorIndex ?? 1;
    this.palette = getPlayerPalette(this.colorIndex);
    this.status = summary.status || "lobby";

    // Visual dimensions matching local Player
    this.width = 18;
    this.height = 54;

    // Interpolated world-space state
    this.hasPosition = false;
    this.worldX = 0;
    this.worldY = 0;
    this.vx = 0;
    this.vy = 180;
    this.boardAngle = 0;
    this.lean = 0;
    this.speedRatio = 0.2;
    this.carveIntensity = 0;
    this.isBraking = false;
    this.isTucking = false;
    this.crashed = false;
    this.crashTimer = 0;
    this.crashSpin = 0;
    this.airHeight = 0;
    this.spinAngle = 0;

    // Target snapshot for smooth extrapolation + exponential smoothing
    this.targetWorldX = 0;
    this.targetWorldY = 0;
    this.targetBoardAngle = 0;
    this.targetLean = 0;
    this.targetSpeedRatio = 0.2;
    this.targetCarveIntensity = 0;
    this.targetCrashSpin = 0;
    this.targetAirHeight = 0;
    this.targetSpinAngle = 0;
    this.lastSnapshotAt = 0;

    this.sprayAccum = 0;

    // Scarf nodes stored in world space so remote scarf flows independently of local camera
    this.scarfNodes = [];
  }

  updateSummary(summary) {
    if (!summary) return;
    this.name = summary.name || this.name;
    if (typeof summary.colorIndex === "number") {
      this.colorIndex = summary.colorIndex;
      this.palette = getPlayerPalette(this.colorIndex);
    }
    if (summary.status) {
      this.status = summary.status;
    }
  }

  applyNetworkState(summary, state) {
    this.updateSummary(summary);
    if (!state) return;

    const jumpDist = this.hasPosition
      ? Math.hypot(state.worldX - this.worldX, state.worldY - this.worldY)
      : Infinity;

    this.vx = state.vx || 0;
    this.vy = state.vy || 0;
    this.targetWorldX = state.worldX;
    this.targetWorldY = state.worldY;
    this.targetBoardAngle = state.boardAngle || 0;
    this.targetLean = state.lean || 0;
    this.targetSpeedRatio = state.speedRatio || 0;
    this.targetCarveIntensity = state.carveIntensity || 0;
    this.isBraking = Boolean(state.isBraking);
    this.isTucking = Boolean(state.isTucking);
    this.crashed = Boolean(state.crashed);
    this.crashTimer = state.crashTimer || 0;
    this.targetCrashSpin = state.crashSpin || 0;
    this.targetAirHeight = Math.max(0, state.airHeight || 0);
    this.targetSpinAngle = state.spinAngle || 0;
    this.lastSnapshotAt = performance.now();

    // Snap immediately on first packet or respawn teleport
    if (!this.hasPosition || jumpDist > 380) {
      this.worldX = state.worldX;
      this.worldY = state.worldY;
      this.boardAngle = this.targetBoardAngle;
      this.lean = this.targetLean;
      this.speedRatio = this.targetSpeedRatio;
      this.carveIntensity = this.targetCarveIntensity;
      this.crashSpin = this.targetCrashSpin;
      this.airHeight = this.targetAirHeight;
      this.spinAngle = this.targetSpinAngle;
      this.hasPosition = true;
      this.resetScarf();
    }
  }

  resetScarf() {
    this.scarfNodes = [];
    for (let i = 0; i < 7; i++) {
      this.scarfNodes.push({ x: this.worldX, y: this.worldY - i * 5 });
    }
  }

  isActiveOnMountain() {
    return this.hasPosition && (this.status === "riding" || this.status === "crashed");
  }

  update(dt) {
    if (!this.hasPosition) return;

    const now = performance.now();
    // Bounded dead-reckoning between 20Hz packets for silky 60/120fps motion
    const extrapSec = this.crashed
      ? 0
      : Math.min(0.18, Math.max(0, (now - this.lastSnapshotAt) / 1000));

    const predictedX = this.targetWorldX + this.vx * extrapSec;
    const predictedY = this.targetWorldY + this.vy * extrapSec;

    const posBlend = 1 - Math.exp(-13 * dt);
    const animBlend = 1 - Math.exp(-15 * dt);

    this.worldX += (predictedX - this.worldX) * posBlend;
    this.worldY += (predictedY - this.worldY) * posBlend;
    this.boardAngle += (this.targetBoardAngle - this.boardAngle) * animBlend;
    this.lean += (this.targetLean - this.lean) * animBlend;
    this.speedRatio += (this.targetSpeedRatio - this.speedRatio) * animBlend;
    this.carveIntensity += (this.targetCarveIntensity - this.carveIntensity) * animBlend;
    this.crashSpin += (this.targetCrashSpin - this.crashSpin) * animBlend;
    this.airHeight += (this.targetAirHeight - this.airHeight) * animBlend;
    this.spinAngle += (this.targetSpinAngle - this.spinAngle) * animBlend;

    this.updateScarf(dt);
  }

  updateScarf(dt) {
    if (!this.scarfNodes.length) {
      this.resetScarf();
      return;
    }

    const leanShiftX = this.lean * 4;
    this.scarfNodes[0].x = this.worldX + leanShiftX;
    this.scarfNodes[0].y = this.worldY - this.airHeight * 0.72 - 4;

    const t = performance.now() * 0.012 + this.colorIndex * 1.7;
    const segLen = 5.5;
    const speed = Math.hypot(this.vx, this.vy);
    const windStrength = 120 + speed * 0.65;

    for (let i = 1; i < this.scarfNodes.length; i++) {
      const prev = this.scarfNodes[i - 1];
      const curr = this.scarfNodes[i];

      const flutter = Math.sin(t + i * 0.85) * (18 + this.speedRatio * 45);
      curr.x += (-this.vx * 0.25 + flutter) * dt;
      curr.y += (-Math.max(90, this.vy) * 0.25 - windStrength * 0.12) * dt;

      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      curr.x = prev.x + (dx / dist) * segLen;
      curr.y = prev.y + (dy / dist) * segLen;
    }
  }

  isOnScreen(cameraX, cameraY, viewWidth, viewHeight, margin = 16) {
    const sx = this.worldX - cameraX;
    const sy = this.worldY - cameraY;
    return sx >= -margin && sx <= viewWidth + margin && sy >= -margin && sy <= viewHeight + margin;
  }

  draw(ctx, cameraX, cameraY) {
    if (!this.isActiveOnMountain()) return;

    const sx = this.worldX - cameraX;
    const sy = this.worldY - cameraY;

    // Skip rendering full snowboarder if well outside viewport
    if (sx < -120 || sx > ctx.canvas.width + 120 || sy < -120 || sy > ctx.canvas.height + 120) {
      return;
    }

    const screenScarf = this.scarfNodes.map((n) => ({
      x: n.x - cameraX,
      y: n.y - cameraY,
    }));

    drawSnowboarder(ctx, {
      x: sx,
      y: sy,
      width: this.width,
      height: this.height,
      boardAngle: this.boardAngle,
      lean: this.lean,
      isTucking: this.isTucking,
      crashed: this.crashed,
      crashSpin: this.crashSpin,
      airHeight: this.airHeight,
      spinAngle: this.spinAngle,
      scarfNodes: screenScarf,
      palette: this.palette,
    });

    // Crisp floating name pill above the remote rider (lifts with jump height)
    this.drawNameTag(ctx, sx, sy - this.airHeight * 0.72 - 38);
  }

  drawNameTag(ctx, x, y) {
    const label = this.crashed ? `${this.name} ✕` : this.name;
    ctx.save();
    ctx.font = '700 11px "Rubik", system-ui, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const dotRadius = 4;
    const padX = 8;
    const pillW = padX * 2 + dotRadius * 2 + 5 + textWidth;
    const pillH = 20;
    const left = x - pillW / 2;
    const top = y - pillH / 2;

    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.beginPath();
    ctx.roundRect(left, top, pillW, pillH, 999);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Rider color dot
    ctx.fillStyle = this.palette.dot;
    ctx.beginPath();
    ctx.arc(left + padX + dotRadius, y, dotRadius, 0, Math.PI * 2);
    ctx.fill();

    // Rider name
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, left + padX + dotRadius * 2 + 5, y + 0.5);

    ctx.restore();
  }

  /**
   * Draws a clean colored dot indicator along the screen edge whenever this
   * remote player is off-screen so teammates always know where they are.
   */
  drawOffscreenIndicator(ctx, cameraX, cameraY, viewWidth, viewHeight, localWorldX, localWorldY) {
    if (!this.isActiveOnMountain()) return;

    const sx = this.worldX - cameraX;
    const sy = this.worldY - cameraY;

    // Only show when off-screen
    if (sx >= 8 && sx <= viewWidth - 8 && sy >= 8 && sy <= viewHeight - 8) {
      return;
    }

    const cx = viewWidth * 0.5;
    const cy = viewHeight * 0.5;
    const dx = sx - cx;
    const dy = sy - cy;
    const angle = Math.atan2(dy, dx);

    // Intersect ray from screen center with padded viewport border
    const edgePad = 20;
    const halfW = Math.max(40, cx - edgePad);
    const halfH = Math.max(40, cy - edgePad);

    const scaleX = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity;
    const scaleY = Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity;
    const t = Math.min(scaleX, scaleY);

    const ex = cx + dx * t;
    const ey = cy + dy * t;

    // Distance in meters from local rider
    const distPx = Math.hypot(this.worldX - localWorldX, this.worldY - localWorldY);
    const distMeters = Math.max(1, Math.round(distPx / 18));

    // Gently scale dot slightly larger when teammate is nearby
    const proximityFactor = Math.max(0, 1 - distMeters / 160);
    const dotRadius = 7.5 + proximityFactor * 2.5;

    ctx.save();

    // Subtle soft glow behind indicator
    ctx.fillStyle = this.palette.dot;
    ctx.globalAlpha = this.crashed ? 0.18 : 0.28;
    ctx.beginPath();
    ctx.arc(ex, ey, dotRadius + 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Tiny directional arrow tip pointing outward toward the off-screen player
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(angle);
    ctx.fillStyle = this.palette.dot;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(dotRadius + 7.5, 0);
    ctx.lineTo(dotRadius + 1, -4.5);
    ctx.lineTo(dotRadius + 1, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Main colored edge dot with crisp white rim & shadow
    ctx.shadowColor = "rgba(15, 23, 42, 0.28)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = this.crashed ? "#64748b" : this.palette.dot;
    ctx.beginPath();
    ctx.arc(ex, ey, dotRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // If crashed off-screen, draw a crisp little X inside the dot
    if (this.crashed) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ex - 3, ey - 3);
      ctx.lineTo(ex + 3, ey + 3);
      ctx.moveTo(ex + 3, ey - 3);
      ctx.lineTo(ex - 3, ey + 3);
      ctx.stroke();
    }

    // Compact distance pill tucked slightly inward from the edge dot
    const inwardX = ex - Math.cos(angle) * (dotRadius + 17);
    const inwardY = ey - Math.sin(angle) * (dotRadius + 16);
    const clampedLabelX = Math.max(28, Math.min(viewWidth - 28, inwardX));
    const clampedLabelY = Math.max(16, Math.min(viewHeight - 16, inwardY));

    const distText = `${distMeters}m`;
    ctx.font = '700 10px "Rubik", system-ui, sans-serif';
    const textW = ctx.measureText(distText).width;
    const pillW = textW + 10;
    const pillH = 16;

    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.beginPath();
    ctx.roundRect(clampedLabelX - pillW / 2, clampedLabelY - pillH / 2, pillW, pillH, 999);
    ctx.fill();

    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(distText, clampedLabelX, clampedLabelY + 0.5);

    ctx.restore();
  }
}
