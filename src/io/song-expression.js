import { bendPreset, vibratoPreset } from "../core/expression-presets.js?v=1";
import { midiToPitch, pitchToMidi } from "../core/model.js?v=20261003.99";
import { GM_STANDARD_KIT, PERCUSSION_ARTICULATIONS, findPercussionPiece } from "../instruments/percussion.js?v=20261003.99";

export const expressionFields = [
  "transpose", "shift", "duration", "bend", "vibrato", "volume", "pan",
  "anchor", "lock", "generated", "hits", "mix", "lyrics", "syllables", "phrases", "sections"
];

export function invalid(message) {
  const error = new Error(message);
  error.code = "invalid-song-text";
  throw error;
}

export function number(value, where, min, max, integer = false) {
  const n = Number(value);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value?.trim()) || n < min || n > max
    || (integer && !Number.isSafeInteger(n))) {
    invalid(where + ": expected " + (integer ? "an integer " : "") + min + " to " + max);
  }
  return n;
}

export function rows(params, name, max = 1024) {
  if (!params.has(name)) return [];
  const entries = params.get(name).split(",");
  if (entries.length > max || entries.includes("")) invalid(name + ": expected 1–" + max + " non-empty entries");
  return entries;
}

// A global transpose moves actual events, including locked notes and chords.
// Relative intervals, expressive curves, timing, lyrics and drums stay unchanged.
export function transposeSong(song, value) {
  const delta = number(value, "transpose", -127, 127, true);
  if (!delta) return;
  const pitches = song.notes.map((note, i) =>
    number(String(note.pitch + delta), "transpose note " + (i + 1) + " MIDI", 0, 127, true));
  const move = pc => ((pc + delta) % 12 + 12) % 12;
  const minor = song.key.endsWith("m");
  const tonic = pitchToMidi(song.key.replace(/m$/, "") + "4");
  song.key = midiToPitch(60 + move(tonic)).slice(0, -1) + (minor ? "m" : "");
  song.notes.forEach((note, i) => { note.pitch = pitches[i]; });
  for (const chord of song.chords) chord.rootPitchClass = move(chord.rootPitchClass);
}

function bend(value, at) {
  const preset = bendPreset(value);
  if (preset) return preset;
  const points = value.split(":");
  if (points.length < 2 || points.length > 16) invalid(at + ": use whole-release or 2–16 position/semitones points");
  let previous = -1;
  return points.map((point, i) => {
    const pair = point.split("/");
    if (pair.length !== 2) invalid(at + ": expected position/semitones");
    const position = number(pair[0], at + " position", 0, 1);
    if ((!i && position !== 0) || position <= previous) invalid(at + ": start at 0 and increase positions");
    previous = position;
    return { position, semitones: number(pair[1], at + " semitones", -12, 12) };
  });
}

function vibrato(value, at) {
  const preset = vibratoPreset(value);
  if (preset) return preset;
  const parts = value.split(":");
  if (parts.length !== 3) invalid(at + ": use subtle, vocal, wide or Hz:depth:delay");
  const depthSemitones = number(parts[1], at + " depth", 0, 2);
  if (depthSemitones === 0) invalid(at + ": depth must be positive");
  return { rateHz: number(parts[0], at + " Hz", 0.5, 12), depthSemitones,
    delayPosition: number(parts[2], at + " delay", 0, 1) };
}

function entries(params, field, apply) {
  const seen = new Set();
  for (const item of rows(params, field)) {
    const colon = item.indexOf(":");
    if (colon < 1 || colon === item.length - 1) invalid(field + ": expected target:value");
    const key = item.slice(0, colon);
    if (field !== "mix" && !/^[1-9]\d*$/.test(key)) invalid(field + ": use note numbers starting at 1");
    if (seen.has(key)) invalid(field + ": repeated target");
    seen.add(key);
    apply(key, item.slice(colon + 1));
  }
}

export function applyExpression(song, params, limit) {
  for (const field of ["shift", "duration", "volume", "pan", "bend", "vibrato"]) {
    entries(params, field, (index, value) => {
      const i = number(index, field + " note", 1, song.notes.length, true);
      const note = song.notes[i - 1];
      const at = field + " note " + i;
      switch (field) {
        case "shift": note.pitch += number(value, at, -note.pitch, 127 - note.pitch, true); break;
        case "duration": note.durationTicks = number(value, at, 1, limit - note.startTick, true); break;
        case "volume": note.volume = number(value, at, 0, 1); break;
        case "pan": note.pan = number(value, at, -1, 1); break;
        case "bend": note.pitchBend = bend(value, at); break;
        case "vibrato": note.vibrato = vibrato(value, at); break;
      }
    });
  }
  for (const field of ["anchor", "lock", "generated"]) {
    for (const index of rows(params, field)) {
      const note = song.notes[number(index, field + " note", 1, song.notes.length, true) - 1];
      if (field === "anchor") note.anchor = true;
      if (field === "lock") note.locked = true;
      if (field === "generated") note.source = "generated";
    }
  }
  if (params.has("transpose")) transposeSong(song, params.get("transpose"));
}

export function addRhythm(song, params, events, idFactory, limit) {
  const kitId = GM_STANDARD_KIT.id;
  for (const [i, row] of rows(params, "hits", 2048).entries()) {
    const fields = row.split(":");
    const [pieceId, start, velocity = "80", articulation = "normal", duration, pan, tuning] = fields;
    const at = "hits " + (i + 1);
    if (fields.length > 7 || !findPercussionPiece(kitId, pieceId)) invalid(at + ": expected piece:tick[:velocity:articulation:duration:pan:tuning]");
    if (!PERCUSSION_ARTICULATIONS.includes(articulation)) invalid(at + ": use normal, ghost or accent");
    const startTick = number(start, at + " tick", 0, limit - 1, true);
    const hit = { id: idFactory(), pieceId, startTick, velocity: number(velocity, at + " velocity", 1, 127, true), articulation };
    if (duration !== undefined && duration !== "") hit.durationTicks = number(duration, at + " duration", 1, limit - startTick, true);
    if (pan !== undefined && pan !== "") hit.pan = number(pan, at + " pan", -1, 1);
    if (tuning !== undefined) hit.tuning = number(tuning, at + " tuning", -12, 12);
    events.push(hit);
  }
  const rhythm = events.length > 0 || params.get("drums") === "pop";
  const trackId = rhythm ? idFactory() : null;
  if (rhythm) song.tracks.push({ id: trackId, kind: "percussion", role: "rhythm", kitId, events });
  if (!params.has("mix")) return;
  song.mix = { melody: 1, percussion: {} };
  entries(params, "mix", (name, value) => {
    const volume = number(value, "mix volume", 0, 1);
    if (name === "melody") song.mix.melody = volume;
    else if (name === "harmony" || name === "bass") song.sketch[name].volume = volume;
    else if (rhythm && findPercussionPiece(kitId, name)) {
      const pieces = song.mix.percussion[trackId] ??= {};
      pieces[name] = volume;
    } else invalid("mix: use melody, harmony, bass or a kit piece with a drum track");
  });
}

// Bound expanded memberships too, since a short range may cover many notes.
export function addArrangement(song, params, idFactory) {
  let remaining = 8192;
  function refs(value, items, field) {
    const ids = new Set();
    for (const range of value.split(".")) {
      const pair = range.split("-");
      if (pair.length > 2) invalid(field + ": use an index or first-last");
      const first = number(pair[0], field + " index", 1, items.length, true);
      const last = number(pair[1] ?? pair[0], field + " end", first, items.length, true);
      remaining -= last - first + 1;
      if (remaining < 0) invalid("Maximum 8192 arrangement references");
      for (let i = first; i <= last; i++) {
        if (ids.has(items[i - 1].id)) invalid(field + ": repeated index");
        ids.add(items[i - 1].id);
      }
    }
    return [...ids];
  }
  function named(row, items, field) {
    const colon = row.indexOf(":");
    if (colon < 1 || !row.slice(colon + 1).trim()) invalid(field + ": expected indexes:text");
    const target = row.slice(0, colon);
    return [target === "_" ? [] : refs(target, items, field), row.slice(colon + 1)];
  }
  song.lyrics.rawText = params.get("lyrics") ?? "";
  for (const row of params.get("syllables") === "auto" ? [] : rows(params, "syllables")) {
    const [noteIds, text] = named(row, song.notes, "syllables");
    song.lyrics.syllables.push({ id: idFactory(), text, noteIds });
  }
  for (const row of rows(params, "phrases")) {
    song.phrases.push({ id: idFactory(), noteIds: refs(row, song.notes, "phrases") });
  }
  for (const row of rows(params, "sections")) {
    const [phraseIds, name] = named(row, song.phrases, "sections");
    song.sections.push({ id: idFactory(), name, phraseIds });
  }
}
