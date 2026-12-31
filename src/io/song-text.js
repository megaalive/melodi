import { createBlankSong, createId, createSong, pitchToMidi } from "../core/model.js?v=20261003.99";
import { songBarTicks } from "../core/timeline.js?v=20261003.99&rhythm=20261213.1";

const fields = ["song", "title", "bpm", "meter", "key", "drums", "harmony", "bass"];
const qualities = { "": "major", m: "minor", dim: "diminished", aug: "augmented" };

function invalid(message) {
  const error = new Error(message);
  error.code = "invalid-song-text";
  throw error;
}

export function clearSongText(params) {
  if (params.has("song")) for (const field of fields) params.delete(field);
}

function choice(params, name, values) {
  const value = params.get(name) ?? values[0];
  if (!values.includes(value)) invalid(name + " = " + values.join(" | "));
  return value;
}

// 's' means sharp in a URL. A literal '#' would start the fragment.
function parseChord(value, where) {
  const match = /^([A-G][sb#]?)(m|dim|aug)?$/.exec(value);
  if (!match) invalid(where + ": expected a chord like C, Am, Bb, Fs, Bdim or Gaug");
  return { root: match[1].replace("s", "#"), suffix: match[2] ?? "" };
}

function addBeat(events, start, barTicks, meter, idFactory) {
  const beats = meter === "6/8" ? 2 : Number(meter[0]);
  for (let i = 0; i < beats; i++) {
    const time = start + i * barTicks / beats;
    events.push({ id: idFactory(), pieceId: i % 2 ? "snare" : "kick", startTick: time,
      velocity: i % 2 ? 48 : 72, articulation: "normal" });
    events.push({ id: idFactory(), pieceId: "closed-hi-hat", startTick: time + barTicks / beats / 2,
      velocity: 34, articulation: "normal" });
  }
}

// The web player and the CLI compile the same bounded score into a regular Song.
export function parseSongText(params, { idFactory = createId, strict = false } = {}) {
  for (const field of fields) {
    if (params.getAll(field).length > 1) invalid("Use " + field + " only once");
  }
  if (strict) for (const field of params.keys()) {
    if (!fields.includes(field)) invalid("Unknown option. Use " + fields.join(", "));
  }
  const score = params.get("song") ?? "";
  if (!score || score.length > 8192) invalid("Use 1–64 bars, e.g. song=C.C4.E4.G4.C5");
  const bars = score.split(",");
  if (bars.length > 64) invalid("Maximum 64 bars");
  const title = (params.get("title") ?? "Melodi").trim();
  if (!title || title.length > 120 || /[\x00-\x1f]/.test(title)) invalid("title: use 1–120 printable characters");
  const bpm = params.get("bpm") ?? "96";
  if (!/^\d{2,3}$/.test(bpm) || Number(bpm) < 20 || Number(bpm) > 300) invalid("bpm: integer 20–300");
  const meter = choice(params, "meter", ["4/4", "3/4", "6/8"]);
  const [numerator, denominator] = meter.split("/").map(Number);
  const song = createBlankSong(idFactory, title);
  song.timing.tempo = Number(bpm);
  song.timing.timeSignature = { numerator, denominator };
  const barTicks = songBarTicks(song);
  song.sketch.harmony = { style: choice(params, "harmony", ["arpeggio", "block"]), volume: 0.85 };
  song.sketch.bass = { style: choice(params, "bass", ["root", "root-fifth"]), volume: 0.65 };
  const drums = choice(params, "drums", ["off", "soft"]);
  const events = [];
  for (const [index, bar] of bars.entries()) {
    const label = "Bar " + (index + 1);
    const [symbol, ...slots] = bar.split(".");
    const { root, suffix } = parseChord(symbol, label);
    if (!index) {
      const key = parseChord(params.get("key") ?? (root + (suffix === "m" ? "m" : "")), "key");
      if (key.suffix && key.suffix !== "m") invalid("key: use a major or minor key like C or Dm");
      song.key = key.root + key.suffix;
      if (key.suffix) song.scale = { name: "minor", intervals: [0, 2, 3, 5, 7, 8, 10] };
    }
    if (!slots.length || slots.length > 16 || barTicks % slots.length) {
      invalid(label + ": use 1–16 equal slots, e.g. " + numerator + " notes after the chord");
    }
    const start = index * barTicks;
    const step = barTicks / slots.length;
    song.chords.push({ id: idFactory(), rootPitchClass: pitchToMidi(root + "4") % 12,
      quality: qualities[suffix], startTick: start, durationTicks: barTicks, locked: false });
    if (drums === "soft") addBeat(events, start, barTicks, meter, idFactory);
    for (const [i, token] of slots.entries()) {
      const position = label + ", slot " + (i + 1);
      const startTick = start + i * step;
      if (token === "R") continue;
      if (token === "-") {
        const last = song.notes.at(-1);
        if (!last || last.startTick + last.durationTicks !== startTick) {
          invalid(position + ": '-' needs a preceding note. Use R for a rest");
        }
        last.durationTicks += step;
        continue;
      }
      let pitch;
      try {
        pitch = pitchToMidi(token.replace("s", "#"));
      } catch {
        invalid(position + ": expected a note with octave (C4, Fs4, Bb4), R or -");
      }
      song.notes.push({ id: idFactory(), pitch, startTick, durationTicks: step,
        source: "user", anchor: false, locked: false });
    }
  }
  if (!song.notes.length) invalid("Add at least one melody note like C4");
  if (events.length) song.tracks.push({ id: idFactory(), kind: "percussion", role: "rhythm", kitId: "gm-standard", events });
  return createSong(song);
}
