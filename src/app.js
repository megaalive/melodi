import { createProgressionWorkspace } from './ui/progression.js?v=20261003.99';
import { createStudioWorkspace, musicalPosition, noteVolumeForVelocity } from "./ui/studio.js?v=20261003.99&ux=20261213.4";
import { harmonyContextRange, renderHarmonyInspector, setHarmonyEditorRange, readChordDrawDefaults, renderChordDrawControl } from "./ui/harmony.js?v=20261003.99";
import { automaticLoopEndTick, canonicalSongEndTick as musicalEndTick } from "./core/timeline.js?v=20261003.99&rhythm=20261213.1";
import { harmonyKeyboardIntent } from "./ui/harmony-interactions.js?v=20261003.99";
import { PPQ, createBlankSong, createId, createSong, midiToPitch, pitchToMidi, setCloneProbe } from "./core/model.js?v=20261003.99";
import { createCommands } from "./core/commands.js?v=20261003.99&patch=20261012.1&project=20261213.1&playback=20261213.2";
import { MAX_ROLL_ZOOM, MIN_ROLL_ZOOM, ROLL_ZOOM_STEP, SNAP_TICKS } from "./core/editor.js";
import { normalizePlaybackState, normalizeRuntimeState, VIEW_REGION_MODES } from "./core/runtime-state.js?v=20261003.99";
import { DEFAULT_LANGUAGE, message } from "./i18n/messages.js?v=20261003.99&project=20261213.1&entry=20261213.4";
import { createAudioPlayer } from "./audio/player.js?v=20261003.99&patch=20261012.1&rhythm=20261213.1&playback=20261213.2&release=20261213.4";
import { songProjection } from "./audio/transport.js?v=20261003.99&rhythm=20261213.1";
import { createPianoRollView } from "./ui/piano-roll.js?v=20261003.99";
import { createExpressionLaneView } from "./ui/expression-lane.js?v=20261003.99";
import { createScoreView } from "./ui/score.js?v=20261003.99&notation=20261012.2";
import { createGuitarView } from "./ui/guitar-view.js?v=20261003.99";
import { createGuitarTabView } from "./ui/guitar-tab.js?v=20261003.99";
import { createDrumGridView, drumKeyboardIntent, isDrumKeyboardTarget } from "./ui/drum-grid.js?v=20261003.99&ux=20261213.4";
import { isTextEntryActiveElement, playbackFollowMode } from "./ui/roll-follow.js?v=20261003.99";
import { percussionExpressionPatch, resolvePercussionExpression } from "./ui/percussion-expression.js?v=20261003.99";
import { createBendCurveEditor } from "./ui/bend-editor.js";
import { resolveSelectedAnchorGap } from "./ui/generation.js?v=20261003.99";
import { createGenerationContext } from "./generation/context.js?v=20261003.99";
import { createPaletteCatalog, filterPaletteEntries, isEntryAvailable } from "./ui/command-palette.js?project=20261213.1";
import { createIdeasView } from "./ui/ideas-view.js?v=20261003.99&entry=20261213.4";
import { createDraftPersistence } from "./storage/draft.js?v=20261003.99&project=20261213.1";
import { createBrowserLibrary } from "./storage/browser-library.js?v=20261003.99&project=20261213.1";
import { readUiPreferences, writeUiPreferences } from "./storage/ui-preferences.js?v=20261003.99";
import { createIdeaBoard } from "./storage/idea-board.js?v=20261003.99";
import { createShareUrl, decodeShareLocation } from "./io/share.js?v=20261003.99&song=1";
import { clearSongText } from "./io/song-text.js?v=1";
import { deserializeProject, serializeProject } from "./core/serialization.js?v=20261003.99";
import { saveProjectFile as saveSerializedProjectFile } from "./io/project-file.js?v=20261003.99";
import { createPerfProbe, perfEnabled } from "./ui/perf.js?v=20261003.99";

let language = DEFAULT_LANGUAGE;
let commands;
let audioPlayer;
let rollView;
let expressionView;
let scoreView;
let guitarView;
let guitarTabView;
let drumGridView;
let bendEditor;
let statusTimer;
let pointerInteractionActive = false;
let rollHintDismissed = false;
let lastFollowSyllableId = null;
let contextTarget = null;
let shareSession = false;
let shareLoadStatus = "none";
let uiPreferences;
let lastHarmonyPlaybackContext = null;
// R3: konteks render inspector harmoni. Bar yang berganti saat playhead
// berjalan tidak termasuk bagian ini; hanya range harmoni dan chord terpilih
// yang boleh memicu render ulang.
let lastHarmonyRenderKey = null;
let studioView = null;
let progressionView = null;
let ideasView = null;
let candidateScrub = null;

const byId = (id) => document.getElementById(id);
const languageSelect = byId("language");
const themeSelect = byId("theme");
const translate = (key, values) => message(language, key, values);

// Canonical Song objects are replaced on every edit. Cache expensive timeline
// scans by identity, rather than rescanning every note and drum hit per frame.
const songEndTickCache = new WeakMap();
function canonicalSongEndTick(song) {
  let end = songEndTickCache.get(song);
  if (end === undefined) {
    end = Math.max(1, musicalEndTick(song));
    songEndTickCache.set(song, end);
  }
  return end;
}

// Berbeda dari bahasa (yang in-memory), pilihan tema disimpan: ini preferensi
// perangkat, dan reset tiap reload terasa seperti bug. Default mengikuti identitas
// graphite utama; pilihan perangkat eksplisit tetap dipertahankan.
const THEME_KEY = "melodi.theme";
const THEMES = new Set(["system", "light", "dark"]);

function safeStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function readStoredTheme() {
  try {
    const stored = safeStorage()?.getItem(THEME_KEY);
    return THEMES.has(stored) ? stored : "dark";
  } catch {
    return "dark";
  }
}

let theme = readStoredTheme();
uiPreferences = readUiPreferences(safeStorage());

const PANEL_DISCLOSURES = Object.freeze({
  pianoRoll: {
    key: "pianoRollCollapsed",
    sectionId: "piano-roll-section",
    buttonId: "piano-roll-collapse",
    contentId: "piano-roll-content",
    summaryId: "piano-roll-collapse-summary",
    expandLabel: "expandPianoRoll",
    collapseLabel: "collapsePianoRoll"
  },
  expression: {
    key: "expressionCollapsed",
    sectionId: "expression-panel",
    buttonId: "expression-collapse",
    contentId: "expression-content",
    summaryId: "expression-collapse-summary",
    expandLabel: "expandExpression",
    collapseLabel: "collapseExpression"
  }
});

function applyTheme() {
  // Tanpa atribut = colour-scheme dari media query, yaitu ikut sistem.
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  if (themeSelect) themeSelect.value = theme;
}

const paletteCatalog = createPaletteCatalog();
const paletteDialog = byId("command-palette");
const paletteInput = byId("command-palette-input");
const paletteList = byId("command-palette-list");
const paletteEmpty = byId("command-palette-empty");
let paletteRows = [];
let paletteActiveIndex = 0;
let paletteReturnFocus = null;

function paletteContext() {
  return { commands, requestNewSong, byId, run, runAsync, announce, translate, setTheme, setLanguage };
}

function renderPalette() {
  const state = normalizeRuntimeState(commands.getState());
  const query = paletteInput.value;
  const matches = filterPaletteEntries(paletteCatalog, query, language, translate);
  paletteList.replaceChildren();
  paletteRows = matches.map((item) => {
    const available = isEntryAvailable(item, state);
    const row = document.createElement("li");
    row.className = "palette-row";
    row.id = `palette-row-${item.id}`;
    row.dataset.action = "palette-run";
    row.dataset.paletteId = item.id;
    row.dataset.available = String(available);
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", "false");
    row.setAttribute("aria-disabled", String(!available));

    const group = document.createElement("span");
    group.className = "palette-row-group";
    group.textContent = translate(`paletteGroup${item.group[0].toUpperCase()}${item.group.slice(1)}`);
    const label = document.createElement("span");
    label.className = "palette-row-label";
    label.textContent = translate(item.labelKey);
    row.append(group, label);
    return { item, row, available };
  });
  paletteList.append(...paletteRows.map((entry) => entry.row));
  paletteEmpty.hidden = paletteRows.length > 0;
  paletteActiveIndex = Math.min(paletteActiveIndex, Math.max(0, paletteRows.length - 1));
  setPaletteActive(paletteActiveIndex, { scroll: false });
}

function setPaletteActive(index, { scroll = true } = {}) {
  paletteActiveIndex = index;
  paletteRows.forEach((entry, position) => {
    const active = position === index;
    entry.row.setAttribute("aria-selected", String(active));
    entry.row.classList.toggle("is-active", active);
  });
  const active = paletteRows[index];
  if (active) {
    paletteInput.setAttribute("aria-activedescendant", active.row.id);
    if (scroll) active.row.scrollIntoView({ block: "nearest" });
  } else {
    paletteInput.removeAttribute("aria-activedescendant");
  }
}

function movePaletteActive(delta) {
  if (paletteRows.length === 0) return;
  const next = (paletteActiveIndex + delta + paletteRows.length) % paletteRows.length;
  setPaletteActive(next);
}

function runPaletteEntry(id) {
  const entry = paletteRows.find((item) => item.item.id === id);
  if (!entry || !entry.available) return false;
  const item = entry.item;
  closePalette();
  try {
    item.perform(paletteContext());
  } catch (error) {
    reportError(error);
  }
  return true;
}

function openPalette() {
  if (!paletteDialog || paletteDialog.open) return;
  paletteReturnFocus = document.activeElement;
  paletteInput.value = "";
  // Placeholder dipasang lewat JS karena data-copy hanya mengisi textContent,
  // dan tanpa placeholder kolom pencarian yang borderless ini terlihat kosong.
  paletteInput.placeholder = translate("paletteSearchLabel");
  paletteActiveIndex = 0;
  renderPalette();
  paletteDialog.showModal();
  paletteInput.focus();
}

function closePalette() {
  if (paletteDialog?.open) paletteDialog.close();
}

paletteDialog?.addEventListener("close", () => {
  // Elemen asal bisa sudah terlepas dari DOM karena perintah yang baru dijalankan
  // memicu render ulang, jadi focuses hanya dilakukan kalau masih terhubung.
  if (paletteReturnFocus instanceof HTMLElement && paletteReturnFocus.isConnected) paletteReturnFocus.focus();
  paletteReturnFocus = null;
});
paletteDialog?.addEventListener("click", (event) => {
  if (event.target === paletteDialog) closePalette();
  const target = event.target;
  if (target.dataset?.action === "palette-run") runPaletteEntry(target.dataset.paletteId);
});
paletteInput?.addEventListener("input", () => {
  paletteActiveIndex = 0;
  renderPalette();
});
paletteInput?.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") { event.preventDefault(); movePaletteActive(1); }
  else if (event.key === "ArrowUp") { event.preventDefault(); movePaletteActive(-1); }
  else if (event.key === "Home") { event.preventDefault(); setPaletteActive(0); }
  else if (event.key === "End") { event.preventDefault(); setPaletteActive(paletteRows.length - 1); }
  else if (event.key === "Enter") {
    event.preventDefault();
    const entry = paletteRows[paletteActiveIndex];
    if (entry) runPaletteEntry(entry.item.id);
  }
});

function setTheme(next) {
  if (!THEMES.has(next)) return;
  theme = next;
  try { safeStorage()?.setItem(THEME_KEY, theme); } catch {}
  applyTheme();
}

function setLanguage(next) {
  language = next === "en" ? "en" : DEFAULT_LANGUAGE;
  render();
  announce("languageChanged");
}

function renderPanelDisclosures(song, state) {
  const expressionMode = byId("expression-lane").dataset.mode
    ?? document.querySelector('[data-action="set-expression-mode"][aria-pressed="true"]')?.dataset.expressionMode
    ?? "bend";
  const expressionModeLabel = translate({
    bend: "expressionBendButton",
    volume: "expressionVolumeButton",
    pan: "expressionPanButton",
    vibrato: "expressionVibratoButton"
  }[expressionMode] ?? "expressionBendButton");

  for (const [name, panel] of Object.entries(PANEL_DISCLOSURES)) {
    const collapsed = uiPreferences[panel.key];
    const section = byId(panel.sectionId);
    const button = byId(panel.buttonId);
    const content = byId(panel.contentId);
    const summary = byId(panel.summaryId);
    const label = translate(collapsed ? panel.expandLabel : panel.collapseLabel);

    section.dataset.collapsed = String(collapsed);
    content.dataset.collapsed = String(collapsed);
    content.setAttribute("aria-hidden", String(collapsed));
    content.toggleAttribute("inert", collapsed);
    content.inert = collapsed;
    button.setAttribute("aria-expanded", String(!collapsed));
    button.setAttribute("aria-label", label);
    button.title = label;
    const visibleLabel = button.querySelector("[data-copy]");
    if (visibleLabel) {
      visibleLabel.dataset.copy = collapsed ? "expandPianoRollShort" : "collapsePianoRollShort";
      visibleLabel.textContent = translate(visibleLabel.dataset.copy);
    }
    summary.hidden = !collapsed;

    if (name === "pianoRoll") {
      summary.textContent = translate("collapsedRollSummary", {
        count: song.notes.length,
        snap: state.editor.snap,
        zoom: `${Math.round(state.editor.zoom * 100)}%`
      });
    } else {
      summary.textContent = translate("collapsedExpressionSummary", {
        mode: expressionModeLabel,
        count: state.selectedNoteIds.length
      });
    }
  }
}

function renderScoreControls(song, state = normalizeRuntimeState(commands.getState())) {
  const layout = uiPreferences.scoreLayout === "page" ? "page" : "flow";
  const section = byId("score-section");
  if (section) section.dataset.scoreLayout = layout;
  scoreView?.setLayout(layout);

  for (const button of document.querySelectorAll('[data-action="set-score-layout"]')) {
    button.setAttribute("aria-pressed", String(button.dataset.scoreLayout === layout));
  }

  const selected = new Set(state.selectedNoteIds ?? []);
  const notes = song.notes.filter((note) => selected.has(note.id));
  const summary = byId("score-selection-summary");
  if (!summary) return;
  if (notes.length === 0) {
    summary.textContent = translate("scoreSelectionNone");
  } else if (notes.length === 1) {
    summary.textContent = translate("studioNotePosition", {
      pitch: midiToPitch(notes[0].pitch),
      ...musicalPosition(song, notes[0].startTick)
    });
  } else {
    summary.textContent = translate("scoreSelectionMany", { count: notes.length });
  }
}

function togglePanelDisclosure(name) {
  const panel = PANEL_DISCLOSURES[name];
  if (!panel) return;
  const rollScroll = byId("piano-roll-scroll");
  const expressionScroll = byId("expression-scroll");
  const previousRoll = { left: rollScroll.scrollLeft, top: rollScroll.scrollTop };
  const previousExpressionLeft = expressionScroll.scrollLeft;

  uiPreferences = { ...uiPreferences, [panel.key]: !uiPreferences[panel.key] };
  writeUiPreferences(safeStorage(), uiPreferences);
  render();

  rollScroll.scrollLeft = previousRoll.left;
  rollScroll.scrollTop = previousRoll.top;
  expressionScroll.scrollLeft = previousExpressionLeft;
  // Re-evaluate follow after restoring the old viewport. During playback the
  // transport owns the final horizontal position; otherwise this is a no-op.
  renderPlayback();
  rollView?.syncViewport();
  expressionView?.syncFromPeer();
}

applyTheme();

function getR3ViewMarkup() {
  const modeControl = byId("view-mode");
  const followControl = byId("follow-mode");
  const regions = [...document.querySelectorAll("[data-view-region]")];
  const isR3AMarkup = !modeControl && !followControl && regions.length === 0;
  if (isR3AMarkup) return { modeControl: null, followControl: null, regions };

  const regionNames = new Set(regions.map((region) => region.dataset.viewRegion));
  const complete = followControl
    && [...Object.keys(VIEW_REGION_MODES)].every((name) => regionNames.has(name));
  if (!complete) throw new Error("Incomplete R3 view markup.");
  return { modeControl, followControl, regions };
}

function copyFocusableElement(key) {
  return [...document.querySelectorAll("[data-focus-key]")].find((element) => element.dataset.focusKey === key);
}

function announce(key, kind = "success", values = {}) {
  const status = byId("operation-status");
  status.dataset.kind = kind;
  status.textContent = translate(key, values);
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { status.textContent = ""; }, 5000);
}

function reportError(error) {
  const key = `error_${error?.code ?? "default"}`;
  announce(`${translate("operationFailed")}: ${translate(key)}`, "error");
}

function reportNotificationError(error) {
  console.error("Melodi view update failed after canonical state was committed.", error);
}

function run(operation, successKey) {
  let result;
  try {
    result = operation();
  } catch (error) {
    reportError(error);
    return;
  }
  if (successKey) {
    try { announce(successKey); } catch (error) { reportNotificationError(error); }
  }
  return result;
}

function runAsync(operation, successKey, shouldAnnounce = () => true) {
  let result;
  try { result = operation(); } catch (error) { reportError(error); return; }
  Promise.resolve(result).then((value) => {
    if (successKey && shouldAnnounce(value)) announce(successKey);
  }).catch(reportError);
}

function closeNoteContextMenu() {
  const menu = byId("note-context-menu");
  if (!menu) return;
  menu.hidden = true;
  menu.style.left = "";
  menu.style.top = "";
  contextTarget = null;
}

function selectedSongNotes() {
  const selected = new Set(commands?.getSelectedNoteIds?.() ?? []);
  return commands ? commands.getSong().notes.filter((note) => selected.has(note.id)) : [];
}

function ensureContextSelection(detail) {
  if (detail?.kind !== "selection" || !detail.noteId || !commands) return;
  const selected = commands.getSelectedNoteIds();
  if (!selected.includes(detail.noteId)) commands.selectNotes([detail.noteId]);
}

function showNoteContextMenu(detail) {
  const menu = byId("note-context-menu");
  if (!menu || !commands) return;
  closeNoteContextMenu();
  ensureContextSelection(detail);
  contextTarget = { ...detail };

  const selectionGroup = menu.querySelector('[data-context-group="selection"]');
  const emptyGroup = menu.querySelector('[data-context-group="empty"]');
  const isSelection = detail?.kind === "selection";
  selectionGroup.hidden = !isSelection;
  emptyGroup.hidden = isSelection;

  if (isSelection) {
    const notes = selectedSongNotes();
    const allAnchored = notes.length > 0 && notes.every((note) => note.anchor);
    const allLocked = notes.length > 0 && notes.every((note) => note.locked);
    const anchor = byId("context-anchor");
    const lock = byId("context-lock");
    anchor.textContent = translate(allAnchored ? "contextRemoveAnchor" : "contextAnchor");
    anchor.setAttribute("aria-checked", String(allAnchored));
    lock.textContent = translate(allLocked ? "contextUnlock" : "contextLock");
    lock.setAttribute("aria-checked", String(allLocked));
  } else {
    const canPlace = Number.isSafeInteger(detail?.pitch)
      && Number.isSafeInteger(detail?.startTick);
    const add = menu.querySelector('[data-action="context-add-note"]');
    const paste = menu.querySelector('[data-action="context-paste-here"]');
    add.hidden = !canPlace;
    paste.hidden = !canPlace;
    paste.disabled = !commands.getState().editor.canPaste;
  }

  menu.hidden = false;
  const desiredX = Number(detail?.clientX ?? 0);
  const desiredY = Number(detail?.clientY ?? 0);
  menu.style.left = `${Math.max(8, desiredX)}px`;
  menu.style.top = `${Math.max(8, desiredY)}px`;
  requestAnimationFrame(() => {
    if (menu.hidden) return;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(desiredX, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(desiredY, window.innerHeight - rect.height - 8))}px`;
  });
}

function updateSelectedNotes(patchFactory) {
  const notes = selectedSongNotes();
  if (!notes.length) return [];
  return commands.updateNotes(notes.map((note) => ({ noteId: note.id, patch: patchFactory(note) })));
}

function closeChordContextMenu() {
  const menu = byId("chord-context-menu");
  if (menu) menu.hidden = true;
}

function showChordContextMenu(chord, event) {
  closeNoteContextMenu();
  commands.selectChord(chord.id);
  studioView?.openPanel(null);
  const menu = byId("chord-context-menu");
  for (const button of menu.querySelectorAll("[data-action]")) {
    button.dataset.harmonyId = chord.id;
    button.disabled = (button.dataset.action === "edit-chord" || button.dataset.action === "delete-chord") && chord.locked;
    if (button.dataset.action === "toggle-chord-lock") button.textContent = translate(chord.locked ? "harmonyUnlock" : "harmonyLock");
    if (button.dataset.action === "duplicate-chord") button.disabled = !["major", "minor", "diminished", "augmented"].includes(chord.quality);
  }
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`;
}

function openChordEditor(chordId = null) {
  studioView?.openPanel('chords');
  const form = byId("harmony-chord-form");
  const song = commands.getSong();
  const chord = song.chords.find(item => item.id === chordId);
  delete form.dataset.chordId;
  form.dataset.pending = "false";
  if (chord) {
    form.dataset.chordId = chord.id;
    for (const key of ["rootPitchClass", "quality", "startTick", "durationTicks"]) form.elements[key].value = chord[key];
    commands.selectChord(chord.id);
  } else {
    const drawChord = readChordDrawDefaults();
    form.elements.rootPitchClass.value = drawChord.rootPitchClass;
    form.elements.quality.value = drawChord.quality;
    setHarmonyEditorRange(harmonyContextRange(song, commands.getState()));
  }
  for (const control of form.querySelectorAll("input, select, button[type=submit]")) control.disabled = Boolean(chord?.locked);
  byId("harmony-editor").open = true;
  render();
  form.elements.rootPitchClass.focus();
}

function prepareChordSuggestions() {
  const song = commands.getSong();
  const state = commands.getState();
  const range = harmonyContextRange(song, state);
  const hasNotes = song.notes.some((note) => note.startTick < range.endTick
    && note.startTick + note.durationTicks > range.startTick);
  if (!hasNotes) {
    byId("harmony-status").textContent = translate("harmonyNeedNotes");
    return;
  }
  const session = commands.getHarmonyState();
  if (session.status === "ready" && session.range?.startTick === range.startTick
    && session.range?.endTick === range.endTick) return;
  const form = byId("harmony-range-form");
  form.dataset.pending = "false";
  run(() => {
    commands.setHarmonyRange(range.startTick, range.endTick);
    return commands.suggestHarmony(range);
  });
}

function transposeSelectedNotes(delta) {
  if (!Number.isInteger(delta) || delta === 0) return [];
  return updateSelectedNotes((note) => ({ pitch: note.pitch + delta }));
}

function setSelectedDuration(durationTicks) {
  if (!Number.isSafeInteger(durationTicks) || durationTicks <= 0) return [];
  return updateSelectedNotes(() => ({ durationTicks }));
}

function bendPreset(name) {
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

function vibratoPreset(name) {
  if (name === "subtle") return { rateHz: 5.5, depthSemitones: 0.15, delayPosition: 0.3 };
  if (name === "vocal") return { rateHz: 5.8, depthSemitones: 0.3, delayPosition: 0.2 };
  if (name === "wide") return { rateHz: 5, depthSemitones: 0.6, delayPosition: 0.15 };
  if (name === "clear") return null;
  return undefined;
}

function setSelectedVibrato(name) {
  const preset = vibratoPreset(name);
  if (preset === undefined) return [];
  return updateSelectedNotes(() => ({ vibrato: preset }));
}

function setSelectedBend(name) {
  const preset = bendPreset(name);
  if (preset === undefined) return [];
  return updateSelectedNotes(() => ({ pitchBend: preset }));
}

function openBendEditor(noteId = null) {
  if (noteId) commands.selectNotes([noteId]);
  const notes = commands.getSelectedNoteIds();
  if (notes.length !== 1) return false;
  expressionView?.setMode("bend");
  const state = normalizeRuntimeState(commands.getState());
  if (rollView && expressionView) expressionView.render(commands.getSong(), state, rollView.getGeometry());
  renderExpressionControls(state);
  const details = byId("bend-editor-details");
  if (details) {
    details.open = true;
    details.scrollIntoView?.({ block: "nearest" });
  }
  return true;
}

function setExpressionForNotes(noteIds, mode, value) {
  if (!Array.isArray(noteIds) || noteIds.length === 0) return [];
  const noteById = new Map(commands.getSong().notes.map((note) => [note.id, note]));
  if (mode === "volume" || mode === "pan") {
    return commands.updateNotes(noteIds.map((noteId) => ({
      noteId,
      patch: { [mode]: value }
    })));
  }
  if (mode === "vibrato") {
    return commands.updateNotes(noteIds.map((noteId) => {
      const note = noteById.get(noteId);
      const base = note?.vibrato ?? vibratoPreset("vocal");
      return {
        noteId,
        patch: {
          vibrato: value <= 0 ? null : { ...base, depthSemitones: value }
        }
      };
    }));
  }
  return [];
}

function resetSelectedExpression(mode) {
  if (mode === "bend") return updateSelectedNotes(() => ({ pitchBend: null }));
  if (mode === "volume") return updateSelectedNotes(() => ({ volume: 1 }));
  if (mode === "pan") return updateSelectedNotes(() => ({ pan: 0 }));
  if (mode === "vibrato") return updateSelectedNotes(() => ({ vibrato: null }));
  return [];
}

function isWideWorkspace() {
  const query = window.matchMedia?.("(min-width: 68rem)");
  return query ? query.matches : window.innerWidth >= 1088;
}

function hasRoomForWideDisclosures() {
  const query = window.matchMedia?.("(min-width: 68rem) and (min-height: 501px)");
  return query ? query.matches : window.innerWidth >= 1088 && window.innerHeight >= 501;
}

function syncContextualWideDisclosure(details, contextKey) {
  if (!details) return;
  const nextKey = contextKey || "";
  const previousKey = details.dataset.wideContextKey || "";
  if (previousKey === nextKey) return;

  if (details.dataset.wideAutoOpen === "true") {
    details.open = false;
    delete details.dataset.wideAutoOpen;
  }
  if (nextKey && !details.open) {
    details.open = true;
    details.dataset.wideAutoOpen = "true";
  }
  if (nextKey) details.dataset.wideContextKey = nextKey;
  else delete details.dataset.wideContextKey;
}

function renderExpressionControls(state = normalizeRuntimeState(commands.getState())) {
  if (!expressionView) return;
  const mode = expressionView.getMode();
  const selectedNotes = commands.getSong().notes.filter((note) => state.selectedNoteIds.includes(note.id));
  const selectedCount = selectedNotes.length;

  for (const button of document.querySelectorAll('[data-action="set-expression-mode"]')) {
    const active = button.dataset.expressionMode === mode;
    button.setAttribute("aria-pressed", String(active));
    button.dataset.active = String(active);
  }

  const bendTools = byId("expression-bend-tools");
  const vibratoTools = byId("expression-vibrato-tools");
  if (bendTools) bendTools.hidden = mode !== "bend";
  if (vibratoTools) vibratoTools.hidden = mode !== "vibrato";

  const editBend = byId("expression-edit-bend");
  editBend.hidden = mode !== "bend";
  editBend.disabled = selectedCount !== 1;
  byId("expression-reset-selected").disabled = selectedCount === 0;

  const noteDetails = byId("expression-note-details");
  const noteSummary = byId("expression-note-summary");
  noteDetails.hidden = selectedCount === 0;
  const roomyWide = hasRoomForWideDisclosures();
  syncContextualWideDisclosure(noteDetails, roomyWide && selectedCount > 0
    ? `notes:${selectedNotes.map((note) => note.id).join(",")}` : "");
  if (selectedCount === 1) {
    noteSummary.textContent = `${midiToPitch(selectedNotes[0].pitch)} · ${translate("expressionNoteDetailsSummary")}`;
  } else if (selectedCount > 1) {
    noteSummary.textContent = `${selectedCount} · ${translate("expressionNoteDetailsSummary")}`;
  } else {
    noteSummary.textContent = translate("expressionNoteDetailsSummary");
    if (noteDetails.open) noteDetails.removeAttribute("open");
  }
  syncContextualWideDisclosure(byId("bend-editor-details"), roomyWide && mode === "bend" && selectedCount === 1
    ? `bend:${selectedNotes[0].id}` : "");
  syncContextualWideDisclosure(byId("expression-vibrato-details"), roomyWide && mode === "vibrato" && selectedCount === 1
    ? `vibrato:${selectedNotes[0].id}` : "");

  const vibratoDepth = byId("expression-vibrato-depth");
  const vibratoRate = byId("expression-vibrato-rate");
  const vibratoDelay = byId("expression-vibrato-delay");
  const applyVibrato = document.querySelector('[data-action="expression-apply-vibrato"]');
  const single = selectedCount === 1 ? selectedNotes[0] : null;
  for (const control of [vibratoDepth, vibratoRate, vibratoDelay, applyVibrato]) {
    if (control) control.disabled = !single;
  }
  if (single) {
    const vibrato = single.vibrato ?? { rateHz: 5.8, depthSemitones: 0, delayPosition: 0.2 };
    if (document.activeElement !== vibratoDepth) vibratoDepth.value = String(vibrato.depthSemitones);
    if (document.activeElement !== vibratoRate) vibratoRate.value = String(vibrato.rateHz);
    if (document.activeElement !== vibratoDelay) vibratoDelay.value = String(Math.round(vibrato.delayPosition * 100));
  }

  const modeLabel = translate({
    bend: "expressionBendButton",
    volume: "expressionVolumeButton",
    pan: "expressionPanButton",
    vibrato: "expressionVibratoButton"
  }[mode]);
  byId("expression-status").textContent = selectedCount
    ? translate("expressionStatusSelected", { mode: modeLabel, count: selectedCount })
    : translate("expressionStatusNone", { mode: modeLabel });
}


function moveSelectedNotes(deltaTicks) {
  if (!Number.isSafeInteger(deltaTicks) || deltaTicks === 0) return [];
  const notes = selectedSongNotes();
  if (!notes.length) return [];
  const minimumStart = Math.min(...notes.map((note) => note.startTick));
  const boundedDelta = Math.max(deltaTicks, -minimumStart);
  if (boundedDelta === 0) return notes;
  return commands.updateNotes(notes.map((note) => ({
    noteId: note.id,
    patch: { startTick: note.startTick + boundedDelta }
  })));
}

function deleteSelectedNotes() {
  const ids = [...commands.getSelectedNoteIds()];
  if (!ids.length) return 0;
  commands.deleteNotes(ids, { actor: "user" });
  return ids.length;
}

function duplicateSelectedNotes() {
  const notes = selectedSongNotes();
  if (!notes.length) return [];
  const targetTick = Math.max(...notes.map((note) => note.startTick + note.durationTicks));
  commands.copySelection();
  return commands.pasteNotes(targetTick);
}

function setSelectedFlag(flag, value) {
  const notes = selectedSongNotes();
  for (const note of notes) {
    if (flag === "anchor") commands.setAnchor(note.id, value);
    else if (flag === "locked") commands.setLocked(note.id, value);
  }
  return notes.length;
}

function makeButton(text, action, data = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.dataset.action = action;
  for (const [key, value] of Object.entries(data)) button.dataset[key] = String(value);
  return button;
}

function makeInputLabel(text, type, value, name, options = {}) {
  const label = document.createElement("label");
  const caption = document.createElement("span");
  caption.textContent = text;
  const input = document.createElement("input");
  input.name = name;
  input.type = type;
  input.value = String(value);
  if (options.required !== false) input.required = true;
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);
  if (options.pattern !== undefined) input.pattern = options.pattern;
  if (options.action) input.dataset.action = options.action;
  if (options.focusKey) input.dataset.focusKey = options.focusKey;
  label.append(caption, input);
  return label;
}

function makeCheckboxLabel(text, checked, action, data = {}) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.dataset.action = action;
  for (const [key, value] of Object.entries(data)) input.dataset[key] = String(value);
  const caption = document.createElement("span");
  caption.textContent = text;
  label.append(input, caption);
  return label;
}

function renderNotes(song, state) {
  const list = byId("note-list");
  list.replaceChildren();
  const selected = new Set(state.selectedNoteIds);
  const selectedNotes = song.notes.filter((note) => selected.has(note.id));

  if (selectedNotes.length > 1) {
    const item = document.createElement("li");
    item.className = "note-card multi-note-summary";
    item.dataset.entity = "note-selection-summary";
    item.dataset.selected = "true";
    const heading = document.createElement("strong");
    heading.textContent = translate("contextSelectionCount", { count: selectedNotes.length });
    const help = document.createElement("p");
    help.className = "muted";
    help.textContent = translate("multiSelectionHelp");
    item.append(heading, help);
    list.append(item);
    return;
  }
  if (selectedNotes.length === 0) return;

  const note = selectedNotes[0];
  const pitch = midiToPitch(note.pitch);
  const item = document.createElement("li");
  item.dataset.entity = "note";
  item.dataset.entityId = note.id;
  item.dataset.source = note.source;
  item.dataset.anchor = String(note.anchor);
  item.dataset.locked = String(note.locked);
  item.dataset.selected = "true";
  item.className = "note-card";

  const form = document.createElement("form");
  form.dataset.action = "update-note";
  form.dataset.noteId = note.id;

  const fieldset = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = translate("noteLegend", { pitch, tick: note.startTick });

  const grid = document.createElement("div");
  grid.className = "form-grid expression-note-fields";
  grid.append(
    makeInputLabel(translate("notePitchLabel", { pitch }), "text", pitch, `pitch-${note.id}`, {
      pattern: "[A-Ga-g][#b]?-?[0-9]+", action: "edit-note-pitch", focusKey: `pitch-${note.id}`
    }),
    makeInputLabel(translate("noteStartTickLabel", { pitch }), "number", note.startTick, `start-${note.id}`, {
      min: 0, step: 1, action: "edit-note-start", focusKey: `start-${note.id}`
    }),
    makeInputLabel(translate("noteDurationLabel", { pitch }), "number", note.durationTicks, `duration-${note.id}`, {
      min: 1, step: 1, action: "edit-note-duration", focusKey: `duration-${note.id}`
    })
  );

  const flags = document.createElement("div");
  flags.className = "note-flags";
  flags.append(
    makeCheckboxLabel(translate("anchorLabel"), note.anchor, "set-anchor", { noteId: note.id, focusKey: `anchor-${note.id}` }),
    makeCheckboxLabel(translate("lockedLabel"), note.locked, "set-locked", { noteId: note.id, focusKey: `locked-${note.id}` })
  );

  const actions = document.createElement("div");
  actions.className = "note-actions";
  const save = document.createElement("button");
  save.type = "submit";
  save.dataset.focusKey = `save-${note.id}`;
  save.textContent = translate("saveNoteButton");
  const deleteButton = makeButton(translate("deleteNoteButton"), "delete-note", {
    noteId: note.id,
    focusFallback: "view-piano-roll"
  });
  deleteButton.className = "secondary";
  deleteButton.dataset.focusKey = `delete-${note.id}`;
  const id = document.createElement("span");
  id.className = "entity-id";
  id.textContent = `${translate("noteId")}: ${note.id}`;

  actions.append(save, deleteButton, id);
  fieldset.append(legend, grid, flags, actions);
  form.append(fieldset);
  item.append(form);
  list.append(item);
}

function renderSyllables(song, state) {
  const list = byId("syllable-list");
  const openSyllables = new Set([...list.querySelectorAll('.syllable-editor[open]')].map(node=>node.closest('[data-entity-id]').dataset.entityId));
  const currentSyllableIds = normalizePlaybackState(state?.playback).currentSyllableIds;
  list.replaceChildren();
  song.lyrics.syllables.forEach((syllable, index) => {
    const item = document.createElement("li");
    item.dataset.entity = "lyric-syllable";
    item.dataset.entityId = syllable.id;
    item.dataset.text = syllable.text;
    item.dataset.noteIds = JSON.stringify(syllable.noteIds);
    item.dataset.current = String(currentSyllableIds.includes(syllable.id));
    item.className = "syllable-card";

    const form = document.createElement("form");
    form.dataset.action = "update-syllable";
    form.dataset.syllableId = syllable.id;
    const fieldset = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = translate("lyricSyllableHeading", { index: index + 1 });
    fieldset.append(legend, makeInputLabel(translate("syllableTextLabel"), "text", syllable.text, "text", {
      required: false, focusKey: `syllable-text-${syllable.id}`
    }));
    const save = document.createElement("button");
    save.type = "submit";
    save.dataset.focusKey = `save-syllable-${syllable.id}`;
    save.textContent = translate("updateSyllableButton");
    form.append(fieldset, save);
    const editor = document.createElement('details');
    editor.className = 'syllable-editor';
    editor.open = openSyllables.has(syllable.id);
    const chip = document.createElement('summary');
    chip.textContent = syllable.text || '…';
    chip.dataset.focusKey = `syllable-chip-${syllable.id}`;
    chip.setAttribute('aria-label', translate('studioEditSyllable', {text:syllable.text || '…'}));
    editor.append(chip, form);
    item.append(editor);

    const mapping = document.createElement("fieldset");
    mapping.className = "note-selection";
    const mappingLegend = document.createElement("legend");
    mappingLegend.textContent = translate("syllableNotesLabel", { text: syllable.text || "…" });
    mapping.append(mappingLegend);
    const options = document.createElement("div");
    options.className = "syllable-assignment";
    const assigned = syllable.noteIds.map((id) => song.notes.find((note) => note.id === id)).filter(Boolean);
    const assignedIds = new Set(syllable.noteIds);
    const noteOptions = [...assigned, ...song.notes.filter((note) => !assignedIds.has(note.id))];
    for (const note of noteOptions) {
      const position = musicalPosition(song, note.startTick);
      const text = `${midiToPitch(note.pitch)} · ${position.bar}.${position.beat}`;
      options.append(makeCheckboxLabel(text, syllable.noteIds.includes(note.id), "assign-syllable-note", {
        syllableId: syllable.id,
        noteId: note.id,
        focusKey: `assign-${syllable.id}-${note.id}`
      }));
    }
    mapping.append(options);
    const mappingSummary = document.createElement("p");
    mappingSummary.className = "muted";
    mappingSummary.textContent = syllable.noteIds.length > 1
      ? translate("syllableMelisma", { count: syllable.noteIds.length })
      : syllable.noteIds.length === 0
        ? translate("syllableNoNotes")
        : textForNote(song, syllable.noteIds[0]);
    mapping.append(mappingSummary);
    editor.append(mapping);

    const actions = document.createElement("div");
    actions.className = "syllable-actions";
    const earlier = makeButton(translate("moveSyllableEarlier"), "move-syllable", {
      syllableId: syllable.id,
      targetIndex: Math.max(0, index - 1),
      focusKey: `move-earlier-${syllable.id}`,
      focusFallback: `syllable-text-${syllable.id}`
    });
    earlier.disabled = index === 0;
    const later = makeButton(translate("moveSyllableLater"), "move-syllable", {
      syllableId: syllable.id,
      targetIndex: Math.min(song.lyrics.syllables.length - 1, index + 1),
      focusKey: `move-later-${syllable.id}`,
      focusFallback: `syllable-text-${syllable.id}`
    });
    later.disabled = index === song.lyrics.syllables.length - 1;
    const neighbor = song.lyrics.syllables[index - 1] ?? song.lyrics.syllables[index + 1];
    const remove = makeButton(translate("deleteSyllableButton"), "delete-syllable", {
      syllableId: syllable.id,
      focusKey: `delete-syllable-${syllable.id}`,
      focusFallback: neighbor ? `syllable-chip-${neighbor.id}` : "new-syllable"
    });
    remove.className = "secondary";
    actions.append(earlier, later, remove);
    if (index + 1 < song.lyrics.syllables.length) {
      actions.append(makeButton(translate("mergeWithNext"), "merge-syllables", {
        leftId: syllable.id,
        rightId: song.lyrics.syllables[index + 1].id,
        focusKey: `merge-syllables-${syllable.id}-${song.lyrics.syllables[index + 1].id}`,
        focusFallback: `syllable-chip-${syllable.id}`
      }));
    }
    editor.append(actions);

    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = translate("splitSyllableSummary");
    const splitHint = document.createElement("p");
    splitHint.className = "muted";
    splitHint.textContent = translate("splitAssignmentOrderHint");
    details.append(summary, splitHint);
    const splitForm = document.createElement("form");
    splitForm.dataset.action = "split-syllable";
    splitForm.dataset.syllableId = syllable.id;
    const splitFields = document.createElement("div");
    splitFields.className = "syllable-split-fields";
    splitFields.append(
      makeInputLabel(translate("splitLeftTextLabel"), "text", syllable.text, "leftText", {
        required: false, focusKey: `split-left-${syllable.id}`
      }),
      makeInputLabel(translate("splitRightTextLabel"), "text", "", "rightText", {
        required: false, focusKey: `split-right-${syllable.id}`
      }),
      makeInputLabel(translate("splitNoteCountLabel"), "number", syllable.noteIds.length, "noteSplitIndex", {
        min: 0, max: syllable.noteIds.length, step: 1, focusKey: `split-count-${syllable.id}`
      })
    );
    const split = document.createElement("button");
    split.type = "submit";
    split.dataset.focusKey = `split-syllable-${syllable.id}`;
    split.dataset.focusFallback = `syllable-text-${syllable.id}`;
    split.textContent = translate("splitSyllableButton");
    splitForm.append(splitFields, split);
    details.append(splitForm);
    editor.append(details);
    list.append(item);
  });
}

function textForNote(song, noteId) {
  const note = song.notes.find((item) => item.id === noteId);
  if (!note) return "";
  return translate('studioNotePosition', {pitch:midiToPitch(note.pitch), ...musicalPosition(song,note.startTick)});
}

let pianoRollHarmonyContextActive = false;

function isHarmonyLaneTarget(target) {
  return target instanceof Element
    && Boolean(target.closest('[data-entity="harmony-bar"], [data-entity="chord"]'));
}

function syncHarmonyToolsVisibility() {
  const harmonyTools = byId("harmony-timeline-tools");
  if (!harmonyTools) return;
  const chordDrawPicker = byId("chord-draw-picker");
  const rollSection = byId("piano-roll-section");
  const rollContent = byId("piano-roll-content");
  const rollHome = byId("harmony-tools-roll-home");
  const chordPanel = byId("harmony-panel");
  const panel = document.body.dataset.studioPanel;
  const rollVisible = Boolean(rollSection && !rollSection.hidden && rollContent && !rollContent.hidden);
  const chordPanelActive = panel === "chords";
  const activeElement = document.activeElement;
  const focusedOnLane = isHarmonyLaneTarget(activeElement);
  const focusedInRollTools = Boolean(rollSection?.contains(activeElement) && harmonyTools.contains(activeElement));

  if (!rollVisible || panel !== "none") pianoRollHarmonyContextActive = false;
  if (focusedOnLane) pianoRollHarmonyContextActive = true;
  const laneContextActive = rollVisible && panel === "none" && pianoRollHarmonyContextActive
    && (activeElement === byId("piano-roll-scroll") || focusedOnLane || focusedInRollTools);

  if (laneContextActive && rollHome) {
    rollHome.after(harmonyTools);
    harmonyTools.hidden = false;
    syncContextualWideDisclosure(chordDrawPicker, hasRoomForWideDisclosures() ? "harmony-roll" : "");
    return;
  }
  if (chordPanel) chordPanel.prepend(harmonyTools);
  harmonyTools.hidden = !chordPanelActive;
  syncContextualWideDisclosure(chordDrawPicker, hasRoomForWideDisclosures() && chordPanelActive
    ? "harmony-panel" : "");
}

function renderEditorControls() {
  if (!commands) return;
  const state = commands.getState();
  const song = commands.getSong();
  byId("snap-select").value = state.editor.snap;
  const hasNoteSelection = state.selectedNoteIds.length > 0;
  const selectionControls = byId("roll-selection-controls");
  if (selectionControls) selectionControls.hidden = !hasNoteSelection && !state.selection;
  syncHarmonyToolsVisibility();
  const drumsSnap = byId("drums-snap-select");
  if (drumsSnap && document.activeElement !== drumsSnap) drumsSnap.value = state.editor.snap;
  for (const button of document.querySelectorAll('[data-action="set-tool"]')) {
    const active = button.dataset.tool === state.editor.tool;
    button.setAttribute("aria-pressed", String(active));
    button.dataset.active = String(active);
  }
  byId("piano-roll-scroll").dataset.tool = state.editor.tool;
  const empty = song.notes.length === 0;
  const drawing = state.editor.tool === "draw";
  writeHidden(byId("piano-roll-empty"), rollHintDismissed || !empty);
  writeText(byId("roll-empty-hint"), translate(drawing ? "emptyRollDrawHint" : "emptyRollSelectHint"));
  writeHidden(byId("roll-gesture-cue"), !empty || !drawing);
  writeHidden(byId("score-empty-guide"), !empty || state.view.mode !== "score");
  const drumGrid = byId("drum-grid");
  if (drumGrid) drumGrid.dataset.tool = state.editor.tool;
  byId("paste-notes").disabled = !state.editor.canPaste;
  byId("copy-selection").disabled = !hasNoteSelection;
  byId("clear-selection").disabled = !hasNoteSelection && !state.selection;
  const zoomControl = byId("roll-zoom");
  if (document.activeElement !== zoomControl) zoomControl.value = String(state.editor.zoom);
  byId("roll-zoom-value").textContent = translate("zoomValue", { percent: Math.round(state.editor.zoom * 100) });
  // Toolbar transpose dan durasi adalah jalur eksplisit; context menu tetap ada
  // sebagai pintasan, bukan satu-satunya jalan (PLAN.md: fungsi penting tidak
  // boleh hanya tersedia lewat context menu).
  for (const button of document.querySelectorAll('[data-action="transpose-selected"], [data-action="set-selected-duration"], [data-action="set-selected-bend"], [data-action="set-selected-vibrato"]')) {
    button.disabled = state.selectedNoteIds.length === 0;
  }
  const selectedNotes = song.notes.filter((note) => state.selectedNoteIds.includes(note.id));
  const bendSignature = (note) => JSON.stringify(note.pitchBend ?? null);
  for (const button of document.querySelectorAll('[data-action="set-selected-bend"]')) {
    const preset = bendPreset(button.dataset.bend);
    const targetSignature = JSON.stringify(preset ?? null);
    const active = selectedNotes.length > 0 && selectedNotes.every((note) => bendSignature(note) === targetSignature);
    button.dataset.active = String(active);
    button.setAttribute("aria-pressed", String(active));
  }
  const vibratoSignature = (note) => JSON.stringify(note.vibrato ?? null);
  for (const button of document.querySelectorAll('[data-action="set-selected-vibrato"]')) {
    const preset = vibratoPreset(button.dataset.vibrato);
    const targetSignature = JSON.stringify(preset ?? null);
    const active = selectedNotes.length > 0 && selectedNotes.every((note) => vibratoSignature(note) === targetSignature);
    button.dataset.active = String(active);
    button.setAttribute("aria-pressed", String(active));
  }
  bendEditor?.load(selectedNotes[0] ?? null, selectedNotes.length);
  byId("piano-roll-scroll").setAttribute("aria-label", translate("pianoRollRegionLabel"));
  byId("editor-toolbar")?.setAttribute("aria-label", translate("pianoRollControlsLabel"));
  const noteSelectionBar = byId("note-selection-bar");
  if (noteSelectionBar) {
    noteSelectionBar.setAttribute("role", "group");
    noteSelectionBar.setAttribute("aria-label", translate("selectionHeading"));
  }
  byId("roll-selection").textContent = state.selectedNoteIds.length
    ? translate("selectedNotesSummary", { count: state.selectedNoteIds.length, ids: state.selectedNoteIds.join(", ") })
    : state.selection
      ? translate("selectionSummary", { start: state.selection.startTick, end: state.selection.endTick, count: state.selection.noteIds.length })
      : translate("noNotesSelected");
}

function renderGeneration(state) {
  const panel = byId("generation-panel");
  if (!panel) return;
  const dock = byId("candidate-dock");
  const form = byId("generation-form");
  const list = byId("generation-candidates");
  const status = byId("generation-status");
  const gapStatus = byId("generation-gap-status");
  const anchorActions = byId("generation-anchor-actions");
  const sessionActions = byId("generation-session-actions");
  const shortcutHelp = panel.querySelector(".shortcut-help");
  const generationOptions = form?.querySelector(".generation-options");
  const widePanelContext = isWideWorkspace() && (document.body.dataset.studioPanel === "generate" || panel.dataset.studioPinnedGenerate === "true")
    ? "generate-panel" : "";
  syncContextualWideDisclosure(generationOptions, widePanelContext);
  syncContextualWideDisclosure(shortcutHelp, widePanelContext);
  const useSelection = form?.querySelector('[data-action="use-selection"]');
  const generate = byId("generate-gap");
  const regenerate = byId("regenerate-gap");
  const clear = byId("clear-generation");
  const lockAccepted = byId("lock-accepted-notes");
  const candidateNavigation = dock?.querySelector(".candidate-navigation");
  const activeAudition = byId("candidate-active-audition");
  const compareLabel = byId("candidate-compare-label");
  const acceptedSummary = byId("candidate-accepted-summary");
  const activeAccept = byId("candidate-active-accept");
  const lockHelp = byId("generation-lock-help");
  const leftAnchorField = byId("generation-left-anchor");
  const rightAnchorField = byId("generation-right-anchor");
  const transientAnchorsField = byId("generation-transient-anchors");
  if (!form || !list || !status || !gapStatus || !anchorActions || !sessionActions || !useSelection || !generate || !regenerate || !clear || !lockAccepted || !lockHelp || !leftAnchorField || !rightAnchorField || !transientAnchorsField) {
    panel.hidden = false;
    throw new Error("Incomplete R4 generation markup.");
  }
  panel.hidden = false;
  anchorActions.setAttribute("aria-label", translate("generationAnchorGroup"));
  sessionActions.setAttribute("aria-label", translate("generationSessionGroup"));

  const generation = state.generation ?? { status: "idle", candidates: [], acceptedNoteIds: [] };
  const sessionReady = generation.status === "ready" && Array.isArray(generation.candidates);
  const acceptedNoteIds = Array.isArray(generation.acceptedNoteIds) ? generation.acceptedNoteIds : [];
  if (!sessionReady && (!acceptedNoteIds.length || state.selectedNoteIds.length === 2) && form.dataset.manualGap !== "true") {
    const selectedGap = resolveSelectedAnchorGap(commands.getSong(), state.selectedNoteIds, { allowTransient: true });
    const hints = { "select-two":"generationGapSelectTwo", "mark-two":"generationGapMarkTwo", empty:"generationGapEmpty", grid:"generationGapGrid", "too-long":"generationGapTooLong", protected:"error_generation-protected-note", occupied:"error_generation-gap-occupied", "cross-phrase":"error_generation-cross-phrase", order:"error_generation-anchor-order", ready:"generationGapReady" };
    form.dataset.gapReady = String(selectedGap.status === "ready");
    form.dataset.gapHint = selectedGap.status === "ready" && selectedGap.gap.transientAnchorNoteIds.length
      ? "generationGapReadyTransient" : hints[selectedGap.status];
    transientAnchorsField.value = JSON.stringify(selectedGap.gap?.transientAnchorNoteIds ?? []);
    if (selectedGap.gap) {
      byId("generation-start").value = String(selectedGap.gap.startTick);
      byId("generation-end").value = String(selectedGap.gap.endTick);
      leftAnchorField.value = selectedGap.gap.leftAnchorNoteId;
      rightAnchorField.value = selectedGap.gap.rightAnchorNoteId;
      form.dataset.pending = "true";
    }
  }
  if (!sessionReady && form.dataset.manualGap === "true") {
    try {
      createGenerationContext(commands.getSong(), {
        startTick: Number(byId("generation-start").value), endTick: Number(byId("generation-end").value),
        ...(leftAnchorField.value ? { leftAnchorNoteId:leftAnchorField.value } : {}),
        ...(rightAnchorField.value ? { rightAnchorNoteId:rightAnchorField.value } : {})
      });
      form.dataset.gapReady = "true";
      form.dataset.gapHint = "generationManualGapReady";
    } catch (error) {
      form.dataset.gapReady = "false";
      form.dataset.gapHint = `error_${error.code}`;
    }
  }
  if (dock) dock.hidden = !sessionReady && acceptedNoteIds.length === 0;
  const fillGapButton = document.querySelector('#note-selection-bar [data-action="generate-selected-gap"]');
  if (fillGapButton) {
    const selectedGap = resolveSelectedAnchorGap(commands.getSong(), state.selectedNoteIds, { allowTransient: true });
    fillGapButton.hidden = state.selectedNoteIds.length !== 2;
    fillGapButton.disabled = selectedGap.status !== "ready" || sessionReady;
    fillGapButton.setAttribute("aria-describedby", "generation-gap-status");
  }
  const fields = {
    "generation-start": generation.gap?.startTick,
    "generation-end": generation.gap?.endTick,
    "generation-seed": generation.seed,
    "generation-style": generation.styleProfile,
    "generation-min-pitch": generation.voiceRange?.minPitch ?? 48,
    "generation-max-pitch": generation.voiceRange?.maxPitch ?? 84,
    "generation-lyric-count": generation.expectedSyllableCount
  };
  if (form.dataset.pending !== "true") {
    for (const [id, value] of Object.entries(fields)) {
      const field = byId(id);
      if (!field) continue;
      if (field instanceof HTMLSelectElement && field.options.length === 0 && id.includes("pitch")) {
        for (let midi = 0; midi <= 127; midi += 1) {
          const option = document.createElement("option");
          option.value = String(midi);
          option.textContent = midiToPitch(midi);
          field.append(option);
        }
      }
      if (value !== null && value !== undefined && document.activeElement !== field) field.value = String(value);
    }
  }

  useSelection.disabled = !state.selection || state.selection.endTick <= state.selection.startTick;
  regenerate.disabled = !sessionReady;
  regenerate.hidden = !sessionReady;
  clear.disabled = !sessionReady && acceptedNoteIds.length === 0;
  sessionActions.hidden = !sessionReady && acceptedNoteIds.length === 0;
  if (shortcutHelp) shortcutHelp.hidden = !sessionReady && !widePanelContext;
  status.hidden = !sessionReady && acceptedNoteIds.length === 0;
  lockAccepted.hidden = acceptedNoteIds.length === 0;
  if (candidateNavigation) candidateNavigation.hidden = !sessionReady;
  list.hidden = !sessionReady;
  if (acceptedSummary) {
    acceptedSummary.hidden = sessionReady || acceptedNoteIds.length === 0;
    acceptedSummary.textContent = acceptedSummary.hidden ? "" : translate("candidateAcceptedShort");
  }
  const candidates = sessionReady ? generation.candidates : [];
  const activeCandidateId = generation.activeCandidateId ?? candidates[0]?.id;
  const activeCandidateIndex = Math.max(0, candidates.findIndex((candidate) => candidate.id === activeCandidateId));
  const activeCandidate = candidates[activeCandidateIndex];
  if (activeAudition) {
    activeAudition.hidden = !activeCandidate;
    activeAudition.disabled = Boolean(generation.stale);
    if (activeCandidate) {
      activeAudition.dataset.candidateId = activeCandidate.id;
      activeAudition.dataset.focusKey = `candidate-active-audition-${activeCandidate.id}`;
      activeAudition.textContent = translate("candidatePlayCurrent");
      activeAudition.setAttribute("aria-label", translate("candidateAuditionAction", { number: activeCandidateIndex + 1 }));
      activeAudition.setAttribute("aria-pressed", String(generation.auditionCandidateId === activeCandidate.id));
      activeAudition.setAttribute("aria-keyshortcuts", String(activeCandidateIndex + 1));
    }
  }
  if (compareLabel) {
    compareLabel.hidden = !activeCandidate;
    compareLabel.textContent = activeCandidate
      ? translate("candidateCompareCount", { count: Math.min(3, candidates.length) })
      : "";
    compareLabel.setAttribute("aria-describedby", "candidate-scrub-help");
  }
  if (activeAccept) {
    activeAccept.hidden = !activeCandidate;
    activeAccept.disabled = Boolean(generation.stale);
    if (activeCandidate) {
      activeAccept.dataset.candidateId = activeCandidate.id;
      activeAccept.dataset.focusKey = `candidate-active-accept-${activeCandidate.id}`;
      activeAccept.textContent = translate("candidateAcceptCurrent");
      activeAccept.setAttribute("aria-label", translate("candidateAcceptAction", { number: activeCandidateIndex + 1 }));
      activeAccept.setAttribute("aria-keyshortcuts", "Enter");
      activeAccept.title = translate("candidateAcceptShortcutHint");
    }
  }
  lockHelp.hidden = acceptedNoteIds.length === 0;
  if (sessionReady && generation.gap && form.dataset.pending !== "true") {
    form.dataset.gapReady = "true";
    leftAnchorField.value = generation.gap.leftAnchorNoteId ?? "";
    rightAnchorField.value = generation.gap.rightAnchorNoteId ?? "";
  } else if (acceptedNoteIds.length > 0 && form.dataset.pending !== "true") {
    form.dataset.gapReady = "false";
    form.dataset.gapHint = "generationGapAccepted";
  }
  generate.disabled = form.dataset.gapReady !== "true"
    || (sessionReady && generation.stale && form.dataset.pending !== "true");
  gapStatus.textContent = translate(form.dataset.gapHint ?? "generationGapChooseAnchors");
  // C3c: alasan kenapa tombol nonaktif selalu ikut di title, bukan cuma di
  // aria-describedby, supaya hover di mouse juga membacanya.
  generate.title = gapStatus.textContent;
  status.textContent = sessionReady
    ? generation.stale
      ? translate("generationStatusStale")
      : generation.auditionCandidateId
        ? translate("generationStatusAuditioning", { number: generation.candidates.findIndex((candidate) => candidate.id === generation.auditionCandidateId) + 1 })
        : generation.activeCandidateId
          ? translate("generationStatusSelected", { number: generation.candidates.findIndex((candidate) => candidate.id === generation.activeCandidateId) + 1 })
          : translate("generationStatusReady", { count: generation.candidates.length })
    : acceptedNoteIds.length > 0
      ? translate("generationStatusAccepted")
      : translate("generationStatusIdle");

  list.replaceChildren();
  if (!sessionReady) return;
  const song = commands.getSong();
  const leftAnchor = song.notes.find((note) => note.id === generation.gap?.leftAnchorNoteId);
  const rightAnchor = song.notes.find((note) => note.id === generation.gap?.rightAnchorNoteId);
  const scoreKeys = ["tonalFit", "intervalSize", "leapResolution", "singability", "contour", "rhythm", "repetition", "anchorLanding", "lyricFit", "styleFit"];
  generation.candidates.forEach((candidate, index) => {
    const card = document.createElement("li");
    card.className = "generation-candidate-card";
    card.dataset.entity = "melody-candidate";
    card.dataset.entityId = candidate.id;
    card.dataset.candidateNumber = String(index + 1);
    const isActive = activeCandidateId === candidate.id;
    card.dataset.active = String(isActive);
    if (isActive) card.setAttribute("aria-current", "true");

    const heading = document.createElement("h3");
    heading.textContent = translate("candidateHeading", { number: index + 1 });
    if (isActive) {
      const activeLabel = document.createElement("span");
      activeLabel.className = "candidate-active-label";
      activeLabel.textContent = translate("candidateActive");
      heading.append(" ", activeLabel);
    }

    const melody = document.createElement("p");
    melody.className = "candidate-melody";
    const melodyParts = candidate.notes.map((note) => {
      const pitch = midiToPitch(note.pitch);
      const beats = note.durationTicks / song.timing.ppq;
      const rhythm = Math.abs(beats - 0.25) < 0.001 ? "1/16"
        : Math.abs(beats - 0.5) < 0.001 ? "1/8"
          : Math.abs(beats - 0.75) < 0.001 ? "3/16"
            : Math.abs(beats - 1) < 0.001 ? "1/4"
              : Math.abs(beats - 1.5) < 0.001 ? "3/8"
                : Math.abs(beats - 2) < 0.001 ? "1/2"
                  : Math.abs(beats - 3) < 0.001 ? "3/4"
                    : Math.abs(beats - 4) < 0.001 ? "1/1"
                      : `${Number(beats.toFixed(2))} ${translate("candidateBeats")}`;
      return `${pitch} (${rhythm})`;
    });
    if (leftAnchor) melodyParts.unshift(`${midiToPitch(leftAnchor.pitch)} (${translate("candidateAnchorLabel")})`);
    if (rightAnchor) melodyParts.push(`${midiToPitch(rightAnchor.pitch)} (${translate("candidateAnchorLabel")})`);
    const melodyText = melodyParts.join(" → ");
    melody.textContent = melodyText;
    melody.setAttribute("role", "img");
    melody.setAttribute("aria-label", translate("candidateMelodyLabel", { sequence: melodyText }));

    const identifier = document.createElement("p");
    identifier.className = "candidate-id";
    const idLabel = document.createElement("span");
    idLabel.textContent = `${translate("candidateIdLabel")}: `;
    const idCode = document.createElement("code");
    idCode.textContent = candidate.id;
    identifier.append(idLabel, idCode);

    const metadata = candidate.metadata ?? {};
    const summary = document.createElement("p");
    summary.className = "candidate-metadata";
    const pitches = candidate.notes.map((note) => note.pitch);
    const range = pitches.length
      ? `${midiToPitch(Math.min(...pitches))}–${midiToPitch(Math.max(...pitches))}`
      : "—";
    summary.textContent = translate("candidateMetadata", {
      notes: metadata.noteCount ?? candidate.notes?.length ?? 0,
      range
    });
    const score = document.createElement("p");
    score.className = "candidate-score";
    score.textContent = `${translate("candidateScoreLabel")}: ${Number(candidate.score ?? 0).toFixed(2)}`;

    const actions = document.createElement("div");
    actions.className = "candidate-actions";
    const select = makeButton(translate("candidateSelect"), "select-candidate", { candidateId: candidate.id });
    select.setAttribute("aria-pressed", String(isActive));
    select.setAttribute("aria-label", translate("candidateSelectAction", { number: index + 1 }));
    select.dataset.candidateNumber = String(index + 1);
    select.textContent = String(index + 1);
    select.dataset.focusKey = `candidate-select-${candidate.id}`;
    const audition = makeButton(translate(generation.auditionCandidateId === candidate.id ? "candidateAuditioning" : "candidateAudition"), "audition-candidate", { candidateId: candidate.id });
    audition.setAttribute("aria-label", translate("candidateAuditionAction", { number: index + 1 }));
    audition.setAttribute("aria-pressed", String(generation.auditionCandidateId === candidate.id));
    audition.setAttribute("aria-keyshortcuts", String(index + 1));
    audition.textContent += ` (${index + 1})`;
    audition.dataset.focusKey = `candidate-audition-${candidate.id}`;
    const accept = makeButton(translate("candidateAccept"), "accept-candidate", { candidateId: candidate.id });
    accept.setAttribute("aria-label", translate("candidateAcceptAction", { number: index + 1 }));
    accept.setAttribute("aria-keyshortcuts", "Enter");
    accept.title = translate("candidateAcceptShortcutHint");
    accept.dataset.focusKey = `candidate-accept-${candidate.id}`;
    accept.dataset.focusFallback = "lock-accepted-notes";
    select.disabled = Boolean(generation.stale);
    audition.disabled = Boolean(generation.stale);
    accept.disabled = Boolean(generation.stale);
    actions.append(select, audition, accept);

    const details = document.createElement("details");
    const detailsSummary = document.createElement("summary");
    detailsSummary.textContent = translate("candidateScoreDetails");
    const breakdown = document.createElement("dl");
    breakdown.className = "candidate-score-breakdown";
    for (const key of scoreKeys) {
      const term = document.createElement("dt");
      term.textContent = translate(`score${key[0].toUpperCase()}${key.slice(1)}`);
      const value = document.createElement("dd");
      value.textContent = Number(candidate.scoreBreakdown?.[key] ?? 0).toFixed(2);
      breakdown.append(term, value);
    }
    details.append(detailsSummary, identifier, breakdown);
    card.append(heading, melody, actions, summary, score, details);
    list.append(card);
  });
}

let playbackRenderHandle = 0;
let lastRenderedTick = -1;
let lastRenderedStatus = "";

// P3: onPosition tidak boleh menjalankan kerja DOM. Render dijadwalkan ke
// frame berikutnya, maksimal sekali per frame, dan hanya kalau tick atau
// status transport memang berubah.
function schedulePlaybackRender() {
  if (playbackRenderHandle) return;
  playbackRenderHandle = requestAnimationFrame(() => {
    playbackRenderHandle = 0;
    const tick = commands?.getPlaybackTick?.() ?? -1;
    const status = commands?.getPlaybackStatus?.() ?? "";
    if (tick === lastRenderedTick && status === lastRenderedStatus) return;
    lastRenderedTick = tick;
    lastRenderedStatus = status;
    renderPlayback();
  });
}

// Read the actual DOM value: one WeakMap value per element used to overwrite
// previous attribute/property keys and silently defeated the change guard.
// Reading the field also stays correct if another view updates that element.
function writeText(element, value) {
  if (element && element.textContent !== value) element.textContent = value;
}

function writeAttribute(element, name, value) {
  if (element && element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function writeProperty(element, name, value) {
  if (element && element[name] !== value) element[name] = value;
}

// SVG does not support the `hidden` property: toggle the attribute only
// when its current state actually changes.
function writeHidden(element, hidden) {
  if (element && element.hasAttribute("hidden") !== Boolean(hidden)) {
    element.toggleAttribute("hidden", Boolean(hidden));
  }
}

let lastSyllableKey = "";

function renderPlayback() {
  if (!commands) return;
  const startedAt = perfProbe ? (performance.now()) : 0;
  try {
    renderPlaybackNow();
  } finally {
    if (perfProbe) perfProbe.recordRender(performance.now() - startedAt);
  }
}

function renderPlaybackNow() {
  if (!commands) return;
  // P1: playback tick tidak boleh meng-clone lagu. getPlaybackView() hanya
  // memproyeksikan posisi; snapshot penuh diambil pada cabang yang memang
  // butuh (harmony inspector dan fretboard), bukan tiap tick.
  const state = commands.getPlaybackView();
  const playback = normalizePlaybackState(state.playback);
  const song = commands.peekSong();
  studioView?.updatePlayback(song, playback);
  const harmonyContext = state.harmonyRange ?? harmonyContextRange(song, state);
  const harmonyContextKey = `${song.id}:${harmonyContext.startTick}:${harmonyContext.endTick}:${state.selectedChordId}`;
  const harmonyRenderKey = `${song.id}:${state.harmonyRange ? `${state.harmonyRange.startTick}-${state.harmonyRange.endTick}` : "auto"}:${state.selectedChordId ?? ""}`;
  if (lastHarmonyRenderKey !== harmonyRenderKey && byId("harmony-range-form").dataset.pending !== "true") {
    lastHarmonyRenderKey = harmonyRenderKey;
    lastHarmonyPlaybackContext = harmonyContextKey;
    const fullState = normalizeRuntimeState(commands.getState());
    renderHarmonyInspector(song, fullState, commands.getHarmonyState(), translate);
    progressionView?.render();
  }
  const statusKey = {
    stopped: "playbackStopped",
    playing: "playbackPlaying",
    paused: "playbackStatusPaused"
  }[playback.status];
  const projection = songProjection(song);
  const note = playback.currentNoteId ? projection.noteById.get(playback.currentNoteId) : null;
  const section = playback.currentSectionId
    ? projection.sections.find((item) => item.id === playback.currentSectionId)
    : null;

  const songEndTick = canonicalSongEndTick(song);
  writeText(byId("playback-status"), translate(statusKey));
  writeText(byId("current-tick"), String(playback.currentTick));
  writeText(byId("current-note"), note ? midiToPitch(note.pitch) : translate("noCurrentNote"));
  writeAttribute(byId("current-note"), "data-entity-id", note?.id ?? "");
  writeText(byId("current-section"), section?.name ?? translate("noCurrentSection"));
  writeAttribute(byId("current-section"), "data-entity-id", section?.id ?? "");
  const mobileTransportSummary = byId("mobile-transport-summary");
  const tempoState = translate(playback.loop.enabled ? "loopStateOn" : "loopStateOff");
  writeText(byId("mobile-transport-bpm"), String(playback.tempo));
  writeText(byId("mobile-transport-loop-state"), tempoState);
  writeAttribute(byId("mobile-transport-tempo"), "aria-label", `${playback.tempo} BPM`);
  writeAttribute(byId("mobile-transport-loop"), "aria-label", `${translate("loopEnabledLabel")} ${tempoState}`);
  writeAttribute(byId("mobile-transport-loop"), "data-loop-enabled", String(playback.loop.enabled));
  const summaryLabel = translate("transportDockSummary", { bpm: playback.tempo, loop: tempoState });
  writeAttribute(mobileTransportSummary, "aria-label", summaryLabel);
  writeAttribute(mobileTransportSummary, "title", summaryLabel);
  const playing = playback.status === "playing";
  const playToggle = byId("play");
  writeProperty(playToggle, "disabled", false);
  const playCopy = playing ? "pauseButton" : "playButton";
  writeAttribute(playToggle, "data-aria-copy", playCopy);
  const toggleLabel = translate(playCopy);
  writeAttribute(playToggle, "aria-label", toggleLabel);
  writeAttribute(playToggle, "title", toggleLabel);
  // Ikonnya <svg>, dan SVGElement tidak punya properti `hidden`, jadi assignment
  // ke sana tidak mengubah atribut. Atributnya yang ditulis di sini, kalau tidak
  // ikon play dan pause tampil bersamaan di dalam satu tombol.
  writeHidden(playToggle.querySelector('[data-playback-icon="play"]'), playing);
  writeHidden(playToggle.querySelector('[data-playback-icon="pause"]'), !playing);
  writeProperty(byId("pause"), "disabled", playback.status !== "playing");
  writeHidden(byId("pause"), true);
  writeProperty(byId("undo"), "disabled", !state.history.canUndo);
  writeProperty(byId("redo"), "disabled", !state.history.canRedo);

  const active = document.activeElement;
  if (active !== byId("seek-tick")) writeProperty(byId("seek-tick"), "value", String(playback.currentTick));
  if (active !== byId("tempo-input")) writeProperty(byId("tempo-input"), "value", String(playback.tempo));
  if (active !== byId("loop-start")) writeProperty(byId("loop-start"), "value", String(playback.loop.startTick));
  if (active !== byId("loop-end")) writeProperty(byId("loop-end"), "value", String(playback.loop.endTick));
  writeProperty(byId("loop-enabled"), "checked", playback.loop.enabled);
  const customPlaybackRange = playback.loop.startTick !== 0 || playback.loop.endTick !== automaticLoopEndTick(song, songEndTick);
  writeHidden(byId("reset-playback-range"), !customPlaybackRange);
  writeAttribute(byId("reset-playback-range"), "data-start-tick", String(playback.loop.startTick));
  writeAttribute(byId("reset-playback-range"), "data-end-tick", String(playback.loop.endTick));
  const textEntryActive = isTextEntryActiveElement(document.activeElement);
  const follow = state.view.follow && playback.status === "playing" && !textEntryActive && !pointerInteractionActive;
  const followMode = playbackFollowMode(follow);
  // Match the same region rules used by render(). Updating an invisible
  // score/drum/guitar view forces expensive layout reads during audio playback.
  const rollVisible = VIEW_REGION_MODES["piano-roll"].includes(state.view.mode)
    && !byId("piano-roll-section")?.hidden;
  const scoreVisible = VIEW_REGION_MODES.score.includes(state.view.mode);
  const drumsVisible = VIEW_REGION_MODES.drums.includes(state.view.mode);
  const guitarVisible = VIEW_REGION_MODES.guitar.includes(state.view.mode);
  if (rollVisible) rollView?.updatePlayback(playback, { followMode, songEndTick });
  if (rollVisible) expressionView?.updatePlayback(playback);
  if (scoreVisible) scoreView?.updatePlayback(playback, { ...state.view, follow });
  if (guitarVisible) guitarTabView?.updatePlayback(playback, {
    follow: follow && state.view.mode === "guitar" && uiPreferences.guitarLayout === "tab"
  });
  if (drumsVisible) drumGridView?.updatePlayback(playback, {
    followMode: state.view.mode === "drums" ? followMode : "none",
    songEndTick
  });
  // Fretboard opted-in dan view-nya sendiri sudah refuse render kalau nada
  // aktif tidak berubah, jadi snapshot penuh hanya diambil di mode ini.
  if (uiPreferences.guitarLayout === "fretboard" && guitarVisible) {
    const state = normalizeRuntimeState(commands.getState());
    if (guitarView?.updatePlayback(state)) renderGuitar(state);
  }
  // P3: langkah suku kata hanya jalan kalau id sukunya berubah.
  const syllableKey = playback.currentSyllableIds.join(",");
  if (syllableKey !== lastSyllableKey) {
    lastSyllableKey = syllableKey;
    const activeSyllableIds = new Set(playback.currentSyllableIds);
    for (const item of byId("syllable-list").querySelectorAll('[data-entity="lyric-syllable"]')) {
      item.dataset.current = String(activeSyllableIds.has(item.dataset.entityId));
    }
  }
  if (follow && state.view.mode === "lyrics") {
    const syllableId = playback.currentSyllableIds[0] ?? null;
    if (syllableId && syllableId !== lastFollowSyllableId) {
      const item = [...byId("syllable-list").querySelectorAll('[data-entity="lyric-syllable"]')]
        .find((candidate) => candidate.dataset.entityId === syllableId);
      item?.scrollIntoView({ block: "nearest" });
    }
    lastFollowSyllableId = syllableId;
  } else {
    lastFollowSyllableId = null;
  }
}

function render() {
  if (!commands) return;
  const chordEditor = byId("harmony-chord-form");
  const editedChord = commands.getSong().chords.find(chord => chord.id === chordEditor?.dataset.chordId);
  if (chordEditor?.dataset.chordId && !editedChord) {
    delete chordEditor.dataset.chordId;
    chordEditor.dataset.pending = "false";
    chordEditor.reset();
  }
  for (const control of chordEditor?.querySelectorAll("input, select, button[type=submit]") ?? []) control.disabled = Boolean(editedChord?.locked);
  const active = document.activeElement;
  const focusKey = active?.dataset?.focusKey;
  const focusFallback = active?.dataset?.focusFallback;
  const selectionStart = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionStart : null;
  const selectionEnd = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionEnd : null;
  const pendingFields = [...document.querySelectorAll('form[data-pending="true"] [data-focus-key]')]
    .filter((element) => (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)
      && !(element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)))
    .map((element) => [element.dataset.focusKey, element.value]);
  const lyricsFormPending = byId("lyrics-form").dataset.pending === "true" && byId("lyrics-form").dataset.submitting !== "true";
  const rawLyricsDraft = byId("raw-lyrics").value;
  const song = commands.getSong();
  const state = normalizeRuntimeState(commands.getState());
  const songEndTick = canonicalSongEndTick(song);
  const viewMarkup = getR3ViewMarkup();

  document.documentElement.lang = language;
  document.querySelectorAll("[data-copy]").forEach((element) => {
    element.textContent = translate(element.dataset.copy);
  });
  document.querySelectorAll("[data-aria-copy]").forEach((element) => {
    const label = translate(element.dataset.ariaCopy);
    element.setAttribute("aria-label", label);
    element.setAttribute("title", label);
  });
  languageSelect.value = language;
  byId("key-value").textContent = `${song.key} ${song.scale.name}`;
  byId("time-signature-value").textContent = `${song.timing.timeSignature.numerator}/${song.timing.timeSignature.denominator}`;
  byId("song-title").textContent = song.title;
  byId("song-title").title = song.title;
  byId("shared-source").hidden = !shareSession;
  document.body.dataset.viewMode = state.view.mode;
  if (viewMarkup.modeControl) viewMarkup.modeControl.value = state.view.mode;
  document.querySelectorAll('[data-action="set-follow-mode"]').forEach((control) => {
    control.checked = state.view.follow;
  });
  for (const region of viewMarkup.regions) {
    const modes = VIEW_REGION_MODES[region.dataset.viewRegion];
    // Region dengan nama yang tidak dikenal disembunyikan, bukan ditampilkan.
    region.hidden = !modes?.includes(state.view.mode);
  }
  byId("raw-lyrics").value = lyricsFormPending ? rawLyricsDraft : song.lyrics.rawText;
  byId("lyrics-auto-map").disabled = song.notes.length === 0;
  byId("syllable-summary").textContent = song.lyrics.syllables.length
    ? translate("syllableSummary", { count: song.lyrics.syllables.length })
    : translate("noSyllables");

  const selection = state.selection;
  byId("selection-summary").textContent = selection
    ? translate("selectionSummary", { start: selection.startTick, end: selection.endTick, count: selection.noteIds.length })
    : translate("noSelection");
  byId("add-start-tick").value = String(song.notes.reduce((end, item) => Math.max(end, item.startTick + item.durationTicks), 0));
  renderNotes(song, state);
  renderSyllables(song, state);
  renderEditorControls();
  renderGeneration(state);
  ideasView?.render({ visible: state.view.mode === "ideas" });
  renderHarmonyInspector(song, state, commands.getHarmonyState(), translate);
  progressionView?.render();
  renderPanelDisclosures(song, state);
  rollView.render(song, state, null, songEndTick);
  expressionView?.render(song, state, rollView.getGeometry());
  renderExpressionControls(state);
  renderScoreControls(song, state);
  scoreView.render(song, state);
  renderGuitar(state);
  studioView?.refreshGuitarZoneHeight?.();
  renderDrums(song, state);
  renderInstrumentMixControls(state.mix);
  studioView?.render(song, state);
  syncHarmonyToolsVisibility();

  for (const [key, value] of pendingFields) {
    const target = copyFocusableElement(key);
    if (target && target.form?.dataset.submitting !== "true") {
      target.value = value;
      if (!["set-chord-draw", "set-chord-snap"].includes(target.dataset.action)) target.form.dataset.pending = "true";
    }
  }

  if (focusKey) {
    const target = copyFocusableElement(focusKey);
    const targetHidden = target?.hidden || target?.closest("[hidden], details:not([open])");
    if (target && !target.disabled && !targetHidden) {
      target.focus();
      if (selectionStart !== null && typeof target.setSelectionRange === "function") {
        try { target.setSelectionRange(selectionStart, selectionEnd); } catch {}
      }
    } else {
      const fallback = copyFocusableElement(focusFallback);
      if (fallback && !fallback.disabled) fallback.focus();
      else if (focusKey.startsWith("delete-")) copyFocusableElement("add-pitch")?.focus();
    }
  }
  renderPlayback();
  expressionView?.syncFromPeer();
}

function hasMeaningfulEdits(song) {
  let id = 0;
  const blank = createBlankSong(() => `blank-${++id}`, song.title);
  const current = { ...song };
  const empty = { ...blank };
  delete current.id;
  delete empty.id;
  return JSON.stringify(current) !== JSON.stringify(empty);
}

function shouldConfirmReplacement() {
  return hasMeaningfulEdits(commands.getSong())
    || [...document.forms].some((form) => form.dataset.pending === "true");
}

let confirmPromise = null;

function confirmInApp(titleKey = "confirmNewSongTitle", messageKey = "confirmNewSongMessage", buttonKey = "confirmNewSongButton", values = {}) {
  const dialog = byId("confirm-dialog");
  if (!dialog) return Promise.resolve(false);
  if (confirmPromise) return confirmPromise;

  byId("confirm-dialog-title").textContent = translate(titleKey, values);
  byId("confirm-dialog-message").textContent = translate(messageKey, values);
  byId("confirm-dialog-confirm").textContent = translate(buttonKey, values);
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialog.returnValue = "cancel";
  confirmPromise = new Promise((resolve) => {
    const finish = () => {
      const accepted = dialog.returnValue === "confirm";
      confirmPromise = null;
      queueMicrotask(() => {
        if (returnFocus?.isConnected) returnFocus.focus();
      });
      resolve(accepted);
    };
    dialog.addEventListener("close", finish, { once: true });
    if (dialog.open) dialog.close("cancel");
    dialog.showModal();
    byId("confirm-dialog-cancel")?.focus();
  });
  return confirmPromise;
}

function clearShareLocation() {
  try {
    const url = new URL(globalThis.location.href);
    url.searchParams.delete("m");
    clearSongText(url.searchParams);
    url.hash = "";
    globalThis.history?.replaceState?.(null, "", url.toString());
  } catch {}
}

function leaveShareSession() {
  if (!shareSession) return;
  shareSession = false;
  clearShareLocation();
}

function openShareDialog(url) {
  const dialog = byId("share-dialog");
  const input = byId("share-link");
  if (!dialog || !input) return false;
  input.value = url;
  if (!dialog.open) dialog.showModal();
  input.focus();
  input.select();
  return true;
}

function closeProjectMenu() {
  const menu = byId("project-menu");
  if (!menu) return;
  const restoreFocus = menu.contains(document.activeElement);
  menu.open = false;
  if (restoreFocus) menu.querySelector("summary")?.focus({ preventScroll: true });
}

let helpReturnFocus = null;
function openHelpDialog(trigger) {
  const dialog = byId("context-help-dialog");
  const menu = byId("project-menu");
  const menuSummary = menu?.querySelector("summary");
  const openedFromMenu = Boolean(menu?.contains(trigger));
  if (menu?.open) closeProjectMenu();
  helpReturnFocus = openedFromMenu ? menuSummary : trigger;
  if (dialog && !dialog.open) dialog.showModal();
}

function closeHelpDialog() {
  const dialog = byId("context-help-dialog");
  if (dialog?.open) dialog.close();
}

byId("context-help-dialog")?.addEventListener("close", () => {
  const target = helpReturnFocus;
  helpReturnFocus = null;
  if (target?.isConnected) target.focus({ preventScroll: true });
});
byId("context-help-dialog")?.addEventListener("click", (event) => {
  if (event.target === event.currentTarget) closeHelpDialog();
});

function openProjectDialog(id) {
  const dialog = byId(id);
  closeProjectMenu();
  if (dialog && !dialog.open) dialog.showModal();
  return dialog;
}

function openExamplesDialog() {
  const dialog = openProjectDialog("examples-dialog");
  if (!dialog) return false;
  const list = byId("examples-list");
  list.replaceChildren();
  for (const example of commands.listExamples()) {
    const item = document.createElement("li");
    const copy = document.createElement("div");
    const title = document.createElement("h3");
    const description = document.createElement("p");
    const button = document.createElement("button");
    title.textContent = translate(example.titleKey);
    description.textContent = translate(example.descriptionKey);
    button.type = "button";
    button.dataset.action = "load-example";
    button.dataset.exampleId = example.id;
    button.textContent = translate("exampleOpenButton");
    copy.append(title, description);
    item.append(copy, button);
    list.append(item);
  }
  byId("examples-status").textContent = "";
  return true;
}

function showSaveBrowserDialog() {
  const dialog = openProjectDialog("save-browser-dialog");
  if (!dialog) return false;
  byId("browser-song-title").value = commands.getSong().title;
  byId("save-browser-status").textContent = "";
  byId("browser-song-title").focus();
  byId("browser-song-title").select();
  return true;
}

function formatLibraryDate(value) {
  try {
    return new Intl.DateTimeFormat(language === "id" ? "id-ID" : "en-US", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function browserFailureKey(result) {
  const status = result?.status ?? "error";
  return ({
    unavailable: "browserLibraryUnavailable",
    blocked: "browserLibraryBlocked",
    quota: "browserLibraryQuota",
    corrupt: "browserLibraryCorrupt",
    "not-found": "browserLibraryNotFound",
    "invalid-title": "browserLibraryInvalidTitle",
    "invalid-song": "browserLibraryInvalidSong",
    "already-exists": "browserLibraryCopyCollision"
  })[status] ?? "browserLibraryError";
}

function renderBrowserLibrarySongs(result) {
  const list = byId("browser-library-list");
  list.replaceChildren();
  for (const song of [...(result.songs ?? []), ...(result.corruptSongs ?? [])]) {
    const item = document.createElement("li");
    const copy = document.createElement("div");
    const title = document.createElement("h3");
    const updated = document.createElement("p");
    const actions = document.createElement("div");
    const open = document.createElement("button");
    const remove = document.createElement("button");
    const displayTitle = song.corrupt ? song.title ?? translate("browserCorruptSongTitle") : song.title;
    title.textContent = displayTitle;
    updated.textContent = song.updatedAt
      ? translate("browserUpdatedLabel", { date: formatLibraryDate(song.updatedAt) })
      : translate("browserCorruptSongDate");
    open.type = remove.type = "button";
    open.dataset.action = "open-browser-song";
    remove.dataset.action = "delete-browser-song";
    open.dataset.songId = remove.dataset.songId = song.id;
    open.dataset.songTitle = remove.dataset.songTitle = displayTitle;
    open.textContent = translate("browserOpenButton");
    open.disabled = Boolean(song.corrupt);
    remove.textContent = translate("browserDeleteButton");
    remove.className = "secondary";
    copy.append(title, updated);
    actions.append(open, remove);
    item.append(copy, actions);
    list.append(item);
  }
  const status = byId("browser-library-status");
  if (result.status === "corrupt") status.textContent = translate("browserLibraryCorrupt");
  else if (!result.ok) status.textContent = translate(browserFailureKey(result));
  else if (!(result.songs?.length)) status.textContent = translate("browserLibraryEmpty");
  else status.textContent = "";
}

async function openBrowserLibraryDialog() {
  const dialog = openProjectDialog("browser-library-dialog");
  if (!dialog) return false;
  const status = byId("browser-library-status");
  status.textContent = translate("loadingLabel");
  byId("browser-library-list").replaceChildren();
  const result = await commands.listBrowserSongs();
  if (result.ok || result.status === "corrupt") renderBrowserLibrarySongs(result);
  else {
    status.textContent = translate(browserFailureKey(result));
    announce(browserFailureKey(result), "error");
  }
  return result;
}

async function copyText(value) {
  const clipboard = globalThis.navigator?.clipboard;
  if (!clipboard?.writeText) return false;
  try {
    await clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

async function shareCurrentSong() {
  const url = await createShareUrl(commands.getSong(), globalThis.location?.href);
  openShareDialog(url);
  announce("shareReady");
  return url;
}

function saveProjectFile() {
  const filename = saveSerializedProjectFile(commands.getSong());
  announce("projectFileSaved");
  return filename;
}

let projectFileLoading = false;

async function loadProjectFile(file) {
  if (!(file instanceof File) || projectFileLoading) return false;
  projectFileLoading = true;
  try {
    const song = deserializeProject(await file.text());
    if (confirmPromise || !(await confirmInApp("confirmOpenFileTitle", "confirmOpenFileMessage", "openFileButton", { title: song.title }))) return false;
    clearPendingForms();
    leaveShareSession();
    commands.loadSong(song);
    announce("projectFileLoaded");
    return true;
  } finally {
    projectFileLoading = false;
  }
}

async function requestNewSong() {
  closeProjectMenu();
  if (shouldConfirmReplacement() && !(await confirmInApp())) return false;
  clearPendingForms();
  leaveShareSession();
  return run(() => commands.newSong(translate("newSongDefaultTitle")), "newSongStarted");
}

async function requestLoadExample(id) {
  const example = commands.listExamples().find((item) => item.id === id);
  if (!example) {
    announce("examplesLoadFailed", "error");
    return false;
  }
  byId("examples-dialog").close();
  const title = translate(example.titleKey);
  if (shouldConfirmReplacement() && !(await confirmInApp("confirmExampleTitle", "confirmExampleMessage", "confirmExampleButton", { title }))) return false;
  clearPendingForms();
  leaveShareSession();
  const loaded = run(() => commands.loadExample(id));
  if (loaded) {
    const song = commands.getSong();
    commands.setViewMode(song.notes.length === 0 && song.tracks.some(track => track.kind === 'percussion' && track.events.length) ? 'drums' : 'piano-roll');
    studioView?.openPanel(null);
    announce("exampleOpened", "success", { title });
  }
  return loaded;
}

async function saveBrowserSongFromDialog(title) {
  const form = byId("save-browser-form");
  form.dataset.submitting = "true";
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await commands.saveBrowserSongCopy(title);
    if (!result.ok) {
      const key = browserFailureKey(result);
      byId("save-browser-status").textContent = translate(key);
      announce(key, "error");
      return result;
    }
    form.dataset.pending = "false";
    byId("save-browser-dialog").close();
    announce("browserLibraryCopySaved");
    return result;
  } finally {
    form.dataset.submitting = "false";
    button.disabled = false;
  }
}

async function saveCurrentSongToBrowser() {
  const wasShared = shareSession;
  const result = await commands.saveBrowserSong(commands.getSong().title);
  if (!result.ok) {
    announce(browserFailureKey(result), "error");
    return result;
  }
  let recoverySaved = true;
  if (wasShared) {
    leaveShareSession();
    render();
    const scheduled = persistence.schedule(commands.getSong());
    recoverySaved = scheduled && persistence.flush();
  }
  announce(recoverySaved ? "browserLibrarySaved" : "draftSaveFailed", recoverySaved ? "success" : "error");
  return result;
}

async function requestOpenBrowserSong(id, title) {
  byId("browser-library-dialog").close();
  if (!(await confirmInApp("confirmOpenBrowserTitle", "confirmOpenBrowserMessage", "confirmOpenBrowserButton", { title }))) return false;
  const result = await commands.openBrowserSong(id);
  if (!result.ok) {
    const key = browserFailureKey(result);
    announce(key, "error");
    await openBrowserLibraryDialog();
    return result;
  }
  clearPendingForms();
  leaveShareSession();
  render();
  const scheduled = persistence.schedule(commands.getSong());
  const savedDraft = scheduled && persistence.flush();
  if (!savedDraft) announce("draftSaveFailed", "error");
  byId("browser-library-dialog").close();
  announce("browserLibraryOpened");
  return result;
}

async function requestDeleteBrowserSong(id, title) {
  if (!(await confirmInApp("confirmDeleteBrowserTitle", "confirmDeleteBrowserMessage", "confirmDeleteBrowserButton", { title }))) return false;
  const result = await commands.deleteBrowserSong(id);
  if (!result.ok) {
    const key = browserFailureKey(result);
    byId("browser-library-status").textContent = translate(key);
    announce(key, "error");
    return result;
  }
  const listing = await commands.listBrowserSongs();
  if (listing.ok || listing.status === "corrupt") {
    renderBrowserLibrarySongs(listing);
    announce("browserLibraryDeleted");
  } else {
    const key = browserFailureKey(listing);
    byId("browser-library-status").textContent = translate(key);
    announce(key, "error");
  }
  return result;
}

function clearPendingForms() {
  const chordForm = byId("harmony-chord-form");
  if (chordForm) { delete chordForm.dataset.chordId; chordForm.reset(); }
  const harmonyRange = byId("harmony-range-form");
  harmonyRange?.reset();
  if (byId("harmony-editor")) byId("harmony-editor").open = false;
  for (const form of document.forms) {
    form.dataset.pending = "false";
    form.dataset.submitting = "false";
  }
  const generationForm = byId("generation-form");
  if (generationForm) {
    delete generationForm.dataset.manualGap;
    generationForm.dataset.gapReady = "false";
    generationForm.dataset.gapHint = "generationGapChooseAnchors";
    byId("generation-left-anchor").value = "";
    byId("generation-right-anchor").value = "";
  }
}

const persistence = createDraftPersistence({
  onStatus(status) {
    if (status === "saved") announce("draftSaved");
    else if (status === "save-failed") announce("draftSaveFailed", "error");
  }
});
const draft = persistence.load();
let sharedSong = null;
let songTextError = "";
try {
  sharedSong = await decodeShareLocation(globalThis.location);
  if (sharedSong) {
    shareSession = true;
    shareLoadStatus = "loaded";
  }
} catch (error) {
  shareLoadStatus = error?.code ?? "invalid";
  if (shareLoadStatus === "invalid-song-text") songTextError = error.message;
}

// I3: papan ide bertahan di localStorage dan bukan bagian dari Song.
const ideaBoard = createIdeaBoard({ storage: safeStorage(), idFactory: () => createId() });
const browserLibrary = createBrowserLibrary();
// P0: probe perf hanya hidup kalau halaman diminta (?perf=1). Caller diambil
// lewat closure karena player dan commands baru ada setelah baris ini.
const perfProbe = perfEnabled()
  ? createPerfProbe({ player: () => audioPlayer, commands: () => commands })
  : null;
perfProbe?.start();
commands = createCommands(sharedSong ?? draft.song ?? createBlankSong(), {
  onChange(change) {
    render();
    if (change?.kind === "song" && !shareSession) persistence.schedule(commands.getSong());
  },
  onEditorChange() {
    renderEditorControls();
    renderHarmonyInspector(commands.getSong(), commands.getState(), commands.getHarmonyState(), translate);
    progressionView?.render();
    studioView?.render(commands.getSong(), commands.getState());
    if (rollView) {
      const state = commands.getState();
      const song = commands.getSong();
      rollView.render(song, state, null, canonicalSongEndTick(song));
      expressionView?.render(commands.getSong(), state, rollView.getGeometry());
      scoreView?.updateSelection(state.selectedNoteIds ?? []);
      guitarTabView?.updateSelection(state.selectedNoteIds ?? []);
      const normalized = normalizeRuntimeState(state);
      if (uiPreferences.guitarLayout === "fretboard") renderGuitar(normalized);
      else renderGuitarStatus(normalized);
      renderScoreControls(commands.getSong(), normalized);
      renderExpressionControls(normalized);
      renderDrums(commands.getSong(), normalized);
    }
  },
  onPlaybackChange: renderPlayback,
  // P3: tick audio hanya menandai render; kerja DOM waited on frame berikutnya
  // supaya setInterval audio tidak pernah menyentuh DOM.
  onPlaybackTick: schedulePlaybackRender,
  onPlaybackEvent(event, error) {
    if (event === "ended") announce("playbackStoppedMessage");
    else if (event === "interrupted") announce("playbackPaused");
    else if (event === "error") reportError(error);
  },
  onNotificationError: reportNotificationError,
  audioPlayerFactory: (callbacks) => {
    audioPlayer = createAudioPlayer(callbacks);
    return audioPlayer;
  },
  perf: perfProbe ? { tick: (ms) => perfProbe.recordTick(ms) } : null,
  browserLibrary,
  ideaBoard
});
if (perfProbe) setCloneProbe((ms) => perfProbe.recordClone(ms));

rollView = createPianoRollView(byId("piano-roll"), commands, {
  translate,
  getChordDrawDefaults: readChordDrawDefaults,
  onChordContextMenu: showChordContextMenu,
  onHarmonyPreviewRender: (svg, geometry) => progressionView?.renderTimeline(svg, geometry),
  onAuditionNote(input) {
    return commands.auditionNote(input.pitch, input.durationTicks);
  },
  onAddNote(input) {
    try {
      const note = commands.addNote(input, { actor: "user" });
      commands.selectNotes([note.id]);
      announce("noteAddedFromRoll");
    } catch (error) { reportError(error); }
  },
  onAddNotes(inputs) {
    try {
      const notes = commands.addNotes(inputs, { actor: "user" });
      commands.selectNotes(notes.map((note) => note.id));
      announce("phraseAddedFromRoll", "success", { count: notes.length });
    } catch (error) { reportError(error); }
  },
  onContextMenu: showNoteContextMenu,
  onError: reportError
});

expressionView = createExpressionLaneView(
  byId("expression-lane"),
  byId("expression-scroll"),
  byId("piano-roll-scroll"),
  {
    onSelectNote(noteId, additive) {
      const selected = commands.getSelectedNoteIds();
      const next = additive
        ? selected.includes(noteId) ? selected.filter((id) => id !== noteId) : [...selected, noteId]
        : [noteId];
      run(() => commands.selectNotes(next));
    },
    onChange(noteIds, mode, value) {
      const updated = run(() => setExpressionForNotes(noteIds, mode, value));
      if (updated?.length) announce("expressionUpdated");
    },
    onEditBend(noteId) {
      openBendEditor(noteId);
    },
    onInteractionChange(active) {
      pointerInteractionActive = active;
    }
  }
);

scoreView = createScoreView(byId("score"), byId("score-status"), byId("score-fallback"), byId("score-scroll"), translate, {
  onSelectNote(noteId, additive) {
    const selected = commands.getSelectedNoteIds();
    const next = additive
      ? selected.includes(noteId) ? selected.filter((id) => id !== noteId) : [...selected, noteId]
      : [noteId];
    run(() => commands.selectNotes(next));
  },
  onSelectNotes(noteIds, additive) {
    const next = additive
      ? [...new Set([...commands.getSelectedNoteIds(), ...noteIds])]
      : noteIds;
    run(() => next.length ? commands.selectNotes(next) : commands.clearSelection());
  },
  onTransposeNotes(noteIds, delta) {
    if (!Number.isInteger(delta) || !noteIds.length) return;
    const noteById = new Map(commands.getSong().notes.map((note) => [note.id, note]));
    const updates = noteIds.map((noteId) => ({
      noteId,
      patch: { pitch: noteById.get(noteId).pitch + delta }
    }));
    const notes = run(() => commands.updateNotes(updates, { actor: "user" }));
    if (notes?.length) announce("noteSaved");
  },
  onNudgeNotes(noteIds, direction) {
    if (!noteIds.length || (direction !== -1 && direction !== 1)) return;
    const state = commands.getState();
    const step = SNAP_TICKS[state.editor.snap];
    const noteById = new Map(commands.getSong().notes.map((note) => [note.id, note]));
    const notes = noteIds.map((noteId) => noteById.get(noteId));
    const minimumStart = Math.min(...notes.map((note) => note.startTick));
    const delta = direction < 0 ? Math.max(-step, -minimumStart) : step;
    if (!delta) return;
    const updated = run(() => commands.updateNotes(notes.map((note) => ({
      noteId: note.id,
      patch: { startTick: note.startTick + delta }
    })), { actor: "user" }));
    if (updated?.length) announce("noteSaved");
  },
  onDeleteNotes(noteIds) {
    if (!noteIds.length) return;
    const deleted = run(() => commands.deleteNotes(noteIds, { actor: "user" }));
    if (deleted?.length) announce("noteDeleted");
  },
  onContextMenu: showNoteContextMenu
});

guitarView = createGuitarView(byId("guitar"));
guitarTabView = createGuitarTabView(byId("guitar-tab"), byId("guitar-tab-scroll"), {
  onSelectNote(noteId, additive) {
    const selected = commands.getSelectedNoteIds();
    const next = additive
      ? selected.includes(noteId) ? selected.filter((id) => id !== noteId) : [...selected, noteId]
      : [noteId];
    run(() => commands.selectNotes(next));
  }
});
drumGridView = createDrumGridView(byId("drum-grid"), {
  translate,
  onSetTool: tool => run(() => commands.setTool(tool)),
  getZoom:() => commands.getState().editor.zoom,
  onSetZoom:value => run(() => commands.setZoom(value)),
  onOpenExpression:() => studioView?.openPanel('drum-expression'),
  onAddHit(input) {
    return run(() => commands.addPercussionHit(input), "drumsHitAdded");
  },
  onSelectHits(hitIds) {
    const form = byId("percussion-expression-form");
    if (form) form.dataset.pending = "false";
    run(() => commands.selectPercussionHits(hitIds));
  },
  onSeek(tick) {
    run(() => commands.seek(tick));
  },
  onSetPlaybackRange(startTick, endTick) {
    run(() => commands.setLoop(startTick, endTick), "loopUpdated");
  }
});
bendEditor = createBendCurveEditor({
  root: byId("bend-editor-details"),
  rangeSelect: byId("bend-range"),
  preview: byId("bend-curve-preview"),
  list: byId("bend-point-list"),
  stateLabel: byId("bend-curve-state"),
  translate,
  onApply(noteId, pitchBend) {
    const updated = run(() => commands.updateNote(noteId, { pitchBend }, { actor: "user" }));
    if (updated) announce(pitchBend ? "bendUpdated" : "bendCleared");
  }
});
const guitarStatus = byId("guitar-status");
const guitarLegend = byId("guitar-legend");
const guitarPlayhead = byId("guitar-playhead");

function renderGuitarStatus(state, fretboardResult = null) {
  const layout = uiPreferences.guitarLayout === "fretboard" ? "fretboard" : "tab";
  const { numerator, denominator } = state.song.timeSignature;
  const beatTicks = PPQ * 4 / denominator;
  const barTicks = beatTicks * numerator;
  const playheadTick = state.playback.currentTick;
  const position = translate("guitarPlayheadPosition", {
    bar: Math.floor(playheadTick / barTicks) + 1,
    beat: Math.floor((playheadTick % barTicks) / beatTicks) + 1
  });

  if (layout === "tab") {
    guitarStatus.textContent = translate("guitarTabReady", { count: state.song.notes.length });
    guitarLegend.textContent = translate("guitarTuning");
    guitarPlayhead.textContent = state.playback.status === "playing" ? position : "";
    return;
  }

  const result = fretboardResult ?? guitarView.render(state);
  const { note, positions, primaryPosition, sounding } = result;
  const pitch = note ? midiToPitch(note.pitch) : null;
  const primaryLabel = primaryPosition ? translate("guitarPosition", primaryPosition) : null;
  if (!note) {
    guitarStatus.textContent = "";
    guitarLegend.textContent = translate("guitarTuning");
    guitarPlayhead.textContent = "";
    return;
  }
  guitarStatus.textContent = positions.length === 0
    ? translate("guitarUnplayable", { pitch })
    : translate("guitarRecommended", {
        pitch,
        primary: primaryLabel,
        count: Math.max(0, positions.length - 1),
        alternatives: positions
          .filter((candidate) => !primaryPosition
            || candidate.string !== primaryPosition.string
            || candidate.fret !== primaryPosition.fret)
          .map((candidate) => translate("guitarPosition", candidate))
          .join(", ")
      });
  guitarLegend.textContent = translate("guitarTuning");
  guitarPlayhead.textContent = sounding && primaryLabel
    ? translate("guitarSoundingAt", { position, fingering: primaryLabel })
    : "";
}

function renderGuitar(state) {
  const layout = uiPreferences.guitarLayout === "fretboard" ? "fretboard" : "tab";
  const section = byId("guitar-section");
  if (section) section.dataset.guitarLayout = layout;
  for (const button of document.querySelectorAll('[data-action="set-guitar-layout"]')) {
    button.setAttribute("aria-pressed", String(button.dataset.guitarLayout === layout));
  }

  const tabScroll = byId("guitar-tab-scroll");
  const fretboardScroll = byId("guitar-scroll");
  if (tabScroll) tabScroll.hidden = layout !== "tab";
  if (fretboardScroll) fretboardScroll.hidden = layout !== "fretboard";

  if (layout === "tab") {
    guitarTabView?.render(state.song, state);
    renderGuitarStatus(state);
    return;
  }

  const result = guitarView.render(state);
  renderGuitarStatus(state, result);
}

function formatPercussionPan(percent) {
  const value = Math.round(Number(percent) || 0);
  if (value === 0) return translate("percussionPanCenter");
  return translate(value < 0 ? "percussionPanLeft" : "percussionPanRight", { value: Math.abs(value) });
}

function renderPercussionRangeValues() {
  const velocity = byId("percussion-velocity");
  const pan = byId("percussion-pan");
  const velocityValue = byId("percussion-velocity-value");
  const panValue = byId("percussion-pan-value");
  if (velocity && velocityValue) velocityValue.textContent = String(velocity.value);
  if (pan && panValue) panValue.textContent = formatPercussionPan(pan.value);
}

function renderPercussionExpression(song) {
  const form = byId("percussion-expression-form");
  if (!form) return;
  const selectedIds = commands.getSelectedPercussionHitIds();
  const multiSelection = byId("percussion-multi-selection");
  if (multiSelection) {
    multiSelection.hidden = selectedIds.length <= 1;
    if (selectedIds.length > 1) {
      byId("percussion-multi-selection-summary").textContent = translate("percussionMultiSelectionSummary", { count: selectedIds.length });
    }
  }
  const selection = selectedIds.length === 1
    ? song.tracks.flatMap((track) => track.kind === "percussion"
      ? track.events.map((hit) => ({ trackId: track.id, hitId: hit.id }))
      : []).find((item) => item.hitId === selectedIds[0])
    : null;
  const expression = resolvePercussionExpression(song, selection);
  form.hidden = !expression;
  if (!expression) {
    form.dataset.trackId = "";
    form.dataset.hitId = "";
    return;
  }

  form.dataset.trackId = expression.trackId;
  form.dataset.hitId = expression.hitId;
  byId("percussion-expression-summary").textContent = translate("studioHitPosition", {
    piece: expression.pieceName,
    ...musicalPosition(song, expression.startTick),
    velocity: expression.velocity
  });
  byId("percussion-choke-value").textContent = expression.chokeGroup
    ? translate("percussionChokeGroup", { group: expression.chokeGroup })
    : translate("percussionChokeNone");
  byId("percussion-start-tick").value = String(expression.startTick);
  byId("percussion-velocity").value = String(expression.velocity);
  byId("percussion-pan").value = String(Math.round(expression.pan * 100));
  byId("percussion-tuning").value = String(expression.tuning);
  renderPercussionRangeValues();

  const articulation = byId("percussion-articulation");
  let option = [...articulation.options].find((candidate) => candidate.value === expression.articulation);
  if (!option) {
    option = document.createElement("option");
    option.value = expression.articulation;
    option.textContent = expression.articulation;
    option.dataset.transientArticulation = "true";
    articulation.append(option);
  }
  for (const candidate of [...articulation.options]) {
    if (candidate.dataset.transientArticulation === "true" && candidate !== option) candidate.remove();
  }
  articulation.value = expression.articulation;
}

function renderDrums(song, state) {
  if (state.view.mode !== "drums" || !drumGridView) return;
  const projection = drumGridView.render(song, state, canonicalSongEndTick(song));
  renderPercussionExpression(song);
  const hitCount = projection.track?.events.length ?? 0;
  const selectedCount = state.selectedPercussionHitIds.length;
  byId("drums-selection-count").textContent = translate(
    selectedCount ? "drumsHitSelectionCount" : "drumsNoSelection",
    selectedCount ? { count: selectedCount } : {}
  );
  byId("drums-duplicate-selection").disabled = selectedCount === 0;
  byId("drums-delete-selection").disabled = selectedCount === 0;
  byId("drums-clear-selection").disabled = selectedCount === 0;
  byId("drums-snap-select").value = projection.snap;
  byId("drums-status").textContent = translate(
    hitCount ? "drumsStatusReady" : "drumsStatusEmpty",
    hitCount ? { count: hitCount, snap: projection.snap } : { snap: projection.snap }
  );
}

function renderInstrumentMixControls(mix) {
  for (const button of document.querySelectorAll("[data-channel-id][data-mix-flag]")) {
    const channel = mix?.channels?.[button.dataset.channelId];
    const active = channel?.[button.dataset.mixFlag] === true;
    button.disabled = !channel;
    button.dataset.active = String(active);
    button.setAttribute("aria-pressed", String(active));
  }
  for (const slider of document.querySelectorAll("[data-channel-volume]")) {
    const channel = mix?.channels?.[slider.dataset.channelId];
    slider.disabled = !channel;
    slider.value = String(Math.round((channel?.volume ?? 1) * 100));
    updateVolumeLabel(slider);
  }
}

function updateVolumeLabel(slider) {
  const piece = slider.dataset.channelId === "melody" ? translate("melodyInstrumentLabel")
    : slider.dataset.channelId === "harmony" ? translate("sketchHarmony")
    : slider.dataset.channelId === "bass" ? translate("sketchBass") : slider.dataset.volumePiece;
  const label = translate("mixVolumeAria", { piece, percent: slider.value });
  slider.title = label;
  slider.setAttribute("aria-label", label);
  slider.setAttribute("aria-valuetext", `${slider.value}%`);
  if (slider.nextElementSibling?.hasAttribute('data-studio-volume')) slider.nextElementSibling.textContent = `${slider.value}%`;
}

document.addEventListener("input", (event) => {
  if (event.target instanceof Element && event.target.matches("[data-channel-volume]")) updateVolumeLabel(event.target);
  if (event.target instanceof HTMLInputElement && event.target.dataset.action === "set-selected-velocity") {
    const output = event.target.nextElementSibling;
    if (output) { output.value = event.target.value; output.textContent = event.target.value; }
    event.target.setAttribute("aria-valuetext", translate("studioNoteVelocityValue", { value: event.target.value }));
  }
});
document.addEventListener("change", (event) => {
  if (event.target instanceof Element && event.target.dataset.action === "set-chord-draw") renderChordDrawControl(commands.getSong());
  if (event.target instanceof Element && event.target.dataset.action === "set-chord-snap") run(() => commands.setChordSnap(event.target.value));
  if (event.target instanceof Element && event.target.dataset.action === "set-harmony-style") {
    run(() => commands.setHarmonyStyle(event.target.value));
  } else if (event.target instanceof Element && event.target.dataset.action === "set-bass-style") {
    run(() => commands.setBassStyle(event.target.value));
  }
  if (event.target instanceof Element && event.target.matches("[data-channel-volume]")) {
    run(() => commands.setInstrumentVolume(event.target.dataset.channelId, Number(event.target.value) / 100));
  }
});

const publicCommands = Object.freeze({
  getSong: commands.getSong,
  getSelection: commands.getSelection,
  getSelectedNoteIds: commands.getSelectedNoteIds,
  getSelectedPercussionHitIds: commands.getSelectedPercussionHitIds,
  getMixState: commands.getMixState,
  setInstrumentMute: commands.setInstrumentMute,
  setInstrumentSolo: commands.setInstrumentSolo,
  setInstrumentVolume: commands.setInstrumentVolume,
  selectChord: commands.selectChord,
  clearChordSelection: commands.clearChordSelection,
  setHarmonyRange: commands.setHarmonyRange,
  setChordSnap: commands.setChordSnap,
  setHarmonyStyle: commands.setHarmonyStyle,
  setBassStyle: commands.setBassStyle,
  addNote: (input) => commands.addNote(input, { actor: "user" }),
  updateNote: (noteId, patch) => commands.updateNote(noteId, patch, { actor: "user" }),
  updateNotes: (updates) => commands.updateNotes(updates, { actor: "user" }),
  deleteNote: (noteId) => commands.deleteNote(noteId, { actor: "user" }),
  commitTake: (input) => commands.commitTake(input),
  ideaDevelop: (input) => commands.ideaDevelop(input),
  developTake: (input) => commands.developTake(input),
  listIdeas: () => commands.listIdeas(),
  saveIdea: (input) => commands.saveIdea(input),
  renameIdea: (ideaId, title) => commands.renameIdea(ideaId, title),
  deleteIdea: (ideaId) => commands.deleteIdea(ideaId),
  addPercussionHit: commands.addPercussionHit,
  updatePercussionHit: commands.updatePercussionHit,
  deletePercussionHit: commands.deletePercussionHit,
  selectPercussionHits: commands.selectPercussionHits,
  clearPercussionSelection: commands.clearPercussionSelection,
  deletePercussionHits: commands.deletePercussionHits,
  duplicatePercussionHits: commands.duplicatePercussionHits,
  setLyrics: commands.setLyrics,
  addLyricSyllable: commands.addLyricSyllable,
  updateLyricSyllable: commands.updateLyricSyllable,
  deleteLyricSyllable: commands.deleteLyricSyllable,
  splitLyricSyllable: commands.splitLyricSyllable,
  mergeLyricSyllables: commands.mergeLyricSyllables,
  moveLyricSyllable: commands.moveLyricSyllable,
  assignSyllableNotes: commands.assignSyllableNotes,
  setAnchor: (noteId, value) => commands.setAnchor(noteId, value, { actor: "user" }),
  setLocked: (noteId, value) => commands.setLocked(noteId, value, { actor: "user" }),
  selectRange: commands.selectRange,
  selectNotes: commands.selectNotes,
  clearSelection: commands.clearSelection,
  copySelection: commands.copySelection,
  pasteNotes: commands.pasteNotes,
  setSnap: commands.setSnap,
  setTool: commands.setTool,
  setZoom: commands.setZoom,
  setViewMode: commands.setViewMode,
  setFollowMode: commands.setFollowMode,
  undo: commands.undo,
  redo: commands.redo,
  canUndo: commands.canUndo,
  canRedo: commands.canRedo,
  newSong: (title = translate("newSongDefaultTitle")) => {
    clearPendingForms();
    leaveShareSession();
    return commands.newSong(title);
  },
  newIdea: (title) => {
    clearPendingForms();
    leaveShareSession();
    return commands.newIdea(title);
  },
  listExamples: commands.listExamples,
  loadExample: (id) => {
    clearPendingForms();
    leaveShareSession();
    return commands.loadExample(id);
  },
  setSongTitle: commands.setSongTitle,
  listBrowserSongs: commands.listBrowserSongs,
  saveBrowserSong: async (title) => {
    const result = await commands.saveBrowserSong(title);
    if (result.ok && shareSession) {
      leaveShareSession();
      render();
      const scheduled = persistence.schedule(commands.getSong());
      result.recoveryDraftSaved = scheduled && persistence.flush();
    }
    return result;
  },
  saveBrowserSongCopy: commands.saveBrowserSongCopy,
  openBrowserSong: async (id) => {
    const result = await commands.openBrowserSong(id);
    if (result.ok) {
      clearPendingForms();
      leaveShareSession();
      render();
      const scheduled = persistence.schedule(commands.getSong());
      result.recoveryDraftSaved = scheduled && persistence.flush();
    }
    return result;
  },
  deleteBrowserSong: commands.deleteBrowserSong,
  loadSong: (input) => {
    const song = createSong(input);
    clearPendingForms();
    leaveShareSession();
    return commands.loadSong(song);
  },
  exportProject: () => serializeProject(commands.getSong()),
  importProject: (input) => {
    const song = deserializeProject(input);
    clearPendingForms();
    leaveShareSession();
    return commands.loadSong(song);
  },
  getShareUrl: () => createShareUrl(commands.getSong(), globalThis.location?.href),
  play: commands.play,
  pause: commands.pause,
  stop: commands.stop,
  seek: commands.seek,
  setTempo: commands.setTempo,
  setLoop: commands.setLoop,
  resetLoopRange: commands.resetLoopRange,
  setLoopEnabled: commands.setLoopEnabled,
  generateGap: commands.generateGap,
  getGenerationState: commands.getGenerationState,
  selectCandidate: commands.selectCandidate,
  auditionCandidate: commands.auditionCandidate,
  acceptCandidate: commands.acceptCandidate,
  lockAcceptedNotes: commands.lockAcceptedNotes,
  clearGeneration: commands.clearGeneration,
  generateHarmonyProgression: commands.generateHarmonyProgression,
  getHarmonyProgression: commands.getHarmonyProgression,
  chooseHarmonyProgressionChord: commands.chooseHarmonyProgressionChord,
  clearHarmonyProgression: commands.clearHarmonyProgression,
  applyHarmonyProgression: commands.applyHarmonyProgression,
  suggestHarmony: commands.suggestHarmony,
  getHarmonyState: commands.getHarmonyState,
  selectHarmonyCandidate: commands.selectHarmonyCandidate,
  acceptHarmonyCandidate: commands.acceptHarmonyCandidate,
  clearHarmonySuggestions: commands.clearHarmonySuggestions,
  addChord: commands.addChord,
  updateChord: commands.updateChord,
  deleteChord: commands.deleteChord,
  setChordLocked: commands.setChordLocked,
  regenerateGap: commands.regenerateGap
});
const publicSurface = Object.freeze({ getState: commands.getState, commands: publicCommands });
Object.defineProperty(window, "melodi", { value: publicSurface, enumerable: true, writable: false, configurable: false });

byId("project-file-input")?.addEventListener("change", (event) => {
  const input = event.target;
  const file = input.files?.[0] ?? null;
  if (!file) return;
  input.value = "";
  runAsync(() => loadProjectFile(file));
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.dataset.action) return;
  event.preventDefault();
  const data = new FormData(form);
  const action = form.dataset.action;
  form.dataset.submitting = "true";
  let result;
  if (action === "suggest-harmony") {
    form.dataset.pending = "false";
    result = run(() => {
      const startTick = Number(data.get("startTick")), endTick = Number(data.get("endTick"));
      commands.setHarmonyRange(startTick, endTick);
      return commands.suggestHarmony({ startTick, endTick });
    });
  } else if (action === "save-chord") {
    const chord = { rootPitchClass: Number(data.get("rootPitchClass")), quality: data.get("quality") };
    const range = harmonyContextRange(commands.getSong(), commands.getState());
    result = run(() => form.dataset.chordId ? commands.updateChord(form.dataset.chordId, chord) : commands.addChord({ ...chord, startTick: range.startTick, durationTicks: range.endTick - range.startTick }));
    if (result) { form.dataset.chordId = result.id; form.dataset.pending = "false"; commands.selectChord(result.id); }
  } else if (action === "add-note") {
    result = run(() => commands.addNote({
      pitch: pitchToMidi(data.get("pitch")),
      startTick: Number(data.get("startTick")),
      durationTicks: Number(data.get("durationTicks"))
    }), "noteAdded");
  } else if (action === "update-note") {
    result = run(() => commands.updateNote(form.dataset.noteId, {
      pitch: pitchToMidi(data.get(`pitch-${form.dataset.noteId}`)),
      startTick: Number(data.get(`start-${form.dataset.noteId}`)),
      durationTicks: Number(data.get(`duration-${form.dataset.noteId}`))
    }), "noteSaved");
  } else if (action === "update-percussion-hit") {
    const trackId = form.dataset.trackId;
    const hitId = form.dataset.hitId;
    result = run(() => commands.updatePercussionHit(trackId, hitId, percussionExpressionPatch({
      startTick: data.get("startTick"),
      velocity: data.get("velocity"),
      pan: data.get("pan"),
      tuning: data.get("tuning"),
      articulation: data.get("articulation")
    })), "percussionHitUpdated");
  } else if (action === "set-lyrics") {
    result = run(() => commands.setLyrics(data.get("rawText")), "lyricsSaved");
  } else if (action === "select-range") {
    result = run(() => commands.selectRange(Number(data.get("startTick")), Number(data.get("endTick"))), "rangeSelected");
  } else if (action === "add-syllable") {
    result = run(() => commands.addLyricSyllable(data.get("text") ?? ""), "syllableAdded");
    form.reset();
  } else if (action === "update-syllable") {
    result = run(() => commands.updateLyricSyllable(form.dataset.syllableId, data.get("text") ?? ""), "syllableUpdated");
  } else if (action === "split-syllable") {
    result = run(() => commands.splitLyricSyllable(form.dataset.syllableId, {
      leftText: data.get("leftText") ?? "",
      rightText: data.get("rightText") ?? "",
      noteSplitIndex: Number(data.get("noteSplitIndex"))
    }), "syllableSplit");
  } else if (action === "seek") {
    result = run(() => commands.seek(Number(data.get("tick"))), "seekUpdated");
  } else if (action === "set-tempo") {
    result = run(() => commands.setTempo(Number(data.get("tempo"))), "tempoUpdated");
  } else if (action === "set-loop") {
    result = run(() => commands.setLoop(Number(data.get("startTick")), Number(data.get("endTick"))), "loopUpdated");
  } else if (action === "generate-gap") {
    if (form.dataset.gapReady !== "true") {
      byId("generation-gap-status").textContent = translate("generationGapChooseAnchors");
      return;
    }
    const lyricCount = String(data.get("lyricSyllableCount") ?? "").trim();
    let transientAnchorNoteIds = [];
    try { transientAnchorNoteIds = JSON.parse(data.get("transientAnchorNoteIds") || "[]"); } catch {}
    result = run(() => commands.generateGap({
      startTick: Number(data.get("startTick")),
      endTick: Number(data.get("endTick")),
      seed: Number(data.get("seed")),
      styleProfile: data.get("styleProfile"),
      voiceRange: { minPitch: Number(data.get("minPitch")), maxPitch: Number(data.get("maxPitch")) },
      ...(data.get("leftAnchorNoteId") ? { leftAnchorNoteId: data.get("leftAnchorNoteId") } : {}),
      ...(data.get("rightAnchorNoteId") ? { rightAnchorNoteId: data.get("rightAnchorNoteId") } : {}),
      ...(Array.isArray(transientAnchorNoteIds) && transientAnchorNoteIds.length ? { transientAnchorNoteIds } : {}),
      ...(lyricCount === "" ? {} : { lyricSyllableCount: Number(lyricCount) })
    }));
    if (result) announce("generationReady", "success", { count: result.candidates.length });
  } else if (action === "save-browser-song") {
    const title = String(data.get("title") ?? "").trim();
    if (!title) {
      byId("save-browser-status").textContent = translate("browserLibraryInvalidTitle");
      form.dataset.submitting = "false";
      return;
    }
    void saveBrowserSongFromDialog(title);
    return;
  }
  if (result !== undefined) form.dataset.pending = "false";
  form.dataset.submitting = "false";
});

document.addEventListener("input", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && ["percussion-velocity", "percussion-pan"].includes(target.id)) {
    renderPercussionRangeValues();
  }
  if (target instanceof HTMLInputElement && ["checkbox", "radio"].includes(target.type)) return;
  if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) && target.form) {
    if (!["set-chord-draw", "set-chord-snap"].includes(target.dataset.action)) target.form.dataset.pending = "true";
    if (target.form.id === "generation-form" && ["generation-start", "generation-end"].includes(target.id)) {
      target.form.dataset.manualGap = "true";
      target.form.dataset.gapReady = "false";
      target.form.dataset.gapHint = "generationGapReapply";
      byId("generation-left-anchor").value = "";
      byId("generation-right-anchor").value = "";
      byId("generate-gap").disabled = true;
      byId("generation-gap-status").textContent = translate("generationGapReapply");
    }
  }
});

document.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
  if (target.dataset.action === "set-selected-velocity") {
    const volume = noteVolumeForVelocity(target.value);
    const updates = commands.getSelectedNoteIds().map(noteId => ({ noteId, patch: { volume } }));
    if (updates.length) run(() => commands.updateNotes(updates, { actor: "user" }));
    return;
  }
  if (target.dataset.action === "language-switch") {
    setLanguage(target.value);
    closeProjectMenu();
  } else if (target.dataset.action === "theme-switch") {
    setTheme(target.value);
    announce("themeChanged");
    closeProjectMenu();
  } else if (target.dataset.action === "set-tempo-direct") {
    run(() => commands.setTempo(Number(target.value)), "tempoUpdated");
    if (target.form) target.form.dataset.pending = "false";
  } else if (target.dataset.action === "set-anchor") {
    const form = byId("generation-form");
    form.dataset.pending = "true";
    form.dataset.gapReady = "false";
    form.dataset.gapHint = "generationGapReapply";
    byId("generation-left-anchor").value = "";
    byId("generation-right-anchor").value = "";
    run(() => commands.setAnchor(target.dataset.noteId, target.checked), "anchorChanged");
  } else if (target.dataset.action === "set-locked") {
    run(() => commands.setLocked(target.dataset.noteId, target.checked), "lockedChanged");
  } else if (target.dataset.action === "set-loop-enabled") {
    run(() => commands.setLoopEnabled(target.checked), target.checked ? "loopEnabled" : "loopDisabled");
  } else if (target.dataset.action === "set-snap") {
    run(() => commands.setSnap(target.value));
  } else if (target.dataset.action === "set-zoom") {
    run(() => commands.setZoom(Number(target.value)));
  } else if (target.dataset.action === "set-view-mode") {
    run(() => commands.setViewMode(target.value));
  } else if (target.dataset.action === "set-follow-mode") {
    run(() => commands.setFollowMode(target.checked));
  } else if (target.dataset.action === "toggle-note-selection") {
    const ids = commands.getSelectedNoteIds();
    const next = target.checked ? [...ids, target.dataset.noteId] : ids.filter((id) => id !== target.dataset.noteId);
    run(() => commands.selectNotes(next));
  } else if (target.dataset.action === "assign-syllable-note") {
    const syllable = commands.getSong().lyrics.syllables.find((item) => item.id === target.dataset.syllableId);
    if (!syllable) return;
    const noteIds = target.checked
      ? [...syllable.noteIds, target.dataset.noteId]
      : syllable.noteIds.filter((id) => id !== target.dataset.noteId);
    run(() => commands.assignSyllableNotes(target.dataset.syllableId, noteIds), "syllableNotesUpdated");
  }
});

document.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !event.isPrimary) return;
  const target = event.target instanceof Element ? event.target : null;
  const card = target?.closest('#generation-candidates [data-entity="melody-candidate"]');
  if (!card || target.closest("button, summary, input, select, textarea, a")) return;
  const list = card.closest("#generation-candidates");
  candidateScrub = {
    pointerId: event.pointerId,
    list,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
    visited: new Set([card.dataset.entityId]),
    candidateId: card.dataset.entityId
  };
  try { list.setPointerCapture(event.pointerId); } catch {}
  event.preventDefault();
  runAsync(() => commands.auditionCandidate(card.dataset.entityId));
});

document.addEventListener("pointermove", (event) => {
  if (!candidateScrub || candidateScrub.pointerId !== event.pointerId) return;
  if (Math.hypot(event.clientX - candidateScrub.startX, event.clientY - candidateScrub.startY) >= 5) candidateScrub.moved = true;
  const rect = candidateScrub.list.getBoundingClientRect();
  const edge = Math.min(36, rect.width * 0.16);
  if (event.clientX >= rect.right - edge) {
    const overshoot = Math.max(0, event.clientX - (rect.right - edge));
    candidateScrub.list.scrollLeft += Math.max(4, Math.min(28, Math.round(overshoot * 0.65)));
  } else if (event.clientX <= rect.left + edge) {
    const overshoot = Math.max(0, rect.left + edge - event.clientX);
    candidateScrub.list.scrollLeft -= Math.max(4, Math.min(28, Math.round(overshoot * 0.65)));
  }
  const probeX = Math.max(rect.left + 1, Math.min(rect.right - 1, event.clientX));
  const target = document.elementFromPoint(probeX, event.clientY);
  const card = target instanceof Element ? target.closest('#generation-candidates [data-entity="melody-candidate"]') : null;
  if (!card || card.dataset.entityId === candidateScrub.candidateId) return;
  candidateScrub.candidateId = card.dataset.entityId;
  candidateScrub.visited.add(card.dataset.entityId);
  runAsync(() => commands.auditionCandidate(card.dataset.entityId));
});

document.addEventListener("pointerup", (event) => {
  if (!candidateScrub || candidateScrub.pointerId !== event.pointerId) return;
  const rect = candidateScrub.list.getBoundingClientRect();
  const probeX = Math.max(rect.left + 1, Math.min(rect.right - 1, event.clientX));
  const target = document.elementFromPoint(probeX, event.clientY);
  const card = target instanceof Element ? target.closest('#generation-candidates [data-entity="melody-candidate"]') : null;
  const candidateId = card?.dataset.entityId ?? candidateScrub.candidateId;
  const list = candidateScrub.list;
  if (candidateId) run(() => commands.selectCandidate(candidateId));
  const crossed = candidateScrub.visited.size > 1 || candidateScrub.moved;
  candidateScrub = null;
  if (crossed) event.preventDefault();
  try { list.releasePointerCapture(event.pointerId); } catch {}
}, true);

document.addEventListener("pointercancel", (event) => {
  if (!candidateScrub || candidateScrub.pointerId !== event.pointerId) return;
  try { candidateScrub.list.releasePointerCapture(event.pointerId); } catch {}
  candidateScrub = null;
  run(() => commands.cancelCandidateAudition());
});

document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
  if (!target) return;
  if (target.closest("#chord-context-menu")) closeChordContextMenu();
  if (target.closest("#project-menu") && !(target instanceof HTMLSelectElement)) closeProjectMenu();
  const state = commands.getState();
  if (target.dataset.action === "dismiss-roll-hint") {
    rollHintDismissed = true;
    byId("piano-roll-empty").hidden = true;
  } else if (target.dataset.action === "start-score-in-roll") {
    if (run(() => commands.setViewMode("piano-roll"))) {
      const draw = byId("roll-tool-draw");
      (draw.getClientRects().length ? draw : byId("piano-roll-scroll")).focus({ preventScroll: true });
    }
  } else if (target.dataset.action === "set-view-mode") {
    const mode = target.dataset.studioView;
    if (mode && state.view.mode !== mode) run(() => commands.setViewMode(mode));
  } else if (target.dataset.action === "select-harmony") {
    run(() => commands.selectHarmonyCandidate(target.dataset.harmonyId));
  } else if (target.dataset.action === "accept-harmony") {
    const chord = run(() => commands.acceptHarmonyCandidate(target.dataset.harmonyId));
    if (chord) {
      commands.selectChord(chord.id);
      studioView?.openPanel(null);
    }
  } else if (target.dataset.action === "clear-harmony") {
    run(() => commands.clearHarmonySuggestions());
  } else if (target.dataset.action === "harmony-use-selection") {
    const range = harmonyContextRange(commands.getSong(), state);
    if (range) { byId("harmony-range-form").dataset.pending = "false"; run(() => commands.setHarmonyRange(range.startTick, range.endTick)); }
  } else if (target.dataset.action === "harmony-edit-use-selection") {
    setHarmonyEditorRange(harmonyContextRange(commands.getSong(), state));
    render();
  } else if (target.dataset.action === "select-chord") {
    if (!target.closest("#piano-roll")) run(() => commands.selectChord(target.dataset.harmonyId));
  } else if (target.dataset.action === "duplicate-chord") {
    const chord = commands.getSong().chords.find(item => item.id === target.dataset.harmonyId);
    if (chord) {
      const copy = run(() => commands.addChord({ rootPitchClass: chord.rootPitchClass, quality: chord.quality, startTick: chord.startTick + chord.durationTicks, durationTicks: chord.durationTicks }));
      if (copy) commands.selectChord(copy.id);
    }
  } else if (target.dataset.action === "toggle-chord-lock") {
    const chord = commands.getSong().chords.find(item => item.id === target.dataset.harmonyId);
    if (chord) run(() => commands.setChordLocked(chord.id, !chord.locked));
  } else if (target.dataset.action === "delete-chord") {
    run(() => commands.deleteChord(target.dataset.harmonyId));
  } else if (target.dataset.action === "edit-chord" || target.dataset.action === "new-chord" || target.dataset.action === "add-chord") {
    openChordEditor(target.dataset.harmonyId);
  } else if (target.dataset.action === "delete-selected-percussion-hits") {
    run(() => commands.deletePercussionHits(), "drumsHitsDeleted");
  } else if (target.dataset.action === "apply-drum-groove") {
    const result = run(() => commands.applyDrumGroovePreset(target.dataset.groovePreset ?? "pop"));
    if (result) announce(result.addedCount ? "drumsGrooveApplied" : "drumsGrooveAlreadyPresent", "success", { count: result.addedCount });
  } else if (target.dataset.action === "duplicate-selected-percussion-hits") {
    const duplicates = run(() => commands.duplicatePercussionHits());
    if (duplicates?.length) announce("drumsHitsDuplicated", "success", { count: duplicates.length });
  } else if (target.dataset.action === "clear-percussion-selection") {
    run(() => commands.clearPercussionSelection());
  } else if (target.dataset.action === "toggle-instrument-mute" || target.dataset.action === "toggle-instrument-solo") {
    const channelId = target.dataset.channelId;
    const flag = target.dataset.mixFlag;
    const channel = commands.getMixState().channels[channelId];
    if (!channel || (flag !== "mute" && flag !== "solo")) return;
    run(() => flag === "mute"
      ? commands.setInstrumentMute(channelId, !channel.mute)
      : commands.setInstrumentSolo(channelId, !channel.solo));
  } else if (target.dataset.action === "toggle-panel") {
    togglePanelDisclosure(target.dataset.panelCollapse);
  } else if (target.dataset.action === "set-guitar-layout") {
    const layout = target.dataset.guitarLayout === "fretboard" ? "fretboard" : "tab";
    if (uiPreferences.guitarLayout !== layout) {
      uiPreferences = { ...uiPreferences, guitarLayout: layout };
      writeUiPreferences(safeStorage(), uiPreferences);
      render();
    }
  } else if (target.dataset.action === "set-score-layout") {
    const layout = target.dataset.scoreLayout === "page" ? "page" : "flow";
    if (uiPreferences.scoreLayout !== layout) {
      uiPreferences = { ...uiPreferences, scoreLayout: layout };
      writeUiPreferences(safeStorage(), uiPreferences);
      render();
    }
  } else if (target.dataset.action === "set-expression-mode") {
    expressionView?.setMode(target.dataset.expressionMode);
    if (rollView && expressionView) expressionView.render(commands.getSong(), commands.getState(), rollView.getGeometry());
    renderExpressionControls();
  } else if (target.dataset.action === "expression-edit-bend") {
    openBendEditor();
  } else if (target.dataset.action === "expression-reset-selected") {
    const mode = expressionView?.getMode();
    const notes = run(() => resetSelectedExpression(mode));
    if (notes?.length) announce(mode === "bend" ? "bendCleared" : "expressionReset");
  } else if (target.dataset.action === "expression-apply-vibrato") {
    const [noteId] = commands.getSelectedNoteIds();
    if (commands.getSelectedNoteIds().length === 1 && noteId) {
      const depth = Number(byId("expression-vibrato-depth").value);
      const rateHz = Number(byId("expression-vibrato-rate").value);
      const delayPosition = Number(byId("expression-vibrato-delay").value) / 100;
      const updated = run(() => commands.updateNote(noteId, {
        vibrato: depth > 0 ? { depthSemitones: depth, rateHz, delayPosition } : null
      }, { actor: "user" }));
      if (updated) announce(depth > 0 ? "vibratoUpdated" : "vibratoCleared");
    }
  } else if (target.dataset.action === "set-tool") {
    run(() => commands.setTool(target.dataset.tool));
  } else if (target.dataset.action === "reset-loop-range") {
    run(() => commands.resetLoopRange(), "playbackRangeReset");
  } else if (target.dataset.action === "context-duplicate") {
    closeNoteContextMenu();
    const notes = run(() => duplicateSelectedNotes());
    if (notes?.length) announce("notePasted", "success", { count: notes.length });
  } else if (target.dataset.action === "context-copy") {
    closeNoteContextMenu();
    const count = run(() => commands.copySelection());
    if (count) announce("noteCopied", "success", { count });
  } else if (target.dataset.action === "context-delete") {
    closeNoteContextMenu();
    const count = run(() => deleteSelectedNotes());
    if (count) announce("noteDeleted");
  } else if (target.dataset.action === "context-toggle-anchor") {
    const notes = selectedSongNotes();
    const next = !notes.length || !notes.every((note) => note.anchor);
    closeNoteContextMenu();
    const count = run(() => setSelectedFlag("anchor", next));
    if (count) announce("anchorChanged");
  } else if (target.dataset.action === "context-toggle-lock") {
    const notes = selectedSongNotes();
    const next = !notes.length || !notes.every((note) => note.locked);
    closeNoteContextMenu();
    const count = run(() => setSelectedFlag("locked", next));
    if (count) announce("lockedChanged");
  } else if (target.dataset.action === "context-transpose" || target.dataset.action === "transpose-selected") {
    const delta = Number(target.dataset.delta);
    closeNoteContextMenu();
    const notes = run(() => transposeSelectedNotes(delta));
    if (notes?.length) announce("noteSaved");
  } else if (target.dataset.action === "context-duration" || target.dataset.action === "set-selected-duration") {
    const snap = target.dataset.snap;
    const durationTicks = snap === "1/2" ? SNAP_TICKS["1/4"] * 2 : SNAP_TICKS[snap];
    closeNoteContextMenu();
    const notes = run(() => setSelectedDuration(durationTicks));
    if (notes?.length) announce("noteSaved");
  } else if (target.dataset.action === "set-selected-bend") {
    const notes = run(() => setSelectedBend(target.dataset.bend));
    if (notes?.length) announce(target.dataset.bend === "clear" ? "bendCleared" : "bendUpdated");
  } else if (target.dataset.action === "set-selected-vibrato") {
    const notes = run(() => setSelectedVibrato(target.dataset.vibrato));
    if (notes?.length) announce(target.dataset.vibrato === "clear" ? "vibratoCleared" : "vibratoUpdated");
  } else if (target.dataset.action === "context-add-note") {
    const context = contextTarget ? { ...contextTarget } : null;
    closeNoteContextMenu();
    if (context && Number.isSafeInteger(context.pitch) && Number.isSafeInteger(context.startTick)) {
      const note = run(() => commands.addNote({
        pitch: context.pitch,
        startTick: context.startTick,
        durationTicks: Number.isSafeInteger(context.durationTicks)
          ? context.durationTicks
          : SNAP_TICKS[commands.getState().editor.snap]
      }, { actor: "user" }));
      if (note) {
        commands.selectNotes([note.id]);
        announce("noteAddedFromRoll");
      }
    }
  } else if (target.dataset.action === "context-paste-here") {
    const context = contextTarget ? { ...contextTarget } : null;
    closeNoteContextMenu();
    if (context && Number.isSafeInteger(context.pitch) && Number.isSafeInteger(context.startTick)) {
      const notes = run(() => commands.pasteNotes(context.startTick, context.pitch));
      if (notes?.length) announce("notePasted", "success", { count: notes.length });
    }
  } else if (target.dataset.action === "context-select-all") {
    closeNoteContextMenu();
    run(() => commands.selectNotes(commands.getSong().notes.map((note) => note.id)));
  } else if (target.dataset.action === "delete-note") {
    run(() => commands.deleteNote(target.dataset.noteId), "noteDeleted");
  } else if (target.dataset.action === "play") {
    if (state.playback.status === "playing") run(() => commands.pause(), "playbackPaused");
    else runAsync(() => commands.play(), "playbackStarted", (playback) => playback.status === "playing");
  } else if (target.dataset.action === "pause") {
    run(() => commands.pause(), "playbackPaused");
  } else if (target.dataset.action === "stop") {
    run(() => commands.stop(), "playbackStoppedMessage");
  } else if (target.dataset.action === "command-palette") {
    openPalette();
  } else if (target.dataset.action === "show-help") {
    openHelpDialog(target);
  } else if (target.dataset.action === "close-help-dialog") {
    closeHelpDialog();
  } else if (target.dataset.action === "undo") {
    run(() => commands.undo(), "editUndone");
  } else if (target.dataset.action === "redo") {
    run(() => commands.redo(), "editRedone");
  } else if (target.dataset.action === "copy-selection") {
    const count = run(() => commands.copySelection());
    if (count) announce("noteCopied", "success", { count });
  } else if (target.dataset.action === "paste-notes") {
    const notes = run(() => commands.pasteNotes(state.playback.currentTick));
    if (notes?.length) announce("notePasted", "success", { count: notes.length });
  } else if (target.dataset.action === "clear-selection") {
    run(() => commands.clearSelection(), "selectionCleared");
  } else if (target.dataset.action === "delete-syllable") {
    run(() => commands.deleteLyricSyllable(target.dataset.syllableId), "syllableDeleted");
  } else if (target.dataset.action === "auto-map-lyrics") {
    const result = run(() => commands.mapLyricsToNotes(byId("raw-lyrics").value));
    if (result) {
      byId("lyrics-form").dataset.pending = "false";
      announce("lyricsAutoMapped", "success", { count: result.syllableCount });
    }
  } else if (target.dataset.action === "move-syllable") {
    run(() => commands.moveLyricSyllable(target.dataset.syllableId, Number(target.dataset.targetIndex)), "syllableMoved");
  } else if (target.dataset.action === "merge-syllables") {
    run(() => commands.mergeLyricSyllables(target.dataset.leftId, target.dataset.rightId), "syllableMerged");
  } else if (target.dataset.action === "save-project-file") {
    run(() => saveProjectFile());
  } else if (target.dataset.action === "open-project-file") {
    byId("project-file-input")?.click();
  } else if (target.dataset.action === "share-song") {
    runAsync(() => shareCurrentSong());
  } else if (target.dataset.action === "copy-share-link") {
    const value = byId("share-link").value;
    runAsync(async () => {
      if (await copyText(value)) {
        announce("shareCopied");
        byId("share-dialog")?.close();
        return true;
      }
      announce("shareClipboardFailed", "error");
      byId("share-link")?.select();
      return false;
    });
  } else if (target.dataset.action === "close-share-dialog") {
    byId("share-dialog")?.close();
  } else if (target.dataset.action === "new-song" || target.dataset.action === "new-idea") {
    void requestNewSong();
  } else if (target.dataset.action === "show-examples") {
    openExamplesDialog();
  } else if (target.dataset.action === "show-save-browser") {
    showSaveBrowserDialog();
  } else if (target.dataset.action === "save-browser-direct") {
    runAsync(() => saveCurrentSongToBrowser());
  } else if (target.dataset.action === "show-browser-library") {
    void openBrowserLibraryDialog();
  } else if (target.dataset.action === "close-project-dialog") {
    byId(target.dataset.dialog)?.close();
  } else if (target.dataset.action === "load-example") {
    void requestLoadExample(target.dataset.exampleId);
  } else if (target.dataset.action === "open-browser-song") {
    void requestOpenBrowserSong(target.dataset.songId, target.dataset.songTitle);
  } else if (target.dataset.action === "delete-browser-song") {
    void requestDeleteBrowserSong(target.dataset.songId, target.dataset.songTitle);
  } else if (target.dataset.action === "use-selection") {
    const selection = commands.getSelection();
    if (!selection || selection.endTick <= selection.startTick) return;
    const form = byId("generation-form");
    byId("generation-start").value = String(selection.startTick);
    byId("generation-end").value = String(selection.endTick);
    byId("generation-left-anchor").value = "";
    byId("generation-right-anchor").value = "";
    form.dataset.pending = "true";
    form.dataset.gapReady = "true";
    form.dataset.gapHint = "generationManualGapReady";
    render();
  } else if (target.dataset.action === "use-generation-ticks") {
    const form = byId("generation-form");
    form.dataset.manualGap = "true";
    form.dataset.manualGap = "true";
    const startValue = byId("generation-start").value.trim();
    const endValue = byId("generation-end").value.trim();
    const startTick = Number(startValue);
    const endTick = Number(endValue);
    const integerRange = Number.isSafeInteger(startTick) && Number.isSafeInteger(endTick)
      && startValue !== "" && endValue !== "" && startTick >= 0 && endTick > startTick;
    const onGrid = integerRange && startTick % 120 === 0 && endTick % 120 === 0;
    const valid = onGrid && endTick - startTick <= 64 * 120;
    if (!valid) {
      form.dataset.gapReady = "false";
      form.dataset.gapHint = !integerRange ? "generationManualGapInvalid"
        : !onGrid ? "generationGapGrid"
          : "generationGapTooLong";
      render();
      return;
    }
    byId("generation-left-anchor").value = "";
    byId("generation-right-anchor").value = "";
    form.dataset.pending = "true";
    form.dataset.gapReady = "true";
    form.dataset.gapHint = "generationManualGapReady";
    render();
  } else if (target.dataset.action === "mark-selected-anchors") {
    const selectedIds = commands.getSelectedNoteIds();
    const form = byId("generation-form");
    if (selectedIds.length !== 2) {
      form.dataset.gapHint = "generationGapSelectTwo";
      render();
      return;
    }
    form.dataset.gapReady = "false";
    form.dataset.pending = "true";
    byId("generation-left-anchor").value = "";
    byId("generation-right-anchor").value = "";
    form.dataset.gapHint = "generationAnchorsMarked";
    const marked = run(() => {
      for (const noteId of selectedIds) {
        if (!commands.getSong().notes.find((note) => note.id === noteId)?.anchor) commands.setAnchor(noteId, true);
      }
      return true;
    });
    if (marked) render();
  } else if (target.dataset.action === "use-selected-anchors") {
    const form = byId("generation-form");
    delete form.dataset.manualGap;
    const selectedGap = resolveSelectedAnchorGap(commands.getSong(), commands.getSelectedNoteIds());
    if (selectedGap.status !== "ready") {
      const hintByStatus = {
        "select-two": "generationGapSelectTwo",
        "mark-two": "generationGapMarkTwo",
        empty: "generationGapEmpty",
        grid: "generationGapGrid",
        "too-long": "generationGapTooLong",
        protected: "error_generation-protected-note",
        occupied: "error_generation-gap-occupied",
        "cross-phrase": "error_generation-cross-phrase",
        order: "error_generation-anchor-order"
      };
      form.dataset.gapReady = "false";
      form.dataset.gapHint = hintByStatus[selectedGap.status] ?? "generationGapChooseAnchors";
      render();
      return;
    }
    byId("generation-start").value = String(selectedGap.gap.startTick);
    byId("generation-end").value = String(selectedGap.gap.endTick);
    byId("generation-left-anchor").value = selectedGap.gap.leftAnchorNoteId;
    byId("generation-right-anchor").value = selectedGap.gap.rightAnchorNoteId;
    form.dataset.pending = "true";
    form.dataset.gapReady = "true";
    form.dataset.gapHint = "generationGapReady";
    render();
  } else if (target.dataset.action === "generate-selected-gap") {
    const selectedGap = resolveSelectedAnchorGap(commands.getSong(), commands.getSelectedNoteIds(), { allowTransient: true });
    const form = byId("generation-form");
    if (selectedGap.status !== "ready") {
      form.dataset.gapReady = "false";
      form.dataset.gapHint = `generationGap${selectedGap.status[0].toUpperCase()}${selectedGap.status.slice(1)}`;
      render();
      return;
    }
    form.dataset.manualGap = "false";
    form.dataset.pending = "true";
    form.dataset.gapReady = "true";
    form.dataset.gapHint = selectedGap.gap.transientAnchorNoteIds.length ? "generationGapReadyTransient" : "generationGapReady";
    byId("generation-start").value = String(selectedGap.gap.startTick);
    byId("generation-end").value = String(selectedGap.gap.endTick);
    byId("generation-left-anchor").value = selectedGap.gap.leftAnchorNoteId;
    byId("generation-right-anchor").value = selectedGap.gap.rightAnchorNoteId;
    byId("generation-transient-anchors").value = JSON.stringify(selectedGap.gap.transientAnchorNoteIds);
    const lyricCount = byId("generation-lyric-count").value.trim();
    const generated = run(() => commands.generateGap({
      startTick: selectedGap.gap.startTick,
      endTick: selectedGap.gap.endTick,
      leftAnchorNoteId: selectedGap.gap.leftAnchorNoteId,
      rightAnchorNoteId: selectedGap.gap.rightAnchorNoteId,
      ...(selectedGap.gap.transientAnchorNoteIds.length ? { transientAnchorNoteIds: selectedGap.gap.transientAnchorNoteIds } : {}),
      seed: Number(byId("generation-seed").value),
      styleProfile: byId("generation-style").value,
      voiceRange: { minPitch: Number(byId("generation-min-pitch").value), maxPitch: Number(byId("generation-max-pitch").value) },
      ...(lyricCount === "" ? {} : { lyricSyllableCount: Number(lyricCount) })
    }));
    if (generated) announce("generationReady", "success", { count: generated.candidates.length });
  } else if (target.dataset.action === "regenerate-gap") {
    const result = run(() => commands.regenerateGap());
    if (result) announce("generationRegenerated");
  } else if (target.dataset.action === "clear-generation") {
    const cleared = run(() => commands.clearGeneration());
    if (cleared) announce("generationCleared");
  } else if (target.dataset.action === "select-candidate") {
    run(() => commands.selectCandidate(target.dataset.candidateId));
  } else if (target.dataset.action === "audition-candidate") {
    runAsync(() => commands.auditionCandidate(target.dataset.candidateId), "generationAuditioned");
  } else if (target.dataset.action === "candidate-nav") {
    const list = byId("generation-candidates");
    const direction = Math.sign(Number(target.dataset.direction));
    if (list && direction) list.scrollBy({ left: direction * Math.max(96, list.clientWidth), behavior: "smooth" });
  } else if (target.dataset.action === "accept-candidate") {
    const accepted = run(() => commands.acceptCandidate(target.dataset.candidateId));
    if (accepted) announce("generationAccepted");
  } else if (target.dataset.action === "lock-accepted-notes") {
    const locked = run(() => commands.lockAcceptedNotes());
    if (locked) announce("generationLocked");
  }
});

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented) return;
  if (event.key === "Escape") {
    const opened = transientDetails.filter((details) => details.open
      && !(isWideWorkspace() && details.matches(".generation-options")));
    if (opened.length) {
      event.preventDefault();
      const last = opened.at(-1);
      last.removeAttribute("open");
      last.querySelector("summary")?.focus();
      return;
    }
  }
  const target = event.target;
  if (event.isComposing || event.repeat || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    || target?.isContentEditable) return;

  const menu = byId("note-context-menu");
  if (event.key === "Escape" && menu && !menu.hidden) {
    event.preventDefault();
    closeNoteContextMenu();
    return;
  }
  if (event.key === "Escape" && !byId("chord-context-menu").hidden) {
    event.preventDefault(); closeChordContextMenu(); return;
  }

  // Undo/redo sengaja tidak dibatasi ke editor. Keduanya mengubah state canonical,
  // jadi harus tersedia dari mana saja; teks yang sedang diketik sudah dilewati
  // oleh guard input di atas supaya undo native browser tetap dipakai di sana.
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (paletteDialog?.open) closePalette();
    else openPalette();
    return;
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === "z" || key === "y") {
      const wantsRedo = key === "y" || event.shiftKey;
      const applied = wantsRedo
        ? run(() => commands.redo(), "editRedone")
        : run(() => commands.undo(), "editUndone");
      if (applied) event.preventDefault();
      return;
    }
  }

  const drumsKeyboardTarget = target instanceof Element && isDrumKeyboardTarget(target);
  const drumIntent = drumKeyboardIntent(event, {
    withinDrumGrid: drumsKeyboardTarget && commands.getState().view.mode === "drums",
    selectedHitCount: commands.getSelectedPercussionHitIds().length
  });
  if (drumIntent) {
    event.preventDefault();
    if (drumIntent === "select-all") {
      const track = commands.getSong().tracks.find((item) => item.kind === "percussion");
      if (track) run(() => commands.selectPercussionHits(track.events.map((hit) => hit.id)));
      return;
    }
    if (drumIntent === "duplicate") {
      event.preventDefault();
      const duplicates = run(() => commands.duplicatePercussionHits());
      if (duplicates?.length) announce("drumsHitsDuplicated", "success", { count: duplicates.length });
      return;
    }
    if (drumIntent === "delete") {
      run(() => commands.deletePercussionHits(), "drumsHitsDeleted");
      return;
    }
    if (drumIntent === "clear") {
      run(() => commands.clearPercussionSelection());
      return;
    }
  }

  const editorTarget = target instanceof Element
    ? target.closest("#piano-roll-scroll, #score-scroll, [data-entity='score-note']")
    : null;
  const pianoRollTarget = target instanceof Element ? target.closest("#piano-roll-scroll") : null;
  const selectedIds = commands.getSelectedNoteIds();

  if (pianoRollTarget && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    const key = event.key.toLowerCase();
    if (key === "v" || key === "d") {
      event.preventDefault();
      run(() => commands.setTool(key === "v" ? "select" : "draw"));
      return;
    }
  }

  if (editorTarget && selectedIds.length > 0 && event.altKey && !event.ctrlKey && !event.metaKey
    && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    event.preventDefault();
    const snapTicks = SNAP_TICKS[commands.getState().editor.snap];
    const delta = event.key === "ArrowRight" ? snapTicks : -snapTicks;
    const notes = run(() => moveSelectedNotes(delta));
    if (notes?.length) announce("noteSaved");
    return;
  }

  if (editorTarget && selectedIds.length > 0 && !event.ctrlKey && !event.metaKey && !event.altKey
    && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    event.preventDefault();
    const amount = event.shiftKey ? 12 : 1;
    const delta = event.key === "ArrowUp" ? amount : -amount;
    const notes = run(() => transposeSelectedNotes(delta));
    if (notes?.length) announce("noteSaved");
    return;
  }

  if (editorTarget) {
    const intent = harmonyKeyboardIntent(event, commands.getState());
    if (intent === "delete-chord") {
      event.preventDefault(); run(() => commands.deleteChord(commands.getState().selectedChordId)); return;
    }
    if (intent === "clear-chord") {
      event.preventDefault(); run(() => commands.clearChordSelection()); return;
    }
  }

  if (editorTarget && selectedIds.length > 0 && !event.ctrlKey && !event.metaKey && !event.altKey
    && (event.key === "Delete" || event.key === "Backspace")) {
    event.preventDefault();
    const count = run(() => deleteSelectedNotes());
    if (count) announce("noteDeleted");
    return;
  }

  if (editorTarget && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "d" && selectedIds.length > 0) {
    event.preventDefault();
    const notes = run(() => duplicateSelectedNotes());
    if (notes?.length) announce("notePasted", "success", { count: notes.length });
    return;
  }

  if (editorTarget && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "a") {
    event.preventDefault();
    run(() => commands.selectNotes(commands.getSong().notes.map((note) => note.id)));
    return;
  }

  if (event.key === "Escape" && editorTarget && selectedIds.length > 0) {
    event.preventDefault();
    run(() => commands.clearSelection(), "selectionCleared");
    return;
  }

  if (editorTarget && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
    && (event.key === "-" || event.key === "=" || event.key === "+" || event.key === "0")) {
    // Zoom memakai tombol biasa dan hanya di dalam editor, supaya Ctrl+Plus dan
    // Ctrl+Minus milik browser untuk zoom halaman tetap berfungsi.
    event.preventDefault();
    // Handler ini tidak punya state di scope, jadi dibaca lewat commands.
    const currentZoom = commands.getState().editor.zoom;
    const rawNext = event.key === "0" ? 1 : event.key === "-" ? currentZoom - ROLL_ZOOM_STEP : currentZoom + ROLL_ZOOM_STEP;
    const next = Math.min(MAX_ROLL_ZOOM, Math.max(MIN_ROLL_ZOOM, rawNext));
    run(() => commands.setZoom(Number(next.toFixed(2))));
    return;
  }

  if (!(event.ctrlKey || event.metaKey)) {
    if (event.altKey || event.shiftKey) return;
    const nativeInteractive = target instanceof Element
      ? target.closest("button, a, summary, [role='button'], [role='link']")
      : null;
    if (nativeInteractive) return;
    if (event.key === " ") {
      event.preventDefault();
      if (commands.getState().playback.status === "playing") run(() => commands.pause());
      else runAsync(() => commands.play(), "playbackStarted", playback => playback.status === "playing");
      return;
    }
    const generation = commands.getGenerationState();
    if (generation.status !== "ready") return;
    if (/^[1-8]$/.test(event.key)) {
      const candidate = generation.candidates[Number(event.key) - 1];
      if (!candidate) return;
      event.preventDefault();
      runAsync(() => commands.auditionCandidate(candidate.id), "generationAuditioned");
      return;
    }
    if (event.key.toLowerCase() === "r") {
      event.preventDefault();
      const result = run(() => commands.regenerateGap());
      if (result) announce("generationRegenerated");
      return;
    }
    if (event.key === "Enter" && generation.activeCandidateId) {
      event.preventDefault();
      const accepted = run(() => commands.acceptCandidate(generation.activeCandidateId));
      if (accepted) announce("generationAccepted");
    }
    return;
  }
  if (event.altKey) return;
  if (commands.getState().view.mode === "drums") return;
  if (event.key.toLowerCase() === "c" && commands.getSelectedNoteIds().length > 0) {
    event.preventDefault();
    const count = commands.copySelection();
    announce("noteCopied", "success", { count });
  } else if (event.key.toLowerCase() === "v" && commands.getState().editor.canPaste) {
    event.preventDefault();
    const notes = commands.pasteNotes(commands.getState().playback.currentTick);
    announce("notePasted", "success", { count: notes.length });
  }
});

const shareDialog = byId("share-dialog");
shareDialog?.addEventListener("click", (event) => {
  if (event.target === shareDialog) shareDialog.close();
});

const confirmDialog = byId("confirm-dialog");
byId("confirm-dialog-cancel")?.addEventListener("click", (event) => {
  event.preventDefault();
  if (confirmDialog?.open) confirmDialog.close("cancel");
});
byId("confirm-dialog-confirm")?.addEventListener("click", (event) => {
  event.preventDefault();
  if (confirmDialog?.open) confirmDialog.close("confirm");
});
confirmDialog?.addEventListener("click", (event) => {
  if (event.target === confirmDialog) confirmDialog.close("cancel");
});

const transientDetails = [...document.querySelectorAll(
  ".transport-advanced, .generation-options"
)];
for (const details of transientDetails) {
  details.addEventListener("toggle", () => {
    if (isWideWorkspace()) return;
    if (!details.open) return;
    for (const other of transientDetails) {
      if (other !== details && other.open) other.removeAttribute("open");
    }
  });
}

document.addEventListener("pointerdown", (event) => {
  const target = event.target;
  if (!(target instanceof Node)) return;
  for (const details of transientDetails) {
    if (details.open && !details.contains(target)
      && !(isWideWorkspace() && details.matches(".generation-options"))) details.removeAttribute("open");
  }
}, true);

document.addEventListener("pointerdown", (event) => {
  pointerInteractionActive = true;
  if (!(event.target instanceof Element && event.target.closest("#chord-context-menu")) && event.button !== 2) closeChordContextMenu();
  const menu = byId("note-context-menu");
  const insideMenu = event.target instanceof Element && event.target.closest("#note-context-menu");
  if (menu && !menu.hidden && !insideMenu && event.button !== 2) closeNoteContextMenu();
}, true);
document.addEventListener("pointerup", () => { pointerInteractionActive = false; }, true);
document.addEventListener("pointercancel", () => { pointerInteractionActive = false; }, true);
const clearPointerInteraction = () => { pointerInteractionActive = false; };
window.addEventListener("blur", clearPointerInteraction);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") clearPointerInteraction();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") pointerInteractionActive = false;
}, true);
document.addEventListener("scroll", () => closeNoteContextMenu(), true);
document.addEventListener("scroll", () => closeChordContextMenu(), true);

window.addEventListener("pagehide", () => persistence.flush());

// Mulai dari workspace yang bersih. Beberapa browser mempertahankan state <details>
// setelah reload/back-forward, yang dapat membuat beberapa panel advanced terbuka sekaligus.
document.querySelectorAll("details").forEach((details) => { details.open = false; });

progressionView = createProgressionWorkspace(commands, () => language, reportError);
ideasView = createIdeasView({
  root: byId("ideas-section"),
  commands,
  translate,
  getPlayer: () => audioPlayer,
  storage: safeStorage(),
  // Toast "Ditambahkan ke lagu" menawarkan jalan tanpa membuka menu.
  onOpenEdit: () => run(() => commands.setViewMode("piano-roll"))
});
ideasView.onChange(() => render());
// Papan ide dibaca sekali saat tab Ide dibuka pertama kali.
ideasView.state.ideas = commands.listIdeas();
studioView = createStudioWorkspace(commands, translate, reportError, {
  initialDockOpen: uiPreferences.dockOpen,
  initialDockWidth: uiPreferences.dockWidth,
  initialDockSlots: uiPreferences.dockSlots,
  initialDockVisibleCount: uiPreferences.dockVisibleCount,
  initialDockPanelByWorkspace: uiPreferences.dockPanelByWorkspace,
  initialGuitarZoneOpen: uiPreferences.guitarZoneOpen,
  initialGuitarZoneHeight: uiPreferences.guitarZoneHeight,
  onDockPreferencesChange(patch) {
    uiPreferences = { ...uiPreferences, ...patch };
    writeUiPreferences(safeStorage(), uiPreferences);
  },
  onGuitarZonePreferencesChange(patch) {
    uiPreferences = { ...uiPreferences, ...patch };
    writeUiPreferences(safeStorage(), uiPreferences);
  },
  onGuitarZoneLayout() {
    guitarTabView?.resize();
  },
  onOpenPanel(panel) {
    renderEditorControls();
    const state = normalizeRuntimeState(commands.getState());
    renderExpressionControls(state);
    if (panel === "generate") renderGeneration(state);
    else {
      const generationPanel = byId("generation-panel");
      syncContextualWideDisclosure(generationPanel?.querySelector(".generation-options"), "");
      syncContextualWideDisclosure(generationPanel?.querySelector(".shortcut-help"), "");
    }
    if (panel === "chords") prepareChordSuggestions();
  }
});
document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const laneTarget = isHarmonyLaneTarget(target);
  if (laneTarget) pianoRollHarmonyContextActive = true;
  else if (!target?.closest("#harmony-timeline-tools")) pianoRollHarmonyContextActive = false;
  if (target?.closest("[data-studio-panel]")) queueMicrotask(renderEditorControls);
  else queueMicrotask(syncHarmonyToolsVisibility);
});
document.addEventListener("focusin", (event) => {
  if (isHarmonyLaneTarget(event.target)) pianoRollHarmonyContextActive = true;
  else if (event.target?.id !== "piano-roll-scroll" && !event.target?.closest?.("#harmony-timeline-tools")) {
    pianoRollHarmonyContextActive = false;
  }
  queueMicrotask(syncHarmonyToolsVisibility);
});
document.addEventListener("focusout", () => {
  queueMicrotask(() => {
    const activeElement = document.activeElement;
    const contextStillFocused = activeElement?.id === "piano-roll-scroll"
      || isHarmonyLaneTarget(activeElement)
      || Boolean(byId("harmony-timeline-tools")?.contains(activeElement)
        && byId("piano-roll-section")?.contains(activeElement));
    if (!contextStillFocused) pianoRollHarmonyContextActive = false;
    syncHarmonyToolsVisibility();
  });
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") queueMicrotask(renderEditorControls);
});
// Lagu kosong membuka Ide: rekam lebih dulu, baru disusun di Edit.
if (commands.getSong().notes.length === 0) {
  commands.setViewMode("ideas");
  if (commands.getState().editor.tool !== "draw") commands.setTool("draw");
}
document.addEventListener("keydown", (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  if (commands.getState().view.mode !== "ideas" || paletteDialog?.open) return;
  if (event.target instanceof Element && event.target.closest("#ideas-section, .menu-sheet, dialog")) return;
  if (!ideasView?.keyboardActive(event.target)) return;
  if (ideasView.pressKey(event.key)) event.preventDefault();
});
document.addEventListener("keyup", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (commands.getState().view.mode !== "ideas" || paletteDialog?.open) return;
  if (event.target instanceof Element && event.target.closest("#ideas-section, .menu-sheet, dialog")) return;
  if (!ideasView?.keyboardActive(event.target)) return;
  if (ideasView.releaseKey(event.key)) event.preventDefault();
});
const wideDisclosureLayout = window.matchMedia?.("(min-width: 68rem)");
wideDisclosureLayout?.addEventListener?.("change", render);
render();
if (shareLoadStatus === "loaded") announce("shareLoaded");
else if (songTextError) announce(translate("shareInvalid") + " " + songTextError, "error");
else if (shareLoadStatus !== "none") announce("shareInvalid", "error");
else if (draft.status === "restored") announce("draftRestored");
else if (draft.status === "invalid") announce("draftInvalid", "error");
else if (draft.status === "unavailable") announce("draftUnavailable", "error");
