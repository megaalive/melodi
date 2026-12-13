import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PPQ, createSong } from "../src/core/model.js";
import { createCommands } from "../src/core/commands.js";
import { createIdeasView } from "../src/ui/ideas-view.js";

// L2: rekaman harus terlihat jelas (jumlah nada, waktu, hitung masuk), bisa
// berhenti sendiri, dan jeda awal tidak ikut masuk ke take.
const SCALE = Object.freeze({ name: "major", intervals: [0, 2, 4, 5, 7, 9, 11] });

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value)
  };
}

function makeHarness({ clock = 10, autoStop = true, outputLatency = 0, autoStopBarFactor = 0.01 } = {}) {
  let now = clock;
  let audioState = "running";
  const clicks = [];
  const previews = [];
  const released = [];
  const song = createSong({
    id: "song-recording",
    title: "Ide",
    timing: { ppq: PPQ, tempo: 120, timeSignature: { numerator: 4, denominator: 4 } },
    key: "C",
    scale: SCALE,
    sections: [{ id: "section-1", name: "Verse", phraseIds: ["phrase-1"] }],
    phrases: [{ id: "phrase-1", noteIds: [] }],
    notes: [],
    lyrics: { rawText: "", syllables: [] },
    chords: []
  });
  const player = {
    now: () => now,
    outputLatency: () => outputLatency,
    contextState: () => audioState,
    prime: async () => true,
    click: (atTime, accent) => { clicks.push({ atTime, accent }); return true; },
    noteOn: () => true,
    noteOff(pitch) { released.push(pitch); return true; },
    noteOffAll: () => {},
    cancelPreview: () => true,
    playPreview: (notes, options) => { previews.push({ notes, options }); return true; }
  };
  const banner = { textContent: "", hidden: true };
  const status = { textContent: "" };
  const fields = {
    '[data-entity="ideas-record-banner"]': banner,
    '[data-entity="ideas-status"]': status
  };
  const listeners = new Map();
  const root = {
    dataset: {},
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(listener);
    },
    querySelector: selector => fields[selector] ?? null,
    querySelectorAll: () => []
  };
  const commands = createCommands(song);
  const view = createIdeasView({
    root,
    commands,
    translate: (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key),
    getPlayer: () => player,
    storage: memoryStorage(),
    autoStopIdleMs: 40,
    autoStopBarFactor
  });
  view.onChange(() => view.render());
  view.setCountIn(false);
  view.setSnap("1/16");
  view.setAutoStop(autoStop);
  return {
    view,
    commands,
    root,
    banner,
    status,
    clicks,
    previews,
    released,
    pointer(type, pointerId, pitch) {
      const key = pitch === undefined ? null : { dataset: { pitch: String(pitch) }, classList: { add() {} } };
      const event = { pointerId, target: { closest: () => key }, preventDefault() {} };
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
    advance(seconds) { now += seconds; },
    setAudioState(value) { audioState = value; },
    get clock() { return now; }
  };
}

const secondsPerTick = 60 / (PPQ * 120);

test("jeda awal dipangkas: nada pertama 3 detik setelah Rekam berakhir di tick 0", async () => {
  const harness = makeHarness();
  await harness.view.startRecording();
  harness.advance(3);
  harness.view.noteOn(60);
  harness.advance(0.5);
  harness.view.noteOff();
  harness.advance(0.5);
  harness.view.noteOn(64);
  harness.advance(0.5);
  harness.view.noteOff();
  const take = harness.view.stopRecording();
  assert.ok(take, "take terbentuk");
  assert.equal(take.notes[0].startTick, 0, "nada pertama dipindah ke tick 0");
  assert.ok(take.notes[1].startTick > 0, "ritme relatif tetap");
  const gapBefore = 0.5 / secondsPerTick;
  const gapAfter = (take.notes[1].startTick - (take.notes[0].startTick + take.notes[0].durationTicks));
  assert.ok(Math.abs(gapBefore - gapAfter) <= 120, "selisih antar nada tidak berubah oleh pemangkasan, selisih satu grid 1/16");
});

test("hitung masuk hidup: jeda di bawah satu birama tidak digeser, di atas satu birama dipangkas ke baris", async () => {
  const bar = PPQ * 4;
  const shortGap = makeHarness();
  shortGap.view.setCountIn(true);
  await shortGap.view.startRecording();
  assert.equal(shortGap.view.state.recording, "countin");
  shortGap.advance(2 + 0.4);
  shortGap.view.noteOn(60);
  shortGap.advance(0.5);
  shortGap.view.noteOff();
  const insideBar = shortGap.view.stopRecording();
  assert.ok(insideBar);
  assert.ok(insideBar.notes[0].startTick > 0 && insideBar.notes[0].startTick < bar,
    `jeda ${insideBar.notes[0].startTick} tick tetap di dalam birama pertama`);

  const longGap = makeHarness();
  longGap.view.setCountIn(true);
  await longGap.view.startRecording();
  longGap.advance(2 + 3);
  longGap.view.noteOn(60);
  longGap.advance(0.5);
  longGap.view.noteOff();
  const trimmed = longGap.view.stopRecording();
  assert.ok(trimmed);
  const rawFirst = 3 / secondsPerTick;
  const expected = rawFirst - Math.floor(rawFirst / bar) * bar;
  assert.ok(Math.abs(trimmed.notes[0].startTick - expected) <= 120,
    `jeda ${trimmed.notes[0].startTick} tick harus sisa dari kelipatan birama ${bar}`);
});

test("count-in updates the readout and starts a silent two-bar recording without a key press", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = makeHarness({ autoStopBarFactor: 1 });
  const { view, root, banner, status } = h;
  view.setCountIn(true);
  view.setAutoStopBars(2);
  await view.startRecording();
  assert.equal(root.dataset.countIn, "true");
  assert.equal(root.dataset.recording, "false");
  assert.equal(status.textContent, 'ideasCountIn:{"seconds":2}');
  assert.equal(h.clicks.length, 4);

  h.advance(1);
  t.mock.timers.tick(1000);
  assert.equal(status.textContent, 'ideasCountIn:{"seconds":1}');
  assert.equal(root.dataset.countIn, "true");
  h.advance(1);
  t.mock.timers.tick(1000);
  assert.equal(view.state.recording, true);
  assert.equal(root.dataset.countIn, "false");
  assert.equal(root.dataset.recording, "true");
  assert.match(banner.textContent, /^ideasRecordingBanner/);

  h.advance(3.999);
  t.mock.timers.tick(3999);
  assert.equal(view.state.recording, true);
  h.advance(0.001);
  t.mock.timers.tick(1);
  assert.equal(view.state.recording, false);
  assert.equal(root.dataset.recording, "false");
  assert.equal(banner.hidden, true);
  assert.deepEqual(view.state.takes, []);
  assert.deepEqual(h.previews, []);
});

test("count-in waits for a running audio clock if the timer fires early or audio stalls", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = makeHarness({ autoStop: false });
  const { view } = h;
  view.setCountIn(true);
  await view.startRecording();
  h.advance(1.95);
  // Wall clock has reached the deadline, audio clock has not.
  t.mock.timers.tick(2000);
  assert.equal(view.state.recording, "countin");
  h.setAudioState("suspended");
  h.advance(0.05);
  t.mock.timers.tick(3000);
  assert.equal(view.state.recording, "countin");
  h.setAudioState("running");
  t.mock.timers.tick(1000);
  assert.equal(view.state.recording, true);
  assert.equal(view.state.startedAt, 12, "timer must not move the capture origin");
  view.stopRecording();
});

test("the first key exactly at the audio boundary records even before the timer runs", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = makeHarness({ autoStop: false });
  const { view, root } = h;
  view.setCountIn(true);
  view.setQuantize("off");
  await view.startRecording();
  h.advance(1.875);
  view.pressKey("a");
  view.pressKey("s");
  assert.deepEqual(h.released, [60], "a second count-in key releases the previous monitor voice");
  h.advance(0.125);
  view.pressKey("d");
  assert.equal(root.dataset.recording, "true");
  assert.deepEqual(h.released, [60, 62], "monitor note held through the deadline is discarded");
  view.releaseKey("s");
  assert.equal(view.state.openPitch, 64, "releasing the discarded key must not end the new note");
  h.advance(0.25);
  view.releaseKey("d");
  t.mock.timers.tick(3000);
  assert.equal(view.state.recording, true, "the old timer did not stop or restart capture");
  const take = view.stopRecording();
  assert.deepEqual(take.notes, [{ pitch: 64, startTick: 0, durationTicks: 240 }]);
  assert.deepEqual(h.released, [60, 62, 64]);
});

test("a scheduled count-in completion releases a held monitor note without capturing it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = makeHarness({ autoStop: false });
  const { view } = h;
  view.setCountIn(true);
  await view.startRecording();
  h.advance(1.875);
  view.pressKey("a");
  h.advance(0.125);
  t.mock.timers.tick(2000);
  assert.equal(view.state.recording, true);
  assert.equal(view.state.openPitch, null);
  assert.deepEqual(h.released, [60]);
  view.releaseKey("a");
  assert.equal(view.stopRecording(), null);
  assert.deepEqual(view.state.takes, []);
});

test("manual Stop and suspend cancel count-in even when settings change or a later take starts", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = makeHarness({ autoStopBarFactor: 1 });
  const { view } = h;
  view.setCountIn(true);
  await view.startRecording();
  h.advance(0.5);
  t.mock.timers.tick(500);
  view.pressKey("a");
  assert.equal(view.stopRecording(), null);
  assert.deepEqual(h.released, [60]);

  await view.startRecording();
  h.advance(1.5);
  t.mock.timers.tick(1500);
  assert.equal(view.state.recording, "countin");
  view.setAutoStop(false);
  view.setAutoStopBars(8);
  h.advance(0.5);
  t.mock.timers.tick(500);
  assert.equal(view.state.recording, true, "auto-stop controls must not cancel the count-in");
  assert.equal(view.stopRecording(), null);

  await view.startRecording();
  view.suspend();
  h.advance(20);
  t.mock.timers.tick(20000);
  assert.equal(view.state.recording, false);
  assert.deepEqual(view.state.takes, []);
});

test("Ideas releases only the owned pointer note, including lost capture", async () => {
  for (const newerUpFirst of [false, true]) {
    const h = makeHarness({ autoStop: false });
    const { view, commands } = h;
    const before = { song: commands.getSong(), history: commands.getState().history };
    view.setQuantize("off");
    await view.startRecording();

    h.pointer("pointerdown", 7, 60);
    h.advance(0.25);
    h.pointer("pointerdown", 9, 64);
    assert.deepEqual(h.released, [60]);
    assert.equal(view.state.openPitch, 64);

    h.pointer("lostpointercapture", 7);
    if (!newerUpFirst) h.pointer("pointerup", 7);
    assert.equal(view.state.openPitch, 64, "the old pointer cannot finish the new note");
    h.advance(0.25);

    if (newerUpFirst) {
      h.pointer("pointerup", 9);
      h.pointer("lostpointercapture", 9);
      h.pointer("pointerup", 7);
    } else {
      h.pointer("lostpointercapture", 9);
      assert.equal(view.state.openPitch, null, "lost capture ends the owned note without pointerup");
      h.pointer("pointerup", 9);
    }

    assert.equal(view.state.openPitch, null);
    assert.deepEqual(h.released, [60, 64], "pointerup and lost capture release at most once");
    assert.deepEqual(view.stopRecording().notes, [
      { pitch: 60, startTick: 0, durationTicks: 240 },
      { pitch: 64, startTick: 240, durationTicks: 240 }
    ]);
    assert.deepEqual({ song: commands.getSong(), history: commands.getState().history }, before);
    view.suspend();
  }
});

test("equal-length recordings keep separate identities and only the newest five takes", async () => {
  const h = makeHarness({ autoStop: false });
  const { view } = h;
  async function record(pitch) {
    await view.startRecording();
    view.noteOn(pitch);
    h.advance(0.25);
    view.noteOff();
    return view.stopRecording();
  }

  const first = await record(60);
  const second = await record(62);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(view.state.takes.map(take => take.notes[0].pitch), [62, 60]);

  const sample = view.loadSampleTake();
  assert.equal(view.loadSampleTake().id, sample.id, "the sample still replaces the same sample card");
  assert.deepEqual(view.state.takes.map(take => take.id), [sample.id, second.id, first.id]);
  const later = [];
  for (const pitch of [64, 65, 67]) later.push(await record(pitch));
  assert.deepEqual(view.state.takes.map(take => take.id), [...later.reverse().map(take => take.id), sample.id, second.id]);
  view.suspend();
});

test("manual Stop records the held final note using the compensated audio clock", async () => {
  const h = makeHarness({ autoStop: false, outputLatency: 0.125 });
  const { view } = h;
  view.setCountIn(true);
  view.setQuantize("off");
  await view.startRecording();
  h.advance(2.25);
  view.pressKey("d");
  h.advance(0.25);
  view.releaseKey("d");
  h.advance(0.375);
  view.pressKey("a");
  h.advance(0.375);
  const take = view.stopRecording();

  assert.deepEqual(take.notes, [
    { pitch: 64, startTick: 120, durationTicks: 240 },
    { pitch: 60, startTick: 720, durationTicks: 360 }
  ]);
  assert.equal(view.state.openPitch, null);
  assert.deepEqual(h.released, [64, 60], "Stop releases the still-held monitor voice");
  view.releaseKey("a");
  assert.equal(view.stopRecording(), null);
  assert.deepEqual(h.released, [64, 60]);
  assert.deepEqual(view.state.takes, [take]);
  assert.equal(h.previews.length, 1);
  view.suspend();
});

test("a fixed two-bar timer stops at the deadline and closes a held note only once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = makeHarness({ autoStopBarFactor: 1 });
  const { view } = h;
  view.setAutoStopBars(2);
  view.setQuantize("off");
  await view.startRecording();
  view.noteOn(64);
  h.advance(0.25);
  t.mock.timers.tick(250);
  view.noteOff();
  h.advance(3);
  t.mock.timers.tick(3000);
  assert.equal(view.state.recording, true);
  view.noteOn(60);
  h.advance(0.75);
  t.mock.timers.tick(750);

  assert.equal(view.state.recording, false);
  assert.equal(view.state.takes.length, 1);
  assert.deepEqual(view.state.takes[0].notes, [
    { pitch: 64, startTick: 0, durationTicks: 240 },
    { pitch: 60, startTick: 3120, durationTicks: 720 }
  ]);
  view.noteOff();
  assert.equal(view.stopRecording(), null);
  t.mock.timers.tick(4000);
  assert.equal(view.state.takes.length, 1);
  assert.deepEqual(h.released, [64, 60]);
  assert.equal(h.previews.length, 1);
  view.suspend();
});

test("berhenti otomatis menutup rekaman dan memutar take sekali", async () => {
  const harness = makeHarness();
  await harness.view.startRecording();
  harness.view.noteOn(60);
  harness.advance(0.25);
  harness.view.noteOff();
  await new Promise(resolve => setTimeout(resolve, AUTO_STOP_WAIT_MS));
  assert.equal(harness.view.state.recording, false, "rekaman berhenti sendiri");
  assert.equal(harness.view.state.takes.length, 1, "take tersimpan tepat sekali");
  assert.equal(harness.previews.length, 1, "take diputar sekali");
  harness.view.suspend();
});

test("batas birama menghentikan rekaman meski nada masih dimainkan", async () => {
  const harness = makeHarness();
  harness.view.setAutoStopBars(2);
  await harness.view.startRecording();
  harness.view.noteOn(60);
  await new Promise(resolve => setTimeout(resolve, AUTO_STOP_WAIT_MS));
  assert.equal(harness.view.state.recording, false, "dua birama cukup");
  assert.equal(harness.view.state.takes.length, 1);
  harness.view.suspend();
});

test("berhenti otomatis dimatikan membuat rekaman berjalan terus", async () => {
  const harness = makeHarness({ autoStop: false });
  await harness.view.startRecording();
  harness.view.noteOn(60);
  harness.advance(0.25);
  harness.view.noteOff();
  await new Promise(resolve => setTimeout(resolve, AUTO_STOP_WAIT_MS));
  assert.equal(harness.view.state.recording, true, "tanpa berhenti otomatis rekaman terus");
  assert.equal(harness.view.state.takes.length, 0);
  harness.view.stopRecording();
  harness.view.suspend();
});

test("rekaman tanpa nada tidak membuat kartu take", async () => {
  const harness = makeHarness();
  await harness.view.startRecording();
  const take = harness.view.stopRecording();
  assert.equal(take, null);
  assert.equal(harness.view.state.takes.length, 0);
});

test("teks spanduk merekam tersedia dalam bahasa Indonesia dan Inggris", () => {
  const messages = readFileSync(new URL("../src/i18n/messages.js", import.meta.url), "utf8");
  for (const [key, id, en] of [
    ["ideasCountInBanner", "Hitung masuk 1-2-3-4", "Count-in 1-2-3-4"],
    ["ideasAutoStopLabel", "Berhenti otomatis", "Stop automatically"],
    ["ideasAutoStopBarsLabel", "Batas birama", "Bar limit"],
    ["ideasAutoStopBarsFree", "Bebas", "Free"],
    ["ideasAudioReady", "Suara: siap", "Sound: ready"],
    ["ideasAudioTap", "Suara: ketuk untuk mengaktifkan", "Sound: tap to enable"]
  ]) {
    assert.match(messages, new RegExp(`${key}: "${id}"`), `${key} bahasa Indonesia`);
    assert.match(messages, new RegExp(`${key}: "${en}"`), `${key} bahasa Inggris`);
  }
  assert.match(messages, /ideasRecordingBanner: "Merekam - mainkan nada, lalu tekan Berhenti/);
  assert.match(messages, /ideasRecordingBanner: "Recording - play notes, then press Stop/);
  assert.match(messages, /ideasEmptyStepOne: "Tekan Rekam, lalu mainkan nada.*tuts di layar.*keyboard/);
});

const AUTO_STOP_WAIT_MS = 60;