import test from "node:test";
import assert from "node:assert/strict";
import { PPQ, createSong } from "../src/core/model.js";
import { createCommands } from "../src/core/commands.js";
import { createAudioPlayer } from "../src/audio/player.js";
import { createIdeasView } from "../src/ui/ideas-view.js";

// L1: audio tangkap ide harus siap sebelum nada pertama. Context yang baru
// dibuat di browser suspended beberapa milidetik, jadi test memakai context
// palsu yang butuh 15 ms sebelum running.
const SCALE = Object.freeze({ name: "major", intervals: [0, 2, 4, 5, 7, 9, 11] });
const RESUME_MS = 15;

function song() {
  return createSong({
    id: "song-audio-ready",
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
}

/** Context palsu: suspended sampai 15 ms setelah resume() dipanggil. */
class SuspendedContext {
  constructor({ resumeMs = RESUME_MS } = {}) {
    this.resumeMs = resumeMs;
    this.state = "suspended";
    this.currentTime = 1;
    this.destination = {};
    this.listeners = new Map();
    this.oscillators = [];
    this.bufferSources = [];
    this.ended = [];
    this.resumeCalls = 0;
    this.pendingResume = [];
  }

  addEventListener(name, callback) { this.listeners.set(name, callback); }

  setState(state) {
    this.state = state;
    this.listeners.get("statechange")?.();
  }

  resume() {
    this.resumeCalls += 1;
    const done = new Promise(resolve => setTimeout(() => {
      this.currentTime += 0.015;
      this.setState("running");
      resolve();
    }, this.resumeMs));
    this.pendingResume.push(done);
    return done;
  }

  createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
  createOscillator() {
    const oscillator = {
      frequency: param(),
      listeners: {},
      addEventListener(name, callback) { this.listeners[name] = callback; },
      connect() {}, disconnect() {},
      start(time) { this.startTime = time; },
      stop(time) { this.stopTime = time; if (!this.stopped) { this.stopped = true; this.listeners.ended?.(); } }
    };
    this.oscillators.push(oscillator);
    return oscillator;
  }
  createBuffer(length) { return { length, getChannelData: () => new Float32Array(length) }; }
  createBiquadFilter() { return { frequency: param(), Q: param(), connect() {}, disconnect() {} }; }
  createBufferSource() {
    const context = this;
    const source = {
      listeners: {},
      disconnectCalls: 0,
      stopCalls: [],
      addEventListener(name, callback) { this.listeners[name] = callback; },
      connect() {},
      disconnect() { this.disconnectCalls += 1; },
      start(time) { this.startTime = time; },
      stop(time) {
        this.stopCalls.push(time);
        if (time <= context.currentTime) this.end();
      },
      end() {
        if (this.ended) return;
        this.ended = true;
        this.listeners.ended?.();
      }
    };
    this.bufferSources.push(source);
    return source;
  }

  liveVoices() {
    return this.oscillators.filter(oscillator => oscillator.startTime !== undefined && !oscillator.stopped).length;
  }
}

function param() {
  return {
    value: 0,
    setValueAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value) { this.value = value; },
    exponentialRampToValueAtTime(value) { this.value = value; },
    cancelScheduledValues() {},
    cancelAndHoldAtTime() {}
  };
}

function makePlayer(context) {
  return createAudioPlayer({ getSong: song, audioContextFactory: () => context });
}

function makeView(player, handlers = new Map()) {
  const root = {
    addEventListener(type, handler) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(handler);
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const view = createIdeasView({
    root,
    commands: createCommands(song()),
    translate: key => key,
    getPlayer: () => player,
    storage: null
  });
  return { view, handlers };
}

test("prime() mengembalikan true hanya setelah context benar-benar berjalan", async () => {
  const context = new SuspendedContext();
  const player = makePlayer(context);
  assert.equal(player.contextState(), "unknown", "context belum ada sebelum prime");
  const started = await player.prime();
  assert.equal(started, true);
  assert.equal(player.contextState(), "running");
  assert.equal(context.resumeCalls, 1);
});

test("Rekam pertama: keempat klik hitung masuk terjadwal setelah resume", async () => {
  const context = new SuspendedContext();
  const player = makePlayer(context);
  const { view } = makeView(player);
  view.setCountIn(true);
  const started = await view.startRecording();
  assert.equal(started, true, "rekaman mulai setelah audio siap");
  const bar = PPQ * 4;
  assert.equal(context.bufferSources.length, bar / PPQ, "keempat klik terjadwal");
  assert.equal(view.state.recording, "countin");
  const spacing = 60 / (PPQ * 120) * PPQ;
  for (let index = 1; index < context.bufferSources.length; index += 1) {
    assert.ok(Math.abs(context.bufferSources[index].startTime - context.bufferSources[index - 1].startTime - spacing) < 1e-9,
      "klik dihitung dari jam audio yang sedang berjalan");
  }
  view.stopRecording();
});

test("stopping or leaving a count-in cancels future click sources and a new recording schedules cleanly", async (t) => {
  const context = new SuspendedContext();
  context.setState("running");
  const { view } = makeView(makePlayer(context));
  t.after(() => view.suspend());
  await view.startRecording();
  const first = context.bufferSources.slice();
  assert.equal(first.length, 4);
  assert.ok(first.every(source => source.stopCalls.length === 1 && !source.ended));
  context.currentTime += 0.1;
  first[0].end();
  assert.equal(view.stopRecording(), null);
  assert.equal(first[0].stopCalls.length, 1, "a naturally ended click was already removed");
  for (const source of first.slice(1)) {
    assert.equal(source.stopCalls.at(-1), context.currentTime);
    assert.ok(source.stopCalls.at(-1) < source.startTime, "future source stops before its start");
  }
  assert.ok(first.every(source => source.ended && source.disconnectCalls === 1));

  await view.startRecording();
  const second = context.bufferSources.slice(4);
  assert.equal(second.length, 4);
  assert.ok(second.every(source => source.stopCalls.length === 1 && !source.ended));
  view.suspend();
  assert.ok(second.every(source => source.stopCalls.length === 2 && source.ended && source.disconnectCalls === 1));
  assert.ok(first.every(source => source.disconnectCalls === 1));
  assert.deepEqual(view.state.takes, []);
});

test("canceling count-in clicks does not release a monitor voice", async () => {
  const context = new SuspendedContext();
  context.setState("running");
  const player = makePlayer(context);
  await player.prime();
  player.click(context.currentTime + 1, true);
  player.noteOn(60);
  player.cancelCountInClicks();
  assert.equal(context.bufferSources[0].ended, true);
  assert.equal(player.monitorVoiceCount(), 1);
  assert.equal(player.noteOff(60), true);
});

test("only one recording starts while the audio context resumes", async () => {
  const context = new SuspendedContext();
  const { view } = makeView(makePlayer(context));
  const [first, second] = await Promise.all([view.startRecording(), view.startRecording()]);
  assert.deepEqual([first, second], [true, false]);
  assert.equal(context.resumeCalls, 1);
  assert.equal(context.bufferSources.length, 4);
  view.stopRecording();
});

test("suspending Ideas while the audio context resumes cancels the pending recording", async () => {
  const context = new SuspendedContext();
  const { view } = makeView(makePlayer(context));
  const started = view.startRecording();
  view.suspend();
  assert.equal(await started, false);
  assert.equal(context.bufferSources.length, 0);
  assert.equal(view.state.recording, false);
  assert.equal(await view.startRecording(), true, "a fresh recording can start after cancellation");
  assert.equal(context.bufferSources.length, 4);
  view.stopRecording();
});

test("count-in monitoring releases superseded voices and captures only notes started after the deadline", async (t) => {
  const context = new SuspendedContext();
  context.setState("running");
  context.currentTime = 10;
  const player = makePlayer(context);
  const { view } = makeView(player);
  t.after(() => view.suspend());
  view.setQuantize("off");
  await view.startRecording();
  context.currentTime = 11.9;
  view.noteOn(60);
  view.noteOn(62);
  assert.equal(player.monitorVoiceCount(), 1);
  assert.equal(context.liveVoices(), 1);
  context.currentTime = 12.1;
  view.noteOn(64);
  assert.equal(player.monitorVoiceCount(), 1);
  context.currentTime = 12.35;
  view.noteOff();
  assert.deepEqual(view.stopRecording().notes, [{ pitch: 64, startTick: 96, durationTicks: 240 }]);
  assert.equal(player.monitorVoiceCount(), 0);
  assert.equal(context.liveVoices(), 0);
});

test("noteOn pertama berbunyi setelah resume, bukan hilang, dan terlambat <= 50 ms", async () => {
  const context = new SuspendedContext();
  const player = makePlayer(context);
  const before = context.currentTime;
  const accepted = player.noteOn(60, 100);
  assert.equal(accepted, true, "nada diterima walau context belum running");
  assert.equal(player.pendingNoteCount(), 1, "nada ditahan sampai resume selesai");
  const resumed = await player.prime();
  assert.equal(resumed, true);
  assert.equal(player.pendingNoteCount(), 0, "nada sudah diputar");
  assert.equal(context.oscillators.length, 1, "ada satu osilator berbunyi");
  const delaySeconds = context.oscillators[0].startTime - before;
  assert.ok(delaySeconds <= 0.05, `nada terlambat ${(delaySeconds * 1000).toFixed(0)} ms, harus <= 50 ms`);
});

test("noteOff sebelum resume membatalkan nada tertunda tanpa meninggalkan node", async () => {
  const context = new SuspendedContext();
  const player = makePlayer(context);
  player.noteOn(62, 100);
  assert.equal(player.noteOff(62), true, "noteOff membatalkan nada tertunda");
  assert.equal(player.pendingNoteCount(), 0);
  await player.prime();
  assert.equal(context.oscillators.length, 0, "tidak ada node yang dibuat");
  assert.equal(player.monitorVoiceCount(), 0, "tidak ada suara bocor");
});

test("noteOn dan noteOff yang bergantian membersihkan node dengan rapi", async () => {
  const context = new SuspendedContext();
  const player = makePlayer(context);
  player.noteOn(64, 100);
  player.noteOff(64);
  player.noteOn(67, 100);
  await player.prime();
  player.noteOff(67);
  assert.equal(player.monitorVoiceCount(), 0, "semua suara dilepas");
  assert.equal(context.liveVoices(), 0, "tidak ada osilator yang menggantung");
});

test("prime() pada gerakan pertama di tab Ide lalu tuts langsung berbunyi", async () => {
  const context = new SuspendedContext();
  const player = makePlayer(context);
  const { view, handlers } = makeView(player);
  for (const type of ["pointerup", "click", "keydown"]) {
    assert.ok(handlers.has(type), `Ide memasang pengaktiv audio pada ${type}`);
  }
  for (const handler of handlers.get("pointerup")) handler({ target: { closest: () => null } });
  await new Promise(resolve => setTimeout(resolve, RESUME_MS + 5));
  assert.equal(player.contextState(), "running", "primer gerakan mengaktifkan context");
  assert.equal(view.audioReady(), true);
});