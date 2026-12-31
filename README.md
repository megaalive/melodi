# Melodi

Melodi is a static, vanilla JavaScript songwriting shell with a canonical song model, a Web Audio melody player, and a bounded melody gap generator. It has zero runtime dependencies and saves canonical project drafts in browser storage.

## AI agents · Buat lagu dan bagikan tautannya

**[▶ Pagi Baru · transpose +2, durasi, bend dan vibrato](https://megaalive.github.io/melodi/?song=C.E4:360.G4.C5.-,F.A4.C5.R.A4,G.B4.D5.C5.B4,C.C5&title=Pagi+Baru&bpm=96&transpose=2&bend=3:whole-release&vibrato=11:subtle)**

[AGENTS.md](AGENTS.md) · [llms.txt](https://megaalive.github.io/melodi/llms.txt) · [Panduan lengkap dan batas fitur](docs/compose.md) · [Contoh ekspresif](examples/expressive.txt) · [Contoh 6/8](examples/lampu-kota.txt)

Coba satu birama dengan `?song=C.E4:360.G4.C5.-&transpose=2&bend=3:whole-release`. Angka 360 adalah panjang nada pertama dalam tick. Nada berikutnya tetap mulai di tick 480. Nada ketiga ditahan selama dua ketuk dan dibengkokkan naik dua semiton lalu kembali. Transpose menggeser melodi, akor, dan nada dasar C ke D. Tekan **Play** untuk mendengarkan.

Write a readable URL directly or use Node 22+ from the repository root without npm install.

```sh
node tools/compose.mjs "song=C.E4:360.G4.C5.-,C.C5&transpose=2&bend=3:whole-release"
node tools/compose.mjs --file examples/expressive.txt --json
node tools/compose.mjs --file examples/lampu-kota.txt --native
node tools/compose.mjs --project song.melodi.json --transpose -2
```

The CLI checks the decoded musical data before returning a URL. Use `--export` to inspect a score as Studio JSON. The [full reference](docs/compose.md) covers timing, expression curves, scales, locks, chord timelines, melodic generation, accompaniment, drum articulation, mix, syllable mapping, sections and project conversion.

## Run

Use Node.js with native ES module and `node:test` support:

```sh
npm test
npm run check
```

Serve this directory with any static HTTP server and open its `index.html`. For example, `python -m http.server 8000` serves the local root at `http://localhost:8000/`.

## GitHub Pages

GitHub Pages publishes the repository root from the `main` branch at [megaalive.github.io/melodi](https://megaalive.github.io/melodi/). This static site has no build step or custom Pages workflow; GitHub's built-in branch deployment publishes `main` after a merge. To verify a deployment, compare the live page's `meta[name="melodi-build"]` value and asset `?v=` tokens with `index.html` and the stylesheet imports. Check the complete asset query, including targeted cache keys used by smaller updates.

## Studio workspace

Studio has three workspaces: Edit, Not, and Irama. Edit opens the Piano Roll; Not contains Score and Lyrics, with a split Score/Piano Roll layout available; Irama opens Drum Roll. Guitar TAB and Fretboard project the same melody in a lower zone available in Edit and Not. Its labelled toggle and zone open/close button share one state, and opening Guitar keeps the chosen dock panel. The song overview uses real note/chord/hit data; clicking or dragging across it seeks through the song, and its readout shows bar and beat in the current meter.

Dock tabs follow the workspace: Edit has Generate, Chord, Mixer, and Alat; Not has Mixer and Alat; Irama has drum pattern/expression, Mixer, and Alat. At widths of at least 90rem and heights of at least 800px, Generate has a separate upper slot in every workspace and the lower slot shows the chosen relevant panel: Chord by default in Edit, Mixer in Not, and drum expression in Irama. Each slot has its own collapse control and scroll area. At smaller dock sizes one tab panel is shown at a time. Slot visibility and the selected panel per workspace are stored with the existing UI preferences.

Mixer contains Melody, Harmony, and Bass levels, mute/solo, and pattern controls; percussion rows expose their piece's mix controls. Chord contains the chord timeline and inspector; Generate contains gap-generation controls and candidate actions. Alat holds detailed Add Note and Select Range forms and playback-follow options. The seek and loop-range forms move into the compact strip on desktop/tablet and return to Alat on compact layouts. At tablet sizes a visible Panel button opens the dock, which defaults open from 56rem. Phone and short landscape layouts use dismissible sheets with workspace-specific tabs and an active-tab marker. The visible Guitar entry opens a dedicated sheet containing TAB/Fretboard. Closing a panel or sheet restores focus to its opener. Selecting a chord opens its inspector.

Lyrics are a writing sheet with expandable syllable chips. Detailed mapping remains available inside each chip, using bar/beat labels. Drum Roll reserves at least four bars of view space and fits a short desktop grid to its available width at default zoom; this display horizon does not extend the song's playback duration. The Drum Roll cells have one Tab stop. Use the arrow keys to move without editing, Home/End to jump within the current row, and Enter or Space to activate a cell. While focused on a cell, V switches to Select and D to Draw. The timeline ruler and mix controls keep their own keyboard behavior. All controls continue to use the existing command layer; the workspace introduces no Song schema, Share format, or audio-engine changes.

## Canonical model

The project model is plain serializable data. `timing.ppq` is fixed at 480; note and chord positions are safe integer ticks, and durations are positive integer ticks. `note.pitch` is the only canonical pitch value and is an integer MIDI pitch from 0 through 127 (`C4 = 60`). Note names in the UI are derived from that value.

Each song, note, phrase, section, lyric syllable, and chord has a stable ID. IDs are independent of display order. Raw lyric text is stored separately from syllable mapping. A syllable's ordered `noteIds` can be empty or reference several notes for melisma. Deleting a note removes its references from phrases and lyric mappings as part of the same command.

## Browser automation contract

The page exposes a small frozen surface at `window.melodi`:
```js
window.melodi.getState()
window.melodi.commands.getSong()
window.melodi.commands.getSelection()
window.melodi.commands.addNote({ pitch: 60, startTick: 1920, durationTicks: 480 })
window.melodi.commands.updateNote(noteId, { pitch: 62 })
window.melodi.commands.deleteNote(noteId)
window.melodi.commands.setLyrics("raw lyric text")
// With enough notes, map the current text to the active range.
window.melodi.commands.mapLyricsToNotes()
window.melodi.commands.applyDrumGroovePreset("pop")
window.melodi.commands.setAnchor(noteId, true)
window.melodi.commands.setLocked(noteId, true)
window.melodi.commands.selectRange(0, 1920)
window.melodi.commands.play()
window.melodi.commands.pause()
window.melodi.commands.stop()
window.melodi.commands.seek(480)
window.melodi.commands.setTempo(96)
window.melodi.commands.setLoop(0, 1920)
window.melodi.commands.setLoopEnabled(true)
window.melodi.commands.setViewMode("guitar")
window.melodi.commands.setZoom(2)
window.melodi.commands.setSnap("1/16")
window.melodi.commands.setTool("select") // "select" | "draw"
window.melodi.commands.undo()
window.melodi.commands.redo()
window.melodi.commands.canUndo()
window.melodi.commands.canRedo()
window.melodi.commands.generateGap({ startTick: 480, endTick: 1440, seed: 1 })
window.melodi.commands.getGenerationState()
window.melodi.commands.selectCandidate(candidateId)
await window.melodi.commands.auditionCandidate(candidateId)
window.melodi.commands.acceptCandidate(candidateId)
window.melodi.commands.lockAcceptedNotes()
window.melodi.commands.regenerateGap()
window.melodi.commands.clearGeneration()
```

`generateGap()` accepts an explicit half-open tick range and deterministic seed. The range must be bounded by two anchor notes in the same phrase, have a length and boundaries on the 120-tick grid, and contain no notes. Optional runtime settings are `voiceRange: { minPitch, maxPitch }`, `styleProfile`, and `lyricSyllableCount`; lyric counts are never inferred from raw text. Generation, selection, regeneration, and audition keep candidates in runtime state. Accept adds generated notes to the canonical Song and the owning phrase in one commit; `lockAcceptedNotes()` uses the normal user lock command.

`getState()` returns a detached snapshot with song identity and musical context, selection, anchor and locked note IDs, playback status, integer playhead tick, current note and section IDs, tempo, loop range, a bounded `generation` summary, edit `history` depths, and available commands. `getGenerationState()` includes the bounded candidate list with candidate IDs, note timing and pitches, score breakdown, and factual metadata. Candidate step and leap counts describe intervals between generated notes; `landingInterval` describes the final generated note to the right anchor. Candidate IDs are session identifiers; candidate-local note IDs are not canonical Song IDs. Song and snapshot reads return copies. Invalid commands throw a `MelodiError` with a stable `code` and leave canonical state unchanged. UI controls and browser automation use the same command layer. The public browser surface exposes bounded user commands only; it does not expose AudioContext or scheduler internals.

## Project files

In the project menu, **Save song** updates the current project's entry in this browser's library. **Save a copy…** creates a separate library entry with its own project ID and keeps the current project open. Use **Open from Browser…** to start editing that copy.

Use **Save file** to download the canonical project as `.melodi.json`, and **Open file** to load it back into Melodi after confirming the replacement. The file is versioned through `schemaVersion` and stores the canonical music project, including timing, key/scale, sections, phrases, notes, pitch bend, lyrics mappings, and chords. Playback/editor runtime state is intentionally not stored.

Browser agents can use:

```js
const text = window.melodi.commands.exportProject();
window.melodi.commands.importProject(text);
await window.melodi.commands.saveBrowserSongCopy("A separate version");
```

## Share URL

Readable `?song=` links compile the [score and expression parameters](docs/compose.md) into an editable shared project. Use a native link to preserve generator results across future versions. **Share** exports the current project as `?m=7.j.…` (Base64URL) or `?m=7.g.…` (gzip), removing the original score parameters. This preserves melody, expression, lyrics, chords, accompaniment settings, percussion and supported mix controls. IDs are regenerated from portable indexes. The reader accepts versions 1–7 and legacy `#m=` links. Encoded projects take precedence over readable scores.

Opening a shared song leaves the local recovery draft untouched. Save explicitly to keep edits. Links contain the song data, so avoid putting confidential text in them.

## Edit history

`undo()` and `redo()` restore canonical song snapshots. Every canonical mutation goes through one commit path, so history covers notes, lyrics, tempo, and `newIdea()`. Selection, clipboard, loop, snap, and view mode are not canonical and are deliberately excluded: undoing them would move state the user never chose to change.

`getState().history` exposes `canUndo`, `canRedo`, `undoDepth`, and `redoDepth` so a UI or an agent can read whether a step is available instead of guessing. `undo()` with an empty stack throws `nothing-to-undo`, and `redo()` with an empty stack throws `nothing-to-redo`. A new canonical change discards the redo branch. The stack is bounded at 100 entries.

Undoing discards any in-flight generation session rather than marking it stale, because a candidate references notes that the restored song may no longer contain. Undo returns a detached copy, and playback is re-anchored at the current tick rather than reset.

Keyboard: `Cmd/Ctrl+Z` undoes, `Cmd/Ctrl+Shift+Z` and `Cmd/Ctrl+Y` redo. The shortcuts are global rather than scoped to an editor, but they stand down inside text inputs so native text undo still works while typing lyrics.

Successful commands commit canonical state before notifying the view. If `onChange` fails, the command still returns its success result and passes the view error to `onNotificationError` (the app logs it); notification errors do not roll back or masquerade as domain failures. Selection changes use the same notification behavior.

## Playback

Musical positions stay in integer ticks at PPQ 480. Tick conversion treats tempo as quarter notes per minute: `seconds = ticks * 60 / (480 * bpm)`. The Web Audio player creates its AudioContext on Play, anchors tick positions to `AudioContext.currentTime`, and schedules a 120 ms look-ahead window. A 25 ms JavaScript interval only wakes the scheduler; it does not advance the playhead.

Tempo commands accept finite BPM values from 20 through 300. Changing tempo during playback samples the current integer tick using the old tempo, cancels scheduled voices, and anchors future events at that tick using the new tempo. Pause keeps the current tick and does not suspend AudioContext. Stop and natural end reset to tick 0 and clear the active note. Seeking into a note retriggers its remaining duration. Stop has no active note; an explicit seek to a note's tick projects that note immediately.

The current note uses half-open note ranges `[startTick, startTick + durationTicks)`. When notes overlap, the latest onset wins, then the lexically smallest note ID. During a gap, currentNoteId is null. Current section follows section → phrase → note membership for an active note. In a gap, it is inferred from the first canonical section whose member-note span contains the tick; sections without member notes do not match.

Loop start and end use integer ticks and the end is exclusive. Loop times are derived from the same audio-time anchor and integer cycle offsets, so each cycle does not accumulate its predecessor's rounding error. Notes are cut at the loop boundary. If playback starts before loop start, notes before that point play once; notes spanning loop start retrigger there on later cycles. When loop is enabled, seeking to or beyond loop end maps the playhead to its corresponding position inside the range; positions before loop start remain exact so the intro can play once.

Audio starts only from a trusted Play gesture when the browser requires activation. A rejected or still-suspended start returns a stable `MelodiError` and playback remains stopped or paused. The UI handles the Promise directly in the button event so browser activation is preserved.

Section state is no longer assumed to be the first section; it is projected from canonical membership and the current tick.

Important controls use stable `data-action` hooks. Rendered notes use `data-entity="note"` and `data-entity-id="<note-id>"`; candidates use `data-entity="melody-candidate"` and their candidate ID. Automation should use these hooks rather than visual CSS classes or list position.

`undo` and `redo` are exposed both as buttons and as `data-action` hooks. Transpose and duration edits are available as `data-action="transpose-selected"` and `data-action="set-selected-duration"` in the Piano Roll toolbar, so no edit is reachable only through the note context menu. The context menu keeps its own `context-transpose` and `context-duration` hooks; both names run the same command path.

`setZoom(zoom)` sets horizontal roll zoom and `getState().editor.zoom` reads it back.

The UI defaults to Indonesian. Language switching is in-memory and supports Indonesian (`id`) and English (`en`).

## Theme

Melodi uses a graphite base with two accents: petrol for structure and ember for decisions the user has made. Ember is used sparingly, only for anchor notes, locked notes, the playhead, and focus. Generated notes are always lower contrast than user notes, and that rule holds in every view.

The page follows the operating system by default. The `theme` select offers `system`, `light`, and `dark`; a manual choice is stored in `localStorage` under `melodi.theme` and survives reload, while language stays in-memory. Dark mode avoids pure black and pure white because pure black blooms on OLED and pure white text is harsh in a dark theme.

Every canvas colour is a CSS custom property, including the SVG `fill` and `stroke` values in the Piano Roll and score, so both modes restyle from one token set. Tokens are declared as flat values first and upgraded to `light-dark()` pairs behind `@supports`, so a browser without `light-dark()` still renders a complete light theme instead of dropping every colour. Motion is reduced to near-zero under `prefers-reduced-motion: reduce`; state colour changes are kept, because anchor and locked feedback must stay readable.

## Type

All typography comes from six steps, `--text-2xs` through `--text-xl`. This replaced nineteen free-floating `font-size` values spread across the stylesheet, which was the single biggest reason the interface did not read as deliberate: no two parts of the UI could be sure they had chosen the same size on purpose. Glyph sizes such as the transport symbols are intentionally not on the scale, because those are icon sizes rather than typography.

## Layout

The three workspace tabs—Edit, Not, and Irama—are the primary navigation. From 90rem, all eight project actions appear with text labels in a Proyek group on a thin workspace row: New, Examples, Open from browser, Save, Save a copy, Open file, Save file, and Share. The extra project popover is hidden. From 68rem to below 90rem, New, Open file, Save file, and Share stay visible on the workspace row without truncating their labels; the Proyek menu contains the remaining actions. Language, theme, Command Palette, Undo, and Redo keep their existing header or transport homes.

Desktop and tablet layouts have a compact strip outside the dock for the existing Select/Draw, Snap/Zoom, seek, loop-range, and Melody/Harmony/Bass mix controls. Edit also has Add Chord, Generate anchor actions, and Generate there. Seek and loop-range forms themselves move into that strip; exact Add Note and Select Range forms remain in Alat. On phones the fixed bottom dock combines transport, workspace navigation, and direct panel entries. Select and Draw stay visible in the Edit header; detailed settings and forms use the existing sheets. Short landscape puts the editor and panel entries beside the bottom transport. Tempo and Loop retain their transport controls.

In Edit and Not on desktop/tablet, the Guitar zone opens by default from 90rem when viewport height is at least 800px and no saved preference overrides it; its heading stays available when collapsed. Its splitter supports pointer dragging, Arrow Up/Down, Shift for larger steps, and Home/End. Open state and height persist in the existing UI preference store. Phone and short landscape expose a Guitar trigger and use the Guitar sheet instead of the lower zone. Regions are shown from `VIEW_REGION_MODES` in `core/runtime-state.js`; an unknown region name is hidden rather than shown.

Styles are split by responsibility: `styles/base.css` contains shared foundations, `styles/studio.css` contains Studio layout and controls, and `styles/responsive.css` contains viewport-specific rules. `styles/app.css` imports all three with matching cache-busting tokens. `npm run css-audit -- --out <directory>` measures Chromium rule usage across the UI matrix and dynamic states; its uncovered rules require review because unused-in-scenarios does not by itself prove a selector is dead. `tests/css-budget.test.js` tracks imported stylesheet bytes after normalizing line endings, with a 224,000-byte guard. PR13–16 releases the former 165 KB reduction target. The audit methodology and historical PR12 coverage findings are in `docs/ui-audit.md` and `docs/ui-audit/round2/pr12-summary.md`; the feature inventory and current routes are in `docs/feature-map.md`.

Local verification of build `20261003.79` covers 200 UI cells in light/dark themes, including Guitar TAB/Fretboard, selected drum expression, dual docks in all workspaces, medium desktop, and the 800px height boundary. The matrix reports no overlap, unreachable clipping, or chrome-budget failures. `npm test` passes 549 tests and `npm run check` passes. The imported CSS tree is 223,856 normalized LF bytes. See the [PR13–16 audit](docs/ui-audit.md#putaran-2-pr1316--guitar-dock-dan-kontrol-yang-terjangkau), [UI matrix](docs/ui-audit/round2/pr13-16-final-v79/matrix.md), and [CSS coverage](docs/ui-audit/round2/pr13-16-final-v79/css-coverage/report.md) for measurements and the remaining menu/scroll routes.


## Views

`setViewMode` supports the internal view values `score`, `piano-roll`, `combined`, `lyrics`, `guitar`, and `drums`. The navigation groups these into three workspaces: Edit (Piano Roll), Not (Score and Lyrics), and Irama (Drum Roll). Guitar can be opened from Edit or Not without changing that workspace; the public compatibility command `setViewMode("guitar")` still selects Edit and opens Guitar. The piano roll draws the active generation candidate in the gap between the anchors, so auditioning happens where the music already is rather than in a separate panel.

Every row of the roll is labelled with its pitch, not just the C rows. With only the C rows labelled, reading a melody means counting semitones upwards from the nearest C, which is exactly the arithmetic a piano roll is supposed to remove. Black key labels use `--text-muted` so a full octave of twelve labels stays quiet and the white keys stay findable. The gutter is fixed at 56px, so `C#4` at `--text-xs` fits without clipping.

The roll also shows the candidates that are not selected, as a single faint layer behind the active one. Comparing options is the point of having six of them, and reading six score breakdown cards to work out which one goes higher is not comparison. The layer uses `opacity` on the wrapping `g` rather than `fill-opacity` on each rectangle: several candidates often land on the same pitch, and per-element alpha accumulates, so a stack of five ghosts at `0.16` composites to roughly `0.57` and competes with the active candidate it is meant to sit behind.

An empty Piano Roll shows note-entry guidance for the current tool. An empty Score offers a direct route to the Piano Roll. These controls change the view or tool only, not the song.

The roll's zoom is centered on a 100% Fit view. Above 100%, the grid becomes wider than the panel and scrolls horizontally. Below 100%, the renderer extends the visible timeline with additional bars (up to the existing 64-bar safety cap), so zooming out exposes more musical context instead of shrinking the SVG and leaving dead space.

Horizontal zoom is a user multiplier from 0.5x to 4x in quarter steps, set with `setZoom(zoom)` and read from `getState().editor.zoom`. 1x remains the default and reset value; 75% and 50% are genuine zoom-out levels.

The Piano Roll has an explicit editor tool in `getState().editor.tool`. `select` is the default: once a song has notes, blank clicks clear selection, blank drags make a box selection, and note drags move or resize notes. Choose `draw` to add notes; clicking makes one snapped note and horizontal dragging sets its duration. On a completely empty Piano Roll, a grid gesture also enters Draw as a first-note shortcut. Existing notes do not move while Draw is active. The toolbar, keyboard shortcuts (`V` Select, `D` Draw), Command Palette, and `setTool()` all use the same runtime state. Zoom is a multiplier rather than an absolute pixel value so it stays meaningful when the window is resized. `-`, `+`, and `0` step it from inside the editor only, deliberately leaving `Ctrl`+`Plus` and `Ctrl`+`Minus` to the browser for page zoom.

The grid window always starts at bar 1 while the whole song fits inside `MAX_ROLL_BARS`. The window only follows the focus when a song genuinely exceeds that cap, where the priority is keeping the playhead reachable and the DOM bounded. Anchoring the window to the focus at all times is what made bar 1 and 2 vanish once a note in a later bar was selected: they fell outside the window, were never drawn, and could not be scrolled to because there was nothing there.

Scrolling is not taken away from the user. Auto-scroll runs only when the focus target actually changes, that is a different selection, a new candidate, or playback moving the playhead. `focusTick` falls back to the playhead, so re-running auto-scroll on every render would snap the view back to wherever the transport is stopped on any unrelated edit.

The guitar view is not a second timeline. It answers one question: which positions on a standard-tuned neck can play the selected note. `findGuitarPositions(pitch, { tuning, maxFret })` returns every position as `{ string, fret }` with strings numbered the way a player numbers them, 6 being lowest. Focus falls back from the selected note to the playing note to the first note, so the view is never blank while the song has notes. Played notes render as `data-entity="guitar-position"` with `data-note-id`, `data-string`, and `data-fret`.

Every position is drawn in the same colour, because all of them are valid and a two-tone split reads as some being right and some being wrong. Only genuinely different techniques are marked: an open circle for an open string, and a heavier marker on the sounding note during playback. The orange line at fret 12 marks the octave boundary, where the same note reappears one octave up. Fret numbers are printed for every fret currently in use, not only every third fret, because a marker on fret 14 with no number next to it reads as being on the wrong fret. String names are printed together with their numbers, since this view orders the rows opposite to a chord diagram. `fretCenterX` is the single source of truth for where a fret sits, used by the wires, the numbers, the markers, and the inlays, so they cannot drift apart. The playhead is a bar and beat readout plus a heavier marker on the sounding note's positions, refreshed through `updatePlayback` only when the sounding note changes.

Score uses the bundled abcjs renderer and projects canonical notes into notation. Select a note, use arrows to edit its pitch, and use Expression for performance controls. Theme styling is scoped to the Score SVG.

## Command palette

`Ctrl+K`, or the header button, opens the palette. It is a native `<dialog>`, so top layer, focus trap, and Escape come from the browser rather than being re-implemented. Arrow keys and `Home`/`End` move the selection, `Enter` runs it, and focus returns to whatever opened the palette.

The palette is a shortcut, never the only way in. Every entry calls the same command layer the visible buttons call, so nothing becomes palette-only. Entries that cannot run right now are shown dimmed with `aria-disabled` rather than hidden, which tells the user the action exists.

Filtering matches the label the user can actually read, not the internal message key, and accepts keywords from both languages so an Indonesian UI still answers to English terms. Matching is case, accent, and whitespace insensitive, and every whitespace-separated term must match so extra words narrow the result.

The opener is a real button, not only a shortcut. A hidden shortcut cannot be discovered, and on a touch device there is no Ctrl key at all.

`ui/command-palette.js` keeps the catalogue and the filter as pure functions with no DOM, so both are unit tested under Node: unique ids and label keys, every entry performing cleanly against a stub context, and availability derived from state instead of hardcoded.

## Contract tests

`availableActions` is a promise to an agent, so two tests hold it honest: every advertised name must be a function on the command object, and every advertised name must be re-exported on `window.melodi.commands`. The second test reads the `publicCommands` block out of `app.js` as text, because `app.js` touches the DOM and cannot be imported under Node.

## Module graph test

`npm test` did not import `src/i18n/messages.js` at all, so a missing comma in a message object shipped a blank application with all tests green. `npm run check` caught it, but only when someone remembered to run it. `tests/module-graph.test.js` closes that gap two ways: every module that does not need the DOM is genuinely imported, and every relative import specifier in every file under `src` is resolved to a real file. The second half works even for the DOM modules, so renaming a module without fixing its importers fails the suite instead of the browser.

Four files are listed in `DOM_TOUCHING` because they read the DOM at import time. A test asserts that list is still accurate, so a module that grows a DOM dependency cannot slip through by being quietly unlisted.

The piano roll is exercised through a small SVG stub, which keeps `tests/piano-roll-render.test.js` about what gets drawn rather than about pointer behaviour. Its generation fixture sets `status: "ready"` on purpose: `normalizeRuntimeState` drops every candidate when status is not ready, so a fixture that omits it would make each candidate test pass against an empty roll.

## Phrase membership

`addNote` and `pasteNotes` register the new note in `phrases[0].noteIds`, inserted in tick order. This is not bookkeeping for its own sake: `createGenerationContext` fails with `generation-cross-phrase` unless both anchors are in the same phrase, so a song built by clicking notes in the roll could never have a gap filled. Notes added by hand are exactly the ones a user wants to extend, which made the flagship generation flow unreachable for them. Order matters because `acceptCandidate` splices accepted notes in by indexing `noteIds` at the right anchor.


## Harmoni R5-A

Inspector Harmoni menawarkan beberapa triad dari range eksplisit `[startTick, endTick)`.
Keluarga fungsi dibatasi ke tonik (I/III/VI), predominan (II/IV), dan dominan
(V/VII) untuk mayor dan minor natural tujuh nada. Scale tujuh nada lain memakai
fungsi `other`; scale selain tujuh nada ditolak. Ini model sederhana, bukan kepastian teori.
Preview kandidat tetap visual; chord yang diterima berbunyi melalui guide synth Harmoni dan Bass R5-B.
Chord diterima langsung masuk Song dan Score. Kandidat runtime dibersihkan sesudah
edit canonical. Chord terkunci harus dibuka secara eksplisit sebelum edit/hapus;
range persis yang unlocked dapat diganti, overlap parsial ditolak.

```js
const api = window.melodi.commands;
const session = api.suggestHarmony({ startTick: 0, endTick: 1920 });
api.selectHarmonyCandidate(session.candidates[0].id);
const chord = api.acceptHarmonyCandidate(session.candidates[0].id);
api.setChordLocked(chord.id, true);
api.getHarmonyState();
api.setChordLocked(chord.id, false);
api.updateChord(chord.id, { rootPitchClass: 5, quality: "major" });
api.deleteChord(chord.id);
api.addChord({ rootPitchClass: 0, quality: "minor", startTick: 0, durationTicks: 1920 });
api.clearHarmonySuggestions();
```

Lane Chord di atas pitch Piano Roll menjadi editor utama: Pilih untuk memilih,
Gambar untuk membuat blok. Snap chord menyediakan birama, setengah birama, dan beat.
Geser blok terpilih untuk memindahkan, atau handle kanan untuk mengubah durasi; satu gesture satu Undo. Klik kanan/tekan lama membuka Ubah, Kunci, Duplikat, dan Hapus. Root/kualitas memakai form ringkas; range ditampilkan sebagai birama. Lane tetap terlihat saat kosong, dan daftar samping memuat semua chord secara kronologis. Seleksi note/range atau birama yang diklik menjadi konteks usulan. Default mengikuti meter (6/8: satu birama 1440 tick internal). Agent tetap memakai addChord/updateChord dan suggestHarmony dengan tick; selectChord, clearChordSelection, setHarmonyRange, dan setChordSnap tersedia sebagai state runtime, tidak diserialisasi. Semua edit memakai command canonical undo/redo.


Skor deterministik memakai durasi overlap dikali bobot onset: awal birama 2,
awal beat 1.5, posisi lain 1. Skor adalah `100 × weightedCoverage - 20 ×
penaltyWeight / totalWeight + 2 × matchedChordToneCount`. Penalti hanya untuk
non-chord tone pada posisi kuat yang overlap setidaknya 240 tick. Maksimal empat
kandidat diurutkan menurut skor, lalu degree; ID kandidat hanya identitas runtime.
Metadata menyertakan bobot, cakupan, durasi cocok/tidak cocok, dan pitch class triad.

Project schema v4 menyimpan `locked` secara eksplisit; v1–v3 dibaca sebagai
unlocked. Share v6 memakai bit 0 flag chord; v1–v5 tetap dibaca unlocked dan
semantik volume v5 tetap dipertahankan. Sesi kandidat, selection, serta M/S tidak
disimpan sebagai keputusan harmoni.

## Sketch accompaniment R5-B

Chord canonical menjadi sumber playback Harmoni dan Bass; event turunan tidak
ditambahkan ke `song.notes`. Harmoni memakai triad blok dengan voice leading
inversi terbatas, atau arpeggio quarter di 4/4 dan eighth berkelompok di 6/8.
Bass memakai root rendah atau root/fifth (pulse dotted-quarter untuk 6/8).
Guide synth internal berbagi clock/scheduler Web Audio yang sama dengan Melody
dan Drums. Range, boundary chord, dan loop membatasi event.

Inspector Harmoni menyediakan Mute, Volume 0–100%, dan pilihan pola per channel.
Style/volume `song.sketch` persistent dan undoable; Mute runtime-only. Perubahan
mix/pola saat playback menjadwalkan ulang dari posisi sekarang. Project schema v5
dan Share v7 menyimpan pengaturan; format lama tetap dibaca dengan default
block/root dan unity. Lock chord serta volume Melody/percussion tetap dipertahankan.

```js
api.setHarmonyStyle("arpeggio");
api.setBassStyle("root-fifth");
api.setInstrumentVolume("harmony", 0.65);
api.setInstrumentMute("bass", true);
```

Tidak ada groove generator, mode playback final, atau R5-C dalam tahap ini.

### Progresi chord per birama

Di Piano Roll, pilih gaya Pop, Jazz, Ballad, atau Circle of Fifths, lalu buat progresi untuk seluruh lagu atau pilihan timeline. Preview menampilkan blok per birama; pilih blok dan alternatif chord atau kualitasnya sebelum menerapkan. Penerapan mengganti chord yang tidak terkunci di bagian tersebut dalam satu langkah undo. Chord terkunci dan bagian di luar pilihan dipertahankan. Setelah diterapkan, chord tetap bisa digambar, dipindah, diresize, atau diedit seperti biasa.

Generator tidak membatasi jumlah birama secara tetap. Kecocokan nada melodi (durasi dan ketukan kuat), gerak akar descending fifth, fungsi harmoni, serta akhir frase menjadi pertimbangan. Preset Jazz memakai pendekatan ii–V–I dalam triad; belum menyusun seventh/extended jazz voicing. Mayor, minor, diminished, dan augmented tersedia untuk editing dan playback. Preferensi teori merupakan bobot, bukan jaminan bahwa setiap progresi cocok secara musikal; keputusan akhir tetap melalui pendengaran.

Rujukan teori: [fungsi harmoni dan cadence](https://viva.pressbooks.pub/openmusictheory/chapter/intro-to-harmony/), [ii–V–I](https://viva.pressbooks.pub/openmusictheory/chapter/ii-v-i/), dan [circle-of-fifths progression](https://musictheory.pugetsound.edu/mt21c/CircleOfFifths.html).
