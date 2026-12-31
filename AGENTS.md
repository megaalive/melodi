# Melodi — buat lagu dan berikan tautan / compose and share

For a song request, return a **clickable Melodi link**. No repo edits, upload, API key, browser or installation required. Write new music for the request. Don't just return the example.

## No tools? Write the URL directly.

https://megaalive.github.io/melodi/?song=Am.A4.C5.E5.-,F.C5.A4.G4.A4,G.B4.D5.G5.D5,C.E5.D5.C5.-&title=Senja&bpm=96

1. Keep the prefix through `?song=`. Separate bars with commas. No spaces or line breaks.
2. Write **one chord then four slots** per bar, separated by dots. `Am.A4.C5.E5.-` plays A4, C5, E5, then holds E5. `R` rests for one slot. A single note fills a whole bar.
3. Easy palette in C major: C Dm Em F G Am. Notes: C4 D4 E4 F4 G4 A4 B4 C5 D5 E5. Use **Fs4** for F sharp, **Bb4** for B flat. Never type a raw `#` in a URL.
4. For a complete short piece, write 4 bars, repeat with a new ending, contrast for 4 bars, then return and resolve. Follow the user's length and style. Use `+` for spaces in the title. End with a note or hold, no trailing comma.
5. Reply with `[▶ Putar di Melodi](FULL_URL)` and tell the user to press Play. Replace FULL_URL. Never abbreviate the link or invent an opaque `?m=` payload.

## With a shell (Node 22+, repository root)

```sh
node tools/compose.mjs "song=Am.A4.C5.E5.-,F.C5.A4,G.B4.D5,C.C5&title=Senja&bpm=96"
node tools/compose.mjs --file examples/lampu-kota.txt
```

Use your own score. For a longer song, copy [the example](examples/lampu-kota.txt) into a temporary file. One setting per line, then one bar per line with spaces. Run the second command with your file. **Copy stdout exactly**. An error gives a nonzero exit and no URL. Fix the indicated bar/slot and retry.

- `--native` forces the standard Studio link. `--json` gives both URLs and musical counts. `--file -` reads stdin.
- `node tools/compose.mjs --check "FULL_URL" --json` decodes locally. This checks data, not live playback.
- Optional settings and limits are in [llms.txt](llms.txt). For edited projects use **Bagikan / Share** to capture all edits.
- If the brief includes MUSIC.md, keep a recognizable motif and vary its answer on return. Write a fresh melody.

For code changes, run `npm test` and `npm run check`. The Studio remains a zero-runtime-dependency static site.
