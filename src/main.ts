import { Game } from "./game/game";
import { UI } from "./game/ui";

const canvas = document.getElementById("c") as HTMLCanvasElement;
let game: Game;
try {
  game = new Game(canvas);
} catch (e) {
  document.body.innerHTML = `<div style="font:16px system-ui;color:#222;padding:40px;max-width:560px">
    <h2>Spireworks needs WebGL</h2><p>Your browser could not start 3D graphics (${String((e as Error).message ?? e)}).
    Try another browser, or turn on hardware acceleration.</p></div>`;
  throw e;
}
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
