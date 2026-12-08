export class UI {
  constructor() {
    this.scoreElement = document.getElementById("scoreValue");
    this.bestScoreElement = document.getElementById("bestScoreValue");
    this.distanceElement = document.getElementById("distanceValue");
    this.speedElement = document.getElementById("speedValue");
    this.speedFillElement = document.getElementById("speedBarFill");
    this.steerIndicator = document.getElementById("steerIndicator");
    this.videoContainer = document.getElementById("videoContainer");

    this.gameOverElement = document.getElementById("gameOver");
    this.finalScoreElement = document.getElementById("finalScore");
    this.finalDistanceElement = document.getElementById("finalDistance");
    this.finalTopSpeedElement = document.getElementById("finalTopSpeed");
    this.finalCloseCallsElement = document.getElementById("finalCloseCalls");
    this.newBestBadge = document.getElementById("newBestBadge");

    this.instructionModal = document.getElementById("instructionModal");
    this.cameraStatusElement = document.getElementById("cameraStatus");
    this.tiltControlBox = document.getElementById("tiltControlBox");
    this.keyboardControlBox = document.getElementById("keyboardControlBox");
    this.tiltModeButton = document.getElementById("tiltModeButton");
    this.confirmCameraButton = document.getElementById("confirmInstructions");
    this.keyboardModeButton = document.getElementById("keyboardModeButton");
    this.restartHintElement = document.getElementById("restartHint");

    this.tiltControlsElement = document.getElementById("tiltControls");
    this.tiltGaugeThumb = document.getElementById("tiltGaugeThumb");
    this.touchBrakeButton = document.getElementById("touchBrakeButton");
    this.touchTuckButton = document.getElementById("touchTuckButton");
    this.recenterTiltButton = document.getElementById("recenterTiltButton");
    this.recenterFeedbackTimer = null;

    this.countdownElement = document.getElementById("countdown");
    this.countdownPrompt = document.getElementById("countdownPrompt");
    this.countdownText = document.getElementById("countdownText");
    this.waitingMessage = document.getElementById("waitingMessage");
    this.restartButton = document.getElementById("restartButton");
    this.switchModeButton = document.getElementById("switchModeButton");
  }

  updateHUD({ score, bestScore, distanceMeters, speedKmh, speedRatio, stateLabel, poseInput, tiltInput }) {
    if (this.scoreElement) {
      this.scoreElement.textContent = score.toLocaleString();
    }
    if (this.bestScoreElement) {
      this.bestScoreElement.textContent = bestScore.toLocaleString();
    }
    if (this.distanceElement) {
      this.distanceElement.textContent = `${distanceMeters} m`;
    }
    if (this.speedElement) {
      this.speedElement.textContent = `${speedKmh}`;
    }
    if (this.speedFillElement) {
      const pct = Math.max(4, Math.min(100, Math.round(speedRatio * 100)));
      this.speedFillElement.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
      this.speedFillElement.dataset.tier =
        speedRatio > 0.76 ? "fast" : speedRatio > 0.45 ? "mid" : "cruise";
    }
    if (this.steerIndicator) {
      this.steerIndicator.textContent = stateLabel;
    }
    if (this.videoContainer && poseInput) {
      this.videoContainer.classList.toggle("carve-left", Boolean(poseInput.leftActive && !poseInput.brake));
      this.videoContainer.classList.toggle("carve-right", Boolean(poseInput.rightActive && !poseInput.brake));
      this.videoContainer.classList.toggle("carve-brake", Boolean(poseInput.brake));
    }
    if (this.tiltGaugeThumb && tiltInput) {
      const clampedSteer = Math.max(-1, Math.min(1, tiltInput.steer || 0));
      const offsetPx = clampedSteer * 56;
      this.tiltGaugeThumb.style.transform = `translateX(${offsetPx.toFixed(1)}px)`;
      this.tiltGaugeThumb.dataset.state = tiltInput.direction || "none";
    }
    if (this.touchBrakeButton && tiltInput) {
      this.touchBrakeButton.classList.toggle("active", Boolean(tiltInput.brake));
    }
    if (this.touchTuckButton && tiltInput) {
      this.touchTuckButton.classList.toggle("active", Boolean(tiltInput.tuck));
    }
  }

  setCameraVisible(visible) {
    if (this.videoContainer) {
      this.videoContainer.classList.toggle("hidden", !visible);
    }
  }

  setTiltControlsVisible(visible) {
    if (this.tiltControlsElement) {
      this.tiltControlsElement.classList.toggle("hidden", !visible);
    }
  }

  applyDeviceMode(mobile) {
    if (this.tiltControlBox) {
      this.tiltControlBox.classList.toggle("hidden", !mobile);
    }
    if (this.tiltModeButton) {
      this.tiltModeButton.classList.toggle("hidden", !mobile);
    }
    if (this.keyboardControlBox) {
      this.keyboardControlBox.classList.toggle("hidden", mobile);
    }
    if (this.keyboardModeButton) {
      this.keyboardModeButton.classList.toggle("hidden", mobile);
    }
    if (this.restartHintElement) {
      this.restartHintElement.classList.toggle("hidden", mobile);
    }
    this.setPrimaryMode(mobile ? "tilt" : "camera");
  }

  setPrimaryMode(mode) {
    if (!this.tiltModeButton || !this.confirmCameraButton) return;
    const tiltPrimary = mode === "tilt";
    this.tiltModeButton.classList.toggle("btn-primary", tiltPrimary);
    this.tiltModeButton.classList.toggle("btn-secondary", !tiltPrimary);
    this.confirmCameraButton.classList.toggle("btn-primary", !tiltPrimary);
    this.confirmCameraButton.classList.toggle("btn-secondary", tiltPrimary);
  }

  setTiltButtonEnabled(enabled, label) {
    if (!this.tiltModeButton) return;
    this.tiltModeButton.disabled = !enabled;
    if (label) {
      this.tiltModeButton.textContent = label;
    }
  }

  flashRecentered() {
    if (!this.recenterTiltButton) return;
    if (this.recenterFeedbackTimer) {
      clearTimeout(this.recenterFeedbackTimer);
    }
    this.recenterTiltButton.textContent = "Centered!";
    this.recenterFeedbackTimer = setTimeout(() => {
      if (this.recenterTiltButton) {
        this.recenterTiltButton.textContent = "Re-center Tilt";
      }
      this.recenterFeedbackTimer = null;
    }, 800);
  }

  setCameraStatus(message, isError = false) {
    if (!this.cameraStatusElement) return;
    this.cameraStatusElement.textContent = message;
    this.cameraStatusElement.classList.toggle("status-error", isError);
  }

  setCameraButtonEnabled(enabled, label) {
    if (!this.confirmCameraButton) return;
    this.confirmCameraButton.disabled = !enabled;
    if (label) {
      this.confirmCameraButton.textContent = label;
    }
  }

  showGameOver({ score, distanceMeters, topSpeedKmh, closeCalls, isNewBest }) {
    if (this.finalScoreElement) this.finalScoreElement.textContent = score.toLocaleString();
    if (this.finalDistanceElement) this.finalDistanceElement.textContent = `${distanceMeters} m`;
    if (this.finalTopSpeedElement) this.finalTopSpeedElement.textContent = `${topSpeedKmh} km/h`;
    if (this.finalCloseCallsElement) this.finalCloseCallsElement.textContent = `${closeCalls}`;
    if (this.newBestBadge) {
      this.newBestBadge.classList.toggle("hidden", !isNewBest);
    }
    if (this.gameOverElement) {
      this.gameOverElement.classList.remove("hidden");
    }
  }

  hideGameOver() {
    if (this.gameOverElement) {
      this.gameOverElement.classList.add("hidden");
    }
  }

  showInstructions() {
    if (this.instructionModal) {
      this.instructionModal.classList.remove("hidden");
    }
  }

  hideInstructions() {
    if (this.instructionModal) {
      this.instructionModal.classList.add("hidden");
    }
  }

  showCountdown(promptText) {
    if (this.countdownPrompt && promptText) {
      this.countdownPrompt.textContent = promptText;
    }
    if (this.countdownElement) {
      this.countdownElement.classList.remove("hidden");
    }
  }

  hideCountdown() {
    if (this.countdownElement) {
      this.countdownElement.classList.add("hidden");
    }
  }

  updateCountdown(value) {
    if (this.countdownText) {
      this.countdownText.textContent = value;
    }
  }

  showWaitingMessage(text = "Waiting for player in camera view...") {
    if (this.waitingMessage) {
      this.waitingMessage.textContent = text;
      this.waitingMessage.classList.remove("invisible");
    }
  }

  hideWaitingMessage() {
    if (this.waitingMessage) {
      this.waitingMessage.classList.add("invisible");
    }
  }

  bindHoldButton(button, onChange) {
    if (!button || !onChange) return;

    const release = () => onChange(false);

    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (button.setPointerCapture) {
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
      }
      onChange(true);
    });
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  }

  setupButtons({
    onStartTilt,
    onStartCamera,
    onStartKeyboard,
    onRestart,
    onSwitchMode,
    onTouchBrakeChange,
    onTouchTuckChange,
    onRecenterTilt,
  }) {
    if (this.tiltModeButton && onStartTilt) {
      this.tiltModeButton.addEventListener("click", onStartTilt);
    }
    if (this.confirmCameraButton && onStartCamera) {
      this.confirmCameraButton.addEventListener("click", onStartCamera);
    }
    if (this.keyboardModeButton && onStartKeyboard) {
      this.keyboardModeButton.addEventListener("click", onStartKeyboard);
    }
    if (this.restartButton && onRestart) {
      this.restartButton.addEventListener("click", onRestart);
    }
    if (this.switchModeButton && onSwitchMode) {
      this.switchModeButton.addEventListener("click", onSwitchMode);
    }
    this.bindHoldButton(this.touchBrakeButton, onTouchBrakeChange);
    this.bindHoldButton(this.touchTuckButton, onTouchTuckChange);
    if (this.recenterTiltButton && onRecenterTilt) {
      this.recenterTiltButton.addEventListener("click", () => {
        onRecenterTilt();
        this.flashRecentered();
      });
    }
  }
}
