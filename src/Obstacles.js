function createBoulderPolygon(radius, seedOffset = 0) {
  const vertices = [];
  const count = 7 + Math.floor(Math.random() * 3);
  for (let i = 0; i < count; i++) {
    const baseAngle = (i / count) * Math.PI * 2 + seedOffset;
    const jitterAngle = baseAngle + (Math.random() - 0.5) * 0.25;
    const r = radius * (0.78 + Math.random() * 0.32);
    // Slightly flatten boulders vertically for natural alpine perspective
    vertices.push({
      x: Math.cos(jitterAngle) * r * 1.12,
      y: Math.sin(jitterAngle) * r * 0.82,
    });
  }
  return vertices;
}

class Obstacle {
  constructor(x, y, type) {
    this.x = x;
    this.y = y; // Ground contact Y (used for depth sorting & collision)
    this.type = type;
    this.nearMissAwarded = false;
    this.swayPhase = Math.random() * Math.PI * 2;
    this.snowAmount = 0.55 + Math.random() * 0.45;

    if (type === "pine") {
      this.scale = 0.82 + Math.random() * 0.52;
      this.height = 76 * this.scale;
      this.width = 48 * this.scale;
      this.tiers = 4;
      this.hitRadius = 11 * this.scale;
      this.foliageHue = Math.random() < 0.5 ? "pine" : "spruce";
    } else if (type === "fir") {
      this.scale = 0.85 + Math.random() * 0.48;
      this.height = 66 * this.scale;
      this.width = 56 * this.scale;
      this.tiers = 3;
      this.hitRadius = 13 * this.scale;
      this.foliageHue = "fir";
    } else if (type === "boulder") {
      this.radius = 18 + Math.random() * 17;
      this.hitRadius = this.radius * 0.82;
      this.vertices = createBoulderPolygon(this.radius);
      this.crackAngle = (Math.random() - 0.5) * 1.2;
      this.tone = Math.random() < 0.5 ? "granite" : "slate";
    } else if (type === "rockCluster") {
      this.radius = 20 + Math.random() * 13;
      this.hitRadius = this.radius * 0.92;
      this.vertices = createBoulderPolygon(this.radius);
      this.companionOffset = {
        x: (Math.random() < 0.5 ? -1 : 1) * (this.radius * 0.85),
        y: (Math.random() - 0.3) * (this.radius * 0.45),
      };
      this.companionRadius = this.radius * (0.48 + Math.random() * 0.18);
      this.companionVertices = createBoulderPolygon(this.companionRadius, 0.7);
      this.tone = "granite";
    } else {
      // Snow-covered tree stump / log outcrop
      this.radius = 14 + Math.random() * 6;
      this.hitRadius = this.radius * 0.82;
      this.tilt = (Math.random() - 0.5) * 0.4;
    }
  }

  update(moveX, moveY) {
    this.x -= moveX;
    this.y -= moveY;
  }

  isOffScreen(canvasWidth, canvasHeight) {
    const topBuffer = 170;
    const bottomBuffer = 240;
    const sideBuffer = 340;
    return (
      this.y < -topBuffer ||
      this.y > canvasHeight + bottomBuffer ||
      this.x < -sideBuffer ||
      this.x > canvasWidth + sideBuffer
    );
  }

  drawShadow(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.fillStyle = "rgba(104, 144, 180, 0.25)";

    if (this.type === "pine" || this.type === "fir") {
      // Soft elongated alpine pine shadow toward bottom-right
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

  draw(ctx) {
    if (this.type === "pine" || this.type === "fir") {
      this.drawTree(ctx);
    } else if (this.type === "boulder") {
      this.drawBoulder(ctx, this.x, this.y, this.radius, this.vertices, true);
    } else if (this.type === "rockCluster") {
      // Draw rear/companion rock then main boulder
      this.drawBoulder(
        ctx,
        this.x + this.companionOffset.x,
        this.y + this.companionOffset.y,
        this.companionRadius,
        this.companionVertices,
        false
      );
      this.drawBoulder(ctx, this.x, this.y, this.radius, this.vertices, true);
    } else {
      this.drawStump(ctx);
    }
  }

  drawTree(ctx) {
    const t = performance.now() * 0.0014;
    const sway = Math.sin(t + this.swayPhase) * 1.4 * this.scale;

    ctx.save();
    ctx.translate(this.x, this.y);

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

    // Draw layered foliage tiers from bottom to top
    const tiers = this.tiers;
    const baseTopY = -trunkH * 0.7;

    for (let i = 0; i < tiers; i++) {
      const progress = i / (tiers - 1); // 0 bottom -> 1 top
      const tierY = baseTopY - i * (this.height * 0.22);
      const tierH = this.height * (0.42 - progress * 0.1);
      const halfW = this.width * (0.54 - progress * 0.25);
      const tierSway = sway * (0.25 + progress * 0.75);

      // Main bough silhouette with gentle scalloped bottom edge
      ctx.beginPath();
      ctx.moveTo(tierSway, tierY - tierH);
      ctx.quadraticCurveTo(
        tierSway + halfW * 0.45,
        tierY - tierH * 0.35,
        tierSway + halfW,
        tierY
      );
      // Scalloped lower bough edge
      ctx.quadraticCurveTo(tierSway + halfW * 0.5, tierY + 5 * this.scale, tierSway, tierY + 2 * this.scale);
      ctx.quadraticCurveTo(tierSway - halfW * 0.5, tierY + 5 * this.scale, tierSway - halfW, tierY);
      ctx.quadraticCurveTo(
        tierSway - halfW * 0.45,
        tierY - tierH * 0.35,
        tierSway,
        tierY - tierH
      );
      ctx.closePath();

      // Sunlit left -> shaded right gradient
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
      // Soft snow drift packed around boulder base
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

    // Main rock body with directional alpine lighting
    traceRock(1, 0, -radius * 0.16);
    const rockGrad = ctx.createLinearGradient(-radius, -radius, radius, radius * 0.8);
    rockGrad.addColorStop(0, baseLit);
    rockGrad.addColorStop(0.5, baseMid);
    rockGrad.addColorStop(1, baseDark);
    ctx.fillStyle = rockGrad;
    ctx.fill();

    // Faceted rock planes clipped inside silhouette
    ctx.save();
    traceRock(1, 0, -radius * 0.16);
    ctx.clip();

    // Shaded lower-right angular facet
    ctx.fillStyle = "rgba(15, 23, 42, 0.32)";
    ctx.beginPath();
    ctx.moveTo(-radius * 0.2, radius * 0.15);
    ctx.lineTo(radius * 0.55, -radius * 0.45);
    ctx.lineTo(radius * 1.4, radius * 0.9);
    ctx.lineTo(-radius * 0.8, radius * 1.1);
    ctx.closePath();
    ctx.fill();

    // Sunlit upper-left ridge facet
    ctx.fillStyle = "rgba(226, 232, 240, 0.25)";
    ctx.beginPath();
    ctx.moveTo(-radius * 1.2, -radius * 0.4);
    ctx.lineTo(radius * 0.25, -radius * 1.1);
    ctx.lineTo(radius * 0.3, -radius * 0.15);
    ctx.lineTo(-radius * 0.65, radius * 0.08);
    ctx.closePath();
    ctx.fill();

    // Natural rock fissure crack line
    ctx.strokeStyle = "rgba(15, 23, 42, 0.35)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.25, -radius * 0.05);
    ctx.lineTo(radius * 0.12, radius * 0.14);
    ctx.lineTo(radius * 0.42, radius * 0.02);
    ctx.stroke();

    // Perched snow cap on upper-left surface of the boulder
    const snowCapGrad = ctx.createLinearGradient(0, -radius, 0, 0);
    snowCapGrad.addColorStop(0, "#ffffff");
    snowCapGrad.addColorStop(1, "#dbeeff");
    ctx.fillStyle = snowCapGrad;
    ctx.beginPath();
    ctx.ellipse(-radius * 0.16, -radius * 0.62, radius * 0.82, radius * 0.45, -0.18, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Crisp subtle rock rim
    traceRock(1, 0, -radius * 0.16);
    ctx.strokeStyle = "rgba(30, 41, 59, 0.45)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  drawStump(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.tilt);

    const r = this.radius;
    // Snow collar
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.beginPath();
    ctx.ellipse(0, 4, r * 1.15, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stump bark cylinder
    ctx.fillStyle = "#5c3d2e";
    ctx.beginPath();
    ctx.roundRect(-r * 0.78, -r * 0.6, r * 1.56, r * 0.85, 4);
    ctx.fill();

    // Cut wood top with rings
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

    // Little snow tuft on left edge of stump
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(-r * 0.3, -r * 0.64, r * 0.42, r * 0.2, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

export class ObstacleManager {
  constructor(canvasWidth, canvasHeight) {
    this.obstacles = [];
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
    this.spawnDistAccum = 0;
    this.lateralAccumLeft = 0;
    this.lateralAccumRight = 0;

    // Seed an inviting initial alpine run ahead of the rider
    this.seedInitialObstacles();
  }

  seedInitialObstacles() {
    this.obstacles = [];
    const centerX = this.canvasWidth * 0.5;
    // Keep a wide, clear starting chute directly ahead of the rider
    const safeCorridorHalfWidth = Math.max(155, this.canvasWidth * 0.17);
    const safeStartY = Math.max(390, this.canvasHeight * 0.54);
    const count = Math.max(
      5,
      Math.min(12, Math.floor((this.canvasWidth * (this.canvasHeight - safeStartY)) / 82000))
    );

    let attempts = 0;
    while (this.obstacles.length < count && attempts < count * 8) {
      attempts++;
      const x = -120 + Math.random() * (this.canvasWidth + 240);
      const y = safeStartY + Math.random() * (this.canvasHeight - safeStartY + 120);

      // Never place initial obstacles directly in the rider's starting lane
      if (Math.abs(x - centerX) < safeCorridorHalfWidth) {
        continue;
      }

      this.tryAddObstacle(x, y, 135);
    }
  }

  pickObstacleType() {
    const r = Math.random();
    if (r < 0.42) return "pine";
    if (r < 0.62) return "fir";
    if (r < 0.82) return "boulder";
    if (r < 0.93) return "rockCluster";
    return "stump";
  }

  tryAddObstacle(x, y, minSpacing = 96) {
    for (const existing of this.obstacles) {
      const dist = Math.hypot(existing.x - x, existing.y - y);
      if (dist < minSpacing) {
        return false;
      }
    }
    this.obstacles.push(new Obstacle(x, y, this.pickObstacleType()));
    return true;
  }

  spawn(distanceTraveled, moveX, moveY) {
    // Gentle warm-up over the opening ~1800px so the run opens cleanly before ramping up
    const warmup = Math.min(1, distanceTraveled / 1800);
    const difficulty = Math.min(1, distanceTraveled / 28000);
    const widthScale = Math.max(0.75, this.canvasWidth / 1200);
    const baseInterval = 155 - warmup * 58 - difficulty * 46;
    const spawnInterval = Math.max(46, baseInterval) / widthScale;

    this.spawnDistAccum += Math.max(0, moveY);

    const centerX = this.canvasWidth * 0.5;
    const openingCorridorHalfWidth = distanceTraveled < 500 ? 115 : 0;

    let safetyCap = 0;
    while (this.spawnDistAccum >= spawnInterval && safetyCap < 6) {
      this.spawnDistAccum -= spawnInterval;
      safetyCap++;

      // Spawn across extended width so sharp carves always reveal rich terrain
      let x = -220 + Math.random() * (this.canvasWidth + 440);
      if (openingCorridorHalfWidth > 0 && Math.abs(x - centerX) < openingCorridorHalfWidth) {
        x += (x < centerX ? -1 : 1) * openingCorridorHalfWidth;
      }
      const y = this.canvasHeight + 90 + Math.random() * 80;
      const minSpacing = 132 - warmup * 16 - difficulty * 26;
      this.tryAddObstacle(x, y, minSpacing);
    }

    // Side-edge replenishment when carving sharply left or right
    const sideInterval = 125 - difficulty * 35;
    if (moveX > 0) {
      this.lateralAccumRight += moveX;
      while (this.lateralAccumRight >= sideInterval) {
        this.lateralAccumRight -= sideInterval;
        const x = this.canvasWidth + 110 + Math.random() * 140;
        const y = this.canvasHeight * 0.25 + Math.random() * (this.canvasHeight * 0.85);
        this.tryAddObstacle(x, y, 100);
      }
    } else if (moveX < 0) {
      this.lateralAccumLeft += -moveX;
      while (this.lateralAccumLeft >= sideInterval) {
        this.lateralAccumLeft -= sideInterval;
        const x = -110 - Math.random() * 140;
        const y = this.canvasHeight * 0.25 + Math.random() * (this.canvasHeight * 0.85);
        this.tryAddObstacle(x, y, 100);
      }
    }
  }

  update(moveX, moveY) {
    for (const obs of this.obstacles) {
      obs.update(moveX, moveY);
    }
    this.obstacles = this.obstacles.filter(
      (obs) => !obs.isOffScreen(this.canvasWidth, this.canvasHeight)
    );
  }

  drawShadows(ctx) {
    for (const obs of this.obstacles) {
      obs.drawShadow(ctx);
    }
  }

  drawDepthSorted(ctx, player) {
    // Combine obstacles and player for crisp 2.5D depth sorting by ground Y
    const sorted = this.obstacles.slice().sort((a, b) => a.y - b.y);
    let playerDrawn = false;

    for (const obs of sorted) {
      if (!playerDrawn && player.y <= obs.y) {
        player.draw(ctx);
        playerDrawn = true;
      }
      obs.draw(ctx);
    }

    if (!playerDrawn) {
      player.draw(ctx);
    }
  }

  checkCollisions(player) {
    const nearMisses = [];

    for (const obs of this.obstacles) {
      const dx = player.x - obs.x;
      const dy = player.y - obs.y;
      const dist = Math.hypot(dx, dy);
      const hitDist = player.collisionRadius + obs.hitRadius;

      if (dist < hitDist) {
        return { collided: true, obstacle: obs, nearMisses };
      }

      // Award "Close Call!" when tightly carving past an obstacle just as it passes the rider
      const nearMissDist = hitDist + 34;
      if (!obs.nearMissAwarded && dist < nearMissDist && obs.y < player.y + 8) {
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
