// Editor shell: stages, hints, tooltips, dialogs, the library and the status bar.

import { GROUNDS, HINTS, LIBRARY_MAPS, MAP_SIZES, NEW_MAP_GROUNDS, PROBLEMS, STAGES, WATER, icon } from './data.js';
import { createMapView } from './map-view.js';
import { setupTerrain } from './terrain.js';

const ZOOM_STEPS = [50, 75, 100, 150, 200];
const DEFAULT_ZOOM_INDEX = 2;
const SAVE_DELAY_MS = 900;
const TOAST_MS = 3200;
const TIP_GAP_PX = 6;
const LIBRARY_HASH = 'moje-mapy';
const TERRAIN_STAGE = 'terrain';
const CHECK_STAGE = 'check';
const ANCHOR_CELLS = 9;
const ANCHOR_COLUMNS = 3;
const ANCHOR_CENTRE = 4;
const RESIZE_FROM = 200;
const OVERLAY_KEYS = ['grid', 'heights', 'passability', 'territories'];

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const app = $('#app');
const errorCount = PROBLEMS.filter((problem) => problem.level === 'error').length;
const warningCount = PROBLEMS.length - errorCount;

// The game sets its chrome art on the HUD root the same way; a URL in a custom property would
// otherwise resolve against the stylesheet that uses it.
const SURFACE_ART = new URL('../../../../packages/app/src/assets/ui/foundation/surface.png', import.meta.url);
app.style.setProperty('--on-surface', `url("${SURFACE_ART.href}")`);

for (const slot of $$('[data-icon]')) slot.innerHTML = icon(slot.dataset.icon);

let terrain;
const view = createMapView({
  canvas: $('#map'),
  minimap: $('#minimap'),
  grounds: GROUNDS,
  water: WATER,
  onCursor: (cell) => {
    $('#cursor').textContent = cell === null ? '-' : `${cell.c}, ${cell.r}`;
  },
  onChange: (history) => {
    $('#undo').disabled = !history.canUndo;
    $('#redo').disabled = !history.canRedo;
    showSaving();
  },
  onSelection: (size) => terrain?.onSelection(size),
  onPick: (picked) => terrain.onPick(picked),
});
terrain = setupTerrain({ view, toast });

// ---------- stages and first-run hints ----------
const dismissedHints = new Set();
let stage = TERRAIN_STAGE;

$('#stages').innerHTML = STAGES.map((entry, index) => {
  const seal = entry.id === CHECK_STAGE && errorCount > 0 ? '<i class="on-seal on-seal--danger"></i>' : '';
  return `<button type="button" class="on-tab" role="tab" data-stage="${entry.id}"><span class="ed-stage-number">${index + 1}</span>${entry.label}${seal}</button>`;
}).join('');
for (const tab of $$('[data-stage]')) tab.addEventListener('click', () => selectStage(tab.dataset.stage));

function selectStage(id) {
  stage = id;
  for (const tab of $$('[data-stage]')) tab.setAttribute('aria-selected', String(tab.dataset.stage === id));
  for (const panel of $$('[data-stage-panel]')) panel.hidden = panel.dataset.stagePanel !== id;
  terrain.setActive(id === TERRAIN_STAGE);
  if (id !== CHECK_STAGE) view.setMarker(null);
  showHint();
  history.replaceState(null, '', `#${id}`);
}

function showHint() {
  $('#hint').hidden = dismissedHints.has(stage);
  $('#hint-text').textContent = HINTS[stage];
}

onAction('dismiss-hint', () => {
  dismissedHints.add(stage);
  showHint();
});
onAction('hints', () => {
  dismissedHints.clear();
  showHint();
});

function onAction(name, handler) {
  for (const control of $$(`[data-action="${name}"]`)) control.addEventListener('click', handler);
}

// ---------- status bar, view toggles, save state ----------
let zoomIndex = DEFAULT_ZOOM_INDEX;
let saveTimer = 0;
let toastTimer = 0;

$('#problem-count').innerHTML = `<i class="on-seal ${errorCount > 0 ? 'on-seal--danger' : 'on-seal--warn'}"></i>${plural(errorCount, 'błąd', 'błędy', 'błędów')}, ${plural(warningCount, 'uwaga', 'uwagi', 'uwag')}`;
$('#problem-count').addEventListener('click', () => selectStage(CHECK_STAGE));
$('#undo').addEventListener('click', view.undo);
$('#redo').addEventListener('click', view.redo);
$('#zoom-in').addEventListener('click', () => stepZoom(1));
$('#zoom-out').addEventListener('click', () => stepZoom(-1));
for (const toggle of $$('[data-overlay]')) toggle.addEventListener('click', () => toggleOverlay(toggle));

function plural(count, one, few, many) {
  const lastTwo = count % 100;
  const last = count % 10;
  if (count === 1) return `1 ${one}`;
  return `${count} ${last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many}`;
}

function stepZoom(direction) {
  zoomIndex = Math.max(0, Math.min(ZOOM_STEPS.length - 1, zoomIndex + direction));
  $('#zoom').textContent = `${ZOOM_STEPS[zoomIndex]}%`;
  view.setZoom(ZOOM_STEPS[zoomIndex] / 100);
}

function toggleOverlay(toggle) {
  const on = toggle.getAttribute('aria-pressed') !== 'true';
  toggle.setAttribute('aria-pressed', String(on));
  view.setOverlay(toggle.dataset.overlay, on);
  const shown = $$('[data-overlay][aria-pressed="true"]').map((button) => button.dataset.overlay);
  for (const row of $$('#legend li')) row.hidden = !shown.includes(row.dataset.for);
  $('#legend').hidden = $$('#legend li:not([hidden])').length === 0;
}

function showSaving() {
  const state = $('#save-state');
  state.dataset.state = 'saving';
  state.lastElementChild.textContent = 'Zapisywanie...';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    state.dataset.state = 'saved';
    state.lastElementChild.textContent = 'Zapisano';
  }, SAVE_DELAY_MS);
}

function toast(message) {
  const box = $('#toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidden = true;
  }, TOAST_MS);
}
for (const control of $$('[data-mock]')) control.addEventListener('click', () => toast(`Makieta: ${control.dataset.mock}`));

// ---------- check stage ----------
$('#check-summary').textContent = `${plural(errorCount, 'błąd blokuje', 'błędy blokują', 'błędów blokuje')} eksport, ${plural(warningCount, 'uwaga', 'uwagi', 'uwag')}.`;
$('#problems').innerHTML = PROBLEMS.map(
  (problem, index) => `<li><button type="button" data-problem="${index}"><i class="on-seal ${problem.level === 'error' ? 'on-seal--danger' : 'on-seal--warn'}"></i><span>${problem.text}</span><small>${problem.level === 'error' ? 'Błąd' : 'Uwaga'} · etap ${problem.stage}</small></button></li>`,
).join('');
for (const row of $$('[data-problem]')) {
  row.addEventListener('click', () => {
    for (const other of $$('[data-problem]')) other.setAttribute('aria-current', String(other === row));
    const { cell } = PROBLEMS[Number(row.dataset.problem)];
    view.setMarker(cell);
    if (cell === null) toast('Makieta: ta pozycja otworzy etap Teksty na brakującym polu.');
  });
}

// ---------- dialogs ----------
function openDialog(name) {
  $('#scrim').hidden = false;
  for (const dialog of $$('[data-dialog]')) dialog.hidden = dialog.dataset.dialog !== name;
}
function closeDialog() {
  $('#scrim').hidden = true;
}
for (const control of $$('[data-open-dialog]')) control.addEventListener('click', () => openDialog(control.dataset.openDialog));
for (const control of $$('[data-close-dialog]')) control.addEventListener('click', closeDialog);

// Resize: the anchor says which part of the present map stays where it is.
$('#resize-anchor').innerHTML = Array.from({ length: ANCHOR_CELLS }, (_, index) => `<button type="button" data-anchor="${index}" aria-pressed="${index === ANCHOR_CENTRE}" aria-label="Kotwica ${index + 1}"></button>`).join('');
for (const cell of $$('[data-anchor]')) {
  cell.addEventListener('click', () => {
    for (const other of $$('[data-anchor]')) other.setAttribute('aria-pressed', String(other === cell));
    describeResize();
  });
}
for (const input of [$('#resize-width'), $('#resize-height')]) input.addEventListener('input', describeResize);
describeResize();

function describeResize() {
  const anchor = Number($('[data-anchor][aria-pressed="true"]').dataset.anchor);
  const sides = [
    { delta: Number($('#resize-width').value) - RESIZE_FROM, where: ['z prawej strony', 'po równo z lewej i prawej', 'z lewej strony'][anchor % ANCHOR_COLUMNS] },
    { delta: Number($('#resize-height').value) - RESIZE_FROM, where: ['u dołu', 'po równo u góry i u dołu', 'u góry'][Math.floor(anchor / ANCHOR_COLUMNS)] },
  ];
  const parts = sides.filter((side) => side.delta !== 0).map((side) => `${side.delta > 0 ? 'urośnie' : 'zostanie przycięta'} o ${Math.abs(side.delta)} pól ${side.where}`);
  const cropped = sides.some((side) => side.delta < 0);
  $('#resize-summary').textContent =
    parts.length === 0 ? 'Rozmiar się nie zmienia.' : `Mapa ${parts.join(' i ')}.${cropped ? ' Przycięcie usuwa teren i obiekty poza nową granicą.' : ''}`;
}

// ---------- library and new map ----------
const maps = LIBRARY_MAPS.map((map) => ({ ...map }));
let deleteIndex = -1;

function renderLibrary() {
  $('#library-grid').innerHTML = maps.map((map, index) => {
    const state = map.errors > 0 ? ['on-seal--danger', plural(map.errors, 'błąd', 'błędy', 'błędów')] : map.warnings > 0 ? ['on-seal--warn', plural(map.warnings, 'uwaga', 'uwagi', 'uwag')] : ['', 'gotowa do gry'];
    const blocked = map.errors > 0 ? ' disabled data-tip="Najpierw popraw błędy w etapie Sprawdzenie"' : '';
    return `<article class="ed-card">
      <div class="ed-card__thumb" style="--hue:${map.hue}" title="Miejsce na minimapę"><i></i></div>
      <h3>${map.name}</h3>
      <p>${map.size} · ${map.players === 0 ? 'bez graczy' : `graczy: ${map.players}`} · ${map.changed}</p>
      <p><i class="on-seal ${state[0]}"></i>${state[1]}</p>
      <div class="ed-card__actions">
        <button type="button" class="on-button on-button--primary" data-card="open" data-index="${index}">Otwórz</button>
        <button type="button" class="on-button" data-card="duplicate" data-index="${index}">Powiel</button>
        <button type="button" class="on-button" data-card="export" data-index="${index}"${blocked}>Eksport zip</button>
        <button type="button" class="on-button ed-danger" data-card="delete" data-index="${index}">Usuń</button>
      </div></article>`;
  }).join('');
}

$('#library-grid').addEventListener('click', (event) => {
  const control = event.target.closest('[data-card]');
  if (control === null || control.disabled) return;
  const index = Number(control.dataset.index);
  const map = maps[index];
  if (control.dataset.card === 'open') {
    $('#map-name').value = map.name;
    $('#map-size').textContent = map.size;
    setLibrary(false);
  }
  if (control.dataset.card === 'duplicate') {
    maps.splice(index + 1, 0, { ...map, name: `${map.name} (kopia)`, changed: 'przed chwilą' });
    renderLibrary();
  }
  if (control.dataset.card === 'export') toast(`Makieta: plik „${map.name}.zip” trafi do pobranych.`);
  if (control.dataset.card === 'delete') {
    deleteIndex = index;
    $('#delete-name').textContent = map.name;
    openDialog('delete');
  }
});
$('#delete-confirm').addEventListener('click', () => {
  maps.splice(deleteIndex, 1);
  renderLibrary();
  closeDialog();
});

function setLibrary(open) {
  $('#library').hidden = !open;
  hideTip();
  history.replaceState(null, '', `#${open ? LIBRARY_HASH : stage}`);
}
onAction('library', () => setLibrary(true));
onAction('close-library', () => setLibrary(false));

$('#new-sizes').innerHTML = MAP_SIZES.map(
  (size, index) => `<button type="button" class="ed-tool" data-size="${size.id}" aria-pressed="${index === 1}">${size.label}<small>${size.cells > 0 ? `${size.cells} x ${size.cells} · ` : ''}${size.note}</small></button>`,
).join('');
$('#new-grounds').innerHTML = GROUNDS.filter((ground) => NEW_MAP_GROUNDS.includes(ground.id))
  .map((ground, index) => `<button type="button" class="ed-swatch" data-new-ground="${ground.id}" aria-pressed="${index === 0}"><i style="background:${ground.colour}"></i>${ground.label}</button>`)
  .join('');
for (const group of [$('#new-sizes'), $('#new-grounds')]) {
  group.addEventListener('click', (event) => {
    const choice = event.target.closest('button');
    if (choice === null) return;
    for (const other of group.children) other.setAttribute('aria-pressed', String(other === choice));
    $('#new-custom').hidden = $('[data-size][aria-pressed="true"]').dataset.size !== 'custom';
  });
}
$('#new-create').addEventListener('click', () => {
  const size = MAP_SIZES.find((entry) => entry.id === $('[data-size][aria-pressed="true"]').dataset.size);
  const cells = size.cells > 0 ? size.cells : Number($('#new-custom input').value);
  view.nominalSize = cells;
  view.reset($('[data-new-ground][aria-pressed="true"]').dataset.newGround);
  $('#map-name').value = $('#new-name').value;
  $('#map-size').textContent = `${cells} x ${cells}`;
  dismissedHints.clear();
  closeDialog();
  setLibrary(false);
  selectStage(TERRAIN_STAGE);
});

// ---------- sub-map menu ----------
$('#submap-button').addEventListener('click', (event) => {
  const menu = $('#submap-menu');
  menu.hidden = !menu.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!menu.hidden));
  event.stopPropagation();
});
document.addEventListener('click', () => {
  $('#submap-menu').hidden = true;
});

// ---------- tooltips ----------
const tip = $('#tip');
function hideTip() {
  tip.hidden = true;
}
document.addEventListener('mouseover', (event) => {
  const target = event.target.closest?.('[data-tip]');
  if (target === null || target === undefined) return hideTip();
  const key = target.dataset.key;
  tip.innerHTML = `<span>${target.dataset.tip}</span>${key === undefined ? '' : `<kbd class="on-key">${key}</kbd>`}`;
  tip.hidden = false;
  // The shell may be scaled, so screen rectangles are converted to its own pixels.
  const frame = app.getBoundingClientRect();
  const scale = frame.width / app.offsetWidth;
  const box = target.getBoundingClientRect();
  const below = (box.bottom - frame.top) / scale + TIP_GAP_PX;
  const fitsBelow = below + tip.offsetHeight < app.offsetHeight;
  const left = (box.left - frame.left) / scale;
  tip.style.top = `${fitsBelow ? below : (box.top - frame.top) / scale - TIP_GAP_PX - tip.offsetHeight}px`;
  tip.style.left = `${Math.max(TIP_GAP_PX, Math.min(left, app.offsetWidth - tip.offsetWidth - TIP_GAP_PX))}px`;
});
document.addEventListener('mousedown', hideTip);

// ---------- keyboard ----------
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!$('#scrim').hidden) return closeDialog();
    if (!$('#library').hidden) return setLibrary(false);
    return view.clearTransient();
  }
  const typing = event.target.matches('input:not([type="range"]), textarea');
  if (typing || !$('#scrim').hidden || !$('#library').hidden) return;
  const command = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  let handled = true;
  if (command && key === 'z') view.undo();
  else if (command && key === 'y') view.redo();
  else if (!command && (key === '+' || key === '=')) stepZoom(1);
  else if (!command && key === '-') stepZoom(-1);
  else if (!command && OVERLAY_KEYS[Number(key) - 1] !== undefined) toggleOverlay($(`[data-overlay="${OVERLAY_KEYS[Number(key) - 1]}"]`));
  else handled = terrain.handleKey(event);
  if (handled) event.preventDefault();
});

// ---------- start ----------
renderLibrary();
const start = location.hash.slice(1);
selectStage(STAGES.some((entry) => entry.id === start) ? start : TERRAIN_STAGE);
if (start === LIBRARY_HASH) setLibrary(true);
