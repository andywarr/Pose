/**
 * Detects whether the app is running on a mobile device (phone/tablet).
 */
export function isMobile() {
  if (typeof navigator === "undefined") return false;

  if (
    navigator.userAgentData &&
    typeof navigator.userAgentData.mobile === "boolean" &&
    navigator.userAgentData.mobile
  ) {
    return true;
  }

  const ua = navigator.userAgent || "";
  if (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)
  ) {
    return true;
  }

  // iPadOS 13+ Safari reports MacIntel with multi-touch support
  if (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) {
    return true;
  }

  // Fallback for touch-only mobile viewports
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: coarse) and (hover: none)").matches &&
    Math.min(window.innerWidth, window.innerHeight) <= 900
  ) {
    return true;
  }

  return false;
}
