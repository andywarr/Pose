// Deterministic spatial hash for infinite, pop-free alpine terrain details
function hash2D(ix, iy) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export class Terrain {
  constructor(canvasWidth, canvasHeight) {
    this.width = canvasWidth;
    this.height = canvasHeight;

    // World-space top-left corner of the viewport camera
    this.worldX = -canvasWidth * 0.5;
    this.worldY = -Math.max(130, Math.min(canvasHeight * 0.27, 230));

    // Persistent snowboard carve track segments in world space per rider
    this.riderTracks = new Map();
    this.maxTracksPerRider = 220;

    // Ambient falling snowflakes (viewport space with parallax depth)
    this.snowflakes = [];
    this.initSnowflakes();

    // High-speed wind streaks
    this.windStreaks = [];
  }

  initSnowflakes() {
    const count = Math.min(85, Math.max(40, Math.floor((this.width * this.height) / 18000)));
    this.snowflakes = [];
    for (let i = 0; i < count; i++) {
      this.snowflakes.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        r: 1 + Math.random() * 2.2,
        depth: 0.4 + Math.random() * 0.9,
        driftPhase: Math.random() * Math.PI * 2,
        opacity: 0.35 + Math.random() * 0.5,
      });
    }
  }

  handleResize(width, height) {
    this.width = width;
    this.height = height;
    this.initSnowflakes();
  }

  reset(cameraX = -this.width * 0.5, cameraY = -Math.max(130, Math.min(this.height * 0.27, 230))) {
    this.worldX = cameraX;
    this.worldY = cameraY;
    this.riderTracks.clear();
    this.windStreaks = [];
  }

  setCamera(cameraX, cameraY) {
    this.worldX = cameraX;
    this.worldY = cameraY;
  }

  breakRiderTrack(riderId) {
    const record = this.riderTracks.get(riderId);
    if (record) {
      record.breakNext = true;
    }
  }

  recordTrackPoint(riderId, worldX, worldY, boardAngle, edgeIntensity, lean, speedRatio) {
    let record = this.riderTracks.get(riderId);
    if (!record) {
      record = {
        points: [],
        lastX: worldX,
        lastY: worldY,
        breakNext: false,
      };
      this.riderTracks.set(riderId, record);
      return;
    }

    const dx = worldX - record.lastX;
    const dy = worldY - record.lastY;
    const dist = Math.hypot(dx, dy);

    // If a rider jumped or respawned far away, start a fresh continuous ribbon without connecting across air
    if (record.breakNext || dist > 140) {
      record.breakNext = false;
      record.lastX = worldX;
      record.lastY = worldY;
      record.points.push({
        x: worldX,
        y: worldY,
        angle: boardAngle,
        edge: edgeIntensity,
        lean,
        speedRatio,
        break: true,
      });
      if (record.points.length > this.maxTracksPerRider) {
        record.points.shift();
      }
      return;
    }

    if (dist >= 4) {
      record.points.push({
        x: worldX,
        y: worldY,
        angle: boardAngle,
        edge: edgeIntensity,
        lean,
        speedRatio,
        break: false,
      });
      if (record.points.length > this.maxTracksPerRider) {
        record.points.shift();
      }
      record.lastX = worldX;
      record.lastY = worldY;
    }
  }

  removeRiderTracks(riderId) {
    this.riderTracks.delete(riderId);
  }

  update(cameraX, cameraY, moveX, moveY, player, dt) {
    this.worldX = cameraX;
    this.worldY = cameraY;

    // Record local rider carved track point only while on the snow (pause cleanly while airborne)
    if (player.isAirborne || (player.airHeight || 0) > 3) {
      this.breakRiderTrack("local");
    } else {
      const edgeIntensity = Math.min(
        1,
        Math.abs(player.carveIntensity) + Math.abs(player.slipAngle) * 1.6
      );
      this.recordTrackPoint(
        "local",
        player.worldX,
        player.worldY,
        player.boardAngle,
        edgeIntensity,
        player.lean,
        player.speedRatio
      );
    }

    // Update ambient snowflakes with parallax response to movement
    const t = performance.now() * 0.001;
    for (const flake of this.snowflakes) {
      flake.x += (Math.sin(t * 1.4 + flake.driftPhase) * 18 - moveX * 0.35 * flake.depth) * dt;
      flake.y += (32 * flake.depth - moveY * 0.45 * flake.depth) * dt;

      if (flake.x < -10) flake.x += this.width + 20;
      if (flake.x > this.width + 10) flake.x -= this.width + 20;
      if (flake.y < -10) flake.y += this.height + 20;
      if (flake.y > this.height + 10) flake.y -= this.height + 20;
    }

    // Update high-speed wind streaks
    const speedRatio = player.speedRatio;
    if (speedRatio > 0.58 && Math.random() < (speedRatio - 0.52) * 1.4) {
      const edgeSide = Math.random() < 0.5 ? Math.random() * 0.24 : 0.76 + Math.random() * 0.24;
      this.windStreaks.push({
        x: edgeSide * this.width,
        y: this.height + 40,
        length: 45 + speedRatio * 95 + Math.random() * 45,
        alpha: 0.14 + (speedRatio - 0.58) * 0.35,
        speed: 1.5 + Math.random() * 0.6,
      });
    }

    for (let i = this.windStreaks.length - 1; i >= 0; i--) {
      const s = this.windStreaks[i];
      s.y -= moveY * s.speed + 240 * dt;
      s.x -= moveX * 0.7;
      s.alpha -= dt * 0.45;
      if (s.y + s.length < -20 || s.alpha <= 0) {
        this.windStreaks.splice(i, 1);
      }
    }
  }

  drawGround(ctx) {
    // 1. Base sunlit alpine snow gradient (crisp cool sunlight from upper-left)
    const bgGrad = ctx.createLinearGradient(0, 0, this.width * 0.35, this.height);
    bgGrad.addColorStop(0, "#f5fbff");
    bgGrad.addColorStop(0.55, "#eaf4fc");
    bgGrad.addColorStop(1, "#dfeef9");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Subtle undulating mountain elevation contour bands
    this.drawElevationContours(ctx);

    // 3. Deterministic world-space snow terrain features (drifts, icy patches, moguls, piste markers, glints)
    this.drawTerrainFeatures(ctx);

    // 4. Persistent carved snowboard tracks (local + remote riders)
    this.drawTracks(ctx);
  }

  drawElevationContours(ctx) {
    const bandSpacing = 220;
    const startWorldY = Math.floor(this.worldY / bandSpacing) * bandSpacing - bandSpacing;
    const endWorldY = this.worldY + this.height + bandSpacing * 2;

    ctx.save();
    for (let wy = startWorldY; wy <= endWorldY; wy += bandSpacing) {
      const baseScreenY = wy - this.worldY;
      const bandIndex = Math.round(wy / bandSpacing);

      const getWaveY = (sx) => {
        const wx = sx + this.worldX;
        return (
          baseScreenY +
          Math.sin(wx * 0.0028 + bandIndex * 0.9) * 34 +
          Math.cos(wx * 0.0062 - bandIndex * 1.4) * 16
        );
      };

      const bandHeight = 105;
      ctx.beginPath();
      const step = 90;
      for (let sx = -step; sx <= this.width + step; sx += step) {
        const py = getWaveY(sx);
        if (sx === -step) ctx.moveTo(sx, py);
        else ctx.lineTo(sx, py);
      }

      // Smoothly follow the wave along the lower edge too so no horizontal seam appears
      for (let sx = this.width + step; sx >= -step; sx -= step) {
        ctx.lineTo(sx, getWaveY(sx) + bandHeight);
      }
      ctx.closePath();

      const bandGrad = ctx.createLinearGradient(0, baseScreenY - 45, 0, baseScreenY + bandHeight + 45);
      if (bandIndex % 2 === 0) {
        bandGrad.addColorStop(0, "rgba(176, 208, 235, 0.2)");
        bandGrad.addColorStop(0.55, "rgba(186, 214, 238, 0.09)");
        bandGrad.addColorStop(1, "rgba(186, 214, 238, 0)");
      } else {
        bandGrad.addColorStop(0, "rgba(255, 255, 255, 0.34)");
        bandGrad.addColorStop(0.6, "rgba(255, 255, 255, 0.14)");
        bandGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = bandGrad;
      ctx.fill();

      // Subtle crisp contour ridge highlight line
      ctx.beginPath();
      for (let sx = -step; sx <= this.width + step; sx += step) {
        const py = getWaveY(sx);
        if (sx === -step) ctx.moveTo(sx, py);
        else ctx.lineTo(sx, py);
      }
      ctx.strokeStyle = "rgba(162, 198, 228, 0.24)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawTerrainFeatures(ctx) {
    const cellSize = 180;
    const minCellX = Math.floor((this.worldX - cellSize) / cellSize);
    const maxCellX = Math.floor((this.worldX + this.width + cellSize) / cellSize);
    const minCellY = Math.floor((this.worldY - cellSize) / cellSize);
    const maxCellY = Math.floor((this.worldY + this.height + cellSize) / cellSize);

    ctx.save();
    for (let cy = minCellY; cy <= maxCellY; cy++) {
      for (let cx = minCellX; cx <= maxCellX; cx++) {
        const r1 = hash2D(cx, cy);
        const r2 = hash2D(cx + 137, cy - 293);
        const r3 = hash2D(cx - 541, cy + 89);

        const sx = cx * cellSize + r1 * cellSize - this.worldX;
        const sy = cy * cellSize + r2 * cellSize - this.worldY;

        if (r3 < 0.28) {
          // Wind-swept snow drift / groomed ripple
          const w = 36 + r1 * 56;
          const h = 10 + r2 * 14;
          const rot = -0.25 + (r1 - 0.5) * 0.35;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(rot);
          ctx.fillStyle = "rgba(173, 205, 232, 0.22)";
          ctx.beginPath();
          ctx.ellipse(2, 3, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
          ctx.beginPath();
          ctx.ellipse(0, 0, w * 0.46, h * 0.42, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (r3 < 0.42) {
          // Soft shaded snow mogul mound
          const rx = 20 + r1 * 22;
          const ry = 10 + r2 * 10;
          ctx.fillStyle = "rgba(164, 198, 228, 0.28)";
          ctx.beginPath();
          ctx.ellipse(sx + 5, sy + 5, rx, ry, 0.15, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
          ctx.beginPath();
          ctx.ellipse(sx, sy, rx * 0.85, ry * 0.78, 0.15, 0, Math.PI * 2);
          ctx.fill();
        } else if (r3 < 0.52) {
          // Subtle icy blue alpine glaze patch
          const rx = 28 + r1 * 34;
          const ry = 16 + r2 * 22;
          ctx.fillStyle = "rgba(182, 224, 248, 0.26)";
          ctx.beginPath();
          ctx.ellipse(sx, sy, rx, ry, r1 * Math.PI, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(sx - rx * 0.35, sy - ry * 0.15);
          ctx.lineTo(sx + rx * 0.25, sy + ry * 0.25);
          ctx.stroke();
        } else if (r3 < 0.72) {
          // Crisp sunlit snow sparkle glint
          const glint = 0.45 + 0.55 * Math.sin(performance.now() * 0.004 + r1 * 20);
          ctx.fillStyle = `rgba(255, 255, 255, ${(0.45 + glint * 0.45).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.5 + glint * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Shared world-space trail marker poles anchored around worldX = 0
    const laneHalfWidth = 440;
    const poleSpacing = 480;
    const minPoleY = Math.floor((this.worldY - 120) / poleSpacing) * poleSpacing;
    const maxPoleY = this.worldY + this.height + 160;

    for (let wy = minPoleY; wy <= maxPoleY; wy += poleSpacing) {
      const sy = wy - this.worldY;
      const meander = Math.sin(wy * 0.00055) * 280;
      const leftX = meander - laneHalfWidth - this.worldX;
      const rightX = meander + laneHalfWidth - this.worldX;
      const isAlt = Math.abs(Math.round(wy / poleSpacing)) % 2 === 0;

      if (leftX > -40 && leftX < this.width + 40) {
        this.drawPisteMarker(ctx, leftX, sy, isAlt ? "#e74c3c" : "#2563eb");
      }
      if (rightX > -40 && rightX < this.width + 40) {
        this.drawPisteMarker(ctx, rightX, sy, isAlt ? "#e74c3c" : "#2563eb");
      }
    }

    ctx.restore();
  }

  drawPisteMarker(ctx, x, y, color) {
    ctx.save();
    ctx.translate(x, y);
    // Elongated ground shadow
    ctx.fillStyle = "rgba(115, 152, 188, 0.28)";
    ctx.beginPath();
    ctx.ellipse(10, 4, 14, 4, 0.2, 0, Math.PI * 2);
    ctx.fill();
    // Snow mound at base
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(0, 1, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Slalom pole
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -28);
    ctx.stroke();
    // Small pennant flag
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(11, -23);
    ctx.lineTo(0, -18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawTracks(ctx) {
    if (this.riderTracks.size === 0) return;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (const record of this.riderTracks.values()) {
      const tracks = record.points;
      if (tracks.length < 2) continue;

      for (let i = 1; i < tracks.length; i++) {
        const prev = tracks[i - 1];
        const curr = tracks[i];
        if (curr.break) continue;

        const x1 = prev.x - this.worldX;
        const y1 = prev.y - this.worldY;
        const x2 = curr.x - this.worldX;
        const y2 = curr.y - this.worldY;

        // Skip huge gaps or offscreen segments
        if (
          Math.hypot(x2 - x1, y2 - y1) > 95 ||
          (y1 < -80 && y2 < -80) ||
          (y1 > this.height + 80 && y2 > this.height + 80) ||
          (x1 < -80 && x2 < -80) ||
          (x1 > this.width + 80 && x2 > this.width + 80)
        ) {
          continue;
        }

        const ageFactor = i / tracks.length; // 0 (oldest) -> 1 (newest)
        const fade = Math.min(1, ageFactor * 1.35);
        const trackWidth = 10 + curr.edge * 9;

        // Shaded snow trench groove
        ctx.strokeStyle = `rgba(150, 186, 218, ${(0.18 + curr.edge * 0.24) * fade})`;
        ctx.lineWidth = trackWidth;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Inner bright compressed snow core
        ctx.strokeStyle = `rgba(226, 241, 252, ${0.42 * fade})`;
        ctx.lineWidth = trackWidth * 0.48;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Raised sunlit snow berm along the outside of a hard carve
        if (curr.edge > 0.22) {
          const perpX = Math.cos(curr.angle) * (trackWidth * 0.52) * Math.sign(curr.lean || 1);
          const perpY = Math.sin(curr.angle) * (trackWidth * 0.52) * Math.sign(curr.lean || 1);
          ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 * curr.edge * fade})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(x1 + perpX, y1 + perpY);
          ctx.lineTo(x2 + perpX, y2 + perpY);
          ctx.stroke();
        }
      }
    }

    ctx.restore();
  }

  drawAtmosphere(ctx, speedRatio) {
    ctx.save();

    // High-speed wind lines near viewport edges
    if (this.windStreaks.length > 0) {
      ctx.lineCap = "round";
      for (const s of this.windStreaks) {
        const grad = ctx.createLinearGradient(s.x, s.y, s.x, s.y + s.length);
        grad.addColorStop(0, `rgba(255, 255, 255, 0)`);
        grad.addColorStop(0.5, `rgba(255, 255, 255, ${s.alpha.toFixed(2)})`);
        grad.addColorStop(1, `rgba(210, 236, 255, 0)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x, s.y + s.length);
        ctx.stroke();
      }
    }

    // Ambient falling snowflakes
    for (const flake of this.snowflakes) {
      ctx.fillStyle = `rgba(255, 255, 255, ${flake.opacity.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle crisp alpine vignette (intensifies gently at high speed)
    const vignetteAlpha = 0.08 + speedRatio * 0.1;
    const radGrad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.45,
      Math.min(this.width, this.height) * 0.35,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.78
    );
    radGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    radGrad.addColorStop(1, `rgba(148, 189, 224, ${vignetteAlpha.toFixed(3)})`);
    ctx.fillStyle = radGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.restore();
  }
}
