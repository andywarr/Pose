// Deterministic cell PRNG (Mulberry32) so every player sharing a room seed
// sees the exact same trees, boulders, rock clusters, and stumps at identical world coordinates.
function createCellRng(seed, cx, cy) {
  let state = (seed ^ Math.imul(cx, 374761393) ^ Math.imul(cy, 668265263)) >>> 0;
  state = Math.imul(state ^ (state >>> 15), 2246822519) >>> 0;
  state = Math.imul(state ^ (state >>> 13), 3266489917) >>> 0;
  state = (state ^ (state >>> 16)) >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createBoulderPolygon(radius, rng, seedOffset = 0) {
  const vertices = [];
  const count = 7 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    const baseAngle = (i / count) * Math.PI * 2 + seedOffset;
    const jitterAngle = baseAngle + (rng() - 0.5) * 0.25;
    const r = radius * (0.78 + rng() * 0.32);
    // Slightly flatten boulders vertically for natural alpine perspective
    vertices.push({
      x: Math.cos(jitterAngle) * r * 1.12,
      y: Math.sin(jitterAngle) * r * 0.82,
    });
  }
  return vertices;
}

class Obstacle {
  constructor(worldX, worldY, type, rng) {
    this.worldX = worldX;
    this.worldY = worldY; // Ground contact world Y (used for depth sorting & collision)
    this.type = type;
    this.nearMissAwarded = false;
    this.swayPhase = rng() * Math.PI * 2;
    this.snowAmount = 0.55 + rng() * 0.45;

    if (type === "pine") {
      this.scale = 0.82 + rng() * 0.52;
      this.height = 76 * this.scale;
      this.width = 48 * this.scale;
      this.tiers = 4;
      this.hitRadius = 11 * this.scale;
      this.foliageHue = rng() < 0.5 ? "pine" : "spruce";
    } else if (type === "fir") {
      this.scale = 0.85 + rng() * 0.48;
      this.height = 66 * this.scale;
      this.width = 56 * this.scale;
      this.tiers = 3;
      this.hitRadius = 13 * this.scale;
      this.foliageHue = "fir";
    } else if (type === "boulder") {
      this.radius = 18 + rng() * 17;
      this.hitRadius = this.radius * 0.82;
      this.vertices = createBoulderPolygon(this.radius, rng);
      this.crackAngle = (rng() - 0.5) * 1.2;
      this.tone = rng() < 0.5 ? "granite" : "slate";
    } else if (type === "rockCluster") {
      this.radius = 20 + rng() * 13;
      this.hitRadius = this.radius * 0.92;
      this.vertices = createBoulderPolygon(this.radius, rng);
      this.companionOffset = {
        x: (rng() < 0.5 ? -1 : 1) * (this.radius * 0.85),
        y: (rng() - 0.3) * (this.radius * 0.45),
      };
      this.companionRadius = this.radius * (0.48 + rng() * 0.18);
      this.companionVertices = createBoulderPolygon(this.companionRadius, rng, 0.7);
      this.tone = "granite";
    } else {
      // Snow-covered tree stump / log outcrop
      this.radius = 14 + rng() * 6;
      this.hitRadius = this.radius * 0.82;
      this.tilt = (rng() - 0.5) * 0.4;
    }
  }

  drawShadow(ctx, cameraX, cameraY) {
    const sx = this.worldX - cameraX;
    const sy = this.worldY - cameraY;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = "rgba(104, 144, 180, 0.25)";

    if (this.type === "pine" || this.type === "fir") {
      ctx.beginPath();
      ctx.ellipse(
        this.width * 0.34,
        this.height * 0.08,
        this.width * 0.62,
        this.width * 0.24,
        0.28,
        0,
        Math.PI * 2
      );
      ctx.fill();
    } else if (this.type === "boulder" || this.type === "rockCluster") {
      ctx.beginPath();
      ctx.ellipse(
        this.radius * 0.38,
        this.radius * 0.22,
        this.radius * 1.18,
        this.radius * 0.62,
        0.18,
        0,
        Math.PI * 2
      );
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.ellipse(7, 4, this.radius * 1.15, this.radius * 0.55, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  draw(ctx, cameraX, cameraY) {
    const sx = this.worldX - cameraX;
    const sy = this.worldY - cameraY;

    if (this.type === "pine" || this.type === "fir") {
      this.drawTree(ctx, sx, sy);
    } else if (this.type === "boulder") {
      this.drawBoulder(ctx, sx, sy, this.radius, this.vertices, true);
    } else if (this.type === "rockCluster") {
      this.drawBoulder(
        ctx,
        sx + this.companionOffset.x,
        sy + this.companionOffset.y,
        this.companionRadius,
        this.companionVertices,
        false
      );
      this.drawBoulder(ctx, sx, sy, this.radius, this.vertices, true);
    } else {
      this.drawStump(ctx, sx, sy);
    }
  }

  drawTree(ctx, sx, sy) {
    const t = performance.now() * 0.0014;
    const sway = Math.sin(t + this.swayPhase) * 1.4 * this.scale;

    ctx.save();
    ctx.translate(sx, sy);

    // Base snow drift collar around trunk
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.beginPath();
    ctx.ellipse(0, 2, this.width * 0.28, this.width * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wooden trunk
    const trunkW = 8 * this.scale;
    const trunkH = 14 * this.scale;
    ctx.fillStyle = "#5c3d2e";
    ctx.beginPath();
    ctx.roundRect(-trunkW / 2, -trunkH + 2, trunkW, trunkH, 2);
    ctx.fill();
    // Lit bark edge on left
    ctx.fillStyle = "#7c5440";
    ctx.fillRect(-trunkW / 2, -trunkH + 2, trunkW * 0.38, trunkH - 1);

    // Foliage color palette based on tree variety
    const palettes = {
      pine: { dark: "#134e4a", mid: "#1b6b58", light: "#2c8a6e" },
      spruce: { dark: "#16433a", mid: "#1f5c4e", light: "#307a64" },
      fir: { dark: "#1c4a35", mid: "#276b48", light: "#3a8c5e" },
    };
    const pal = palettes[this.foliageHue] || palettes.pine;

    const tiers = this.tiers;
    const baseTopY = -trunkH * 0.7;

    for (let i = 0; i < tiers; i++) {
      const progress = i / (tiers - 1);
      const tierY = baseTopY - i * (this.height * 0.22);
      const tierH = this.height * (0.42 - progress * 0.1);
      const halfW = this.width * (0.54 - progress * 0.25);
      const tierSway = sway * (0.25 + progress * 0.75);

      ctx.beginPath();
      ctx.moveTo(tierSway, tierY - tierH);
      ctx.quadraticCurveTo(
        tierSway + halfW * 0.45,
        tierY - tierH * 0.35,
        tierSway + halfW,
        tierY
      );
      ctx.quadraticCurveTo(tierSway + halfW * 0.5, tierY + 5 * this.scale, tierSway, tierY + 2 * this.scale);
      ctx.quadraticCurveTo(tierSway - halfW * 0.5, tierY + 5 * this.scale, tierSway - halfW, tierY);
      ctx.quadraticCurveTo(
        tierSway - halfW * 0.45,
        tierY - tierH * 0.35,
        tierSway,
        tierY - tierH
      );
      ctx.closePath();

      const boughGrad = ctx.createLinearGradient(
        tierSway - halfW,
        tierY - tierH,
        tierSway + halfW,
        tierY
      );
      boughGrad.addColorStop(0, pal.light);
      boughGrad.addColorStop(0.52, pal.mid);
      boughGrad.addColorStop(1, pal.dark);
      ctx.fillStyle = boughGrad;
      ctx.fill();

      // Sunlit snow cap draped over the top & left side of each bough tier
      ctx.beginPath();
      ctx.moveTo(tierSway, tierY - tierH);
      ctx.quadraticCurveTo(
        tierSway + halfW * 0.35,
        tierY - tierH * 0.5,
        tierSway + halfW * 0.58 * this.snowAmount,
        tierY - tierH * 0.28
      );
      ctx.quadraticCurveTo(
        tierSway + halfW * 0.1,
        tierY - tierH * 0.14,
        tierSway - halfW * 0.18,
        tierY - tierH * 0.32
      );
      ctx.quadraticCurveTo(
        tierSway - halfW * 0.52,
        tierY - tierH * 0.1,
        tierSway - halfW * 0.82 * this.snowAmount,
        tierY - tierH * 0.22
      );
      ctx.quadraticCurveTo(
        tierSway - halfW * 0.42,
        tierY - tierH * 0.55,
        tierSway,
        tierY - tierH
      );
      ctx.closePath();

      const snowGrad = ctx.createLinearGradient(
        tierSway - halfW * 0.5,
        tierY - tierH,
        tierSway + halfW * 0.5,
        tierY - tierH * 0.2
      );
      snowGrad.addColorStop(0, "#ffffff");
      snowGrad.addColorStop(0.75, "#e8f4fc");
      snowGrad.addColorStop(1, "#cbe2f4");
      ctx.fillStyle = snowGrad;
      ctx.fill();
    }

    ctx.restore();
  }

  drawBoulder(ctx, x, y, radius, vertices, drawCollar) {
    ctx.save();
    ctx.translate(x, y);

    if (drawCollar) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath();
      ctx.ellipse(-2, radius * 0.36, radius * 1.05, radius * 0.42, -0.05, 0, Math.PI * 2);
      ctx.fill();
    }

    const traceRock = (scale = 1, ox = 0, oy = 0) => {
      ctx.beginPath();
      for (let i = 0; i < vertices.length; i++) {
        const vx = vertices[i].x * scale + ox;
        const vy = vertices[i].y * scale + oy;
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
    };

    const isSlate = this.tone === "slate";
    const baseDark = isSlate ? "#334155" : "#475569";
    const baseMid = isSlate ? "#526275" : "#64748b";
    const baseLit = isSlate ? "#7d8fa3" : "#94a3b8";

    traceRock(1, 0, -radius * 0.16);
    const rockGrad = ctx.createLinearGradient(-radius, -radius, radius, radius * 0.8);
    rockGrad.addColorStop(0, baseLit);
    rockGrad.addColorStop(0.5, baseMid);
    rockGrad.addColorStop(1, baseDark);
    ctx.fillStyle = rockGrad;
    ctx.fill();

    ctx.save();
    traceRock(1, 0, -radius * 0.16);
    ctx.clip();

    ctx.fillStyle = "rgba(15, 23, 42, 0.32)";
    ctx.beginPath();
    ctx.moveTo(-radius * 0.2, radius * 0.15);
    ctx.lineTo(radius * 0.55, -radius * 0.45);
    ctx.lineTo(radius * 1.4, radius * 0.9);
    ctx.lineTo(-radius * 0.8, radius * 1.1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(226, 232, 240, 0.25)";
    ctx.beginPath();
    ctx.moveTo(-radius * 1.2, -radius * 0.4);
    ctx.lineTo(radius * 0.25, -radius * 1.1);
    ctx.lineTo(radius * 0.3, -radius * 0.15);
    ctx.lineTo(-radius * 0.65, radius * 0.08);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(15, 23, 42, 0.35)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.25, -radius * 0.05);
    ctx.lineTo(radius * 0.12, radius * 0.14);
    ctx.lineTo(radius * 0.42, radius * 0.02);
    ctx.stroke();

    const snowCapGrad = ctx.createLinearGradient(0, -radius, 0, 0);
    snowCapGrad.addColorStop(0, "#ffffff");
    snowCapGrad.addColorStop(1, "#dbeeff");
    ctx.fillStyle = snowCapGrad;
    ctx.beginPath();
    ctx.ellipse(-radius * 0.16, -radius * 0.62, radius * 0.82, radius * 0.45, -0.18, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    traceRock(1, 0, -radius * 0.16);
    ctx.strokeStyle = "rgba(30, 41, 59, 0.45)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  drawStump(ctx, sx, sy) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(this.tilt);

    const r = this.radius;
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.beginPath();
    ctx.ellipse(0, 4, r * 1.15, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#5c3d2e";
    ctx.beginPath();
    ctx.roundRect(-r * 0.78, -r * 0.6, r * 1.56, r * 0.85, 4);
    ctx.fill();

    ctx.fillStyle = "#d6b08c";
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.55, r * 0.78, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#8d6346";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, -r * 0.55, r * 0.4, r * 0.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(-r * 0.3, -r * 0.64, r * 0.42, r * 0.2, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

const CELL_SIZE = 165;

export class ObstacleManager {
  constructor(canvasWidth, canvasHeight, seed = Math.floor(Math.random() * 1e9)) {
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
    this.seed = seed >>> 0;
    this.cellCache = new Map();
    this.obstacles = [];
  }

  setSeed(seed) {
    this.seed = (seed >>> 0) || 1337;
    this.cellCache.clear();
    this.obstacles = [];
  }

  pickObstacleType(r) {
    if (r < 0.42) return "pine";
    if (r < 0.62) return "fir";
    if (r < 0.82) return "boulder";
    if (r < 0.93) return "rockCluster";
    return "stump";
  }

  generateCellObstacle(cx, cy) {
    // Keep the summit above the starting line completely open
    if (cy < 1) return null;

    const rng = createCellRng(this.seed, cx, cy);
    const spawnRoll = rng();
    const jitterX = rng();
    const jitterY = rng();
    const typeRoll = rng();

    // Bounded jitter guarantees clean minimum spacing between adjacent cells
    const worldX = (cx + 0.22 + jitterX * 0.56) * CELL_SIZE;
    const worldY = (cy + 0.22 + jitterY * 0.56) * CELL_SIZE;

    // Wide, fair starting chute so solo & multiplayer squads drop in cleanly
    if (worldY < 420 && Math.abs(worldX) < 230) {
      return null;
    }
    if (worldY < 760 && Math.abs(worldX) < 125) {
      return null;
    }

    const warmup = Math.min(1, Math.max(0, worldY - 220) / 1800);
    const difficulty = Math.min(1, Math.max(0, worldY) / 28000);
    const spawnChance = 0.14 + warmup * 0.14 + difficulty * 0.18;

    if (spawnRoll > spawnChance) {
      return null;
    }

    const type = this.pickObstacleType(typeRoll);
    return new Obstacle(worldX, worldY, type, rng);
  }

  syncVisibleObstacles(cameraX, cameraY) {
    const padX = 280;
    const padTop = 200;
    const padBottom = 260;

    const minCx = Math.floor((cameraX - padX) / CELL_SIZE);
    const maxCx = Math.floor((cameraX + this.canvasWidth + padX) / CELL_SIZE);
    const minCy = Math.floor((cameraY - padTop) / CELL_SIZE);
    const maxCy = Math.floor((cameraY + this.canvasHeight + padBottom) / CELL_SIZE);

    const visible = [];
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = `${cx},${cy}`;
        let obs = this.cellCache.get(key);
        if (obs === undefined) {
          obs = this.generateCellObstacle(cx, cy);
          this.cellCache.set(key, obs);
        }
        if (obs !== null) {
          visible.push(obs);
        }
      }
    }

    // Periodically evict cells far outside the active viewport to keep memory flat
    if (this.cellCache.size > 420) {
      for (const key of this.cellCache.keys()) {
        const comma = key.indexOf(",");
        const cx = Number(key.slice(0, comma));
        const cy = Number(key.slice(comma + 1));
        if (cx < minCx - 2 || cx > maxCx + 2 || cy < minCy - 2 || cy > maxCy + 2) {
          this.cellCache.delete(key);
        }
      }
    }

    this.obstacles = visible;
  }

  drawShadows(ctx, cameraX, cameraY) {
    for (const obs of this.obstacles) {
      obs.drawShadow(ctx, cameraX, cameraY);
    }
  }

  /**
   * Depth-sorts all obstacles and all riders (local + visible remote riders)
   * by worldY for crisp 2.5D layering.
   */
  drawDepthSorted(ctx, cameraX, cameraY, riders) {
    const drawList = [];

    for (const obs of this.obstacles) {
      drawList.push({
        y: obs.worldY,
        kind: "obstacle",
        item: obs,
      });
    }

    for (const rider of riders) {
      drawList.push({
        y: rider.worldY,
        kind: "rider",
        item: rider,
      });
    }

    drawList.sort((a, b) => a.y - b.y);

    for (const entry of drawList) {
      if (entry.kind === "obstacle") {
        entry.item.draw(ctx, cameraX, cameraY);
      } else {
        entry.item.draw(ctx, cameraX, cameraY);
      }
    }
  }

  checkCollisions(player, invulnerable = false) {
    const nearMisses = [];

    for (const obs of this.obstacles) {
      const dx = player.worldX - obs.worldX;
      const dy = player.worldY - obs.worldY;
      const dist = Math.hypot(dx, dy);
      const hitDist = player.collisionRadius + obs.hitRadius;

      if (!invulnerable && dist < hitDist) {
        return { collided: true, obstacle: obs, nearMisses };
      }

      // Award "Close Call!" when tightly carving past an obstacle just as it passes the rider
      const nearMissDist = hitDist + 34;
      if (!invulnerable && !obs.nearMissAwarded && dist < nearMissDist && obs.worldY < player.worldY + 8) {
        obs.nearMissAwarded = true;
        nearMisses.push(obs);
      }
    }

    return { collided: false, obstacle: null, nearMisses };
  }

  handleResize(canvasWidth, canvasHeight) {
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
  }
}
