import { Game } from "./game/game";
import { UI } from "./game/ui";

const canvas = document.getElementById("c") as HTMLCanvasElement;
const game = new Game(canvas);
const ui = new UI(game);

const resize = () => game.r.resize(window.innerWidth, window.innerHeight);
window.addEventListener("resize", resize);
resize();

let last = performance.now();
function loop(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  game.frame(dt, now / 1000);
  ui.tick(now / 1000);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.addEventListener("beforeunload", () => game.save());
document.addEventListener("visibilitychange", () => { if (document.hidden) game.save(); });

// Handle for tests and the curious.
(window as unknown as { spireworks: unknown }).spireworks = { game, ui };
