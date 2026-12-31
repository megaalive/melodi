import { readFileSync } from "node:fs";
import { deepStrictEqual } from "node:assert";
import { parseSongText } from "../src/io/song-text.js";
import { createShareUrl, decodeShareLocation, toPortableProject } from "../src/io/share.js";
import { canonicalSongEndTick } from "../src/core/timeline.js";
import { ticksToSeconds } from "../src/audio/transport.js";

const base = "https://megaalive.github.io/melodi/";
const help = `node tools/compose.mjs "Am.A4.C5.E5.-,F.C5.A4,G.B4.D5,C.C5"
node tools/compose.mjs --file examples/lampu-kota.txt
node tools/compose.mjs --check "FULL_MELODI_URL"
One bar = chord then equal slots. R rests, - holds, Fs4 = F sharp.
--file - reads stdin. --native prints the studio ?m= link. --json prints both links and counts.
No network access or npm install needed. See AGENTS.md.`;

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
  // Keep commas and the meter legible while escaping title text and sharps.
  const url = new URL(base);
  url.search = params.toString().replaceAll("%2C", ",").replaceAll("%2F", "/");
  return url;
}

async function run(args) {
  if (args.includes("--help")) return console.log(help);
  const json = args.includes("--json");
  const native = args.includes("--native");
  const parts = args.filter(arg => arg !== "--json" && arg !== "--native");
  let source;
  let song;
  if (parts[0] === "--check" && parts.length === 2) {
    source = new URL(parts[1]);
    if (source.origin + source.pathname !== base || source.username || source.password) {
      throw new Error("Expected a link starting with " + base);
    }
    song = await decodeShareLocation(source);
    if (!song) throw new Error("Missing song or m parameter");
  } else {
    let params;
    if (parts[0] === "--file" && parts.length === 2) params = fromFile(parts[1]);
    else if (parts.length === 1 && !parts[0].startsWith("--")) {
      const input = parts[0].trim();
      params = new URLSearchParams(input.includes("=") ? input : { song: input });
    } else throw new Error(help);
    song = parseSongText(params, { strict: true });
    source = readableLink(params);
    deepStrictEqual(toPortableProject(await decodeShareLocation(source)), toPortableProject(song));
  }

  const nativeUrl = await createShareUrl(song, base, { compressAboveBytes: 0 });
  deepStrictEqual(toPortableProject(await decodeShareLocation(new URL(nativeUrl))), toPortableProject(song));
  const url = native || source.href.length > nativeUrl.length ? nativeUrl : source.href;
  if (!json) return console.log(url);
  console.log(JSON.stringify({
    url, nativeUrl, title: song.title, key: song.key, bpm: song.timing.tempo,
    seconds: ticksToSeconds(canonicalSongEndTick(song), song.timing.tempo),
    notes: song.notes.length, chords: song.chords.length,
    hits: song.tracks.reduce((sum, track) => sum + track.events.length, 0)
  }));
}

try {
  await run(process.argv.slice(2));
} catch (error) {
  console.error("Melodi: " + error.message);
  process.exitCode = 1;
}
