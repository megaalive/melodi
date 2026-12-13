import test from "node:test";
import assert from "node:assert/strict";
import { createBlankSong, createInitialSong } from "../src/core/model.js";
import { createCommands } from "../src/core/commands.js";
import { canonicalSongEndTick } from "../src/core/timeline.js";
import { planPercussionEvents, ticksToSeconds } from "../src/audio/transport.js";
import { deserializeProject, SCHEMA_VERSION, serializeProject } from "../src/core/serialization.js";
import { fromPortableProject, SHARE_VERSION, toPortableProject } from "../src/io/share.js";
import {
  GM_STANDARD_KIT,
  PERCUSSION_CAPABILITIES,
  percussionChokeGroup,
  percussionMidiNote
} from "../src/instruments/percussion.js";

function songFixture() {
  let next = 0;
  return createInitialSong(() => `song-${++next}`);
}

function deterministic(prefix) {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

test("GM percussion kit memakai piece identity, bukan MIDI pitch sebagai canonical identity", () => {
  assert.equal(GM_STANDARD_KIT.id, "gm-standard");
  assert.equal(percussionMidiNote("gm-standard", "kick"), 36);
  assert.equal(percussionMidiNote("gm-standard", "snare"), 38);
  assert.equal(percussionChokeGroup("gm-standard", "open-hi-hat"), "hi-hat");
  assert.equal(percussionChokeGroup("gm-standard", "closed-hi-hat"), "hi-hat");
  assert.equal(percussionMidiNote("gm-standard", "missing"), null);
  assert.deepEqual(PERCUSSION_CAPABILITIES, ["velocity", "timing", "pan", "tuning", "articulation", "choke"]);
});

test("percussion hit masuk melalui command boundary dan track dibuat lazily", () => {
  const commands = createCommands(songFixture(), { idFactory: deterministic("perc") });
  const first = commands.addPercussionHit({ pieceId: "kick", startTick: 0, velocity: 110 });
  const second = commands.addPercussionHit({ pieceId: "closed-hi-hat", startTick: 240, velocity: 82 });

  assert.equal(first.trackId, second.trackId);
  const [track] = commands.getSong().tracks;
  assert.equal(track.kind, "percussion");
  assert.equal(track.role, "rhythm");
  assert.equal(track.kitId, "gm-standard");
  assert.deepEqual(track.events.map((hit) => [hit.pieceId, hit.startTick, hit.velocity, hit.articulation]), [
    ["kick", 0, 110, "normal"],
    ["closed-hi-hat", 240, 82, "normal"]
  ]);

  const updated = commands.updatePercussionHit(track.id, second.hit.id, { velocity: 64, pan: -0.25, tuning: 1 });
  assert.equal(updated.velocity, 64);
  assert.equal(updated.pan, -0.25);
  assert.equal(updated.tuning, 1);

  assert.equal(commands.deletePercussionHit(track.id, first.hit.id), true);
  assert.deepEqual(commands.getSong().tracks[0].events.map((hit) => hit.id), [second.hit.id]);
  commands.undo();
  assert.equal(commands.getSong().tracks[0].events.length, 2);
});

test("one-step Pop groove follows the Loop, avoids duplicates, and undoes as one edit", () => {
  const commands = createCommands(songFixture(), { idFactory: deterministic("groove") });
  const loop = commands.getState().playback.loop;
  commands.setLoop(loop.startTick, loop.endTick);
  commands.setLoopEnabled(true);

  const applied = commands.applyDrumGroovePreset("pop");
  const track = commands.getSong().tracks.find((item) => item.kind === "percussion");
  assert.ok(track);
  assert.ok(track.events.some((hit) => hit.pieceId === "kick"));
  assert.ok(track.events.some((hit) => hit.pieceId === "snare"));
  assert.ok(track.events.some((hit) => hit.pieceId === "closed-hi-hat"));
  assert.equal(applied.addedCount, track.events.length);
  assert.equal(commands.applyDrumGroovePreset("pop").addedCount, 0);
  assert.equal(commands.getState().history.undoDepth, 1);

  commands.undo();
  assert.deepEqual(commands.getSong().tracks, []);
});

test("Pop groove on a blank project fills and repeats one bar in the song meter", () => {
  for (const [numerator, denominator, barTicks, hitCount, lastHit] of [
    [4, 4, 1920, 12, 1680],
    [6, 8, 1440, 8, 1200]
  ]) {
    const idFactory = deterministic(`blank-${numerator}-${denominator}`);
    const song = createBlankSong(idFactory);
    song.timing.timeSignature = { numerator, denominator };
    const commands = createCommands(song, { idFactory });
    const applied = commands.applyDrumGroovePreset("pop");
    assert.equal(applied.addedCount, hitCount);
    const rhythm = commands.getSong();
    assert.equal(rhythm.tracks[0].events.at(-1).startTick, lastHit);
    assert.ok(rhythm.tracks[0].events.some((hit) => hit.pieceId === "snare"));
    assert.equal(canonicalSongEndTick(rhythm), lastHit + 1);

    const loop = commands.getState().playback.loop;
    assert.deepEqual(loop, { enabled: true, startTick: 0, endTick: barTicks });
    const events = planPercussionEvents(rhythm, {
      audioNow: 0, anchorAudioTime: 0, anchorTick: 0, tempo: 120,
      lookAheadSeconds: ticksToSeconds(barTicks, 120), loop
    });
    assert.equal(events.filter((event) => event.cycle === 0).length, hitCount);
    assert.deepEqual(events.filter((event) => event.cycle === 1).map((event) => event.hit.pieceId).sort(),
      ["closed-hi-hat", "kick"]);
    assert.equal(commands.applyDrumGroovePreset("pop").addedCount, 0);
    commands.undo();
    assert.deepEqual(commands.getSong().tracks, []);
  }
});

test("an automatic drum-only range follows edited bars, preserving explicitly set bounds", async () => {
  const idFactory = deterministic("drum-bars");
  const applied = [];
  const commands = createCommands(createBlankSong(idFactory), {
    idFactory,
    audioPlayerFactory: () => ({
      async play() { return true; },
      getPosition() { return 0; },
      songChanged(_tick, loop) { applied.push({ ...loop }); },
      updateLoop() {},
      cancelPreview() {}
    })
  });

  const { trackId, hit } = commands.addPercussionHit({ pieceId: "kick", startTick: 0 });
  assert.equal(commands.getState().playback.loop.endTick, 1920);
  await commands.play();
  commands.updatePercussionHit(trackId, hit.id, { startTick: 1920 });
  assert.deepEqual(applied.at(-1), { enabled: true, startTick: 0, endTick: 3840 });
  commands.addPercussionHit({ pieceId: "closed-hi-hat", startTick: 3840 });
  assert.deepEqual(applied.at(-1), { enabled: true, startTick: 0, endTick: 5760 });
  commands.setLoop(0, 480);
  const groove = commands.applyDrumGroovePreset("pop");
  assert.ok(groove.addedCount > 0);
  assert.deepEqual(applied.at(-1), { enabled: true, startTick: 0, endTick: 480 });
  assert.equal(commands.resetLoopRange().endTick, 5760);
});

test("Pop caps an explicit one-tick range and pitched songs retain exact ends", () => {
  const commands = createCommands(createBlankSong(), { idFactory: deterministic("mixed") });
  commands.setLoop(0, 1);
  assert.equal(commands.applyDrumGroovePreset("pop").addedCount, 2);
  assert.equal(commands.getState().playback.loop.endTick, 1);
  commands.addNote({ startTick: 0, durationTicks: 960, pitch: 60 });
  assert.equal(commands.resetLoopRange().endTick, 960);
});

test("project schema v4 menyimpan percussion dan tetap membaca schema v1 tanpa tracks", () => {
  const commands = createCommands(songFixture(), { idFactory: deterministic("schema") });
  commands.addPercussionHit({ pieceId: "snare", startTick: 480, velocity: 96, articulation: "ghost" });

  const serialized = serializeProject(commands.getSong());
  const envelope = JSON.parse(serialized);
  assert.equal(SCHEMA_VERSION, 5);
  assert.equal(envelope.schemaVersion, 5);
  assert.equal(envelope.song.tracks[0].events[0].pieceId, "snare");
  assert.deepEqual(deserializeProject(serialized), commands.getSong());

  const legacySong = songFixture();
  delete legacySong.tracks;
  const migrated = deserializeProject({ schemaVersion: 1, song: legacySong });
  assert.deepEqual(migrated.tracks, []);
});

test("share v6 membawa percussion track tanpa membocorkan canonical IDs", () => {
  const commands = createCommands(songFixture(), { idFactory: deterministic("share-perc") });
  const added = commands.addPercussionHit({
    pieceId: "open-hi-hat",
    startTick: 720,
    velocity: 88,
    articulation: "normal",
    durationTicks: 480,
    pan: 0.2
  });
  const canonical = commands.getSong();
  const portable = toPortableProject(canonical);

  assert.equal(SHARE_VERSION, 7);
  const track = portable.project.tracks.find((item) => item.kind === "percussion");
  assert.ok(track);
  assert.equal(track.id, "percussion-1");
  assert.equal(track.kit, "gm-standard");
  assert.deepEqual(track.events, [["open-hi-hat", 720, 88, "normal", 480, 0.2, null]]);
  const serialized = JSON.stringify(portable);
  assert.equal(serialized.includes(added.trackId), false);
  assert.equal(serialized.includes(added.hit.id), false);

  const decoded = fromPortableProject(portable, deterministic("decoded"));
  assert.equal(decoded.tracks.length, 1);
  assert.notEqual(decoded.tracks[0].id, added.trackId);
  assert.notEqual(decoded.tracks[0].events[0].id, added.hit.id);
  assert.deepEqual(
    decoded.tracks[0].events.map(({ id, ...hit }) => hit),
    canonical.tracks[0].events.map(({ id, ...hit }) => hit)
  );
});
