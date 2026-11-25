// A stand-in for the game's own New Game list, to show how the author's maps appear there: an
// editor map carries „Z edytora”, a draft is greyed with the game's first reason and cannot be played.

import { GAME_MAPS, icon, placeholder } from './data.js';
import { toast } from './feedback.js';

const FILTERS = ['Wszystkie', 'Kampania', 'Samouczek', 'Wolna gra', 'Multiplayer'];
const DRAFT_REASON = 'Gracz 3 (Kupcy z południa) nie ma żadnej jednostki.';
const NEWER = { name: 'Zatoka sztormów', meta: 'Potyczka · 200 x 200 pól · 4 graczy', editor: true, newer: 'Zrobiona w wersji 0.9.0. Zaktualizuj grę, żeby na niej zagrać.' };

// `library`: the author's maps as „Moje mapy” lists them; a map with a blocking problem is a draft.
const rowsOf = (library) => [
  ...GAME_MAPS.filter((map) => !map.demo).map((map) => ({ name: map.name, meta: `${map.kind} · ${map.size} pól · ${map.note}` })),
  ...library.map((map) => ({ name: map.name, meta: `${map.kind} · ${map.size} pól · ${map.players} graczy`, editor: true, draft: map.blocking > 0 ? DRAFT_REASON : undefined })),
  NEWER,
];

export function gameListHtml(library, selected) {
  const rows = rowsOf(library);
  const shown = rows.find((row) => row.name === selected) ?? rows.find((row) => row.draft) ?? rows[0];
  const tags = (row) => `${row.editor ? '<em>Z edytora</em>' : ''}${row.draft ? '<em data-draft>wersja robocza</em>' : ''}${row.newer ? '<em data-draft>z nowszej wersji gry</em>' : ''}`;
  const reason = (row) => (row.draft ? `Gra jej nie wczyta: ${row.draft}` : (row.newer ?? ''));
  const row = (item) => `<li><button type="button" class="gl-row" data-game-row="${item.name}" aria-pressed="${item === shown}" ${item.draft || item.newer ? 'data-refused' : ''}>
      <span class="gl-row__name"><b>${item.name}</b>${tags(item)}</span><span class="gl-row__meta">${item.meta}</span>
      ${item.draft || item.newer ? `<span class="gl-row__reason">${icon('warning')}${reason(item)}</span>` : ''}</button></li>`;
  const refused = shown.draft || shown.newer;
  const card = `<div class="gl-card__picture">${placeholder('obraz mapy')}</div><h2>${shown.name}</h2><p class="gl-card__tags">${tags(shown)}</p><p>${shown.meta}</p>
    ${shown.draft ? `<div class="ed-callout"><b>Gra nie wczyta tej mapy.</b> ${shown.draft} To wersja robocza z edytora map: popraw ją tam, a wróci na listę jako zwykła mapa.</div>` : ''}
    ${shown.newer ? `<div class="ed-callout"><b>Tej mapy nie da się teraz zagrać.</b> ${shown.newer}</div>` : ''}
    <div class="gl-card__actions">${shown.draft ? '<button type="button" class="on-button on-button--primary" data-game="edit">Otwórz w edytorze</button>' : ''}
      <button type="button" class="on-button ${refused ? '' : 'on-button--primary'}" data-game="play" ${refused ? 'disabled data-tip="Gra nie wczyta tej mapy"' : ''}>${icon('play')}Graj</button></div>`;
  return `<header class="ed-library__head"><div><h1 class="on-window__title">Nowa gra</h1><p class="on-window__subtitle">Makieta listy map w grze: tak gra pokazuje mapy z edytora obok swoich.</p></div>
      <div class="ed-library__actions"><button type="button" class="on-button" data-game="back">Wróć do „Moich map”</button></div></header>
    <div class="gl-filters on-segmented" aria-label="Rodzaje map">${FILTERS.map((filter, index) => `<button type="button" aria-pressed="${index === 0}" data-game="filter">${filter}</button>`).join('')}</div>
    <div class="gl-body"><ul class="gl-list">${rows.map(row).join('')}</ul><aside class="gl-card">${card}</aside></div>`;
}

// Returns what the click asks of the screens: { show: name }, 'edit', 'back' or null.
export function gameListAction(event) {
  const row = event.target.closest('[data-game-row]');
  if (row) return { show: row.dataset.gameRow };
  const action = event.target.closest('[data-game]')?.dataset.game;
  if (action === 'play') toast('Makieta: tu gra otwiera zwykły start rozgrywki na tej mapie.');
  if (action === 'filter') toast('Makieta: lista ma jeden widok. Mapa z edytora jest na kartach, które wskazuje jej rodzaj: potyczka w „Wolnej grze” i „Multiplayer”, scenariusz w „Wolnej grze”.');
  return action === 'edit' || action === 'back' ? action : null;
}
