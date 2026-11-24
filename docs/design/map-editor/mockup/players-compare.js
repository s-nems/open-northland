// "Porównanie startów": one row per player, what lies around each start. The weakest value of a
// column carries a sign and a word, never colour alone.

import { icon, playerChip } from './data.js';
import { nodeWorld } from './map-view.js';
import { STEEP_HEIGHT, fromNode, mulberry } from './placeholder-terrain.js';
import { SURROUNDINGS_HEXES } from './players-data.js';
import { hexDistance } from './players-start.js';
import { playerOf, project } from './state.js';

const FALLBACK_SEED = 4100;
const COLUMNS = [
  { id: 'build', label: 'Miejsce pod budowę', unit: 'pól' },
  { id: 'trees', label: 'Drzewa', unit: '' },
  { id: 'rocks', label: 'Kamień', unit: '' },
  { id: 'deposits', label: 'Złoża', unit: 'jedn.' },
  { id: 'fish', label: 'Ryby', unit: 'ławic' },
  { id: 'rival', label: 'Do najbliższego rywala', unit: 'hexów' },
];
const OBJECT_COLUMNS = ['trees', 'rocks', 'deposits', 'fish'];

function buildable(terrain, start) {
  const reach = Math.ceil(SURROUNDINGS_HEXES / 2);
  const centre = fromNode(start.x, start.y);
  let count = 0;
  for (let r = centre.r - reach; r <= centre.r + reach; r++) {
    for (let c = centre.c - reach; c <= centre.c + reach; c++) {
      if (!terrain.inside(c, r)) continue;
      const index = terrain.index(c, r);
      const kind = terrain.kindOf(index);
      if (!kind.blocked && !kind.walkOnly && terrain.height[index] < STEEP_HEIGHT) count++;
    }
  }
  return count;
}

function measure(player, terrain) {
  const { start } = player;
  const values = { build: buildable(terrain, start), trees: 0, rocks: 0, deposits: 0, fish: 0 };
  const near = project.objects.filter((object) => hexDistance(object, start) <= SURROUNDINGS_HEXES);
  for (const object of near) {
    if (object.category === 'deposits') values.deposits += object.amount ?? 0;
    else if (OBJECT_COLUMNS.includes(object.category)) values[object.category] += object.count ?? 1;
  }
  // A demo map whose objects are not placed yet still shows believable numbers.
  if (project.objects.length === 0 && project.demo !== null) {
    const random = mulberry(FALLBACK_SEED + player.n);
    Object.assign(values, { trees: 40 + Math.floor(random() * 90), rocks: 6 + Math.floor(random() * 20), deposits: Math.floor(random() * 4) * 250, fish: Math.floor(random() * 4) });
  }
  const rivals = project.players.filter((other) => other !== player && other.start !== null && (player.team === null || other.team !== player.team));
  const nearest = rivals.map((other) => ({ other, distance: hexDistance(other.start, start) })).sort((a, b) => a.distance - b.distance)[0];
  values.rival = nearest?.distance ?? null;
  values.rivalOf = nearest?.other ?? null;
  return values;
}

export function renderCompare(ui) {
  const terrain = ui.ctx.view.terrain;
  const placed = project.players.filter((player) => player.start !== null);
  const rows = new Map(placed.map((player) => [player, measure(player, terrain)]));
  const weakest = Object.fromEntries(COLUMNS.map((column) => {
    const values = [...rows.values()].map((row) => row[column.id]).filter((value) => value !== null);
    const low = Math.min(...values);
    return [column.id, values.length > 1 && values.some((value) => value !== low) ? low : null];
  }));
  const cell = (row, column) => {
    const value = row[column.id];
    if (value === null) return '<td>brak rywala</td>';
    const low = value === weakest[column.id];
    const extra = column.id === 'rival' ? `<small>do gracza ${row.rivalOf.n}</small>` : '';
    return `<td ${low ? 'data-weakest' : ''}><b>${value}</b> ${column.unit}${extra}${low ? `<span class="pl-weakest">${icon('warning')}${column.id === 'rival' ? 'najbliżej' : 'najmniej'}</span>` : ''}</td>`;
  };
  const line = (player) => {
    const row = rows.get(player);
    if (row === undefined) return `<tr data-compare-player="${player.n}"><th>${playerChip(player)}</th><td colspan="${COLUMNS.length}" class="pl-nostart">Bez miejsca startu. <button type="button" class="on-button on-button--primary" data-compare-start="${player.n}" data-fid="compare-start-${player.n}">Postaw start</button></td></tr>`;
    return `<tr data-compare-player="${player.n}" ${ui.selected === player.n ? 'aria-current="true"' : ''}><th><button type="button" class="pl-compare__pick" data-fid="compare-${player.n}" data-tip="Pokaż ten start na mapie">${playerChip(player)}</button><small>${player.start.x}, ${player.start.y}</small></th>${COLUMNS.map((column) => cell(row, column)).join('')}</tr>`;
  };
  const pane = document.querySelector('#app').dataset.pane === 'open' ? 'Schowaj mapę' : 'Pokaż mapę';
  return `<div class="pl-wide" data-compare><header class="ed-panel__head ed-panel__head--wide">
      <div><h2 class="on-window__title on-window__title--compact">Porównanie startów</h2><p class="on-window__subtitle">Co każdy gracz ma w okolicy startu, czyli w ${SURROUNDINGS_HEXES} hexach od niego.</p></div>
      <div class="ed-inline"><button type="button" class="on-button" data-action="pane" data-key="M">${icon('map')}<span data-pane-label>${pane}</span></button>
        <button type="button" class="on-button on-button--primary" data-do="back" data-fid="compare-back">${icon('back')}Wróć do listy graczy</button></div></header>
    <div class="pl-wide__body">${project.players.length === 0 ? '<p class="ed-note pl-pick">Nie ma jeszcze graczy do porównania.</p>' : `<table class="ed-table pl-compare" role="grid"><thead><tr><th>Gracz</th>${COLUMNS.map((column) => `<th>${column.label}</th>`).join('')}</tr></thead><tbody>${project.players.map(line).join('')}</tbody></table>
      <p class="ed-note">Znak ostrzeżenia stoi przy najsłabszej wartości w kolumnie. To podpowiedź, nie błąd: nierówna mapa może być zamierzona. Zasoby liczy się z etapu Obiekty, a odległość to linia prosta między startami.</p>`}</div></div>`;
}

// Returns true when the event belonged to the comparison.
export function handleCompare(event, ui) {
  if (event.target.closest('[data-compare]') === null || event.type !== 'click') return false;
  if (event.target.closest('[data-do="back"], [data-action]')) return false;
  const start = event.target.closest('[data-compare-start]');
  if (start) return ui.armStart(Number(start.dataset.compareStart)), true;
  const row = event.target.closest('[data-compare-player]');
  const player = row ? playerOf(Number(row.dataset.comparePlayer)) : undefined;
  if (player?.start) {
    ui.selected = player.n;
    ui.ctx.showOnMap();
    ui.ctx.view.centreOn(nodeWorld(player.start.x, player.start.y));
    ui.render();
  }
  return true;
}
