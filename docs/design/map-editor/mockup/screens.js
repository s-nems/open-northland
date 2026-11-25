// Full-screen surfaces: the first screen of an author with no maps, "Moje mapy", and the dialogs
// that open a map.

import { GAME_MAPS, GROUNDS, LIBRARY_MAPS, MAP_KINDS, MAP_SIZES, NEW_MAP_GROUNDS, WATER, icon, placeholder, plural } from './data.js';
import { setupDialogs } from './dialogs.js';
import { openDialog, toast } from './feedback.js';
import { gameListAction, gameListHtml } from './screens-game.js';
import { setupImport } from './screens-import.js';

const DEFAULT_SIZE = 'medium';
const DEFAULT_GROUND = 'meadow';
const CUSTOM_SIZE_CELLS = 250;
const overlays = document.querySelector('#overlays');

export function setupScreens(ctx) {
  const dialogs = setupDialogs(ctx);
  let surface = null;
  const maps = LIBRARY_MAPS.map((map) => ({ ...map }));
  const bin = [];

  function cover(className, html) {
    surface?.remove();
    surface = document.createElement('section');
    surface.className = `ed-cover on-panel ${className}`;
    surface.innerHTML = html;
    overlays.prepend(surface);
    surface.querySelector('button')?.focus();
  }

  function uncover() {
    surface?.remove();
    surface = null;
  }

  const importer = setupImport({
    library: { add: (map) => maps.unshift(map), show: () => showLibrary() },
    // The mockup opens its demo scenario in place of the converted map.
    openConverted(stage = 'terrain') {
      uncover();
      ctx.openMap({ demo: 'fiord', stage });
    },
  });

  // ---------- the game's New Game list, as far as the author's maps go ----------
  function showGameList(selected) {
    cover('ed-library gl', gameListHtml(maps, selected));
  }

  // ---------- first screen ----------
  function showFirstScreen() {
    const starters = GAME_MAPS.filter((map) => map.starter);
    cover(
      'ed-first',
      `<header><h1 class="on-window__title">Edytor map</h1><p class="on-window__subtitle">Nie masz jeszcze żadnej mapy. Od czego zaczniesz?</p></header>
      <div class="ed-first__choices">
        <article class="ed-choice">${placeholder('obraz: pusta mapa')}
          <h2>Pusta mapa</h2><p>Wybierasz rodzaj, rozmiar i podłoże, a resztę malujesz po swojemu.</p>
          <button type="button" class="on-button on-button--primary" data-screen="new">Zacznij od pustej mapy</button></article>
        <article class="ed-choice">${placeholder('obraz: mapa z gry')}
          <h2>Kopia mapy z gry</h2><p>Otwierasz gotową mapę i zmieniasz, co chcesz. Oryginał w grze zostaje nietknięty.</p>
          <ul class="ed-starters">${starters.map((map) => `<li><button type="button" data-screen="copy" data-map="${map.name}"><b>${map.name}</b><span>${map.kind} · ${map.size} · ${map.note}</span><em>dobra na początek</em></button></li>`).join('')}</ul>
          <button type="button" class="on-button" data-screen="game-maps">Wszystkie mapy z gry</button></article>
      </div>
      <footer><button type="button" class="on-button" data-screen="import">Wczytaj z pliku</button><button type="button" class="on-button" data-screen="import-folder">Wczytaj folder</button><button type="button" class="on-button" data-screen="menu">Wróć do menu</button></footer>`,
    );
  }

  // ---------- "Moje mapy" ----------
  function stateOf(map) {
    if (map.blocking > 0) return ['blocking', `wersja robocza: ${map.blocking} ${plural(map.blocking, 'problem blokuje', 'problemy blokują', 'problemów blokuje')} grę`];
    if (map.warnings > 0) return ['warnings', `gotowa do gry (${map.warnings} ${plural(map.warnings, 'uwaga', 'uwagi', 'uwag')})`];
    return ['started', 'gotowa do gry'];
  }

  function showLibrary(query = '') {
    const shown = maps.filter((map) => map.name.toLowerCase().includes(query.toLowerCase()));
    const card = (map) => {
      const [state, words] = stateOf(map);
      return `<article class="ed-card" data-map="${map.name}"><div class="ed-card__thumb">${placeholder('miniatura mapy')}</div>
        <h3>${map.name}</h3><p>${map.kind} · ${map.size} pól · ${map.players} ${plural(map.players, 'gracz', 'graczy', 'graczy')} · ${map.changed}</p>
        <p><span class="ed-mark" data-state="${state}">${state === 'started' ? icon('check') : state === 'blocking' ? '!' : map.warnings}</span>${words}</p>
        <div class="ed-card__actions"><button type="button" class="on-button on-button--primary" data-screen="open">Otwórz</button><button type="button" class="on-button" data-screen="play-card" ${map.blocking > 0 ? 'disabled data-tip="Gra nie wczyta wersji roboczej"' : 'data-tip="Otwiera mapę i pyta o start gry"'}>${icon('play')}Zagraj</button>
          <button type="button" class="on-button" data-screen="duplicate">Powiel</button><button type="button" class="on-button" data-screen="export">Zapisz do pliku</button><button type="button" class="on-button ed-danger" data-screen="delete">Usuń</button></div></article>`;
    };
    cover(
      'ed-library',
      `<header class="ed-library__head"><div><h1 class="on-window__title">Moje mapy</h1><p class="on-window__subtitle">Te mapy są też na liście map w grze. Wersje robocze są tam wyszarzone. <button type="button" class="ru-link" data-screen="game-list">Makieta: pokaż tę listę</button></p></div>
        <div class="ed-library__actions"><button type="button" class="on-button on-button--primary" data-screen="new">${icon('plus')}Nowa mapa</button><button type="button" class="on-button" data-screen="game-maps">Otwórz kopię mapy z gry</button><button type="button" class="on-button" data-screen="import">Wczytaj z pliku</button><button type="button" class="on-button" data-screen="import-folder">Wczytaj folder</button>
        <button type="button" class="on-button" data-screen="bin">Kosz (${bin.length})</button><button type="button" class="on-button" data-screen="menu" data-tip="Zamyka edytor i wraca do menu gry. Mapy są zapisane">Wróć do menu</button><button type="button" class="on-medallion ed-dialog__close" data-screen="close" aria-label="Wróć do mapy" data-tip="Wróć do mapy">${icon('close')}</button></div></header>
      <div class="ed-library__tools"><label class="on-res-field on-res-field--search">${icon('search')}<input type="search" id="library-search" placeholder="Szukaj mapy…" aria-label="Szukaj mapy" value="${query}"></label>
        <div class="on-segmented" aria-label="Kolejność"><button type="button" aria-pressed="true">Ostatnio zmieniane</button><button type="button" aria-pressed="false">Według nazwy</button></div></div>
      <div class="ed-library__grid">${shown.map(card).join('') || '<p class="ed-note">Nic nie pasuje do tego wyszukiwania.</p>'}</div>`,
    );
    surface.querySelector('#library-search').addEventListener('input', (event) => {
      showLibrary(event.target.value);
      const input = surface.querySelector('#library-search');
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }

  // ---------- dialogs that open a map ----------
  function newMapDialog() {
    const kinds = [...GROUNDS, ...WATER];
    const choice = { kind: 'skirmish', size: DEFAULT_SIZE, ground: DEFAULT_GROUND };
    const tiles = (name, items, render) => `<div class="ed-tiles" data-choice-name="${name}">${items.map((item) => `<button type="button" class="ed-tool" data-value="${item.id}" aria-pressed="${choice[name] === item.id}">${render(item)}</button>`).join('')}</div>`;
    openDialog({
      title: 'Nowa mapa',
      subtitle: 'Wszystko to zmienisz później.',
      className: 'ed-newmap',
      body: `<h3 class="ed-label">Rodzaj mapy</h3>${tiles('kind', MAP_KINDS, (kind) => `<b>${kind.label}</b><small>${kind.note}</small>`)}
        <h3 class="ed-label">Rozmiar</h3>${tiles('size', MAP_SIZES, (size) => `<b>${size.label}</b><small>${size.cells > 0 ? `${size.cells} x ${size.cells} pól` : size.note}</small><small>${size.cells > 0 ? size.note : ''}</small>`)}
        <h3 class="ed-label">Podłoże na start</h3>${tiles('ground', NEW_MAP_GROUNDS.map((id) => kinds.find((kind) => kind.id === id)), (ground) => `<i style="background:${ground.colour}"></i><span>${ground.id === 'deep' ? 'Woda (wyspy)' : ground.label}</span>`)}
        <label class="ed-field"><span>Nazwa mapy</span><input id="new-name" value="Bez nazwy" data-autofocus></label>`,
      actions: [
        { label: 'Anuluj' },
        {
          label: 'Utwórz mapę',
          primary: true,
          run(box) {
            const cells = MAP_SIZES.find((size) => size.id === choice.size).cells || CUSTOM_SIZE_CELLS;
            uncover();
            ctx.openMap({ name: box.querySelector('#new-name').value.trim() || 'Bez nazwy', kind: choice.kind, cells, ground: choice.ground });
          },
        },
      ],
    }).box.addEventListener('click', (event) => {
      const button = event.target.closest('[data-choice-name] > button');
      if (button === null) return;
      choice[button.parentElement.dataset.choiceName] = button.dataset.value;
      for (const other of button.parentElement.children) other.setAttribute('aria-pressed', String(other === button));
    });
    document.querySelector('#new-name').select();
  }

  function gameMapsDialog() {
    openDialog({
      title: 'Otwórz kopię mapy z gry',
      subtitle: 'Kopia trafia do „Moich map” pod nową nazwą. Mapa z gry się nie zmienia.',
      wide: true,
      body: `<ul class="ed-maplist">${GAME_MAPS.map((map) => `<li><div><b>${map.name}</b><span>${map.kind} · ${map.size} pól · ${map.note}</span></div>${map.starter ? '<em>dobra na początek</em>' : ''}<button type="button" class="on-button" data-screen="copy" data-map="${map.name}">Otwórz kopię</button></li>`).join('')}</ul>`,
      actions: [{ label: 'Zamknij' }],
    }).box.addEventListener('click', (event) => {
      if (event.target.closest('[data-screen="copy"]')) event.currentTarget.querySelector('.ed-dialog__close').click();
    });
  }

  // The mockup has two maps to open: the large scenario and the small skirmish that can be played.
  function openDemo(map) {
    uncover();
    ctx.openMap({ demo: map.demo ?? 'fiord' });
    if (!map.demo) toast(`Makieta ma dwie przykładowe mapy, więc zamiast „${map.name}” otworzył się „Fiord Północny”.`);
  }

  function moveToBin(card) {
    const index = maps.findIndex((map) => map.name === card.dataset.map);
    const [removed] = maps.splice(index, 1);
    bin.push(removed);
    showLibrary();
    toast(`„${removed.name}” jest w koszu. Kosz trzyma mapy 30 dni.`, {
      label: 'Przywróć',
      run() {
        bin.splice(bin.indexOf(removed), 1);
        maps.splice(index, 0, removed);
        if (surface?.classList.contains('ed-library')) showLibrary();
      },
    });
  }

  document.addEventListener('click', (event) => {
    if (surface?.classList.contains('gl') && surface.contains(event.target)) {
      const asked = gameListAction(event);
      if (asked === 'back') showLibrary();
      else if (asked === 'edit') {
        uncover();
        ctx.openMap({ demo: 'fiord', stage: 'check' });
      } else if (asked !== null) showGameList(asked.show);
      return;
    }
    const target = event.target.closest('[data-screen], [data-action="library"]');
    if (target === null) return;
    const action = target.dataset.screen ?? 'library';
    const card = target.closest('.ed-card');
    if (action === 'library') showLibrary();
    if (action === 'close') uncover();
    if (action === 'new') newMapDialog();
    if (action === 'game-maps') gameMapsDialog();
    if (action === 'copy') openDemo(GAME_MAPS.find((candidate) => candidate.name === target.dataset.map));
    if (action === 'open') openDemo(maps.find((map) => map.name === card.dataset.map));
    if (action === 'play-card') {
      openDemo(maps.find((map) => map.name === card.dataset.map));
      dialogs.play();
    }
    if (action === 'duplicate') {
      const source = maps.find((map) => map.name === card.dataset.map);
      maps.splice(maps.indexOf(source) + 1, 0, { ...source, name: `${source.name} (kopia)`, demo: false, changed: 'przed chwilą' });
      showLibrary();
    }
    if (action === 'delete') moveToBin(card);
    if (action === 'export') toast('Makieta: tu zapisze się plik .zip z mapą.');
    if (action === 'import') importer.pick('file');
    if (action === 'import-folder') importer.pick('folder');
    if (action === 'game-list') showGameList();
    if (action === 'bin') toast(bin.length === 0 ? 'Kosz jest pusty.' : `W koszu: ${bin.map((map) => map.name).join(', ')}.`);
    if (action === 'menu') toast('Makieta: tu edytor zamyka się i wraca menu gry.');
  });

  return { showFirstScreen, showLibrary, showGameList, toggleHelp: dialogs.toggleHelp, play: dialogs.play, isCovering: () => surface !== null };
}
