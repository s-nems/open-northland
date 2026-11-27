// "Dodatki": the add-ons a map can switch on, each with its own form, and the list of sub-maps.
// Fields follow RULES.md section 7; bounds are the ones the game's module schema accepts.

import { formatTime, icon, parseTime, playerText } from './data.js';
import { toast } from './feedback.js';
import { LISTS } from './rules-data.js';
import { escapeHtml } from './rules-model.js';
import { edit, select, selectedOf } from './rules-ui.js';
import { project } from './state.js';

const MAX_MEN = 500;
const MAX_GUARD = 2000;
const MAX_CREW = 50;
const MAX_LANDINGS = 5;
const MIN_REPEAT = '1:00';
const HERO_SCALE = [50, 200];
const TIMELINE_SECONDS = 3600;
const TIMELINE_TICKS = 6;
const SOLDIERS = LISTS.job.slice(0, 3);

// A field: [key, label, type, extra]. Types: player, point, area, list:<name>, number, time, text,
// check. A "rows" field is a table: [key, label, 'rows', { columns, add, max }].
const ADDONS = [
  {
    id: 'siege',
    name: 'Oblężenie',
    note: 'Twierdza komputera wysyła rosnące fale na wybranych graczy, lądem i morzem.',
    groups: [
      ['Twierdza', [['seat', 'Gracz twierdzy', 'player'], ['keep', 'Budynek twierdzy', 'list:house'], ['area', 'Obszar twierdzy', 'area'], ['tribe', 'Plemię załogi', 'list:tribe'],
        ['jobMix', 'Skład załogi', 'rows', { columns: [['job', 'Zawód', 'list:job'], ['weight', 'Waga (1 do 100)', 'number', [1, 100]]], add: 'Dodaj zawód' }]]],
      ['Ataki', [['launches', 'Starty', 'rows', { columns: [['at', 'Po czasie', 'time'], ['men', `Piesi (do ${MAX_MEN})`, 'number', [0, MAX_MEN]], ['ships', `Statki (do ${MAX_LANDINGS})`, 'number', [0, MAX_LANDINGS]], ['notice', 'Komunikat (PL)', 'text']], add: 'Dodaj start' }],
        ['every', `Potem powtarzaj co (od ${MIN_REPEAT})`, 'time'], ['waves', 'Rozmiary kolejnych fal, po kolei', 'text'], ['endDead', 'Atak kończy się, gdy zginie (%)', 'number', [1, 100]], ['notice', 'Komunikat domyślny (PL)', 'text']]],
      ['Cele', [['targets', 'Kogo atakuje', 'rows', { columns: [['seat', 'Cel', 'player'], ['raider', 'Napastnik', 'player'], ['march', 'Dokąd maszeruje', 'point'], ['sea', 'Desant: na morzu', 'point'], ['shore', 'Desant: na brzegu', 'point']], add: 'Dodaj cel' }]]],
      ['Straż twierdzy', [['guardBase', `Straż na start (do ${MAX_GUARD})`, 'number', [0, MAX_GUARD]], ['guardStep', 'Przyrost na każdego gracza', 'number', [0, MAX_GUARD]], ['guardStepTime', 'Przyrost co', 'time'], ['guardMax', 'Najwyżej na gracza', 'number', [0, MAX_GUARD]], ['refill', 'Uzupełnianie co', 'time']]],
      ['Części dodatkowe', [['landings', 'Desanty ze statków', 'check'], ['shipMen', `Ludzi na statek (do ${MAX_CREW})`, 'number', [0, MAX_CREW]], ['catapults', 'Katapulty wracają po', 'time'], ['builders', 'Budowniczowie twierdzy', 'number', [0, MAX_CREW]], ['porters', 'Tragarze z wozem', 'check'],
        ['towers', 'Załoga wież', 'rows', { columns: [['job', 'Zawód', 'list:job'], ['count', `Ilu (1 do ${MAX_CREW})`, 'number', [1, MAX_CREW]]], add: 'Dodaj zawód' }]]],
    ],
    make: () => ({ seat: project.players.at(-1)?.n ?? null, keep: 'Wieża obronna', area: null, tribe: 'Wiking', jobMix: [{ job: 'Miecznik', weight: 60 }, { job: 'Łucznik', weight: 40 }], launches: [{ at: 600, men: 12, ships: 0, notice: 'Nadchodzi pierwszy atak' }, { at: 1200, men: 20, ships: 1, notice: '' }], every: 600, waves: '20, 28, 36', endDead: 80, notice: 'Wróg znów atakuje', targets: [{ seat: project.players[0]?.n ?? null, raider: project.players.at(-1)?.n ?? null, march: null, sea: null, shore: null }], guardBase: 20, guardStep: 5, guardStepTime: 600, guardMax: 60, refill: 120, landings: true, shipMen: 10, catapults: 300, builders: 2, porters: false, towers: [{ job: 'Łucznik', count: 2 }] }),
  },
  {
    id: 'gear',
    name: 'Dostawy uzbrojenia w czasie',
    note: 'O ustalonych porach wybrani gracze dostają broń i zbroje albo lepszą broń za starą.',
    groups: [['Kogo dotyczy', [['seats', 'Gracze', 'seats']]], ['Kroki', [['steps', 'Dostawy, w kolejności czasu', 'rows', { columns: [['at', 'Po czasie', 'time'], ['notice', 'Komunikat (PL)', 'text'], ['goods', 'Towary', 'list:good'], ['chance', 'Szansa (%)', 'number', [1, 100]], ['from', 'Ulepsz z', 'list:good'], ['to', 'na', 'list:good']], add: 'Dodaj krok' }]]]],
    make: () => ({ seats: project.players.map((player) => player.n), steps: [{ at: 900, notice: 'Kowale wykuli pierwsze miecze', goods: 'Długi miecz', chance: 100, from: 'Żelazne narzędzie', to: 'Długi miecz' }, { at: 1800, notice: '', goods: 'Kolczuga', chance: 50, from: '', to: '' }] }),
  },
  {
    id: 'heroes',
    name: 'Bohaterowie',
    note: 'Postacie z imieniem, które stoją na mapie od początku gry.',
    groups: [['Postacie', [['placed', 'Bohaterowie na mapie', 'rows', { columns: [['seat', 'Gracz', 'player'], ['job', 'Zawód', 'list:job'], ['point', 'Punkt', 'point'], ['hp', 'Zdrowie', 'number', [1, 1000000]], ['gear', 'Wyposażenie', 'list:good'], ['name', 'Imię (PL)', 'text'], ['look', 'Wygląd bohatera', 'check'], ['scale', `Rozmiar % (${HERO_SCALE[0]} do ${HERO_SCALE[1]})`, 'number', HERO_SCALE]], add: 'Dodaj bohatera' }]]]],
    make: () => ({ placed: [{ seat: project.players[0]?.n ?? null, job: 'Miecznik', point: project.places.find((place) => place.kind === 'point')?.id ?? null, hp: 400, gear: 'Kolczuga', name: 'Bjarni', look: true, scale: 120 }] }),
  },
  { id: 'drops', name: 'Bez łupów po poległych', note: 'Polegli wybranych graczy nic po sobie nie zostawiają.', groups: [['Gracze', [['seats', 'Polegli tych graczy nic nie zostawiają', 'seats']]]], make: () => ({ seats: [] }) },
  { id: 'demob', name: 'Start bez wojska', note: 'Gracze sterowani przez komputer zaczynają z cywilami zamiast żołnierzy.', groups: [], make: () => ({}) },
  { id: 'mode', name: 'Tryb tej mapy', note: 'Ta mapa jest trybem innej mapy: ta sama plansza, inne zasady.', groups: [['Tryb', [['of', 'Mapa, której to tryb', 'text'], ['name', 'Nazwa trybu (PL)', 'text'], ['line', 'Jedno zdanie o trybie (PL)', 'text']]]], make: () => ({ of: '', name: '', line: '' }) },
];
const addonOf = (id) => ADDONS.find((addon) => addon.id === id);

// The form values of an add-on live in the map from the first time it is opened or switched on.
function stateOf(id) {
  project.addons ??= {};
  project.addons[id] ??= { on: project.demo === 'fiord' && id === 'heroes', ...addonOf(id).make() };
  return project.addons[id];
}

const summaryOf = (addon) => {
  const state = project.addons?.[addon.id];
  if (!state?.on) return 'wyłączone';
  if (addon.id === 'heroes') return `włączone · postacie: ${state.placed.length}`;
  if (addon.id === 'siege') return `włączone · starty: ${state.launches.length}`;
  return 'włączone';
};

export function renderAddonList(box) {
  const chosen = selectedOf('addon');
  for (const addon of ADDONS) stateOf(addon.id);
  box.innerHTML = `<h3 class="on-section">Dodatki do rozgrywki</h3><p class="ed-note">Gotowe mechaniki, które mapa włącza i ustawia. Każdy dodatek ma własny formularz po prawej.</p>
    <ul class="ru-items">${ADDONS.map((addon) => `<li><button type="button" class="ru-item" data-addon="${addon.id}" aria-current="${addon.id === chosen}"><i class="ru-shape" data-kind="addon" data-on="${project.addons?.[addon.id]?.on === true}"></i><b>${addon.name}</b><small>${addon.note}</small><span>${summaryOf(addon)}</span></button></li>`).join('')}</ul>
    <p class="ed-note">Domyślne ustawienie „Złoża” jest w etapie Gracze, w zakładce Ustawienia pokoju.</p>
    <h3 class="on-section">Mapy podrzędne</h3><p class="ed-note">Mapa może mieć w sobie inne mapy, na przykład jaskinię. Reguła przenosi tam gracza skutkiem „przejdź na mapę podrzędną”.</p>
    <ul class="ru-entries">${project.submaps.map((name) => `<li><span>${escapeHtml(name)} · 80 x 80 pól</span><button type="button" class="on-button" data-submap="open">Edytuj</button></li>`).join('')}<li><span>Nowa mapa w tym samym projekcie</span><button type="button" class="on-button" data-submap="add">${icon('plus')}Dodaj mapę podrzędną</button></li></ul>`;
  box.onclick = (event) => {
    const addon = event.target.closest('[data-addon]')?.dataset.addon;
    if (addon) select('addon', addon);
    if (event.target.closest('[data-submap]')) toast('Makieta: mapy podrzędne mają tu tylko listę. Przełącznik mapy jest na górnym pasku.');
  };
}

// ---------- form controls ----------
const playerOptions = () => project.players.map((player) => [player.n, playerText(player)]);
const placeOptions = (kind) => project.places.filter((place) => place.kind === kind).map((place) => [place.id, place.name]);
const optionsHtml = (items, value, empty) => `<option value="">${empty}</option>${items.map(([id, label]) => `<option value="${escapeHtml(String(id))}" ${String(id) === String(value ?? '') ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}`;

function control(path, type, value, extra, label) {
  const bind = `data-ad="${path}" data-type="${type}" aria-label="${label}"`;
  if (type === 'player') return `<select class="ed-input" ${bind}>${optionsHtml(playerOptions(), value, 'wybierz gracza')}</select>`;
  if (type === 'point' || type === 'area') return `<select class="ed-input" ${bind}>${optionsHtml(placeOptions(type), value, type === 'area' ? 'wybierz obszar' : 'wybierz punkt')}</select>`;
  if (type.startsWith('list:')) return `<select class="ed-input" ${bind}>${optionsHtml((type === 'list:job' ? [...SOLDIERS, ...LISTS.job.slice(3)] : LISTS[type.slice(5)]).map((item) => [item, item]), value, 'brak')}</select>`;
  if (type === 'number') return `<input class="ed-number" type="number" min="${extra[0]}" max="${extra[1]}" value="${value ?? ''}" ${bind}>`;
  if (type === 'time') return `<input class="ed-number" value="${value === null || value === undefined ? '' : formatTime(value)}" ${bind}>`;
  if (type === 'check') return `<button type="button" class="on-switch" role="switch" aria-checked="${value === true}" ${bind}></button>`;
  if (type === 'seats') return `<span class="ed-chips">${project.players.map((player) => `<button type="button" class="on-button" data-ad="${path}" data-type="seat" data-seat="${player.n}" aria-pressed="${(value ?? []).includes(player.n)}">${escapeHtml(playerText(player))}</button>`).join('') || '<span class="ed-note">Najpierw dodaj graczy.</span>'}</span>`;
  return `<input class="ed-input" value="${escapeHtml(String(value ?? ''))}" ${bind}>`;
}

function rowsHtml(path, rows, { columns, add }) {
  return `<table class="ed-table ad-rows"><thead><tr>${columns.map(([, label]) => `<th>${label}</th>`).join('')}<th></th></tr></thead>
    <tbody>${rows.map((row, index) => `<tr>${columns.map(([key, label, type, extra]) => `<td>${control(`${path}.${index}.${key}`, type, row[key], extra, label)}</td>`).join('')}<td><button type="button" class="re-remove" data-ad-remove="${path}.${index}" aria-label="Usuń wiersz" data-tip="Usuń wiersz">${icon('close')}</button></td></tr>`).join('')}</tbody></table>
    <button type="button" class="on-button" data-ad-add="${path}">${icon('plus')}${add}</button>`;
}

// The first hour of a siege: every launch as a mark, then the repeat beat.
function timeline(state) {
  const marks = state.launches.map((launch) => launch.at);
  for (let at = (marks.at(-1) ?? 0) + state.every; at <= TIMELINE_SECONDS && state.every > 0; at += state.every) marks.push(at);
  const ticks = Array.from({ length: TIMELINE_TICKS + 1 }, (_, index) => `<small style="left:${(index / TIMELINE_TICKS) * 100}%">${formatTime((TIMELINE_SECONDS / TIMELINE_TICKS) * index)}</small>`).join('');
  return `<div class="ad-timeline" role="img" aria-label="Ataki w pierwszej godzinie: ${marks.filter((at) => at <= TIMELINE_SECONDS).map(formatTime).join(', ')}">${marks.filter((at) => at <= TIMELINE_SECONDS).map((at, index) => `<i data-repeat="${index >= state.launches.length}" style="left:${(at / TIMELINE_SECONDS) * 100}%"></i>`).join('')}${ticks}</div>
    <p class="ed-note">Pierwsza godzina gry. Pełny znak to start z tabeli, pusty to powtórzenie.</p>`;
}

export function renderAddonDetail(detail, id) {
  const addon = addonOf(id);
  const state = stateOf(id);
  const fieldHtml = ([key, label, type, extra]) => type === 'rows' ? `<div class="ad-wide"><h4 class="ed-label">${label}</h4>${rowsHtml(key, state[key], extra)}</div>` : `<label class="ed-field${type === 'seats' ? ' ad-wide' : ''}"><span>${label}</span>${control(key, type, state[key], extra, label)}</label>`;
  detail.innerHTML = `<article class="re ad" data-addon="${id}"><header class="re-head"><h3 class="re-title">${addon.name}</h3>
      <label class="re-state__item"><span>${state.on ? 'Włączony' : 'Wyłączony'}</span><button type="button" class="on-switch" role="switch" data-ad="on" data-type="check" aria-checked="${state.on}" aria-label="Włącz dodatek ${addon.name}"></button></label></header>
    <p class="ed-note">${addon.note} ${state.on ? '' : 'Dopóki dodatek jest wyłączony, gra nie dostaje jego ustawień, ale edytor je pamięta.'}</p>
    ${id === 'siege' ? timeline(state) : ''}
    ${addon.groups.map(([title, fields]) => `<h3 class="on-section">${title}</h3><div class="ad-form">${fields.map(fieldHtml).join('')}</div>`).join('')}
    <p class="ed-note">Teksty oznaczone (PL) piszesz po polsku. Tłumaczenia dodasz w etapie Teksty i pliki.</p></article>`;
  const at = (path) => {
    const keys = path.split('.');
    return [keys.slice(0, -1).reduce((value, key) => value[key], state), keys.at(-1)];
  };
  const label = `dodatek: ${addon.name}`;
  detail.oninput = null;
  detail.onchange = (event) => {
    const { ad, type } = event.target.dataset;
    if (ad === undefined || type === 'check' || type === 'seat') return;
    const raw = event.target.value;
    const value = type === 'number' ? Math.min(Number(event.target.max), Math.max(Number(event.target.min), Number(raw))) : type === 'time' ? parseTime(raw) : type === 'player' ? (raw === '' ? null : Number(raw)) : raw === '' && type !== 'text' ? null : raw;
    edit(label, () => {
      const [holder, key] = at(ad);
      holder[key] = value;
    });
  };
  detail.onclick = (event) => {
    const target = event.target.closest('[data-ad], [data-ad-add], [data-ad-remove]');
    if (target === null) return;
    const { ad, type, adAdd, adRemove, seat } = target.dataset;
    if (adAdd) {
      const columns = addon.groups.flatMap(([, fields]) => fields).find(([key]) => key === adAdd)[3].columns;
      edit(label, () => state[adAdd].push(Object.fromEntries(columns.map(([key, , kind, extra]) => [key, kind === 'number' ? extra[0] : kind === 'time' ? 600 : kind === 'check' ? false : kind === 'text' ? '' : null]))));
    } else if (adRemove) {
      const [holder, index] = at(adRemove);
      edit(label, () => holder.splice(Number(index), 1));
    } else if (type === 'check') {
      edit(ad === 'on' ? `${state.on ? 'wyłączenie' : 'włączenie'}: ${addon.name}` : label, () => {
        const [holder, key] = at(ad);
        holder[key] = holder[key] !== true;
      });
    } else if (type === 'seat') {
      edit(label, () => {
        const list = state[ad];
        const n = Number(seat);
        if (list.includes(n)) list.splice(list.indexOf(n), 1);
        else list.push(n);
      });
    }
  };
}
