import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startAuditServer } from "../tools/ui-audit.mjs";

test("note entry is discoverable from empty Score and after switching back from Irama", async () => {
  const { server, url } = await startAuditServer({ basePath: "/melodi/", port: 0 });
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    for (const { width, height, touch, language, drawText, scoreAction } of [
      { width: 390, height: 844, touch: true, language: "id", drawText: "Gambar", scoreAction: "Buka Piano Roll" },
      { width: 1366, height: 900, touch: false, language: "en", drawText: "Draw", scoreAction: "Open Piano Roll" }
    ]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: touch, hasTouch: touch });
      try {
        const failures = [];
        page.on("pageerror", error => failures.push(String(error)));
        await page.goto(url);
        await page.waitForFunction(() => Boolean(window.melodi?.commands));
        if (language === "en") await page.locator("#language").selectOption("en");
        const workspace = name => page.locator(`[data-studio-workspace="${name}"]`);
        const draw = page.locator("#roll-tool-draw");
        const scoreGuide = page.locator("#score-empty-guide");
        const hint = page.locator("#roll-empty-hint");
        const read = () => page.evaluate(() => ({
          notes: window.melodi.commands.getSong().notes.length,
          history: window.melodi.getState().history.undoDepth,
          tool: window.melodi.getState().editor.tool
        }));

        await workspace("rhythm").click(); // Entering Irama explicitly selects rather than draws.
        await workspace("notation").click();
        assert.equal(await draw.isVisible(), false, "Score does not expose the Piano Roll mode group");
        assert.equal(await scoreGuide.isVisible(), true, `${width}px: empty Score needs a visible entry route`);
        const open = scoreGuide.getByRole("button", { name: scoreAction });
        if (touch) await open.tap();
        else { await open.focus(); await page.keyboard.press("Enter"); }
        assert.equal(await page.locator("body").getAttribute("data-view-mode"), "piano-roll");
        assert.equal(await draw.evaluate(button => document.activeElement === button), true);
        assert.equal(await draw.textContent(), drawText);
        assert.match(await hint.textContent(), touch ? /Pilih Gambar/ : /Choose Draw/);

        assert.deepEqual(await read(), { notes: 0, history: 0, tool: "select" });
        if (touch) await draw.tap();
        else await draw.click();
        assert.deepEqual(await read(), { notes: 0, history: 0, tool: "draw" }, "choosing Draw is not a note edit");
        assert.equal(await draw.getAttribute("aria-pressed"), "true");
        assert.match(await hint.textContent(), touch ? /^Ketuk atau klik grid/ : /^Tap or click the grid/);
        const canvas = page.locator("#piano-roll");
        const putNote = async x => {
          const position = { x, y: 160 };
          if (touch) await canvas.tap({ position });
          else await canvas.click({ position });
        };
        await putNote(120);
        assert.deepEqual(await read(), { notes: 1, history: 1, tool: "draw" });
        assert.equal(await page.locator("#piano-roll-empty").isVisible(), false);

        await workspace("notation").click();
        assert.equal(await scoreGuide.isVisible(), false);
        if (!touch) {
          await page.locator('button[data-studio-view="combined"]').click();
          assert.equal(await draw.isVisible(), true, "Split exposes the Piano Roll tools again");
          assert.equal(await page.locator("#roll-zoom").isVisible(), true);
        }
        await workspace("rhythm").click();
        assert.equal(await draw.isVisible(), false, "Irama uses its own tools rather than duplicating Edit");
        assert.equal(await page.locator("#drums-tool-draw").isVisible(), true);
        assert.equal(await page.locator("#drums-snap-select").isVisible(), true);
        if (!touch) {
          assert.equal(await page.locator("#snap-select").isVisible(), false);
          assert.equal(await page.locator("#roll-zoom").isVisible(), true);
        }
        await page.locator(".drum-groove-preset").click({ trial: true, timeout: 2000 });
        assert.equal((await read()).tool, "select");
        await workspace("edit").click();
        assert.deepEqual(await read(), { notes: 1, history: 1, tool: "select" });
        assert.equal(await draw.isVisible(), true, `${width}px: populated Edit needs visible Draw after leaving Irama`);
        if (touch) {
          const button = await draw.boundingBox();
          assert.ok(button.width >= 44 && button.height >= 44 && button.x + button.width <= width);
          assert.equal(await draw.evaluate(button => !!button.closest(".page-header") && !button.closest("details")), true);
          await draw.tap();
        } else await draw.click();
        assert.deepEqual(await read(), { notes: 1, history: 1, tool: "draw" });
        await putNote(210);
        assert.deepEqual(await read(), { notes: 2, history: 2, tool: "draw" });
        await page.locator("#undo").click();
        assert.equal((await read()).notes, 1);
        assert.deepEqual(failures, []);
      } finally { await page.close(); }
    }
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
