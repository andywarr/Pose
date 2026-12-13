import { getPlayerPalette } from "./PlayerStyles.js";

function hash2D(ix, iy) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export class FirstPersonRenderer {
  constructor() {
    this.smoothedRoll = 0;
    this.smoothedHorizonOffset = 0;
    this.smoothedEyeHeight = 46;
    this.speedLines = [];
  }

  reset() {
    this.smoothedRoll = 0;
    this.smoothedHorizonOffset = 0;
    this.smoothedEyeHeight = 46;
    this.speedLines = [];
  }

  /**
   * Computes the current camera basis from the local rider's world pose,
   * keeping the gaze comfortably downhill during jumps while carving banks the horizon.
   */
  buildCamera(player, viewWidth, viewHeight) {
    const baseYaw = player.boardAngle * 0.42;
    const crashYaw = player.crashed ? player.crashSpin * 0.45 : 0;
    const yaw = baseYaw + crashYaw;

    const targetRoll = player.crashed
      ? Math.sin(player.crashSpin) * 0.35
      : -player.lean * 0.135;
    this.smoothedRoll += (targetRoll - this.smoothedRoll) * 0.18;

    const baseEye = player.crashed ? 16 : player.isTucking ? 35 : 46;
    const targetEye = baseEye + (player.airHeight || 0) * 1.15;
    this.smoothedEyeHeight += (targetEye - this.smoothedEyeHeight) * 0.25;

    const targetHorizonOffset =
      Math.min(78, (player.airHeight || 0) * 0.34) -
      (player.isTucking ? 12 : 0) +
      (player.crashed ? 26 : 0);
    this.smoothedHorizonOffset += (targetHorizonOffset - this.smoothedHorizonOffset) * 0.18;

    const cx = viewWidth * 0.5;
    const horizonY = viewHeight * 0.37 + this.smoothedHorizonOffset;
    const focal = Math.min(viewWidth, viewHeight) * 0.72;

    return {
      camX: player.worldX,
      camY: player.worldY,
      camZ: this.smoothedEyeHeight,
      yaw,
      sinYaw: Math.sin(yaw),
      cosYaw: Math.cos(yaw),
      roll: this.smoothedRoll,
      cx,
      horizonY,
      focal,
      viewWidth,
      viewHeight,
      nearClip: 14,
      farClip: 1450,
    };
  }

  project(cam, wx, wy, wz = 0) {
    const dx = wx - cam.camX;
    const dy = wy - cam.camY;
    const depth = dx * cam.sinYaw + dy * cam.cosYaw;
    if (depth < cam.nearClip || depth > cam.farClip) return null;

    const lateral = dx * cam.cosYaw - dy * cam.sinYaw;
    const scale = cam.focal / depth;
    const sx = cam.cx + lateral * scale;
    const sy = cam.horizonY + (cam.camZ - wz) * scale;
    return { sx, sy, scale, depth, lateral };
  }

  draw(ctx, { player, terrain, obstacleManager, particles, remotePlayers, viewWidth, viewHeight }) {
    const cam = this.buildCamera(player, viewWidth, viewHeight);
    const diag = Math.hypot(viewWidth, viewHeight);

    ctx.save();
    // Apply horizon bank/roll around the vanishing point so carving feels truly visceral
    ctx.translate(cam.cx, cam.horizonY);
    ctx.rotate(cam.roll);
    ctx.translate(-cam.cx, -cam.horizonY);

    // 1. 360° Seamless Alpine Sky, Sun & Distant Snow-Capped Mountain Ranges
    this.drawSkyAndMountains(ctx, cam, diag);

    // 2. Perspective Snow Slope Surface, Contours & Ground Sparkles
    this.drawSnowGround(ctx, cam, diag);

    // 3. Projected Carved Snow Tracks (local + remote riders)
    this.drawProjectedTracks(ctx, cam, terrain);

    // 4. Projected Piste Slalom Boundary Poles
    this.drawPistePoles(ctx, cam);

    // 5. Projected Sculpted Snow Kicker Ramps
    this.drawProjectedRamps(ctx, cam, obstacleManager.ramps);

    // 6. Depth-Sorted 3D Obstacles & Multiplayer Remote Riders (painter's algorithm: far -> near)
    this.drawDepthSortedWorld(ctx, cam, obstacleManager.obstacles, remotePlayers);

    ctx.restore();

    // 7. Screen-space Snowflakes, High-Speed Wind Streaks & Carve Powder Spray
    this.drawAtmosphereAndSpray(ctx, cam, player, terrain);

    // 8. Rider's Snowboard Nose in Foreground (reacts to carve, brake, tuck, and jump!)
    this.drawBoardNose(ctx, player, viewWidth, viewHeight);

    // 9. Floating Trick & Close-Call Callouts (re-anchored cleanly to upper-center POV)
    this.drawFloatingCallouts(ctx, particles, viewWidth, viewHeight);

    // 10. Off-Screen Multiplayer Colored Edge Dots (adapted for 3D camera frustum!)
    if (remotePlayers && remotePlayers.size > 0) {
      for (const remote of remotePlayers.values()) {
        this.drawFpvOffscreenIndicator(ctx, cam, remote, player);
      }
    }
  }

  drawSkyAndMountains(ctx, cam, diag) {
    const { cx, horizonY, focal } = cam;
    const span = diag * 0.85;

    // Crisp sunlit alpine sky gradient
    const skyGrad = ctx.createLinearGradient(0, horizonY - span, 0, horizonY + 12);
    skyGrad.addColorStop(0, "#1d6fb8");
    skyGrad.addColorStop(0.45, "#56a7e4");
    skyGrad.addColorStop(0.82, "#a9d8f7");
    skyGrad.addColorStop(1, "#e2f2fc");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(cx - span, horizonY - span, span * 2, span + 14);

    // Alpine sun at fixed world azimuth (sweeps dramatically across the visor during 360° spins!)
    const sunAzimuth = -0.62;
    let deltaSun = sunAzimuth - cam.yaw;
    deltaSun = Math.atan2(Math.sin(deltaSun), Math.cos(deltaSun));
    if (Math.abs(deltaSun) < 1.25) {
      const sunX = cx + Math.tan(deltaSun) * focal;
      const sunY = horizonY - Math.min(210, cam.viewHeight * 0.25);

      const halo = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 130);
      halo.addColorStop(0, "rgba(255, 253, 240, 0.95)");
      halo.addColorStop(0.22, "rgba(255, 245, 200, 0.55)");
      halo.addColorStop(0.6, "rgba(255, 255, 255, 0.14)");
      halo.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 130, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#fffef5";
      ctx.beginPath();
      ctx.arc(sunX, sunY, 18, 0, Math.PI * 2);
      ctx.fill();
    }

    // Far snow-capped mountain range (wraps seamlessly 360° with cam.yaw)
    const step = 22;
    const minX = cx - span;
    const maxX = cx + span;

    const getFarPeakY = (x) => {
      const theta = cam.yaw + Math.atan2(x - cx, focal);
      const h =
        68 +
        Math.sin(theta * 3) * 32 +
        Math.sin(theta * 7 + 1.1) * 20 +
        Math.cos(theta * 13 - 0.6) * 10;
      return horizonY - h;
    };

    ctx.beginPath();
    ctx.moveTo(minX, horizonY + 8);
    for (let x = minX; x <= maxX; x += step) {
      ctx.lineTo(x, getFarPeakY(x));
    }
    ctx.lineTo(maxX, horizonY + 8);
    ctx.closePath();

    const farGrad = ctx.createLinearGradient(0, horizonY - 125, 0, horizonY + 8);
    farGrad.addColorStop(0, "#ffffff");
    farGrad.addColorStop(0.42, "#dbeafe");
    farGrad.addColorStop(1, "#93b8dc");
    ctx.fillStyle = farGrad;
    ctx.fill();

    // Subtle sunlit ridge highlight along peaks
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = minX; x <= maxX; x += step) {
      const py = getFarPeakY(x);
      if (x === minX) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.stroke();

    // Mid-ground alpine foothills with soft pine-blue shade
    const getMidPeakY = (x) => {
      const theta = cam.yaw + Math.atan2(x - cx, focal);
      const h =
        28 +
        Math.sin(theta * 5 + 2.3) * 16 +
        Math.cos(theta * 11 + 0.5) * 9 +
        Math.sin(theta * 19) * 4;
      return horizonY - h;
    };

    ctx.beginPath();
    ctx.moveTo(minX, horizonY + 6);
    for (let x = minX; x <= maxX; x += step) {
      ctx.lineTo(x, getMidPeakY(x));
    }
    ctx.lineTo(maxX, horizonY + 6);
    ctx.closePath();

    const midGrad = ctx.createLinearGradient(0, horizonY - 54, 0, horizonY + 6);
    midGrad.addColorStop(0, "#bcd4eb");
    midGrad.addColorStop(0.65, "#d6e8f7");
    midGrad.addColorStop(1, "#eaf4fc");
    ctx.fillStyle = midGrad;
    ctx.fill();
  }

  drawSnowGround(ctx, cam, diag) {
    const { cx, horizonY } = cam;
    const span = diag * 0.85;

    // Base alpine snow slope below horizon
    const snowGrad = ctx.createLinearGradient(0, horizonY, 0, horizonY + span);
    snowGrad.addColorStop(0, "#dcecf9");
    snowGrad.addColorStop(0.18, "#eaf4fc");
    snowGrad.addColorStop(0.65, "#f5fbff");
    snowGrad.addColorStop(1, "#e6f2fb");
    ctx.fillStyle = snowGrad;
    ctx.fillRect(cx - span, horizonY, span * 2, span);

    // Subtle horizontal perspective snow elevation bands rushing toward camera for crisp speed feel
    const bandSpacing = 140;
    const baseDist = Math.floor(cam.camY / bandSpacing) * bandSpacing;
    for (let i = 1; i <= 9; i++) {
      const wy = baseDist + i * bandSpacing;
      const pLeft = this.project(cam, cam.camX - 1800, wy, 0);
      const pRight = this.project(cam, cam.camX + 1800, wy, 0);
      if (!pLeft && !pRight) continue;
      const pCenter = this.project(cam, cam.camX, wy, 0);
      if (!pCenter) continue;

      const fade = Math.max(0, Math.min(1, 1 - pCenter.depth / 1200));
      const bandThickness = Math.max(1.5, 22 * pCenter.scale);
      ctx.fillStyle =
        Math.round(wy / bandSpacing) % 2 === 0
          ? `rgba(176, 208, 235, ${(0.18 * fade).toFixed(3)})`
          : `rgba(255, 255, 255, ${(0.28 * fade).toFixed(3)})`;
      ctx.fillRect(cx - span, pCenter.sy, span * 2, bandThickness);
    }

    // Deterministic ground snow drifts & sparkles projected in perspective
    const cellSize = 180;
    const baseCx = Math.floor(cam.camX / cellSize);
    const baseCy = Math.floor(cam.camY / cellSize);
    for (let dcy = -1; dcy <= 7; dcy++) {
      for (let dcx = -5; dcx <= 5; dcx++) {
        const cxCell = baseCx + dcx;
        const cyCell = baseCy + dcy;
        const r1 = hash2D(cxCell, cyCell);
        const r2 = hash2D(cxCell + 137, cyCell - 293);
        const r3 = hash2D(cxCell - 541, cyCell + 89);

        const wx = (cxCell + r1) * cellSize;
        const wy = (cyCell + r2) * cellSize;
        const p = this.project(cam, wx, wy, 0);
        if (!p || p.sx < -120 || p.sx > cam.viewWidth + 120) continue;

        const fade = Math.max(0, Math.min(1, 1 - p.depth / 1150));
        if (r3 < 0.35) {
          const rx = (22 + r1 * 26) * p.scale;
          const ry = Math.max(1.5, (5 + r2 * 6) * p.scale);
          ctx.fillStyle = `rgba(164, 198, 228, ${(0.22 * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(p.sx + 2 * p.scale, p.sy + 1.5 * p.scale, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255, 255, 255, ${(0.62 * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(p.sx, p.sy, rx * 0.85, ry * 0.75, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (r3 < 0.58) {
          const glint = 0.5 + 0.5 * Math.sin(performance.now() * 0.004 + r1 * 20);
          ctx.fillStyle = `rgba(255, 255, 255, ${((0.35 + glint * 0.5) * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(1, 2.2 * p.scale), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  drawProjectedTracks(ctx, cam, terrain) {
    if (!terrain?.riderTracks || terrain.riderTracks.size === 0) return;

    ctx.save();
    ctx.lineCap = "round";
    for (const record of terrain.riderTracks.values()) {
      const pts = record.points;
      if (pts.length < 2) continue;

      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        if (curr.break) continue;
        if (Math.hypot(curr.x - prev.x, curr.y - prev.y) > 95) continue;

        const p1 = this.project(cam, prev.x, prev.y, 0);
        const p2 = this.project(cam, curr.x, curr.y, 0);
        if (!p1 || !p2) continue;

        const fade = Math.max(0, Math.min(1, 1 - p2.depth / 900)) * (i / pts.length);
        const w = Math.max(1.5, (12 + curr.edge * 8) * ((p1.scale + p2.scale) * 0.5));

        ctx.strokeStyle = `rgba(148, 186, 218, ${(0.28 * fade).toFixed(3)})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawPistePoles(ctx, cam) {
    const laneHalfWidth = 440;
    const poleSpacing = 480;
    const minPoleY = Math.floor((cam.camY - 400) / poleSpacing) * poleSpacing;
    const maxPoleY = cam.camY + 1400;

    for (let wy = minPoleY; wy <= maxPoleY; wy += poleSpacing) {
      const meander = Math.sin(wy * 0.00055) * 280;
      const isAlt = Math.abs(Math.round(wy / poleSpacing)) % 2 === 0;
      const color = isAlt ? "#e74c3c" : "#2563eb";

      for (const wx of [meander - laneHalfWidth, meander + laneHalfWidth]) {
        const base = this.project(cam, wx, wy, 0);
        const top = this.project(cam, wx, wy, 36);
        if (!base || !top) continue;
        if (base.sx < -80 || base.sx > cam.viewWidth + 80) continue;

        const fade = Math.max(0.2, Math.min(1, 1 - base.depth / 1400));
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.5, 3.2 * base.scale);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(base.sx, base.sy);
        ctx.lineTo(top.sx, top.sy);
        ctx.stroke();

        const flagW = Math.max(4, 14 * base.scale);
        const flagH = Math.max(3, 10 * base.scale);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(top.sx, top.sy);
        ctx.lineTo(top.sx + flagW, top.sy + flagH * 0.45);
        ctx.lineTo(top.sx, top.sy + flagH);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  drawProjectedRamps(ctx, cam, ramps) {
    if (!ramps || ramps.length === 0) return;

    // Sort ramps far to near
    const projectedRamps = [];
    for (const ramp of ramps) {
      const center = this.project(cam, ramp.worldX, ramp.worldY, 0);
      if (!center) continue;
      projectedRamps.push({ ramp, depth: center.depth });
    }
    projectedRamps.sort((a, b) => b.depth - a.depth);

    for (const { ramp } of projectedRamps) {
      const hw = ramp.width * 0.5;
      const hl = ramp.length * 0.5;
      const lipZ = ramp.isBig ? 24 : 17;

      const backL = this.project(cam, ramp.worldX - hw * 0.88, ramp.worldY - hl, 0);
      const backR = this.project(cam, ramp.worldX + hw * 0.88, ramp.worldY - hl, 0);
      const lipL = this.project(cam, ramp.worldX - hw, ramp.worldY + hl, lipZ);
      const lipR = this.project(cam, ramp.worldX + hw, ramp.worldY + hl, lipZ);
      const baseL = this.project(cam, ramp.worldX - hw, ramp.worldY + hl, 0);
      const baseR = this.project(cam, ramp.worldX + hw, ramp.worldY + hl, 0);

      if (!backL || !backR || !lipL || !lipR || !baseL || !baseR) continue;

      const fade = Math.max(0.18, Math.min(1, 1 - lipL.depth / 1350));
      const accent = ramp.isBig ? "#f59e0b" : "#0ea5e9";

      ctx.save();
      ctx.globalAlpha = fade;

      // Ground shadow under ramp
      ctx.fillStyle = "rgba(104, 144, 180, 0.24)";
      ctx.beginPath();
      ctx.moveTo(backL.sx, backL.sy);
      ctx.lineTo(backR.sx, backR.sy);
      ctx.lineTo(baseR.sx + 10 * baseR.scale, baseR.sy + 4 * baseR.scale);
      ctx.lineTo(baseL.sx + 6 * baseL.scale, baseL.sy + 4 * baseL.scale);
      ctx.closePath();
      ctx.fill();

      // Rising snow kicker deck
      const deckGrad = ctx.createLinearGradient(0, lipL.sy, 0, backL.sy);
      deckGrad.addColorStop(0, "#ffffff");
      deckGrad.addColorStop(0.7, "#eef7ff");
      deckGrad.addColorStop(1, "#dbeeff");
      ctx.fillStyle = deckGrad;
      ctx.beginPath();
      ctx.moveTo(backL.sx, backL.sy);
      ctx.lineTo(backR.sx, backR.sy);
      ctx.lineTo(lipR.sx, lipR.sy);
      ctx.lineTo(lipL.sx, lipL.sy);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "rgba(148, 184, 214, 0.7)";
      ctx.lineWidth = Math.max(1, 1.8 * lipL.scale);
      ctx.stroke();

      // Vibrant launch stripe along the lip crest
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(2, 4.5 * lipL.scale);
      ctx.beginPath();
      ctx.moveTo(lipL.sx, lipL.sy);
      ctx.lineTo(lipR.sx, lipR.sy);
      ctx.stroke();

      // Chevron painted on ramp approach so players spot kickers from afar!
      const midL = this.project(cam, ramp.worldX - hw * 0.45, ramp.worldY, lipZ * 0.48);
      const midR = this.project(cam, ramp.worldX + hw * 0.45, ramp.worldY, lipZ * 0.48);
      const midTip = this.project(cam, ramp.worldX, ramp.worldY + hl * 0.45, lipZ * 0.72);
      if (midL && midR && midTip) {
        ctx.strokeStyle = ramp.isBig ? "rgba(245, 158, 11, 0.7)" : "rgba(14, 165, 233, 0.65)";
        ctx.lineWidth = Math.max(1.5, 3 * midTip.scale);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(midL.sx, midL.sy);
        ctx.lineTo(midTip.sx, midTip.sy);
        ctx.lineTo(midR.sx, midR.sy);
        ctx.stroke();
      }

      // Park gate flags standing upright at both lip corners
      for (const [wx, side] of [
        [ramp.worldX - hw - 3, -1],
        [ramp.worldX + hw + 3, 1],
      ]) {
        const fBase = this.project(cam, wx, ramp.worldY + hl, lipZ * 0.85);
        const fTop = this.project(cam, wx, ramp.worldY + hl, lipZ * 0.85 + 32);
        if (!fBase || !fTop) continue;

        ctx.strokeStyle = "#334155";
        ctx.lineWidth = Math.max(1.2, 2.6 * fBase.scale);
        ctx.beginPath();
        ctx.moveTo(fBase.sx, fBase.sy);
        ctx.lineTo(fTop.sx, fTop.sy);
        ctx.stroke();

        const fw = Math.max(4, 13 * fBase.scale);
        const fh = Math.max(3, 9 * fBase.scale);
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(fTop.sx, fTop.sy);
        ctx.lineTo(fTop.sx + side * fw, fTop.sy + fh * 0.45);
        ctx.lineTo(fTop.sx, fTop.sy + fh);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }
  }

  drawDepthSortedWorld(ctx, cam, obstacles, remotePlayers) {
    const items = [];

    for (const obs of obstacles) {
      const p = this.project(cam, obs.worldX, obs.worldY, 0);
      if (!p) continue;
      if (p.sx < -220 || p.sx > cam.viewWidth + 220) continue;
      items.push({ kind: "obstacle", obs, p, depth: p.depth });
    }

    if (remotePlayers) {
      for (const remote of remotePlayers.values()) {
        if (!remote.isActiveOnMountain()) continue;
        const pGround = this.project(cam, remote.worldX, remote.worldY, 0);
        const pBody = this.project(cam, remote.worldX, remote.worldY, remote.airHeight || 0);
        if (!pGround && !pBody) continue;
        const ref = pBody || pGround;
        if (ref.sx < -160 || ref.sx > cam.viewWidth + 160) continue;
        items.push({ kind: "remote", remote, pGround, pBody: ref, depth: ref.depth });
      }
    }

    // Painter's algorithm: far -> near
    items.sort((a, b) => b.depth - a.depth);

    for (const item of items) {
      if (item.kind === "obstacle") {
        this.drawProjectedObstacle(ctx, cam, item.obs, item.p);
      } else {
        this.drawProjectedRemoteRider(ctx, cam, item.remote, item.pGround, item.pBody);
      }
    }
  }

  drawProjectedObstacle(ctx, cam, obs, p) {
    const s = p.scale;
    const fog = Math.max(0, Math.min(0.72, (p.depth - 420) / 1050));

    ctx.save();
    ctx.translate(p.sx, p.sy);

    if (obs.type === "pine" || obs.type === "fir") {
      const treeH = obs.height * 1.45 * s;
      const treeW = obs.width * 1.15 * s;
      const trunkW = Math.max(1.5, 9 * obs.scale * s);
      const trunkH = Math.max(2, 18 * obs.scale * s);

      // Ground snow shadow
      ctx.fillStyle = `rgba(104, 144, 180, ${(0.24 * (1 - fog * 0.7)).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(treeW * 0.24, 2 * s, treeW * 0.56, Math.max(2, treeW * 0.16), 0, 0, Math.PI * 2);
      ctx.fill();

      // Trunk
      ctx.fillStyle = "#5c3d2e";
      ctx.fillRect(-trunkW * 0.5, -trunkH, trunkW, trunkH);

      const palettes = {
        pine: { dark: "#134e4a", mid: "#1b6b58", light: "#2c8a6e" },
        spruce: { dark: "#16433a", mid: "#1f5c4e", light: "#307a64" },
        fir: { dark: "#1c4a35", mid: "#276b48", light: "#3a8c5e" },
      };
      const pal = palettes[obs.foliageHue] || palettes.pine;
      const tiers = obs.tiers || 4;
      const sway = Math.sin(performance.now() * 0.0014 + obs.swayPhase) * 1.6 * obs.scale * s;

      for (let i = 0; i < tiers; i++) {
        const prog = i / (tiers - 1);
        const tierBaseY = -trunkH * 0.75 - i * (treeH * 0.21);
        const tierH = treeH * (0.42 - prog * 0.09);
        const halfW = treeW * (0.54 - prog * 0.25);
        const ts = sway * (0.3 + prog * 0.7);

        ctx.beginPath();
        ctx.moveTo(ts, tierBaseY - tierH);
        ctx.lineTo(ts + halfW, tierBaseY);
        ctx.lineTo(ts - halfW, tierBaseY);
        ctx.closePath();

        const bGrad = ctx.createLinearGradient(ts - halfW, tierBaseY - tierH, ts + halfW, tierBaseY);
        bGrad.addColorStop(0, pal.light);
        bGrad.addColorStop(0.55, pal.mid);
        bGrad.addColorStop(1, pal.dark);
        ctx.fillStyle = bGrad;
        ctx.fill();

        // Snow cap draped over upper bough
        ctx.beginPath();
        ctx.moveTo(ts, tierBaseY - tierH);
        ctx.lineTo(ts + halfW * 0.52 * obs.snowAmount, tierBaseY - tierH * 0.42);
        ctx.lineTo(ts, tierBaseY - tierH * 0.52);
        ctx.lineTo(ts - halfW * 0.65 * obs.snowAmount, tierBaseY - tierH * 0.36);
        ctx.closePath();
        ctx.fillStyle = "#f4faff";
        ctx.fill();
      }

      // Soft alpine aerial perspective haze on distant trees
      if (fog > 0.05) {
        ctx.fillStyle = `rgba(222, 238, 250, ${(fog * 0.65).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, -treeH * 0.98);
        ctx.lineTo(treeW * 0.55, 0);
        ctx.lineTo(-treeW * 0.55, 0);
        ctx.closePath();
        ctx.fill();
      }
    } else if (obs.type === "boulder" || obs.type === "rockCluster") {
      const r = obs.radius * 1.18 * s;
      const rockH = r * 0.92;

      // Ground shadow
      ctx.fillStyle = `rgba(104, 144, 180, ${(0.25 * (1 - fog * 0.7)).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(r * 0.22, r * 0.08, r * 1.15, Math.max(2, r * 0.32), 0, 0, Math.PI * 2);
      ctx.fill();

      const isSlate = obs.tone === "slate";
      const grad = ctx.createLinearGradient(-r, -rockH, r, 0);
      grad.addColorStop(0, isSlate ? "#8597ab" : "#94a3b8");
      grad.addColorStop(0.55, isSlate ? "#526275" : "#64748b");
      grad.addColorStop(1, isSlate ? "#334155" : "#475569");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(-r * 0.78, -rockH * 0.76);
      ctx.lineTo(-r * 0.15, -rockH);
      ctx.lineTo(r * 0.58, -rockH * 0.82);
      ctx.lineTo(r, 0);
      ctx.closePath();
      ctx.fill();

      // Perched snow cap
      ctx.fillStyle = "#f8fcff";
      ctx.beginPath();
      ctx.moveTo(-r * 0.74, -rockH * 0.72);
      ctx.lineTo(-r * 0.15, -rockH);
      ctx.lineTo(r * 0.52, -rockH * 0.8);
      ctx.lineTo(r * 0.15, -rockH * 0.56);
      ctx.lineTo(-r * 0.4, -rockH * 0.54);
      ctx.closePath();
      ctx.fill();

      if (obs.type === "rockCluster") {
        const cr = r * 0.55;
        const cxOff = (obs.companionOffset?.x || 12) * s * 0.9;
        ctx.fillStyle = "#64748b";
        ctx.beginPath();
        ctx.moveTo(cxOff - cr, 0);
        ctx.lineTo(cxOff - cr * 0.5, -cr * 0.85);
        ctx.lineTo(cxOff + cr * 0.45, -cr * 0.7);
        ctx.lineTo(cxOff + cr, 0);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // Tree stump
      const r = obs.radius * 1.15 * s;
      const h = r * 0.85;
      ctx.fillStyle = "rgba(104, 144, 180, 0.24)";
      ctx.beginPath();
      ctx.ellipse(r * 0.25, 1.5 * s, r * 1.1, Math.max(1.5, r * 0.3), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#5c3d2e";
      ctx.beginPath();
      ctx.roundRect(-r * 0.75, -h, r * 1.5, h, Math.max(1, 3 * s));
      ctx.fill();

      ctx.fillStyle = "#d6b08c";
      ctx.beginPath();
      ctx.ellipse(0, -h, r * 0.75, Math.max(1.5, r * 0.26), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(-r * 0.25, -h - r * 0.06, r * 0.36, Math.max(1, r * 0.14), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  drawProjectedRemoteRider(ctx, cam, remote, pGround, pBody) {
    const s = pBody.scale;
    const pal = remote.palette || getPlayerPalette(1);
    const riderH = 44 * s;
    const riderW = 20 * s;

    ctx.save();

    // Ground shadow pinned on snow
    if (pGround) {
      const shadowAlpha = Math.max(0.08, 0.28 / (1 + (remote.airHeight || 0) * 0.012));
      ctx.fillStyle = `rgba(96, 134, 170, ${shadowAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(pGround.sx, pGround.sy + 2 * pGround.scale, 18 * pGround.scale, Math.max(2, 6 * pGround.scale), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(pBody.sx, pBody.sy);
    const tilt = remote.crashed ? 1.15 : remote.lean * 0.28;
    ctx.rotate(tilt);

    // Snowboard silhouette beneath boots
    const boardW = 24 * s;
    const boardH = Math.max(2.5, 6 * s);
    ctx.fillStyle = pal.boardMid1;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.beginPath();
    ctx.roundRect(-boardW * 0.5, -boardH, boardW, boardH, Math.max(1, 3 * s));
    ctx.fill();
    ctx.stroke();

    // Legs / alpine snow pants
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = Math.max(2, 5.5 * s);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-5 * s, -boardH);
    ctx.lineTo(-3 * s, -riderH * 0.42);
    ctx.moveTo(5 * s, -boardH);
    ctx.lineTo(3 * s, -riderH * 0.42);
    ctx.stroke();

    // Outstretched arms
    const armY = -riderH * 0.68;
    const armSpan = (remote.isTucking ? 11 : 18) * s;
    ctx.strokeStyle = pal.jacketMid;
    ctx.lineWidth = Math.max(2, 4.8 * s);
    ctx.beginPath();
    ctx.moveTo(-armSpan, armY + 4 * s);
    ctx.lineTo(0, armY);
    ctx.lineTo(armSpan, armY + 4 * s);
    ctx.stroke();

    // Puffer jacket torso
    const jacketH = riderH * (remote.isTucking ? 0.36 : 0.44);
    ctx.fillStyle = pal.jacketMid;
    ctx.beginPath();
    ctx.roundRect(-riderW * 0.52, -riderH * 0.42 - jacketH, riderW * 1.04, jacketH, Math.max(2, 6 * s));
    ctx.fill();

    // Backpack on rider's back
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(-riderW * 0.32, -riderH * 0.44 - jacketH * 0.8, riderW * 0.64, jacketH * 0.62, Math.max(1.5, 4 * s));
    ctx.fill();

    // Fluttering scarf tail
    const flutter = Math.sin(performance.now() * 0.012 + remote.colorIndex) * 4 * s;
    ctx.strokeStyle = pal.scarf;
    ctx.lineWidth = Math.max(2, 4.5 * s);
    ctx.beginPath();
    ctx.moveTo(0, -riderH * 0.42 - jacketH);
    ctx.quadraticCurveTo(8 * s + flutter, -riderH * 0.42 - jacketH - 4 * s, 16 * s + flutter * 1.4, -riderH * 0.42 - jacketH + 2 * s);
    ctx.stroke();

    // Helmet
    const headR = Math.max(3, 7.5 * s);
    ctx.fillStyle = "#f1f5f9";
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = Math.max(0.8, 1 * s);
    ctx.beginPath();
    ctx.arc(0, -riderH * 0.44 - jacketH - headR * 0.85, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // Floating crisp name pill above remote rider
    if (s > 0.25) {
      const tagY = pBody.sy - riderH * 1.15 - 14;
      const label = remote.crashed ? `${remote.name} ✕` : remote.name;
      ctx.save();
      ctx.font = '700 11px "Rubik", system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const pw = tw + 24;
      const ph = 20;
      ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
      ctx.beginPath();
      ctx.roundRect(pBody.sx - pw / 2, tagY - ph / 2, pw, ph, 999);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = pal.dot;
      ctx.beginPath();
      ctx.arc(pBody.sx - pw / 2 + 10, tagY, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, pBody.sx - pw / 2 + 18, tagY + 0.5);
      ctx.restore();
    }
  }

  drawAtmosphereAndSpray(ctx, cam, player, terrain) {
    const { viewWidth, viewHeight, cx, horizonY } = cam;

    ctx.save();

    // Radial high-speed wind streaks radiating from the vanishing point!
    if (player.speedRatio > 0.42) {
      const intensity = (player.speedRatio - 0.42) / 0.58;
      const lineCount = Math.floor(8 + intensity * 16);
      const t = performance.now() * 0.008;
      ctx.lineCap = "round";
      for (let i = 0; i < lineCount; i++) {
        const ang = ((i * 2.39996 + Math.floor(t * 0.4) * 0.37) % (Math.PI * 2));
        const phase = (t * (1.2 + (i % 5) * 0.25) + i * 0.61) % 1;
        const r1 = Math.min(viewWidth, viewHeight) * (0.28 + phase * 0.45);
        const r2 = r1 + (40 + intensity * 95) * phase;
        const x1 = cx + Math.cos(ang) * r1;
        const y1 = horizonY + Math.sin(ang) * r1;
        const x2 = cx + Math.cos(ang) * r2;
        const y2 = horizonY + Math.sin(ang) * r2;

        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.24 * intensity * (1 - phase * 0.5)).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }

    // Side-edge powder spray puffs when carving hard or braking on snow in FPV!
    if (!player.isAirborne && !player.crashed && player.carveIntensity > 0.24) {
      const spraySide = player.lean >= 0 ? -1 : 1;
      const sprayCount = Math.ceil(player.carveIntensity * 9);
      const t = performance.now() * 0.015;
      for (let i = 0; i < sprayCount; i++) {
        const pPhase = (t + i * 0.73) % 1;
        const px =
          viewWidth * 0.5 +
          spraySide * (65 + pPhase * (viewWidth * 0.28) + Math.sin(i * 4.1) * 28);
        const py = viewHeight - 24 - pPhase * 125 + Math.cos(i * 3.7) * 18;
        const r = 10 + pPhase * 28 * player.carveIntensity;
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.45 * (1 - pPhase) * player.carveIntensity).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Falling alpine snowflakes (reuse Terrain's flakes)
    if (terrain?.snowflakes) {
      for (const flake of terrain.snowflakes) {
        ctx.fillStyle = `rgba(255, 255, 255, ${flake.opacity.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle goggle / alpine peripheral vignette
    const vignetteAlpha = 0.12 + player.speedRatio * 0.1;
    const radGrad = ctx.createRadialGradient(
      viewWidth * 0.5,
      viewHeight * 0.5,
      Math.min(viewWidth, viewHeight) * 0.36,
      viewWidth * 0.5,
      viewHeight * 0.5,
      Math.max(viewWidth, viewHeight) * 0.76
    );
    radGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    radGrad.addColorStop(1, `rgba(120, 170, 214, ${vignetteAlpha.toFixed(3)})`);
    ctx.fillStyle = radGrad;
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    ctx.restore();
  }

  /**
   * Renders the player's snowboard in the bottom foreground.
   * On snow: shows the front nose & binding reacting to carves/braking/tucking.
   * Airborne: lifts the full board into view and spins it 360°/720° beneath you
   * while the camera stays steadily pointed downhill!
   */
  drawBoardNose(ctx, player, viewWidth, viewHeight) {
    if (player.crashed) return;

    const pal = player.palette || getPlayerPalette(0);
    const scale = Math.max(0.75, Math.min(1.2, viewWidth / 900));

    // Airborne spinning board beneath a steady downhill camera
    if (player.isAirborne && (player.airHeight || 0) > 6) {
      const airLift = Math.min(72, (player.airHeight || 0) * 0.55);
      const anchorX = viewWidth * 0.5 + player.lean * 28 * scale;
      const anchorY = viewHeight - 58 * scale - airLift * 0.65;
      const spinRot = player.boardAngle * 0.35 - (player.spinAngle || 0);

      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.scale(scale * 0.85, scale * 0.62); // Slight perspective foreshortening looking down at board
      ctx.rotate(spinRot);

      const hw = 38;
      const hh = 112;
      const waist = hw * 0.84;

      const traceFullBoard = () => {
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.bezierCurveTo(hw * 1.06, -hh, hw * 1.04, -hh * 0.6, waist, 0);
        ctx.bezierCurveTo(hw * 1.04, hh * 0.6, hw * 1.06, hh, 0, hh);
        ctx.bezierCurveTo(-hw * 1.06, hh, -hw * 1.04, hh * 0.6, -waist, 0);
        ctx.bezierCurveTo(-hw * 1.04, -hh * 0.6, -hw * 1.06, -hh, 0, -hh);
        ctx.closePath();
      };

      // Deck gradient (nose points toward -Y / downhill on screen)
      traceFullBoard();
      const deckGrad = ctx.createLinearGradient(0, hh, 0, -hh);
      deckGrad.addColorStop(0, pal.boardTop);
      deckGrad.addColorStop(0.32, pal.boardMid1);
      deckGrad.addColorStop(0.7, pal.boardMid2);
      deckGrad.addColorStop(1, pal.boardTip);
      ctx.fillStyle = deckGrad;
      ctx.fill();

      ctx.save();
      traceFullBoard();
      ctx.clip();

      ctx.fillStyle = pal.boardChevron;
      ctx.beginPath();
      ctx.moveTo(-hw - 4, -hh * 0.34);
      ctx.lineTo(0, -hh * 0.62);
      ctx.lineTo(hw + 4, -hh * 0.34);
      ctx.lineTo(hw + 4, -hh * 0.48);
      ctx.lineTo(0, -hh * 0.76);
      ctx.lineTo(-hw - 4, -hh * 0.48);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
      ctx.beginPath();
      ctx.moveTo(-hw, hh);
      ctx.lineTo(-hw * 0.12, hh);
      ctx.lineTo(0, -hh);
      ctx.lineTo(-hw, -hh);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      traceFullBoard();
      ctx.strokeStyle = "#f1f5f9";
      ctx.lineWidth = 3;
      ctx.stroke();

      // Both bindings visible while spinning mid-air
      for (const [by, ang] of [
        [-hh * 0.32, 0.24],
        [hh * 0.32, -0.14],
      ]) {
        ctx.save();
        ctx.translate(0, by);
        ctx.rotate(ang);
        ctx.fillStyle = "#1e293b";
        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-28, -12, 56, 24, 7);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
      return;
    }

    // Grounded: board nose pivots into carves, turns sideways when edge-braking, and dips when tucking
    const brakeTwist = player.isBraking ? 0.55 : 0;
    const noseAngle = player.boardAngle * 0.38 + player.lean * 0.18 + brakeTwist;
    const tuckDrop = player.isTucking ? 16 : 0;
    const bounceDrop =
      player.landingBounceTimer > 0
        ? Math.sin((player.landingBounceTimer / 0.22) * Math.PI) * 14
        : 0;

    const anchorX = viewWidth * 0.5 + player.lean * 38 * scale;
    const anchorY = viewHeight + 28 * scale + tuckDrop + bounceDrop;

    ctx.save();
    ctx.translate(anchorX, anchorY);
    ctx.rotate(noseAngle);
    ctx.scale(scale, scale);

    const hw = 48;
    const noseLen = 148;

    const traceNose = () => {
      ctx.beginPath();
      ctx.moveTo(-hw * 0.88, 25);
      ctx.bezierCurveTo(-hw * 1.04, -noseLen * 0.45, -hw * 1.02, -noseLen * 0.98, 0, -noseLen);
      ctx.bezierCurveTo(hw * 1.02, -noseLen * 0.98, hw * 1.04, -noseLen * 0.45, hw * 0.88, 25);
      ctx.closePath();
    };

    // Subtle lifted sidewall edge when leaning into a carve
    if (Math.abs(player.lean) > 0.12) {
      ctx.save();
      ctx.translate(-player.lean * 7, 3);
      traceNose();
      ctx.fillStyle = "#0f172a";
      ctx.fill();
      ctx.restore();
    }

    // Snowboard deck gradient matching player's palette
    traceNose();
    const deckGrad = ctx.createLinearGradient(0, 20, 0, -noseLen);
    deckGrad.addColorStop(0, pal.boardTop);
    deckGrad.addColorStop(0.35, pal.boardMid1);
    deckGrad.addColorStop(0.7, pal.boardMid2);
    deckGrad.addColorStop(1, pal.boardTip);
    ctx.fillStyle = deckGrad;
    ctx.fill();

    // Clipped deck graphics & glossy alpine sheen
    ctx.save();
    traceNose();
    ctx.clip();

    // Signature alpine chevron on nose
    ctx.fillStyle = pal.boardChevron;
    ctx.beginPath();
    ctx.moveTo(-hw - 4, -noseLen * 0.42);
    ctx.lineTo(0, -noseLen * 0.72);
    ctx.lineTo(hw + 4, -noseLen * 0.42);
    ctx.lineTo(hw + 4, -noseLen * 0.56);
    ctx.lineTo(0, -noseLen * 0.86);
    ctx.lineTo(-hw - 4, -noseLen * 0.56);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.beginPath();
    ctx.moveTo(-hw, 25);
    ctx.lineTo(-hw * 0.12, 25);
    ctx.lineTo(0, -noseLen);
    ctx.lineTo(-hw, -noseLen);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Brushed steel edge rim
    traceNose();
    ctx.strokeStyle = "#f1f5f9";
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Front binding peek at the very bottom
    ctx.save();
    ctx.translate(0, -16);
    ctx.rotate(0.24);
    ctx.fillStyle = "#1e293b";
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-34, -14, 68, 28, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  drawFloatingCallouts(ctx, particles, viewWidth, viewHeight) {
    if (!particles?.floatingTexts?.length) return;

    ctx.save();
    const baseX = viewWidth * 0.5;
    const baseY = viewHeight * 0.28;

    const count = particles.floatingTexts.length;
    particles.floatingTexts.forEach((ft, idx) => {
      const t = ft.life / ft.maxLife;
      const alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.font = '800 18px "Rubik", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
      const stackOffset = (count - 1 - idx) * 28;
      const y = baseY - t * 36 - stackOffset;
      ctx.strokeText(ft.text, baseX, y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, baseX, y);
    });
    ctx.restore();
  }

  drawFpvOffscreenIndicator(ctx, cam, remote, localPlayer) {
    if (!remote.isActiveOnMountain()) return;

    const dx = remote.worldX - cam.camX;
    const dy = remote.worldY - cam.camY;
    const depth = dx * cam.sinYaw + dy * cam.cosYaw;
    const lateral = dx * cam.cosYaw - dy * cam.sinYaw;

    // Check if already cleanly visible on-screen in FPV
    if (depth >= cam.nearClip) {
      const p = this.project(cam, remote.worldX, remote.worldY, remote.airHeight || 0);
      if (
        p &&
        p.sx >= 12 &&
        p.sx <= cam.viewWidth - 12 &&
        p.sy >= 12 &&
        p.sy <= cam.viewHeight - 12
      ) {
        return;
      }
    }

    const { viewWidth, viewHeight, cx, horizonY } = cam;
    const edgePad = 20;
    let ex;
    let ey;
    let arrowAngle;

    if (depth < cam.nearClip) {
      // Teammate is behind us (uphill) — place dot along bottom edge shifted left/right by lateral offset!
      const normLat = Math.max(-1, Math.min(1, lateral / 260));
      ex = Math.max(edgePad + 24, Math.min(viewWidth - edgePad - 24, cx + normLat * (viewWidth * 0.4)));
      ey = viewHeight - edgePad;
      arrowAngle = Math.PI * 0.5;
    } else {
      // Ahead but outside left/right frustum — place on left or right screen edge near horizon!
      const isRight = lateral >= 0;
      ex = isRight ? viewWidth - edgePad : edgePad;
      ey = Math.max(96, Math.min(viewHeight - 96, horizonY + 40));
      arrowAngle = isRight ? 0 : Math.PI;
    }

    const distMeters = Math.max(
      1,
      Math.round(Math.hypot(remote.worldX - localPlayer.worldX, remote.worldY - localPlayer.worldY) / 18)
    );
    const pal = remote.palette || getPlayerPalette(1);
    const dotRadius = 8.5;

    ctx.save();

    // Soft glow
    ctx.fillStyle = pal.dot;
    ctx.globalAlpha = remote.crashed ? 0.18 : 0.28;
    ctx.beginPath();
    ctx.arc(ex, ey, dotRadius + 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Outward pointer chevron
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(arrowAngle);
    ctx.fillStyle = pal.dot;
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

    // Main colored dot
    ctx.fillStyle = remote.crashed ? "#64748b" : pal.dot;
    ctx.beginPath();
    ctx.arc(ex, ey, dotRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Distance pill tucked inward
    const labelX = Math.max(30, Math.min(viewWidth - 30, ex - Math.cos(arrowAngle) * 26));
    const labelY = Math.max(18, Math.min(viewHeight - 18, ey - Math.sin(arrowAngle) * 24));
    const distText = `${distMeters}m`;
    ctx.font = '700 10px "Rubik", system-ui, sans-serif';
    const tw = ctx.measureText(distText).width;
    ctx.fillStyle = "rgba(15, 23, 42, 0.74)";
    ctx.beginPath();
    ctx.roundRect(labelX - (tw + 10) / 2, labelY - 8, tw + 10, 16, 999);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(distText, labelX, labelY + 0.5);

    ctx.restore();
  }
}
