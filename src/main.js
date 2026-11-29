import "@tensorflow/tfjs-backend-webgl";
import { Game } from "./Game.js";

document.addEventListener("DOMContentLoaded", () => {
  const game = new Game("gameCanvas", "video");
  game.initialize().catch((error) => {
    console.error("Game initialization failed:", error);
  });
});
