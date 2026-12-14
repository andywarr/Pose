import { getPlayerPalette } from "./PlayerStyles.js";

/**
 * Shared freeride snowboarder renderer used by both the local Player and RemotePlayers
 * so everyone on the mountain has identical articulated visuals with distinct team colors.
 */
export function drawSnowboarder(
  ctx,
  {
    x,
    y,
    width = 18,
    height = 54,
    boardAngle = 0,
    lean = 0,
    isTucking = false,
    crashed = false,
    crashSpin = 0,
    airHeight = 0,
    spinAngle = 0,
    landingBounceTimer = 0,
    scarfNodes = [],
    palette = getPlayerPalette(0),
    spawnShieldTimer = 0,
  }
) {
  const visualHeight = Math.max(0, airHeight || 0);
  const drawY = y - visualHeight * 0.72;
  const airScale = 1 + Math.min(0.45, visualHeight * 0.0032);
  const bounceSquash =
    landingBounceTimer > 0
      ? 1 - Math.sin((landingBounceTimer / 0.22) * Math.PI) * 0.12
      : 1;

  // Canvas rotation: positive boardAngle (+X right) rotates counter-clockwise (-boardAngle)
  // because nose is drawn pointing toward +Y (downhill)
  const renderAngle = -boardAngle + (spinAngle || 0) + (crashed ? crashSpin : 0);

  // 1. Directional ground shadow pinned on the snow at (x, y) — separates and softens as rider gains air!
  ctx.save();
  const shadowShiftX = 7 + lean * 3 + visualHeight * 0.26;
  const shadowShiftY = 9 + visualHeight * 0.2;
  const shadowScale = 1 + Math.min(0.35, visualHeight * 0.0022);
  const shadowAlpha = Math.max(0.08, 0.28 / (1 + visualHeight * 0.012));
  ctx.translate(x + shadowShiftX, y + shadowShiftY);
  ctx.rotate(renderAngle);
  ctx.fillStyle = `rgba(96, 134, 170, ${shadowAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, width * 0.62 * shadowScale, height * 0.52 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Draw trailing scarf behind rider when riding upright (lifted with rider in mid-air)
  if (!crashed && scarfNodes.length >= 2) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Scarf shadow on the snow below
    const scarfShadowOffsetX = 5 + visualHeight * 0.22;
    const scarfShadowOffsetY = 7 + visualHeight * 0.72;
    const scarfShadowAlpha = Math.max(0.06, 0.22 / (1 + visualHeight * 0.012));
    ctx.strokeStyle = `rgba(105, 145, 182, ${scarfShadowAlpha.toFixed(3)})`;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(scarfNodes[0].x + scarfShadowOffsetX, scarfNodes[0].y + scarfShadowOffsetY);
    for (let i = 1; i < scarfNodes.length; i++) {
      ctx.lineTo(scarfNodes[i].x + scarfShadowOffsetX, scarfNodes[i].y + scarfShadowOffsetY);
    }
    ctx.stroke();

    // Main vibrant scarf ribbon
    ctx.strokeStyle = palette.scarf;
    ctx.lineWidth = 5.5 * (1 + Math.min(0.2, visualHeight * 0.0014));
    ctx.beginPath();
    ctx.moveTo(scarfNodes[0].x, scarfNodes[0].y);
    for (let i = 1; i < scarfNodes.length; i++) {
      ctx.lineTo(scarfNodes[i].x, scarfNodes[i].y);
    }
    ctx.stroke();

    // Accent stripe along scarf
    ctx.strokeStyle = palette.scarfAccent;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(scarfNodes[0].x, scarfNodes[0].y);
    for (let i = 1; i < scarfNodes.length; i++) {
      ctx.lineTo(scarfNodes[i].x, scarfNodes[i].y);
    }
    ctx.stroke();

    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, drawY);
  ctx.scale(airScale * (2 - bounceSquash), airScale * bounceSquash);

  // Brief translucent shimmer while spawn protection is active (mid-run drop-in)
  if (spawnShieldTimer > 0) {
    const pulse = 0.65 + 0.35 * Math.sin(performance.now() * 0.02);
    ctx.save();
    ctx.strokeStyle = palette.dot;
    ctx.globalAlpha = 0.45 * pulse;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 0.72 + 0.28 * pulse;
  }

  // 2. Rotate into board frame (including mid-air spin)
  ctx.rotate(renderAngle);

  // Subtle edge-tilt foreshortening when carving hard
  const edgeTiltScale = 1 - Math.abs(lean) * 0.16;

  // 3. Draw detailed freeride snowboard
  drawSnowboardDeck(ctx, width, height, lean, edgeTiltScale, palette);

  // 4. Draw detailed articulated snowboarder
  drawArticulatedRider(ctx, lean, isTucking, palette);

  ctx.restore();
}

function drawSnowboardDeck(ctx, width, height, lean, edgeTiltScale, palette) {
  ctx.save();
  ctx.scale(edgeTiltScale, 1);

  const hw = width / 2;
  const hh = height / 2;
  const waist = hw * 0.84;

  const traceBoardPath = () => {
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.bezierCurveTo(hw * 1.05, -hh, hw * 1.02, -hh * 0.62, waist, 0);
    ctx.bezierCurveTo(hw * 1.08, hh * 0.62, hw * 1.1, hh, 0, hh);
    ctx.bezierCurveTo(-hw * 1.1, hh, -hw * 1.08, hh * 0.62, -waist, 0);
    ctx.bezierCurveTo(-hw * 1.02, -hh * 0.62, -hw * 1.05, -hh, 0, -hh);
    ctx.closePath();
  };

  if (Math.abs(lean) > 0.12) {
    ctx.save();
    ctx.translate(-lean * 2.4, 0);
    traceBoardPath();
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.restore();
  }

  traceBoardPath();
  const deckGrad = ctx.createLinearGradient(0, -hh, 0, hh);
  deckGrad.addColorStop(0, palette.boardTop);
  deckGrad.addColorStop(0.32, palette.boardMid1);
  deckGrad.addColorStop(0.7, palette.boardMid2);
  deckGrad.addColorStop(1, palette.boardTip);
  ctx.fillStyle = deckGrad;
  ctx.fill();

  ctx.save();
  traceBoardPath();
  ctx.clip();

  ctx.fillStyle = palette.boardChevron;
  ctx.beginPath();
  ctx.moveTo(-hw - 2, hh * 0.36);
  ctx.lineTo(0, hh * 0.56);
  ctx.lineTo(hw + 2, hh * 0.36);
  ctx.lineTo(hw + 2, hh * 0.48);
  ctx.lineTo(0, hh * 0.68);
  ctx.lineTo(-hw - 2, hh * 0.48);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
  ctx.beginPath();
  ctx.moveTo(-hw, -hh);
  ctx.lineTo(0, -hh);
  ctx.lineTo(-hw * 0.15, hh);
  ctx.lineTo(-hw, hh);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  traceBoardPath();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  drawBinding(ctx, 0, hh * 0.33, 0.26);
  drawBinding(ctx, 0, -hh * 0.33, -0.12);

  ctx.restore();
}

function drawBinding(ctx, x, y, stanceAngle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(stanceAngle);
  ctx.fillStyle = "#1e293b";
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-8, -4.5, 16, 9, 3);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawArticulatedRider(ctx, lean, isTucking, palette) {
  const leanX = lean * 5.2;
  const tuckSquash = isTucking ? 0.88 : 1.0;

  ctx.save();
  ctx.translate(leanX, 0);
  ctx.scale(1, tuckSquash);

  // 1. Boots & bent legs/knees
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 6.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-leanX * 0.65, 14);
  ctx.quadraticCurveTo(leanX * 0.25 + 2, 7, 1, 2);
  ctx.moveTo(-leanX * 0.65, -14);
  ctx.quadraticCurveTo(leanX * 0.25 + 2, -7, -1, -2);
  ctx.stroke();

  // 2. Outstretched balancing arms & gloves
  const armSpread = isTucking ? 9 : 16;
  const armSwing = lean * 4;

  ctx.strokeStyle = palette.jacketMid;
  ctx.lineWidth = 5.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(2, 5);
  ctx.quadraticCurveTo(armSpread * 0.55, 10 - armSwing * 0.4, armSpread * 0.62, 16 - armSwing * 0.6);
  ctx.moveTo(-2, -5);
  ctx.quadraticCurveTo(-armSpread * 0.55, -10 - armSwing * 0.4, -armSpread * 0.65, -16 - armSwing * 0.6);
  ctx.stroke();

  // Gloves
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(armSpread * 0.62, 16 - armSwing * 0.6, 3.2, 0, Math.PI * 2);
  ctx.arc(-armSpread * 0.65, -16 - armSwing * 0.6, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // 3. Torso / Puffer Alpine Jacket
  const jacketGrad = ctx.createLinearGradient(-10, -10, 10, 10);
  jacketGrad.addColorStop(0, palette.jacketLight);
  jacketGrad.addColorStop(0.55, palette.jacketMid);
  jacketGrad.addColorStop(1, palette.jacketDark);
  ctx.fillStyle = jacketGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 8.5, 12.5, 0.14, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(-1, -1, 6.2, Math.PI * 0.85, Math.PI * 1.65);
  ctx.stroke();

  // Backpack detail
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.roundRect(-9.5, -5.5, 5.5, 11, 2.5);
  ctx.fill();

  // 4. Helmet & Goggles
  const headY = isTucking ? 4 : 2;
  const helmetGrad = ctx.createRadialGradient(-2, headY - 2, 1, 0, headY, 8);
  helmetGrad.addColorStop(0, "#f8fafc");
  helmetGrad.addColorStop(0.6, "#e2e8f0");
  helmetGrad.addColorStop(1, "#94a3b8");
  ctx.fillStyle = helmetGrad;
  ctx.beginPath();
  ctx.arc(0, headY, 7.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 0.9;
  ctx.stroke();

  const goggleGrad = ctx.createLinearGradient(-5, headY + 3, 5, headY + 7);
  goggleGrad.addColorStop(0, palette.goggleStart);
  goggleGrad.addColorStop(0.5, palette.goggleMid);
  goggleGrad.addColorStop(1, palette.goggleEnd);
  ctx.fillStyle = goggleGrad;
  ctx.beginPath();
  ctx.roundRect(-5.2, headY + 2.8, 10.4, 4.4, 2.2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.beginPath();
  ctx.ellipse(-2, headY + 4.3, 2, 0.9, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export class Player {
  constructor(canvasWidth, canvasHeight, colorIndex = 0) {
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
    this.palette = getPlayerPalette(colorIndex);

    // Anchor position on screen (plenty of forward view + space behind for tracks & scarf)
    this.baseX = canvasWidth * 0.5;
    this.baseY = Math.max(130, Math.min(canvasHeight * 0.27, 230));
    this.x = this.baseX;
    this.y = this.baseY;
    this.screenOffsetX = 0;
    this.screenOffsetY = 0;

    // Shared world coordinates
    this.worldX = 0;
    this.worldY = 0;
    this.spawnShieldTimer = 0;

    // Visual dimensions (snowboard)
    this.width = 18;
    this.height = 54;
    // Forgiving ground-contact hitbox radius so brushing snowy pine tips feels fair
    this.collisionRadius = 11.5;

    // Physics state (world-space velocity in px/s)
    this.boardAngle = 0;
    this.angularVelocity = 0;
    this.vx = 0;
    this.vy = 140;
    this.speed = 140;

    // Progressive speed curve: breezy Green Circle start (~42 km/h) ramping to Double Black (~105 km/h)
    this.baseMaxSpeed = 340;
    this.peakMaxSpeed = 840;
    this.maxAngle = 1.32;
    this.turnAccel = 8.2;
    this.maxAngularVelocity = 3.4;

    // Carving & animation state
    this.lean = 0;
    this.carveIntensity = 0;
    this.slipAngle = 0;
    this.speedRatio = 0.2;
    this.isBraking = false;
    this.isTucking = false;
    this.crashed = false;
    this.crashTimer = 0;
    this.crashSpin = 0;

    // 2.5D Jump & mid-air spin trick state
    this.airHeight = 0;
    this.vz = 0;
    this.isAirborne = false;
    this.airTime = 0;
    this.peakAirHeight = 0;
    this.spinAngle = 0;
    this.spinVelocity = 0;
    this.cumulativeSpinRad = 0;
    this.landingBounceTimer = 0;
    this.jumpGravity = 640;

    // Frame movement delta (world pixels moved this frame)
    this.lastMoveX = 0;
    this.lastMoveY = 0;

    // Multi-segment trailing scarf physics (stored in local screen coordinates)
    this.scarfNodes = [];
    this.resetScarf();
  }

  setColorIndex(colorIndex) {
    this.palette = getPlayerPalette(colorIndex);
  }

  setWorldPosition(worldX, worldY, { spawnShield = 0 } = {}) {
    this.worldX = worldX;
    this.worldY = worldY;
    this.spawnShieldTimer = spawnShield;
    this.resetScarf();
  }

  getCamera() {
    return {
      cameraX: this.worldX - this.x,
      cameraY: this.worldY - this.y,
    };
  }

  resetScarf() {
    this.scarfNodes = [];
    for (let i = 0; i < 7; i++) {
      this.scarfNodes.push({ x: this.x, y: this.y - i * 5 });
    }
  }

  update(input, dt, distanceTraveled = 0) {
    let steer = 0;
    let braking = false;
    let tucking = false;

    if (typeof input === "string") {
      if (input === "left") steer = -1;
      else if (input === "right") steer = 1;
    } else if (input) {
      steer = Math.max(-1, Math.min(1, input.steer || 0));
      braking = Boolean(input.brake);
      tucking = Boolean(input.tuck);
    }

    if (this.spawnShieldTimer > 0) {
      this.spawnShieldTimer = Math.max(0, this.spawnShieldTimer - dt);
    }
    if (this.landingBounceTimer > 0) {
      this.landingBounceTimer = Math.max(0, this.landingBounceTimer - dt);
    }

    this.isBraking = braking && !this.isAirborne;
    this.isTucking = tucking && !braking && (this.isAirborne || Math.abs(this.boardAngle) < 0.55);

    if (this.crashed) {
      this.crashTimer += dt;
      this.airHeight = Math.max(0, this.airHeight - 240 * dt);
      this.isAirborne = this.airHeight > 0;
      this.vx *= Math.exp(-5.5 * dt);
      this.vy *= Math.exp(-5.5 * dt);
      this.crashSpin += dt * 7 * Math.exp(-this.crashTimer * 2.4);
      this.lastMoveX = this.vx * dt;
      this.lastMoveY = this.vy * dt;
      this.worldX += this.lastMoveX;
      this.worldY += this.lastMoveY;
      this.speed = Math.hypot(this.vx, this.vy);
      this.speedRatio = Math.min(1, this.speed / this.peakMaxSpeed);
      this.updateScarf(dt);
      return null;
    }

    // Airborne trajectory & carve-to-spin physics
    if (this.isAirborne) {
      this.airTime += dt;
      this.vz -= this.jumpGravity * dt;
      this.airHeight += this.vz * dt;
      if (this.airHeight > this.peakAirHeight) {
        this.peakAirHeight = this.airHeight;
      }

      // Carve left/right while airborne to spin smoothly for 180° / 360° / 720°+ tricks
      if (Math.abs(steer) > 0.08) {
        const targetSpinVel = -steer * 10.2;
        this.spinVelocity += (targetSpinVel - this.spinVelocity) * Math.min(1, dt * 9.5);
      } else {
        // When neutral, damp spin and gently auto-square board toward nearest clean landing alignment
        this.spinVelocity *= Math.exp(-6.5 * dt);
        const nearestClean = Math.round(this.spinAngle / Math.PI) * Math.PI;
        this.spinAngle += (nearestClean - this.spinAngle) * Math.min(1, dt * 6);
      }

      const deltaSpin = this.spinVelocity * dt;
      this.spinAngle += deltaSpin;
      this.cumulativeSpinRad += Math.abs(deltaSpin);

      // Gentle mid-air lateral drift control so players can line up clean landings
      this.vx += steer * 95 * dt;
      this.vx *= Math.exp(-0.22 * dt);
      this.vy = Math.max(150, this.vy * Math.exp(-0.08 * dt));

      this.speed = Math.hypot(this.vx, this.vy);
      this.speedRatio = Math.max(0, Math.min(1, (this.speed - 120) / (this.peakMaxSpeed - 120)));
      this.carveIntensity = 0;
      this.lean += (steer * 0.45 - this.lean) * Math.min(1, dt * 8);

      const targetOffsetX = Math.max(-75, Math.min(75, (this.vx / 480) * 58));
      const targetOffsetY = (this.speedRatio - 0.35) * 26;
      this.screenOffsetX += (targetOffsetX - this.screenOffsetX) * Math.min(1, dt * 4.2);
      this.screenOffsetY += (targetOffsetY - this.screenOffsetY) * Math.min(1, dt * 3.5);
      this.x = this.baseX + this.screenOffsetX;
      this.y = this.baseY + this.screenOffsetY;

      this.lastMoveX = this.vx * dt;
      this.lastMoveY = this.vy * dt;
      this.worldX += this.lastMoveX;
      this.worldY += this.lastMoveY;

      let landingEvent = null;
      if (this.airHeight <= 0) {
        // Forgiving, auto-aligned touchdown!
        const halfSpins = Math.floor((this.cumulativeSpinRad + 0.58) / Math.PI);
        landingEvent = {
          airTime: this.airTime,
          peakHeight: this.peakAirHeight,
          spinDegrees: halfSpins * 180,
        };
        this.airHeight = 0;
        this.vz = 0;
        this.isAirborne = false;
        this.airTime = 0;
        this.peakAirHeight = 0;
        this.spinAngle = 0;
        this.spinVelocity = 0;
        this.cumulativeSpinRad = 0;
        this.landingBounceTimer = 0.22;
      }

      this.updateScarf(dt);
      return landingEvent;
    }

    // 1. Smooth progressive slope speed curve:
    //    Green (0-180m): ~42-50 km/h | Blue (180-450m): ~50-68 km/h | Black (450-950m): ~68-90 km/h | Double Black (950m+): up to 105+ km/h
    const effectiveProgress = Math.max(distanceTraveled, this.worldY);
    const linearProgress = Math.min(1, effectiveProgress / 34000);
    // Ease-in-out style ramp: gentle opening, steady mid-mountain build, fast summit pro speeds
    const slopeProgress = Math.pow(linearProgress, 0.85);
    const currentMaxSpeed =
      this.baseMaxSpeed + (this.peakMaxSpeed - this.baseMaxSpeed) * slopeProgress;

    // 2. Angular velocity & carving turn response
    if (Math.abs(steer) > 0.02) {
      const edgeSwitchBoost = Math.sign(steer) !== Math.sign(this.angularVelocity) ? 1.35 : 1.0;
      this.angularVelocity += steer * this.turnAccel * edgeSwitchBoost * dt;
    } else {
      const centeringTorque = -this.boardAngle * 1.15;
      this.angularVelocity += centeringTorque * dt;
    }

    const angularDamp = Math.abs(steer) > 0.02 ? 4.4 : 6.8;
    this.angularVelocity *= Math.exp(-angularDamp * dt);
    this.angularVelocity = Math.max(
      -this.maxAngularVelocity,
      Math.min(this.maxAngularVelocity, this.angularVelocity)
    );

    this.boardAngle += this.angularVelocity * dt;
    if (this.boardAngle > this.maxAngle) {
      this.boardAngle = this.maxAngle;
      if (this.angularVelocity > 0) this.angularVelocity = 0;
    } else if (this.boardAngle < -this.maxAngle) {
      this.boardAngle = -this.maxAngle;
      if (this.angularVelocity < 0) this.angularVelocity = 0;
    }

    // 3. Board basis vectors (downhill = +Y, right = +X)
    const fx = Math.sin(this.boardAngle);
    const fy = Math.cos(this.boardAngle);
    const rx = Math.cos(this.boardAngle);
    const ry = -Math.sin(this.boardAngle);

    let forwardSpeed = this.vx * fx + this.vy * fy;
    let lateralSpeed = this.vx * rx + this.vy * ry;

    // 4. Fall-line gravity acceleration along board heading (gentler at top, steeper deeper down)
    const fallLineAlignment = Math.max(0, Math.cos(this.boardAngle));
    const slopeGravity = (195 + slopeProgress * 225) * (this.isTucking ? 1.34 : 1.0);
    forwardSpeed += slopeGravity * fallLineAlignment * dt;

    // 5. Snow carving drag, edge bite, and optional braking
    const traverseAmount = Math.abs(Math.sin(this.boardAngle));
    const edgeDrag = 0.24 + traverseAmount * traverseAmount * 0.96 + (braking ? 2.6 : 0);
    const aeroDrag = 0.00028 * (this.isTucking ? 0.72 : 1.0);
    forwardSpeed -= (forwardSpeed * edgeDrag * 0.45 + forwardSpeed * forwardSpeed * aeroDrag) * dt;

    const edgeGrip = braking ? 4.2 : 6.0 + Math.abs(steer) * 1.6;
    const prevLateral = lateralSpeed;
    lateralSpeed *= Math.exp(-edgeGrip * dt);
    const scrubbedSlip = Math.abs(prevLateral - lateralSpeed);
    forwardSpeed -= scrubbedSlip * 0.2;

    const minSpeed = braking ? 55 : 115;
    const maxAllowed = this.isTucking ? currentMaxSpeed * 1.12 : currentMaxSpeed;
    forwardSpeed = Math.max(minSpeed, Math.min(maxAllowed, forwardSpeed));

    this.vx = fx * forwardSpeed + rx * lateralSpeed;
    this.vy = fy * forwardSpeed + ry * lateralSpeed;

    if (this.vy < 45) this.vy = 45;

    this.speed = Math.hypot(this.vx, this.vy);
    this.speedRatio = Math.max(0, Math.min(1, (this.speed - 120) / (this.peakMaxSpeed - 120)));

    const velAngle = Math.atan2(this.vx, this.vy);
    this.slipAngle = this.boardAngle - velAngle;
    const targetLean = Math.max(
      -1,
      Math.min(1, steer * 0.72 + this.boardAngle * 0.55 + this.angularVelocity * 0.22)
    );
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 11);

    const slipFactor = Math.min(1, Math.abs(lateralSpeed) / 140);
    const angleCarve = Math.min(1, Math.abs(this.boardAngle) / 1.05);
    this.carveIntensity = Math.min(
      1,
      Math.max(slipFactor * 1.1, angleCarve * 0.75 + Math.abs(this.angularVelocity) * 0.22) +
        (braking ? 0.45 : 0)
    );

    // 6. Subtle spring camera lag on screen for juicy lateral & speed momentum
    const targetOffsetX = Math.max(-75, Math.min(75, (this.vx / 480) * 58));
    const targetOffsetY = (this.speedRatio - 0.35) * 26;
    this.screenOffsetX += (targetOffsetX - this.screenOffsetX) * Math.min(1, dt * 4.2);
    this.screenOffsetY += (targetOffsetY - this.screenOffsetY) * Math.min(1, dt * 3.5);
    this.x = this.baseX + this.screenOffsetX;
    this.y = this.baseY + this.screenOffsetY;

    // Frame world displacement
    this.lastMoveX = this.vx * dt;
    this.lastMoveY = this.vy * dt;
    this.worldX += this.lastMoveX;
    this.worldY += this.lastMoveY;

    // 7. Update flowing scarf physics
    this.updateScarf(dt);
    return null;
  }

  triggerJump(power = 1.0) {
    if (this.isAirborne || this.crashed) return;
    // Speed determines jump height; tucking into a kicker launches huge air!
    this.isAirborne = true;
    this.airHeight = 2;
    this.vz = (280 + this.speedRatio * 195) * power;
    this.airTime = 0;
    this.peakAirHeight = 2;
    this.spinAngle = 0;
    this.spinVelocity = 0;
    this.cumulativeSpinRad = 0;

    // Slight crisp launch pop off the snow lip
    this.vx *= 1.05;
    this.vy = Math.min(this.peakMaxSpeed * 1.15, Math.max(220, this.vy * 1.08));
  }

  getCurrentSpinDegrees() {
    if (!this.isAirborne) return 0;
    return Math.floor((this.cumulativeSpinRad + 0.35) / Math.PI) * 180;
  }

  updateScarf(dt) {
    if (!this.scarfNodes.length) return;

    const leanShiftX = this.lean * 4;
    const drawY = this.y - this.airHeight * 0.72;
    this.scarfNodes[0].x = this.x + leanShiftX;
    this.scarfNodes[0].y = drawY - 4;

    const t = performance.now() * 0.012;
    const segLen = 5.5;
    const windStrength = 120 + this.speed * 0.65;

    for (let i = 1; i < this.scarfNodes.length; i++) {
      const prev = this.scarfNodes[i - 1];
      const curr = this.scarfNodes[i];

      const flutter = Math.sin(t + i * 0.85) * (18 + this.speedRatio * 45);
      curr.x += (-this.vx * 0.55 + flutter) * dt;
      curr.y += (-Math.max(120, this.vy) * 0.55 - windStrength * 0.15) * dt;

      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      curr.x = prev.x + (dx / dist) * segLen;
      curr.y = prev.y + (dy / dist) * segLen;
    }
  }

  triggerCrash() {
    this.crashed = true;
    this.crashTimer = 0;
    this.crashSpin = 0;
  }

  getMovement() {
    return { moveX: this.lastMoveX, moveY: this.lastMoveY };
  }

  getSpeedKmh() {
    return Math.round(this.speed * 0.125);
  }

  handleResize(canvasWidth, canvasHeight) {
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
    this.baseX = canvasWidth * 0.5;
    this.baseY = Math.max(130, Math.min(canvasHeight * 0.27, 230));
    this.x = this.baseX + this.screenOffsetX;
    this.y = this.baseY + this.screenOffsetY;
  }

  draw(ctx) {
    drawSnowboarder(ctx, {
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      boardAngle: this.boardAngle,
      lean: this.lean,
      isTucking: this.isTucking,
      crashed: this.crashed,
      crashSpin: this.crashSpin,
      airHeight: this.airHeight,
      spinAngle: this.spinAngle,
      landingBounceTimer: this.landingBounceTimer,
      scarfNodes: this.scarfNodes,
      palette: this.palette,
      spawnShieldTimer: this.spawnShieldTimer,
    });
  }
}
