import { createCommands } from "../core/commands.js?v=20261003.99&patch=20261012.1&project=20261213.1&playback=20261213.2&song=2";
import { createBlankSong, createId, createSong, pitchToMidi } from "../core/model.js?v=20261003.99";
import { songBarTicks } from "../core/timeline.js?v=20261003.99&rhythm=20261213.1";

import {
  addArrangement, addRhythm, applyExpression, expressionFields, invalid, number, rows
} from "./song-expression.js?v=1";

const fields = ["song", "title", "bpm", "meter", "key", "drums", "harmony", "bass",
  "chords", "scale", "scaleName", "gap", "progression", ...expressionFields];
const qualities = { "": "major", m: "minor", dim: "diminished", aug: "augmented" };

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
  const [count, unit] = meter.split("/").map(Number);
  const beats = unit === 8 && count >= 6 && count % 3 === 0 ? count / 3 : count;
  for (let i = 0; i < beats; i++) {
    const time = start + i * barTicks / beats;
    events.push({ id: idFactory(), pieceId: i % 2 ? "snare" : "kick", startTick: time,
      velocity: i % 2 ? 48 : 72, articulation: "normal" });
    events.push({ id: idFactory(), pieceId: "closed-hi-hat", startTick: time + barTicks / beats / 2,
      velocity: 34, articulation: "normal" });
  }
}

function addChord(song, symbol, startTick, durationTicks, locked, where, idFactory) {
  const { root, suffix } = parseChord(symbol, where);
  song.chords.push({ id: idFactory(), rootPitchClass: pitchToMidi(root + "4") % 12,
    quality: qualities[suffix], startTick, durationTicks, locked });
}

function setTonality(song, params, first) {
  const { root, suffix } = parseChord(first === "N" ? "C" : first, "Bar 1");
  const key = parseChord(params.get("key") ?? (root + (suffix === "m" ? "m" : "")), "key");
  if (key.suffix && key.suffix !== "m") invalid("key: use a major or minor key like C or Dm");
  song.key = key.root + key.suffix;
  if (key.suffix) song.scale = { name: "minor", intervals: [0, 2, 3, 5, 7, 8, 10] };
  if (params.has("scale")) {
    const intervals = rows(params, "scale", 12).map(n => number(n, "scale", 0, 11, true));
    if (intervals[0] !== 0 || intervals.some((n, i) => i && n <= intervals[i - 1])) {
      invalid("scale: start at 0 and increase pitch classes");
    }
    const name = (params.get("scaleName") ?? "custom").trim();
    if (!name || name.length > 64) invalid("scaleName: use 1–64 characters");
    song.scale = { name, intervals };
  } else if (params.has("scaleName")) invalid("scaleName needs scale");
}

// The web player and the CLI compile the same bounded score into a regular Song.
export function parseSongText(params, { idFactory = createId, strict = false } = {}) {
  if (params.toString().length > 65536) invalid("Maximum 65536 encoded score characters");
  for (const field of fields) {
    if (params.getAll(field).length > 1) invalid("Use " + field + " only once");
  }
  if (strict) for (const field of params.keys()) {
    if (!fields.includes(field)) invalid("Unknown option. Use " + fields.join(", "));
  }
  const score = params.get("song") ?? "";
  if (!score || score.length > 32768) invalid("Use 1–64 bars, e.g. song=C.C4.E4.G4.C5");
  const bars = score.split(",");
  if (bars.length > 64) invalid("Maximum 64 bars");
  const title = (params.get("title") ?? "Melodi").trim();
  if (!title || title.length > 120 || /[\x00-\x1f]/.test(title)) invalid("title: use 1–120 printable characters");
  const bpm = number(params.get("bpm") ?? "96", "bpm", 20, 300);
  const meter = params.get("meter") ?? "4/4";
  if (!/^(?:[1-9]|[12]\d|3[0-2])\/(?:1|2|4|8|16|32)$/.test(meter)) {
    invalid("meter: use 1–32 over 1, 2, 4, 8, 16 or 32");
  }
  const [numerator, denominator] = meter.split("/").map(Number);
  const song = createBlankSong(idFactory, title);
  song.timing.tempo = bpm;
  song.timing.timeSignature = { numerator, denominator };
  const barTicks = songBarTicks(song);
  song.sketch.harmony = { style: choice(params, "harmony", ["arpeggio", "block"]), volume: 0.85 };
  song.sketch.bass = { style: choice(params, "bass", ["root", "root-fifth"]), volume: 0.65 };
  const drums = choice(params, "drums", ["off", "soft", "pop"]);
  const events = [];
  const limit = barTicks * 64;
  setTonality(song, params, bars[0].split(".")[0]);
  const timeline = rows(params, "chords", 256);
  for (const [i, row] of timeline.entries()) {
    const parts = row.split(":");
    const [symbol, onset, duration, flag] = parts;
    const where = "chords " + (i + 1);
    if (parts.length > 4 || (flag !== undefined && flag !== "lock")) invalid(where + ": use chord:tick:duration[:lock]");
    const start = number(onset, where + " tick", 0, limit - 1, true);
    const length = number(duration, where + " duration", 1, limit - start, true);
    const previous = song.chords.at(-1);
    if (previous && previous.startTick + previous.durationTicks > start) invalid(where + ": order chords without overlap");
    addChord(song, symbol, start, length, flag === "lock", where, idFactory);
  }
  for (const [index, bar] of bars.entries()) {
    const label = "Bar " + (index + 1);
    const [symbol, ...slots] = bar.split(".");
    if (!slots.length || slots.length > 16 || barTicks % slots.length) {
      invalid(label + ": use 1–16 equal slots, e.g. " + numerator + " notes after the chord");
    }
    const start = index * barTicks;
    const step = barTicks / slots.length;
    if (symbol !== "N") {
      if (timeline.length) invalid(label + ": use N in every bar with a custom chords timeline");
      addChord(song, symbol, start, barTicks, false, label, idFactory);
    }
    if (drums === "soft") addBeat(events, start, barTicks, meter, idFactory);
    for (const [i, token] of slots.entries()) {
      const position = label + ", slot " + (i + 1);
      let startTick = start + i * step;
      if (token === "R") continue;
      if (token === "-") {
        const last = song.notes.at(-1);
        if (!last || last.startTick + last.durationTicks !== startTick) {
          invalid(position + ": '-' needs a preceding note. Use R for a rest");
        }
        last.durationTicks += step;
        continue;
      }
      const parts = /^([^@:]+)(?:@(\d+))?(?::(\d+))?$/.exec(token);
      if (!parts) invalid(position + ": use C4, C4:360 or C4@120:360");
      if (parts[2]) startTick = start + number(parts[2], position + " offset", 0, barTicks - 1, true);
      const durationTicks = number(parts[3] ?? String(step), position + " duration", 1, limit - startTick, true);
      let pitch;
      try {
        pitch = pitchToMidi(parts[1].replace("s", "#"));
      } catch {
        invalid(position + ": expected a note with octave (C4, Fs4, Bb4), R or -");
      }
      song.notes.push({ id: idFactory(), pitch, startTick, durationTicks,
        source: "user", anchor: false, locked: false });
    }
  }
  if (!song.notes.length && drums === "off" && !params.has("hits") && !timeline.length) {
    invalid("Add a melody note, hits or a custom chord timeline");
  }
  applyExpression(song, params, limit);
  addRhythm(song, params, events, idFactory, limit);
  addArrangement(song, params, idFactory);
  if (!params.has("progression") && !params.has("gap") && drums !== "pop" && params.get("syllables") !== "auto") {
    return createSong(song);
  }
  // Use exactly the editor operations, with no persistence, device or audio player.
  const commands = createCommands(song, { idFactory });
  try {
    if (params.has("gap")) {
      const parts = params.get("gap").split(":");
      if (parts.length < 3 || parts.length > 5) invalid("gap: use start:end:seed[:candidate:style]");
      const [from, to, seed, rank = "1", styleProfile = "balanced"] = parts;
      const result = commands.generateGap({
        startTick: number(from, "gap start", 0, limit, true), endTick: number(to, "gap end", 1, limit, true),
        seed: number(seed, "gap seed", 0, 0xffffffff, true), styleProfile
      });
      const selected = number(rank, "gap candidate", 1, result.candidateIds.length, true);
      commands.acceptCandidate(result.candidateIds[selected - 1]);
    }
    if (params.has("progression")) {
      const preset = choice(params, "progression", ["pop", "ballad", "jazz", "fifths"]);
      commands.generateHarmonyProgression({ preset });
      commands.applyHarmonyProgression();
    }
    if (params.get("syllables") === "auto") {
      // Studio breaks onset ties by UUID, which changes when the link is opened.
      const notes = commands.getSong().notes;
      if (new Set(notes.map(n => n.startTick)).size !== notes.length) {
        invalid("syllables: map simultaneous notes explicitly, e.g. 1-2:La");
      }
      commands.setLoopEnabled(false);
      commands.mapLyricsToNotes();
    }
    if (drums === "pop") {
      // The Studio operation processes up to 32 bars at a time.
      for (let first = 0; first < bars.length; first += 32) {
        commands.setLoop(first * barTicks, Math.min(first + 32, bars.length) * barTicks);
        commands.setLoopEnabled(true);
        commands.applyDrumGroovePreset("pop");
      }
    }
  } catch (error) {
    if (error.code === "invalid-song-text" || !error.code) throw error;
    invalid("Studio: " + error.code);
  }
  return commands.getSong();
}
