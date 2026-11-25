// The tabs "Drużyny i stosunki" and "Ustawienia pokoju". The attitude matrix exists only on a
// scenario; a change goes both ways unless the author splits the pair.

import { playerChip, playerText } from './data.js';
import { ATTITUDES, DEFAULT_ATTITUDE, PAIR_LOCKS, ROOM_SETTINGS, TEAM_COUNT } from './players-data.js';
import { isClosed } from './players-seat.js';
import { change, playerOf, project } from './state.js';

const FRIENDLY = 'przyjazny';
const splitKey = (a, b) => `${Math.min(a, b)}|${Math.max(a, b)}:split`;
// A lock belongs to the pair, whichever way the attitude goes.
const lockKey = (a, b, kind) => `${Math.min(a, b)}|${Math.max(a, b)}:lock:${kind}`;
const CLOSED_TAG = '<span class="ru-tag ru-tag--skipped">zamknięty</span>';
const sameTeam = (a, b) => playerOf(a).team !== null && playerOf(a).team === playerOf(b).team;
export const attitudeOf = (a, b) => (sameTeam(a, b) ? FRIENDLY : (project.attitudes[`${a}>${b}`] ?? DEFAULT_ATTITUDE));
const signOf = (attitude) => ATTITUDES.find((item) => item.id === attitude).sign;

function matrixHtml(ui) {
  const players = project.players;
  const cell = (from, to) => {
    if (from === to) return '<td class="pl-matrix__self" aria-hidden="true"></td>';
    const attitude = attitudeOf(from.n, to.n);
    const chosen = ui.pair !== null && ((ui.pair[0] === from.n && ui.pair[1] === to.n) || (ui.pair[0] === to.n && ui.pair[1] === from.n && !project.attitudes[splitKey(from.n, to.n)]));
    return `<td><button type="button" class="pl-cell" data-pair="${from.n}>${to.n}" data-fid="pair-${from.n}-${to.n}" data-attitude="${attitude}" aria-pressed="${chosen}" aria-label="${playerText(from)} wobec: ${playerText(to)}: ${attitude}" data-tip="${playerText(from)} wobec: ${playerText(to)}: ${attitude}${sameTeam(from.n, to.n) ? ' (ta sama drużyna)' : ''}">${signOf(attitude)}</button></td>`;
  };
  const number = (player) => `<span class="pl-number pl-number--small" style="--player:${player.colour}">${player.n}</span>`;
  return `<table class="pl-matrix" role="grid" aria-label="Stosunki między graczami"><thead><tr><th><small>kto ↓ wobec kogo →</small></th>${players.map((player) => `<th>${number(player)}</th>`).join('')}</tr></thead>
    <tbody>${players.map((from) => `<tr><th>${playerChip(from)}</th>${players.map((to) => cell(from, to)).join('')}</tr>`).join('')}</tbody></table>
    <p class="pl-legend">${ATTITUDES.map((item) => `<span><i class="pl-cell" data-attitude="${item.id}">${item.sign}</i>${item.id}</span>`).join('')}</p>`;
}

function pairHtml(ui) {
  if (ui.pair === null || ui.pair.some((n) => playerOf(n) === undefined)) return '<p class="ed-note">Kliknij pole w tabeli, żeby zmienić stosunek tej pary.</p>';
  const [a, b] = ui.pair;
  if (sameTeam(a, b)) return `<p class="ed-note">${playerText(playerOf(a))} i ${playerText(playerOf(b))} są w jednej drużynie, więc są wobec siebie przyjaźni. Zmień drużynę, żeby ustawić inny stosunek.</p>`;
  const split = project.attitudes[splitKey(a, b)] === true;
  const buttons = (from, to) => `<div class="on-segmented pl-attitudes" role="radiogroup">${ATTITUDES.map((item) => `<button type="button" data-attitude-set="${item.id}" data-from="${from}" data-to="${to}" data-fid="att-${from}-${to}-${item.id}" aria-pressed="${attitudeOf(from, to) === item.id}">${item.id}</button>`).join('')}</div>`;
  return `<div class="pl-pair"><p><b>${playerChip(playerOf(a))}</b> i <b>${playerChip(playerOf(b))}</b></p>
    ${split ? `<div class="ed-row"><span>${a} wobec ${b}</span>${buttons(a, b)}</div><div class="ed-row"><span>${b} wobec ${a}</span>${buttons(b, a)}</div>` : buttons(a, b)}
    <div class="ed-row"><span>w obie strony<small class="re-sub">Tak jak skutek reguły „ustaw stosunek … w obie strony”.</small></span><button type="button" class="on-switch" role="switch" data-split="${a}|${b}" data-fid="split" aria-checked="${!split}" aria-label="w obie strony"></button></div>
    ${locksHtml(a, b)}</div>`;
}

// Locks of the pair: what the two players may see and change in the diplomacy window.
function locksHtml(a, b) {
  const on = (lock) => project.attitudes[lockKey(a, b, lock.id)] === true;
  const count = PAIR_LOCKS.filter(on).length;
  return `<details class="re-advanced" ${count > 0 ? 'open' : ''}><summary data-fid="pair-locks">Blokady tej pary${count > 0 ? ` (${count})` : ''}</summary>
    ${PAIR_LOCKS.map((lock) => `<div class="ed-row"><span>${lock.label}<small class="re-sub">${lock.note}</small></span><button type="button" class="on-switch" role="switch" data-lock="${lock.id}" data-pair-of="${a}|${b}" data-fid="lock-${lock.id}" aria-checked="${on(lock)}" aria-label="${lock.label}" data-tip="${lock.id}"></button></div>`).join('')}
    <p class="ed-note">Blokada dotyczy pary w obie strony, także gdy stosunki ustawiasz osobno.</p></details>`;
}

export function renderTeams(ui) {
  if (project.players.length === 0) return '<p class="ed-note pl-pick">Najpierw dodaj graczy w zakładce „Gracze i starty”.</p>';
  const teamSelect = (player) => `<select class="ed-input" data-team-of="${player.n}" data-fid="teamof-${player.n}" aria-label="Drużyna: ${playerText(player)}"><option value="">bez drużyny</option>${Array.from({ length: TEAM_COUNT }, (_, index) => `<option value="${index + 1}" ${player.team === index + 1 ? 'selected' : ''}>Drużyna ${index + 1}</option>`).join('')}</select>`;
  const scenario = project.kind === 'scenario';
  return `<div data-teams><h3 class="on-section">Drużyny</h3>
    <p class="ed-note">Gracze jednej drużyny są wobec siebie przyjaźni i wygrywają razem.</p>
    <ul class="pl-teams">${project.players.map((player) => `<li ${isClosed(player) ? 'data-closed' : ''}>${playerChip(player)}${isClosed(player) ? CLOSED_TAG : ''}${teamSelect(player)}</li>`).join('')}</ul>
    ${project.players.some(isClosed) ? '<p class="ed-note">Zamknięty gracz zachowuje drużynę i stosunki. Zaczną działać, gdy go otworzysz.</p>' : ''}
    ${scenario ? '' : `<div class="ed-row"><span>gracze mogą zmienić<small class="re-sub">Drużyny z mapy są wtedy tylko propozycją dla pokoju.</small></span><button type="button" class="on-switch" role="switch" data-teams-lock data-fid="teams-lock" aria-checked="${project.room.teams?.open !== false}" aria-label="Gracze mogą zmienić drużyny"></button></div>`}
    <h3 class="on-section">Stosunki</h3>
    ${scenario ? `<p class="ed-note">Stosunek na początku gry. Wiersz mówi, kto; kolumna, wobec kogo. Reguły mogą go potem zmieniać.</p>${matrixHtml(ui)}${pairHtml(ui)}` : '<p class="ed-note">W potyczce o stosunkach decydują drużyny, a potem dyplomacja w trakcie gry. Tabela stosunków jest w scenariuszu, gdzie z góry wiadomo, kto kim gra.</p>'}</div>`;
}

export function renderRoom() {
  const row = (setting) => {
    const state = project.room[setting.id];
    return `<li class="pl-setting"><label for="room-${setting.id}">${setting.label}</label>
      <select class="ed-input" id="room-${setting.id}" data-room="${setting.id}" data-fid="room-${setting.id}">${setting.options.map((option) => `<option ${option === state.value ? 'selected' : ''}>${option}</option>`).join('')}</select>
      <button type="button" class="on-switch" role="switch" data-room-lock="${setting.id}" data-fid="lock-${setting.id}" aria-checked="${state.open}" aria-label="${setting.label}: gracze mogą zmienić" data-tip="${state.open ? 'Gracze mogą zmienić to ustawienie w pokoju' : 'Ustawienie zablokowane: pokój gra tak, jak ustawiła mapa'}"></button>
      ${setting.note ? `<small>${setting.note}</small>` : ''}</li>`;
  };
  const locked = ROOM_SETTINGS.filter((setting) => !project.room[setting.id].open).length;
  const colours = project.kind === 'scenario' ? '' : `<div class="ed-row pl-fixedcolours"><span>Kolory z mapy<small class="re-sub">Pokój nie pozwala zmieniać kolorów graczy.</small></span><button type="button" class="on-switch" role="switch" data-fixed-colours data-fid="fixed-colours" aria-checked="${project.room.fixedColours === true}" aria-label="Kolory z mapy" data-tip="playerfixcolors"></button></div>`;
  return `<div data-room-tab>${colours}<p class="ed-note">Wartości, z którymi pokój otwiera tę mapę. Przełącznik po prawej to „gracze mogą zmienić”: wyłączony blokuje ustawienie w pokoju.</p>
    <div class="pl-settinghead"><span>Ustawienie</span><span>gracze mogą zmienić</span></div>
    <ul class="pl-settings">${ROOM_SETTINGS.map(row).join('')}</ul>
    <p class="ed-note">${locked === 0 ? 'Nic nie jest zablokowane.' : `Zablokowane: ${locked} z ${ROOM_SETTINGS.length}.`} ${project.kind === 'scenario' ? 'W scenariuszu warto zablokować to, na czym opierają się reguły.' : 'W potyczce zwykle zostawia się wybór graczom.'}</p></div>`;
}

function setAttitude(from, to, attitude) {
  const both = project.attitudes[splitKey(from, to)] !== true;
  change(`stosunek graczy ${from} i ${to}`, () => {
    project.attitudes[`${from}>${to}`] = attitude;
    if (both) project.attitudes[`${to}>${from}`] = attitude;
  }, 'players');
}

// Returns true when the event belonged to one of the two tabs.
export function handleTeams(event, ui) {
  const target = event.target;
  if (target.closest('[data-teams], [data-room-tab]') === null) return false;
  if (event.type === 'change') {
    if (target.dataset.teamOf !== undefined) {
      const player = playerOf(Number(target.dataset.teamOf));
      change(`drużyna gracza ${player.n}`, () => (player.team = target.value === '' ? null : Number(target.value)), 'players');
    }
    if (target.dataset.room) change(`ustawienie pokoju: ${ROOM_SETTINGS.find((setting) => setting.id === target.dataset.room).label}`, () => (project.room[target.dataset.room].value = target.value), 'players');
    return true;
  }
  const pair = target.closest('[data-pair]');
  if (pair) {
    ui.pair = pair.dataset.pair.split('>').map(Number);
    ui.render();
    return true;
  }
  const set = target.closest('[data-attitude-set]');
  if (set) return setAttitude(Number(set.dataset.from), Number(set.dataset.to), set.dataset.attitudeSet), true;
  const split = target.closest('[data-split]');
  if (split) {
    const [a, b] = split.dataset.split.split('|').map(Number);
    const key = splitKey(a, b);
    change(`stosunek graczy ${a} i ${b}: ${project.attitudes[key] ? 'w obie strony' : 'osobno'}`, () => {
      if (project.attitudes[key]) {
        delete project.attitudes[key];
        project.attitudes[`${b}>${a}`] = attitudeOf(a, b);
      } else project.attitudes[key] = true;
    }, 'players');
    return true;
  }
  const pairLock = target.closest('[data-lock]');
  if (pairLock) {
    const [a, b] = pairLock.dataset.pairOf.split('|').map(Number);
    const key = lockKey(a, b, pairLock.dataset.lock);
    change(`blokada stosunku graczy ${a} i ${b}`, () => (project.attitudes[key] ? delete project.attitudes[key] : (project.attitudes[key] = true)), 'players');
    return true;
  }
  if (target.closest('[data-fixed-colours]')) return change('kolory z mapy', () => (project.room.fixedColours = project.room.fixedColours !== true), 'players'), true;
  const lock = target.closest('[data-room-lock]');
  if (lock) return change(`gracze mogą zmienić: ${ROOM_SETTINGS.find((setting) => setting.id === lock.dataset.roomLock).label}`, () => (project.room[lock.dataset.roomLock].open = !project.room[lock.dataset.roomLock].open), 'players'), true;
  if (target.closest('[data-teams-lock]')) return change('gracze mogą zmienić drużyny', () => (project.room.teams = { open: project.room.teams?.open === false }), 'players'), true;
  return true;
}
