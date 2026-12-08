import { isMobile } from "./device.js";

/**
 * Phone accelerometer / orientation controller for carving, tucking, and braking.
 *
 * Primary source: DeviceMotionEvent.accelerationIncludingGravity (no gimbal lock
 * at steep viewing angles). Falls back automatically to DeviceOrientationEvent
 * when accelerationIncludingGravity is unavailable (e.g., some emulators/browsers).
 */
export class TiltController {
  constructor() {
    this.isListening = false;
    this.permissionState = "unknown"; // "unknown" | "granted" | "denied" | "unsupported"
    this.activeSource = null; // "motion" | "orientation" | null
    this.hasReceivedData = false;

    // Platform default sign for accelerationIncludingGravity:
    // W3C spec (Android) reports proper acceleration (+Z when flat face-up).
    // iOS Safari reports inverted gravity (-Z when flat face-up).
    this.isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    this.gravitySign = this.isIOS ? -1 : 1;

    // Calibration state (angles in degrees)
    this.baseRollDeg = 0;
    this.basePitchDeg = 42; // Comfortable default handheld angle
    this.isCalibrating = false;
    this.calRollSum = 0;
    this.calPitchSum = 0;
    this.calSamples = 0;

    // Latest raw angles (degrees)
    this.rawRollDeg = 0;
    this.rawPitchDeg = 42;

    // Tuning parameters (degrees)
    this.rollDeadzoneDeg = 3.5;
    this.rollMaxDeg = 26;
    this.pitchTuckThresholdDeg = 16;
    this.pitchBrakeThresholdDeg = 15;

    // Low-pass filtered values
    this.smoothedSteer = 0;
    this.smoothedPitchDelta = 0;

    // Optional on-screen touch button overrides
    this.touchBrake = false;
    this.touchTuck = false;

    this.latestInput = {
      steer: 0,
      brake: false,
      tuck: false,
      direction: "none",
      rollDeg: 0,
      pitchDeltaDeg: 0,
      hasSensorData: false,
    };

    this.handleDeviceMotion = this.handleDeviceMotion.bind(this);
    this.handleDeviceOrientation = this.handleDeviceOrientation.bind(this);
  }

  static isSupported() {
    return (
      typeof window !== "undefined" &&
      ("DeviceMotionEvent" in window || "DeviceOrientationEvent" in window)
    );
  }

  static isMobileDevice() {
    return isMobile();
  }

  /**
   * Must be called directly inside a user gesture (click/tap handler) on iOS 13+.
   * Returns { granted: boolean, reason?: string }.
   */
  async requestPermission() {
    if (!TiltController.isSupported()) {
      this.permissionState = "unsupported";
      return {
        granted: false,
        reason: "Motion sensors are not supported on this browser.",
      };
    }

    if (!window.isSecureContext && window.location.hostname !== "localhost") {
      return {
        granted: false,
        reason:
          "Phone motion sensors require HTTPS. Open this page over HTTPS to use tilt controls.",
      };
    }

    let motionResult = null;
    let orientationResult = null;

    try {
      if (
        typeof DeviceMotionEvent !== "undefined" &&
        typeof DeviceMotionEvent.requestPermission === "function"
      ) {
        motionResult = await DeviceMotionEvent.requestPermission();
      }
      if (
        motionResult !== "granted" &&
        typeof DeviceOrientationEvent !== "undefined" &&
        typeof DeviceOrientationEvent.requestPermission === "function"
      ) {
        orientationResult = await DeviceOrientationEvent.requestPermission();
      }
    } catch (error) {
      console.warn("Motion sensor permission request failed:", error);
      this.permissionState = "denied";
      return {
        granted: false,
        reason:
          "Motion sensor access was blocked. Allow Motion & Orientation Access in browser settings.",
      };
    }

    const explicitlyDenied =
      (motionResult === "denied" && orientationResult !== "granted") ||
      (orientationResult === "denied" && motionResult !== "granted");

    if (explicitlyDenied) {
      this.permissionState = "denied";
      return {
        granted: false,
        reason:
          "Motion permission was denied. Enable Motion & Orientation access and try again.",
      };
    }

    this.permissionState = "granted";
    return { granted: true };
  }

  getScreenAngle() {
    if (
      typeof screen !== "undefined" &&
      screen.orientation &&
      typeof screen.orientation.angle === "number"
    ) {
      return ((screen.orientation.angle % 360) + 360) % 360;
    }
    if (typeof window.orientation === "number") {
      return ((window.orientation % 360) + 360) % 360;
    }
    return 0;
  }

  startTracking() {
    if (this.isListening) return;
    this.isListening = true;
    this.hasReceivedData = false;
    this.activeSource = null;
    this.smoothedSteer = 0;
    this.smoothedPitchDelta = 0;

    if ("DeviceMotionEvent" in window) {
      window.addEventListener("devicemotion", this.handleDeviceMotion);
    }
    if ("DeviceOrientationEvent" in window) {
      window.addEventListener("deviceorientation", this.handleDeviceOrientation);
    }
  }

  stopTracking() {
    if (!this.isListening) return;
    this.isListening = false;
    this.isCalibrating = false;
    this.touchBrake = false;
    this.touchTuck = false;

    window.removeEventListener("devicemotion", this.handleDeviceMotion);
    window.removeEventListener("deviceorientation", this.handleDeviceOrientation);

    this.smoothedSteer = 0;
    this.smoothedPitchDelta = 0;
    this.latestInput = {
      steer: 0,
      brake: false,
      tuck: false,
      direction: "none",
      rollDeg: 0,
      pitchDeltaDeg: 0,
      hasSensorData: this.hasReceivedData,
    };
  }

  /**
   * Begins averaging incoming sensor readings to establish a neutral hand position.
   */
  beginCalibration() {
    this.isCalibrating = true;
    this.calRollSum = 0;
    this.calPitchSum = 0;
    this.calSamples = 0;
  }

  /**
   * Locks in the averaged neutral roll & pitch from calibration (or latest reading).
   */
  finishCalibration() {
    if (this.calSamples > 0) {
      this.baseRollDeg = this.calRollSum / this.calSamples;
      this.basePitchDeg = this.calPitchSum / this.calSamples;
    } else if (this.hasReceivedData) {
      this.baseRollDeg = this.rawRollDeg;
      this.basePitchDeg = this.rawPitchDeg;
    }
    // Clamp baseline roll so starting slightly tilted doesn't bias steering heavily
    this.baseRollDeg = Math.max(-18, Math.min(18, this.baseRollDeg));
    this.isCalibrating = false;
    this.smoothedSteer = 0;
    this.smoothedPitchDelta = 0;
  }

  /**
   * Instant one-tap recenter while playing.
   */
  recenter() {
    if (!this.hasReceivedData) return;
    this.baseRollDeg = Math.max(-18, Math.min(18, this.rawRollDeg));
    this.basePitchDeg = this.rawPitchDeg;
    this.smoothedSteer = 0;
    this.smoothedPitchDelta = 0;
  }

  setTouchBrake(active) {
    this.touchBrake = Boolean(active);
    this.syncOutput();
  }

  setTouchTuck(active) {
    this.touchTuck = Boolean(active);
    this.syncOutput();
  }

  handleDeviceMotion(event) {
    const acc = event.accelerationIncludingGravity;
    if (!acc || (acc.x === null && acc.y === null && acc.z === null)) return;

    const ax = Number(acc.x) || 0;
    const ay = Number(acc.y) || 0;
    const az = Number(acc.z) || 0;
    const mag = Math.hypot(ax, ay, az);
    if (mag < 2.0) return; // Ignore near-zero / invalid readings

    const angle = this.getScreenAngle();

    // Map device axes into screen axes (screenRight, screenUp, screenOut)
    let rawRight = ax;
    let rawUp = ay;
    if (angle === 90) {
      rawRight = -ay;
      rawUp = ax;
    } else if (angle === 270) {
      rawRight = ay;
      rawUp = -ax;
    } else if (angle === 180) {
      rawRight = -ax;
      rawUp = -ay;
    }

    // Auto-verify gravity sign during calibration or first reading:
    // When holding a phone upright-ish, W3C proper acceleration along screenUp is positive.
    if (!this.hasReceivedData || this.isCalibrating) {
      if (Math.abs(rawUp) > 2.5) {
        this.gravitySign = rawUp > 0 ? 1 : -1;
      } else if (Math.abs(az) > 5.0) {
        this.gravitySign = az > 0 ? 1 : -1;
      }
    }

    const sx = (rawRight * this.gravitySign) / mag;
    const sy = (rawUp * this.gravitySign) / mag;
    const sz = (az * this.gravitySign) / mag;

    // Roll left/right in degrees: positive = tilted right (right edge down)
    const clampedNegSx = Math.max(-1, Math.min(1, -sx));
    const rollDeg = (Math.asin(clampedNegSx) * 180) / Math.PI;

    // Pitch in degrees: 0 = vertical, +90 = flat face-up
    const pitchDeg = (Math.atan2(sz, sy) * 180) / Math.PI;

    this.activeSource = "motion";
    this.processAngles(rollDeg, pitchDeg);
  }

  handleDeviceOrientation(event) {
    // Prefer accelerometer gravity vector once motion events are flowing
    if (this.activeSource === "motion") return;
    if (event.gamma === null || event.beta === null) return;

    const beta = Number(event.beta) || 0; // Front-to-back tilt [-180, 180]
    const gamma = Number(event.gamma) || 0; // Left-to-right tilt [-90, 90]
    const angle = this.getScreenAngle();

    let rollDeg = gamma;
    let pitchDeg = 90 - beta; // Match motion pitch convention (0=vertical, 90=flat)

    if (angle === 90) {
      rollDeg = beta;
      pitchDeg = 90 + gamma;
    } else if (angle === 270) {
      rollDeg = -beta;
      pitchDeg = 90 - gamma;
    } else if (angle === 180) {
      rollDeg = -gamma;
      pitchDeg = 90 + beta;
    }

    this.activeSource = "orientation";
    this.processAngles(rollDeg, pitchDeg);
  }

  processAngles(rollDeg, pitchDeg) {
    this.hasReceivedData = true;
    this.rawRollDeg = rollDeg;
    this.rawPitchDeg = pitchDeg;

    if (this.isCalibrating) {
      this.calRollSum += rollDeg;
      this.calPitchSum += pitchDeg;
      this.calSamples += 1;
    }

    // Relative roll & pitch from calibrated neutral position
    const relRoll = rollDeg - this.baseRollDeg;
    const relPitch = pitchDeg - this.basePitchDeg;

    // Apply deadzone and smooth non-linear response curve for precise small carves
    let targetSteer = 0;
    const absRoll = Math.abs(relRoll);
    if (absRoll > this.rollDeadzoneDeg) {
      const normalized = Math.min(
        1,
        (absRoll - this.rollDeadzoneDeg) /
          (this.rollMaxDeg - this.rollDeadzoneDeg)
      );
      // Gentle quadratic blend keeps fine dodging super controlled while full tilt carves hard
      const curved = normalized * (0.65 + 0.35 * normalized);
      targetSteer = Math.sign(relRoll) * curved;
    }

    // Exponential smoothing (~60Hz sensor rate)
    this.smoothedSteer = this.smoothedSteer * 0.62 + targetSteer * 0.38;
    if (Math.abs(this.smoothedSteer) < 0.03) this.smoothedSteer = 0;

    this.smoothedPitchDelta = this.smoothedPitchDelta * 0.72 + relPitch * 0.28;

    this.syncOutput(relRoll);
  }

  syncOutput(relRoll = this.rawRollDeg - this.baseRollDeg) {
    // Pitching top of phone forward (away/flatter -> positive delta) = Speed Tuck
    // Pulling top of phone back (toward user/upright -> negative delta) = Edge Brake
    const pitchBrake = this.smoothedPitchDelta < -this.pitchBrakeThresholdDeg;
    const pitchTuck = this.smoothedPitchDelta > this.pitchTuckThresholdDeg;

    const brake = this.touchBrake || pitchBrake;
    const tuck = !brake && (this.touchTuck || pitchTuck);

    let direction = "none";
    if (brake) direction = "brake";
    else if (tuck) direction = "tuck";
    else if (this.smoothedSteer < -0.15) direction = "left";
    else if (this.smoothedSteer > 0.15) direction = "right";

    this.latestInput = {
      steer: this.smoothedSteer,
      brake,
      tuck,
      direction,
      rollDeg: relRoll,
      pitchDeltaDeg: this.smoothedPitchDelta,
      hasSensorData: this.hasReceivedData,
    };
  }

  getLatestInput() {
    return this.latestInput;
  }
}
