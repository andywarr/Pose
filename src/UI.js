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
    this.confirmCameraButton = document.getElementById("confirmInstructions");
    this.keyboardModeButton = document.getElementById("keyboardModeButton");

    this.countdownElement = document.getElementById("countdown");
    this.countdownPrompt = document.getElementById("countdownPrompt");
    this.countdownText = document.getElementById("countdownText");
    this.waitingMessage = document.getElementById("waitingMessage");
    this.restartButton = document.getElementById("restartButton");
    this.switchModeButton = document.getElementById("switchModeButton");
  }

  updateHUD({ score, bestScore, distanceMeters, speedKmh, speedRatio, stateLabel, poseInput }) {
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
  }

  setCameraVisible(visible) {
    if (this.videoContainer) {
      this.videoContainer.classList.toggle("hidden", !visible);
    }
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

  setupButtons({ onStartCamera, onStartKeyboard, onRestart, onSwitchMode }) {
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
  }
}
