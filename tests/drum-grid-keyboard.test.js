import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startAuditServer } from "../tools/ui-audit.mjs";

test("Drum Roll has one matrix Tab stop and keeps keyboard navigation separate from editing", async (t) => {
  const { server, url } = await startAuditServer({ basePath: "/melodi/", port: 0 });
  let browser;
  t.after(async () => {
    try { await browser?.close(); } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
  browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--hide-scrollbars"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  await page.goto(url);
  await page.waitForFunction(() => Boolean(window.melodi));

  await page.locator('[data-studio-workspace="rhythm"]').click();
  const cells = page.locator('[data-entity="drum-cell"]');
  assert.equal(await cells.count(), 288, "blank 4/4 Drum Roll renders all 288 cells");
  const snapshot = () => page.evaluate(() => {
    const { commands } = window.melodi;
    const song = commands.getSong();
    const state = window.melodi.getState();
    const selected = document.activeElement;
    return {
      entity: selected?.dataset.entity ?? null,
      id: selected?.id ?? null,
      piece: selected?.dataset.pieceId ?? null,
      tick: Number(selected?.dataset.tick),
      tool: state.editor.tool,
      hits: (song.tracks.find(track => track.kind === "percussion")?.events ?? []).map(({ pieceId, startTick }) => [pieceId, startTick]),
      selectedHits: state.selectedPercussionHitIds.length,
      undo: state.history.undoDepth
    };
  });
  const ruler = page.locator('[data-entity="drum-ruler"]');
  await ruler.focus();
  await page.keyboard.press("Tab");
  const initial = await snapshot();
  await page.keyboard.press("ArrowRight");
  const right = await snapshot();
  assert.equal(await cells.evaluateAll(items => items.filter(item => item.tabIndex === 0).length), 1);
  assert.equal(initial.entity, "drum-cell");
  assert.equal(right.tick, 240);
  assert.equal(right.piece, initial.piece);
  assert.deepEqual(right.hits, []);
  assert.equal(right.undo, 0);

  await page.keyboard.press("ArrowDown");
  const down = await snapshot();
  assert.equal(down.tick, right.tick);
  assert.notEqual(down.piece, right.piece);
  assert.deepEqual(down.hits, []);
  assert.equal(down.selectedHits, 0);
  assert.equal(down.undo, 0);
  const assertSameCell = async (from) => {
    const focused = await snapshot();
    assert.equal(focused.entity, "drum-cell");
    assert.equal(focused.piece, from.piece);
    assert.equal(focused.tick, from.tick);
    return focused;
  };
  await page.keyboard.press("ArrowUp");
  await assertSameCell(right);
  await page.keyboard.press("ArrowDown");
  await assertSameCell(down);

  await page.keyboard.press("d");
  assert.equal((await assertSameCell(down)).tool, "draw");
  await page.keyboard.press("Enter");
  let played = await assertSameCell(down);
  assert.deepEqual(played.hits, [[down.piece, down.tick]]);
  assert.equal(played.undo, 1);
  assert.equal(played.selectedHits, 1);
  const focusStyle = await page.locator(":focus").evaluate(button => ({
    focusVisible: button.matches(":focus-visible"),
    outlineStyle: getComputedStyle(button).outlineStyle
  }));
  assert.deepEqual(focusStyle, { focusVisible: true, outlineStyle: "dashed" });

  await page.keyboard.press("Control+d");
  const duplicated = await assertSameCell(down);
  assert.equal(duplicated.hits.length, 2, "Ctrl+D still duplicates instead of changing tools");
  assert.equal(duplicated.undo, 2);
  await page.keyboard.press("Control+z");
  assert.deepEqual((await assertSameCell(down)).hits, [[down.piece, down.tick]]);

  await page.keyboard.press("Control+z");
  let undone = await assertSameCell(down);
  assert.deepEqual(undone.hits, []);
  assert.equal(undone.undo, 0);
  await page.keyboard.press("Space");
  played = await assertSameCell(down);
  assert.deepEqual(played.hits, [[down.piece, down.tick]]);
  assert.equal(played.undo, 1);
  await page.keyboard.press("v");
  assert.equal((await assertSameCell(down)).tool, "select");
  await page.keyboard.press("Control+z");
  undone = await assertSameCell(down);
  assert.deepEqual(undone.hits, []);

  await page.keyboard.press("Tab");
  assert.notEqual((await snapshot()).entity, "drum-cell", "Tab exits the matrix");
  await page.keyboard.press("Shift+Tab");
  await assertSameCell(down);
  await page.keyboard.press("Shift+Tab");
  assert.notEqual((await snapshot()).entity, "drum-cell", "Shift+Tab exits the matrix");
  await page.keyboard.press("Tab");
  await assertSameCell(down);

  // Non-grid controls keep focus during rebuild; re-entry chooses the nearest
  // available tick in the same piece row when a finer Snap goes away.
  const snap = page.locator("#drums-snap-select");
  await snap.focus();
  await snap.selectOption("1/16");
  assert.equal((await snapshot()).id, "drums-snap-select");
  await page.locator('[data-entity="drum-cell"][tabindex="0"]').focus();
  const assertFocusedCellVisible = async () => {
    await page.waitForFunction(() => {
      const focused = document.activeElement;
      const cell = focused.getBoundingClientRect();
      const grid = document.querySelector("#drum-grid-scroll");
      const port = grid.getBoundingClientRect();
      const gutterRight = document.querySelector(".drum-grid-corner").getBoundingClientRect().right;
      const midY = (cell.top + cell.bottom) / 2;
      const reaches = x => document.elementFromPoint(x, midY)?.closest('[data-entity="drum-cell"]') === focused;
      return cell.left >= gutterRight - 1 && cell.right <= port.left + grid.clientLeft + grid.clientWidth + 1
        && reaches(cell.left + 3) && reaches(cell.right - 3);
    }, null, { timeout: 1000 }).catch(async error => {
      const diagnostic = await page.evaluate(() => {
        const focused = document.activeElement, box = focused.getBoundingClientRect();
        const grid = document.querySelector("#drum-grid-scroll"), port = grid.getBoundingClientRect();
        const gutter = document.querySelector(".drum-grid-corner").getBoundingClientRect();
        const hits = [box.left + 3, box.right - 3].map(x => {
          const top = document.elementFromPoint(x, (box.bottom + box.top) / 2);
          return [top?.id, top?.className, top?.dataset.entity, top?.dataset.tick];
        });
        return { viewport: [innerWidth, innerHeight], focus: focused.dataset.focusKey, box: box.toJSON(),
          port: port.toJSON(), scrollLeft: grid.scrollLeft, clientWidth: grid.clientWidth,
          gutter: gutter.right, hits };
      });
      throw new Error(`Focused cell is not visible: ${JSON.stringify(diagnostic)}`, { cause: error });
    });
  };
  await page.keyboard.press("End");
  await assertSameCell({ piece: down.piece, tick: 7560 });
  await assertFocusedCellVisible();
  await page.keyboard.press("Home");
  await assertSameCell({ piece: down.piece, tick: 0 });
  await assertFocusedCellVisible();
  await page.keyboard.press("ArrowRight");
  assert.equal((await assertSameCell({ piece: down.piece, tick: 120 })).undo, 0);
  await page.evaluate(() => window.melodi.commands.setSnap("1/4"));
  const coarser = await assertSameCell({ piece: down.piece, tick: 0 });
  assert.equal(coarser.undo, 0);
  assert.equal(await cells.evaluateAll(items => items.filter(item => item.tabIndex === 0).length), 1);

  await page.locator("#drums-tool-select").focus();
  await page.keyboard.press("d");
  assert.equal((await snapshot()).id, "drums-tool-select");
  assert.equal((await snapshot()).tool, "select");
  const cellName = () => page.locator('[data-entity="drum-cell"][tabindex="0"]').getAttribute("aria-label");
  assert.match(await cellName(), /tick 0\. Kosong/);
  await page.locator("#language").evaluate(select => {
    select.value = "en";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.match(await cellName(), /tick 0\. Empty/);
  assert.match(await page.locator("#drum-grid-keys").textContent(), /arrow keys/i);
  assert.equal(await page.locator("#drum-grid-scroll").getAttribute("aria-describedby"), "drum-grid-keys");
  const help = page.locator(".drums-keyboard-help > summary");
  await help.press("Enter");
  assert.equal(await page.locator("#drum-grid-keys").isVisible(), true);
  await help.press("Enter");

  for (const viewport of [{ width: 900, height: 450 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(short => {
      const toolbar = document.querySelector(".drums-toolbar");
      return toolbar.parentElement.matches(short ? ".studio-toolbar-actions" : ".drums-pane-heading");
    }, viewport.height < 500);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const drawer = page.locator("#workspace-sidebar");
    if (await drawer.isVisible()) {
      await page.locator("[data-studio-panel-toggle]:visible").click();
      await drawer.waitFor({ state: "hidden" });
    }
    await help.waitFor({ state: "visible" });
    await snap.waitFor({ state: "visible" });
    await snap.focus();
    await snap.selectOption("1/16");
    assert.equal((await snapshot()).id, "drums-snap-select");
    await page.locator('[data-entity="drum-cell"][tabindex="0"]').focus();
    await page.keyboard.press("End");
    await assertSameCell({ piece: down.piece, tick: 7560 });
    await assertFocusedCellVisible();
    await page.keyboard.press("Home");
    const home = await assertSameCell({ piece: down.piece, tick: 0 });
    await assertFocusedCellVisible();
    await page.keyboard.press("Shift+Tab");
    assert.notEqual((await snapshot()).entity, "drum-cell", "Shift+Tab exits at compact widths");
    await page.keyboard.press("Tab");
    await assertSameCell(home);

    await snap.focus();
    await snap.selectOption("1/4");
    assert.equal((await snapshot()).id, "drums-snap-select");
  }
});
