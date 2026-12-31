import { readFileSync } from "node:fs";
import { deepStrictEqual } from "node:assert";
import { deserializeProject, serializeProject } from "../src/core/serialization.js";
import { transposeSong } from "../src/io/song-expression.js";
import { parseSongText } from "../src/io/song-text.js";
import { createShareUrl, decodeShareLocation, toPortableProject } from "../src/io/share.js";
import { automaticLoopEndTick, canonicalSongEndTick } from "../src/core/timeline.js";
import { ticksToSeconds } from "../src/audio/transport.js";

const base = "https://megaalive.github.io/melodi/";
const help = `node tools/compose.mjs "song=C.E4:360.G4.C5.-,C.C5&transpose=2&bend=3:whole-release"
node tools/compose.mjs --file examples/expressive.txt
node tools/compose.mjs --check "FULL_MELODI_URL"
node tools/compose.mjs --project song.melodi.json --transpose -2
Use --file - or --project - for stdin. Bare notes work too: "Am.A4.C5.E5.-,C.C5"
--native   print a Studio ?m= link (default: shorter link)
--json     print URLs, timing, counts and expression summary
--export   write the full .melodi.json project to stdout instead of a URL
--transpose N   shift key, chords and pitches by signed semitones
Offline, no npm install. See AGENTS.md and docs/compose.md.`;

function fromFile(path) {
  const params = new URLSearchParams();
  const bars = [];
  for (const line of readFileSync(path === "-" ? 0 : path, "utf8").split(/\r?\n/)) {
    const row = line.trim();
    if (!row) continue;
    const at = row.indexOf("=");
    if (at < 0) bars.push(row.split(/\s+/).join("."));
    else params.append(row.slice(0, at).trim(), row.slice(at + 1).trim());
  }
  if (bars.length) params.append("song", bars.join(","));
  return params;
}

function readableLink(params) {
  // Keep score delimiters legible. Leave &, + and # escaped inside data.
  const url = new URL(base);
  url.search = params.toString().replaceAll("%2C", ",").replaceAll("%2F", "/").replaceAll("%3A", ":").replaceAll("%40", "@");
  return url;
}

async function run(args) {
  if (args.includes("--help")) return console.log(help);
  const json = args.includes("--json");
  const native = args.includes("--native");
  const exporting = args.includes("--export");
  if (exporting && (json || native)) throw new Error("Use --export alone, without --json or --native");
  const parts = args.filter(arg => !["--json", "--native", "--export"].includes(arg));
  const at = parts.indexOf("--transpose");
  let shift;
  if (at !== -1) {
    if (at + 1 >= parts.length) throw new Error("--transpose needs a signed integer");
    shift = parts.splice(at, 2)[1];
  }
  let source;
  let song;
  if (parts[0] === "--project" && parts.length === 2) {
    song = deserializeProject(readFileSync(parts[1] === "-" ? 0 : parts[1], "utf8"));
  } else if (parts[0] === "--check" && parts.length === 2) {
    source = new URL(parts[1]);
    if (source.origin + source.pathname !== base || source.username || source.password) {
      throw new Error("Expected a link starting with " + base);
    }
    song = await decodeShareLocation(source, { strict: true });
    if (!song) throw new Error("Missing song or m parameter");
  } else {
    let params;
    if (parts[0] === "--file" && parts.length === 2) params = fromFile(parts[1]);
    else if (parts.length === 1 && !parts[0].startsWith("--")) {
      const input = parts[0].trim();
      params = new URLSearchParams(input.includes("=") ? input : { song: input });
    } else throw new Error(help);
    if (shift !== undefined) {
      params.append("transpose", shift);
      shift = undefined;
    }
    song = parseSongText(params, { strict: true });
    source = readableLink(params);
    deepStrictEqual(toPortableProject(await decodeShareLocation(source)), toPortableProject(song));
  }

  if (shift !== undefined) {
    transposeSong(song, shift);
    source = undefined; // The previous link still points to the unshifted score.
  }
  if (exporting) return console.log(serializeProject(song));
  const nativeUrl = await createShareUrl(song, base, { compressAboveBytes: 0 });
  deepStrictEqual(toPortableProject(await decodeShareLocation(new URL(nativeUrl))), toPortableProject(song));
  const url = native || !source || source.href.length > nativeUrl.length ? nativeUrl : source.href;
  if (!json) return console.log(url);
  console.log(JSON.stringify({
    url, nativeUrl, readableUrl: source?.searchParams.has("song") ? source.href : null,
    title: song.title, key: song.key, bpm: song.timing.tempo,
    seconds: ticksToSeconds(canonicalSongEndTick(song), song.timing.tempo),
    loopSeconds: ticksToSeconds(automaticLoopEndTick(song), song.timing.tempo),
    notes: song.notes.length, chords: song.chords.length,
    bends: song.notes.filter(n => n.pitchBend).length, vibratos: song.notes.filter(n => n.vibrato).length,
    phrases: song.phrases.length, sections: song.sections.length, syllables: song.lyrics.syllables.length,
    hits: song.tracks.reduce((sum, track) => sum + track.events.length, 0)
  }));
}

try {
  await run(process.argv.slice(2));
} catch (error) {
  console.error("Melodi: " + error.message);
  process.exitCode = 1;
}
