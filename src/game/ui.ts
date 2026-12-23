import { BUILDINGS, ITEMS, ITEM_IDS, ItemId, MINER_RATE, PLACEABLE, RECIPES, RECIPE_BY_ID, Recipe, TICK, isMachine } from "../sim/data";
import { Terrain } from "../sim/world";
import { Game, SPEEDS } from "./game";
import { Minimap } from "./minimap";
import { isMuted, setMuted, sfx } from "./sound";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const hex = (c: number) => "#" + c.toString(16).padStart(6, "0");
const chip = (it: ItemId) => `<span class="chip" style="--c:${hex(ITEMS[it].color)}"></span>`;
const iname = (it: ItemId) => `<span class="iname">${chip(it)}${ITEMS[it].name}</span>`;
const fmtN = (n: number) => (Math.abs(n - Math.round(n)) < 0.01 ? String(Math.round(n)) : n.toFixed(1));
export function fmtTime(sec: number) {
  const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}
const PURITY = ["Impure", "Normal", "Pure"];
const TERRAIN_NAME = ["Water", "Sand", "Grass", "Rock", "Cliff"];
const STATUS_TEXT: Record<string, string> = {
  working: "Working", starved: "Waiting for input", blocked: "Output blocked", "no-recipe": "Pick a recipe",
  idle: "Idle", "no-ore": "No ore here",
};
const perMin = (r: Recipe, n: number) => (n * 60) / r.time;

export class UI {
  private last = 0;
  private minimap: Minimap;
  constructor(private g: Game) {
    this.minimap = new Minimap(g, document.querySelector("#minimap canvas") as HTMLCanvasElement);
    this.buildBar();
    this.bindButtons();
    g.onToast = (m, k) => this.toast(m, k);
    g.onFinish = () => setTimeout(() => this.showFinish(), 600);
    g.onChange = () => this.refresh(true);
    this.refresh(true);
    if (!localStorage.getItem("spireworks.seenHelp")) { this.showHelp(); localStorage.setItem("spireworks.seenHelp", "1"); }
  }

  private buildBar() {
    const bar = $("#buildbar");
    bar.innerHTML = PLACEABLE.map((k) => {
      const d = BUILDINGS[k];
      return `<button class="bb" data-kind="${k}" title="${d.help}"><span class="key">${d.key}</span><span class="bn">${d.name}</span><span class="cost"></span></button>`;
    }).join("") + `<button class="bb" data-tool="demolish" title="Remove buildings (drag an area). Refunds everything."><span class="key">X</span><span class="bn">Remove</span><span class="cost"></span></button>`;
    bar.querySelectorAll<HTMLButtonElement>("button[data-kind]").forEach((b) =>
      b.addEventListener("click", () => this.g.pickBuilding(b.dataset.kind as never)));
    bar.querySelector<HTMLButtonElement>("[data-tool=demolish]")!.addEventListener("click", () =>
      this.g.setTool(this.g.tool.type === "demolish" ? { type: "select" } : { type: "demolish" }));
  }

  private bindButtons() {
    $("#speeds").innerHTML = SPEEDS.map((s, i) => `<button data-i="${i}">${s === 0 ? "❚❚" : s + "×"}</button>`).join("");
    $("#speeds").querySelectorAll<HTMLButtonElement>("button").forEach((b) =>
      b.addEventListener("click", () => this.g.setSpeed(Number(b.dataset.i))));
    $("#btn-menu").addEventListener("click", () => this.showMenu());
    $("#btn-codex").addEventListener("click", () => this.showCodex());
    $("#btn-help").addEventListener("click", () => this.showHelp());
    $("#modal").addEventListener("click", (e) => { if (e.target === $("#modal")) this.closeModal(); });
    window.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") { if (e.key === "Escape") (e.target as HTMLElement).blur(); return; }
      if (e.key === "Escape" && document.body.classList.contains("modal-open")) { this.closeModal(); e.stopImmediatePropagation(); }
      else if (document.body.classList.contains("modal-open")) return;
      else if (e.key.toLowerCase() === "t") this.showCodex();
      else if (e.key.toLowerCase() === "h" || e.key === "F1") { e.preventDefault(); this.showHelp(); }
      else if (e.key.toLowerCase() === "m") this.showMenu();
    }, true);
  }

  /** Called every frame; does real work a few times a second. */
  tick(now: number) {
    this.tooltip();
    if (now - this.last < 0.2) return;
    this.last = now;
    this.minimap.draw();
    this.refresh(false);
  }

  refresh(full: boolean) {
    const g = this.g, sim = g.sim;
    $("#seed").textContent = sim.seed;
    $("#trait").innerHTML = `<b>${sim.world.trait.name}</b> · ${sim.world.trait.desc}`;
    $("#clock").textContent = fmtTime(sim.finishedAt !== null ? sim.finishedAt * TICK : sim.time);
    $("#clock").classList.toggle("done", sim.done);
    $("#clock").classList.toggle("paused", g.speed === 0 && !sim.done);
    $("#speeds").querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === g.speedIdx));
    const best = g.bests()[sim.seed];
    $("#best").textContent = best ? `best ${fmtTime(best.ticks * TICK)}` : "";

    // Contract
    const c = sim.contracts[sim.contract];
    if (c) {
      const unlocks = PLACEABLE.filter((k) => BUILDINGS[k].unlockedAt === sim.contract + 1).map((k) => BUILDINGS[k].name);
      $("#contract").innerHTML = `
        <div class="ctitle"><span>Contract ${sim.contract + 1}/${sim.contracts.length}</span><b>${c.title}</b></div>
        ${c.needs.map(([it, n]) => {
          const have = sim.progress[it] ?? 0, rate = sim.ratePerMin(it);
          return `<div class="need"><div class="nl">${iname(it)}<span class="nv">${have}/${n}</span></div>
            <div class="bar"><i style="width:${(100 * have) / n}%"></i></div>
            <div class="rate">${rate > 0 ? fmtN(rate) + "/min" : "not arriving yet"}${rate > 0 && have < n ? ` · ~${fmtTime(((n - have) / rate) * 60)}` : ""}</div></div>`;
        }).join("")}
        ${unlocks.length ? `<div class="unl">Unlocks: ${unlocks.join(", ")}</div>` : ""}
        ${sim.contract === sim.contracts.length - 1 ? `<div class="unl">Final contract: your time stops when it's done.</div>` : ""}`;
    } else {
      $("#contract").innerHTML = `<div class="ctitle"><b>The Spire is lit</b></div>
        <div class="fin">Finished in <b>${fmtTime(sim.finishedAt! * TICK)}</b></div>
        <button class="wide" id="btn-next">New seed</button>`;
      $("#btn-next").addEventListener("click", () => this.showMenu());
    }
    $("#upcoming").innerHTML = sim.contracts.map((cc, i) =>
      `<span class="dot ${i < sim.contract ? "done" : i === sim.contract ? "cur" : ""}" title="${cc.title}: ${cc.needs.map(([it, n]) => n + " " + ITEMS[it].name).join(", ")}"></span>`).join("");

    // Stock
    const inv = ITEM_IDS.filter((it) => (sim.inventory[it] ?? 0) > 0);
    $("#stock").innerHTML = `<div class="ph">Spire stock</div>` + (inv.length
      ? inv.map((it) => `<div class="row">${iname(it)}<span>${sim.inventory[it]}</span></div>`).join("")
      : `<div class="muted">Extra deliveries collect here. Advanced buildings are paid from it.</div>`);

    // Build bar
    document.querySelectorAll<HTMLButtonElement>("#buildbar button[data-kind]").forEach((b) => {
      const k = b.dataset.kind as keyof typeof BUILDINGS;
      const d = BUILDINGS[k];
      const unlocked = sim.unlocked(k);
      const active = g.tool.type === "build" && (g.tool.kind === k || (k === "tunnel_in" && g.tool.kind === "tunnel_out"));
      b.classList.toggle("on", active);
      b.classList.toggle("locked", !unlocked);
      b.classList.toggle("poor", unlocked && !sim.canAfford(k));
      const cost = b.querySelector(".cost")!;
      cost.innerHTML = !unlocked ? "🔒" : d.cost.map(([it, n]) => `${chip(it)}${n}`).join(" ");
    });
    document.querySelector("#buildbar [data-tool=demolish]")!.classList.toggle("on", g.tool.type === "demolish");

    // Hint line
    const dirName = ["→ east", "↓ south", "← west", "↑ north"][g.dir];
    let hint = "Click a building to inspect it · drag to pan · right-drag to rotate · scroll to zoom";
    if (g.tool.type === "build") {
      const k = g.tool.kind;
      hint = k === "belt" ? `Belt: drag to lay a line (it bends once) · facing ${dirName} · R rotate · right-click to stop`
        : k === "tunnel_out" ? `Tunnel exit: place it ahead of the entrance, same direction · facing ${dirName}`
        : `${BUILDINGS[k].name}: click to place (drag to place several) · facing ${dirName} · R rotate · right-click to stop`;
      if (g.copiedRecipe) hint += ` · recipe: ${ITEMS[RECIPE_BY_ID[g.copiedRecipe].output[0]].name}`;
    } else if (g.tool.type === "demolish") hint = "Remove: click or drag an area · everything is refunded to the Spire · right-click to stop";
    $("#hint").textContent = hint;

    if (full || g.selected !== null) this.info();
  }

  private info() {
    const g = this.g, sim = g.sim;
    const el = $("#info");
    const b = g.selected !== null ? sim.buildings.get(g.selected) : undefined;
    if (!b) { el.classList.add("hidden"); el.dataset.id = ""; return; }
    el.classList.remove("hidden");
    const d = BUILDINGS[b.kind];
    const sameAsBefore = el.dataset.id === String(b.id) && el.dataset.recipe === String(b.recipe) && el.dataset.contract === String(sim.contract);
    const live = () => {
      if (b.kind === "miner") {
        const i = b.y * sim.world.size + b.x;
        const pur = sim.world.purity[i];
        return `<div class="row">${iname(b.recipe as ItemId)}<span>${PURITY[pur]}</span></div>
          <div class="row">Rate<span>${MINER_RATE[pur]}/min</span></div>
          <div class="row">Status<span class="st-${b.status}">${STATUS_TEXT[b.status]}</span></div>
          <div class="row">Busy<span>${Math.round(b.busy * 100)}%</span></div>`;
      }
      if (isMachine(b.kind)) {
        if (!b.recipe) return `<div class="row">Status<span class="st-no-recipe">${STATUS_TEXT["no-recipe"]}</span></div>`;
        const r = RECIPE_BY_ID[b.recipe];
        return `<div class="row">Status<span class="st-${b.status}">${STATUS_TEXT[b.status]}</span></div>
          <div class="bar"><i style="width:${b.progress < 0 ? 0 : (100 * b.progress) / r.time}%"></i></div>
          ${r.inputs.map(([it, n]) => `<div class="row">${iname(it)}<span>${b.inBuf[it] ?? 0} / ${n}</span></div>`).join("")}
          <div class="row">Output ${iname(r.output[0])}<span>${b.out}</span></div>
          <div class="row">Busy<span>${Math.round(b.busy * 100)}%</span></div>`;
      }
      if (b.kind === "spire") {
        return `<div class="muted">Bring items here to fill contracts. Anything else is stored and pays for advanced buildings.</div>`;
      }
      return b.item ? `<div class="row">Carrying<span>${iname(b.item)}</span></div>` : `<div class="muted">Empty</div>`;
    };
    if (sameAsBefore) { $("#info-live").innerHTML = live(); return; }
    el.dataset.id = String(b.id); el.dataset.recipe = String(b.recipe); el.dataset.contract = String(sim.contract);
    let recipes = "";
    if (isMachine(b.kind)) {
      recipes = `<div class="ph">Recipe</div><div class="recipes">` + RECIPES.filter((r) => r.machine === b.kind).map((r) =>
        `<button class="rc ${b.recipe === r.id ? "on" : ""}" data-r="${r.id}">
          <span class="ro">${iname(r.output[0])} <em>${fmtN(perMin(r, r.output[1]))}/min</em></span>
          <span class="ri">← ${r.inputs.map(([it, n]) => `${fmtN(perMin(r, n))} ${ITEMS[it].name}`).join(" + ")}</span></button>`).join("") + `</div>`;
    }
    el.innerHTML = `<div class="ih"><b>${d.name}</b><button class="x" id="info-close">✕</button></div>
      <div class="muted small">${d.help}</div>
      <div id="info-live">${live()}</div>${recipes}
      ${b.kind !== "spire" ? `<div class="btns"><button id="info-rot">Rotate (R)</button><button id="info-del" class="danger">Remove</button></div>` : ""}`;
    $("#info-close").addEventListener("click", () => { g.selected = null; this.refresh(true); });
    el.querySelectorAll<HTMLButtonElement>(".rc").forEach((btn) => btn.addEventListener("click", () => {
      sim.setRecipe(b.id, btn.dataset.r!); this.refresh(true);
    }));
    $("#info-rot")?.addEventListener("click", () => { sim.rotate(b.id); this.refresh(true); });
    $("#info-del")?.addEventListener("click", () => { sim.remove(b.x, b.y); g.selected = null; this.refresh(true); });
  }

  private tooltip() {
    const g = this.g, sim = g.sim, tip = $("#tip");
    const h = g.hover;
    if (!h || h.x < 0 || h.y < 0 || h.x >= sim.world.size || h.y >= sim.world.size) { tip.classList.add("hidden"); return; }
    const i = h.y * sim.world.size + h.x;
    const parts: string[] = [];
    const problem = g.buildProblem();
    if (problem) parts.push(`<span class="bad">${problem}</span>`);
    const b = sim.at(h.x, h.y);
    if (b && g.tool.type === "select") {
      let s = `<b>${BUILDINGS[b.kind].name}</b>`;
      if (isMachine(b.kind)) s += b.recipe ? ` · ${iname(RECIPE_BY_ID[b.recipe].output[0])}` : " · no recipe";
      if (isMachine(b.kind) || b.kind === "miner") s += ` · <span class="st-${b.status}">${STATUS_TEXT[b.status]}</span>`;
      if (b.item) s += ` · ${iname(b.item)}`;
      parts.push(s);
    }
    const ore = sim.world.ore[i];
    if (ore) parts.push(`${iname(ore)} · ${PURITY[sim.world.purity[i]]} (${MINER_RATE[sim.world.purity[i]]}/min)`);
    else if (!b && sim.world.terrain[i] !== Terrain.Grass) parts.push(TERRAIN_NAME[sim.world.terrain[i]]);
    if (!parts.length) { tip.classList.add("hidden"); return; }
    tip.innerHTML = parts.join("<br>");
    tip.classList.remove("hidden");
    const m = g.mousePos;
    tip.style.left = m.x + 16 + "px";
    tip.style.top = m.y + 18 + "px";
  }

  toast(msg: string, kind: "good" | "info" | "bad" = "info") {
    if (kind === "bad") sfx.error();
    const t = document.createElement("div");
    t.className = "toast " + kind;
    t.innerHTML = msg;
    $("#toasts").appendChild(t);
    setTimeout(() => t.classList.add("out"), kind === "good" ? 4200 : 2600);
    setTimeout(() => t.remove(), kind === "good" ? 4800 : 3200);
    while ($("#toasts").children.length > 4) $("#toasts").firstElementChild!.remove();
  }

  // ---------- modals ----------
  private openModal(html: string, cls = "") {
    const m = $("#modal");
    m.innerHTML = `<div class="card ${cls}"><button class="x" id="modal-x">✕</button>${html}</div>`;
    m.classList.remove("hidden");
    if (!document.body.classList.contains("modal-open")) this.g.modalPause(true);
    document.body.classList.add("modal-open");
    $("#modal-x").addEventListener("click", () => this.closeModal());
  }
  closeModal() {
    $("#modal").classList.add("hidden");
    if (document.body.classList.contains("modal-open")) this.g.modalPause(false);
    document.body.classList.remove("modal-open");
  }

  showMenu() {
    const g = this.g;
    const bests = Object.entries(g.bests()).sort((a, b) => a[1].ticks - b[1].ticks);
    this.openModal(`
      <h2>Spireworks</h2>
      <p class="muted">Every seed is a new island and a new set of contracts. Your score is the in-game time it takes to light the Spire. Pausing is free: plan as long as you like.</p>
      <div class="ph">New island</div>
      <div class="seedrow"><input id="seed-in" placeholder="any word or number" value="">
        <button id="seed-go">Start</button></div>
      <div class="btns"><button id="seed-daily">Today's seed (${Game.dailySeed()})</button><button id="seed-rand">Random seed</button><button id="seed-restart" class="danger">Restart this seed</button></div>
      <div class="ph">Best times</div>
      ${bests.length ? `<table class="scores">${bests.slice(0, 12).map(([s, b]) =>
        `<tr><td><a href="#" data-seed="${s.replace(/"/g, "&quot;")}">${s.replace(/</g, "&lt;")}</a></td><td>${fmtTime(b.ticks * TICK)}</td><td class="muted">${b.date}</td></tr>`).join("")}</table>`
        : `<p class="muted">No finished islands yet.</p>`}
      <div class="ph">Sound</div>
      <div class="btns"><button id="snd-on" class="${isMuted() ? "" : "on"}">On</button><button id="snd-off" class="${isMuted() ? "on" : ""}">Off</button></div>
      <div class="ph">Graphics</div>
      <div class="btns"><button id="gfx-high" class="${g.r.low ? "" : "on"}">High</button><button id="gfx-low" class="${g.r.low ? "on" : ""}">Low (faster)</button></div>
      <p class="muted small">Current: <b>${g.sim.seed.replace(/</g, "&lt;")}</b> (${g.sim.world.trait.name}) · contract ${Math.min(g.sim.contract + 1, 5)}/5 · ${fmtTime(g.sim.time)} · saved automatically.</p>`, "menu");
    const start = (s: string) => { g.newGame(s); this.closeModal(); this.refresh(true); this.toast(`New island: ${s.replace(/</g, "&lt;") || Game.dailySeed()}`, "info"); };
    $("#snd-on").addEventListener("click", () => { setMuted(false); sfx.click(); this.showMenu(); });
    $("#snd-off").addEventListener("click", () => { setMuted(true); this.showMenu(); });
    $("#gfx-high").addEventListener("click", () => { g.save(); g.r.setLow(false); });
    $("#gfx-low").addEventListener("click", () => { g.save(); g.r.setLow(true); });
    $("#seed-go").addEventListener("click", () => start(($("#seed-in") as HTMLInputElement).value));
    $("#seed-in").addEventListener("keydown", (e) => { if (e.key === "Enter") start(($("#seed-in") as HTMLInputElement).value); });
    $("#seed-daily").addEventListener("click", () => start(Game.dailySeed()));
    $("#seed-rand").addEventListener("click", () => start(randomSeed()));
    $("#seed-restart").addEventListener("click", () => { if (confirm("Restart this island from zero?")) start(g.sim.seed); });
    document.querySelectorAll<HTMLAnchorElement>(".scores a").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); start(a.dataset.seed!); }));
  }

  showHelp() {
    this.openModal(`
      <h2>How to play</h2>
      <p>The Spire in the middle of the island wants things. Each <b>contract</b> asks for items; deliver them by belt and the next contract opens, along with new machines. Finish all five to light the Spire. <b>Your score is the in-game time.</b> Nothing can go wrong and nothing runs out: pause any time (Space) and build while paused.</p>
      <div class="cols">
      <div><div class="ph">Building</div>
      <ul>
        <li><b>1–9</b> pick a building, <b>R</b> rotate, <b>right-click</b> stop</li>
        <li><b>Belts</b>: drag to lay a line. Belts pointing into the side of another belt merge into it.</li>
        <li><b>Miners</b> go on ore. Purer ore (more rocks) mines faster.</li>
        <li>Machines take input from the <b>back and sides</b>, output at the <b>front</b> (yellow arrow). Click one to pick its recipe.</li>
        <li><b>Tunnels</b> let belts cross: entrance, then exit up to 5 tiles ahead.</li>
        <li><b>C</b> copy the building under the mouse (with its recipe) · <b>X</b> remove (refunds everything) · <b>Ctrl+Z</b> undo</li>
      </ul></div>
      <div><div class="ph">Camera & time</div>
      <ul>
        <li><b>WASD</b> / drag: move · <b>Q E</b> / right-drag: rotate · <b>scroll</b>: zoom</li>
        <li><b>Space</b> pause · <b>[ ]</b> slower / faster (up to 16×)</li>
        <li><b>T</b> codex & rate calculator · <b>M</b> menu & seeds · <b>H</b> this help</li>
      </ul>
      <div class="ph">Lamps</div>
      <ul><li><span class="st-working">green</span> working · <span class="st-starved">yellow</span> waiting for input · <span class="st-blocked">red</span> output blocked</li></ul>
      </div></div>
      <p class="muted">Ratios matter: a belt carries 120 items/min, and the codex (T) shows how many machines a chain needs.</p>`, "help");
  }

  showCodex(focus: ItemId = "spire_core", rate = 2) {
    const tiers = [0, 1, 2, 3, 4, 5];
    const list = tiers.map((t) => `<div class="tier"><span>Tier ${t}</span>${ITEM_IDS.filter((i) => ITEMS[i].tier === t)
      .map((i) => `<button class="ci ${i === focus ? "on" : ""}" data-i="${i}">${iname(i)}</button>`).join("")}</div>`).join("");
    this.openModal(`<h2>Codex</h2><div class="codex"><div class="clist">${list}</div><div class="cdetail" id="cdetail"></div></div>`, "codexcard");
    const show = (it: ItemId, r: number) => {
      focus = it;
      document.querySelectorAll(".ci").forEach((b) => b.classList.toggle("on", (b as HTMLElement).dataset.i === it));
      const rec = RECIPES.find((x) => x.output[0] === it);
      const plan = planFor(it, r);
      const usedBy = RECIPES.filter((x) => x.inputs.some(([i]) => i === it));
      $("#cdetail").innerHTML = `
        <h3>${iname(it)}</h3>
        ${rec ? `<p>${BUILDINGS[rec.machine].name}: ${rec.inputs.map(([i, n]) => `${n} ${iname(i)}`).join(" + ")} → ${rec.output[1]} ${ITEMS[it].name} in ${rec.time}s
          <br><span class="muted">${rec.inputs.map(([i, n]) => `${fmtN(perMin(rec, n))}/min ${ITEMS[i].name}`).join(" + ")} → ${fmtN(perMin(rec, rec.output[1]))}/min per machine</span></p>`
          : `<p>Raw resource. Mine it: ${MINER_RATE.join(" / ")} per min on impure / normal / pure ore.</p>`}
        ${usedBy.length ? `<p class="muted small">Used for: ${usedBy.map((x) => ITEMS[x.output[0]].name).join(", ")}</p>` : ""}
        <div class="ph">Rate calculator</div>
        <div class="seedrow"><input id="rate-in" type="number" min="0.1" step="0.5" value="${r}"><span class="muted">${ITEMS[it].name} per minute</span></div>
        <table class="plan"><tr><th>Item</th><th>/min</th><th>Machines</th></tr>
        ${plan.map((p) => `<tr><td>${iname(p.item)}</td><td>${fmtN(p.rate)}</td><td>${p.machine ? `${fmtN(p.count)} × ${BUILDINGS[p.machine].name}` : `<span class="muted">${fmtN(p.rate / MINER_RATE[1])} normal miners</span>`}</td></tr>`).join("")}
        </table>`;
      $("#rate-in").addEventListener("change", () => show(focus, Math.max(0.1, Number(($("#rate-in") as HTMLInputElement).value) || 1)));
    };
    document.querySelectorAll<HTMLButtonElement>(".ci").forEach((b) => b.addEventListener("click", () => {
      const it = b.dataset.i as ItemId;
      const rec = RECIPES.find((x) => x.output[0] === it);
      show(it, rec ? perMin(rec, rec.output[1]) : MINER_RATE[1]);
    }));
    show(focus, rate);
  }

  showFinish() {
    const g = this.g, sim = g.sim;
    const t = sim.finishedAt! * TICK;
    const best = g.bests()[sim.seed];
    const isBest = best && best.ticks === sim.finishedAt;
    this.openModal(`<div class="finish"><div class="big">✦</div><h2>The Spire is lit</h2>
      <div class="time">${fmtTime(t)}</div>
      <p>${isBest ? "A new best for this island." : best ? `Best on this island: ${fmtTime(best.ticks * TICK)}` : ""}</p>
      <p class="muted">Seed <b>${sim.seed.replace(/</g, "&lt;")}</b>. Try it again faster, or take on a new island.</p>
      <div class="btns center"><button id="fin-again">Same seed, again</button><button id="fin-new">New island</button><button id="fin-stay">Keep looking</button></div></div>`, "finishcard");
    $("#fin-again").addEventListener("click", () => { g.restart(); this.closeModal(); this.refresh(true); });
    $("#fin-new").addEventListener("click", () => this.showMenu());
    $("#fin-stay").addEventListener("click", () => this.closeModal());
  }
}

export function randomSeed() {
  const a = ["amber", "basalt", "cobalt", "drift", "ember", "fjord", "glacier", "harbor", "iris", "juniper", "kelp", "lumen", "moss", "nickel", "onyx", "pine", "quill", "reef", "slate", "tide", "umber", "vale", "willow", "zephyr"];
  return `${a[Math.floor(Math.random() * a.length)]}-${Math.floor(Math.random() * 900 + 100)}`;
}

/** Machines and rates needed to make `rate` per minute of an item, all the way down to ore. */
export function planFor(item: ItemId, rate: number) {
  const need = new Map<ItemId, number>();
  const order: ItemId[] = [];
  const visit = (it: ItemId, r: number) => {
    need.set(it, (need.get(it) ?? 0) + r);
    if (!order.includes(it)) order.push(it);
    const rec = RECIPES.find((x) => x.output[0] === it);
    if (!rec) return;
    const machines = r / perMin(rec, rec.output[1]);
    for (const [i, n] of rec.inputs) visit(i, machines * perMin(rec, n));
  };
  visit(item, rate);
  order.sort((a, b) => ITEMS[b].tier - ITEMS[a].tier);
  return order.map((it) => {
    const rec = RECIPES.find((x) => x.output[0] === it);
    const r = need.get(it)!;
    return { item: it, rate: r, machine: rec?.machine ?? null, count: rec ? r / perMin(rec, rec.output[1]) : 0 };
  });
}
