import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { createBlankSong } from "../src/core/model.js";
import { serializeProject } from "../src/core/serialization.js";
import { createShareUrl } from "../src/io/share.js";
import { DRAFT_STORAGE_KEY } from "../src/storage/draft.js";
import { startAuditServer } from "../tools/ui-audit.mjs";

async function openStudio(t) {
  const { server, url } = await startAuditServer({ basePath: "/melodi/", port: 0 });
  let browser;
  t.after(async () => {
    try { await browser?.close(); } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8_000);
  await page.goto(url);
  await page.waitForFunction(() => Boolean(window.melodi));
  return { page, url };
}

test("the project menu saves a copy separately; opening a file requires consent", async (t) => {
  const { page } = await openStudio(t);
  const original = await page.evaluate(() => {
    const { commands } = window.melodi;
    commands.setSongTitle("Original");
    commands.setLyrics("Original lyrics");
    return commands.getSong();
  });
  const waitForDraftTitle = (title) => page.waitForFunction(
    ({ key, title }) => JSON.parse(localStorage.getItem(key))?.song?.title === title,
    { key: DRAFT_STORAGE_KEY, title }
  );
  await waitForDraftTitle("Original");

  await page.locator("#project-menu > summary").click();
  await page.locator('#project-menu [data-action="save-browser-direct"]').click();
  await page.waitForFunction(async (id) => (await window.melodi.commands.listBrowserSongs()).songs?.some(song => song.id === id), original.id);

  await page.locator("#project-menu > summary").click();
  await page.locator('#project-menu [data-action="show-save-browser"]').click();
  await page.locator("#browser-song-title").fill("Library copy");
  await page.locator('#save-browser-form button[type="submit"]').click();
  await page.locator("#save-browser-dialog").waitFor({ state: "hidden" });
  const saved = await page.evaluate(async () => ({
    active: window.melodi.commands.getSong(),
    entries: (await window.melodi.commands.listBrowserSongs()).songs
  }));
  assert.deepEqual(saved.active, original);
  assert.equal(saved.entries.length, 2);
  assert.equal(saved.entries.find(song => song.id === original.id)?.title, "Original");
  const copy = saved.entries.find(song => song.title === "Library copy");
  assert.ok(copy && copy.id !== original.id);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), DRAFT_STORAGE_KEY), serializeProject(original));

  const replacement = { ...original, id: "imported-file-id", title: "Replacement file" };
  async function chooseFile() {
    const fileChooser = page.waitForEvent("filechooser");
    await page.locator('[data-action="open-project-file"]:visible').first().click();
    await (await fileChooser).setFiles({
      name: "example.melodi.json",
      mimeType: "application/json",
      buffer: Buffer.from(serializeProject(replacement))
    });
    await page.locator("#confirm-dialog").waitFor({ state: "visible" });
    assert.match(await page.locator("#confirm-dialog-message").textContent(), /Replacement file/);
  }

  await chooseFile();
  assert.equal(await page.locator("#confirm-dialog-cancel").evaluate(button => button === document.activeElement), true);
  await page.locator("#confirm-dialog-cancel").click();
  await page.locator("#confirm-dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => window.melodi.commands.getSong()), original);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), DRAFT_STORAGE_KEY), serializeProject(original));

  await chooseFile();
  await page.locator("#confirm-dialog-confirm").click();
  await waitForDraftTitle("Replacement file");
  assert.deepEqual(await page.evaluate(() => window.melodi.commands.getSong()), replacement);
});

test("Ctrl+K New Song runs the same confirmation and replacement as the project menu", async (t) => {
  const { page } = await openStudio(t);
  const previous = await page.evaluate(() => {
    window.melodi.commands.setLyrics("Keep these lyrics on cancel");
    return window.melodi.commands.getSong();
  });
  async function chooseNewSong() {
    await page.keyboard.press("Control+k");
    const query = page.locator("#command-palette-input");
    await query.fill("new");
    await query.press("Enter");
    await page.locator("#confirm-dialog").waitFor({ state: "visible" });
  }
  await chooseNewSong();
  await page.locator("#confirm-dialog-cancel").click();
  await page.locator("#confirm-dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => window.melodi.commands.getSong()), previous);

  await chooseNewSong();
  await page.locator("#confirm-dialog-confirm").click();
  await page.waitForFunction(id => window.melodi.commands.getSong().id !== id, previous.id);
  assert.equal(await page.evaluate(() => window.melodi.commands.getSong().lyrics.rawText), "");
});

test("invalid programmatic imports keep a shared song ephemeral", async (t) => {
  const { page, url } = await openStudio(t);
  await page.evaluate(() => window.melodi.commands.setSongTitle("Recovery draft"));
  await page.waitForFunction(
    key => JSON.parse(localStorage.getItem(key))?.song?.title === "Recovery draft", DRAFT_STORAGE_KEY
  );
  const initialDraft = await page.evaluate(key => localStorage.getItem(key), DRAFT_STORAGE_KEY);
  const sharedUrl = await createShareUrl(createBlankSong(() => "shared-fixture", "Shared fixture"), url);
  await page.goto(sharedUrl);
  await page.waitForFunction(() => window.melodi?.commands.getSong().title === "Shared fixture");

  const failures = await page.evaluate(() => {
    const { commands } = window.melodi;
    const codes = [];
    for (const op of [() => commands.loadSong({}), () => commands.importProject("{")]) {
      try { op(); } catch (error) { codes.push(error.code); }
    }
    commands.setSongTitle("Shared edits stay ephemeral");
    return codes;
  });
  assert.equal(failures.length, 2);
  assert.equal(new URL(page.url()).searchParams.get("m"), new URL(sharedUrl).searchParams.get("m"));
  assert.equal(await page.locator("#shared-source").evaluate(node => node.hidden), false);
  // Reload dispatches pagehide, which would flush any accidentally queued draft.
  await page.reload();
  await page.waitForFunction(() => window.melodi?.commands.getSong().title === "Shared fixture");
  assert.equal(await page.evaluate(key => localStorage.getItem(key), DRAFT_STORAGE_KEY), initialDraft);
});

test("Enter in the tempo field commits one edit that a single Undo restores", async (t) => {
  const { page } = await openStudio(t);
  const waitForDraftTempo = tempo => page.waitForFunction(
    ({ key, tempo }) => JSON.parse(localStorage.getItem(key))?.song?.timing.tempo === tempo,
    { key: DRAFT_STORAGE_KEY, tempo }
  );

  await page.evaluate(() => window.melodi.commands.setTempo(104));
  await waitForDraftTempo(104);
  await page.reload();
  await page.waitForFunction(() => window.melodi?.commands.getSong().timing.tempo === 104);

  await page.locator('[data-action="set-view-mode"][data-studio-view="piano-roll"]').click();
  const tempo = page.locator("#tempo-input");
  await tempo.fill("111");
  await tempo.press("Enter");
  await waitForDraftTempo(111);
  assert.equal(await page.evaluate(() => window.melodi.getState().history.undoDepth), 1);

  await page.locator("#undo").click();
  await waitForDraftTempo(104);
  await page.reload();
  await page.waitForFunction(() => Boolean(window.melodi));
  assert.equal(await page.evaluate(() => window.melodi.commands.getSong().timing.tempo), 104);
  assert.equal(await tempo.inputValue(), "104");
});

test("a readable agent link plays, preserves the draft and re-shares edits in Studio format", async (t) => {
  const { page, url } = await openStudio(t);
  await page.evaluate(() => window.melodi.commands.setSongTitle("Local draft"));
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.song?.title === "Local draft", DRAFT_STORAGE_KEY);
  await page.goto(url + "?song=Dm.D4:360.F4.A4.-,A.Cs5.D5&title=Hujan&drums=pop&bpm=84&transpose=2&bend=3:whole-release&vibrato=3:subtle&lyrics=Pagi&syllables=auto");
  await page.waitForFunction(() => window.melodi?.commands.getSong().title === "Hujan");
  const inspect = () => page.evaluate(() => {
    const song = window.melodi.commands.getSong();
    return [song.key, song.notes[0].pitch, song.notes[0].durationTicks, song.chords[0].rootPitchClass,
      song.notes[2].pitchBend[1].semitones, song.notes[2].vibrato.rateHz,
      song.lyrics.syllables.length, song.tracks[0].events.length];
  });
  const initial = await inspect();
  assert.deepEqual(initial, ["Em", 64, 360, 4, 2, 5.5, 2, 24]);
  assert.equal(await page.locator("#shared-source").evaluate(node => node.hidden), false);
  await page.locator("#play").click();
  await page.waitForFunction(() => window.melodi.getState().playback.currentTick > 0);
  await page.locator("#stop").click();
  const link = await page.evaluate(() => {
    window.melodi.commands.setSongTitle("Edited Hujan");
    return window.melodi.commands.getShareUrl();
  });
  assert.equal(new URL(link).searchParams.has("song"), false);
  assert.ok(new URL(link).searchParams.has("m"));
  await page.goto(link);
  await page.waitForFunction(() => window.melodi?.commands.getSong().title === "Edited Hujan");
  assert.deepEqual(await inspect(), initial);
  assert.deepEqual([...new URL(link).searchParams.keys()], ["m"]);
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).song.title, DRAFT_STORAGE_KEY), "Local draft");
});
