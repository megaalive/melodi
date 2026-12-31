import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createShareUrl, decodeShareLocation, toPortableProject } from "../src/io/share.js";
import { parseSongText } from "../src/io/song-text.js";
import { canonicalSongEndTick } from "../src/core/timeline.js";
import { planHarmonyEvents, planBassEvents } from "../src/harmony/sketch.js";

const base = "https://megaalive.github.io/melodi/";
const parse = query => parseSongText(new URLSearchParams(query));
const run = (args, input) => spawnSync(process.execPath, ["tools/compose.mjs", ...args], { input, encoding: "utf8" });

test("the README and agent recipes are real, editable four-bar projects", async () => {
  for (const path of ["README.md", "AGENTS.md", "llms.txt", "docs/compose.md"]) {
    const link = readFileSync(path, "utf8").match(/https:\/\/megaalive\.github\.io\/melodi\/\?song=[^\s)]+/)[0];
    const song = await decodeShareLocation(new URL(link));
    assert.equal(song.chords.length, 4);
    assert.equal(canonicalSongEndTick(song), 4 * 1920);
    assert.equal(song.timing.tempo, 96);
    assert.equal(song.notes.length, 11);
    assert.equal(song.key, "D");
    assert.equal(song.notes[0].durationTicks, 360);
    assert.equal(song.notes[2].pitchBend[1].semitones, 2);
    assert.equal(song.notes[10].vibrato.rateHz, 5.5);
    assert.equal(song.notes[2].durationTicks, 960);
  }
});

test("mixed subdivisions, rests, cross-bar holds, accidentals and 3/4 timing", () => {
  const song = parse("song=Fsm.Fs4.R.A4,Bdim.-.Bb4,Caug.E5&meter=3/4&harmony=block&bass=root-fifth");
  assert.equal(song.key, "F#m");
  assert.equal(song.scale.name, "minor");
  assert.deepEqual(song.notes.map(n => [n.pitch, n.startTick, n.durationTicks]),
    [[66, 0, 480], [69, 960, 1200], [70, 2160, 720], [76, 2880, 1440]]);
  assert.deepEqual(song.chords.map(c => [c.rootPitchClass, c.quality]),
    [[6, "minor"], [11, "diminished"], [0, "augmented"]]);
  assert.equal(planHarmonyEvents(song).length, 9);
  assert.equal(planBassEvents(song).length, 9);
  assert.equal(song.tracks.length, 0);
});

test("re-sharing keeps edits, unrelated params and no stale score. Old links win", async () => {
  const source = new URL(base + "?song=C.E4&bpm=88&title=First&key=Am&meter=6/8&drums=soft&bass=root&harmony=block&lang=id");
  const song = await decodeShareLocation(source);
  song.title = "Edited";
  const shared = new URL(await createShareUrl(song, source.href));
  assert.deepEqual([...shared.searchParams.keys()], ["lang", "m"]);
  shared.searchParams.set("song", "bad");
  assert.deepEqual(toPortableProject(await decodeShareLocation(shared)), toPortableProject(song));
  shared.hash = "m=" + shared.searchParams.get("m");
  shared.searchParams.delete("m");
  assert.equal((await decodeShareLocation(shared)).title, "Edited");
  assert.equal(await decodeShareLocation(new URL(base + "?bpm=90")), null);
});

test("invalid or excessive scores fail with actionable locations", async () => {
  for (const [query, message] of [
    ["song=", /1–64/], ["song=C.A4,F.G4.H4", /Bar 2, slot 2/], ["song=C.C4,F7.F4", /Bar 2/],
    ["song=C.R.-", /preceding/], ["song=Am.-", /Bar 1, slot 1/], ["song=C.R", /melody/],
    ["song=C.A4,", /Bar 2/], ["song=C", /equal slots/], ["song=C.A4&bpm=301", /bpm/],
    ["song=C.A4&meter=9/3", /meter/], ["song=C.A4&drums=bad", /drums/],
    ["song=C.A4&song=F.F4", /only once/], ["song=C" + ".A4".repeat(17), /equal slots/],
    ["song=" + Array(65).fill("C.A4").join(","), /64/], ["song=C.A4&key=Bdim", /key/]
  ]) assert.throws(() => parse(query), message);
  await assert.rejects(decodeShareLocation(new URL(base + "?song=C.C4&key=F#m")), /malformed-share/);
});

test("6/8 example: CLI emits equivalent readable and Studio links, usable without npm", async () => {
  const args = ["--file", "examples/lampu-kota.txt"];
  const result = run([...args, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const { url, nativeUrl, notes, hits, chords, seconds } = JSON.parse(result.stdout);
  assert.match(url, /[?&]song=Dm\./);
  assert.match(nativeUrl, /\?m=\d+\.g\./);
  assert.equal(run(args).stdout, url + "\n");
  assert.equal(run([...args, "--native"]).stdout, nativeUrl + "\n");
  assert.equal(run(["--check", url]).stdout, url + "\n");
  const song = await decodeShareLocation(new URL(url));
  assert.deepEqual(toPortableProject(song), toPortableProject(await decodeShareLocation(new URL(nativeUrl))));
  assert.equal(song.title, "Lampu Kota");
  assert.equal(notes, song.notes.length);
  assert.equal(chords, 8);
  assert.equal(hits, 32);
  assert.equal(seconds, 8 * 3 * 60 / 84);
  assert.equal(planHarmonyEvents(song).length, 48);
  assert.equal(planBassEvents(song).length, 8);
});

test("CLI handles stdin, Unicode, sharps, ampersands, and never prints a broken link", async () => {
  const result = run(["--file", "-"], "title=Pagi & Kopi ☕\r\nF#m F#4 A4 C#5 -\r\n");
  assert.equal(result.status, 0, result.stderr);
  const song = await decodeShareLocation(new URL(result.stdout.trim()));
  assert.equal(song.title, "Pagi & Kopi ☕");
  assert.equal(song.key, "F#m");
  for (const args of [["C.C4.E"], ["song=C.C4&bmp=108"], ["--check", base + "?m=7.g.garbage"], ["--check", base]]) {
    const bad = run(args);
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, "");
    assert.match(bad.stderr, /^Melodi: /);
  }
});

test("transpose moves key, melody and harmony once, with independent duration and bend", async () => {
  const query = "song=C.E4:360.G4.C5.-,F.A4.C5.R.A4,G.B4.D5.C5.B4,C.C5&transpose=2&bend=3:whole-release&vibrato=11:subtle";
  const song = parse(query);
  assert.equal(song.key, "D");
  assert.deepEqual(song.notes.slice(0, 3).map(n => [n.pitch, n.startTick, n.durationTicks]),
    [[66, 0, 360], [69, 480, 480], [74, 960, 960]]);
  assert.deepEqual(song.chords.map(c => c.rootPitchClass), [2, 7, 9, 2]);
  assert.deepEqual(song.notes[2].pitchBend.map(p => p.semitones), [0, 2, 2, 0]);
  assert.equal(song.notes[10].vibrato.rateHz, 5.5);
  assert.equal(canonicalSongEndTick(song), 7680);
  const url = new URL(await createShareUrl(song, base + "?" + query));
  assert.deepEqual([...url.searchParams.keys()], ["m"]);
  assert.deepEqual(toPortableProject(await decodeShareLocation(url)), toPortableProject(song));
  const low = parse("song=Am.A4.C5&transpose=-14&shift=2:12&key=Am");
  assert.deepEqual([low.key, low.notes[0].pitch, low.notes[1].pitch, low.chords[0].rootPitchClass], ["Gm", 55, 70, 7]);
});

test("the expressive example survives URL, native share, project and CLI transposition", async () => {
  const args = ["--file", "examples/expressive.txt"];
  const result = run([...args, "--json"]);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.deepEqual([summary.key, summary.seconds, summary.bends, summary.vibratos, summary.hits], ["D", 10, 2, 2, 36]);
  const song = await decodeShareLocation(new URL(summary.readableUrl));
  const native = await decodeShareLocation(new URL(summary.nativeUrl));
  assert.deepEqual(toPortableProject(song), toPortableProject(native));
  assert.equal(song.notes[7].startTick, 4275);
  assert.equal(song.notes[7].pitchBend[1].semitones, 1.5);
  assert.equal(song.notes[10].durationTicks, 1680);
  assert.deepEqual(song.notes[10].vibrato, { rateHz: 5.8, depthSemitones: 0.24, delayPosition: 0.3 });
  assert.equal(song.chords[0].locked, true);
  assert.equal(song.notes[2].locked, true);
  assert.equal(song.notes[3].anchor, true);
  assert.equal(song.notes[0].pan, -0.15);
  assert.equal(song.notes[0].volume, 0.8);
  assert.equal(song.mix.percussion[song.tracks[0].id].snare, 0.6);
  assert.equal(song.tracks[0].events.find(h => h.pieceId === "high-tom").tuning, 2);
  assert.deepEqual(native.lyrics.syllables[1].noteIds, native.notes.slice(1, 3).map(n => n.id));
  assert.deepEqual(native.sections[1].phraseIds, [native.phrases[1].id]);
  const project = run(["--check", summary.url, "--export"]);
  assert.equal(project.status, 0, project.stderr);
  assert.deepEqual(toPortableProject(JSON.parse(project.stdout).song), toPortableProject(song));
  for (const source of [["--project", "-"], ["--check", summary.nativeUrl]]) {
    const shifted = run([...source, "--transpose", "-2"], project.stdout);
    assert.equal(shifted.status, 0, shifted.stderr);
    const copy = await decodeShareLocation(new URL(shifted.stdout));
    assert.equal(copy.key, "C");
    assert.equal(copy.notes[2].pitch, 72);
    assert.deepEqual(copy.notes[2].pitchBend, song.notes[2].pitchBend);
    assert.deepEqual(toPortableProject(copy).project.tracks[3], toPortableProject(song).project.tracks[3]);
  }
});

test("simultaneous notes, fractional tempo, irregular meter, custom scale, chord rests and syllable mapping", () => {
  const song = parse("song=N.C4@0:400.E4@0:400.G4@480:720&meter=7/8&bpm=81.5&scale=0,2,4,7,9&scaleName=Pentatonic"
    + "&chords=C:0:720:lock,G:960:720&phrases=1.3,2&sections=1-2:A&syllables=1.3:La,_:tu&generated=2");
  assert.equal(song.timing.tempo, 81.5);
  assert.equal(canonicalSongEndTick(song), 1680);
  assert.deepEqual(song.scale, { name: "Pentatonic", intervals: [0, 2, 4, 7, 9] });
  assert.equal(song.notes[1].source, "generated");
  assert.equal(song.notes[1].startTick, 0);
  assert.deepEqual(song.lyrics.syllables[0].noteIds, song.phrases[0].noteIds);
  assert.deepEqual(song.lyrics.syllables[1].noteIds, []);
});

test("Studio generators fill a phrase, map lyrics, keep locked chords and materialize Pop hits", async () => {
  const query = "song=N.C4.R.R.G4,N.C5&anchor=1,2&phrases=1-3&gap=480:1440:42:1:smooth"
    + "&drums=pop&hits=kick:0:100:accent&lyrics=Pagi&syllables=auto&chords=F:0:960:lock&progression=ballad";
  const song = parse(query);
  assert.ok(song.notes.some(n => n.source === "generated"));
  assert.equal(song.phrases[0].noteIds.length, song.notes.length);
  assert.equal(song.lyrics.syllables.length, 2);
  assert.equal(song.lyrics.syllables.flatMap(s => s.noteIds).length, song.notes.length);
  assert.equal(song.chords[0].locked, true);
  assert.equal(song.chords[0].rootPitchClass, 5);
  assert.equal(song.chords.length, 3);
  assert.equal(song.tracks[0].events.length, 24);
  assert.deepEqual(toPortableProject(song), toPortableProject(parse(query)));
  assert.equal(run([query, "--native"]).status, 0);
  const long = parse("song=" + Array(33).fill("N.R").join(",") + "&drums=pop");
  assert.equal(long.tracks[0].events.length, 33 * 12);
  const drums = JSON.parse(run(["song=N.R&drums=pop", "--json"]).stdout);
  assert.equal(drums.loopSeconds, 2.5);
  assert.equal(run(["song=C.C4&volume=1:1&pan=1:0"]).status, 0);
});

test("reject bad expression, timing, ranges and references instead of silently dropping them", () => {
  for (const field of [
    "transpose=80", "transpose=1.5", "shift=1:-80", "duration=1:0", "duration=5:240",
    "bend=1:0.1/0:1/2", "bend=1:0/0:1/13", "bend=1:0/0:0/1", "vibrato=2:6:0:0.1",
    "vibrato=1:6:1:1.2", "volume=2:1.2", "pan=1:-1.2", "pan=1:0,1:0.2",
    "lock=0", "anchor=3", "phrases=1-3", "sections=1:Verse", "syllables=1.1:la",
    "hits=pretend:0", "hits=kick:0:128", "hits=snare:480:96:ghost:120:0:13",
    "mix=bass:1.5", "mix=snare:0", "progression=unknown", "gap=0:480:1",
    "scale=0,5,4", "chords=C:0:1000,G:960:960"
  ]) assert.throws(() => parse("song=C.E4.G4&" + field), { code: "invalid-song-text" }, field);
  for (const score of ["C.C4@1920:10", "C.C4:0", "N.R&chords=C:0:1000,G:960:960"]) {
    assert.throws(() => parse("song=" + score), { code: "invalid-song-text" });
  }
});

test("every published playable link and CLI example decodes, including the generator recipes", async () => {
  for (const path of ["README.md", "AGENTS.md", "llms.txt", "docs/compose.md"]) {
    const text = readFileSync(path, "utf8");
    const urls = [...text.matchAll(/https:\/\/megaalive\.github\.io\/melodi\/\?song=[^\s)"`]+/g)];
    assert.ok(urls.length, path);
    for (const [url] of urls) {
      const song = await decodeShareLocation(new URL(url), { strict: true });
      const frozen = await createShareUrl(song, base, { compressAboveBytes: 0 });
      assert.deepEqual(toPortableProject(await decodeShareLocation(new URL(frozen))), toPortableProject(song));
    }
  }
});
