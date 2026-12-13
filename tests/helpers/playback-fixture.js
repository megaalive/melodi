const PPQ = 480;

export function playbackFixture(barCount = 8, notesPerBar = 4) {
  const notes = [];
  for (let bar = 0; bar < barCount; bar += 1) {
    for (let index = 0; index < notesPerBar; index += 1) {
      notes.push({
        id: `note-${bar}-${index}`,
        pitch: 60 + ((bar + index) % 12),
        startTick: bar * 4 * PPQ + Math.floor((index * 4 * PPQ) / notesPerBar),
        durationTicks: Math.floor((4 * PPQ) / notesPerBar) - 24,
        source: "user",
        anchor: false,
        locked: false
      });
    }
  }
  const events = [];
  for (let bar = 0; bar < barCount; bar += 1) {
    for (let index = 0; index < 4; index += 1) {
      events.push({
        id: `hit-${bar}-${index}`,
        pieceId: index % 2 === 0 ? "kick" : "snare",
        startTick: bar * 4 * PPQ + index * PPQ,
        velocity: 90,
        articulation: "normal"
      });
    }
  }
  return {
    id: "song-perf",
    title: "Perf",
    key: "C",
    scale: { name: "major", intervals: [0, 2, 4, 5, 7, 9, 11] },
    timing: { ppq: PPQ, tempo: 120, timeSignature: { numerator: 4, denominator: 4 } },
    mix: { melody: 1, percussion: { "track-perf": { kick: 1, snare: 1 } } },
    sketch: { harmony: { style: "block", volume: 1 }, bass: { style: "root", volume: 1 } },
    lyrics: { rawText: "", syllables: [] },
    sections: [{ id: "section-perf", name: "Verse", phraseIds: [] }],
    phrases: [],
    notes,
    chords: [
      { id: "chord-0", rootPitchClass: 0, quality: "major", startTick: 0, durationTicks: 8 * PPQ, locked: false }
    ],
    tracks: [{ id: "track-perf", kind: "percussion", role: "drums", kitId: "gm-standard", events }]
  };
}
