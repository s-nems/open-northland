// The Terrain stage: tools, their options and what the mouse does with each on the map.

import { GROUNDS, GROUND_GROUPS, TOOLS, TOOL_GROUPS, placeholder, plural } from './data.js';
import { toast } from './feedback.js';
import { createRegion } from './map-region.js';
import { CELL_W, ROW_STEP, cellWorld } from './map-view.js';
import { bus } from './state.js';

const DEFAULT_TOOL = { id: 'ground', kind: 'grass', waterKind: 'shallow', size: 3, shape: 'circle', strength: 1, level: 2, protect: true };
const RECENT_COUNT = 6;
const MANUAL_VARIANTS = 12;
const MAX_BRUSH = 25;
const STAGE = 'terrain';
const STROKE_LABELS = { ground: 'malowanie podłoża', water: 'malowanie wody', raise: 'podniesienie terenu', lower: 'obniżenie terenu', smooth: 'wygładzenie terenu', level: 'ustawienie wysokości' };
const REGION_STATES = {
  idle: 'Przeciągnij na mapie prostokąt. Zaznaczysz dokładnie to, co obejmiesz na ekranie.',
  selecting: 'Puść przycisk, aby zakończyć zaznaczanie.',
  paste: 'Wklejanie: podgląd idzie za kursorem. Klik wkleja, możesz wklejać wiele razy. Esc albo prawy przycisk kończy.',
  move: 'Przenoszenie: nic nie zniknie, dopóki nie klikniesz nowego miejsca. Esc albo prawy przycisk anuluje.',
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

export function setupTerrain(ctx) {
  const { view } = ctx;
  const terrain = view.terrain;
  const tool = { ...DEFAULT_TOOL };
  let recent = [];
  let stroke = null;
  let pickArmed = false;
  let manualCell = null;
  const capture = () => terrain.snapshot();
  const restore = (saved) => terrain.restore(saved);
  const region = createRegion({ view, record: (label) => ctx.record(label, capture, restore), onState: renderRegion });

  $('#tool-groups').innerHTML = TOOL_GROUPS.map((group) => `<div class="ed-toolgroup"><h3 class="ed-label">${group.label}</h3>${group.tools.map((id) => `<button type="button" class="ed-tool" data-tool="${id}" aria-pressed="false" data-tip="${TOOLS[id].tip}" data-key="${TOOLS[id].key}">${placeholder('ikona')}<span>${TOOLS[id].label}</span></button>`).join('')}</div>`).join('');
  const swatch = (ground) => `<button type="button" class="ed-swatch" data-ground="${ground.id}" aria-pressed="false" tabindex="-1" data-tip="${ground.label}"><i style="background:${ground.colour}"></i><span>${ground.label}</span></button>`;
  $('#ground-palette').innerHTML = GROUND_GROUPS.map((group) => `<details open><summary>${group.label} <small>${group.ids.length}</small></summary><div class="ed-palette">${group.ids.map((id) => swatch(GROUNDS.find((ground) => ground.id === id))).join('')}</div></details>`).join('');
  $('#manual-variants').innerHTML = Array.from({ length: MANUAL_VARIANTS }, (_, index) => `<button type="button" aria-pressed="${index === 0}" aria-label="Styk ${index + 1}" style="background:linear-gradient(${index * 30}deg, #6f9a48 ${30 + index * 3}%, #d6c184 0)"></button>`).join('');

  // ---------- what the mouse does ----------
  const brush = {
    cursor: 'crosshair',
    down(point) {
      if (point.cell === null) return;
      if (pickArmed || point.event.altKey) return pickFrom(point.cell);
      stroke = { commit: ctx.record(`${STROKE_LABELS[tool.id]}${tool.id === 'ground' ? ` (${labelOfGround(tool.kind)})` : ''}`, capture, restore), handPicked: 0 };
      paint(point.cell);
    },
    move(point) {
      if (stroke !== null && point.cell !== null) paint(point.cell);
    },
    up() {
      if (stroke === null) return;
      stroke.commit();
      const count = stroke.handPicked;
      stroke = null;
      bus.emit('terrain');
      if (count === 0) return;
      const fields = plural(count, 'ręcznie poprawione pole', 'ręcznie poprawione pola', 'ręcznie poprawionych pól');
      toast(tool.protect ? `Pędzel ominął ${count} ${fields}.` : `Pędzel zmienił ${count} ${fields}.`);
    },
    cancel() {
      if (!pickArmed) return false;
      armPick(false);
      return true;
    },
    draw({ ctx: canvas, zoom }) {
      const cell = view.hover?.cell;
      if (!cell || view.hover.event.buttons > 1) return;
      const centre = view.toScreen(cellWorld(cell.c, cell.r));
      const reach = pickArmed ? 0.5 : tool.size / 2;
      canvas.beginPath();
      if (tool.shape === 'circle' || pickArmed) canvas.ellipse(centre.x, centre.y, reach * CELL_W * zoom, reach * ROW_STEP * zoom, 0, 0, Math.PI * 2);
      else canvas.rect(centre.x - reach * CELL_W * zoom, centre.y - reach * ROW_STEP * zoom, reach * 2 * CELL_W * zoom, reach * 2 * ROW_STEP * zoom);
      canvas.lineWidth = 3;
      canvas.strokeStyle = '#14110c';
      canvas.stroke();
      canvas.lineWidth = 1.5;
      canvas.strokeStyle = '#fff6de';
      canvas.stroke();
    },
  };

  const manual = {
    cursor: 'pointer',
    down(point) {
      manualCell = point.cell;
      $('#manual-state').textContent = manualCell === null ? 'Kliknij pole na mapie.' : `Wybrane pole w wierszu ${manualCell.r + 1}, kolumnie ${manualCell.c + 1}. Wybierz styk podłoży lub cień.`;
    },
    draw({ ctx: canvas, zoom }) {
      if (manualCell === null) return;
      const { x, y } = view.toScreen(cellWorld(manualCell.c, manualCell.r));
      canvas.beginPath();
      canvas.moveTo(x, y - ROW_STEP * zoom);
      canvas.lineTo(x + (CELL_W / 2) * zoom, y);
      canvas.lineTo(x, y + ROW_STEP * zoom);
      canvas.lineTo(x - (CELL_W / 2) * zoom, y);
      canvas.closePath();
      canvas.lineWidth = 3;
      canvas.strokeStyle = '#ffe9a8';
      canvas.stroke();
    },
  };

  function paint(cell) {
    stroke.handPicked += terrain.applyBrush(cell, tool);
    view.terrainChanged();
  }

  function pickFrom(cell) {
    const index = terrain.index(cell.c, cell.r);
    if (tool.id === 'level') {
      tool.level = terrain.height[index];
      $('#level-value').value = tool.level;
      toast(`Pobrano wysokość ${tool.level}.`);
    } else if (!terrain.isWater(index)) {
      selectGround(terrain.kindOf(index).id);
      selectTool('ground');
    }
    armPick(false);
  }

  function armPick(armed) {
    pickArmed = armed;
    $('#level-pick').setAttribute('aria-pressed', String(armed));
    describeMouse();
    view.invalidate();
  }

  // The selection and the ghost stay visible whatever tool is chosen.
  view.addPainter((api) => {
    if (ctx.stage() === STAGE && tool.id !== 'region') region.draw(api);
  });

  // ---------- panel ----------
  const labelOfGround = (id) => GROUNDS.find((ground) => ground.id === id).label;

  function selectTool(id) {
    tool.id = id;
    pickArmed = false;
    for (const button of $$('[data-tool]')) button.setAttribute('aria-pressed', String(button.dataset.tool === id));
    for (const block of $$('[data-tools]')) block.hidden = !block.dataset.tools.split(' ').includes(id);
    $('#tool-title').textContent = TOOLS[id].label;
    if (ctx.stage() !== STAGE) return;
    view.setInteraction(id === 'region' ? region.interaction : id === 'manual' ? manual : brush);
    describeMouse();
    renderRegion();
  }

  function describeMouse() {
    if (ctx.stage() !== STAGE) return;
    if (pickArmed) return ctx.setMouse('pobiera wysokość z pola');
    if (tool.id === 'region') {
      const left = { idle: 'zaznacza prostokąt', selecting: 'zaznacza prostokąt', paste: 'wkleja fragment', move: 'upuszcza fragment' }[region.mode];
      return ctx.setMouse(left, [['Ctrl + C / V', 'kopiuje i wkleja']]);
    }
    if (tool.id === 'manual') return ctx.setMouse(TOOLS.manual.mouse);
    ctx.setMouse(TOOLS[tool.id].mouse, [
      ['Alt + klik', tool.id === 'level' ? 'pobiera wysokość' : 'pobiera podłoże'],
      ['[ ]', 'rozmiar pędzla'],
    ]);
  }

  function selectGround(id) {
    tool.kind = id;
    recent = [id, ...recent.filter((other) => other !== id)].slice(0, RECENT_COUNT);
    $('#ground-recent').innerHTML = recent.map((recentId) => `<button type="button" class="ed-swatch" data-ground="${recentId}" aria-pressed="${recentId === id}" data-tip="${labelOfGround(recentId)}"><i style="background:${GROUNDS.find((ground) => ground.id === recentId).colour}"></i></button>`).join('');
    for (const button of $$('#ground-palette [data-ground]')) {
      button.setAttribute('aria-pressed', String(button.dataset.ground === id));
      button.tabIndex = button.dataset.ground === id ? 0 : -1;
    }
  }

  function renderRegion() {
    const { selection, clipboard, mode } = region;
    const fields = (count) => plural(count, 'pole', 'pola', 'pól');
    const rows = selection === null ? 0 : Math.max(1, Math.round((selection.rect.y1 - selection.rect.y0) / ROW_STEP));
    const size = selection === null ? '' : ` Zaznaczono fragment ${Math.max(1, Math.round((selection.rect.x1 - selection.rect.x0) / CELL_W))} x ${rows} ${fields(rows)}.`;
    $('#region-state').textContent = mode === 'idle' && selection !== null ? `${size.trim()} Skopiuj, przenieś albo zaznacz od nowa.` : REGION_STATES[mode];
    $('#region-orientation').textContent = clipboard === null ? 'Skopiuj fragment, a potem ułóż go tymi przyciskami. Podgląd idzie za kursorem.' : `Skopiowano fragment ${clipboard.cols} x ${clipboard.rows} ${fields(clipboard.rows)}. Ułożenie: ${region.describeOrientation()}.`;
    for (const button of $$('[data-region]')) {
      const needsSelection = ['copy', 'move', 'deselect'].includes(button.dataset.region);
      button.disabled = needsSelection ? selection === null : clipboard === null;
      // A disabled button still says what it waits for.
      button.dataset.tipIdle ??= button.dataset.tip;
      button.dataset.tip = button.disabled ? (needsSelection ? 'Najpierw zaznacz fragment na mapie' : 'Najpierw skopiuj fragment') : button.dataset.tipIdle;
      if (button.dataset.region === 'paste') button.setAttribute('aria-pressed', String(mode === 'paste'));
    }
    describeMouse();
  }

  function setSize(size) {
    tool.size = Math.max(1, Math.min(MAX_BRUSH, size));
    $('#brush-size').value = tool.size;
    $('#brush-size').nextElementSibling.textContent = tool.size;
    view.invalidate();
  }

  $('#panel').addEventListener('click', (event) => {
    const target = event.target.closest('[data-tool], [data-ground], [data-region], [data-choice] > button, #manual-variants > button, #level-pick');
    if (target === null || target.closest('[data-stage-panel]').dataset.stagePanel !== STAGE) return;
    if (target.dataset.tool) selectTool(target.dataset.tool);
    else if (target.dataset.ground) selectGround(target.dataset.ground);
    else if (target.id === 'level-pick') armPick(!pickArmed);
    else if (target.dataset.region) runRegion(target.dataset.region);
    else if (target.parentElement.id === 'manual-variants') for (const button of target.parentElement.children) button.setAttribute('aria-pressed', String(button === target));
    else {
      tool[target.parentElement.dataset.choice] = target.dataset.value;
      for (const button of target.parentElement.children) button.setAttribute('aria-pressed', String(button === target));
    }
  });

  function runRegion(action) {
    if (action === 'copy') region.copy();
    else if (action === 'paste') region.paste();
    else if (action === 'move') region.move();
    else if (action === 'deselect') region.deselect();
    else region.orient(action);
    if (action === 'copy') toast('Skopiowano. Wklej tutaj albo na innej mapie.');
  }

  $('#panel').addEventListener('input', (event) => {
    const option = event.target.dataset.option;
    if (event.target.type === 'range') event.target.nextElementSibling.textContent = event.target.value;
    if (option === 'size') setSize(Number(event.target.value));
    else if (option === 'strength') tool.strength = Number(event.target.value);
    if (event.target.id === 'level-value') tool.level = Number(event.target.value);
    if (event.target.id === 'ground-search') filterGrounds(event.target.value.trim().toLowerCase());
  });

  function filterGrounds(query) {
    let shown = 0;
    for (const group of $$('#ground-palette details')) {
      let inGroup = 0;
      for (const button of group.querySelectorAll('[data-ground]')) {
        button.hidden = !labelOfGround(button.dataset.ground).toLowerCase().includes(query);
        if (!button.hidden) inGroup++;
      }
      group.hidden = inGroup === 0;
      shown += inGroup;
    }
    $('#ground-empty').hidden = shown > 0;
  }

  // One tab stop for the whole palette; arrows walk the swatches.
  $('#ground-palette').addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    const buttons = $$('#ground-palette [data-ground]').filter((button) => button.offsetParent !== null);
    const next = buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length];
    next?.focus();
    event.preventDefault();
    event.stopPropagation();
  });

  document.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-stage-panel="terrain"] .on-switch');
    if (toggle === null) return;
    const on = toggle.getAttribute('aria-checked') !== 'true';
    toggle.setAttribute('aria-checked', String(on));
    if (toggle.dataset.option === 'protect') tool.protect = on;
  });

  return {
    activate: () => selectTool(tool.id),
    reset() {
      Object.assign(tool, DEFAULT_TOOL);
      recent = [];
      region.selection = null;
      region.clipboard = null;
      region.mode = 'idle';
      selectGround(tool.kind);
      setSize(tool.size);
      $$('[data-option="protect"]')[0].setAttribute('aria-checked', 'true');
    },
    onKey(event, command) {
      const key = event.key.toLowerCase();
      if (command && key === 'c' && region.selection !== null) return runRegion('copy'), true;
      if (command && key === 'v' && region.clipboard !== null) return selectTool('region'), runRegion('paste'), true;
      if (command) return false;
      if (key === '[' || key === ']') return setSize(tool.size + (key === ']' ? 1 : -1)), true;
      if (tool.id === 'region') {
        const action = { m: 'move', x: 'flipX', y: 'flipY', o: event.shiftKey ? 'quarter' : 'half' }[key];
        if (action !== undefined) return runRegion(action), true;
      }
      const id = Object.keys(TOOLS).find((candidate) => TOOLS[candidate].key.toLowerCase() === key);
      if (id === undefined) return false;
      selectTool(id);
      return true;
    },
  };
}
