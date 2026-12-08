import "@tensorflow/tfjs-backend-webgl";
import { Game } from "./Game.js";

document.addEventListener("DOMContentLoaded", () => {
  const game = new Game("gameCanvas", "video");
  game.initialize().catch((error) => {
    console.error("Game initialization failed:", error);
  });
});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js", { scope: "./", updateViaCache: "none" })
      .then((registration) => {
        registration.update().catch(() => {});
      })
      .catch((error) => {
        console.debug("Service worker registration skipped:", error);
      });
  });
}
