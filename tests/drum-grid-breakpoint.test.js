import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startAuditServer } from "../tools/ui-audit.mjs";

test("Drum Roll draws in the targeted step on either side of the 68rem breakpoint", async () => {
  const { server, url } = await startAuditServer({ port: 0 });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [1025, 1087, 1088]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      try {
        await page.goto(url);
        await page.waitForFunction(() => Boolean(window.melodi?.commands));
        await page.evaluate(() => {
          window.melodi.commands.setViewMode("drums");
          window.melodi.commands.setTool("draw");
        });
        const first = page.locator(".drum-cell").first();
        const cell = await first.evaluate(button => {
          const { x, y, width, height, right } = button.getBoundingClientRect();
          const nextLeft = button.nextElementSibling.getBoundingClientRect().left;
          return { x: x + width / 2, y: y + height / 2, width, right, nextLeft, tick: button.dataset.tick };
        });
        assert.ok(cell.right <= cell.nextLeft + 0.1, `${width}px: adjoining cells must not overlap`);
        if (width < 1088) assert.equal(cell.width, 44, `${width}px: tablet cells remain touch sized`);
        else assert.ok(cell.width < 44, "desktop still fits multiple bars in the visible grid");
        await page.mouse.click(cell.x, cell.y);
        assert.deepEqual(await page.locator('.drum-cell[data-hit="true"]').evaluateAll(
          cells => cells.map(item => item.dataset.tick)), [cell.tick], `${width}px: draw hit in the clicked step`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
