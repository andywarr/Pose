export class Player {
  constructor(canvasWidth, canvasHeight) {
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;

    // Anchor position on screen (plenty of forward view + space behind for tracks & scarf)
    this.baseX = canvasWidth * 0.5;
    this.baseY = Math.max(130, Math.min(canvasHeight * 0.27, 230));
    this.x = this.baseX;
    this.y = this.baseY;
    this.screenOffsetX = 0;
    this.screenOffsetY = 0;

    // Visual dimensions (snowboard)
    this.width = 18;
    this.height = 54;
    // Forgiving ground-contact hitbox radius
    this.collisionRadius = 15;

    // Physics state (world-space velocity in px/s)
    this.boardAngle = 0; // Radians: 0 = straight down (+Y), negative = left (-X), positive = right (+X)
    this.angularVelocity = 0;
    this.vx = 0;
    this.vy = 180; // Initial gentle push-off speed
    this.speed = 180;

    // Tuning constants
    this.baseMaxSpeed = 560; // ~67 km/h initially
    this.peakMaxSpeed = 840; // ~100 km/h deeper down the mountain
    this.maxAngle = 1.32; // ~76 degrees max traverse/brake angle
    this.turnAccel = 7.4; // rad/s^2
    this.maxAngularVelocity = 3.2;

    // Carving & animation state
    this.lean = 0; // Smoothly interpolated [-1..1] for visual edge tilt & body lean
    this.carveIntensity = 0; // [0..1] drives tracks & powder spray
    this.slipAngle = 0; // Difference between velocity vector and board heading
    this.speedRatio = 0.2;
    this.isBraking = false;
    this.isTucking = false;
    this.crashed = false;
    this.crashTimer = 0;
    this.crashSpin = 0;

    // Frame movement delta (world pixels moved this frame)
    this.lastMoveX = 0;
    this.lastMoveY = 0;

    // Multi-segment trailing scarf physics (stored in local screen offsets)
    this.scarfNodes = [];
    this.resetScarf();
  }

  resetScarf() {
    this.scarfNodes = [];
    for (let i = 0; i < 7; i++) {
      this.scarfNodes.push({ x: this.x, y: this.y - i * 5 });
    }
  }

  update(input, dt, distanceTraveled = 0) {
    // Support either string ("left"/"right"/"none") or rich input object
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

    this.isBraking = braking;
    this.isTucking = tucking && !braking && Math.abs(this.boardAngle) < 0.55;

    if (this.crashed) {
      this.crashTimer += dt;
      this.vx *= Math.exp(-5.5 * dt);
      this.vy *= Math.exp(-5.5 * dt);
      this.crashSpin += dt * 7 * Math.exp(-this.crashTimer * 2.4);
      this.lastMoveX = this.vx * dt;
      this.lastMoveY = this.vy * dt;
      this.speed = Math.hypot(this.vx, this.vy);
      this.speedRatio = Math.min(1, this.speed / this.peakMaxSpeed);
      this.updateScarf(dt);
      return;
    }

    // 1. Progressive slope speed cap based on distance down the mountain
    const slopeProgress = Math.min(1, distanceTraveled / 26000);
    const currentMaxSpeed =
      this.baseMaxSpeed + (this.peakMaxSpeed - this.baseMaxSpeed) * slopeProgress;

    // 2. Angular velocity & carving turn response
    if (Math.abs(steer) > 0.02) {
      // Slightly more nimble initiation when transitioning edges
      const edgeSwitchBoost = Math.sign(steer) !== Math.sign(this.angularVelocity) ? 1.35 : 1.0;
      this.angularVelocity += steer * this.turnAccel * edgeSwitchBoost * dt;
    } else {
      // Natural gentle centering toward the fall line when riding neutral
      const centeringTorque = -this.boardAngle * 1.15;
      this.angularVelocity += centeringTorque * dt;
    }

    // Smooth angular damping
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
    // Right-hand perpendicular to board
    const rx = Math.cos(this.boardAngle);
    const ry = -Math.sin(this.boardAngle);

    // Decompose current velocity into board-forward and board-lateral (drift/slip) components
    let forwardSpeed = this.vx * fx + this.vy * fy;
    let lateralSpeed = this.vx * rx + this.vy * ry;

    // 4. Fall-line gravity acceleration along board heading
    const fallLineAlignment = Math.max(0, Math.cos(this.boardAngle));
    const slopeGravity = (295 + slopeProgress * 125) * (this.isTucking ? 1.34 : 1.0);
    forwardSpeed += slopeGravity * fallLineAlignment * dt;

    // 5. Snow carving drag, edge bite, and optional braking
    const traverseAmount = Math.abs(Math.sin(this.boardAngle));
    // Carving deeply across the fall line naturally scrubs speed like digging in a snowboard edge
    const edgeDrag = 0.22 + traverseAmount * traverseAmount * 0.92 + (braking ? 2.4 : 0);
    const aeroDrag = 0.00028 * (this.isTucking ? 0.72 : 1.0);
    forwardSpeed -= (forwardSpeed * edgeDrag * 0.45 + forwardSpeed * forwardSpeed * aeroDrag) * dt;

    // Lateral edge bite: scrubs sideways slip into carving grip & slight braking resistance
    const edgeGrip = braking ? 3.8 : 5.4 + Math.abs(steer) * 1.4;
    const prevLateral = lateralSpeed;
    lateralSpeed *= Math.exp(-edgeGrip * dt);
    const scrubbedSlip = Math.abs(prevLateral - lateralSpeed);
    forwardSpeed -= scrubbedSlip * 0.22;

    // Keep a pleasant minimum glide speed while actively riding so player never gets stuck
    const minSpeed = braking ? 65 : 135;
    const maxAllowed = this.isTucking ? currentMaxSpeed * 1.12 : currentMaxSpeed;
    forwardSpeed = Math.max(minSpeed, Math.min(maxAllowed, forwardSpeed));

    // Reconstruct world velocity from forward + residual lateral drift
    this.vx = fx * forwardSpeed + rx * lateralSpeed;
    this.vy = fy * forwardSpeed + ry * lateralSpeed;

    // Ensure downward progression stays positive
    if (this.vy < 45) this.vy = 45;

    this.speed = Math.hypot(this.vx, this.vy);
    this.speedRatio = Math.max(0, Math.min(1, (this.speed - 120) / (this.peakMaxSpeed - 120)));

    // Calculate slip angle & carving intensity for visuals/particles/tracks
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

    // 7. Update flowing scarf physics
    this.updateScarf(dt);
  }

  updateScarf(dt) {
    if (!this.scarfNodes.length) return;

    // Anchor node 0 to rider's neck
    const leanShiftX = this.lean * 4;
    this.scarfNodes[0].x = this.x + leanShiftX;
    this.scarfNodes[0].y = this.y - 4;

    const t = performance.now() * 0.012;
    const segLen = 5.5;
    const windStrength = 120 + this.speed * 0.65;

    for (let i = 1; i < this.scarfNodes.length; i++) {
      const prev = this.scarfNodes[i - 1];
      const curr = this.scarfNodes[i];

      // Advect node opposite to rider velocity + flutter wave
      const flutter = Math.sin(t + i * 0.85) * (18 + this.speedRatio * 45);
      curr.x += (-this.vx * 0.55 + flutter) * dt;
      curr.y += (-Math.max(120, this.vy) * 0.55 - windStrength * 0.15) * dt;

      // Constrain distance to previous node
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
    // Draw trailing scarf behind rider first when riding upright
    if (!this.crashed) {
      this.drawScarf(ctx);
    }

    ctx.save();
    ctx.translate(this.x, this.y);

    // Canvas rotation: positive boardAngle (+X right) rotates counter-clockwise (-boardAngle)
    // because nose is drawn pointing toward +Y (downhill)
    const renderAngle = -this.boardAngle + (this.crashed ? this.crashSpin : 0);

    // 1. Directional snow shadow cast to bottom-right
    ctx.save();
    ctx.translate(7 + this.lean * 3, 9);
    ctx.rotate(renderAngle);
    ctx.fillStyle = "rgba(96, 134, 170, 0.28)";
    ctx.beginPath();
    ctx.ellipse(0, 0, this.width * 0.62, this.height * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Rotate into board frame
    ctx.rotate(renderAngle);

    // Subtle edge-tilt foreshortening when carving hard
    const edgeTiltScale = 1 - Math.abs(this.lean) * 0.16;

    // 3. Draw detailed freeride snowboard
    this.drawSnowboard(ctx, edgeTiltScale);

    // 4. Draw detailed articulated snowboarder
    this.drawRider(ctx);

    ctx.restore();
  }

  drawScarf(ctx) {
    if (this.scarfNodes.length < 2) return;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Scarf shadow
    ctx.strokeStyle = "rgba(105, 145, 182, 0.22)";
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(this.scarfNodes[0].x + 5, this.scarfNodes[0].y + 7);
    for (let i = 1; i < this.scarfNodes.length; i++) {
      ctx.lineTo(this.scarfNodes[i].x + 5, this.scarfNodes[i].y + 7);
    }
    ctx.stroke();

    // Main vibrant scarf ribbon
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(this.scarfNodes[0].x, this.scarfNodes[0].y);
    for (let i = 1; i < this.scarfNodes.length; i++) {
      ctx.lineTo(this.scarfNodes[i].x, this.scarfNodes[i].y);
    }
    ctx.stroke();

    // Accent stripe along scarf
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(this.scarfNodes[0].x, this.scarfNodes[0].y);
    for (let i = 1; i < this.scarfNodes.length; i++) {
      ctx.lineTo(this.scarfNodes[i].x, this.scarfNodes[i].y);
    }
    ctx.stroke();

    ctx.restore();
  }

  drawSnowboard(ctx, edgeTiltScale) {
    ctx.save();
    ctx.scale(edgeTiltScale, 1);

    const hw = this.width / 2;
    const hh = this.height / 2;
    const waist = hw * 0.84; // Authentic hourglass sidecut

    const traceBoardPath = () => {
      ctx.beginPath();
      // Tail (top in local coords, -Y)
      ctx.moveTo(0, -hh);
      ctx.bezierCurveTo(hw * 1.05, -hh, hw * 1.02, -hh * 0.62, waist, 0);
      // Nose (bottom in local coords, +Y — slightly broader freeride nose)
      ctx.bezierCurveTo(hw * 1.08, hh * 0.62, hw * 1.1, hh, 0, hh);
      ctx.bezierCurveTo(-hw * 1.1, hh, -hw * 1.08, hh * 0.62, -waist, 0);
      ctx.bezierCurveTo(-hw * 1.02, -hh * 0.62, -hw * 1.05, -hh, 0, -hh);
      ctx.closePath();
    };

    // Visible lifted sidewall thickness when leaning into a carve
    if (Math.abs(this.lean) > 0.12) {
      ctx.save();
      ctx.translate(-this.lean * 2.4, 0);
      traceBoardPath();
      ctx.fillStyle = "#0f172a";
      ctx.fill();
      ctx.restore();
    }

    // Board base deck gradient
    traceBoardPath();
    const deckGrad = ctx.createLinearGradient(0, -hh, 0, hh);
    deckGrad.addColorStop(0, "#0f172a");
    deckGrad.addColorStop(0.32, "#0284c7");
    deckGrad.addColorStop(0.7, "#06b6d4");
    deckGrad.addColorStop(1, "#f97316");
    ctx.fillStyle = deckGrad;
    ctx.fill();

    // Clip to deck for graphic artwork stripes & specular sheen
    ctx.save();
    traceBoardPath();
    ctx.clip();

    // Alpine chevron graphics on nose & tail
    ctx.fillStyle = "#fef08a";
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

    // Brushed steel snowboard edge outline
    traceBoardPath();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Snow bindings (+15 deg front foot, -6 deg back foot)
    this.drawBinding(ctx, 0, hh * 0.33, 0.26);
    this.drawBinding(ctx, 0, -hh * 0.33, -0.12);

    ctx.restore();
  }

  drawBinding(ctx, x, y, stanceAngle) {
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

  drawRider(ctx) {
    const leanX = this.lean * 5.2; // Body shifts into carve edge
    const tuckSquash = this.isTucking ? 0.88 : 1.0;

    ctx.save();
    ctx.translate(leanX, 0);
    ctx.scale(1, tuckSquash);

    // 1. Boots & bent legs/knees (dark charcoal alpine snow pants)
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 6.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    // Front leg
    ctx.moveTo(-leanX * 0.65, 14);
    ctx.quadraticCurveTo(leanX * 0.25 + 2, 7, 1, 2);
    // Back leg
    ctx.moveTo(-leanX * 0.65, -14);
    ctx.quadraticCurveTo(leanX * 0.25 + 2, -7, -1, -2);
    ctx.stroke();

    // 2. Outstretched balancing arms & gloves (counter-balanced dynamically during carves)
    const armSpread = this.isTucking ? 9 : 16;
    const armSwing = this.lean * 4;

    ctx.strokeStyle = "#ea580c"; // Jacket sleeves
    ctx.lineWidth = 5.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    // Lead arm (toward nose)
    ctx.moveTo(2, 5);
    ctx.quadraticCurveTo(armSpread * 0.55, 10 - armSwing * 0.4, armSpread * 0.62, 16 - armSwing * 0.6);
    // Trailing arm (toward tail)
    ctx.moveTo(-2, -5);
    ctx.quadraticCurveTo(-armSpread * 0.55, -10 - armSwing * 0.4, -armSpread * 0.65, -16 - armSwing * 0.6);
    ctx.stroke();

    // Gloves
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(armSpread * 0.62, 16 - armSwing * 0.6, 3.2, 0, Math.PI * 2);
    ctx.arc(-armSpread * 0.65, -16 - armSwing * 0.6, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // 3. Torso / Puffer Alpine Jacket (standing sideways on board, shoulders angled along board)
    const jacketGrad = ctx.createLinearGradient(-10, -10, 10, 10);
    jacketGrad.addColorStop(0, "#fb923c");
    jacketGrad.addColorStop(0.55, "#ea580c");
    jacketGrad.addColorStop(1, "#c2410c");
    ctx.fillStyle = jacketGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.5, 12.5, 0.14, 0, Math.PI * 2);
    ctx.fill();

    // Jacket shoulder highlight & center seam
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(-1, -1, 6.2, Math.PI * 0.85, Math.PI * 1.65);
    ctx.stroke();

    // Backpack detail on rider's back edge
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(-9.5, -5.5, 5.5, 11, 2.5);
    ctx.fill();

    // 4. Helmet & Goggles (looking downhill toward nose +Y)
    const headY = this.isTucking ? 4 : 2;
    // Helmet shell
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

    // Mirrored ski goggles facing downhill (+Y)
    const goggleGrad = ctx.createLinearGradient(-5, headY + 3, 5, headY + 7);
    goggleGrad.addColorStop(0, "#38bdf8");
    goggleGrad.addColorStop(0.5, "#0284c7");
    goggleGrad.addColorStop(1, "#f59e0b");
    ctx.fillStyle = goggleGrad;
    ctx.beginPath();
    ctx.roundRect(-5.2, headY + 2.8, 10.4, 4.4, 2.2);
    ctx.fill();

    // Crisp goggle lens glint
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.beginPath();
    ctx.ellipse(-2, headY + 4.3, 2, 0.9, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
