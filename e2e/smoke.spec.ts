import { expect, test } from "@playwright/test";

type W = { spireworks: { game: any; ui: any } };

test("loads, builds with the mouse, runs and switches seeds", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("#contract")).toContainText("Contract 1/5");
  // First visit shows the help; Escape closes it.
  await expect(page.locator("#modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#modal")).toBeHidden();

  // Lay a belt by dragging across the middle of the screen.
  await page.keyboard.press("1");
  await expect(page.locator("#buildbar [data-kind=belt]")).toHaveClass(/on/);
  const box = (await page.locator("canvas").boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  // Look at a patch of land away from the Spire first.
  await page.evaluate(() => {
    const { game } = (window as unknown as W).spireworks;
    const s = game.sim.world.spire;
    game.cam.focus(s.x + 1.5, s.y + 8.5);
  });
  await page.waitForTimeout(200);
  await page.mouse.move(cx - 150, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy, { steps: 5 });
  await page.mouse.move(cx + 150, cy, { steps: 5 });
  await page.mouse.up();
  const belts = await page.evaluate(() =>
    [...(window as unknown as W).spireworks.game.sim.buildings.values()].filter((b: any) => b.kind === "belt").length);
  expect(belts).toBeGreaterThan(3);

  // Undo removes them again.
  await page.keyboard.press("Control+z");
  const after = await page.evaluate(() =>
    [...(window as unknown as W).spireworks.game.sim.buildings.values()].filter((b: any) => b.kind === "belt").length);
  expect(after).toBe(0);

  // Right-click leaves build mode.
  await page.mouse.click(cx, cy, { button: "right" });
  await expect(page.locator("#buildbar [data-kind=belt]")).not.toHaveClass(/on/);

  // Time: starts paused, Space runs it.
  const t0 = await page.evaluate(() => (window as unknown as W).spireworks.game.sim.tick);
  await page.keyboard.press(" ");
  await page.waitForTimeout(600);
  const t1 = await page.evaluate(() => (window as unknown as W).spireworks.game.sim.tick);
  expect(t1).toBeGreaterThan(t0);

  // Codex opens and shows the calculator.
  await page.keyboard.press("t");
  await expect(page.locator(".plan")).toContainText("Manufacturer");
  await page.keyboard.press("Escape");

  // New seed from the menu.
  await page.keyboard.press("m");
  await page.fill("#seed-in", "e2e-island");
  await page.click("#seed-go");
  await expect(page.locator("#seed")).toHaveText("e2e-island");

  // The game survives a reload (autosave).
  await page.evaluate(() => (window as unknown as W).spireworks.game.save());
  await page.reload();
  await expect(page.locator("#seed")).toHaveText("e2e-island");
  expect(errors).toEqual([]);
});
