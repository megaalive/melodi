// Run: node tools/harmony-playback-bench.mjs /path/to/baseline /path/to/candidate
// Timings cover the JS playback-frame command, not DOM paint, clock access or audio output.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { playbackFixture } from "../tests/helpers/playback-fixture.js";

const [baseline, candidate] = process.argv.slice(2);
if (!baseline || !candidate || baseline === candidate) {
  console.error("Usage: node tools/harmony-playback-bench.mjs BASELINE_DIR CANDIDATE_DIR");
  process.exit(2);
}

const load = (directory) => import(pathToFileURL(resolve(directory, "src/core/commands.js")));
const sources = await Promise.all([load(baseline), load(candidate)]);
const bars = 256, notesPerBar = 16, loopEnd = bars * 1920 - 1;
const frames = 500, pairs = 20;

async function createFrameReader({ createCommands }, numberSelected) {
  const song = playbackFixture(bars, notesPerBar);
  let position = 0;
  let callbacks;
  const commands = createCommands(song, {
    audioPlayerFactory(hooks) {
      callbacks = hooks;
      return { async play() { return true; }, getPosition() { return position; }, cancelPreview() {} };
    }
  });
  await commands.play();
  commands.selectNotes(numberSelected ? song.notes.slice(-numberSelected).map(note => note.id) : []);
  return {
    reset(tick) { position = tick; },
    frame() {
      position = (position + 29) % loopEnd;
      callbacks.onPosition(position);
      return commands.getPlaybackView();
    }
  };
}

function run(reader, count) {
  let checksum = 0;
  for (let i = 0; i < count; i += 1) {
    const { harmonyRange, playback } = reader.frame();
    checksum += harmonyRange.startTick + harmonyRange.endTick + playback.currentTick;
  }
  return checksum;
}

function distribution(raw) {
  const sorted = [...raw].sort((a,b) => a-b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  const percentile = fraction => sorted[Math.ceil(fraction * sorted.length) - 1];
  return { median, p25: percentile(.25), p95: percentile(.95), min: sorted[0], max: sorted.at(-1), raw };
}

const results = {};
for (const numberSelected of [1, 8, 0]) {
  const readers = await Promise.all(sources.map(source => createFrameReader(source, numberSelected)));
  for (let i = 0; i < 300; i += 1) assert.deepEqual(readers[0].frame(), readers[1].frame());
  const raw = [[], []];
  for (let pair = 0; pair < pairs; pair += 1) {
    const sums = [];
    for (const index of pair % 2 === 0 ? [0, 1] : [1, 0]) {
      const reader = readers[index];
      reader.reset(pair * 977);
      run(reader, 80);
      const start = performance.now();
      sums[index] = run(reader, frames);
      raw[index].push((performance.now() - start) * 1000 / frames);
    }
    assert.equal(sums[0], sums[1], "paired frame checksum");
  }
  results[numberSelected] = {
    baseline: distribution(raw[0]),
    candidate: distribution(raw[1]),
    pairedBaselineOverCandidate: distribution(raw[0].map((value, i) => value / raw[1][i]))
  };
}

console.log(JSON.stringify({
  node: process.version, platform: process.platform, arch: process.arch, bars, notesPerBar, frames, pairs,
  timingUnit: "microseconds per frame within a block; ratio is unitless", results
}, null, 2));
