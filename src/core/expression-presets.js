export function bendPreset(name) {
  if (name === "half") return [
    { position: 0, semitones: 0 },
    { position: 0.3, semitones: 1 },
    { position: 1, semitones: 1 }
  ];
  if (name === "half-release") return [
    { position: 0, semitones: 0 },
    { position: 0.22, semitones: 1 },
    { position: 0.62, semitones: 1 },
    { position: 1, semitones: 0 }
  ];
  if (name === "whole") return [
    { position: 0, semitones: 0 },
    { position: 0.3, semitones: 2 },
    { position: 1, semitones: 2 }
  ];
  if (name === "whole-release") return [
    { position: 0, semitones: 0 },
    { position: 0.22, semitones: 2 },
    { position: 0.62, semitones: 2 },
    { position: 1, semitones: 0 }
  ];
  if (name === "clear") return null;
  return undefined;
}

export function vibratoPreset(name) {
  if (name === "subtle") return { rateHz: 5.5, depthSemitones: 0.15, delayPosition: 0.3 };
  if (name === "vocal") return { rateHz: 5.8, depthSemitones: 0.3, delayPosition: 0.2 };
  if (name === "wide") return { rateHz: 5, depthSemitones: 0.6, delayPosition: 0.15 };
  if (name === "clear") return null;
  return undefined;
}
