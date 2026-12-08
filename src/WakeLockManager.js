/**
 * Keeps the mobile screen awake during active gameplay using the Screen Wake Lock API.
 * Automatically re-acquires the lock if the browser releases it on tab switch / visibility change.
 */
export class WakeLockManager {
  constructor(enabled = true) {
    this.enabled = Boolean(enabled);
    this.shouldHold = false;
    this.sentinel = null;
    this.requestInFlight = false;

    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
    this.handleUserGesture = this.handleUserGesture.bind(this);

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
      document.addEventListener("pointerdown", this.handleUserGesture, { passive: true });
    }
  }

  static isSupported() {
    return (
      typeof navigator !== "undefined" &&
      "wakeLock" in navigator &&
      typeof navigator.wakeLock?.request === "function"
    );
  }

  async acquire() {
    if (!this.enabled || !this.shouldHold) return false;
    if (!WakeLockManager.isSupported()) return false;
    if (this.sentinel && !this.sentinel.released) return true;
    if (this.requestInFlight) return false;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return false;
    }

    this.requestInFlight = true;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      // If disabled while the request was pending, release immediately
      if (!this.shouldHold) {
        await sentinel.release().catch(() => {});
        return false;
      }

      this.sentinel = sentinel;
      sentinel.addEventListener("release", () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
        }
      });
      return true;
    } catch (error) {
      // Expected in Low Power Mode, non-HTTPS contexts, or restricted WebViews
      console.debug("Screen Wake Lock unavailable:", error?.message || error);
      return false;
    } finally {
      this.requestInFlight = false;
    }
  }

  enable() {
    if (!this.enabled) return;
    this.shouldHold = true;
    this.acquire();
  }

  async disable() {
    this.shouldHold = false;
    if (!this.sentinel) return;

    const current = this.sentinel;
    this.sentinel = null;
    try {
      if (!current.released) {
        await current.release();
      }
    } catch {
      // Ignore release errors if already released by the OS
    }
  }

  handleVisibilityChange() {
    if (document.visibilityState === "visible" && this.shouldHold) {
      this.acquire();
    }
  }

  handleUserGesture() {
    if (this.shouldHold && (!this.sentinel || this.sentinel.released)) {
      this.acquire();
    }
  }

  dispose() {
    this.disable();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
      document.removeEventListener("pointerdown", this.handleUserGesture);
    }
  }
}
