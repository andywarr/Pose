export class ParticleSystem {
  constructor() {
    this.particles = [];
    this.floatingTexts = [];
    this.maxParticles = 260;
  }

  reset() {
    this.particles = [];
    this.floatingTexts = [];
  }

  emitCarveSpray(x, y, boardAngle, lean, speedRatio, intensity) {
    // Emit crisp two-tone powder spray off the downhill biting edge of the snowboard
    const count = Math.min(8, Math.ceil(intensity * (2.2 + speedRatio * 5)));
    const sprayDir = lean >= 0 ? -1 : 1; // Spray flies outward from the carved edge

    // Perpendicular outward vector + slight upward trail relative to rider
    const perpX = Math.cos(boardAngle) * sprayDir;
    const perpY = Math.sin(boardAngle) * sprayDir;
    const backX = -Math.sin(boardAngle);
    const backY = -Math.cos(boardAngle);

    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) {
        this.particles.shift();
      }

      const spread = (Math.random() - 0.5) * 0.95;
      const alongBoard = (Math.random() - 0.5) * 30;
      const launchSpeed = (50 + speedRatio * 145 + intensity * 95) * (0.65 + Math.random() * 0.65);

      const roll = Math.random();
      const isShadowPuff = roll < 0.38;
      const isMist = roll >= 0.38 && roll < 0.72;

      this.particles.push({
        x: x + Math.sin(boardAngle) * alongBoard + perpX * 9,
        y: y + Math.cos(boardAngle) * alongBoard + perpY * 9,
        vx: (perpX * 0.9 + backX * 0.52 + spread * 0.42) * launchSpeed,
        vy: (perpY * 0.9 + backY * 0.52 + spread * 0.42) * launchSpeed,
        size: isShadowPuff ? 5.5 + Math.random() * 7 : isMist ? 4.5 + Math.random() * 6 : 2.2 + Math.random() * 3.4,
        growth: isShadowPuff ? 19 : isMist ? 15 : 1.5,
        life: 0,
        maxLife: isShadowPuff ? 0.46 + Math.random() * 0.24 : isMist ? 0.38 + Math.random() * 0.22 : 0.3 + Math.random() * 0.2,
        color: isShadowPuff
          ? "rgba(156, 200, 234,"
          : isMist
          ? "rgba(255, 255, 255,"
          : "rgba(186, 224, 250,",
        alpha: isShadowPuff ? 0.48 : isMist ? 0.85 : 0.92,
      });
    }
  }

  emitJumpTakeoff(x, y) {
    for (let i = 0; i < 16; i++) {
      if (this.particles.length >= this.maxParticles) {
        this.particles.shift();
      }
      const spread = (Math.random() - 0.5) * 1.4;
      const spd = 55 + Math.random() * 115;
      const isMist = i % 2 === 0;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 24,
        y: y + 6 + (Math.random() - 0.5) * 8,
        vx: Math.sin(spread) * spd,
        vy: -Math.cos(spread) * spd * 0.55 - 25,
        size: isMist ? 5 + Math.random() * 6 : 2.2 + Math.random() * 3.2,
        growth: isMist ? 16 : 2,
        life: 0,
        maxLife: 0.34 + Math.random() * 0.22,
        color: isMist ? "rgba(255, 255, 255," : "rgba(186, 224, 250,",
        alpha: isMist ? 0.85 : 0.9,
      });
    }
  }

  emitLandingBurst(x, y, intensity = 1) {
    const count = Math.min(34, Math.round(18 + intensity * 12));
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) {
        this.particles.shift();
      }
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const spd = (55 + Math.random() * 115) * (0.85 + intensity * 0.25);
      const isCloud = i % 2 === 0;
      this.particles.push({
        x: x + Math.cos(ang) * 8,
        y: y + Math.sin(ang) * 5,
        vx: Math.cos(ang) * spd * 1.15,
        vy: Math.sin(ang) * spd * 0.65,
        size: isCloud ? 6.5 + Math.random() * 8 : 2.4 + Math.random() * 3.4,
        growth: isCloud ? 22 : 1.5,
        life: 0,
        maxLife: isCloud ? 0.45 + Math.random() * 0.25 : 0.32 + Math.random() * 0.2,
        color: isCloud ? "rgba(255, 255, 255," : "rgba(176, 214, 244,",
        alpha: isCloud ? 0.8 : 0.9,
      });
    }
  }

  emitCrashBurst(x, y) {
    for (let i = 0; i < 42; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 220;
      const isCloud = i % 2 === 0;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: isCloud ? 8 + Math.random() * 12 : 2.5 + Math.random() * 4.5,
        growth: isCloud ? 28 : 0,
        life: 0,
        maxLife: isCloud ? 0.7 + Math.random() * 0.4 : 0.45 + Math.random() * 0.35,
        color: isCloud ? "rgba(255, 255, 255," : "rgba(195, 224, 248,",
        alpha: isCloud ? 0.75 : 0.95,
      });
    }
  }

  addFloatingText(x, y, text, color = "#0284c7") {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0,
      maxLife: 1.05,
    });
  }

  update(moveX, moveY, dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }

      // Move in world space + drag
      p.x += p.vx * dt - moveX;
      p.y += p.vy * dt - moveY;
      p.vx *= Math.pow(0.08, dt);
      p.vy *= Math.pow(0.08, dt);
      p.size += p.growth * dt;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dt;
      ft.y -= 42 * dt;
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  draw(ctx) {
    ctx.save();
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      const alpha = p.alpha * (1 - t) * (1 - t);
      ctx.fillStyle = `${p.color} ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.5, p.size), 0, Math.PI * 2);
      ctx.fill();
    }

    for (const ft of this.floatingTexts) {
      const t = ft.life / ft.maxLife;
      const alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.font = '700 15px "Rubik", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }
}
