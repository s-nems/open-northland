// The popover behind a slot of a sentence. A slot takes only values of its kind: a player from the
// roster, a named point, a time, a good from the game's list.

import { formatTime, parseTime, playerLabel } from './data.js';
import { closePopovers, openPopover } from './feedback.js';
import { nodeWorld, worldNode } from './map-view.js';
import { askGroupName, pickPlace } from './rule-places.js';
import { ENTRY } from './rules-catalog.js';
import { LISTS } from './rules-data.js';
import { GROUP_KINDS, PLACE_KINDS, escapeHtml, hexes, lineText } from './rules-model.js';
import { edit, ui } from './rules-ui.js';
import { bus, orderOf, project } from './state.js';

const SEARCH_FROM = 9;
const NUMBER_KINDS = { n: 'Ile', line: 'Wiersz informacji (1 do 5)', marker: 'Numer znacznika (0 do 9)', level: 'Rozmiar', range: 'Odległość w hexach' };
const TITLES = { player: 'Gracz', point: 'Punkt', area: 'Obszar', people: 'Grupa ludzi', houses: 'Grupa budynków', vehicles: 'Grupa wehikułów', animals: 'Grupa zwierząt', rule: 'Reguła', job: 'Zawód', good: 'Towar', house: 'Budynek', species: 'Zwierzę', vehicle: 'Wehikuł', attitude: 'Stosunek', page: 'Odprawa', tribute: 'Trybut', sound: 'Dźwięk', signal: 'Sygnał', traits: 'Zachowanie', tribe: 'Plemię', landscape: 'Obiekt', submap: 'Mapa podrzędna', tint: 'Barwa', chest: 'Zawartość skrzyni', text: 'Tekst', time: 'Czas' };
const GROUP_TYPES = { people: 'people', houses: 'houses', vehicles: 'vehicles', animals: 'animals' };

// Other sentence tables add their own slot kinds: { title, number: true } or { title, options: () => [{ value, label, note }] }.
const extraKinds = {};
export function registerSlotKind(kind, definition) {
  extraKinds[kind] = definition;
  if (definition.number) NUMBER_KINDS[kind] = definition.title;
  else TITLES[kind] = definition.title;
}

function optionsOf(kind) {
  if (extraKinds[kind]?.options) return extraKinds[kind].options();
  if (kind === 'player') return project.players.map((player) => ({ value: player.n, label: `gracz ${playerLabel(player)}`, note: `${player.tribe} · ${player.control}`, colour: player.colour }));
  if (PLACE_KINDS.has(kind)) return project.places.filter((place) => place.kind === kind).map((place) => ({ value: place.id, label: place.name, note: kind === 'area' ? `${place.x}, ${place.y} · zasięg ${hexes(place.range)}` : `${place.x}, ${place.y}` }));
  if (GROUP_KINDS.has(kind)) {
    const groups = project.groups.filter((group) => group.type === GROUP_TYPES[kind]).map((group) => ({ value: group.id, label: group.name, note: group.members.length === 0 ? 'pusta na starcie' : `na mapie: ${group.members.length}` }));
    // "All people of a player" is an entry of its own, so nobody needs to know group numbers.
    const everyone = kind === 'people' ? project.players.map((player) => ({ value: `all:${player.n}`, label: `wszyscy ludzie gracza ${playerLabel(player)}`, note: 'bez osobnej grupy' })) : [];
    return [...groups, ...everyone];
  }
  if (kind === 'rule') return project.rules.map((rule) => ({ value: rule.id, label: rule.name, note: `#${orderOf(rule)}` }));
  // Briefing pages are made in the Texts stage; a rule picks one by name.
  if (kind === 'page' && project.texts?.pages) return project.texts.pages.map((page) => ({ value: page.name, label: page.name }));
  return (LISTS[kind] ?? []).map((label) => ({ value: label, label }));
}

// A click on a slot or an optional chip of any sentence (`line` is the object the sentence shows).
export function clickSlot(target, line) {
  const { flag, slot, kind } = target.dataset;
  if (flag) return edit('zmiana zdania', () => (line.v[flag] = line.v[flag] !== true));
  // A word pair such as "pokaż / ukryj" flips in place.
  if (kind === 'pick') return edit('zmiana zdania', () => (line.v.pick = ((line.v.pick ?? 0) + 1) % ENTRY[line.e].picks.length));
  openSlot(target, { line, slot, kind, optional: !ENTRY[line.e].required.includes(slot) });
}

// What the banner on the map says while a place for this sentence is being picked.
const sentenceFor = (line) => lineText(line).replace(/…/g, '...');

export function openSlot(anchor, { line, slot, kind, optional }) {
  const current = line.v[slot];
  const set = (value) => {
    closePopovers();
    edit('zmiana pola', () => (line.v[slot] = value));
  };
  const foot = optional && current !== undefined && current !== null ? '<button type="button" class="on-button ed-wide" data-slot-clear>Usuń to pole ze zdania</button>' : '';
  const title = `<h3 class="ed-label">${TITLES[kind] ?? NUMBER_KINDS[kind] ?? 'Wartość'}</h3>`;
  let html;
  if (kind in NUMBER_KINDS) html = `${title}<div class="rs-entry"><input class="ed-number" type="number" min="0" value="${current ?? 1}" aria-label="${NUMBER_KINDS[kind]}"><button type="button" class="on-button on-button--primary" data-slot-ok>Gotowe</button></div>${kind === 'range' ? '<p class="ed-note">Jednostka skryptu: hex. Zasięg widać na mapie, gdy wpisujesz liczbę.</p>' : ''}`;
  else if (kind === 'time') html = `${title}<div class="rs-entry"><input class="ed-number" value="${formatTime(current ?? 0)}" aria-label="Czas"><button type="button" class="on-button on-button--primary" data-slot-ok>Gotowe</button></div><p class="ed-note">Minuty i sekundy, na przykład 10:00. Same sekundy (600) też działają.</p>`;
  else if (kind === 'text') html = `${title}<div class="rs-entry"><span class="ru-tag">PL</span><input class="ed-input" value="${escapeHtml(current ?? '')}" aria-label="Tekst"><button type="button" class="on-button on-button--primary" data-slot-ok>Gotowe</button></div><p class="ed-note">Tekst w języku polskim. Tłumaczenia dodasz w etapie Teksty i pliki.</p>`;
  else {
    const options = optionsOf(kind);
    const extra = PLACE_KINDS.has(kind) ? `<button type="button" class="on-button on-button--primary ed-wide" data-slot-pick>Wskaż na mapie ${kind === 'area' ? 'nowy obszar' : 'nowy punkt'}</button>` : GROUP_KINDS.has(kind) ? '<button type="button" class="on-button ed-wide" data-slot-group>Nowa grupa</button><p class="ed-note">Grupa pozwala potem wysłać tych ludzi dalej albo sprawdzić, czy żyją.</p>' : kind === 'page' ? '<button type="button" class="on-button ed-wide" data-slot-page>Nowa strona odprawy</button>' : '';
    html = `${title}${options.length >= SEARCH_FROM ? '<input class="ed-input rs-search" type="search" placeholder="Szukaj" aria-label="Szukaj">' : ''}
      <ul class="rs-list">${options.map((option, index) => `<li><button type="button" data-index="${index}" aria-pressed="${option.value === current}">${option.colour ? `<i style="background:${option.colour}"></i>` : ''}<span>${escapeHtml(option.label)}</span>${option.note ? `<small>${escapeHtml(option.note)}</small>` : ''}</button></li>`).join('') || '<li class="ed-note">Nic tu jeszcze nie ma.</li>'}</ul>${extra}`;
    const layer = openPopover(anchor, html + foot, { className: 'rs-box' });
    layer.box.addEventListener('click', (event) => {
      const option = event.target.closest('[data-index]');
      if (option) set(options[Number(option.dataset.index)].value);
      if (event.target.closest('[data-slot-clear]')) set(null);
      if (event.target.closest('[data-slot-pick]')) {
        closePopovers();
        pickPlace(kind, (place) => (line.v[slot] = place.id), sentenceFor(line));
      }
      if (event.target.closest('[data-slot-page]')) {
        closePopovers();
        // The page is written in the Texts stage; the trail brings the author back to this rule.
        const memory = { selected: ui.selected, tab: ui.tab };
        ui.ctx.setStage('texts', { focus: { tab: 'pages', newPage: true } });
        ui.ctx.trail.leave('Nowa strona odprawy', 'rules', () => (Object.assign(ui, memory), bus.emit('rules-select')));
      }
      if (event.target.closest('[data-slot-group]')) {
        closePopovers();
        askGroupName(GROUP_TYPES[kind], (group) => (line.v[slot] = group.id));
      }
    });
    layer.box.querySelector('.rs-search')?.addEventListener('input', (event) => {
      const query = event.target.value.toLowerCase();
      for (const item of layer.box.querySelectorAll('.rs-list li')) item.hidden = !item.textContent.toLowerCase().includes(query);
    });
    return;
  }
  const marks = ui.ctx.marks;
  const layer = openPopover(anchor, html + foot, {
    className: 'rs-box',
    onClose() {
      marks.ring = null;
      ui.ctx.view.invalidate();
    },
  });
  const input = layer.box.querySelector('input');
  const commit = () => {
    if (kind === 'time') set(parseTime(input.value) ?? current);
    else if (kind === 'text') set(input.value);
    else set(Number(input.value));
  };
  // A distance is drawn while it is typed, around the first group of the sentence when it stands
  // on the map, otherwise in the middle of the view.
  const showRing = () => {
    if (kind !== 'range') return;
    const member = Object.values(line.v).map((value) => project.groups.find((group) => group.id === value)?.members[0]).find(Boolean);
    const centre = member ?? worldNode(ui.ctx.view.camera);
    marks.ring = { ...centre, range: Number(input.value) || 0 };
    ui.ctx.view.invalidate();
  };
  input.select();
  showRing();
  if (marks.ring !== null) ui.ctx.view.centreOn(nodeWorld(marks.ring.x, marks.ring.y));
  input.addEventListener('input', showRing);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  });
  layer.box.addEventListener('click', (event) => {
    if (event.target.closest('[data-slot-ok]')) commit();
    if (event.target.closest('[data-slot-clear]')) set(null);
  });
}
