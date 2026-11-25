// The Terrain stage: tools, their options and what the mouse does with each on the map.

import { GROUNDS, GROUND_GROUPS, TINTS, TINT_ENTRIES, TINT_NEUTRAL, TOOLS, TOOL_GROUPS, openMark, placeholder, plural } from './data.js';
import { toast } from './feedback.js';
import { createRegion } from './map-region.js';
import { CELL_W, ROW_STEP, cellWorld } from './map-view.js';
import { mulberry } from './placeholder-terrain.js';
import { bus } from './state.js';
import { createSelectionActions } from './terrain-actions.js';
import { createWeather, describeArea } from './terrain-weather.js';

const DEFAULT_TOOL = { id: 'ground', kind: 'meadow', waterKind: 'shallow', size: 3, shape: 'circle', strength: 1, level: 2, protect: true, tint: 1, landOnly: false, tintAll: false, roadMode: 'lay', roadWidth: 1, weatherKind: 'rain', density: 50 };
const RECENT_COUNT = 6;
const MANUAL_VARIANTS = 12;
const MAX_BRUSH = 25;
const TOOL_COLUMNS = 4;
const STAGE = 'terrain';
const STROKE_LABELS = { ground: 'malowanie podłoża', water: 'malowanie wody', tint: 'malowanie barwy', raise: 'podniesienie terenu', lower: 'obniżenie terenu', smooth: 'wygładzenie terenu', roughen: 'nierówności terenu', level: 'ustawienie wysokości' };
const ROAD_LABELS = { lay: 'położenie drogi', remove: 'usunięcie drogi' };
// The ground sample a tint swatch is multiplied over, as the game multiplies the lit ground.
const TINT_SAMPLE = [111, 154, 72];
const NO_TINT = 0;
// The first entry of every distinct colour of the table, the neutral value left out.
const DISTINCT_TINTS = TINTS.map((tint, index) => index).filter((index) => index > 0 && TINTS[index] !== TINTS[NO_TINT] && TINTS.indexOf(TINTS[index]) === index);
const NEUTRAL_TINTS = TINTS.filter((tint, index) => index > 0 && tint === TINTS[NO_TINT]).length;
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
  let recentTints = [];
  let strokeSeed = 1;
  let stroke = null;
  let pickArmed = false;
  let manualCell = null;
  const capture = () => terrain.snapshot();
  const restore = (saved) => terrain.restore(saved);
  const record = (label) => ctx.record(label, capture, restore);
  const region = createRegion({ view, record, onState: renderRegion });
  const weather = createWeather({ view, tool, record, onChange: renderWeather });
  const selectionActions = createSelectionActions({ view, region, record, tool });

  // The tools flow in the order of their groups, four to a row; a group that wraps keeps its label
  // on its first row only.
  const flow = TOOL_GROUPS.flatMap((group) => group.tools.map((id) => ({ id, group })));
  const rows = [];
  for (let start = 0; start < flow.length; start += TOOL_COLUMNS) rows.push(flow.slice(start, start + TOOL_COLUMNS));
  const toolTile = (id) => `<button type="button" class="ed-tool" data-tool="${id}" aria-pressed="false" data-tip="${TOOLS[id].tip}" data-key="${TOOLS[id].key}">${placeholder('ikona')}<span>${TOOLS[id].label}</span></button>`;
  const labelRow = (row, rowIndex) => {
    const runs = [];
    for (const { group } of row) {
      if (runs.at(-1)?.group === group) runs.at(-1).span++;
      else runs.push({ group, span: 1, first: rowIndex === 0 || rows[rowIndex - 1].at(-1).group !== group });
    }
    return runs.map((run) => `<h3 class="ed-label ed-toolgroup" style="grid-column: span ${run.span}"${run.first ? '' : ' data-more aria-hidden="true"'}>${run.first ? run.group.label : ''}</h3>`).join('');
  };
  $('#tool-groups').innerHTML = rows.map((row, rowIndex) => `${labelRow(row, rowIndex)}${row.map(({ id }) => toolTile(id)).join('')}`).join('');
  const groundTip = (ground) => `${ground.label} (${ground.material})`;
  const swatch = (ground) => `<button type="button" class="ed-swatch" data-ground="${ground.id}" aria-pressed="false" tabindex="-1" data-tip="${groundTip(ground)}"><i style="background:${ground.colour}"></i><span>${ground.label}</span></button>`;
  $('#ground-palette').innerHTML = GROUND_GROUPS.map((group) => `<details ${group.closed ? '' : 'open'} ${group.question ? 'data-question' : ''}><summary>${group.label} <small>${group.ids.length}</small>${group.question ? openMark(...group.question) : ''}</summary><div class="ed-palette">${group.ids.map((id) => swatch(GROUNDS.find((ground) => ground.id === id))).join('')}</div></details>`).join('');
  $('#tint-question').innerHTML = openMark(10, 'czy paleta barw pokazuje 136 różnych kolorów, czy wszystkie 255 pozycji');
  $('#manual-variants').innerHTML = Array.from({ length: MANUAL_VARIANTS }, (_, index) => `<button type="button" aria-pressed="${index === 0}" aria-label="Styk ${index + 1}" style="background:linear-gradient(${index * 30}deg, #6f9a48 ${30 + index * 3}%, #d6c184 0)"></button>`).join('');

  // ---------- what the mouse does ----------
  const brush = {
    cursor: 'crosshair',
    down(point) {
      if (point.cell === null) return;
      if (pickArmed || (point.event.altKey && TOOLS[tool.id].pick !== undefined)) return pickFrom(point.cell);
      // "Nierówności" draws its seed once per stroke and keeps it with the step.
      stroke = { commit: record(strokeLabel()), handPicked: 0, random: tool.id === 'roughen' ? mulberry(strokeSeed++) : null };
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
      const reach = pickArmed ? 0.5 : tool.id === 'road' ? tool.roadWidth / 2 : tool.size / 2;
      canvas.beginPath();
      if (tool.shape === 'circle' || pickArmed || tool.id === 'road') canvas.ellipse(centre.x, centre.y, reach * CELL_W * zoom, reach * ROW_STEP * zoom, 0, 0, Math.PI * 2);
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

  function strokeLabel() {
    if (tool.id === 'road') return ROAD_LABELS[tool.roadMode];
    if (tool.id === 'ground') return `${STROKE_LABELS.ground} (${labelOfGround(tool.kind)})`;
    if (tool.id === 'tint') return tool.tint === NO_TINT ? 'zdjęcie barwy' : `${STROKE_LABELS.tint} (${tool.tint})`;
    return STROKE_LABELS[tool.id];
  }

  function paint(cell) {
    if (tool.id === 'tint') terrain.applyTint(cell, tool);
    else if (tool.id === 'road') terrain.applyRoad(cell, tool);
    else stroke.handPicked += terrain.applyBrush(cell, tool, stroke.random);
    view.terrainChanged();
  }

  function pickFrom(cell) {
    const index = terrain.index(cell.c, cell.r);
    if (tool.id === 'tint') {
      selectTint(terrain.tint[index]);
      toast(tool.tint === NO_TINT ? 'To pole nie ma barwy.' : `Pobrano barwę ${tool.tint}.`);
    } else if (tool.id === 'level') {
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
    view.setInteraction(id === 'region' ? region.interaction : id === 'manual' ? manual : id === 'weather' ? weather.interaction : brush);
    describeMouse();
    renderRegion();
    renderWeather();
  }

  function describeMouse() {
    if (ctx.stage() !== STAGE) return;
    if (pickArmed) return ctx.setMouse('pobiera wysokość z pola');
    if (tool.id === 'region') {
      const left = { idle: 'zaznacza prostokąt', selecting: 'zaznacza prostokąt', paste: 'wkleja fragment', move: 'upuszcza fragment' }[region.mode];
      return ctx.setMouse(left, [['Ctrl + C / V', 'kopiuje i wkleja']]);
    }
    if (tool.id === 'manual') return ctx.setMouse(TOOLS.manual.mouse);
    if (tool.id === 'road') return ctx.setMouse(tool.roadMode === 'lay' ? TOOLS.road.mouse : 'usuwa drogę');
    if (tool.id === 'weather') return ctx.setMouse(TOOLS.weather.mouse, [['Klik na obszarze', 'zaznacza go'], ['Krawędź zaznaczonego', 'przeciąga się']]);
    ctx.setMouse(tool.id === 'tint' && tool.tint === NO_TINT ? 'zdejmuje barwę' : TOOLS[tool.id].mouse, [
      ['Alt + klik', TOOLS[tool.id].pick],
      ['[ ]', 'rozmiar pędzla'],
    ]);
  }

  // ---------- "Barwa" ----------
  const tintColour = (index) => `rgb(${TINT_SAMPLE.map((channel, part) => Math.min(255, Math.round((channel * TINTS[index][part]) / TINT_NEUTRAL))).join(' ')})`;
  const tintSwatch = (index, chosen) => `<button type="button" class="ed-swatch ed-swatch--tint" data-tint="${index}" aria-pressed="${chosen}" tabindex="-1" aria-label="Barwa ${index}" data-tip="Barwa ${index}${TINTS[index] === TINTS[NO_TINT] ? ': jak brak barwy' : ''}"><i style="background:${tintColour(index)}"></i></button>`;

  function renderTints() {
    const shown = tool.tintAll ? Array.from({ length: TINT_ENTRIES }, (_, index) => index + 1) : DISTINCT_TINTS;
    $('#tint-palette').innerHTML = `<div class="ed-palette ed-palette--tints">${shown.map((index) => tintSwatch(index, index === tool.tint)).join('')}</div>`;
    $('#tint-note').textContent = tool.tintAll ? `Wszystkie ${TINT_ENTRIES} pozycji tabeli barw: ${NEUTRAL_TINTS} wygląda jak brak barwy.` : `${DISTINCT_TINTS.length} różnych barw z tabeli gry, pokazanych na łące.`;
    $('#tint-recent').innerHTML = recentTints.map((index) => tintSwatch(index, index === tool.tint)).join('');
    $('#tint-none').setAttribute('aria-pressed', String(tool.tint === NO_TINT));
  }

  function selectTint(index) {
    tool.tint = index;
    if (index !== NO_TINT) recentTints = [index, ...recentTints.filter((other) => other !== index)].slice(0, RECENT_COUNT);
    renderTints();
    describeMouse();
  }

  // ---------- "Obszar pogody" ----------
  function renderWeather() {
    const chosen = terrain.weather.find((area) => area.id === weather.selected) ?? null;
    $('#weather-state').textContent = chosen === null ? 'Przeciągnij na mapie prostokąt. Dostanie tę pogodę i to natężenie.' : 'Zaznaczony obszar: zmień mu pogodę albo natężenie, przeciągnij krawędź albo go usuń.';
    $('#weather-list').innerHTML = terrain.weather.map((area) => `<li><button type="button" class="ed-weather__row" data-weather="${area.id}" aria-pressed="${area.id === weather.selected}">${describeArea(area)}</button><button type="button" class="on-button" data-weather-remove="${area.id}" aria-label="Usuń obszar pogody: ${describeArea(area)}">Usuń</button></li>`).join('') || '<li class="ed-note">Ta mapa nie ma jeszcze obszarów pogody.</li>';
    for (const button of $$('[data-choice="weatherKind"] > button')) button.setAttribute('aria-pressed', String(button.dataset.value === tool.weatherKind));
    const density = $('[data-option="density"]');
    density.value = tool.density;
    density.nextElementSibling.textContent = tool.density;
    view.invalidate();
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
    // "Zamień podłoże…" works on the whole map when nothing is selected.
    for (const button of $$('[data-selection]')) {
      button.disabled = selection === null && button.dataset.selection !== 'replace';
      button.dataset.tipIdle ??= button.dataset.tip;
      button.dataset.tip = button.disabled ? 'Najpierw zaznacz fragment na mapie' : button.dataset.tipIdle;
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
    const target = event.target.closest('[data-tool], [data-ground], [data-tint], [data-region], [data-selection], [data-weather], [data-weather-remove], [data-choice] > button, #manual-variants > button, #level-pick');
    if (target === null || target.closest('[data-stage-panel]').dataset.stagePanel !== STAGE) return;
    if (target.dataset.tool) selectTool(target.dataset.tool);
    else if (target.dataset.ground) selectGround(target.dataset.ground);
    else if (target.dataset.tint) selectTint(Number(target.dataset.tint));
    else if (target.dataset.selection) selectionActions[target.dataset.selection]();
    else if (target.dataset.weather) weather.select(Number(target.dataset.weather));
    else if (target.dataset.weatherRemove) weather.remove(Number(target.dataset.weatherRemove));
    else if (target.id === 'level-pick') armPick(!pickArmed);
    else if (target.dataset.region) runRegion(target.dataset.region);
    else if (target.parentElement.id === 'manual-variants') for (const button of target.parentElement.children) button.setAttribute('aria-pressed', String(button === target));
    else {
      tool[target.parentElement.dataset.choice] = target.dataset.value;
      for (const button of target.parentElement.children) button.setAttribute('aria-pressed', String(button === target));
      if (target.parentElement.dataset.choice === 'weatherKind') weather.applyOptions();
      describeMouse();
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
    else if (option === 'strength' || option === 'roadWidth' || option === 'density') tool[option] = Number(event.target.value);
    if (event.target.id === 'level-value') tool.level = Number(event.target.value);
    if (event.target.id === 'ground-search') filterGrounds(event.target.value.trim().toLowerCase());
  });

  // A density drag is one change of the selected area, made when the slider is let go.
  $('#panel').addEventListener('change', (event) => {
    if (event.target.dataset.option === 'density') weather.applyOptions();
  });

  function filterGrounds(query) {
    let shown = 0;
    for (const group of $$('#ground-palette details')) {
      let inGroup = 0;
      for (const button of group.querySelectorAll('[data-ground]')) {
        button.hidden = !groundTip(GROUNDS.find((ground) => ground.id === button.dataset.ground)).toLowerCase().includes(query);
        if (!button.hidden) inGroup++;
      }
      group.hidden = inGroup === 0;
      if (query !== '' && inGroup > 0) group.open = true;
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
    if (toggle.dataset.option !== undefined) tool[toggle.dataset.option] = on;
    if (toggle.dataset.option === 'tintAll') renderTints();
  });

  return {
    activate: () => selectTool(tool.id),
    reset() {
      Object.assign(tool, DEFAULT_TOOL);
      recent = [];
      region.selection = null;
      region.clipboard = null;
      region.mode = 'idle';
      recentTints = [];
      weather.reset();
      selectGround(tool.kind);
      selectTint(tool.tint);
      setSize(tool.size);
      for (const toggle of $$('[data-stage-panel="terrain"] .on-switch[data-option]')) toggle.setAttribute('aria-checked', String(tool[toggle.dataset.option]));
      for (const choice of $$('[data-stage-panel="terrain"] [data-choice]')) for (const button of choice.children) button.setAttribute('aria-pressed', String(button.dataset.value === tool[choice.dataset.choice]));
      for (const slider of $$('[data-stage-panel="terrain"] input[type="range"][data-option]')) {
        slider.value = tool[slider.dataset.option];
        slider.nextElementSibling.textContent = slider.value;
      }
    },
    onKey(event, command) {
      const key = event.key.toLowerCase();
      if (command && key === 'c' && region.selection !== null) return runRegion('copy'), true;
      if (command && key === 'v' && region.clipboard !== null) return selectTool('region'), runRegion('paste'), true;
      if (command) return false;
      if (key === '[' || key === ']') return setSize(tool.size + (key === ']' ? 1 : -1)), true;
      if (tool.id === 'region') {
        const action = { d: 'move', x: 'flipX', y: 'flipY', o: event.shiftKey ? 'quarter' : 'half' }[key];
        if (action !== undefined) return runRegion(action), true;
      }
      const id = Object.keys(TOOLS).find((candidate) => TOOLS[candidate].key.toLowerCase() === key);
      if (id === undefined) return false;
      selectTool(id);
      return true;
    },
  };
}
