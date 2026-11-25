// What a seat holds beyond its kit: the papers it starts with, the map's bans, the trade offers of
// its buildings and two switches for a veteran. Also what a closed seat says about itself.

import { CONTROL_CLOSED, icon, plural } from './data.js';
import { BAN_KINDS, DEFAULT_OFFER, MAX_OFFERS, MAX_OFFER_AMOUNT, MAX_PAPERS, PAPERS, START_GOODS, START_HOUSES, paperOf } from './players-data.js';
import { escapeHtml, usedBy } from './rules-model.js';
import { change, project } from './state.js';

const COMPUTER_CONTROLS = new Set(['Komputer', 'AI mapy']);
const UNIT_FORMS = ['budynek lub osoba', 'budynki i ludzie', 'budynków i ludzi'];
const options = (items, value) => items.map((item) => `<option ${item === value ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
const remove = (what, index, label) => `<button type="button" class="pl-remove" data-seat-remove="${what}" data-index="${index}" data-fid="${what}-remove-${index}" aria-label="Usuń: ${escapeHtml(label)}" data-tip="Usuń">${icon('close')}</button>`;

export const isClosed = (player) => player.control === CONTROL_CLOSED;
// Everything of the seat the game would create: the start's people and buildings and what stands on the map.
export const unitCount = (player) => Object.values(player.people).reduce((total, count) => total + count, 0) + player.houses.length + project.objects.filter((object) => object.owner === player.n).length;
export const unitWords = (count) => `${count} ${plural(count, ...UNIT_FORMS)}`;

// The first thing a closed seat's detail says: what it still holds and that none of it will appear.
export function closedNote(player) {
  const count = unitCount(player);
  return `<div class="ed-callout pl-closed"><b>Ten gracz jest zamknięty.</b> Nie ma go w grze ani w lobby i pokój nie może go otworzyć.
    ${count === 0 ? 'Nie ma jeszcze nic na mapie.' : `Ma na mapie: ${unitWords(count)}. Nic z tego nie powstaje w grze, więc widok mapy też tego nie pokazuje.`}
    Start, zestaw, stosunki i reguły zostają zapisane i wracają, gdy go otworzysz.
    <button type="button" class="on-button" data-seat="open" data-fid="seat-open">Otwórz gracza (${escapeHtml(player.controlBefore ?? 'Komputer')})</button></div>`;
}

function papersHtml(player) {
  const row = (paper, index) => {
    const kind = paperOf(paper.kind);
    const [before, after] = kind.label.split("'{name}'");
    const label = kind.house ? `${before}'${paper.house}'${after}` : kind.label;
    const body = kind.house
      ? `<span class="pl-paper">${escapeHtml(before)}<select class="ed-input" data-paper-house="${index}" data-fid="paper-house-${index}" aria-label="Budynek z papieru">${options(START_HOUSES, paper.house)}</select>${escapeHtml(after)}</span>`
      : `<span>${escapeHtml(label)}${kind.kept ? '<small class="pl-fixed">z przekonwertowanej mapy; gra pokazuje ten papier i nic z nim nie robi</small>' : ''}</span>`;
    return `<li class="pl-item pl-item--plain">${body}${remove('paper', index, label)}</li>`;
  };
  const addable = PAPERS.filter((kind) => !kind.kept);
  return `<h4 class="ed-label">Papiery <small>${player.papers.length}</small></h4>
    ${player.papers.length === 0 ? '<p class="ed-note">Gracz zaczyna bez papierów.</p>' : `<ul class="pl-items">${player.papers.map(row).join('')}</ul>`}
    <select class="ed-input pl-adder" data-seat-add="paper" data-fid="add-paper" aria-label="Dodaj papier" ${player.papers.length >= MAX_PAPERS ? 'disabled' : ''}><option value="">Dodaj papier…</option>${addable.map((kind) => `<option value="${kind.id}">${escapeHtml(kind.add)}</option>`).join('')}</select>
    <p class="ed-note">Papier stawia gotowy budynek od razu i za darmo. Gracz ma te papiery od początku gry, najwyżej ${MAX_PAPERS}. Pokój może wyłączyć papiery ustawieniem „Papiery”.</p>`;
}

function bansHtml(player) {
  const count = BAN_KINDS.reduce((total, kind) => total + player.bans[kind.id].length, 0);
  const group = (kind) => (player.bans[kind.id].length === 0 ? '' : `<div class="pl-bans"><span>${kind.label}</span>${player.bans[kind.id].map((name) => `<button type="button" class="pl-ban" data-ban-remove="${kind.id}|${escapeHtml(name)}" data-fid="ban-${kind.id}-${escapeHtml(name)}" data-tip="Zdejmij zakaz">${escapeHtml(name)}${icon('close')}</button>`).join('')}</div>`);
  const lifting = usedBy(`player:${player.n}`).filter((rule) => rule.acts.some((line) => ['R29', 'R30', 'R42'].includes(line.e))).length;
  return `<h4 class="ed-label">Zakazy mapy <small>${count}</small></h4>
    ${count === 0 ? '<p class="ed-note">Mapa niczego temu graczowi nie zakazuje.</p>' : BAN_KINDS.map(group).join('')}
    <select class="ed-input pl-adder" data-seat-add="ban" data-fid="add-ban" aria-label="Dodaj zakaz"><option value="">Dodaj zakaz…</option>${BAN_KINDS.map((kind) => `<optgroup label="${kind.label}">${kind.items.filter((name) => !player.bans[kind.id].includes(name)).map((name) => `<option value="${kind.id}|${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')}</optgroup>`).join('')}</select>
    <p class="ed-note">Zakazanego zawodu gracz się nie nauczy, zakazanego budynku nie postawi, zakazanego wyrobu nie wytworzy, dopóki reguła nie zdejmie zakazu („zdejmij zakaz mapy”). ${lifting === 0 ? 'Żadna reguła nie zdejmuje zakazów tego gracza.' : `Zakazy tego gracza zdejmuje ${lifting} ${plural(lifting, 'reguła', 'reguły', 'reguł')}.`}</p>`;
}

function offersHtml(player) {
  const amount = (index, key, value, label) => `<input class="ed-number" type="number" min="1" max="${MAX_OFFER_AMOUNT}" value="${value}" data-offer="${index}" data-key="${key}" data-fid="offer-${index}-${key}" aria-label="${label}">`;
  const good = (index, key, value, label) => `<select class="ed-input" data-offer="${index}" data-key="${key}" data-fid="offer-${index}-${key}" aria-label="${label}">${options(START_GOODS, value)}</select>`;
  const row = (offer, index) => `<li class="pl-offer"><b>${escapeHtml(offer.house)}</b>${remove('offer', index, `oferta: ${offer.house}`)}
    <span>kupiec oddaje</span><span class="ed-inline">${amount(index, 'giveAmount', offer.giveAmount, 'Ile oddaje kupiec')}×${good(index, 'give', offer.give, 'Co oddaje kupiec')}</span>
    <span>i dostaje</span><span class="ed-inline">${amount(index, 'takeAmount', offer.takeAmount, 'Ile dostaje kupiec')}×${good(index, 'take', offer.take, 'Co dostaje kupiec')}</span></li>`;
  const total = project.players.reduce((sum, other) => sum + (other.offers?.length ?? 0), 0);
  const houses = [...new Set(player.houses)];
  return `<h4 class="ed-label">Oferty handlowe <small>${player.offers.length}</small></h4>
    ${player.offers.length === 0 ? '' : `<ul class="pl-offers">${player.offers.map(row).join('')}</ul>`}
    <select class="ed-input pl-adder" data-seat-add="offer" data-fid="add-offer" aria-label="Dodaj ofertę w budynku" ${total >= MAX_OFFERS || houses.length === 0 ? 'disabled' : ''}><option value="">Dodaj ofertę w budynku…</option>${options(houses)}</select>
    <p class="ed-note">${COMPUTER_CONTROLS.has(player.control) ? 'Kupiec każdego gracza, z którym ten gracz jest w przyjaznych stosunkach w obie strony, wymieni w tym budynku towar po tym kursie. Komputer sam uzupełnia towar z oferty.' : `Gra handluje tylko w budynkach graczy, którymi steruje komputer. Przy sterowaniu „${escapeHtml(player.control)}” te oferty nie działają.`} Ofertę ma budynek, nie para graczy: o tym, kto może handlować, decydują stosunki. Na mapie najwyżej ${MAX_OFFERS} ofert, teraz ${total}.</p>`;
}

const advancedHtml = (player) => `<details class="re-advanced" ${player.neverDies || player.hiddenInMenu ? 'open' : ''}><summary data-fid="seat-advanced">Dla wprawnych</summary>
    <div class="ed-row"><span>Nie odpada z gry<small class="re-sub">Gra nie uznaje go za pokonanego i nie liczy go wśród rywali do pokonania.</small></span><button type="button" class="on-switch" role="switch" data-seat-flag="neverDies" data-fid="flag-neverDies" aria-checked="${player.neverDies}" aria-label="Nie odpada z gry" data-tip="playerneverdies"></button></div>
    <div class="ed-row"><span>Ukryty na liście graczy<small class="re-sub">Karta mapy i lobby nie wymieniają tego gracza.</small></span><button type="button" class="on-switch" role="switch" data-seat-flag="hiddenInMenu" data-fid="flag-hiddenInMenu" aria-checked="${player.hiddenInMenu}" aria-label="Ukryty na liście graczy" data-tip="playerhideinmenu"></button></div></details>`;

export const startExtrasHtml = (player) => `${papersHtml(player)}${bansHtml(player)}`;
export const seatExtrasHtml = (player) => `${offersHtml(player)}${advancedHtml(player)}`;

const edit = (player, label, apply) => change(`${label}: gracz ${player.n}`, apply, 'players');

// Returns true when the event belonged to one of these blocks.
export function handleSeat(event, player) {
  const target = event.target;
  if (event.type === 'change') {
    const add = target.dataset.seatAdd;
    if (add !== undefined) {
      const value = target.value;
      if (value === '') return true;
      if (add === 'paper') edit(player, 'papier na start', () => player.papers.push(paperOf(value).house ? { kind: value, house: START_HOUSES[1] } : { kind: value }));
      if (add === 'ban') edit(player, 'zakaz mapy', () => player.bans[value.split('|')[0]].push(value.split('|')[1]));
      if (add === 'offer') edit(player, 'oferta handlowa', () => player.offers.push({ house: value, ...DEFAULT_OFFER }));
      return true;
    }
    if (target.dataset.paperHouse !== undefined) return edit(player, 'papier na start', () => (player.papers[Number(target.dataset.paperHouse)].house = target.value)), true;
    if (target.dataset.offer !== undefined) {
      const { offer, key } = target.dataset;
      const value = key.endsWith('Amount') ? Math.max(1, Math.min(MAX_OFFER_AMOUNT, Math.round(Number(target.value)) || 1)) : target.value;
      return edit(player, 'oferta handlowa', () => (player.offers[Number(offer)][key] = value)), true;
    }
    return false;
  }
  if (target.closest('[data-seat="open"]')) return edit(player, 'otwarcie gracza', () => (player.control = player.controlBefore ?? 'Komputer')), true;
  const gone = target.closest('[data-seat-remove]');
  if (gone) {
    const list = { paper: 'papers', offer: 'offers' }[gone.dataset.seatRemove];
    return edit(player, gone.dataset.seatRemove === 'paper' ? 'papier na start' : 'oferta handlowa', () => player[list].splice(Number(gone.dataset.index), 1)), true;
  }
  const ban = target.closest('[data-ban-remove]');
  if (ban) {
    const [kind, name] = ban.dataset.banRemove.split('|');
    return edit(player, 'zdjęcie zakazu mapy', () => player.bans[kind].splice(player.bans[kind].indexOf(name), 1)), true;
  }
  const flag = target.closest('[data-seat-flag]')?.dataset.seatFlag;
  if (flag) return edit(player, flag === 'neverDies' ? 'gracz nie odpada z gry' : 'gracz ukryty na liście', () => (player[flag] = !player[flag])), true;
  return false;
}

// One line for the list: who is in the match and who is not.
export function seatsLine() {
  const closed = project.players.filter(isClosed).length;
  const playing = project.players.length - closed;
  return closed === 0 ? '' : `W grze: ${playing} ${plural(playing, 'gracz', 'graczy', 'graczy')}, ${closed} ${plural(closed, 'zamknięty', 'zamkniętych', 'zamkniętych')}.`;
}

export const closedRowNote = (player) => {
  const count = unitCount(player);
  return `<p class="pl-row__closed">${icon('lock')}Zamknięty: nie ma go w grze ani w lobby.${count === 0 ? '' : ` Ma na mapie: ${unitWords(count)}. Nic z tego nie powstaje i nie widać tego na mapie.`}</p>`;
};
