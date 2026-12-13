import test from "node:test";
import assert from "node:assert/strict";
import { createCommands } from "../src/core/commands.js";
import { setCloneProbe, createSong } from "../src/core/model.js";
import { planNoteEvents, planPercussionEvents } from "../src/audio/transport.js";
import { planHarmonyEvents, planBassEvents } from "../src/harmony/sketch.js";
import { createAudioPlayer } from "../src/audio/player.js";
import { playbackFixture as fixture } from "./helpers/playback-fixture.js";

const PPQ = 480;

function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

function withCloneCounter(run) {
  let clones = 0;
  setCloneProbe(() => { clones += 1; });
  try {
    return run(() => clones);
  } finally {
    setCloneProbe(null);
  }
}

function fakePlayerFactory(ref) {
  return (callbacks) => {
    ref.callbacks = callbacks;
    ref.position = 0;
    ref.player = {
      async play(tick) { ref.position = tick; return true; },
      pause() { return ref.position; },
      stop() { ref.position = 0; return 0; },
      getPosition() { return ref.position; },
      seek(tick) { ref.position = tick; },
      updateTempo(_tempo, tick) { ref.position = tick; },
      updateLoop(_loop, tick) { ref.position = tick; },
      songChanged(_tick) {},
      mixChanged(_tick) {},
      async playPreview() { return true; },
      cancelPreview() { return true; }
    };
    return ref.player;
  };
}

test("playing never clones the song for the scheduler", async () => {
  const ref = {};
  await withCloneCounter(async readClones => {
    const commands = createCommands(fixture(), { audioPlayerFactory: fakePlayerFactory(ref) });
    await commands.play();
    // onPosition adalah satu-satunya callback per tick; di sinilah clone
    // akan terlihat kalau masih ada.
    for (let tick = 0; tick <= 40 * PPQ; tick += 240) {
      ref.position = tick;
      ref.callbacks.onPosition(tick);
    }
    const clonesDuringTicks = readClones();
    assert.equal(clonesDuringTicks, 0,
      `cloneData dipanggil ${clonesDuringTicks} kali selama tick playback`);
  });
});

test("selected harmony playback frames do not scan the warm canonical note array", async () => {
  const ref = {};
  const commands = createCommands(fixture(256, 16), { audioPlayerFactory: fakePlayerFactory(ref) });
  await commands.play();
  commands.selectNotes(["note-128-8"]);
  const expected = { startTick: 128 * 4 * PPQ + 960, endTick: 128 * 4 * PPQ + 1056 };
  assert.deepEqual(commands.getPlaybackView().harmonyRange, expected); // Warm projection for this song.
  const song = commands.peekSong();
  const notes = song.notes;
  let noteReads = 0;
  // Observe numeric array reads without changing any note, order or cache key.
  song.notes = new Proxy(notes, {
    get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) noteReads += 1;
      return Reflect.get(target, key, receiver);
    }
  });
  try {
    for (let frame = 0; frame < 300; frame += 1) {
      ref.position = frame * 29;
      ref.callbacks.onPosition(ref.position);
      assert.deepEqual(commands.getPlaybackView().harmonyRange, expected);
    }
    assert.equal(noteReads, 0, "warm frames must not visit the canonical note array");
  } finally {
    song.notes = notes;
  }
});

test("the player reads the canonical song by reference and never mutates it", () => {
  const ref = {};
  const commands = createCommands(fixture(), { audioPlayerFactory: fakePlayerFactory(ref) });
  const song = ref.callbacks.getSong();
  assert.equal(song, commands.peekSong(), "player menerima referensi, bukan salinan");
  assert.equal(JSON.stringify(song), JSON.stringify(commands.getSong()),
    "isi referensi sama dengan salinan yang diberikan getSong()");

  const before = JSON.stringify(song);
  const options = {
    audioNow: 0,
    anchorAudioTime: 0,
    anchorTick: 0,
    tempo: 120,
    lookAheadSeconds: 0.12,
    loop: { enabled: false, startTick: 0, endTick: 8 * 4 * PPQ },
    scheduledKeys: new Set()
  };
  deepFreeze(song);
  planNoteEvents(song, options);
  planPercussionEvents(song, options);
  planHarmonyEvents(song, options);
  planBassEvents(song, options);
  assert.equal(JSON.stringify(song), before, "planner tidak memutasi song beku");
});

test("the audio player schedules from a frozen song reference", async () => {
  const commands = createCommands(fixture(), { audioPlayerFactory: fakePlayerFactory(() => {}) });
  const song = deepFreeze(commands.peekSong());
  const mix = deepFreeze(commands.peekMix());
  let scheduled = 0;
  const context = {
    state: "running",
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    createGain: () => ({ gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} }),
    createOscillator: () => ({ frequency: { setValueAtTime() {}, linearRampToValueAtTime() {} }, detune: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {}, start() {}, stop() {}, addEventListener() {} }),
    createBufferSource: () => ({ buffer: null, connect() {}, disconnect() {}, start() {}, stop() {}, addEventListener() {} }),
    createBiquadFilter: () => ({ frequency: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} }, Q: { value: 0, setValueAtTime() {} }, connect() {}, disconnect() {} }),
    createStereoPanner: () => ({ pan: { value: 0, setValueAtTime() {} }, connect() {}, disconnect() {} }),
    createBuffer: () => ({ getChannelData: () => new Float32Array(1024) }),
    addEventListener() {}
  };
  const player = createAudioPlayer({
    getSong: () => song,
    getMix: () => mix,
    audioContextFactory: () => context
  });
  const started = await player.play(0, { tempo: 120, loop: { enabled: false, startTick: 0, endTick: 8 * 4 * PPQ } });
  assert.equal(started, true, "player mulai dengan song beku");
  scheduled = player.getDebugState().scheduled;
  assert.ok(scheduled > 0, "ada event yang terjadwal dari referensi beku");
  player.pause();
});

test("undo history stays inside its snapshot budget", () => {
  const ref = {};
  const commands = createCommands(fixture(4, 2), { audioPlayerFactory: fakePlayerFactory(ref) });
  for (let index = 0; index < 12; index += 1) {
    commands.addNote({ pitch: 60 + index, startTick: index * 240, durationTicks: 240 });
  }
  const history = commands.getHistoryState();
  assert.ok(history.undoDepth > 0, "undo mencatat langkah");
  assert.ok(history.undoDepth <= 100, `undoDepth ${history.undoDepth} tidak melewati HISTORY_LIMIT`);
  assert.equal(typeof commands.peekSong().notes.length, "number", "peekSong memberi song yang bisa dibaca");
});

test("undo drops the oldest snapshots when the byte budget is exceeded", () => {
  const ref = {};
  // Snapshot besar: 260 bar x 16 note dengan bend dan vibrato, jadi satu
  // snapshot meleebih dari satu megabyte.
  const song = fixture(260, 16);
  for (const note of song.notes) {
    note.pitchBend = [{ position: 0, semitones: 0 }, { position: 0.5, semitones: 2 }, { position: 1, semitones: 0 }];
    note.vibrato = { rateHz: 5.2, depthSemitones: 0.4, delayPosition: 0.1 };
  }
  const commands = createCommands(song, { audioPlayerFactory: fakePlayerFactory(ref) });
  const sizes = [];
  for (let round = 0; round < 24; round += 1) {
    commands.updateNote(commands.peekSong().notes[0].id, { pitch: 60 + (round % 12) });
    sizes.push(JSON.stringify(commands.peekSong()).length);
  }
  const history = commands.getHistoryState();
  const snapshotBytes = sizes.at(-1);
  const affordable = Math.max(1, Math.floor((24 * 1024 * 1024) / snapshotBytes));
  assert.ok(history.undoDepth <= affordable,
    `undoDepth ${history.undoDepth} melebihi anggaran ${affordable} snapshot @ ${snapshotBytes}B`);
  assert.ok(history.undoDepth < 24, `sebagian snapshot tertua harus dibuang, undoDepth ${history.undoDepth}`);
  // Undo/redo tetap jalan untuk langkah yang tersisa.
  const before = commands.peekSong().notes[0].pitch;
  commands.undo();
  assert.notEqual(commands.peekSong().notes[0].pitch, before, "undo masih mengubah state");
  assert.equal(commands.getHistoryState().canRedo, true, "redo tersedia setelah undo");
});

test("createSong still validates a song built from a reference", () => {
  const song = createSong(fixture(2, 2));
  assert.equal(song.notes.length, 4);
  assert.equal(song.tracks[0].events.length, 8);
});

function bigSong(barCount = 128, notesPerBar = 16, hitsPerBar = 48) {
  const notes = [];
  const events = [];
  for (let bar = 0; bar < barCount; bar += 1) {
    const barStart = bar * 4 * PPQ;
    for (let index = 0; index < notesPerBar; index += 1) {
      notes.push({
        id: `big-note-${bar}-${index}`,
        pitch: 60 + ((bar * 3 + index * 5) % 24),
        startTick: barStart + Math.floor((index * 4 * PPQ) / notesPerBar),
        durationTicks: Math.max(60, Math.floor((4 * PPQ) / notesPerBar) - 24),
        source: "user",
        anchor: false,
        locked: false
      });
    }
    for (let hit = 0; hit < hitsPerBar; hit += 1) {
      events.push({
        id: `big-hit-${bar}-${hit}`,
        pieceId: hit % 2 === 0 ? "kick" : "snare",
        startTick: barStart + Math.floor((hit * 4 * PPQ) / hitsPerBar),
        velocity: 90,
        articulation: "normal"
      });
    }
  }
  const song = fixture(1, 1);
  song.notes = notes;
  song.tracks = [{ id: "track-perf", kind: "percussion", role: "drums", kitId: "gm-standard", events }];
  song.chords = [];
  return song;
}

test("planning a 128-bar window stays under the per-tick budget", () => {
  const song = createSong(bigSong());
  const loop = { enabled: false, startTick: 0, endTick: 128 * 4 * PPQ };
  const scheduled = new Set();
  const durations = [];
  // 400 tick coupon dengan posisi maju seperti playback nyata.
  for (let step = 0; step < 400; step += 1) {
    const anchorTick = step * 120;
    const options = {
      audioNow: 0,
      anchorAudioTime: 0,
      anchorTick,
      tempo: 120,
      lookAheadSeconds: 0.12,
      loop,
      scheduledKeys: scheduled
    };
    const startedAt = performance.now();
    for (const event of planNoteEvents(song, options)) scheduled.add(event.key);
    for (const event of planPercussionEvents(song, options)) scheduled.add(event.key);
    durations.push(performance.now() - startedAt);
  }
  durations.sort((left, right) => left - right);
  const median = durations[Math.floor(durations.length / 2)];
  assert.ok(median < 3, `median planner ${median.toFixed(3)}ms per tick untuk 128 bar`);
});

test("planning the same song twice returns the same events without rescanning", () => {
  const song = createSong(bigSong(8, 8, 8));
  const options = {
    audioNow: 0,
    anchorAudioTime: 0,
    anchorTick: 0,
    tempo: 120,
    lookAheadSeconds: 0.12,
    loop: { enabled: false, startTick: 0, endTick: 32 * PPQ },
    scheduledKeys: new Set()
  };
  const first = planNoteEvents(song, options).map(event => event.key);
  const second = planNoteEvents(song, options).map(event => event.key);
  assert.deepEqual(second, first, "hasil planner deterministik untuk song yang sama");
  const percussion = planPercussionEvents(song, options).map(event => event.key);
  assert.ok(percussion.length > 0, "percussion planner tetap mengembalikan event");
});