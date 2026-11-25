// The properties block of "Zaznacz": what the selected objects are, whose they are, where they
// stand, which groups hold them and which rules use those groups.

import { playerLabel, plural } from './data.js';
import { DEFAULT_COUNT, KIND, KINDS, MAX_AMOUNT, MAX_COUNT, SUB_LABELS, categoryOf } from './objects-data.js';
import { groupsOf } from './objects-tools.js';
import { LISTS } from './rules-data.js';
import { escapeHtml, usedBy } from './rules-model.js';
import { orderOf, project } from './state.js';

const MAX_RULE_LINKS = 6;
const STOCK_GOODS = LISTS.good;
const DEFAULT_STOCK = 20;
const NOBODY_VALUE = 'none';
// A growing object's level, from the youngest state to the grown one.
const GROWTH = ['siewka', 'młode', 'podrośnięte', 'dorosłe'];
const GROWN = GROWTH.length - 1;
// Stand-ins for the game's chest contents, which the format stores as a number from 1 to 96.
const CHEST_CONTENTS = ['1: żywność', '2: trzech cywilów', '3: papier na studnię', '4: złoto', '5: broń'];
const OFFER = { give: 'Drewno', giveAmount: 10, take: 'Żelazo', takeAmount: 2 };

// Player chips plus "niczyje". `current` is a player number, null, or undefined when owners differ.
export function ownerChips(current, attribute) {
  const chip = (value, label, tip, colour) => `<button type="button" class="ob-owner" ${attribute}="${value}" aria-pressed="${current === (value === NOBODY_VALUE ? null : value)}" data-tip="${escapeHtml(tip)}" ${colour ? `style="--player:${colour}"` : ''}>${label}</button>`;
  return `<div class="ob-owners" role="toolbar" aria-label="Właściciel">${chip(NOBODY_VALUE, 'niczyje', 'Bez właściciela')}${project.players.map((player) => chip(player.n, player.n, `gracz ${playerLabel(player)}`, player.colour)).join('')}</div>`;
}
export const ownerFrom = (value) => (value === NOBODY_VALUE ? null : Number(value));

const field = (label, control) => `<label class="ob-field"><span>${label}</span>${control}</label>`;
const number = (key, value, max, label) => `<input class="ed-number" type="number" min="1" max="${max}" value="${value}" data-prop="${key}" aria-label="${label}">`;
const options = (items, value) => items.map(([id, label]) => `<option value="${escapeHtml(String(id))}" ${String(id) === String(value ?? '') ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');

function rulesHtml(groups) {
  const rules = [...new Set(groups.flatMap((group) => usedBy(`group:${group.id}`)))];
  if (groups.length === 0) return '';
  if (rules.length === 0) return '<h4 class="ed-label">Używają go reguły</h4><p class="ed-note">Żadna reguła nie używa jego grup.</p>';
  const shown = rules.slice(0, MAX_RULE_LINKS);
  return `<h4 class="ed-label">Używają go reguły</h4><ul class="ob-links">${shown.map((rule) => `<li><button type="button" class="ru-link" data-open-rule="${rule.id}">#${orderOf(rule)} „${escapeHtml(rule.name)}”</button></li>`).join('')}</ul>
    ${rules.length > shown.length ? `<p class="ed-note">i jeszcze ${rules.length - shown.length}. Wszystkie pokaże grupa w etapie Reguły.</p>` : ''}`;
}

function familyHtml(object) {
  const people = project.objects.filter((other) => other !== object && KIND[other.kind]?.sub === 'person' && other.owner === object.owner);
  const names = [['', 'brak'], ...people.map((other) => [other.id, `${other.kind} (${other.x}, ${other.y})`])];
  return `<h4 class="ed-label">Rodzina</h4>
    ${field('Małżonek', `<select class="ed-input" data-prop="spouse">${options(names, object.spouse)}</select>`)}
    ${field('Dziecko kobiety', `<select class="ed-input" data-prop="mother">${options(names, object.mother)}</select>`)}
    <p class="ed-note">Para mieszka razem od początku gry, a dziecko wprowadza się do domu matki.</p>`;
}

function stockHtml(object) {
  const rows = Object.entries(object.stock ?? {}).map(([good, amount]) => `<li><span>${escapeHtml(good)}</span><input class="ed-number" type="number" min="1" max="${MAX_AMOUNT}" value="${amount}" data-stock="${escapeHtml(good)}" aria-label="Ile: ${escapeHtml(good)}"><button type="button" class="on-button" data-stock-remove="${escapeHtml(good)}" aria-label="Usuń towar ${escapeHtml(good)}">Usuń</button></li>`);
  const free = STOCK_GOODS.filter((good) => object.stock?.[good] === undefined);
  return `<h4 class="ed-label">Zapasy w budynku</h4>${rows.length === 0 ? '<p class="ed-note">Budynek zaczyna pusty.</p>' : `<ul class="ob-stock">${rows.join('')}</ul>`}
    <select class="ed-input ob-wide" data-stock-add aria-label="Dodaj towar"><option value="">Dodaj towar…</option>${options(free.map((good) => [good, `${DEFAULT_STOCK} × ${good}`]))}</select>`;
}

// The offers belong to the building's group; a building in none gets a group of its own with the first offer.
function offersHtml(object) {
  const offers = object.offers ?? [];
  const goods = (key, index, value) => `<select class="ed-input" data-offer="${index}" data-offer-key="${key}" aria-label="Towar">${options(STOCK_GOODS.map((good) => [good, good]), value)}</select>`;
  const amount = (key, index, value) => `<input class="ed-number" type="number" min="1" max="${MAX_AMOUNT}" value="${value}" data-offer="${index}" data-offer-key="${key}" aria-label="Ile sztuk">`;
  const owner = object.owner === null || object.owner === undefined ? undefined : project.players.find((player) => player.n === object.owner);
  const trades = owner !== undefined && ['Komputer', 'AI mapy'].includes(owner.control);
  return `<h4 class="ed-label">Oferty handlowe</h4>
    ${offers.length === 0 ? '' : `<ul class="ob-offers">${offers.map((offer, index) => `<li><span>kupiec oddaje</span><span class="ed-inline">${amount('giveAmount', index, offer.giveAmount)}×${goods('give', index, offer.give)}</span><span>i dostaje</span><span class="ed-inline">${amount('takeAmount', index, offer.takeAmount)}×${goods('take', index, offer.take)}</span><button type="button" class="on-button" data-offer-remove="${index}">Usuń ofertę</button></li>`).join('')}</ul>`}
    <button type="button" class="on-button ob-wide" data-offer-add>Dodaj ofertę</button>
    <p class="ed-note">${trades ? 'Kupiec przyjaznego gracza wymieni tu towar po tym kursie.' : 'Gra handluje tylko w budynkach graczy, którymi steruje komputer: u tego właściciela oferta nie zadziała.'} Te same oferty widać w etapie Gracze, w starcie właściciela.</p>`;
}

function single(object) {
  const item = KIND[object.kind];
  const groups = groupsOf(object);
  const siblings = KINDS.filter((other) => other.category === item.category && other.sub === item.sub);
  const kindName = item.sub ? SUB_LABELS[item.sub] : categoryOf(item.category).label;
  const groupable = item.sub === 'person' || item.sub === 'building' || item.sub === 'vehicle';
  return `<h4 class="ob-props__title">${escapeHtml(object.kind)}<small>${kindName}</small></h4>
    ${field('Rodzaj', `<select class="ed-input" data-prop="kind">${options(siblings.map((other) => [other.label, other.label]), object.kind)}</select>`)}
    ${item.ownable ? `<div class="ob-field"><span>Właściciel</span>${ownerChips(object.owner, 'data-prop-owner')}</div>` : ''}
    ${item.amount ? field(`Ilość: ${item.good}`, number('amount', object.amount, MAX_AMOUNT, 'Ilość surowca')) : ''}
    ${item.count ? field('Ile zwierząt w stadzie', number('count', object.count ?? DEFAULT_COUNT, MAX_COUNT, 'Ile zwierząt')) : ''}
    ${item.category === 'trees' ? field('Wzrost', `<select class="ed-input" data-prop="growth">${options(GROWTH.map((word, level) => [level, word]), object.growth ?? GROWN)}</select>`) : ''}
    ${item.sub === 'chest' ? field('Zawartość skrzyni', `<select class="ed-input" data-prop="contents">${options(CHEST_CONTENTS.map((word) => [word, word]), object.contents ?? CHEST_CONTENTS[0])}</select>`) : ''}
    <div class="ob-field"><span>Pozycja (hexy)</span><span class="ed-inline"><input class="ed-number" type="number" min="0" value="${object.x}" data-prop="x" aria-label="Pozycja x w hexach"><input class="ed-number" type="number" min="0" step="2" value="${object.y}" data-prop="y" aria-label="Pozycja y w hexach"></span></div>
    ${groupable ? `<h4 class="ed-label">Grupy</h4>${groups.length === 0 ? '<p class="ed-note">W żadnej grupie. Do grupy dodasz go w etapie Reguły, w zakładce Grupy.</p>' : `<ul class="ob-links">${groups.map((group) => `<li><button type="button" class="ru-link" data-open-group="${group.id}">„${escapeHtml(group.name)}”</button></li>`).join('')}</ul>`}` : ''}
    ${rulesHtml(groups)}
    ${item.sub === 'person' ? familyHtml(object) : ''}${item.sub === 'building' ? `${stockHtml(object)}${offersHtml(object)}` : ''}`;
}

function several(objects) {
  const counts = new Map();
  for (const object of objects) counts.set(object.kind, (counts.get(object.kind) ?? 0) + 1);
  const owners = new Set(objects.map((object) => object.owner));
  const ownable = objects.every((object) => KIND[object.kind].ownable);
  const groups = [...new Set(objects.flatMap(groupsOf))];
  return `<h4 class="ob-props__title">Zaznaczono ${objects.length} ${plural(objects.length, 'obiekt', 'obiekty', 'obiektów')}</h4>
    <p class="ed-note">${[...counts].map(([kind, count]) => `${count} × ${escapeHtml(kind)}`).join(', ')}</p>
    ${ownable ? `<div class="ob-field"><span>Właściciel wszystkich</span>${ownerChips(owners.size === 1 ? [...owners][0] : undefined, 'data-prop-owner')}</div>` : ''}
    ${groups.length === 0 ? '' : `<h4 class="ed-label">Grupy</h4><ul class="ob-links">${groups.map((group) => `<li><button type="button" class="ru-link" data-open-group="${group.id}">„${escapeHtml(group.name)}”</button></li>`).join('')}</ul>`}
    <p class="ed-note">Przeciągnij zaznaczone po mapie, żeby je przenieść.</p>`;
}

export const propsHtml = (objects) => `<div class="ob-props">${objects.length === 1 ? single(objects[0]) : several(objects)}</div>`;
export { DEFAULT_STOCK, OFFER };
