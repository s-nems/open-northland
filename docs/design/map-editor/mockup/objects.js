// The Objects stage: scatter natural groups, place single things, select and edit them, erase by
// kind and find them on the map. The panel is redrawn from `session`, which lives only in the editor.

import { icon, placeholder, playerText, plural } from './data.js';
import { nodeWorld } from './map-view.js';
import { CATEGORIES, DEFAULT_AMOUNT, DEFAULT_COUNT, KIND, KINDS, MAX_AMOUNT, MAX_COUNT, PRESET, PRESETS, demoObjects } from './objects-data.js';
import { createObjectsMap } from './objects-map.js';
import { DEFAULT_STOCK, OFFER, ownerChips, ownerFrom, propsHtml } from './objects-props.js';
import { createTools } from './objects-tools.js';
import { registerProblems } from './problems.js';
import { escapeHtml } from './rules-model.js';
import { bus, change, groupOf, hiddenObject, playerOf, project } from './state.js';

const STAGE = 'objects';
const TOOLS = {
  scatter: { label: 'Rozsiej', key: 'B', tip: 'Jedno pociągnięcie stawia naturalnie wyglądającą grupę: las, grzybową polanę, żyłę rudy' },
  place: { label: 'Postaw', key: 'P', tip: 'Stawia jeden obiekt na kliknięcie i zostaje wybrane' },
  select: { label: 'Zaznacz', key: 'S', tip: 'Zaznacza obiekty, żeby je zmienić, przenieść, skopiować albo usunąć' },
  erase: { label: 'Gumka', key: 'E', tip: 'Usuwa obiekty pod pędzlem. Podłoża nie rusza' },
};
const DENSITY_WORDS = ['', 'rzadko', 'rzadko', 'średnio', 'gęsto', 'gęsto'];
const MAX_BRUSH = 25;
const RECENT_COUNT = 4;
const ALL = 'all';
const SESSION = { tool: 'scatter', category: 'trees', preset: 'Las', kind: 'Dąb', size: 7, density: 3, onlyValid: true, owner: null, amount: DEFAULT_AMOUNT, count: DEFAULT_COUNT, selectFilter: ALL, eraseFilter: ALL, eraseSize: 5, query: '', mode: null, reason: null, found: null, findWhat: '' };

export function setupObjects(ctx) {
  const { view } = ctx;
  const root = document.querySelector('#objects-stage');
  const session = {};
  const $ = (selector) => root.querySelector(selector);
  const fresh = () => Object.assign(session, SESSION, { mixOff: new Set(), selection: new Set(), doomed: new Set(), clipboard: session.clipboard ?? [], recent: { scatter: [], place: [] } });
  fresh();
  const map = createObjectsMap(ctx, session);
  const tools = createTools({ ctx, session, map, render, reason });

  root.innerHTML = `<header class="ed-panel__head"><h2 class="on-window__title on-window__title--compact">Obiekty</h2><p class="on-window__subtitle">Drzewa, skały, złoża, zwierzęta, ryby, budynki i ludzie.</p></header>
    <div class="ed-panel__body ed-panel__body--fill"><div class="ob-tools" role="toolbar" aria-label="Narzędzia">${Object.entries(TOOLS).map(([id, tool]) => `<button type="button" class="ed-tool" data-ob-tool="${id}" aria-pressed="false" data-tip="${tool.tip}" data-key="${tool.key}">${placeholder('ikona')}<span>${tool.label}</span></button>`).join('')}</div>
      <div class="ob-main" id="ob-main"></div></div>
    <footer class="ob-foot" id="ob-foot"></footer>`;

  // ---------- what the catalogue shows ----------
  const scattering = () => session.tool === 'scatter';
  const itemsOf = () => (scattering() ? PRESETS : KINDS);
  const chosen = () => (scattering() ? session.preset : session.kind);
  const matches = (item, words) => words.every((word) => `${item.label} ${item.words}`.toLowerCase().includes(word));
  function shownItems() {
    const words = session.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return words.length > 0 ? itemsOf().filter((item) => matches(item, words)) : itemsOf().filter((item) => item.category === session.category);
  }
  const tile = (item) => `<button type="button" class="ed-swatch ob-tile" data-item="${escapeHtml(item.label)}" aria-pressed="${item.label === chosen()}" data-tip="${escapeHtml(item.label)}"><span class="ob-thumb">${placeholder('obraz')}</span><span>${escapeHtml(item.label)}</span></button>`;

  function catalogueHtml() {
    const items = shownItems();
    return items.length === 0 ? `<p class="ed-note ob-none">Nic nie pasuje do „${escapeHtml(session.query.trim())}”. Spróbuj krótszego słowa.</p>` : `<div class="ed-palette ob-tiles">${items.map(tile).join('')}</div>`;
  }

  function choose(label) {
    const item = scattering() ? PRESET[label] : KIND[label];
    session.category = item.category;
    if (scattering()) Object.assign(session, { preset: label, mixOff: new Set() });
    else session.kind = label;
    const recent = session.recent[session.tool];
    session.recent[session.tool] = [label, ...recent.filter((other) => other !== label)].slice(0, RECENT_COUNT);
    render();
  }

  function setCategory(id) {
    session.category = id;
    session.query = '';
    const first = itemsOf().find((item) => item.category === id);
    if (first !== undefined && (scattering() ? PRESET[session.preset] : KIND[session.kind]).category !== id) return choose(first.label);
    render();
  }

  // ---------- panel ----------
  function optionsHtml() {
    if (scattering()) {
      const mix = Object.keys(PRESET[session.preset].mix);
      return `<label class="ed-slider" data-tip="Zmniejsz lub zwiększ pędzel" data-key="[ ]"><span>Rozmiar pędzla</span><input type="range" min="1" max="${MAX_BRUSH}" value="${session.size}" data-ob-range="size"><output>${session.size}</output></label>
        <label class="ed-slider ob-density"><span>Gęstość</span><input type="range" min="1" max="5" value="${session.density}" data-ob-range="density"><output>${session.density} · ${DENSITY_WORDS[session.density]}</output></label>
        <div class="ed-row" data-tip="Pędzel omija miejsca, w których to nie rośnie: skałę, śnieg, strome zbocze"><span>Tylko tam, gdzie to rośnie</span><button type="button" class="on-switch" role="switch" aria-checked="${session.onlyValid}" data-ob-do="only" aria-label="Tylko tam, gdzie to rośnie"></button></div>
        ${mix.length < 2 ? '' : `<div class="ob-mix"><span class="ed-note">Skład</span>${mix.map((label) => `<button type="button" class="on-button" data-mix="${escapeHtml(label)}" aria-pressed="${!session.mixOff.has(label)}">${escapeHtml(label)}</button>`).join('')}</div>`}`;
    }
    const item = KIND[session.kind];
    const lacking = project.players.filter((player) => player.start === null);
    return `${item.ownable ? `<div class="ob-field"><span>Właściciel</span>${ownerChips(session.owner, 'data-ob-owner')}</div>` : ''}
      ${item.amount ? `<label class="ob-field"><span>Ilość: ${item.good}</span><input class="ed-number" type="number" min="1" max="${MAX_AMOUNT}" value="${session.amount}" data-ob-number="amount" aria-label="Ilość surowca"></label>` : ''}
      ${item.count ? `<label class="ob-field"><span>Ile zwierząt w stadzie</span><input class="ed-number" type="number" min="1" max="${MAX_COUNT}" value="${session.count}" data-ob-number="count" aria-label="Ile zwierząt"></label>` : ''}
      <p class="ed-note">${item.site === 'water' ? 'Stanie tylko na wodzie. ' : ''}Każde kliknięcie stawia kolejny. Esc odkłada narzędzie.</p>
      ${session.category !== 'owned' ? '' : project.players.length === 0 ? '<p class="ob-start">Nie ma jeszcze graczy, więc wszystko będzie niczyje. <button type="button" class="ru-link" data-ob-do="players">Otwórz etap Gracze</button></p>' : lacking.map((player) => `<p class="ob-start">${escapeHtml(playerText(player))} nie ma startu. <button type="button" class="ru-link" data-ob-do="start" data-player="${player.n}">Postaw start</button></p>`).join('')}`;
  }

  function buildHtml() {
    const recent = session.recent[session.tool];
    const chip = (category) => {
      const off = scattering() && category.id === 'owned';
      return `<button type="button" class="on-button" data-ob-cat="${category.id}" aria-pressed="${session.query.trim() === '' && session.category === category.id}" data-tip="${off ? 'Budynki i ludzi stawiasz pojedynczo, narzędziem Postaw' : category.tip}" ${off ? 'disabled' : ''}>${category.label}</button>`;
    };
    return `<div class="ob-cats" role="toolbar" aria-label="Co stawiasz">${CATEGORIES.map(chip).join('')}</div>
      <div class="ob-recent"><span class="ed-note">Ostatnie</span>${recent.length === 0 ? '<span class="ed-note">jeszcze nic</span>' : recent.map((label) => `<button type="button" class="on-button" data-item="${escapeHtml(label)}" aria-pressed="${label === chosen()}">${escapeHtml(label)}</button>`).join('')}</div>
      <label class="on-res-field on-res-field--search ob-search">${icon('search')}<input id="ob-search" type="search" placeholder="${scattering() ? 'Szukaj: las, ruda, ryby' : 'Szukaj: dąb, koszary, statek'}" aria-label="Szukaj obiektu" value="${escapeHtml(session.query)}"></label>
      <div class="ed-grounds ob-catalogue" id="ob-catalogue">${catalogueHtml()}</div>
      <div class="ob-options" aria-label="Ustawienia: ${escapeHtml(chosen())}">${optionsHtml()}</div>`;
  }

  const filterOptions = (value) => [[ALL, 'wszystko'], ...CATEGORIES.map((category) => [category.id, category.label.toLowerCase()])].map(([id, label]) => `<option value="${id}" ${id === value ? 'selected' : ''}>${label}</option>`).join('');

  function selectHtml() {
    const objects = tools.selected();
    const pasting = session.mode === 'paste';
    return `<label class="ob-field"><span>Zaznaczaj</span><select class="ed-input" id="ob-select-filter" data-tip="Prostokąt i klik biorą tylko ten rodzaj, więc las nie przeszkadza w zaznaczaniu złóż">${filterOptions(session.selectFilter)}</select></label>
      <div class="ob-scroll">${pasting ? '<p class="ed-callout">Wklejasz skopiowane obiekty. Kliknij na mapie, żeby wkleić, ile razy chcesz. Esc kończy.</p>' : objects.length === 0 ? '<p class="ed-note">Kliknij obiekt albo przeciągnij prostokąt po mapie. Shift dodaje do zaznaczenia. Zaznaczone przeciągasz w nowe miejsce.</p>' : propsHtml(objects)}</div>
      <div class="ed-actions ob-actions"><button type="button" class="on-button" data-ob-do="copy" data-tip="Kopiuj zaznaczone" data-key="Ctrl + C" ${objects.length === 0 ? 'disabled' : ''}>Kopiuj</button><button type="button" class="on-button" data-ob-do="paste" aria-pressed="${pasting}" data-tip="Wklej: podgląd idzie za kursorem" data-key="Ctrl + V" ${session.clipboard.length === 0 ? 'disabled' : ''}>Wklej</button>
        <button type="button" class="on-button ed-danger" data-ob-do="delete" data-tip="Usuń zaznaczone" data-key="Delete" ${objects.length === 0 ? 'disabled' : ''}>Usuń</button><button type="button" class="on-button" data-ob-do="deselect" data-tip="Usuń zaznaczenie" data-key="Esc" ${objects.length === 0 ? 'disabled' : ''}>Odznacz</button></div>`;
  }

  const eraseHtml = () => `<h4 class="ed-label">Co usuwa gumka</h4><div class="ob-cats" role="toolbar" aria-label="Co usuwa gumka">${[{ id: ALL, label: 'Wszystko' }, ...CATEGORIES].map((category) => `<button type="button" class="on-button" data-ob-erase="${category.id}" aria-pressed="${session.eraseFilter === category.id}">${category.label}</button>`).join('')}</div>
    <label class="ed-slider" data-tip="Zmniejsz lub zwiększ gumkę" data-key="[ ]"><span>Rozmiar gumki</span><input type="range" min="1" max="${MAX_BRUSH}" value="${session.eraseSize}" data-ob-range="eraseSize"><output>${session.eraseSize}</output></label>
    <p class="ed-note">Usuwa obiekty pod pędzlem, podłoża nie rusza. Jedno pociągnięcie to jedno cofnięcie. O obiekty z grup reguł gumka najpierw zapyta.</p>`;

  // ---------- find on the map and the count line ----------
  const findList = () => {
    const [type, value] = session.findWhat.split(':');
    return project.objects.filter((object) => !hiddenObject(object) && (type === 'cat' ? object.category === value : object.kind === value)).sort((a, b) => a.y - b.y || a.x - b.x);
  };

  // What the view hides: the buildings, people and animals of closed seats, which a match never creates.
  function hiddenLine() {
    const owners = [...new Set(project.objects.filter(hiddenObject).map((object) => object.owner))].sort((a, b) => a - b);
    if (owners.length === 0) return '';
    const count = project.objects.filter(hiddenObject).length;
    return `<p class="ed-note ob-hidden">Ukryte: ${count} ${plural(count, 'obiekt', 'obiekty', 'obiektów')} ${owners.length === 1 ? `zamkniętego gracza ${owners[0]}` : `zamkniętych graczy ${owners.join(', ')}`}. Gra ich nie tworzy. <button type="button" class="ru-link" data-action="stage" data-stage="players">Otwórz etap Gracze</button></p>`;
  }

  function footHtml() {
    const counts = new Map();
    for (const object of project.objects) counts.set(object.kind, (counts.get(object.kind) ?? 0) + 1);
    const total = (category) => project.objects.filter((object) => object.category === category.id && !hiddenObject(object)).reduce((sum, object) => sum + (category.id === 'animals' ? (object.count ?? 1) : 1), 0);
    const kinds = [...counts].sort(([a], [b]) => a.localeCompare(b, 'pl'));
    const list = session.findWhat === '' ? [] : findList();
    const at = list.findIndex((object) => object.id === session.found);
    const shown = CATEGORIES.filter((category) => project.objects.length === 0 ? ['trees', 'deposits', 'animals'].includes(category.id) : total(category) > 0);
    return `<div class="ob-find"><select class="ed-input" id="ob-find" aria-label="Znajdź na mapie"><option value="">Znajdź na mapie…</option>
        <optgroup label="Cały rodzaj">${CATEGORIES.filter((category) => total(category) > 0).map((category) => `<option value="cat:${category.id}" ${session.findWhat === `cat:${category.id}` ? 'selected' : ''}>${category.label}</option>`).join('')}</optgroup>
        <optgroup label="Jeden obiekt">${kinds.map(([kind, count]) => `<option value="kind:${escapeHtml(kind)}" ${session.findWhat === `kind:${kind}` ? 'selected' : ''}>${escapeHtml(kind)} (${count})</option>`).join('')}</optgroup></select>
      ${session.findWhat === '' ? '' : `<button type="button" class="on-button" data-ob-do="find-prev" ${list.length === 0 ? 'disabled' : ''}>Poprzedni</button><span class="ob-find__at">${list.length === 0 ? 'brak' : at < 0 ? `${list.length}` : `${at + 1} z ${list.length}`}</span><button type="button" class="on-button" data-ob-do="find-next" ${list.length === 0 ? 'disabled' : ''}>Następny</button>`}</div>
      <p class="ed-note ob-count">Na mapie: ${shown.map((category) => `${total(category)} ${plural(total(category), ...category.forms)}`).join(', ')}.</p>${hiddenLine()}`;
  }

  function stepFind(direction) {
    const list = findList();
    if (list.length === 0) return;
    const next = list[(list.findIndex((object) => object.id === session.found) + direction + list.length) % list.length];
    session.found = next.id;
    view.centreOn(nodeWorld(next.x, next.y));
    $('#ob-foot').innerHTML = footHtml();
  }

  // ---------- drawing the panel and the status line ----------
  function describeMouse() {
    if (ctx.stage() !== STAGE) return;
    const refused = session.reason === null ? null : `nic nie stawia: ${session.reason}`;
    if (session.tool === 'scatter') return ctx.setMouse(refused ?? `rozsiewa: ${session.preset}`, [['[ ]', 'rozmiar pędzla'], ['Alt + klik', 'pobiera rodzaj']]);
    if (session.tool === 'place') return ctx.setMouse(refused ?? `stawia: ${session.kind}`, [['Alt + klik', 'pobiera rodzaj']]);
    if (session.tool === 'erase') return ctx.setMouse('usuwa obiekty', [['[ ]', 'rozmiar gumki']]);
    if (session.mode === 'paste') return ctx.setMouse(session.reason === null ? 'wkleja obiekty' : `nie wklei: ${session.reason}`);
    ctx.setMouse(session.reason === null ? 'zaznacza, przeciągnięcie przenosi' : `nie przeniesie: ${session.reason}`, [['Shift + klik', 'dodaje'], ['Delete', 'usuwa']]);
  }

  // The reason a spot refuses the object, shown at the cursor and here; null when the spot is fine.
  function reason(text) {
    if (session.reason === text) return;
    session.reason = text;
    describeMouse();
    view.invalidate();
  }

  function render() {
    if (scattering() && session.category === 'owned') Object.assign(session, { category: PRESET[session.preset].category });
    for (const button of root.querySelectorAll('[data-ob-tool]')) button.setAttribute('aria-pressed', String(button.dataset.obTool === session.tool));
    const main = $('#ob-main');
    main.dataset.tool = session.tool;
    main.innerHTML = session.tool === 'select' ? selectHtml() : session.tool === 'erase' ? eraseHtml() : buildHtml();
    $('#ob-foot').innerHTML = footHtml();
    if (ctx.stage() !== STAGE) return;
    view.setInteraction(tools.interactions[session.tool]);
    session.reason = null;
    describeMouse();
  }

  function setTool(id) {
    Object.assign(session, { tool: id, mode: null, query: '' });
    if (id === 'place' && KIND[session.kind].category !== session.category) session.kind = KINDS.find((item) => item.category === session.category).label;
    if (id === 'scatter' && PRESET[session.preset].category !== session.category && session.category !== 'owned') session.preset = PRESETS.find((item) => item.category === session.category).label;
    render();
  }

  // ---------- editing the selection ----------
  function editSelected(label, apply) {
    const ids = new Set(session.selection);
    change(label, () => project.objects.filter((object) => ids.has(object.id)).forEach(apply), 'objects');
  }

  function changeProp(target) {
    const key = target.dataset.prop;
    const [object] = tools.selected();
    const value = Number(target.value);
    if (key === 'kind') return editSelected(`zmiana rodzaju: ${target.value}`, (item) => (item.kind = target.value));
    if (key === 'spouse' || key === 'mother') return editSelected('zmiana rodziny', (item) => (item[key] = target.value === '' ? undefined : target.value));
    if (key === 'amount') return editSelected(`zmiana ilości: ${object.kind}`, (item) => (item.amount = Math.max(1, Math.min(MAX_AMOUNT, value))));
    if (key === 'growth') return editSelected(`zmiana wzrostu: ${object.kind}`, (item) => (item.growth = value));
    if (key === 'contents') return editSelected('zmiana zawartości skrzyni', (item) => (item.contents = target.value));
    if (key === 'count') return editSelected(`zmiana stada: ${object.kind}`, (item) => (item.count = Math.max(1, Math.min(MAX_COUNT, value))));
    // A typed position lands on the nearest node of the staggered lattice.
    const y = key === 'y' ? Math.round(value / 2) * 2 : object.y;
    const wanted = key === 'x' ? value : object.x;
    const x = wanted + ((wanted + y / 2) & 1);
    tools.askAboutGroups([object], 'Przenieść', (allowed) => tools.moveBy(allowed, { x: x - object.x, y: y - object.y }));
  }

  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-ob-tool], [data-ob-cat], [data-item], [data-ob-owner], [data-mix], [data-ob-do], [data-ob-erase], [data-prop-owner], [data-open-rule], [data-open-group], [data-stock-remove], [data-offer-add], [data-offer-remove]');
    if (target === null || target.disabled) return;
    const data = target.dataset;
    if (data.obTool) setTool(data.obTool);
    else if (data.obCat) setCategory(data.obCat);
    else if (data.item) choose(data.item);
    else if (data.obOwner) (session.owner = ownerFrom(data.obOwner)), render();
    else if (data.mix) {
      if (!session.mixOff.delete(data.mix) && session.mixOff.size < Object.keys(PRESET[session.preset].mix).length - 1) session.mixOff.add(data.mix);
      render();
    } else if (data.obErase) (session.eraseFilter = data.obErase), render();
    else if (data.propOwner) editSelected('zmiana właściciela', (item) => (item.owner = ownerFrom(data.propOwner)));
    else if (data.openRule) openRule(data.openRule);
    else if (data.openGroup) ctx.followHit({ type: 'group', group: groupOf(data.openGroup), stage: 'rules', name: groupOf(data.openGroup).name });
    else if (data.stockRemove) editSelected('zmiana zapasów', (item) => delete item.stock[data.stockRemove]);
    else if (data.offerAdd !== undefined) editSelected('oferta handlowa', (item) => (item.offers = [...(item.offers ?? []), { ...OFFER }]));
    else if (data.offerRemove !== undefined) editSelected('oferta handlowa', (item) => item.offers.splice(Number(data.offerRemove), 1));
    else runAction(data.obDo, data);
  });

  // Leaving the stage drops the selection like Esc does, so the way back puts it in place again.
  function openRule(id) {
    const memory = { tool: session.tool, selection: new Set(session.selection) };
    ctx.setStage('rules', { focus: { rule: id } });
    ctx.trail.leave('Reguła otwarta z obiektu', STAGE, () => (Object.assign(session, memory), render()));
  }

  function runAction(action, data) {
    if (action === 'only') (session.onlyValid = !session.onlyValid), render();
    if (action === 'copy') tools.copy();
    if (action === 'paste') tools.paste();
    if (action === 'delete') tools.remove(tools.selected());
    if (action === 'deselect') (session.selection = new Set()), render();
    if (action === 'find-prev') stepFind(-1);
    if (action === 'find-next') stepFind(1);
    if (action === 'players') ctx.setStage('players', { focus: { control: 'count' } });
    if (action === 'start') ctx.setStage('players', { focus: { player: Number(data.player), control: 'start' } });
  }

  root.addEventListener('input', (event) => {
    const { obRange, obNumber } = event.target.dataset;
    if (event.target.id === 'ob-search') {
      session.query = event.target.value;
      $('#ob-catalogue').innerHTML = catalogueHtml();
      for (const chip of root.querySelectorAll('[data-ob-cat]')) chip.setAttribute('aria-pressed', String(session.query.trim() === '' && chip.dataset.obCat === session.category));
    }
    if (obRange) {
      session[obRange] = Number(event.target.value);
      event.target.nextElementSibling.textContent = obRange === 'density' ? `${session.density} · ${DENSITY_WORDS[session.density]}` : event.target.value;
        view.invalidate();
    }
    if (obNumber) session[obNumber] = Math.max(1, Math.min(obNumber === 'amount' ? MAX_AMOUNT : MAX_COUNT, Number(event.target.value) || 1));
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (target.id === 'ob-select-filter') session.selectFilter = target.value;
    else if (target.id === 'ob-find') {
      Object.assign(session, { findWhat: target.value, found: null });
      if (target.value === '') $('#ob-foot').innerHTML = footHtml();
      else stepFind(1);
    } else if (target.dataset.prop) changeProp(target);
    else if (target.dataset.offer !== undefined) editSelected('oferta handlowa', (item) => (item.offers[Number(target.dataset.offer)][target.dataset.offerKey] = target.dataset.offerKey.endsWith('Amount') ? Math.max(1, Number(target.value) || 1) : target.value));
    else if (target.dataset.stock) editSelected('zmiana zapasów', (item) => (item.stock[target.dataset.stock] = Math.max(1, Number(target.value) || 1)));
    else if (target.dataset.stockAdd !== undefined && target.value !== '') editSelected('zmiana zapasów', (item) => (item.stock = { ...item.stock, [target.value]: DEFAULT_STOCK }));
  });

  // ---------- the map this stage reads ----------
  bus.on('project', () => {
    project.objects = project.demo === null ? [] : demoObjects(view.terrain);
    fresh();
    render();
  });
  bus.on('objects', render);
  bus.on('players', render);

  // An owner that no longer exists is a finding of this stage.
  registerProblems(() => project.objects.filter((object) => object.owner !== undefined && object.owner !== null && playerOf(object.owner) === undefined).map((object) => ({ key: `orphan-${object.id}`, level: 'warning', stage: STAGE, text: `${object.kind} (${object.x}, ${object.y}) należy do gracza ${object.owner}, którego już nie ma.`, action: 'Pokaż obiekt', focus: { object: object.id }, place: { x: object.x, y: object.y }, same: `orphan|${object.owner}`, sameText: `Obiekty gracza ${object.owner}, którego już nie ma` })));

  function show(id) {
    const object = project.objects.find((candidate) => candidate.id === id);
    if (object === undefined) return;
    Object.assign(session, { tool: 'select', mode: null, selection: new Set([id]), selectFilter: ALL });
    view.centreOn(nodeWorld(object.x, object.y));
    render();
  }

  function setSize(key, size) {
    session[key] = Math.max(1, Math.min(MAX_BRUSH, size));
    render();
    view.invalidate();
  }

  return {
    activate: render,
    deactivate() {
      Object.assign(session, { mode: null, found: null, reason: null, doomed: new Set() });
    },
    focus: (what) => what?.object && show(what.object),
    select: (hit) => show(hit.object.id),
    remember: () => ({ tool: session.tool, selection: new Set(session.selection) }),
    recall: (memory) => (Object.assign(session, memory), render()),
    onKey(event, command) {
      const key = event.key.toLowerCase();
      if (command && key === 'c' && session.selection.size > 0) return tools.copy(), true;
      if (command && key === 'v' && session.clipboard.length > 0) return tools.paste(), true;
      if (command) return false;
      if ((event.key === 'Delete' || event.key === 'Backspace') && session.selection.size > 0) return tools.remove(tools.selected()), true;
      if ((key === '[' || key === ']') && session.tool !== 'select') return setSize(session.tool === 'erase' ? 'eraseSize' : 'size', session[session.tool === 'erase' ? 'eraseSize' : 'size'] + (key === ']' ? 1 : -1)), true;
      const id = Object.keys(TOOLS).find((candidate) => TOOLS[candidate].key.toLowerCase() === key);
      if (id === undefined) return false;
      setTool(id);
      return true;
    },
  };
}
