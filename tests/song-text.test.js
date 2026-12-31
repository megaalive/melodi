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
  for (const path of ["README.md", "AGENTS.md", "llms.txt"]) {
    const link = readFileSync(path, "utf8").match(/https:\/\/megaalive\.github\.io\/melodi\/\?song=[^\s)]+/)[0];
    const song = await decodeShareLocation(new URL(link));
    assert.equal(song.chords.length, 4);
    assert.equal(canonicalSongEndTick(song), 4 * 1920);
    assert.equal(song.timing.tempo, 96);
    assert.equal(song.notes.length, path === "llms.txt" ? 11 : 14);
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
    ["song=C.A4&meter=9/4", /meter/], ["song=C.A4&drums=bad", /drums/],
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
