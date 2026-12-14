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

    // Camera view mode controls (Top-Down vs First-Person)
    this.viewToggleButton = document.getElementById("viewToggleButton");
    this.viewToggleLabel = document.getElementById("viewToggleLabel");
    this.viewTopDownOption = document.getElementById("viewTopDownOption");
    this.viewFpvOption = document.getElementById("viewFpvOption");

    // Multiplayer UI elements
    this.mpDisclosure = document.getElementById("mpDisclosure");
    this.mpSummaryBadge = document.getElementById("mpSummaryBadge");
    this.playerNameInput = document.getElementById("playerNameInput");
    this.localColorDot = document.getElementById("localColorDot");
    this.mpSetupView = document.getElementById("mpSetupView");
    this.mpRoomView = document.getElementById("mpRoomView");
    this.mpErrorText = document.getElementById("mpErrorText");
    this.hostRoomButton = document.getElementById("hostRoomButton");
    this.joinRoomForm = document.getElementById("joinRoomForm");
    this.joinCodeInput = document.getElementById("joinCodeInput");
    this.roomCodeDisplay = document.getElementById("roomCodeDisplay");
    this.shareLinkValue = document.getElementById("shareLinkValue");
    this.nativeShareButton = document.getElementById("nativeShareButton");
    this.leaveRoomButton = document.getElementById("leaveRoomButton");
    this.mpPresenceDot = document.getElementById("mpPresenceDot");
    this.mpPresenceStatus = document.getElementById("mpPresenceStatus");
    this.lobbyRoster = document.getElementById("lobbyRoster");

    // In-game Squad HUD & Toast
    this.squadHud = document.getElementById("squadHud");
    this.hudRoomCode = document.getElementById("hudRoomCode");
    this.hudSquadDots = document.getElementById("hudSquadDots");
    this.mpToast = document.getElementById("mpToast");
    this.mpToastDot = document.getElementById("mpToastDot");
    this.mpToastText = document.getElementById("mpToastText");
    this.toastTimer = null;

    // Game Over Squad Standings
    this.mpStandings = document.getElementById("mpStandings");
    this.mpStandingsList = document.getElementById("mpStandingsList");

    // Copy button state (Invoker Commands + accessible role="status" feedback)
    this.copyTimers = new WeakMap();
    this.lastCopyAnnouncement = "";
    this.initCopyCommands();
  }

  initCopyCommands() {
    const legacyCopy = (text) => {
      const previousFocus = document.activeElement;
      const field = Object.assign(document.createElement("textarea"), { value: text });
      field.setAttribute("readonly", "");
      field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
      document.body.append(field);
      field.select();
      try {
        return document.execCommand("copy");
      } finally {
        field.remove();
        previousFocus?.focus?.({ preventScroll: true });
      }
    };

    const reportCopy = (button, ok) => {
      const tip = button.nextElementSibling;
      clearTimeout(this.copyTimers.get(button));
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");

      let message = ok ? "Copied!" : "Copy failed";
      if (message === this.lastCopyAnnouncement) {
        message += "\u00A0";
      }
      this.lastCopyAnnouncement = message;

      if (tip) tip.textContent = "";
      void button.offsetWidth;
      button.setAttribute(ok ? "data-copied" : "data-failed", "");
      requestAnimationFrame(() => {
        if (tip) tip.textContent = message;
      });

      this.copyTimers.set(
        button,
        setTimeout(() => {
          button.removeAttribute("data-copied");
          button.removeAttribute("data-failed");
          if (tip) tip.textContent = "";
        }, 2000)
      );
    };

    const performCopy = async (button, target) => {
      if (!button || !target) return;
      const text = target.matches("input, textarea")
        ? target.value.trim()
        : target.innerText.trim();
      if (!text) return;

      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else if (!legacyCopy(text)) {
          throw new Error("Copy failed");
        }
        reportCopy(button, true);
      } catch {
        if (legacyCopy(text)) {
          reportCopy(button, true);
        } else {
          reportCopy(button, false);
        }
      }
    };

    // Register either native Invoker Commands OR fallback click delegation, never both
    if ("CommandEvent" in window) {
      document.addEventListener(
        "command",
        (event) => {
          if (event.command === "--copy") {
            performCopy(event.source, event.target);
          }
        },
        true
      );
    } else {
      document.addEventListener("click", (event) => {
        if (event.defaultPrevented) return;
        const button = event.target.closest('button[command="--copy"]');
        if (!button) return;
        const target = document.getElementById(button.getAttribute("commandfor"));
        if (target) {
          performCopy(button, target);
        }
      });
    }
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

  setPlayerNameValue(name) {
    if (this.playerNameInput) {
      this.playerNameInput.value = name || "";
    }
  }

  setMultiplayerError(message) {
    if (!this.mpErrorText) return;
    if (!message) {
      this.mpErrorText.textContent = "";
      this.mpErrorText.classList.add("hidden");
    } else {
      this.mpErrorText.textContent = message;
      this.mpErrorText.classList.remove("hidden");
    }
  }

  setMultiplayerRoomState({ active, roomCode, shareLink }) {
    this.setMultiplayerError("");

    if (this.mpSetupView) {
      this.mpSetupView.classList.toggle("hidden", active);
    }
    if (this.mpRoomView) {
      this.mpRoomView.classList.toggle("hidden", !active);
    }
    if (this.squadHud) {
      this.squadHud.classList.toggle("hidden", !active);
    }

    if (this.mpDisclosure && active) {
      this.mpDisclosure.open = true;
    }

    if (this.mpSummaryBadge) {
      if (active && roomCode) {
        this.mpSummaryBadge.textContent = `Room ${roomCode}`;
        this.mpSummaryBadge.classList.add("is-active");
      } else {
        this.mpSummaryBadge.textContent = "Invite / Join";
        this.mpSummaryBadge.classList.remove("is-active");
      }
    }

    if (active && roomCode) {
      if (this.roomCodeDisplay) this.roomCodeDisplay.textContent = roomCode;
      if (this.hudRoomCode) this.hudRoomCode.textContent = roomCode;
      if (this.shareLinkValue) this.shareLinkValue.value = shareLink || "";
      if (this.nativeShareButton) {
        const canNativeShare = typeof navigator.share === "function";
        this.nativeShareButton.classList.toggle("hidden", !canNativeShare);
      }
    } else {
      if (this.joinCodeInput) this.joinCodeInput.value = "";
      if (this.shareLinkValue) this.shareLinkValue.value = "";
    }
  }

  formatStatusLabel(status) {
    if (status === "riding") return "Shredding";
    if (status === "countdown") return "Dropping in";
    if (status === "crashed") return "Wiped Out";
    return "Ready";
  }

  updateMultiplayerRoster(players, active, connectionState = "connected") {
    const localPlayer = players.find((p) => p.isLocal);
    if (this.localColorDot) {
      const dotColor = active && localPlayer ? localPlayer.color : "#f97316";
      this.localColorDot.style.backgroundColor = dotColor;
      this.localColorDot.style.boxShadow = `0 0 0 2px ${dotColor}33`;
    }

    if (!active) {
      if (this.lobbyRoster) this.lobbyRoster.replaceChildren();
      if (this.hudSquadDots) this.hudSquadDots.replaceChildren();
      if (this.mpStandings) this.mpStandings.classList.add("hidden");
      return;
    }

    const total = players.length;
    const remoteRiding = players.filter((p) => !p.isLocal && p.status === "riding");

    if (this.mpSummaryBadge && this.roomCodeDisplay) {
      const code = this.roomCodeDisplay.textContent || "";
      this.mpSummaryBadge.textContent =
        total > 1 ? `${total} riders • ${code}` : `Room ${code}`;
      this.mpSummaryBadge.classList.add("is-active");
    }

    if (this.mpPresenceDot) {
      this.mpPresenceDot.classList.toggle("joined", total > 1);
      this.mpPresenceDot.classList.toggle("waiting", total <= 1);
    }

    if (this.mpPresenceStatus) {
      if (connectionState === "connecting") {
        this.mpPresenceStatus.textContent = "Connecting to room…";
      } else if (connectionState === "reconnecting") {
        this.mpPresenceStatus.textContent = "Reconnecting to room…";
      } else if (total <= 1) {
        this.mpPresenceStatus.textContent = "Connected • share code or link for friends to join…";
      } else if (remoteRiding.length > 0) {
        this.mpPresenceStatus.textContent = `${total} riders joined • ${remoteRiding[0].name} is on the slope — drop in to shred together!`;
      } else {
        this.mpPresenceStatus.textContent = `${total} riders joined — choose your controls to drop in!`;
      }
    }

    // 1. Lobby roster pills
    if (this.lobbyRoster) {
      const frag = document.createDocumentFragment();
      for (const p of players) {
        const li = document.createElement("li");
        li.className = `mp-roster-item${p.isLocal ? " is-local" : ""}`;

        const dot = document.createElement("span");
        dot.className = "mp-roster-dot";
        dot.style.backgroundColor = p.color;

        const nameSpan = document.createElement("span");
        nameSpan.textContent = p.isLocal ? `${p.name} (You)` : p.name;

        const stateSpan = document.createElement("span");
        stateSpan.className = `mp-roster-state state-${p.status || "lobby"}`;
        stateSpan.textContent = this.formatStatusLabel(p.status);

        li.append(dot, nameSpan, stateSpan);
        frag.append(li);
      }
      this.lobbyRoster.replaceChildren(frag);
    }

    // 2. Top-center in-game Squad HUD chips
    if (this.hudSquadDots) {
      const frag = document.createDocumentFragment();
      for (const p of players) {
        const chip = document.createElement("span");
        chip.className = `hud-rider-chip${p.status === "crashed" ? " is-crashed" : ""}`;
        chip.title = `${p.name} — ${this.formatStatusLabel(p.status)}`;

        const dot = document.createElement("span");
        dot.className = "hud-rider-dot";
        dot.style.backgroundColor = p.color;

        const label = document.createElement("span");
        label.textContent = p.isLocal ? "You" : p.name;

        chip.append(dot, label);
        frag.append(chip);
      }
      this.hudSquadDots.replaceChildren(frag);
    }

    // 3. Game Over Squad Standings (if visible)
    if (this.mpStandings && this.mpStandingsList) {
      this.mpStandings.classList.toggle("hidden", total <= 1);
      if (total > 1) {
        const sorted = players.slice().sort((a, b) => (b.score || 0) - (a.score || 0));
        const frag = document.createDocumentFragment();
        for (const p of sorted) {
          const li = document.createElement("li");
          li.className = "mp-standing-row";

          const left = document.createElement("span");
          left.className = "mp-standing-left";

          const dot = document.createElement("span");
          dot.className = "mp-roster-dot";
          dot.style.backgroundColor = p.color;

          const nameSpan = document.createElement("span");
          nameSpan.textContent = p.isLocal ? `${p.name} (You)` : p.name;
          left.append(dot, nameSpan);

          const right = document.createElement("span");
          right.className = "mp-standing-right";

          const stateSpan = document.createElement("span");
          stateSpan.className = `mp-roster-state state-${p.status || "lobby"}`;
          stateSpan.textContent = this.formatStatusLabel(p.status);

          const scoreSpan = document.createElement("strong");
          scoreSpan.textContent = `${(p.score || 0).toLocaleString()} pts`;

          right.append(stateSpan, scoreSpan);
          li.append(left, right);
          frag.append(li);
        }
        this.mpStandingsList.replaceChildren(frag);
      }
    }
  }

  showMultiplayerToast(message, color = "#38bdf8") {
    if (!this.mpToast || !this.mpToastText) return;
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    if (this.mpToastDot) {
      this.mpToastDot.style.backgroundColor = color;
    }
    this.mpToastText.textContent = message;
    this.mpToast.classList.add("visible");

    this.toastTimer = setTimeout(() => {
      this.mpToast.classList.remove("visible");
      this.toastTimer = null;
    }, 3200);
  }

  setViewMode(viewMode) {
    const isFpv = viewMode === "fpv";
    if (this.viewToggleButton) {
      this.viewToggleButton.dataset.view = isFpv ? "fpv" : "topdown";
      this.viewToggleButton.setAttribute(
        "aria-label",
        isFpv ? "First-Person view active — switch to Top-Down" : "Top-Down view active — switch to First-Person"
      );
    }
    if (this.viewToggleLabel) {
      this.viewToggleLabel.textContent = isFpv ? "First-Person" : "Top-Down";
    }
    if (this.viewTopDownOption) {
      this.viewTopDownOption.classList.toggle("is-active", !isFpv);
      this.viewTopDownOption.setAttribute("aria-pressed", String(!isFpv));
    }
    if (this.viewFpvOption) {
      this.viewFpvOption.classList.toggle("is-active", isFpv);
      this.viewFpvOption.setAttribute("aria-pressed", String(isFpv));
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
    onHostRoom,
    onJoinRoom,
    onLeaveRoom,
    onNativeShare,
    onNameChange,
    onToggleView,
    onSelectViewMode,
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

    if (this.hostRoomButton && onHostRoom) {
      this.hostRoomButton.addEventListener("click", onHostRoom);
    }
    if (this.joinRoomForm && onJoinRoom) {
      this.joinRoomForm.addEventListener("submit", (e) => {
        e.preventDefault();
        onJoinRoom(this.joinCodeInput ? this.joinCodeInput.value : "");
      });
    }
    if (this.joinCodeInput) {
      this.joinCodeInput.addEventListener("input", () => {
        this.joinCodeInput.value = this.joinCodeInput.value
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");
        this.setMultiplayerError("");
      });
    }
    if (this.leaveRoomButton && onLeaveRoom) {
      this.leaveRoomButton.addEventListener("click", onLeaveRoom);
    }
    if (this.nativeShareButton && onNativeShare) {
      this.nativeShareButton.addEventListener("click", onNativeShare);
    }
    if (this.playerNameInput && onNameChange) {
      this.playerNameInput.addEventListener("input", () => {
        onNameChange(this.playerNameInput.value);
      });
    }
    if (this.viewToggleButton && onToggleView) {
      this.viewToggleButton.addEventListener("click", (e) => {
        e.currentTarget.blur();
        onToggleView();
      });
    }
    if (this.viewTopDownOption && onSelectViewMode) {
      this.viewTopDownOption.addEventListener("click", () => onSelectViewMode("topdown"));
    }
    if (this.viewFpvOption && onSelectViewMode) {
      this.viewFpvOption.addEventListener("click", () => onSelectViewMode("fpv"));
    }
  }
}
