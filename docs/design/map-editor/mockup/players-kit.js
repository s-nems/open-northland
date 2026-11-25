// What the selected player starts with: one of three kits, then people by profession, buildings
// and stock, each editable. Copying a start copies this content, never the position.

import { icon, placeholder, playerText } from './data.js';
import { toast } from './feedback.js';
import { KITS, KIT_CUSTOM, MAX_PEOPLE_PER_JOB, MAX_STOCK, START_GOODS, START_HOUSES, START_JOBS, STOCK_STEP } from './players-data.js';
import { escapeHtml } from './rules-model.js';
import { closedNote, handleSeat, isClosed, seatExtrasHtml, startExtrasHtml } from './players-seat.js';
import { change, playerOf, project } from './state.js';

const COMPUTER_CONTROLS = new Set(['Komputer', 'AI mapy']);
const sum = (record) => Object.values(record).reduce((total, count) => total + count, 0);

function stepper(list, name, count, step) {
  const id = `${list}-${name}`;
  return `<li class="pl-item">${placeholder('ikona')}<span>${escapeHtml(name)}</span>
    <span class="pl-stepper"><button type="button" data-step="-${step}" data-list="${list}" data-name="${escapeHtml(name)}" data-fid="${id}-less" aria-label="Mniej: ${escapeHtml(name)}">${icon('minus')}</button>
    <input class="ed-number" type="number" min="0" max="${list === 'people' ? MAX_PEOPLE_PER_JOB : MAX_STOCK}" value="${count}" data-count-of="${list}" data-name="${escapeHtml(name)}" data-fid="${id}" aria-label="${escapeHtml(name)}">
    <button type="button" data-step="${step}" data-list="${list}" data-name="${escapeHtml(name)}" data-fid="${id}-more" aria-label="Więcej: ${escapeHtml(name)}">${icon('plus')}</button></span></li>`;
}

const adder = (list, label, items) => (items.length === 0 ? '' : `<select class="ed-input pl-adder" data-add-to="${list}" data-fid="add-${list}" aria-label="${label}"><option value="">${label}…</option>${items.map((item) => `<option>${item}</option>`).join('')}</select>`);

export function renderKit(player) {
  const others = project.players.length - 1;
  const people = sum(player.people);
  const computer = COMPUTER_CONTROLS.has(player.control);
  return `<section class="pl-detail" data-kit-of="${player.n}">
    <h3 class="on-section">Start: ${escapeHtml(playerText(player))}</h3>
    ${isClosed(player) ? closedNote(player) : ''}
    <div class="ed-row"><span>${player.start === null ? 'Jeszcze bez miejsca na mapie.' : `Pozycja: <b>${player.start.x}, ${player.start.y}</b> (hexy)`}</span>
      <button type="button" class="on-button" data-kit="place" data-fid="kit-place" ${isClosed(player) ? 'disabled data-tip="Najpierw otwórz gracza: zamkniętego nie widać na mapie"' : ''}>${player.start === null ? 'Postaw start' : 'Przestaw na mapie'}</button></div>
    <h4 class="ed-label">Zestaw</h4>
    <div class="on-segmented pl-kits" role="radiogroup" aria-label="Zestaw startowy">${Object.entries(KITS).map(([id, kit]) => `<button type="button" data-kit-id="${id}" data-fid="kit-${id}" aria-pressed="${player.kit === id}" data-tip="${kit.note}">${kit.label}</button>`).join('')}</div>
    <p class="ed-note">${player.kit === KIT_CUSTOM ? 'Zestaw zmieniony ręcznie. Wybór zestawu zastąpi ludzi, budynki i zapasy.' : KITS[player.kit].note} Większy zestaw zajmuje więcej miejsca: widać to na podglądzie przy stawianiu.</p>
    <h4 class="ed-label">Ludzie <small>${people}</small></h4>
    <ul class="pl-items">${Object.entries(player.people).map(([job, count]) => stepper('people', job, count, 1)).join('')}</ul>
    ${adder('people', 'Dodaj zawód', START_JOBS.filter((job) => !(job in player.people)))}
    <h4 class="ed-label">Budynki <small>${player.houses.length}</small></h4>
    <ul class="pl-items">${player.houses.map((house, index) => `<li class="pl-item">${placeholder('ikona')}<span>${escapeHtml(house)}</span>${index === 0 ? '<small class="pl-fixed">zawsze w środku startu</small>' : `<button type="button" class="pl-remove" data-kit="house-remove" data-index="${index}" data-fid="house-${index}" aria-label="Usuń: ${escapeHtml(house)}" data-tip="Usuń ten budynek">${icon('close')}</button>`}</li>`).join('')}</ul>
    ${adder('houses', 'Dodaj budynek', START_HOUSES.slice(1))}
    <h4 class="ed-label">Zapasy <small>${sum(player.stock)}</small></h4>
    <ul class="pl-items">${Object.entries(player.stock).map(([good, count]) => stepper('stock', good, count, STOCK_STEP)).join('')}</ul>
    ${adder('stock', 'Dodaj towar', START_GOODS.filter((good) => !(good in player.stock)))}
    ${startExtrasHtml(player)}
    <button type="button" class="on-button ed-wide pl-copy" data-kit="copy" data-fid="kit-copy" ${others < 1 ? 'disabled' : ''}>Skopiuj start innym graczom</button>
    <p class="ed-note">Kopiuje ludzi, budynki, zapasy, papiery i zakazy mapy. Miejsca startów na mapie i oferty handlowe zostają tam, gdzie są.</p>
    ${seatExtrasHtml(player)}
    <h4 class="ed-label">Komputer</h4>
    ${computer ? `<p class="ed-note">Sterowanie „${player.control}” wystarczy: gra poprowadzi tego gracza sama.</p>
      <button type="button" class="on-button ed-wide" data-do="plan" data-fid="kit-plan">Plan komputera (dla wprawnych)</button>` : `<p class="ed-note">Plan komputera jest dla graczy ze sterowaniem „Komputer” albo „AI mapy”. Ten gracz ma sterowanie „${player.control}”.</p>`}
  </section>`;
}

function edit(player, label, apply) {
  change(`${label}: gracz ${player.n}`, () => {
    apply();
    if (player.kit !== KIT_CUSTOM) player.kitBase = player.kit;
    player.kit = KIT_CUSTOM;
  }, 'players');
}

function setCount(player, list, name, count) {
  const limit = list === 'people' ? MAX_PEOPLE_PER_JOB : MAX_STOCK;
  const next = Math.max(0, Math.min(limit, Math.round(count) || 0));
  edit(player, list === 'people' ? 'ludzie na starcie' : 'zapasy na starcie', () => {
    if (next === 0) delete player[list][name];
    else player[list][name] = next;
  });
}

// Returns true when the event belonged to the kit block.
export function handleKit(event, ui) {
  const block = event.target.closest('[data-kit-of]');
  if (block === null) return false;
  const player = playerOf(Number(block.dataset.kitOf));
  const target = event.target;
  if (handleSeat(event, player)) return true;
  if (event.type === 'change') {
    if (target.dataset.countOf) return setCount(player, target.dataset.countOf, target.dataset.name, Number(target.value)), true;
    const list = target.dataset.addTo;
    if (!list || target.value === '') return Boolean(list);
    const name = target.value;
    if (list === 'houses') edit(player, 'budynki na starcie', () => player.houses.push(name));
    else edit(player, list === 'people' ? 'ludzie na starcie' : 'zapasy na starcie', () => (player[list][name] = list === 'people' ? 1 : STOCK_STEP));
    return true;
  }
  const step = target.closest('[data-step]');
  if (step) return setCount(player, step.dataset.list, step.dataset.name, (player[step.dataset.list][step.dataset.name] ?? 0) + Number(step.dataset.step)), true;
  const kit = target.closest('[data-kit-id]')?.dataset.kitId;
  if (kit) {
    change(`zestaw ${KITS[kit].label.toLowerCase()}: gracz ${player.n}`, () => Object.assign(player, { kit, people: { ...KITS[kit].people }, houses: [...KITS[kit].houses], stock: { ...KITS[kit].stock } }), 'players');
    return true;
  }
  const action = target.closest('[data-kit]')?.dataset.kit;
  if (action === 'place') return ui.armStart(player.n), true;
  if (action === 'house-remove') return edit(player, 'budynki na starcie', () => player.houses.splice(Number(target.closest('[data-index]').dataset.index), 1)), true;
  if (action === 'copy') {
    const others = project.players.filter((other) => other !== player);
    change(`skopiowanie startu gracza ${player.n}`, () => {
      for (const other of others) Object.assign(other, { kit: player.kit, kitBase: player.kitBase, people: { ...player.people }, houses: [...player.houses], stock: { ...player.stock }, papers: structuredClone(player.papers), bans: structuredClone(player.bans) });
    }, 'players');
    toast(`Skopiowano start (${playerText(player)}) pozostałym graczom: ${others.length}. Miejsca na mapie się nie zmieniły.`);
    return true;
  }
  return false;
}
