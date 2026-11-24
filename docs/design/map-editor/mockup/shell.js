// Editor shell: stages and their two layouts, the status bar, undo, keys and the map pane.

import { GROUNDS, HINTS, STAGES, WATER, icon, plural } from './data.js';
import { closePopovers, closeTopLayer, isLayerOpen, setMouseLine, toast } from './feedback.js';
import { history } from './history.js';
import { setupCheck } from './check.js';
import { setupMarks } from './map-marks.js';
import { createMapView } from './map-view.js';
import { collectProblems, countProblems, stageState } from './problems.js';
import { setupRules } from './rules-list.js';
import { setupScreens } from './screens.js';
import { bus, loadBlank, loadDemo, project } from './state.js';
import { setupTerrain } from './terrain.js';

const SAVE_DELAY_MS = 900;
const PAN_STEP_PX = 80;
const MIN_MAP_PANE_PX = 260;
const MIN_WORKSPACE_PX = 620;
const DEFAULT_MAP_PANE_SHARE = 0.3;
const PANE_KEY_STEP_PX = 40;
const MINIMAP_SIZES = [
  ['s', 'mała'],
  ['m', 'średnia'],
  ['l', 'duża'],
];
const STATE_WORDS = { empty: 'jeszcze nic', started: 'zaczęty', warnings: 'do sprawdzenia', blocking: 'blokuje grę' };

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const app = $('#app');

// The game sets its chrome art on the HUD root the same way; a URL in a custom property would
// otherwise resolve against the stylesheet that uses it.
const SURFACE_ART = new URL('../../../../packages/app/src/assets/ui/foundation/surface.png', import.meta.url);
app.style.setProperty('--on-surface', `url("${SURFACE_ART.href}")`);
for (const slot of $$('[data-icon]')) slot.innerHTML = icon(slot.dataset.icon);

let stage = 'terrain';
let trackRoute = false;
const paneOpen = { rules: true, texts: false };
const seenHints = new Set();
const modules = {};

const view = createMapView({
  canvas: $('#map'),
  minimap: $('#minimap'),
  kinds: [...GROUNDS, ...WATER],
  onCursor: (node) => ($('#cursor').textContent = node === null ? '-' : `${node.x}, ${node.y}`),
  onZoom: (percent) => ($('#zoom-value').textContent = `${percent}%`),
});
const marks = setupMarks(view);

// What a click does when the stage has no tool of its own: it selects. A thing that belongs to
// another stage opens that stage (SPEC "Editing behaviour").
const selectInteraction = {
  cursor: 'default',
  move: (point) => ($('#map').style.cursor = marks.hit(point) === null ? 'default' : 'pointer'),
  down: (point) => followHit(marks.hit(point)),
};

function followHit(hit) {
  if (hit === null) return false;
  if (hit.stage !== stage) {
    setStage(hit.stage);
    toast(`${hit.name}: to należy do etapu ${labelOf(hit.stage)}, więc edytor go otworzył.`);
  }
  modules[hit.stage]?.select?.(hit);
  return true;
}

const ctx = {
  view,
  marks,
  stage: () => stage,
  setStage,
  refresh,
  followHit,
  selectInteraction,
  setMouse: setMouseLine,
  // Records one undo step: call before the change, then call the result after it.
  record: (label, capture, restore) => history.begin(label, stage, capture, restore),
  openMap,
  setPane,
  openHints() {
    seenHints.clear();
    setStage(stage);
  },
};
const labelOf = (id) => STAGES.find((candidate) => candidate.id === id).label;

modules.terrain = setupTerrain(ctx);
modules.rules = setupRules(ctx);
modules.check = setupCheck(ctx);
modules.players = { select: (hit) => highlightPlayer(hit.player?.n), focus: (what) => highlightPlayer(Number(what.split('-')[1])) };
modules.texts = { focus: () => $('#missing-texts').scrollIntoView({ block: 'center' }) };
const screens = setupScreens(ctx);

// ---------- stages ----------
$('#stages').innerHTML = STAGES.map((item) => `<button type="button" class="on-tab" role="tab" data-action="stage" data-stage="${item.id}" aria-selected="false" tabindex="-1"><span class="ed-mark" data-state="empty"></span><span>${item.label}</span></button>`).join('');

function setStage(id, { focus = null } = {}) {
  closePopovers();
  stage = id;
  const layout = STAGES.find((item) => item.id === id).layout;
  app.dataset.stage = id;
  app.dataset.layout = layout;
  for (const tab of $$('#stages .on-tab')) {
    const selected = tab.dataset.stage === id;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const panel of $$('[data-stage-panel]')) panel.hidden = panel.dataset.stagePanel !== id;
  if (layout === 'wide') setPane(paneOpen[id]);
  marks.showRuleMarks = id === 'rules';
  marks.problem = null;
  marks.ring = null;
  $('#hint').hidden = layout === 'wide' || seenHints.has(id);
  $('#hint-text').textContent = HINTS[id];
  if (modules[id]?.activate) modules[id].activate();
  else {
    view.setInteraction(selectInteraction);
    setMouseLine('zaznacza');
  }
  if (focus !== null) modules[id]?.focus?.(focus);
  if (trackRoute) window.history.replaceState(null, '', `#${project.demo ? 'fiord' : project.kind === 'scenario' ? 'pusta-scenariusz' : 'pusta'}/${id}`);
  view.invalidate();
}

function highlightPlayer(n) {
  for (const row of $$('#player-list .ed-seat')) row.toggleAttribute('data-current', Number(row.dataset.player) === n);
  $(`#player-list [data-player="${n}"]`)?.scrollIntoView({ block: 'nearest' });
}

// ---------- the map pane of the wide layout ----------
function setPane(open) {
  paneOpen[stage] = open;
  app.dataset.pane = open ? 'open' : 'closed';
  for (const label of $$('[data-pane-label]')) label.textContent = open ? 'Schowaj mapę' : 'Pokaż mapę';
  view.invalidate();
}

function setPaneWidth(pixels) {
  const limit = app.offsetWidth - MIN_WORKSPACE_PX;
  app.style.setProperty('--ed-map-pane', `${Math.max(MIN_MAP_PANE_PX, Math.min(pixels, limit))}px`);
}
setPaneWidth(app.offsetWidth * DEFAULT_MAP_PANE_SHARE);

const splitter = $('#splitter');
splitter.addEventListener('pointerdown', (event) => {
  splitter.setPointerCapture(event.pointerId);
  splitter.dataset.dragging = 'true';
});
splitter.addEventListener('pointermove', (event) => {
  if (splitter.dataset.dragging !== 'true') return;
  const frame = app.getBoundingClientRect();
  setPaneWidth(((frame.right - event.clientX) * app.offsetWidth) / frame.width);
});
splitter.addEventListener('pointerup', () => delete splitter.dataset.dragging);
splitter.addEventListener('dblclick', () => setPane(false));
splitter.addEventListener('keydown', (event) => {
  const direction = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
  if (direction !== undefined) setPaneWidth($('#view').offsetWidth + direction * PANE_KEY_STEP_PX);
  if (event.key === 'Enter') setPane(false);
});

// ---------- tabs, status bar and save state ----------
let refreshQueued = false;
function refresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    const problems = collectProblems();
    for (const tab of $$('#stages .on-tab')) {
      const { state, count } = stageState(tab.dataset.stage, problems);
      const mark = tab.firstElementChild;
      mark.dataset.state = state;
      mark.innerHTML = count > 0 ? String(count) : state === 'started' ? icon('check') : '';
      tab.dataset.tip = `${labelOf(tab.dataset.stage)}: ${STATE_WORDS[state]}${count > 0 ? ` (${count})` : ''}`;
      tab.setAttribute('aria-label', tab.dataset.tip);
    }
    const total = countProblems(problems);
    const summary = $('#problem-summary');
    const words = [];
    if (total.blocking > 0) words.push(`${total.blocking} ${plural(total.blocking, 'problem blokuje', 'problemy blokują', 'problemów blokuje')} grę`);
    if (total.warnings > 0) words.push(`${total.warnings} ${plural(total.warnings, 'uwaga', 'uwagi', 'uwag')}`);
    if (words.length === 0) words.push(total.todo > 0 ? `mapa w budowie: ${total.todo} ${plural(total.todo, 'krok', 'kroki', 'kroków')} do gry` : 'gotowa do gry');
    const state = total.blocking > 0 ? 'blocking' : total.warnings > 0 ? 'warnings' : total.todo > 0 ? 'empty' : 'started';
    summary.innerHTML = `<span class="ed-mark" data-state="${state}">${state === 'started' ? icon('check') : state === 'blocking' ? '!' : ''}</span><span>${words.join(', ')}</span>`;
    $('#map-size').textContent = `${project.cells} x ${project.cells}`;
    $('#submap').hidden = project.submaps.length === 0;
    modules.check.render(problems);
  });
}

function showSaving() {
  const state = $('#save-state');
  state.dataset.state = 'saving';
  state.lastElementChild.textContent = 'Zapisywanie…';
  clearTimeout(showSaving.timer);
  showSaving.timer = setTimeout(() => {
    state.dataset.state = 'saved';
    state.lastElementChild.textContent = 'Zapisano';
  }, SAVE_DELAY_MS);
}

history.listen(() => {
  const labels = history.labels();
  $('#undo').disabled = labels.undo === null;
  $('#redo').disabled = labels.redo === null;
  $('#undo').dataset.tip = labels.undo === null ? 'Nie ma czego cofać' : `Cofnij: ${labels.undo}`;
  $('#redo').dataset.tip = labels.redo === null ? 'Nie ma czego ponawiać' : `Ponów: ${labels.redo}`;
  showSaving();
  refresh();
});

// SPEC: undoing a change shows the stage it was made in.
function travel(direction) {
  const entry = history[direction]();
  if (entry === null) return;
  if (entry.stage !== stage) setStage(entry.stage);
  view.terrainChanged();
  bus.emit('rules');
  toast(`${direction === 'undo' ? 'Cofnięto' : 'Ponowiono'}: ${entry.label} (etap ${labelOf(entry.stage)})`);
}
$('#undo').addEventListener('click', () => travel('undo'));
$('#redo').addEventListener('click', () => travel('redo'));

// ---------- opening a map ----------
function openMap(request) {
  // The map under the first screen is not a place to come back to, so it gets no address.
  trackRoute = request.underFirstScreen !== true;
  if (request.demo) loadDemo();
  else loadBlank(request);
  history.clear();
  seenHints.clear();
  if (request.demo) view.terrain.demo(project.cells);
  else view.terrain.blank(project.cells, project.ground);
  project.started = new Set();
  marks.refreshObjects();
  $('#map-name').value = project.name;
  $('#player-list').innerHTML = project.players.map((player) => `<div class="ed-seat" data-player="${player.n}"><i style="background:${player.colour}">${player.n}</i><b>${player.name}</b><span>Plemię: ${player.tribe} · Sterowanie: ${player.control}${player.start === null ? ' · brak miejsca startu' : ''}</span></div>`).join('') || '<p class="ed-note">Nie ma jeszcze graczy.</p>';
  modules.terrain.reset();
  setStage(request.stage ?? 'terrain');
  view.terrainChanged();
  view.fit();
  refresh();
}
bus.on('rules', refresh);
bus.on('terrain', () => {
  project.started.add('terrain');
  refresh();
});

// ---------- clicks on shared controls ----------
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action], [data-layer], [data-tint], [data-zoom]');
  if (target === null) return;
  const { action, layer, tint, zoom } = target.dataset;
  if (action === 'stage') setStage(target.dataset.stage);
  if (action === 'pane') setPane(app.dataset.pane !== 'open');
  if (action === 'hint-close') {
    seenHints.add(stage);
    $('#hint').hidden = true;
  }
  if (action === 'minimap-size') cycleMinimap(target);
  if (action === 'minimap-hide') {
    $('#minimap-box').hidden = !$('#minimap-box').hidden;
    $('.ed-minimap-open').hidden = !$('#minimap-box').hidden;
  }
  if (layer !== undefined) setLayer(layer, !view.layers[layer]);
  if (tint !== undefined) setTint(view.layers.tint === tint ? null : tint);
  if (zoom !== undefined) view.zoomStep(Number(zoom));
});

function cycleMinimap(button) {
  const box = $('#minimap-box');
  const next = MINIMAP_SIZES[(MINIMAP_SIZES.findIndex(([id]) => id === box.dataset.size) + 1) % MINIMAP_SIZES.length];
  box.dataset.size = next[0];
  button.dataset.tip = `Rozmiar minimapy: ${next[1]}. Zmień rozmiar`;
  view.invalidate();
}

function setLayer(layer, on) {
  view.layers[layer] = on;
  $(`[data-layer="${layer}"]`).setAttribute('aria-pressed', String(on));
  renderLegend();
  view.invalidate();
}

// The two tints exclude each other: stacked they were unreadable.
function setTint(tint) {
  view.layers.tint = tint;
  for (const button of $$('[data-tint]')) button.setAttribute('aria-pressed', String(button.dataset.tint === tint));
  renderLegend();
  view.invalidate();
}

function renderLegend() {
  const rows = [];
  if (view.layers.tint === 'walk') rows.push('<li><i></i>bez znaku: chodzenie i budowa</li>', '<li><i data-sign="slash"></i>kreska: tylko chodzenie</li>', '<li><i data-sign="cross"></i>krzyżyk: nie do przejścia</li>');
  if (view.layers.tint === 'starts') rows.push('<li><i data-sign="ring"></i>przerywana linia: okolica startu, w środku numer gracza</li>');
  if (view.layers.flat) rows.push('<li><i data-sign="dot"></i>kropka: pole poprawione ręcznie</li>');
  if (view.layers.heights) rows.push('<li><i data-sign="light"></i>jaśniej: wyżej. Liczby od powiększenia 150%</li>');
  $('#legend').innerHTML = rows.join('');
  $('#legend').hidden = rows.length === 0;
}

$('#stages').addEventListener('keydown', (event) => {
  const direction = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (direction === undefined) return;
  const index = STAGES.findIndex((item) => item.id === stage);
  setStage(STAGES[(index + direction + STAGES.length) % STAGES.length].id);
  $('#stages [aria-selected="true"]').focus();
  event.stopPropagation();
});

$('#map-name').addEventListener('change', (event) => {
  project.name = event.target.value;
  showSaving();
});

// ---------- keys ----------
const PAN_KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

document.addEventListener('keydown', (event) => {
  const typing = event.target.matches('input, textarea, select');
  const command = event.ctrlKey || event.metaKey;
  if (event.key === 'Escape') {
    if (!closeTopLayer() && !view.cancel() && typing) event.target.blur();
    return;
  }
  if (event.key === 'F1') return void (event.preventDefault(), screens.toggleHelp());
  if (isLayerOpen() || screens.isCovering()) return;
  if (event.key === 'F5') return void (event.preventDefault(), screens.play());
  if (event.key === 'F8') return void (event.preventDefault(), modules.check.step(event.shiftKey ? -1 : 1));
  // Inside a text field Ctrl+Z belongs to the field.
  if (typing) return;
  const key = event.key.toLowerCase();
  if (command && key === 'z') return void (event.preventDefault(), travel(event.shiftKey ? 'redo' : 'undo'));
  if (command && key === 'y') return void (event.preventDefault(), travel('redo'));
  if (command && (key === '=' || key === '+')) return void (event.preventDefault(), view.zoomStep(1));
  if (command && key === '-') return void (event.preventDefault(), view.zoomStep(-1));
  // Over the map Space always pans, even when a button still has the focus from the last click.
  if (event.code === 'Space' && (view.hover !== null || !event.target.matches('button'))) return void (event.preventDefault(), view.setSpace(true));
  if (PAN_KEYS[event.key] && !event.target.closest('[role="tablist"], [role="toolbar"], [role="separator"]')) {
    event.preventDefault();
    return view.panBy(PAN_KEYS[event.key][0] * PAN_STEP_PX, PAN_KEYS[event.key][1] * PAN_STEP_PX);
  }
  if (modules[stage]?.onKey?.(event, command)) return void event.preventDefault();
  if (command) return;
  if (key === 'v') setLayer('flat', !view.layers.flat);
  if (key === 'm' && app.dataset.layout === 'wide') setPane(app.dataset.pane !== 'open');
});
document.addEventListener('keyup', (event) => {
  if (event.code !== 'Space') return;
  if (view.hover !== null) event.preventDefault();
  view.setSpace(false);
});

// ---------- start: `#fiord/rules` opens the demo map on a stage, `#pusta` a fresh skirmish ----------
const [route, routeStage] = location.hash.slice(1).split('/');
if (route === 'fiord' || route === 'moje-mapy') openMap({ demo: true, stage: STAGES.some((item) => item.id === routeStage) ? routeStage : 'terrain' });
else if (route === 'pusta' || route === 'pusta-scenariusz') openMap({ name: 'Bez nazwy', kind: route === 'pusta' ? 'skirmish' : 'scenario', cells: 120, ground: 'grass', stage: routeStage });
else {
  openMap({ name: 'Bez nazwy', kind: 'skirmish', cells: 120, ground: 'grass', underFirstScreen: true });
  screens.showFirstScreen();
}
if (route === 'moje-mapy') screens.showLibrary();
