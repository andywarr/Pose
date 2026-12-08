import { Player } from "./Player.js";
import { ObstacleManager } from "./Obstacles.js";
import { Terrain } from "./Terrain.js";
import { ParticleSystem } from "./Particles.js";
import { UI } from "./UI.js";
import { PoseController } from "./PoseController.js";
import { TiltController } from "./TiltController.js";
import { WakeLockManager } from "./WakeLockManager.js";
import { isMobile } from "./device.js";

const BEST_SCORE_KEY = "snowboard_pose_best_score_v2";

export class Game {
  constructor(canvasId, videoId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext("2d");
    this.videoElementId = videoId;

    this.ui = new UI();

    // Logical CSS dimensions (with Retina DPR backing scale)
    this.viewWidth = window.innerWidth;
    this.viewHeight = window.innerHeight;
    this.dpr = 1;

    // World & game entities
    this.terrain = null;
    this.player = null;
    this.obstacleManager = null;
    this.particles = new ParticleSystem();
    this.poseController = null;
    this.tiltController = new TiltController();
    this.isMobile = isMobile();
    this.wakeLock = new WakeLockManager(this.isMobile);

    // Control mode: "camera", "tilt" (mobile only), or "keyboard" (desktop only)
    this.controlMode = this.isMobile ? "tilt" : "camera";
    this.cameraReady = false;
    this.keys = {
      left: false,
      right: false,
      up: false,
      down: false,
    };

    // Run stats & state
    this.score = 0;
    this.bonusScore = 0;
    this.bestScore = Number(localStorage.getItem(BEST_SCORE_KEY) || 0);
    this.distanceTraveled = 0;
    this.topSpeedKmh = 0;
    this.closeCalls = 0;

    this.gameOver = false;
    this.gameStarted = false;
    this.gameLoopId = null;
    this.lastFrameTime = 0;

    // Timers & camera effects
    this.poseCheckInterval = null;
    this.countdownInterval = null;
    this.crashOverlayTimeout = null;
    this.shakeTimer = 0;
    this.shakeMagnitude = 0;
    this.sprayAccum = 0;

    this.prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    this.handleResize = this.handleResize.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.gameLoop = this.gameLoop.bind(this);
    this.checkPoseReadiness = this.checkPoseReadiness.bind(this);
    this.startTiltMode = this.startTiltMode.bind(this);
    this.startCameraMode = this.startCameraMode.bind(this);
    this.startKeyboardMode = this.startKeyboardMode.bind(this);
    this.restart = this.restart.bind(this);
    this.openModeSelector = this.openModeSelector.bind(this);
  }

  async initialize() {
    this.handleResize();
    window.addEventListener("resize", this.handleResize);
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);

    // Draw inviting initial mountain scene behind the modal immediately
    this.draw();
    this.syncHUD();

    this.ui.applyDeviceMode(this.isMobile);
    this.ui.showInstructions();
    this.ui.setTiltControlsVisible(false);
    if (this.isMobile && !TiltController.isSupported()) {
      this.ui.setTiltButtonEnabled(false, "Tilt Unavailable");
    }
    this.ui.setCameraButtonEnabled(false, "Loading Camera...");
    this.ui.setCameraStatus(
      this.isMobile
        ? "Tilt mode ready — tap Shred with Tilt, or wait for Pose Cam..."
        : "Initializing webcam & MoveNet pose tracking..."
    );

    this.ui.setupButtons({
      onStartTilt: this.startTiltMode,
      onStartCamera: this.startCameraMode,
      onStartKeyboard: this.startKeyboardMode,
      onRestart: this.restart,
      onSwitchMode: this.openModeSelector,
      onTouchBrakeChange: (active) => this.tiltController.setTouchBrake(active),
      onTouchTuckChange: (active) => this.tiltController.setTouchTuck(active),
      onRecenterTilt: () => this.tiltController.recenter(),
    });

    // Initialize Pose Controller asynchronously so keyboard mode is immediately available too
    const videoWidth = Math.max(180, Math.round(window.innerWidth / 5));
    const videoHeight = Math.max(135, Math.round(window.innerHeight / 5));
    this.poseController = new PoseController(
      this.videoElementId,
      videoWidth,
      videoHeight
    );

    try {
      await this.poseController.initialize();
      this.cameraReady = true;
      this.ui.setCameraButtonEnabled(true, "Shred with Camera");
      this.ui.setCameraStatus("Camera & pose tracker ready!");
    } catch (error) {
      console.warn("Camera/pose initialization unavailable:", error);
      this.cameraReady = false;
      this.ui.setCameraButtonEnabled(false, "Camera Unavailable");
      this.ui.setCameraStatus(
        this.isMobile
          ? "Webcam unavailable or blocked — shred with Phone Tilt!"
          : "Webcam unavailable or blocked — you can still shred with Keyboard Mode!",
        true
      );
      this.ui.setCameraVisible(false);
    }
  }

  handleResize() {
    this.viewWidth = window.innerWidth;
    this.viewHeight = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.viewWidth * this.dpr);
    this.canvas.height = Math.round(this.viewHeight * this.dpr);
    this.canvas.style.width = `${this.viewWidth}px`;
    this.canvas.style.height = `${this.viewHeight}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (!this.terrain) {
      this.terrain = new Terrain(this.viewWidth, this.viewHeight);
    } else {
      this.terrain.handleResize(this.viewWidth, this.viewHeight);
    }

    if (!this.player) {
      this.player = new Player(this.viewWidth, this.viewHeight);
    } else {
      this.player.handleResize(this.viewWidth, this.viewHeight);
    }

    if (!this.obstacleManager) {
      this.obstacleManager = new ObstacleManager(this.viewWidth, this.viewHeight);
    } else {
      this.obstacleManager.handleResize(this.viewWidth, this.viewHeight);
    }

    this.draw();
  }

  handleKeyDown(e) {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") this.keys.left = true;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") this.keys.right = true;
    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W" || e.key === " ") this.keys.up = true;
    if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") this.keys.down = true;

    if (this.gameOver && (e.key === "Enter" || e.key === "r" || e.key === "R")) {
      this.restart();
    }
  }

  handleKeyUp(e) {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") this.keys.left = false;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") this.keys.right = false;
    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W" || e.key === " ") this.keys.up = false;
    if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") this.keys.down = false;
  }

  async startTiltMode() {
    if (!this.isMobile) return;
    const result = await this.tiltController.requestPermission();
    if (!result.granted) {
      this.ui.setCameraStatus(
        result.reason || "Unable to access phone motion sensors.",
        true
      );
      return;
    }

    this.controlMode = "tilt";
    this.ui.setCameraVisible(false);
    this.ui.setTiltControlsVisible(false);
    this.ui.hideInstructions();
    this.startPreGameSequence();
  }

  startCameraMode() {
    if (!this.cameraReady) return;
    this.controlMode = "camera";
    this.ui.setCameraVisible(true);
    this.ui.setTiltControlsVisible(false);
    this.ui.hideInstructions();
    this.startPreGameSequence();
  }

  startKeyboardMode() {
    this.controlMode = "keyboard";
    this.ui.setCameraVisible(false);
    this.ui.setTiltControlsVisible(false);
    this.ui.hideInstructions();
    this.startPreGameSequence();
  }

  openModeSelector() {
    this.clearTimers();
    this.stopLoop();
    this.wakeLock.disable();
    this.ui.setTiltControlsVisible(false);
    this.ui.hideGameOver();
    this.ui.hideCountdown();
    this.ui.showInstructions();
  }

  clearTimers() {
    if (this.poseCheckInterval) {
      clearInterval(this.poseCheckInterval);
      this.poseCheckInterval = null;
    }
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    if (this.crashOverlayTimeout) {
      clearTimeout(this.crashOverlayTimeout);
      this.crashOverlayTimeout = null;
    }
  }

  stopLoop(keepTiltSensor = false) {
    if (this.gameLoopId) {
      cancelAnimationFrame(this.gameLoopId);
      this.gameLoopId = null;
    }
    if (this.poseController) {
      this.poseController.stopTracking();
    }
    if (!keepTiltSensor && this.tiltController) {
      this.tiltController.stopTracking();
    }
  }

  startPreGameSequence() {
    this.clearTimers();
    this.wakeLock.enable();
    this.resetWorldEntities();
    this.draw();
    this.syncHUD();

    if (this.controlMode === "camera" && this.cameraReady) {
      this.ui.showCountdown("Stand in view of the camera");
      this.ui.updateCountdown(3);
      this.ui.showWaitingMessage("Detecting upper body pose...");
      this.poseCheckInterval = setInterval(this.checkPoseReadiness, 400);
    } else if (this.controlMode === "tilt") {
      this.tiltController.startTracking();
      this.tiltController.beginCalibration();
      this.ui.showCountdown("Hold phone steady to calibrate");
      this.ui.updateCountdown(3);
      this.ui.showWaitingMessage("Tilt left / right to carve • tap Re-center anytime");
      this.startCountdown();
    } else {
      this.ui.showCountdown("Get ready to drop in!");
      this.ui.updateCountdown(3);
      this.ui.hideWaitingMessage();
      this.startCountdown();
    }
  }

  async checkPoseReadiness() {
    if (!this.poseController || !this.poseController.isReady()) return;

    const poseData = await this.poseController.getCurrentPose();
    if (!poseData || !poseData.keypoints) return;

    const leftShoulder = poseData.keypoints.find((k) => k.name === "left_shoulder");
    const rightShoulder = poseData.keypoints.find((k) => k.name === "right_shoulder");
    const leftWrist = poseData.keypoints.find((k) => k.name === "left_wrist");
    const rightWrist = poseData.keypoints.find((k) => k.name === "right_wrist");

    const lsReady = leftShoulder?.score > 0.08;
    const rsReady = rightShoulder?.score > 0.08;
    const lwReady = leftWrist?.score > 0.03;
    const rwReady = rightWrist?.score > 0.03;

    if (lsReady && rsReady && lwReady && rwReady) {
      clearInterval(this.poseCheckInterval);
      this.poseCheckInterval = null;
      this.ui.hideWaitingMessage();
      this.startCountdown();
    }
  }

  startCountdown() {
    let count = 3;
    this.ui.updateCountdown(count);

    this.countdownInterval = setInterval(() => {
      count--;
      if (count > 0) {
        this.ui.updateCountdown(count);
      } else {
        clearInterval(this.countdownInterval);
        this.countdownInterval = null;
        this.ui.hideCountdown();
        this.startGameLoop();
      }
    }, 800);
  }

  resetWorldEntities() {
    this.score = 0;
    this.bonusScore = 0;
    this.distanceTraveled = 0;
    this.topSpeedKmh = 0;
    this.closeCalls = 0;
    this.gameOver = false;
    this.shakeTimer = 0;
    this.shakeMagnitude = 0;
    this.sprayAccum = 0;

    this.terrain = new Terrain(this.viewWidth, this.viewHeight);
    this.player = new Player(this.viewWidth, this.viewHeight);
    this.obstacleManager = new ObstacleManager(this.viewWidth, this.viewHeight);
    this.particles.reset();
  }

  startGameLoop() {
    const isTiltMode = this.controlMode === "tilt";
    this.stopLoop(isTiltMode);
    this.resetWorldEntities();
    this.gameStarted = true;
    this.gameOver = false;
    this.ui.hideGameOver();

    if (this.controlMode === "camera" && this.cameraReady) {
      this.poseController.startTracking();
      this.ui.setTiltControlsVisible(false);
    } else if (isTiltMode) {
      this.tiltController.startTracking();
      this.tiltController.finishCalibration();
      this.ui.setTiltControlsVisible(true);
    } else {
      this.ui.setTiltControlsVisible(false);
    }

    this.lastFrameTime = performance.now();
    this.gameLoopId = requestAnimationFrame(this.gameLoop);
  }

  getCombinedInput() {
    const keySteer = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    const poseInput =
      this.controlMode === "camera" && this.poseController
        ? this.poseController.getLatestInput()
        : { steer: 0, brake: false, direction: "none", leftActive: false, rightActive: false };
    const tiltInput =
      this.controlMode === "tilt" && this.tiltController
        ? this.tiltController.getLatestInput()
        : null;

    // Keyboard acts as instant override when pressed; otherwise active sensor mode takes control
    const sensorSteer = tiltInput ? tiltInput.steer : poseInput.steer;
    const sensorBrake = tiltInput ? tiltInput.brake : poseInput.brake;
    const sensorTuck = tiltInput ? tiltInput.tuck : false;

    const steer = keySteer !== 0 ? keySteer : sensorSteer;
    const brake = this.keys.up || sensorBrake;
    const tuck = (this.keys.down || sensorTuck) && !brake;

    return { steer, brake, tuck, poseInput, tiltInput };
  }

  getControlLabel(input) {
    if (input.brake) return "EDGE BRAKE";
    if (input.tuck) return "SPEED TUCK";
    if (input.steer < -0.15) return "◄ CARVE LEFT";
    if (input.steer > 0.15) return "CARVE RIGHT ►";
    return "FALL LINE";
  }

  gameLoop(timestamp) {
    if (!this.gameStarted) return;

    const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastFrameTime) / 1000));
    this.lastFrameTime = timestamp;

    const input = this.getCombinedInput();

    // 1. Update rider physics
    this.player.update(input, dt, this.distanceTraveled);
    const { moveX, moveY } = this.player.getMovement();

    // 2. Update terrain, obstacles, and particles
    this.terrain.update(moveX, moveY, this.player, dt);
    this.obstacleManager.update(moveX, moveY);

    if (!this.gameOver) {
      this.distanceTraveled += moveY;
      this.obstacleManager.spawn(this.distanceTraveled, moveX, moveY);

      // Emit snow spray particles proportional to carving edge bite & speed
      const sprayIntensity = this.player.carveIntensity;
      if (sprayIntensity > 0.18 && this.player.speed > 90) {
        this.sprayAccum += dt * (18 + sprayIntensity * 42);
        while (this.sprayAccum >= 1) {
          this.sprayAccum -= 1;
          this.particles.emitCarveSpray(
            this.player.x,
            this.player.y + 4,
            this.player.boardAngle,
            this.player.lean,
            this.player.speedRatio,
            sprayIntensity
          );
        }
      }

      // 3. Check collisions & near-miss bonuses
      const collisionResult = this.obstacleManager.checkCollisions(this.player);

      if (collisionResult.nearMisses.length > 0) {
        for (const obs of collisionResult.nearMisses) {
          this.closeCalls += 1;
          this.bonusScore += 25;
          this.particles.addFloatingText(
            this.player.x,
            this.player.y - 26,
            "CLOSE CALL! +25",
            "#0284c7"
          );
        }
      }

      if (collisionResult.collided) {
        this.handleCrash();
      }

      // 4. Update run metrics & HUD
      const speedKmh = this.player.getSpeedKmh();
      if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = speedKmh;
      this.score = Math.floor(this.distanceTraveled / 14) + this.bonusScore;
      this.syncHUD(input);
    }

    this.particles.update(moveX, moveY, dt);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    // 5. Render full alpine frame
    this.draw();

    // Keep animating briefly during wipeout so crash explosion & tumble play smoothly
    if (this.gameOver && this.player.crashTimer > 1.15) {
      this.gameStarted = false;
      this.gameLoopId = null;
      return;
    }

    this.gameLoopId = requestAnimationFrame(this.gameLoop);
  }

  syncHUD(input = null) {
    const activeInput = input || {
      steer: 0,
      brake: false,
      tuck: false,
      poseInput: null,
      tiltInput: null,
    };
    const distanceMeters = Math.floor(this.distanceTraveled / 18);
    const liveBest = Math.max(this.bestScore, this.score);

    this.ui.updateHUD({
      score: this.score,
      bestScore: liveBest,
      distanceMeters,
      speedKmh: this.player ? this.player.getSpeedKmh() : 0,
      speedRatio: this.player ? this.player.speedRatio : 0,
      stateLabel: this.getControlLabel(activeInput),
      poseInput: activeInput.poseInput,
      tiltInput: activeInput.tiltInput,
    });
  }

  handleCrash() {
    this.gameOver = true;
    this.player.triggerCrash();
    this.particles.emitCrashBurst(this.player.x, this.player.y);

    if (!this.prefersReducedMotion) {
      this.shakeTimer = 0.36;
      this.shakeMagnitude = 11;
    }

    if (this.poseController) {
      this.poseController.stopTracking();
    }
    if (this.tiltController) {
      this.tiltController.stopTracking();
    }
    this.wakeLock.disable();
    this.ui.setTiltControlsVisible(false);

    const isNewBest = this.score > this.bestScore && this.score > 0;
    if (isNewBest) {
      this.bestScore = this.score;
      localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
    }

    const summary = {
      score: this.score,
      distanceMeters: Math.floor(this.distanceTraveled / 18),
      topSpeedKmh: this.topSpeedKmh,
      closeCalls: this.closeCalls,
      isNewBest,
    };

    // Brief beat so the player sees the snow impact before the modal settles in
    this.crashOverlayTimeout = setTimeout(() => {
      this.ui.showGameOver(summary);
    }, 450);
  }

  draw() {
    const ctx = this.ctx;
    ctx.save();

    // Optional impact screen shake
    if (this.shakeTimer > 0) {
      const decay = this.shakeTimer / 0.36;
      const sx = (Math.random() - 0.5) * 2 * this.shakeMagnitude * decay;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMagnitude * decay;
      ctx.translate(sx, sy);
    }

    // 1. Snow terrain, elevation contours, moguls, piste markers, carved tracks
    this.terrain.drawGround(ctx);

    // 2. Ground shadows for all obstacles (drawn beneath entities & snow spray)
    this.obstacleManager.drawShadows(ctx);

    // 3. Snow powder spray & close-call popups behind/around board
    this.particles.draw(ctx);

    // 4. Depth-sorted trees, boulders, and snowboarder
    this.obstacleManager.drawDepthSorted(ctx, this.player);

    // 5. Atmospheric falling snow, high-speed wind streaks, alpine vignette
    this.terrain.drawAtmosphere(ctx, this.player.speedRatio);

    ctx.restore();
  }

  restart() {
    this.clearTimers();
    this.stopLoop();
    this.ui.hideGameOver();
    this.startPreGameSequence();
  }
}
