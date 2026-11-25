// Editor shell: stages and their two layouts, the map pane, undo, keys and what every stage shares.

import { DEMO_MAPS, GROUNDS, HINTS, STAGES, WATER, icon, plural } from './data.js';
import { closePopovers, closeTopLayer, hideBanner, isLayerOpen, setMouseLine, showBanner, toast, trail } from './feedback.js';
import { history } from './history.js';
import { setupCheck } from './check.js';
import { setupMarks } from './map-marks.js';
import { setupLayers } from './map-layers.js';
import { setupOwners } from './map-owners.js';
import { createMapView } from './map-view.js';
import { setupObjects } from './objects.js';
import { setupPlayers } from './players.js';
import { collectProblems, countProblems, stageState } from './problems.js';
import { setupRules } from './rules-list.js';
import { setupSaveState } from './save-state.js';
import { setupScreens } from './screens.js';
import { TOPICS, bus, change, loadBlank, loadDemo, project, setRecorder } from './state.js';
import { setupTerrain } from './terrain.js';
import { setupTexts } from './texts.js';
import { setupViewbar } from './viewbar.js';

const PAN_STEP_PX = 80;
const MIN_MAP_PANE_PX = 260;
const MIN_WORKSPACE_PX = 620;
const DEFAULT_MAP_PANE_SHARE = 0.3;
const PANE_KEY_STEP_PX = 40;
// Under this width the map pane of the Rules stage starts closed: the list needs the room.
const PANE_OPEN_FROM_PX = 1500;
const STATE_WORDS = { empty: 'jeszcze nic', started: 'zaczęty', warnings: 'do sprawdzenia', blocking: 'blokuje grę' };
const ROUTES = { fiord: 'fiord', wyspy: 'wyspy' };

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
let trailOrigin = null;
let armedPane = null;
const paneOpen = { rules: app.offsetWidth >= PANE_OPEN_FROM_PX, texts: false, players: true };
const paneHiddenByHand = new Set();
const seenHints = new Set();
const modules = {};

const view = createMapView({
  canvas: $('#map'),
  minimap: $('#minimap'),
  kinds: [...GROUNDS, ...WATER],
  onCursor(hex) {
    $('#cursor').textContent = hex === null ? '-' : `${hex.x}, ${hex.y}`;
    $('#hex-line').textContent = hexLayers.describe(hex);
  },
  onZoom: (percent) => ($('#zoom-value').textContent = `${percent}%`),
});
const hexLayers = setupLayers(view);
const marks = setupMarks(view);
const viewbar = setupViewbar(view);
setRecorder((label, capture, restore) => history.begin(label, stage, capture, restore));

// What a click does when the stage has no tool of its own: it selects. A thing that belongs to
// another stage opens that stage (SPEC "Editing behaviour"), and the trail offers the way back.
const selectInteraction = {
  cursor: 'default',
  move: (point) => ($('#map').style.cursor = marks.hit(point) === null ? 'default' : 'pointer'),
  down: (point) => followHit(marks.hit(point)),
};

function followHit(hit) {
  if (hit === null) return false;
  if (hit.stage !== stage) {
    const from = stage;
    const memory = modules[from]?.remember?.();
    setStage(hit.stage);
    toast(`„${hit.name}” należy do etapu ${labelOf(hit.stage)}.`);
    leaveTrail(`Otwarto etap ${labelOf(hit.stage)}`, from, () => modules[from]?.recall?.(memory));
  }
  modules[hit.stage]?.select?.(hit);
  return true;
}

// One trail at a time. It leaves when the author goes back to where it points, by any way.
function leaveTrail(text, origin, restore = () => {}, actions = [], backLabel = `Wróć do: ${labelOf(origin)}`) {
  trailOrigin = origin;
  const back = () => {
    setStage(origin);
    restore();
  };
  trail.show({ text, actions: [...actions, { label: backLabel, run: back }], onClose: () => (trailOrigin = null) });
}

const ctx = {
  view,
  marks,
  stage: () => stage,
  setStage,
  setLayout,
  refresh,
  followHit,
  selectInteraction,
  setMouse: setMouseLine,
  setTint: viewbar.setTint,
  // Records one undo step: call before the change, then call the result after it.
  record: (label, capture, restore) => history.begin(label, stage, capture, restore),
  change,
  openMap,
  setPane,
  // Opens the map pane of a wide stage for something worth seeing, unless the author hid it by hand.
  showOnMap() {
    if (app.dataset.layout === 'wide' && !paneHiddenByHand.has(stage)) setPane(true);
  },
  // While the next click on the map means something special, the map says so and offers "Anuluj".
  arm(text) {
    if (app.dataset.layout === 'wide' && armedPane === null) {
      armedPane = app.dataset.pane === 'open';
      setPane(true);
    }
    showBanner(text, () => view.cancel());
    view.invalidate();
  },
  disarm() {
    hideBanner();
    if (armedPane !== null && app.dataset.layout === 'wide') setPane(armedPane);
    armedPane = null;
    view.invalidate();
  },
  trail: { leave: leaveTrail, clear: () => (trail.clear(), (trailOrigin = null)) },
  hintDone(id = stage) {
    seenHints.add(id);
    if (id === stage) $('#hint').hidden = true;
  },
  openHints() {
    seenHints.clear();
    setStage(stage);
  },
};
const labelOf = (id) => STAGES.find((candidate) => candidate.id === id).label;

modules.terrain = setupTerrain(ctx);
modules.objects = setupObjects(ctx);
modules.players = setupPlayers(ctx);
modules.rules = setupRules(ctx);
modules.texts = setupTexts(ctx);
modules.check = setupCheck(ctx);
// After the stages, so the pennants lie over the objects they belong to.
setupOwners(view);
const screens = setupScreens(ctx);
const saveState = setupSaveState({ showLibrary: () => screens.showLibrary() });

// ---------- stages ----------
$('#stages').innerHTML = STAGES.map((item) => `<button type="button" class="on-tab" role="tab" data-action="stage" data-stage="${item.id}" aria-selected="false" tabindex="-1"><span class="ed-mark" data-state="empty"></span><span>${item.label}</span></button>`).join('');

function setStage(id, { focus = null } = {}) {
  closePopovers();
  if (stage !== id) modules[stage]?.deactivate?.();
  ctx.disarm();
  stage = id;
  app.dataset.stage = id;
  for (const tab of $$('#stages .on-tab')) {
    const selected = tab.dataset.stage === id;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const panel of $$('[data-stage-panel]')) panel.hidden = panel.dataset.stagePanel !== id;
  setLayout(STAGES.find((item) => item.id === id).layout);
  marks.showRuleMarks = id === 'rules';
  marks.problem = null;
  marks.ring = null;
  if (trail.isOpen() && trailOrigin === id) ctx.trail.clear();
  if (modules[id]?.activate) modules[id].activate();
  else {
    view.setInteraction(selectInteraction);
    setMouseLine('zaznacza');
  }
  if (focus !== null) modules[id]?.focus?.(focus);
  if (trackRoute) window.history.replaceState(null, '', `#${project.demo ?? (project.kind === 'scenario' ? 'pusta-scenariusz' : 'pusta')}/${id}`);
  view.invalidate();
}

// A stage has a home layout; a table inside it (the computer plan, the start comparison) may ask
// for the wide one and give it back.
function setLayout(layout) {
  app.dataset.layout = layout;
  if (layout === 'wide') setPane(paneOpen[stage] ?? false, { byHand: false });
  else delete app.dataset.pane;
  const hint = HINTS[stage];
  // A hint is a first step; a map opened from the game or the library is past it.
  $('#hint').hidden = layout === 'wide' || hint === undefined || seenHints.has(stage) || project.demo !== null;
  $('#hint-text').textContent = hint ?? '';
  view.invalidate();
}

// ---------- the map pane of the wide layout ----------
function setPane(open, { byHand = false } = {}) {
  paneOpen[stage] = open;
  if (byHand && !open) paneHiddenByHand.add(stage);
  if (byHand && open) paneHiddenByHand.delete(stage);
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
splitter.addEventListener('dblclick', () => setPane(false, { byHand: true }));
splitter.addEventListener('keydown', (event) => {
  const direction = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
  if (direction !== undefined) setPaneWidth($('#view').offsetWidth + direction * PANE_KEY_STEP_PX);
  if (event.key === 'Enter') setPane(false, { byHand: true });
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
    const words = [];
    if (total.blocking > 0) words.push(`${total.blocking} ${plural(total.blocking, 'problem blokuje', 'problemy blokują', 'problemów blokuje')} grę`);
    if (total.warnings > 0) words.push(`${total.warnings} ${plural(total.warnings, 'uwaga', 'uwagi', 'uwag')}`);
    if (words.length === 0) words.push(total.todo > 0 ? `mapa w budowie: ${total.todo} ${plural(total.todo, 'krok', 'kroki', 'kroków')} do zrobienia` : 'gotowa do gry');
    const state = total.blocking > 0 ? 'blocking' : total.warnings > 0 ? 'warnings' : total.todo > 0 ? 'empty' : 'started';
    $('#problem-summary').innerHTML = `<span class="ed-mark" data-state="${state}">${state === 'started' ? icon('check') : state === 'blocking' ? '!' : ''}</span><span>${words.join(', ')}</span>`;
    $('#map-size').textContent = `${project.cells} x ${project.cells}`;
    $('#map-size-button').dataset.tip = `Zmień rozmiar mapy. Teraz: ${project.cells} x ${project.cells} pól, czyli ${project.cells * 2} x ${project.cells * 2} hexów`;
    $('#submap').hidden = project.submaps.length === 0;
    if ($('#map-name') !== document.activeElement) $('#map-name').value = project.name;
    modules.check.render(problems);
  });
}

history.listen(() => {
  const labels = history.labels();
  $('#undo').disabled = labels.undo === null;
  $('#redo').disabled = labels.redo === null;
  $('#undo').dataset.tip = labels.undo === null ? 'Nie ma czego cofać' : `Cofnij: ${labels.undo}`;
  $('#redo').dataset.tip = labels.redo === null ? 'Nie ma czego ponawiać' : `Ponów: ${labels.redo}`;
  saveState.changed();
  refresh();
});

// SPEC: undoing a change shows the stage it was made in. The trail leads back.
function travel(direction) {
  const from = stage;
  const entry = history[direction]();
  if (entry === null) return;
  if (entry.stage !== stage) {
    setStage(entry.stage);
    leaveTrail(`${direction === 'undo' ? 'Cofnięto' : 'Ponowiono'} na etapie ${labelOf(entry.stage)}`, from);
  }
  view.terrainChanged();
  for (const topic of TOPICS) bus.emit(topic);
  toast(`${direction === 'undo' ? 'Cofnięto' : 'Ponowiono'}: ${entry.label} (etap ${labelOf(entry.stage)})`);
}
$('#undo').addEventListener('click', () => travel('undo'));
$('#redo').addEventListener('click', () => travel('redo'));

// ---------- opening a map ----------
function openMap(request) {
  // The map under the first screen is not a place to come back to, so it gets no address.
  trackRoute = request.underFirstScreen !== true;
  // The terrain comes first: the stages read it when they hear about the new map.
  if (request.demo) view.terrain.demo(DEMO_MAPS[request.demo].cells);
  else view.terrain.blank(request.cells, request.ground);
  if (request.demo) loadDemo(request.demo);
  else loadBlank(request);
  history.clear();
  seenHints.clear();
  paneHiddenByHand.clear();
  ctx.trail.clear();
  modules.terrain.reset();
  setStage(request.stage ?? 'terrain');
  view.terrainChanged();
  view.fit();
  refresh();
}
for (const topic of TOPICS) bus.on(topic, refresh);
bus.on('terrain', () => {
  project.started.add('terrain');
  ctx.hintDone('terrain');
  refresh();
});

// ---------- clicks on shared controls ----------
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (target === null) return;
  const { action } = target.dataset;
  if (action === 'stage') setStage(target.dataset.stage, { focus: target.dataset.focus ?? null });
  if (action === 'pane') setPane(app.dataset.pane !== 'open', { byHand: true });
  if (action === 'hint-close') ctx.hintDone();
});

$('#stages').addEventListener('keydown', (event) => {
  const direction = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (direction === undefined) return;
  const index = STAGES.findIndex((item) => item.id === stage);
  setStage(STAGES[(index + direction + STAGES.length) % STAGES.length].id);
  $('#stages [aria-selected="true"]').focus();
  event.stopPropagation();
});

$('#map-name').addEventListener('change', (event) => change('zmiana nazwy mapy', () => (project.name = event.target.value.trim() || 'Bez nazwy'), 'texts'));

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
  if (event.key === 'F5') return void (event.preventDefault(), saveState.guard('play') || screens.play());
  if (event.key === 'F8') return void (event.preventDefault(), modules.check.step(event.shiftKey ? -1 : 1));
  // Inside a text field Ctrl+Z belongs to the field.
  if (typing) return;
  const key = event.key.toLowerCase();
  if (command && key === 'z') return void (event.preventDefault(), travel(event.shiftKey ? 'redo' : 'undo'));
  if (command && key === 'y') return void (event.preventDefault(), travel('redo'));
  if (command && (key === '=' || key === '+')) return void (event.preventDefault(), view.zoomStep(1));
  if (command && key === '-') return void (event.preventDefault(), view.zoomStep(-1));
  if (command && key === '0') return void (event.preventDefault(), view.zoomFull());
  // Over the map Space always pans, even when a button still has the focus from the last click.
  if (event.code === 'Space' && (view.hover !== null || !event.target.matches('button'))) return void (event.preventDefault(), view.setSpace(true));
  if (PAN_KEYS[event.key] && !event.target.closest('[role="tablist"], [role="toolbar"], [role="separator"], [role="grid"]')) {
    event.preventDefault();
    return view.panBy(PAN_KEYS[event.key][0] * PAN_STEP_PX, PAN_KEYS[event.key][1] * PAN_STEP_PX);
  }
  if (modules[stage]?.onKey?.(event, command)) return void event.preventDefault();
  if (command) return;
  if (key === 'v') viewbar.toggleLayer('flat');
  if (key === 'm' && app.dataset.layout === 'wide') setPane(app.dataset.pane !== 'open', { byHand: true });
});
document.addEventListener('keyup', (event) => {
  if (event.code !== 'Space') return;
  if (view.hover !== null) event.preventDefault();
  view.setSpace(false);
});

// ---------- start: `#fiord/rules` opens a demo map on a stage, `#pusta` a fresh skirmish ----------
const [route, routeStage] = location.hash.slice(1).split('/');
const startStage = STAGES.some((item) => item.id === routeStage) ? routeStage : 'terrain';
if (ROUTES[route] !== undefined || route === 'moje-mapy' || route === 'nowa-gra') openMap({ demo: ROUTES[route] ?? 'fiord', stage: startStage });
else if (route === 'pusta' || route === 'pusta-scenariusz') openMap({ name: 'Bez nazwy', kind: route === 'pusta' ? 'skirmish' : 'scenario', cells: 120, ground: 'meadow', stage: startStage });
else {
  openMap({ name: 'Bez nazwy', kind: 'skirmish', cells: 120, ground: 'meadow', underFirstScreen: true });
  screens.showFirstScreen();
}
if (route === 'moje-mapy') screens.showLibrary();
if (route === 'nowa-gra') screens.showGameList();
