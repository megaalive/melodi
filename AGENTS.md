# Melodi • Composing and sharing a song

For a music request, write original music to the brief and **return a clickable song URL**. No repository edit, upload, login or npm install is needed. Use the examples as syntax, not as the requested song.

## No tools? Write the link directly

https://megaalive.github.io/melodi/?song=C.E4:360.G4.C5.-,F.A4.C5.R.A4,G.B4.D5.C5.B4,C.C5&title=Pagi+Baru&bpm=96&transpose=2&bend=3:whole-release&vibrato=11:subtle

1. Keep the prefix through `?song=`. Use a comma between bars. Write a chord first, then notes separated by dots. Start with four slots in 4/4 or six in 6/8. `R` rests, `-` extends a note. Use `Fs4` for F♯ and `Bb4` for B♭.
2. Control timing in ticks (480 per quarter). `E4:360` ends early without moving G4. `G4@420:240` starts 420 ticks into its bar and lasts 240. A slot without a duration lasts one subdivision.
3. Count **sounding notes from 1** across bars. Skip chords, R and -. In this example note 3 bends up two semitones and returns. Note 11 gets subtle vibrato. `transpose=2` raises melody, chords and key together. `key=D` alone only labels the key and selects its scale.
4. Preserve the requested expression. [llms.txt](llms.txt) lists every text field. [The full guide](docs/compose.md) covers custom curves, timed chords, harmony, bass, drums, dynamics, lyrics, form, generation and project files. Use a Studio project for multiple drum tracks or a score outside the text limits.
5. Return `[▶ Putar di Melodi](FULL_URL)`, replacing FULL_URL with the complete single-line URL. Say “Tekan Play”. No raw #, spaces, shortened payloads or invented `?m=` data. Do not claim verification without a test.

## With Node 22+ at repository root

```sh
node tools/compose.mjs "song=C.E4:360.G4.C5.-,C.C5&transpose=2&bend=3:whole-release"
node tools/compose.mjs --file examples/expressive.txt --json
node tools/compose.mjs --file examples/lampu-kota.txt --native
```

Copy [expressive.txt](examples/expressive.txt) into a temporary file and edit it. Put one setting per line and one space-separated bar per line. Use plain text in the file. The CLI escapes the URL. With a MUSIC.md brief, translate each Keep/Change rule into audible choices, e.g. retain a rhythm, change its last three notes and pass the next response to toms.

- Default output is one URL. With `--json`, copy `url` exactly. Check key, seconds, note, bend, vibrato and hit counts. Fix errors and retry. Prefer `nativeUrl` to freeze generator output.
- Check a URL with `node tools/compose.mjs --check "FULL_URL" --json`. This verifies data offline. To verify playback open it and press Play.
- Edit an existing song via `--check "FULL_URL" --export` or `--project FILE --export`. Preserve IDs and links in the JSON. Send the edited file through `--project FILE` to encode it. Use `--transpose -2` for a whole-song shift.
- After Studio edits, use **Bagikan / Share**. Never return the original link for changed music.

For code changes, run `npm test` and `npm run check`. Keep the Studio dependency-free at runtime. Keep the examples in README.md, AGENTS.md, llms.txt and docs/compose.md executable.
