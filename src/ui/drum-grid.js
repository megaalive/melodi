import { PPQ } from "../core/model.js?v=20261003.99";
import { bindCanvasNavigation } from "./canvas-navigation.js?v=20261003.99";
import { SNAP_TICKS } from "../core/editor.js?v=20261003.99";
import { GM_STANDARD_KIT } from "../instruments/percussion.js?v=20261003.99";
import { centeredScrollLeft, nearestScrollLeft } from "./roll-follow.js?v=20261003.99";

const DEFAULT_VELOCITY = 100;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function drumGridEndTick(song) {
  let end = Array.isArray(song?.notes)
    ? song.notes.reduce((value, note) => Math.max(value, note.startTick + note.durationTicks), 0)
    : 0;
  for (const track of song?.tracks ?? []) {
    if (track.kind !== "percussion") continue;
    for (const hit of track.events ?? []) end = Math.max(end, hit.startTick + (hit.durationTicks ?? 1));
  }
  const { numerator = 4, denominator = 4 } = song?.timing?.timeSignature ?? {};
  const barTicks = PPQ * 4 / denominator * numerator;
  return Math.max(barTicks, Math.ceil(Math.max(1, end) / barTicks) * barTicks);
}

export function projectDrumGrid(song, {
  kit = GM_STANDARD_KIT,
  snap = "1/8",
  minimumVisibleBars = 1
} = {}) {
  const snapTicks = SNAP_TICKS[snap] ?? SNAP_TICKS["1/8"];
  const endTick = drumGridEndTick(song);
  const track = (song?.tracks ?? []).find((candidate) => candidate.kind === "percussion") ?? null;
  const { numerator = 4, denominator = 4 } = song?.timing?.timeSignature ?? {};
  const beatTicks = PPQ * 4 / denominator;
  const barTicks = beatTicks * numerator;
  const visibleBars = Number.isFinite(minimumVisibleBars)
    ? Math.max(1, Math.floor(minimumVisibleBars))
    : 1;
  const viewEndTick = Math.max(endTick, barTicks * visibleBars);
  const columns = [];
  for (let tick = 0; tick < viewEndTick; tick += snapTicks) columns.push(tick);

  const cells = new Map();
  for (const hit of track?.events ?? []) {
    const columnIndex = clamp(Math.round(hit.startTick / snapTicks), 0, Math.max(0, columns.length - 1));
    const gridTick = columns[columnIndex] ?? 0;
    const key = `${hit.pieceId}@${gridTick}`;
    const candidate = {
      trackId: track.id,
      hitId: hit.id,
      pieceId: hit.pieceId,
      startTick: hit.startTick,
      gridTick,
      timingOffset: hit.startTick - gridTick,
      velocity: hit.velocity,
      articulation: hit.articulation,
      durationTicks: hit.durationTicks ?? null,
      pan: hit.pan ?? null,
      tuning: hit.tuning ?? null
    };
    const entries = cells.get(key) ?? [];
    entries.push(candidate);
    entries.sort((left, right) => Math.abs(left.timingOffset) - Math.abs(right.timingOffset)
      || left.startTick - right.startTick || left.hitId.localeCompare(right.hitId));
    cells.set(key, entries);
  }

  return {
    kit,
    track,
    snap,
    snapTicks,
    endTick,
    viewEndTick,
    beatTicks,
    barTicks,
    columns,
    cells
  };
}

export function nextDrumCellHit(hits, selectedHitId = null) {
  if (!Array.isArray(hits) || hits.length === 0) return null;
  const currentIndex = hits.findIndex((hit) => hit.hitId === selectedHitId);
  return currentIndex >= 0 && hits.length > 1
    ? hits[(currentIndex + 1) % hits.length]
    : hits[0];
}

export function drumCellIntent(tool, hasHit) {
  if (hasHit) return "select";
  return tool === "draw" ? "add" : "clear";
}

export function drumKeyboardIntent(event, { withinDrumGrid = false, selectedHitCount = 0 } = {}) {
  if (!withinDrumGrid) return null;
  const key = String(event?.key ?? "").toLowerCase();
  const command = Boolean(event?.ctrlKey || event?.metaKey) && !event?.altKey;
  if (command && key === "a") return "select-all";
  if (command && !event?.shiftKey && key === "d" && selectedHitCount > 0) return "duplicate";
  if (!event?.ctrlKey && !event?.metaKey && !event?.altKey && (event?.key === "Delete" || event?.key === "Backspace") && selectedHitCount > 0) return "delete";
  if (event?.key === "Escape" && selectedHitCount > 0) return "clear";
  return null;
}

export function isDrumKeyboardTarget(target) {
  if (typeof target?.closest !== "function") return false;
  if (target.closest(".instrument-mix-button, input, select, textarea, [contenteditable='true']")) return false;
  return Boolean(target.closest("#drum-grid-scroll, #drums-selection-toolbar"));
}

export function drumTimelineTickToX(tick, geometry) {
  if (!Number.isFinite(tick) || !Number.isFinite(geometry?.gutterWidth) || geometry.gutterWidth < 0
    || !Number.isFinite(geometry?.columnWidth) || geometry.columnWidth <= 0
    || !Number.isFinite(geometry?.snapTicks) || geometry.snapTicks <= 0) {
    throw new RangeError("Invalid Drum timeline geometry.");
  }
  const songEndTick = Number.isFinite(geometry.songEndTick) ? Math.max(0, geometry.songEndTick) : Number.POSITIVE_INFINITY;
  const boundedTick = clamp(tick, 0, songEndTick);
  return geometry.gutterWidth + boundedTick / geometry.snapTicks * geometry.columnWidth;
}

export function drumTimelineTickAtX(x, geometry, snap = "1/8") {
  const interval = SNAP_TICKS[snap];
  if (!Number.isFinite(x) || !Number.isFinite(geometry?.gutterWidth) || geometry.gutterWidth < 0
    || !Number.isFinite(geometry?.columnWidth) || geometry.columnWidth <= 0
    || !Number.isFinite(geometry?.snapTicks) || geometry.snapTicks <= 0 || !interval) {
    throw new RangeError("Invalid Drum ruler input.");
  }
  const timelineX = Math.max(geometry.gutterWidth, x);
  const rawTick = (timelineX - geometry.gutterWidth) / geometry.columnWidth * geometry.snapTicks;
  const snappedTick = Math.round(rawTick / interval) * interval;
  const songEndTick = Number.isFinite(geometry.songEndTick) ? Math.max(0, geometry.songEndTick) : Number.POSITIVE_INFINITY;
  return clamp(snappedTick, 0, songEndTick);
}

export function normalizeDrumPlaybackRange(firstTick, lastTick) {
  if (!Number.isFinite(firstTick) || !Number.isFinite(lastTick)) throw new RangeError("Invalid Drum playback range.");
  return {
    startTick: Math.min(firstTick, lastTick),
    endTick: Math.max(firstTick, lastTick)
  };
}

function cellKey(pieceId, tick) {
  return `${pieceId}@${tick}`;
}

function makeElement(name, className, text = "") {
  const element = document.createElement(name);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

export function createDrumGridView(root, {
  translate = (key) => key,
  onAddHit = () => {},
  onSelectHits = () => {},
  onSetTool = () => {},
  onSeek = () => {},
  onSetPlaybackRange = () => {},
  getZoom = () => 1, onSetZoom = () => {}, onOpenExpression = () => {}
} = {}) {
  let currentProjection = null;
  let currentStep = null;
  let currentTool = "select";
  let currentSnap = "1/8";
  let currentSongEndTick = 0;
  let currentPlayback = {};
  let currentTouchSized = false;
  let currentZoom = 1;
  let lastRangeSignature = null;
  let rulerDrag = null;
  let selectionDrag = null;
  let selectedHitIds = [];
  let primarySelectedHitId = null;
  let suppressNextClick = false;
  const cellButtons = new Map();
  let cellTabStop = null;
  let cellLocation = null;
  let focusGutter = 0;

  function cellFromTarget(target) {
    if (target?.dataset?.entity !== "drum-cell") return null;
    const { pieceId, tick } = target.dataset;
    return cellButtons.get(cellKey(pieceId, Number(tick))) === target ? target : null;
  }

  function setCellTabStop(button) {
    if (!button || cellTabStop === button) return;
    if (cellTabStop) cellTabStop.tabIndex = -1;
    cellTabStop = button;
    cellLocation = { pieceId: button.dataset.pieceId, tick: Number(button.dataset.tick) };
    button.tabIndex = 0;
  }

  function revealKeyboardCell(cell) {
    const scroll = root.parentElement;
    if (!scroll || document.activeElement !== cell || !cell.matches(":focus-visible")) return;
    const bounds = scroll.getBoundingClientRect();
    const target = cell.getBoundingClientRect();
    const left = bounds.left + scroll.clientLeft;
    const firstVisible = left + focusGutter;
    const endVisible = left + scroll.clientWidth;
    if (target.left < firstVisible) scroll.scrollLeft -= firstVisible - target.left;
    else if (target.right > endVisible) scroll.scrollLeft += target.right - endVisible;
    syncFrozenDrumGutter();
  }

  function focusCell(cell) {
    if (!cell) return;
    cell.focus();
    revealKeyboardCell(cell);
  }

  root.addEventListener("focusin", (event) => {
    const cell = cellFromTarget(event.target);
    if (!cell) return;
    setCellTabStop(cell);
    // Native Tab focus may scroll before the next paint; keep the outline clear
    // of the frozen label gutter and the classic vertical scrollbar afterward.
    requestAnimationFrame(() => revealKeyboardCell(cell));
  });

  bindCanvasNavigation(root, root.parentElement, {
    getZoom:() => Math.max(1,getZoom()), setZoom:onSetZoom, minimumZoom:1,
    contentInset:() => measureTimelineGeometry().gutterWidth,
    cancelEdit:event => { finishRulerDrag(event.pointerId,true); finishSelectionDrag(event.pointerId,true); },
    longPress:event => {
      const cell = event.target.closest?.('[data-entity="drum-cell"][data-hit="true"]');
      if (!cell) return null;
      const hitIds = cell.dataset.hitIds.split(',');
      return () => { onSelectHits(hitIds); onOpenExpression(); };
    }
  });

  function syncFrozenDrumGutter() {
    const offset = root.parentElement?.scrollLeft ?? 0;
    for (const label of root.querySelectorAll('[data-entity="drum-row-label"]')) {
      label.style.transform = `translateX(${offset}px)`;
    }
  }
  root.parentElement?.addEventListener?.("scroll", syncFrozenDrumGutter, { passive: true });

  function updateSelectionDom() {
    const selected = new Set(selectedHitIds);
    for (const cell of root.querySelectorAll('[data-entity="drum-cell"]')) {
      const isSelected = cell.dataset.hitIds?.split(",").some((id) => selected.has(id)) ?? false;
      cell.dataset.selected = String(isSelected);
      cell.setAttribute("aria-pressed", String(isSelected));
    }
  }

  function selectHits(hitIds, notify = true) {
    selectedHitIds = [...hitIds];
    primarySelectedHitId = selectedHitIds.at(-1) ?? null;
    updateSelectionDom();
    if (notify) onSelectHits([...selectedHitIds]);
  }

  function hitsForCell(button) {
    if (!currentProjection) return [];
    return currentProjection.cells.get(cellKey(button.dataset.pieceId, Number(button.dataset.tick))) ?? [];
  }

  function selectCellHit(button, event) {
    const hits = hitsForCell(button);
    if (!hits.length) return false;
    const next = nextDrumCellHit(hits, primarySelectedHitId);
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    if (!additive) {
      selectHits([next.hitId]);
      return true;
    }
    const selected = new Set(selectedHitIds);
    if (selected.has(next.hitId)) selected.delete(next.hitId);
    else selected.add(next.hitId);
    selectHits([...selected]);
    return true;
  }

  root.addEventListener("click", (event) => {
    const button = event.target instanceof Element
      ? event.target.closest('[data-entity="drum-cell"]')
      : null;
    if (!button || !root.contains(button)) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      event.preventDefault();
      return;
    }
    const intent = drumCellIntent(currentTool, button.dataset.hit === "true");
    if (intent === "select") {
      selectCellHit(button, event);
      return;
    }
    if (intent === "clear") {
      selectHits([]);
      return;
    }
    const created = onAddHit({
      pieceId: button.dataset.pieceId,
      startTick: Number(button.dataset.tick),
      velocity: DEFAULT_VELOCITY,
      articulation: "normal"
    });
    if (created?.trackId && created?.hit?.id) selectHits([created.hit.id]);
  });

  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && selectionDrag) {
      event.preventDefault();
      cancelSelectionDrag();
      return;
    }
    const ruler = event.target instanceof Element
      ? event.target.closest('[data-entity="drum-ruler"]')
      : null;
    if (ruler && root.contains(ruler)) {
      if (event.key === "Escape" && rulerDrag) {
        event.preventDefault();
        event.stopPropagation();
        finishRulerDrag(rulerDrag.pointerId, true);
        return;
      }
      const interval = SNAP_TICKS[currentSnap] ?? SNAP_TICKS["1/8"];
      let nextTick = Number.isFinite(currentPlayback.currentTick) ? currentPlayback.currentTick : 0;
      if (event.key === "ArrowLeft" || event.key === "ArrowDown") nextTick -= interval;
      else if (event.key === "ArrowRight" || event.key === "ArrowUp") nextTick += interval;
      else if (event.key === "Home") nextTick = 0;
      else if (event.key === "End") nextTick = currentSongEndTick;
      else return;
      event.preventDefault();
      onSeek(clamp(nextTick, 0, currentSongEndTick));
      return;
    }

    const cell = cellFromTarget(event.target);
    if (!cell || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey
      || event.altKey || event.shiftKey || !currentProjection) return;
    const key = event.key.toLowerCase();
    if (key === "v" || key === "d") {
      event.preventDefault();
      if (!event.repeat) onSetTool(key === "d" ? "draw" : "select");
      return;
    }

    const { kit, columns, snapTicks } = currentProjection;
    let row = kit.pieces.findIndex((piece) => piece.id === cell.dataset.pieceId);
    let column = Number(cell.dataset.tick) / snapTicks;
    if (key === "arrowleft") column -= 1;
    else if (key === "arrowright") column += 1;
    else if (key === "arrowup") row -= 1;
    else if (key === "arrowdown") row += 1;
    else if (key === "home") column = 0;
    else if (key === "end") column = columns.length - 1;
    else return; // Enter and Space use the button's native click.
    event.preventDefault();
    const nextPiece = kit.pieces[clamp(row, 0, kit.pieces.length - 1)];
    const nextTick = columns[clamp(column, 0, columns.length - 1)];
    const nextCell = cellButtons.get(cellKey(nextPiece.id, nextTick));
    if (nextCell !== cell) focusCell(nextCell);
  });

  function measureTimelineGeometry() {
    const steps = [...root.querySelectorAll(".drum-grid-step")];
    const firstBounds = steps[0]?.getBoundingClientRect?.();
    const secondBounds = steps[1]?.getBoundingClientRect?.();
    const corner = root.querySelector(".drum-grid-corner");
    const gutterWidth = corner?.getBoundingClientRect?.().width ?? corner?.offsetWidth ?? 0;
    const columnWidth = secondBounds && firstBounds
      ? secondBounds.left - firstBounds.left
      : firstBounds?.width ?? 0;
    return {
      gutterWidth,
      columnWidth,
      snapTicks: currentProjection?.snapTicks ?? 0,
      songEndTick: currentSongEndTick
    };
  }

  function syncStepWidth() {
    const minimum = currentTouchSized ? 44 : 28.8;
    let width = Math.max(minimum, minimum * currentZoom);
    const corner = root.querySelector(".drum-grid-corner");
    const measuredGutter = corner?.getBoundingClientRect?.().width || corner?.offsetWidth || 192;
    focusGutter = measuredGutter;
    root.style.setProperty("--drum-focus-gutter", `${measuredGutter}px`);
    const scroll = root.parentElement;
    const scrollportWidth = scroll?.clientWidth ?? 0;
    // Stable classic scrollbars can reserve width without extending the
    // scrolling range. Leave that much inert space after the last cell.
    const scrollbarInset = Math.max(0, (scroll?.offsetWidth ?? scrollportWidth)
      - scrollportWidth - 2 * (scroll?.clientLeft ?? 0));
    root.style.setProperty("--drum-focus-tail", `${scrollbarInset}px`);
    if (!currentTouchSized && currentZoom === 1 && currentProjection?.columns.length) {
      if (scrollportWidth > measuredGutter) {
        const timelineWidth = scrollportWidth - measuredGutter;
        const fourBarColumns = Math.min(currentProjection.columns.length,
          Math.ceil(currentProjection.barTicks * 4 / currentProjection.snapTicks));
        // Fill short timelines and keep four complete bars visible while
        // retaining every later column in the horizontal scroller.
        width = clamp(width, timelineWidth / currentProjection.columns.length,
          timelineWidth / fourBarColumns);
      }
    }
    root.style.setProperty("--drum-step-width", `${width}px`);
  }

  function setOverlayBounds(element, left, width) {
    element.style.left = `${left}px`;
    element.style.width = `${Math.max(0, width)}px`;
  }

  function setRangeVisual(range, state, geometry = measureTimelineGeometry()) {
    const bodyOverlay = root.querySelector(".drum-playback-range");
    const rulerOverlay = root.querySelector(".drum-ruler-range");
    if (!range || range.endTick <= range.startTick || !bodyOverlay || !rulerOverlay) {
      if (bodyOverlay) bodyOverlay.hidden = true;
      if (rulerOverlay) rulerOverlay.hidden = true;
      return;
    }
    const left = drumTimelineTickToX(range.startTick, geometry);
    const right = drumTimelineTickToX(range.endTick, geometry);
    const width = Math.max(1, right - left);
    for (const overlay of [bodyOverlay, rulerOverlay]) {
      overlay.hidden = false;
      overlay.dataset.state = state;
      overlay.dataset.startTick = String(range.startTick);
      overlay.dataset.endTick = String(range.endTick);
    }
    setOverlayBounds(bodyOverlay, left, width);
    setOverlayBounds(rulerOverlay, left - geometry.gutterWidth, width);
  }

  function updateCanonicalRange(playback = currentPlayback) {
    const loop = playback?.loop;
    const startTick = Number.isFinite(loop?.startTick) ? loop.startTick : 0;
    const endTick = Number.isFinite(loop?.endTick) ? loop.endTick : currentSongEndTick;
    const signature = `${startTick}:${endTick}:${currentSongEndTick}`;
    if (signature === lastRangeSignature) return;
    lastRangeSignature = signature;
    const isCustom = startTick !== 0 || endTick !== currentSongEndTick;
    setRangeVisual(isCustom ? { startTick, endTick } : null, "committed");
  }

  function syncPlayhead(tick) {
    const geometry = measureTimelineGeometry();
    if (geometry.columnWidth <= 0) return;
    const x = drumTimelineTickToX(tick, geometry);
    const line = root.querySelector(".drum-playhead-line");
    const rulerLine = root.querySelector(".drum-ruler-playhead");
    if (line) {
      line.style.left = `${x}px`;
      line.dataset.tick = String(clamp(tick, 0, currentSongEndTick));
    }
    if (rulerLine) rulerLine.style.left = `${x - geometry.gutterWidth}px`;
  }

  function rulerTickFromClientX(clientX) {
    const geometry = measureTimelineGeometry();
    const bounds = root.getBoundingClientRect?.();
    if (!bounds || geometry.columnWidth <= 0) return 0;
    return drumTimelineTickAtX(clientX - bounds.left, geometry, currentSnap);
  }

  function finishRulerDrag(pointerId, cancelled = false, clientX = Number.NaN) {
    if (!rulerDrag || rulerDrag.pointerId !== pointerId) return;
    const drag = rulerDrag;
    rulerDrag = null;
    if (Number.isFinite(clientX)) {
      drag.currentTick = rulerTickFromClientX(clientX);
      if (Math.abs(clientX - drag.startClientX) >= 3) drag.moved = true;
    }
    setRangeVisual(null, "preview");
    try { drag.surface.releasePointerCapture?.(pointerId); } catch {}
    if (cancelled) return;
    if (!drag.moved || drag.startTick === drag.currentTick) {
      onSeek(drag.startTick);
      return;
    }
    const range = normalizeDrumPlaybackRange(drag.startTick, drag.currentTick);
    onSetPlaybackRange(range.startTick, range.endTick);
    onSeek(range.startTick);
  }

  function updateSelectionRect(drag) {
    const rectangle = root.querySelector(".drum-selection-rect");
    if (!rectangle) return;
    const bounds = root.getBoundingClientRect?.();
    if (!bounds) return;
    const left = Math.min(drag.startClientX, drag.currentClientX);
    const top = Math.min(drag.startClientY, drag.currentClientY);
    rectangle.hidden = !drag.moved;
    rectangle.style.left = `${left - bounds.left}px`;
    rectangle.style.top = `${top - bounds.top}px`;
    rectangle.style.width = `${Math.abs(drag.currentClientX - drag.startClientX)}px`;
    rectangle.style.height = `${Math.abs(drag.currentClientY - drag.startClientY)}px`;
  }

  function finishSelectionDrag(pointerId, cancelled = false, clientX = Number.NaN, clientY = Number.NaN) {
    if (!selectionDrag || selectionDrag.pointerId !== pointerId) return;
    const drag = selectionDrag;
    selectionDrag = null;
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      drag.currentClientX = clientX;
      drag.currentClientY = clientY;
      drag.moved ||= Math.hypot(clientX - drag.startClientX, clientY - drag.startClientY) >= 3;
    }
    const rectangle = root.querySelector(".drum-selection-rect");
    if (rectangle) rectangle.hidden = true;
    try { drag.surface.releasePointerCapture?.(pointerId); } catch {}
    if (cancelled || !drag.moved) return;

    const left = Math.min(drag.startClientX, drag.currentClientX);
    const right = Math.max(drag.startClientX, drag.currentClientX);
    const top = Math.min(drag.startClientY, drag.currentClientY);
    const bottom = Math.max(drag.startClientY, drag.currentClientY);
    const intersectingIds = [];
    for (const cell of root.querySelectorAll('[data-entity="drum-cell"][data-hit="true"]')) {
      const bounds = cell.getBoundingClientRect?.();
      if (!bounds || bounds.right < left || bounds.left > right || bounds.bottom < top || bounds.top > bottom) continue;
      intersectingIds.push(...(cell.dataset.hitIds ?? "").split(",").filter(Boolean));
    }
    const hits = [...new Set(intersectingIds)];
    const next = drag.additive ? [...new Set([...selectedHitIds, ...hits])] : hits;
    selectHits(next);
    suppressNextClick = true;
    setTimeout(() => { suppressNextClick = false; }, 0);
  }

  function cancelSelectionDrag() {
    if (!selectionDrag) return;
    const { pointerId } = selectionDrag;
    finishSelectionDrag(pointerId, true);
  }

  root.addEventListener("pointerdown", (event) => {
    const cell = event.target instanceof Element
      ? event.target.closest('[data-entity="drum-cell"][data-hit="false"]')
      : null;
    if (!cell || !root.contains(cell) || currentTool !== "select" || event.button !== 0) return;
    selectionDrag = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      currentClientX: event.clientX,
      currentClientY: event.clientY,
      moved: false,
      additive: Boolean(event.ctrlKey || event.metaKey || event.shiftKey),
      surface: cell
    };
    try { cell.setPointerCapture?.(event.pointerId); } catch {}
  });

  root.addEventListener("pointerdown", (event) => {
    const surface = event.target instanceof Element
      ? event.target.closest('[data-entity="drum-ruler"]')
      : null;
    if (!surface || !root.contains(surface) || event.button !== 0) return;
    event.preventDefault();
    const tick = rulerTickFromClientX(event.clientX);
    rulerDrag = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startTick: tick,
      currentTick: tick,
      moved: false,
      surface
    };
    try { surface.setPointerCapture?.(event.pointerId); } catch {}
  });

  root.addEventListener("pointermove", (event) => {
    if (selectionDrag && selectionDrag.pointerId === event.pointerId) {
      selectionDrag.currentClientX = event.clientX;
      selectionDrag.currentClientY = event.clientY;
      selectionDrag.moved ||= Math.hypot(event.clientX - selectionDrag.startClientX,
        event.clientY - selectionDrag.startClientY) >= 3;
      updateSelectionRect(selectionDrag);
      return;
    }
    if (!rulerDrag || rulerDrag.pointerId !== event.pointerId) return;
    const distance = Math.abs(event.clientX - rulerDrag.startClientX);
    rulerDrag.currentTick = rulerTickFromClientX(event.clientX);
    if (distance >= 3) rulerDrag.moved = true;
    if (rulerDrag.moved && rulerDrag.startTick !== rulerDrag.currentTick) {
      setRangeVisual(normalizeDrumPlaybackRange(rulerDrag.startTick, rulerDrag.currentTick), "preview");
    } else {
      setRangeVisual(null, "preview");
    }
  });

  root.addEventListener("pointerup", (event) => {
    finishRulerDrag(event.pointerId, false, event.clientX);
    finishSelectionDrag(event.pointerId, false, event.clientX, event.clientY);
  });
  root.addEventListener("pointercancel", (event) => {
    finishRulerDrag(event.pointerId, true);
    finishSelectionDrag(event.pointerId, true);
  });
  root.addEventListener("lostpointercapture", (event) => {
    finishRulerDrag(event.pointerId, true);
    finishSelectionDrag(event.pointerId, true);
  });

  function render(song, state = {}, songEndTick = drumGridEndTick(song)) {
    // Match the 44px cell rules in responsive.css.
    currentTouchSized = typeof matchMedia === 'function' && matchMedia('(pointer: coarse), (width < 68rem)').matches;
    currentZoom = Number.isFinite(state.editor?.zoom) ? state.editor.zoom : 1;
    const projection = projectDrumGrid(song, {
      snap: state.editor?.snap ?? "1/8",
      minimumVisibleBars: 4
    });
    currentProjection = projection;
    currentTool = state.editor?.tool === "draw" ? "draw" : "select";
    currentSnap = state.editor?.snap ?? "1/8";
    currentSongEndTick = Number.isFinite(songEndTick) ? Math.max(0, songEndTick) : projection.endTick;
    currentPlayback = state.playback ?? currentPlayback;
    selectedHitIds = Array.isArray(state.selectedPercussionHitIds) ? [...state.selectedPercussionHitIds] : [];
    primarySelectedHitId = selectedHitIds.at(-1) ?? null;
    lastRangeSignature = null;
    root.dataset.tool = currentTool;
    currentStep = null;
    if (selectionDrag) cancelSelectionDrag();
    if (rulerDrag) finishRulerDrag(rulerDrag.pointerId, true);
    const restoreCellFocus = Boolean(cellFromTarget(document.activeElement));
    cellButtons.clear();
    cellTabStop = null;
    root.replaceChildren();
    root.style.position = "relative";
    root.style.setProperty("--drum-column-count", String(projection.columns.length));

    const corner = makeElement("div", "drum-grid-corner", translate("drumsPieceHeading"));
    corner.dataset.entity = "drum-row-label";
    root.append(corner);

    const ruler = makeElement("button", "drum-grid-ruler-surface");
    ruler.type = "button";
    ruler.dataset.entity = "drum-ruler";
    ruler.dataset.focusKey = "drum-ruler";
    ruler.setAttribute("role", "slider");
    ruler.setAttribute("tabindex", "0");
    ruler.setAttribute("aria-orientation", "horizontal");
    ruler.setAttribute("aria-label", translate("drumsRulerLabel"));
    ruler.setAttribute("aria-valuemin", "0");
    ruler.setAttribute("aria-valuemax", String(currentSongEndTick));
    ruler.setAttribute("aria-valuenow", String(currentPlayback.currentTick ?? 0));
    ruler.setAttribute("aria-valuetext", translate("drumsRulerValue", { tick: currentPlayback.currentTick ?? 0 }));
    ruler.title = translate("drumsRulerLabel");

    for (const tick of projection.columns) {
      const header = makeElement("div", "drum-grid-step");
      header.dataset.tick = String(tick);
      const isBar = tick % projection.barTicks === 0;
      const isBeat = tick % projection.beatTicks === 0;
      header.dataset.bar = String(isBar);
      header.dataset.beat = String(isBeat);
      header.textContent = isBar
        ? String(Math.floor(tick / projection.barTicks) + 1)
        : isBeat
          ? "•"
          : "";
      ruler.append(header);
    }

    const rulerRange = makeElement("span", "drum-ruler-range");
    rulerRange.setAttribute("aria-hidden", "true");
    rulerRange.hidden = true;
    const rulerPlayhead = makeElement("span", "drum-ruler-playhead");
    rulerPlayhead.setAttribute("aria-hidden", "true");
    ruler.append(rulerRange, rulerPlayhead);
    root.append(ruler);

    for (const piece of projection.kit.pieces) {
      const label = makeElement("div", "drum-row-label");
      label.dataset.entity = "drum-row-label";
      label.dataset.pieceId = piece.id;
      const pieceName = makeElement("span", "drum-row-piece-name", piece.name);
      label.append(pieceName);
      const channelId = `percussion:${projection.track?.id ?? ""}:${piece.id}`;
      const mix = state.mix?.channels?.[channelId] ?? { mute: false, solo: false };
      for (const flag of ["mute", "solo"]) {
        const button = makeElement("button", "instrument-mix-button drum-row-mix-button", translate(flag === "mute" ? "mixMuteShort" : "mixSoloShort"));
        button.type = "button";
        button.dataset.channelId = channelId;
        button.dataset.mixFlag = flag;
        button.dataset.action = flag === "mute" ? "toggle-instrument-mute" : "toggle-instrument-solo";
        button.dataset.focusKey = `mix:${channelId}:${flag}`;
        button.disabled = !projection.track;
        button.dataset.active = String(mix[flag] === true);
        button.setAttribute("aria-label", translate(flag === "mute" ? "mixMutePieceAria" : "mixSoloPieceAria", { piece: piece.name }));
        button.setAttribute("title", button.getAttribute("aria-label"));
        button.setAttribute("aria-pressed", String(mix[flag] === true));
        label.append(button);
      }
      const slider = makeElement("input", "instrument-volume drum-row-volume");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.step = "1";
      slider.value = String(Math.round((mix.volume ?? 1) * 100));
      slider.disabled = !projection.track;
      slider.dataset.channelVolume = "true";
      slider.dataset.channelId = channelId;
      slider.dataset.volumePiece = piece.name;
      slider.dataset.focusKey = `mix:${channelId}:volume`;
      const volumeLabel = translate("mixVolumeAria", { piece: piece.name, percent: Number(slider.value) });
      slider.setAttribute("aria-label", volumeLabel);
      slider.title = volumeLabel;
      label.append(slider);
      root.append(label);

      for (const tick of projection.columns) {
        const hits = projection.cells.get(cellKey(piece.id, tick)) ?? [];
        const hit = hits[0] ?? null;
        const button = makeElement("button", "drum-cell");
        button.type = "button";
        button.tabIndex = -1;
        button.dataset.entity = "drum-cell";
        button.dataset.pieceId = piece.id;
        button.dataset.tick = String(tick);
        button.dataset.focusKey = `drum-cell:${piece.id}:${tick}`;
        button.dataset.bar = String(tick % projection.barTicks === 0);
        button.dataset.beat = String(tick % projection.beatTicks === 0);
        button.dataset.hit = String(Boolean(hit));
        button.dataset.selected = String(Boolean(hit && hits.some((candidate) => selectedHitIds.includes(candidate.hitId))));
        button.setAttribute("aria-pressed", button.dataset.selected);
        button.setAttribute("aria-label", hit
          ? translate(hits.length > 1 ? "drumsMultiHitCellLabel" : "drumsHitCellLabel", {
              piece: piece.name,
              tick: hit.startTick,
              velocity: hit.velocity,
              count: hits.length
            })
          : translate(currentTool === "draw" ? "drumsEmptyCellDrawLabel" : "drumsEmptyCellSelectLabel", { piece: piece.name, tick }));
        if (hit) {
          button.dataset.hitId = hit.hitId;
          button.dataset.hitIds = hits.map((candidate) => candidate.hitId).join(",");
          button.dataset.trackId = hit.trackId;
          button.dataset.velocity = String(hit.velocity);
          button.dataset.timingOffset = String(hit.timingOffset);
          button.dataset.hitCount = String(hits.length);
          button.style.setProperty("--hit-strength", String(clamp(hit.velocity / 127, 0.12, 1)));
          const marker = makeElement("span", "drum-hit-marker");
          marker.setAttribute("aria-hidden", "true");
          button.append(marker);
          if (hits.length > 1) {
            const count = makeElement("span", "drum-hit-count", String(hits.length));
            count.setAttribute("aria-hidden", "true");
            button.append(count);
          }
          if (hit.timingOffset !== 0) {
            const offset = makeElement("span", "drum-hit-offset", hit.timingOffset > 0 ? "›" : "‹");
            offset.setAttribute("aria-hidden", "true");
            button.append(offset);
          }
        }
        cellButtons.set(cellKey(piece.id, tick), button);
        root.append(button);
      }
    }
    const piece = projection.kit.pieces.find(({ id }) => id === cellLocation?.pieceId) ?? projection.kit.pieces[0];
    const nearestColumn = clamp(Math.round((cellLocation?.tick ?? 0) / projection.snapTicks), 0, projection.columns.length - 1);
    if (piece) setCellTabStop(cellButtons.get(cellKey(piece.id, projection.columns[nearestColumn])));

    const bodyRange = makeElement("div", "drum-playback-range");
    bodyRange.setAttribute("aria-hidden", "true");
    bodyRange.hidden = true;
    const playheadLine = makeElement("div", "drum-playhead-line");
    playheadLine.setAttribute("aria-hidden", "true");
    const selectionRect = makeElement("div", "drum-selection-rect");
    selectionRect.setAttribute("aria-hidden", "true");
    selectionRect.hidden = true;
    root.append(bodyRange, playheadLine, selectionRect);
    syncStepWidth();
    updatePlayback(currentPlayback, { songEndTick: currentSongEndTick });
    syncFrozenDrumGutter();
    if (restoreCellFocus) focusCell(cellTabStop);

    return projection;
  }

  if (typeof ResizeObserver === "function" && root.parentElement) {
    new ResizeObserver(syncStepWidth).observe(root.parentElement);
  }

  function updatePlayback(playback = {}, { followMode = "none", songEndTick = currentSongEndTick } = {}) {
    if (!currentProjection || !currentProjection.columns.length) return;
    currentPlayback = playback;
    if (Number.isFinite(songEndTick)) currentSongEndTick = Math.max(0, songEndTick);
    const tick = clamp(Number.isFinite(playback.currentTick) ? playback.currentTick : 0, 0, currentSongEndTick);
    const ruler = root.querySelector('[data-entity="drum-ruler"]');
    if (ruler) {
      ruler.setAttribute("aria-valuemax", String(currentSongEndTick));
      ruler.setAttribute("aria-valuenow", String(tick));
      ruler.setAttribute("aria-valuetext", translate("drumsRulerValue", { tick }));
    }
    updateCanonicalRange(playback);
    syncPlayhead(tick);
    const index = clamp(Math.floor(tick / currentProjection.snapTicks), 0, currentProjection.columns.length - 1);
    const nextStep = currentProjection.columns[index];
    if (nextStep !== currentStep) {
      for (const element of root.querySelectorAll('[data-current-step="true"]')) element.dataset.currentStep = "false";
      for (const element of root.querySelectorAll(`[data-tick="${nextStep}"]`)) element.dataset.currentStep = "true";
      currentStep = nextStep;
    }
    if (followMode !== "none" && playback.status === "playing") {
      const scrollContainer = root.parentElement;
      const timelineGeometry = measureTimelineGeometry();
      const playheadX = drumTimelineTickToX(tick, timelineGeometry);
      if (scrollContainer?.clientWidth > 0 && timelineGeometry.columnWidth > 0 && root.getBoundingClientRect) {
        // Projection boleh menyisakan padding sampai ujung birama, tetapi follow
        // berhenti pada akhir canonical song supaya playhead masih bergerak ke
        // kanan setelah viewport mencapai ujung musik sebenarnya.
        const gridWidth = scrollContainer.scrollWidth ?? root.scrollWidth ?? 0;
        const contentWidth = Math.min(gridWidth, drumTimelineTickToX(currentSongEndTick, timelineGeometry));
        const scrollGeometry = {
          playheadX,
          playheadWidth: 0,
          viewportWidth: scrollContainer.clientWidth,
          gutterWidth: timelineGeometry.gutterWidth,
          contentWidth,
          scrollLeft: scrollContainer.scrollLeft
        };
        scrollContainer.scrollLeft = followMode === "nearest"
          ? nearestScrollLeft(scrollGeometry)
          : centeredScrollLeft(scrollGeometry);
        syncFrozenDrumGutter();
      }
    }
  }

  function getProjection() {
    return currentProjection;
  }

  function getSelectedHit() {
    if (selectedHitIds.length !== 1) return null;
    const hitId = selectedHitIds[0];
    return currentProjection?.track?.events.some((hit) => hit.id === hitId)
      ? { trackId: currentProjection.track.id, hitId }
      : null;
  }

  function getSelectedHitIds() { return [...selectedHitIds]; }

  return Object.freeze({
    render,
    updatePlayback,
    getProjection,
    getSelectedHit,
    getSelectedHitIds,
    selectHits: (hitIds) => selectHits(hitIds)
  });
}
