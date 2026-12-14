import { Player } from "./Player.js";
import { RemotePlayer } from "./RemotePlayer.js";
import { ObstacleManager } from "./Obstacles.js";
import { Terrain } from "./Terrain.js";
import { ParticleSystem } from "./Particles.js";
import { FirstPersonRenderer } from "./FirstPersonRenderer.js";
import { UI } from "./UI.js";
import { PoseController } from "./PoseController.js";
import { TiltController } from "./TiltController.js";
import { WakeLockManager } from "./WakeLockManager.js";
import { MultiplayerManager, readJoinCodeFromURL } from "./MultiplayerManager.js";
import { isMobile } from "./device.js";

const BEST_SCORE_KEY = "snowboard_pose_best_score_v2";
const VIEW_MODE_KEY = "snowboard_pose_view_mode_v1";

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
    this.remotePlayers = new Map();
    this.obstacleManager = null;
    this.particles = new ParticleSystem();
    this.fpvRenderer = new FirstPersonRenderer();
    this.poseController = null;
    this.tiltController = new TiltController();
    this.isMobile = isMobile();
    this.wakeLock = new WakeLockManager(this.isMobile);

    // Camera view mode: "topdown" or "fpv" (persisted in localStorage)
    let savedView = "topdown";
    try {
      const stored = localStorage.getItem(VIEW_MODE_KEY);
      if (stored === "fpv" || stored === "topdown") savedView = stored;
    } catch {
      // Ignore storage errors
    }
    this.viewMode = savedView;

    // Multiplayer session manager
    this.multiplayer = new MultiplayerManager({
      onPlayersChanged: (players) => this.handlePlayersChanged(players),
      onPlayerJoined: (player) => this.handlePlayerJoined(player),
      onPlayerLeft: (player) => this.handlePlayerLeft(player),
      onRemoteState: (summary, state) => this.handleRemoteState(summary, state),
      onRemoteCrash: (summary, state) => this.handleRemoteCrash(summary, state),
      onRunStarted: ({ player }) => {
        if (!this.gameStarted) {
          this.ui.showMultiplayerToast(`${player.name} dropped in!`, player.color);
        }
      },
    });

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
    this.slopeTier = 0; // 0: Green, 1: Blue (180m), 2: Black (450m), 3: Double Black (950m)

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
    this.hostMultiplayerRoom = this.hostMultiplayerRoom.bind(this);
    this.joinMultiplayerRoom = this.joinMultiplayerRoom.bind(this);
    this.leaveMultiplayerRoom = this.leaveMultiplayerRoom.bind(this);
    this.shareNativeLink = this.shareNativeLink.bind(this);
    this.toggleViewMode = this.toggleViewMode.bind(this);
    this.setViewMode = this.setViewMode.bind(this);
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
    this.ui.setViewMode(this.viewMode);
    this.ui.setPlayerNameValue(this.multiplayer.getLocalName());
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
      onHostRoom: this.hostMultiplayerRoom,
      onJoinRoom: this.joinMultiplayerRoom,
      onLeaveRoom: this.leaveMultiplayerRoom,
      onNativeShare: this.shareNativeLink,
      onNameChange: (name) => this.multiplayer.setLocalName(name),
      onToggleView: this.toggleViewMode,
      onSelectViewMode: this.setViewMode,
    });

    // If opened via a shared join link (?join=CODE), join the room automatically
    const urlJoinCode = readJoinCodeFromURL();
    if (urlJoinCode) {
      this.joinMultiplayerRoom(urlJoinCode);
    }

    // Initialize Pose Controller asynchronously so keyboard/tilt modes are immediately available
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

  hostMultiplayerRoom() {
    const result = this.multiplayer.hostRoom();
    if (!result.ok) {
      this.ui.setMultiplayerError(result.error);
      return;
    }
    this.syncRoomUI();
    this.ui.showMultiplayerToast(`Room ${result.code} created — share code or link!`, this.multiplayer.getLocalSummary().color);
  }

  joinMultiplayerRoom(rawCode) {
    const result = this.multiplayer.joinRoom(rawCode, { isHost: false });
    if (!result.ok) {
      this.ui.setMultiplayerError(result.error);
      return;
    }
    this.syncRoomUI();
    this.ui.showMultiplayerToast(`Joined room ${result.code}!`, this.multiplayer.getLocalSummary().color);
  }

  leaveMultiplayerRoom() {
    this.multiplayer.leaveRoom();
    this.remotePlayers.clear();
    this.ui.setMultiplayerRoomState({ active: false, roomCode: null, shareLink: "" });
    this.ui.updateMultiplayerRoster([], false);
    if (this.player) {
      this.player.setColorIndex(0);
    }
    if (this.obstacleManager) {
      this.obstacleManager.setSeed(this.multiplayer.getMountainSeed());
      this.syncObstaclesForView();
    }
    this.draw();
  }

  async shareNativeLink() {
    if (!this.multiplayer.active || typeof navigator.share !== "function") return;
    const code = this.multiplayer.roomCode;
    const url = this.multiplayer.getShareLink();
    try {
      await navigator.share({
        title: "Snowboard Pose — Join my slope!",
        text: `Shred down the mountain with me! Join code: ${code}`,
        url,
      });
    } catch {
      // User dismissed share sheet
    }
  }

  setViewMode(mode) {
    const next = mode === "fpv" ? "fpv" : "topdown";
    if (this.viewMode === next) return;
    this.viewMode = next;
    try {
      localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // Ignore storage errors
    }
    this.ui.setViewMode(next);
    if (this.player && this.obstacleManager) {
      this.syncObstaclesForView();
      this.draw();
    }
  }

  toggleViewMode() {
    this.setViewMode(this.viewMode === "fpv" ? "topdown" : "fpv");
  }

  syncObstaclesForView() {
    if (!this.player || !this.obstacleManager) return;
    const { cameraX, cameraY } = this.player.getCamera();
    if (this.viewMode === "fpv") {
      this.obstacleManager.syncVisibleObstacles(cameraX, cameraY, {
        extendedHorizon: true,
        focusX: this.player.worldX,
        focusY: this.player.worldY,
      });
    } else {
      this.obstacleManager.syncVisibleObstacles(cameraX, cameraY);
    }
  }

  syncRoomUI() {
    this.ui.setMultiplayerRoomState({
      active: this.multiplayer.active,
      roomCode: this.multiplayer.roomCode,
      shareLink: this.multiplayer.getShareLink(),
    });
    this.ui.updateMultiplayerRoster(
      this.multiplayer.getAllPlayers(),
      this.multiplayer.active,
      this.multiplayer.connectionState
    );

    if (this.player) {
      this.player.setColorIndex(this.multiplayer.localColorIndex);
    }
    if (this.obstacleManager) {
      this.obstacleManager.setSeed(this.multiplayer.getMountainSeed());
      this.syncObstaclesForView();
    }
    this.draw();
  }

  handlePlayersChanged(players) {
    this.ui.updateMultiplayerRoster(
      players,
      this.multiplayer.active,
      this.multiplayer.connectionState
    );

    if (this.player) {
      this.player.setColorIndex(this.multiplayer.localColorIndex);
    }

    // Keep RemotePlayer metadata synced with latest slot/color/name/status
    const activeIds = new Set();
    for (const summary of players) {
      if (summary.isLocal) continue;
      activeIds.add(summary.id);
      let remote = this.remotePlayers.get(summary.id);
      if (!remote) {
        remote = new RemotePlayer(summary);
        this.remotePlayers.set(summary.id, remote);
      } else {
        remote.updateSummary(summary);
      }
    }

    for (const id of this.remotePlayers.keys()) {
      if (!activeIds.has(id)) {
        this.remotePlayers.delete(id);
        this.terrain?.removeRiderTracks(id);
      }
    }
  }

  handlePlayerJoined(player) {
    if (!this.remotePlayers.has(player.id)) {
      this.remotePlayers.set(player.id, new RemotePlayer(player));
    }
    this.ui.showMultiplayerToast(`${player.name} joined the slope!`, player.color);
  }

  handlePlayerLeft(player) {
    this.remotePlayers.delete(player.id);
    this.terrain?.removeRiderTracks(player.id);
    this.ui.showMultiplayerToast(`${player.name} left the slope`, "#64748b");
  }

  handleRemoteState(summary, state) {
    let remote = this.remotePlayers.get(summary.id);
    if (!remote) {
      remote = new RemotePlayer(summary);
      this.remotePlayers.set(summary.id, remote);
    }
    remote.applyNetworkState(summary, state);
  }

  handleRemoteCrash(summary, state) {
    if (!this.player || !this.gameStarted) return;
    const { cameraX, cameraY } = this.player.getCamera();
    const sx = state.worldX - cameraX;
    const sy = state.worldY - cameraY;
    if (sx >= -60 && sx <= this.viewWidth + 60 && sy >= -60 && sy <= this.viewHeight + 60) {
      this.particles.emitCrashBurst(sx, sy);
      this.particles.addFloatingText(sx, sy - 30, `${summary.name} WIPED OUT!`, summary.color);
    }
  }

  isTypingInInput() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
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

    if (!this.player) {
      this.player = new Player(
        this.viewWidth,
        this.viewHeight,
        this.multiplayer.localColorIndex
      );
    } else {
      this.player.handleResize(this.viewWidth, this.viewHeight);
    }

    const { cameraX, cameraY } = this.player.getCamera();

    if (!this.terrain) {
      this.terrain = new Terrain(this.viewWidth, this.viewHeight);
      this.terrain.setCamera(cameraX, cameraY);
    } else {
      this.terrain.handleResize(this.viewWidth, this.viewHeight);
      this.terrain.setCamera(cameraX, cameraY);
    }

    if (!this.obstacleManager) {
      this.obstacleManager = new ObstacleManager(
        this.viewWidth,
        this.viewHeight,
        this.multiplayer.getMountainSeed()
      );
    } else {
      this.obstacleManager.handleResize(this.viewWidth, this.viewHeight);
    }
    this.syncObstaclesForView();

    this.draw();
  }

  handleKeyDown(e) {
    if (this.isTypingInInput()) return;

    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") this.keys.left = true;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") this.keys.right = true;
    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W" || e.key === " ") this.keys.up = true;
    if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") this.keys.down = true;
    if (!e.repeat && (e.key === "v" || e.key === "V")) {
      this.toggleViewMode();
    }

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
    this.multiplayer.setLocalStatus("lobby", { score: this.score, distanceMeters: Math.floor(this.distanceTraveled / 18) });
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

    if (this.multiplayer.active) {
      this.multiplayer.setLocalStatus("countdown", { score: 0, distanceMeters: 0 });
      this.multiplayer.announceRunStart(this.multiplayer.round);
    }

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
      const prompt =
        this.multiplayer.active && this.multiplayer.getRemoteCount() > 0
          ? `Dropping in with ${this.multiplayer.getRemoteCount() + 1} riders!`
          : "Get ready to drop in!";
      this.ui.showCountdown(prompt);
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
    this.slopeTier = 0; // 0: Green, 1: Blue (180m), 2: Black (450m), 3: Double Black (950m)
    this.gameOver = false;
    this.shakeTimer = 0;
    this.shakeMagnitude = 0;
    this.sprayAccum = 0;

    // Fresh solo seed per run; shared deterministic room seed in multiplayer
    const seed = this.multiplayer.active
      ? this.multiplayer.getMountainSeed()
      : Math.floor(Math.random() * 1e9);

    const spawn = this.multiplayer.computeSpawnPosition();

    this.player = new Player(
      this.viewWidth,
      this.viewHeight,
      this.multiplayer.localColorIndex
    );
    this.player.setWorldPosition(spawn.worldX, spawn.worldY, {
      spawnShield: spawn.joinedMidRun ? 2.2 : 0,
    });

    const { cameraX, cameraY } = this.player.getCamera();

    this.terrain = new Terrain(this.viewWidth, this.viewHeight);
    this.terrain.reset(cameraX, cameraY);

    this.obstacleManager = new ObstacleManager(this.viewWidth, this.viewHeight, seed);
    this.syncObstaclesForView();

    this.particles.reset();
    this.fpvRenderer.reset();
  }

  startGameLoop() {
    const isTiltMode = this.controlMode === "tilt";
    this.stopLoop(isTiltMode);
    this.resetWorldEntities();
    this.gameStarted = true;
    this.gameOver = false;
    this.ui.hideGameOver();

    if (this.multiplayer.active) {
      this.multiplayer.setLocalStatus("riding", { score: 0, distanceMeters: 0 });
      this.broadcastLocalRiderState(true);
    }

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

  broadcastLocalRiderState(force = false) {
    if (!this.multiplayer.active || !this.player) return;
    this.multiplayer.broadcastRiderState(
      {
        worldX: this.player.worldX,
        worldY: this.player.worldY,
        vx: this.player.vx,
        vy: this.player.vy,
        boardAngle: this.player.boardAngle,
        lean: this.player.lean,
        speedRatio: this.player.speedRatio,
        carveIntensity: this.player.carveIntensity,
        isBraking: this.player.isBraking,
        isTucking: this.player.isTucking,
        crashed: this.player.crashed,
        crashTimer: this.player.crashTimer,
        crashSpin: this.player.crashSpin,
        airHeight: this.player.airHeight,
        spinAngle: this.player.spinAngle,
        score: this.score,
        distanceMeters: Math.floor(this.distanceTraveled / 18),
      },
      force
    );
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

    const sensorSteer = tiltInput ? tiltInput.steer : poseInput.steer;
    const sensorBrake = tiltInput ? tiltInput.brake : poseInput.brake;
    const sensorTuck = tiltInput ? tiltInput.tuck : false;

    const steer = keySteer !== 0 ? keySteer : sensorSteer;
    const brake = this.keys.up || sensorBrake;
    const tuck = (this.keys.down || sensorTuck) && !brake;

    return { steer, brake, tuck, poseInput, tiltInput };
  }

  getControlLabel(input) {
    if (this.player?.isAirborne) {
      const spinDeg = this.player.getCurrentSpinDegrees();
      if (spinDeg >= 180) return `AIRBORNE • ${spinDeg}°`;
      return "BIG AIR!";
    }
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

    // 1. Update local rider physics
    const landingEvent = this.player.update(input, dt, this.distanceTraveled);
    const { moveX, moveY } = this.player.getMovement();
    const { cameraX, cameraY } = this.player.getCamera();

    // 2. Update terrain, shared deterministic obstacles & ramps, and remote riders
    this.terrain.update(cameraX, cameraY, moveX, moveY, this.player, dt);
    this.syncObstaclesForView();

    for (const remote of this.remotePlayers.values()) {
      if (!remote.isActiveOnMountain()) continue;
      remote.update(dt);

      // Record carved tracks in the snow for grounded remote teammates (pause cleanly while airborne)
      if (!remote.crashed) {
        if ((remote.airHeight || 0) > 4) {
          this.terrain.breakRiderTrack(remote.id);
        } else {
          this.terrain.recordTrackPoint(
            remote.id,
            remote.worldX,
            remote.worldY,
            remote.boardAngle,
            remote.carveIntensity,
            remote.lean,
            remote.speedRatio
          );

          // Emit carve powder spray when remote teammate is carving on-screen
          if (
            remote.carveIntensity > 0.22 &&
            remote.speedRatio > 0.1 &&
            remote.isOnScreen(cameraX, cameraY, this.viewWidth, this.viewHeight, 40)
          ) {
            remote.sprayAccum += dt * (14 + remote.carveIntensity * 30);
            while (remote.sprayAccum >= 1) {
              remote.sprayAccum -= 1;
              this.particles.emitCarveSpray(
                remote.worldX - cameraX,
                remote.worldY - cameraY + 4,
                remote.boardAngle,
                remote.lean,
                remote.speedRatio,
                remote.carveIntensity
              );
            }
          }
        }
      }
    }

    if (!this.gameOver) {
      this.distanceTraveled += moveY;

      // Announce progressive alpine slope difficulty milestones
      const distMetersNow = this.distanceTraveled / 18;
      if (this.slopeTier === 0 && distMetersNow >= 180) {
        this.slopeTier = 1;
        this.particles.addFloatingText(this.player.x, this.player.y - 44, "■ BLUE RUN — PICKING UP SPEED!", "#0284c7");
      } else if (this.slopeTier === 1 && distMetersNow >= 450) {
        this.slopeTier = 2;
        this.particles.addFloatingText(this.player.x, this.player.y - 44, "◆ BLACK DIAMOND!", "#0f172a");
      } else if (this.slopeTier === 2 && distMetersNow >= 950) {
        this.slopeTier = 3;
        this.particles.addFloatingText(this.player.x, this.player.y - 44, "◆◆ DOUBLE BLACK!", "#dc2626");
      }

      // Check snow ramp launch
      const ramp = this.obstacleManager.checkRampLaunch(this.player);
      if (ramp) {
        this.player.triggerJump(ramp.power);
        this.terrain.breakRiderTrack("local");
        this.particles.emitJumpTakeoff(this.player.x, this.player.y);
        this.particles.addFloatingText(
          this.player.x,
          this.player.y - 36,
          ramp.isBig ? "BIG BOOTER!" : "AIR TIME!",
          "#f59e0b"
        );
        this.broadcastLocalRiderState(true);
      }

      // Handle touchdown trick & Big Air scoring
      if (landingEvent) {
        const airBonus = Math.round(45 + landingEvent.airTime * 40);
        const spinDeg = landingEvent.spinDegrees;
        const spinBonus =
          spinDeg >= 720
            ? 350 + ((spinDeg - 720) / 180) * 120
            : spinDeg >= 540
            ? 240
            : spinDeg >= 360
            ? 150
            : spinDeg >= 180
            ? 75
            : 0;
        const totalJumpBonus = airBonus + spinBonus;
        this.bonusScore += totalJumpBonus;

        const trickLabel =
          spinDeg >= 720
            ? `${spinDeg}° MEGA SPIN! +${totalJumpBonus}`
            : spinDeg >= 180
            ? `${spinDeg}° SPIN! +${totalJumpBonus}`
            : `BIG AIR! +${totalJumpBonus}`;

        this.particles.emitLandingBurst(
          this.player.x,
          this.player.y,
          Math.min(1.6, landingEvent.peakHeight / 90)
        );
        this.particles.addFloatingText(
          this.player.x,
          this.player.y - 32,
          trickLabel,
          spinDeg >= 360 ? "#ea580c" : "#0284c7"
        );

        if (!this.prefersReducedMotion) {
          this.shakeTimer = 0.14;
          this.shakeMagnitude = 3.5;
        }
        this.broadcastLocalRiderState(true);
      }

      // Emit snow spray particles proportional to carving edge bite & speed (only while on snow)
      const sprayIntensity = this.player.carveIntensity;
      if (!this.player.isAirborne && sprayIntensity > 0.18 && this.player.speed > 90) {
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

      // 3. Check collisions, airborne obstacle clears & near-miss bonuses
      const invulnerable = this.player.spawnShieldTimer > 0;
      const collisionResult = this.obstacleManager.checkCollisions(this.player, invulnerable);

      if (collisionResult.clearedObstacles?.length > 0) {
        for (const obs of collisionResult.clearedObstacles) {
          this.bonusScore += 35;
          this.particles.addFloatingText(
            this.player.x,
            this.player.y - this.player.airHeight * 0.72 - 30,
            "CLEARED! +35",
            "#10b981"
          );
        }
      }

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

    // Stream local rider kinematics to teammates (~20Hz)
    this.broadcastLocalRiderState(false);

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

    if (this.multiplayer.active) {
      this.multiplayer.setLocalStatus("crashed", {
        score: this.score,
        distanceMeters: Math.floor(this.distanceTraveled / 18),
      });
      this.broadcastLocalRiderState(true);
    }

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
      if (this.multiplayer.active) {
        this.ui.updateMultiplayerRoster(this.multiplayer.getAllPlayers(), true);
      }
      this.ui.showGameOver(summary);
    }, 450);
  }

  draw() {
    if (!this.player || !this.terrain || !this.obstacleManager) return;

    const ctx = this.ctx;
    const { cameraX, cameraY } = this.player.getCamera();

    ctx.save();

    // Optional impact screen shake
    if (this.shakeTimer > 0) {
      const decay = this.shakeTimer / 0.36;
      const sx = (Math.random() - 0.5) * 2 * this.shakeMagnitude * decay;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMagnitude * decay;
      ctx.translate(sx, sy);
    }

    if (this.viewMode === "fpv") {
      this.fpvRenderer.draw(ctx, {
        player: this.player,
        terrain: this.terrain,
        obstacleManager: this.obstacleManager,
        particles: this.particles,
        remotePlayers: this.multiplayer.active ? this.remotePlayers : null,
        viewWidth: this.viewWidth,
        viewHeight: this.viewHeight,
      });
      ctx.restore();
      return;
    }

    // 1. Snow terrain, elevation contours, moguls, piste markers, carved tracks
    this.terrain.drawGround(ctx);

    // 1b. Sculpted snow kicker ramps mounted on the slope
    this.obstacleManager.drawRamps(ctx, cameraX, cameraY);

    // 2. Ground shadows for all obstacles (drawn beneath entities & snow spray)
    this.obstacleManager.drawShadows(ctx, cameraX, cameraY);

    // 3. Snow powder spray & close-call popups behind/around boards
    this.particles.draw(ctx);

    // 4. Depth-sorted trees, boulders, local snowboarder, and all visible remote snowboarders
    const allRiders = [this.player];
    for (const remote of this.remotePlayers.values()) {
      if (remote.isActiveOnMountain()) {
        allRiders.push(remote);
      }
    }
    this.obstacleManager.drawDepthSorted(ctx, cameraX, cameraY, allRiders);

    // 5. Atmospheric falling snow, high-speed wind streaks, alpine vignette
    this.terrain.drawAtmosphere(ctx, this.player.speedRatio);

    ctx.restore();

    // 6. Off-screen multiplayer edge indicators (colored dots on screen edges, unshaken)
    if (this.multiplayer.active && this.remotePlayers.size > 0) {
      for (const remote of this.remotePlayers.values()) {
        remote.drawOffscreenIndicator(
          ctx,
          cameraX,
          cameraY,
          this.viewWidth,
          this.viewHeight,
          this.player.worldX,
          this.player.worldY
        );
      }
    }
  }

  restart() {
    this.clearTimers();
    this.stopLoop();
    this.ui.hideGameOver();
    this.startPreGameSequence();
  }
}
