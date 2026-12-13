import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startAuditServer } from "../tools/ui-audit.mjs";

const cases = [
  { width: 390, height: 844, mobile: true },
  { width: 360, height: 740, mobile: true },
  { width: 1363, height: 936, mobile: false },
].flatMap(viewport => ["id", "en"].map(language => ({ ...viewport, language })));

test("first-use Ideas shows a playable octave and both entry actions without scrolling", async () => {
  const { url, server } = await startAuditServer({ port: 0 });
  const browser = await chromium.launch();
  try {
    for (const { width, height, language, mobile } of cases) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile });
      try {
        await page.goto(url);
        await page.waitForFunction(() => Boolean(window.melodi?.commands));
        await page.evaluate(language => {
          const selector = document.querySelector("#language");
          selector.value = language;
          selector.dispatchEvent(new Event("change", { bubbles: true }));
        }, language);
        const context = `${width}×${height} ${language}`;
        const measure = () => page.evaluate(mobile => {
          const board = document.querySelector(".ideas-board");
          const keyboard = board.querySelector(".ideas-keyboard");
          const clip = keyboard.getBoundingClientRect();
          const dockY = mobile ? document.querySelector("#mobile-workspace-dock").getBoundingClientRect().top : innerHeight;
          const firstOctave = [...keyboard.querySelectorAll(".ideas-key-white")].slice(0, 7);
          const black = keyboard.querySelector(".ideas-key-black").getBoundingClientRect();
          const white = firstOctave[0].getBoundingClientRect();
          const fits = node => {
            const rect = node.getBoundingClientRect();
            const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 8);
            return rect.top >= 0 && rect.bottom <= dockY && rect.width >= 44 && rect.height > 0 && node.contains(hit);
          };
          return {
            playable: firstOctave.filter(key => {
              const r = key.getBoundingClientRect();
              return r.left >= clip.left && r.right <= clip.right && fits(key);
            }).length,
            keyboardFirst: board.firstElementChild.classList.contains("ideas-keyboard-wrap"),
            whiteTouchDepth: white.bottom - black.bottom,
            actions: [...document.querySelectorAll("#ideas-record, [data-action='ideas-try-sample']")].map(fits),
            hint: document.querySelector("[data-entity='ideas-empty-hint']").textContent.trim(),
          };
        }, mobile);
        const before = await measure();
        assert.equal(before.playable, 7, `${context}: first octave above the dock`);
        assert.equal(before.keyboardFirst, true, `${context}: keyboard before empty results in DOM`);
        if (mobile) assert.ok(before.whiteTouchDepth >= 44, `${context}: a full-width white key touch area below the black keys`);
        assert.deepEqual(before.actions, [true, true], `${context}: Record and example both reachable`);
        assert.match(before.hint, language === "id" ? /Rekam.*tuts/ : /Record.*keys/);
        const octave = page.locator("[data-action='ideas-octave-up']");
        assert.equal(await octave.getAttribute("aria-label"), language === "id" ? "Naikkan satu oktaf" : "Raise one octave");
        const help = page.locator(".ideas-help");
        assert.equal(await help.evaluate(node => node.open), false);
        const settings = page.locator(".ideas-advanced");
        assert.equal(await settings.evaluate(node => node.open), false);
        await settings.locator("summary").click();
        await page.locator("[data-action='ideas-count-in']").uncheck();
        await settings.locator("summary").click();
        await page.locator("#ideas-record").click();
        await page.waitForFunction(() => document.querySelector("#ideas-section").dataset.recording === "true");
        assert.equal((await measure()).playable, 7, `${context}: recording leaves the octave playable`);
        await page.locator("#ideas-record").click();
        await page.locator("[data-action='ideas-try-sample']").click();
        await page.waitForFunction(() => document.querySelector("#ideas-section").dataset.takeCount === "1");
        assert.equal((await measure()).keyboardFirst, !mobile, `${context}: mobile results first after a take`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test("Ideas disclosure shortcuts do not accept a pending candidate", async () => {
  const { url, server } = await startAuditServer({ port: 0 });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1363, height: 936 } });
    await page.goto(url);
    await page.waitForFunction(() => Boolean(window.melodi?.commands));
    await page.locator("[data-action='ideas-try-sample']").click();
    await page.locator("[data-action='ideas-continue']").click();
    await page.waitForFunction(() => Number(document.querySelector("#ideas-section").dataset.candidateCount) > 0);
    const savedState = () => page.evaluate(() => ({
      song: window.melodi.commands.getSong(),
      history: window.melodi.getState().history,
    }));
    const before = await savedState();
    for (const selector of [".ideas-help", ".ideas-advanced"]) {
      const details = page.locator(selector);
      const summary = details.locator("summary");
      for (const key of ["Enter", "Space"]) {
        await summary.press(key);
        assert.deepEqual(await savedState(), before, `${selector} ${key}: no song or undo change`);
        assert.equal(await details.evaluate(node => node.open), true, `${selector} opens with ${key}`);
        await summary.press(key);
        assert.equal(await details.evaluate(node => node.open), false, `${selector} closes with ${key}`);
        assert.deepEqual(await savedState(), before, `${selector} ${key}: closing must not write either`);
      }
    }
    await page.locator("[data-entity='ideas-keyboard']").press("Enter");
    const after = await savedState();
    assert.ok(after.song.notes.length > before.song.notes.length, "Enter on the keybed can still accept a candidate");
    assert.equal(after.history.undoDepth, before.history.undoDepth + 1);
    await page.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
