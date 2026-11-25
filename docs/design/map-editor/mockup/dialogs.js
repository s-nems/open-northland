// Smaller surfaces of the shell: "Zagraj", the help popover, saved versions, resize and the sub-map menu.

import { closePopovers, openDialog, openPopover, toast } from './feedback.js';
import { playerText, plural } from './data.js';
import { playStoppers } from './problems.js';
import { project } from './state.js';

const SIDES = [
  ['nw', 'Dodaj lub utnij z prawej i z dołu'],
  ['n', 'Dodaj lub utnij po bokach i z dołu'],
  ['ne', 'Dodaj lub utnij z lewej i z dołu'],
  ['w', 'Dodaj lub utnij z prawej, z góry i z dołu'],
  ['c', 'Dodaj lub utnij równo ze wszystkich stron'],
  ['e', 'Dodaj lub utnij z lewej, z góry i z dołu'],
  ['sw', 'Dodaj lub utnij z prawej i z góry'],
  ['s', 'Dodaj lub utnij po bokach i z góry'],
  ['se', 'Dodaj lub utnij z lewej i z góry'],
];
const MIN_CELLS = 60;
const MAX_CELLS = 1000;
const PICTURE_PX = 150;

const MOUSE_ROWS = [
  ['Lewy przycisk', 'używa wybranego narzędzia: maluje, stawia, zaznacza, wskazuje'],
  ['Prawy przycisk, Esc', 'anuluje to, co trwa: wklejanie, przenoszenie, wskazywanie, zaznaczenie. Nigdy nie otwiera menu'],
  ['Środkowy przycisk + przeciągnij, Spacja + przeciągnij', 'przesuwa widok chwytem: punkt pod kursorem zostaje pod kursorem'],
  ['Kursor przy krawędzi ekranu', 'przesuwa widok jak w grze, według ustawienia przewijania krawędzią'],
  ['Kółko, dwa palce na gładziku', 'przybliża i oddala w miejscu kursora, od 20% do 300%. Krok przez 100% zatrzymuje się na 100%'],
  ['Alt + klik', 'pobiera z mapy to, czym maluje narzędzie: podłoże, wysokość, barwę albo rodzaj obiektu'],
  ['Klik na minimapie, przeciągnięcie po niej', 'przenosi widok w to miejsce'],
];
const KEY_ROWS = [
  ['Ctrl + Z, Ctrl + Shift + Z, Ctrl + Y', 'cofnij, ponów (na Macu Cmd)'],
  ['Strzałki', 'przesuwają widok, jakiekolwiek klawisze ustawiono w grze'],
  ['Ctrl + plus, Ctrl + minus, Ctrl + 0', 'przybliż, oddal, powiększenie 100%'],
  ['[ i ]', 'mniejszy i większy pędzel'],
  ['Ctrl + klik, Shift + klik', 'na liście reguł: zaznacz kilka, zaznacz od do'],
  ['V', 'płaski widok „Rodzaje podłoża”'],
  ['M', 'pokaż lub schowaj mapę w szerokim układzie (Reguły, Teksty i pliki)'],
  ['F8, Shift + F8', 'następny i poprzedni problem'],
  ['F5', 'Zagraj'],
  ['Esc', 'zamyka okienko, potem anuluje akcję narzędzia, potem wychodzi z pola tekstowego. Nigdy nie wychodzi z edytora'],
];

export function setupDialogs(ctx) {
  const $ = (selector) => document.querySelector(selector);

  // ---------- Zagraj ----------
  // Only what the game itself refuses stops "Zagraj": a missing description never does. The refusal
  // lists the exact rows, each with the button that opens its fix.
  function play() {
    const stoppers = playStoppers();
    if (stoppers.length > 0) {
      const count = `${stoppers.length} ${plural(stoppers.length, 'problem', 'problemy', 'problemów')}`;
      const layer = openDialog({
        title: 'Na tej mapie nie da się jeszcze zagrać',
        subtitle: `Gra nie wczyta tej mapy: ${count}.`,
        body: `<ul class="ch-list ch-list--dialog">${stoppers.map((problem, index) => `<li class="ch-row" data-level="${problem.level}"><span class="ed-mark" data-state="${problem.level === 'blocking' ? 'blocking' : 'empty'}">${problem.level === 'blocking' ? '!' : ''}</span><p>${problem.text}</p><div class="ch-row__actions"><button type="button" class="on-button on-button--primary" data-fix="${index}">${problem.action}</button></div></li>`).join('')}</ul>
          <p class="ed-note">Uwagi i brakujący opis mapy nie przeszkadzają w grze.</p>`,
        actions: [{ label: 'Anuluj' }, { label: 'Otwórz Sprawdzenie', run: () => ctx.setStage('check') }],
      });
      layer.box.addEventListener('click', (event) => {
        const index = event.target.closest('[data-fix]')?.dataset.fix;
        if (index === undefined) return;
        layer.close();
        ctx.setStage(stoppers[index].stage, { focus: stoppers[index].focus ?? null });
      });
      return;
    }
    const human = project.players.find((player) => player.control === 'Człowiek');
    openDialog({
      title: 'Zagraj na tej mapie',
      body: `<p>Edytor zapisze mapę i otworzy zwykły start gry: wybierzesz graczy i ustawienia rozgrywki jak na każdej mapie. To ta sama gra, bez trybu testowego.</p>
        ${project.kind === 'scenario' && human ? `<p>W scenariuszu grasz jako ${playerText(human)}.</p>` : ''}
        <p class="ed-callout">Powrót: w grze naciśnij Esc i wybierz <b>Wróć do edytora</b> w menu gry. Edytor otworzy się na tym samym etapie.</p>`,
      actions: [{ label: 'Anuluj' }, { label: 'Zapisz i zagraj', primary: true, run: showGame }],
    });
  }

  // A stand-in for the running game with its pause menu, to show where the way back is.
  function showGame() {
    const scrim = document.createElement('div');
    scrim.className = 'ed-scrim ed-game';
    scrim.innerHTML = `<p class="ed-stub">Makieta: tu trwa zwykła gra na mapie „${project.name}”. Poniżej menu gry po naciśnięciu Esc.</p>
      <div class="ed-dialog on-panel ed-dialog--narrow"><header class="ed-panel__head"><h2 class="on-window__title on-window__title--compact">Menu gry</h2><p class="on-window__subtitle">Gra wstrzymana</p></header>
      <div class="ed-game__menu"><button type="button" class="on-button">Powrót do gry</button><button type="button" class="on-button">Restart mapy</button><button type="button" class="on-button on-button--primary" data-back>Wróć do edytora</button><button type="button" class="on-button">Ustawienia</button><button type="button" class="on-button">Opuść grę</button></div></div>`;
    $('#overlays').append(scrim);
    scrim.querySelector('[data-back]').focus();
    scrim.addEventListener('click', (event) => {
      if (!event.target.closest('button')) return;
      if (event.target.closest('[data-back]')) scrim.remove();
      else toast('Makieta: działa tylko „Wróć do edytora”.');
    });
  }

  // ---------- help ----------
  const table = (rows) => `<table class="ed-keys">${rows.map(([key, does]) => `<tr><th><kbd class="on-key">${key}</kbd></th><td>${does}</td></tr>`).join('')}</table>`;
  function toggleHelp() {
    const button = $('#help-button');
    if (button.getAttribute('aria-expanded') === 'true') return closePopovers();
    const layer = openPopover(button, `<h3 class="on-section">Mysz</h3>${table(MOUSE_ROWS)}<h3 class="on-section">Klawisze</h3>${table(KEY_ROWS)}
      <p class="ed-note">Klawisz każdego narzędzia widać w jego podpowiedzi. Dolny pasek zawsze mówi, co teraz robi mysz.</p>
      <div class="ed-actions"><button type="button" class="on-button" data-help="hints">Pokaż wskazówki etapów</button><button type="button" class="on-button" data-help="knowledge">Otwórz Wiedzę</button><button type="button" class="on-button" data-screen="menu">Wróć do menu</button></div>`, { className: 'ed-helpbox' });
    layer.box.addEventListener('click', (event) => {
      const action = event.target.closest('[data-help]')?.dataset.help;
      if (action === 'knowledge') toast('Makieta: tu otwiera się okno Wiedza z zasadami gry.');
      if (action === 'hints') {
        layer.close();
        ctx.openHints?.();
        toast('Wskazówki pokażą się znowu na każdym etapie.');
      }
    });
  }
  $('#help-button').addEventListener('click', toggleHelp);

  // ---------- saved versions ----------
  $('#save-state').addEventListener('click', (event) => {
    openPopover(event.currentTarget, `<h3 class="on-section">Wersje tej mapy</h3>
      <ul class="ed-versions">${['dziś, 14:32', 'dziś, 14:10', 'dziś, 13:41', 'wczoraj, 21:05', '18 listopada'].map((when, index) => `<li><span>${when}${index === 0 ? ' · bieżąca' : ''}</span>${index === 0 ? '' : '<button type="button" class="on-button">Przywróć</button>'}</li>`).join('')}</ul>
      <p class="ed-note">Edytor trzyma 10 ostatnich wersji. Gdy zapis się nie uda, w tym miejscu paska zobaczysz „Nie zapisano” z powodem i przyciskiem „Spróbuj ponownie”.</p>
      <button type="button" class="on-button ed-wide">Zapisz kopię do pliku</button>`, { className: 'ed-versionbox' });
  });

  // ---------- resize ----------
  function resizeDialog() {
    const state = { cells: project.cells, side: 'c' };
    const layer = openDialog({
      title: 'Zmień rozmiar mapy',
      subtitle: `Teraz: ${project.cells} x ${project.cells} pól.`,
      body: `<div class="ed-resize"><div><label class="ed-field"><span>Nowy rozmiar (pola na bok, ${MIN_CELLS}-${MAX_CELLS})</span><input type="number" id="resize-cells" min="${MIN_CELLS}" max="${MAX_CELLS}" step="10" value="${project.cells}" data-autofocus></label>
          <h3 class="ed-label">Z której strony dodać lub uciąć</h3><div class="ed-anchor">${SIDES.map(([id, label]) => `<button type="button" data-side="${id}" aria-pressed="${id === state.side}" aria-label="${label}" data-tip="${label}"></button>`).join('')}</div></div>
        <div><h3 class="ed-label">Tak to wyjdzie</h3><div class="ed-resize__picture" id="resize-picture"></div></div>
        <div class="ed-resize__summary" id="resize-summary"></div></div>`,
      actions: [{ label: 'Anuluj' }, { label: 'Zmień rozmiar', primary: true, run: () => toast('Makieta: rozmiar się nie zmienia, jedno cofnięcie przywróci mapę.') }],
    });
    const draw = () => {
      const next = Math.max(MIN_CELLS, Math.min(MAX_CELLS, Number(layer.box.querySelector('#resize-cells').value) || project.cells));
      const scale = PICTURE_PX / Math.max(next, project.cells);
      const offset = (axis) => ({ w: 0, n: 0, e: 1, s: 1 })[[...state.side].find((letter) => (axis === 'x' ? 'we' : 'ns').includes(letter))] ?? 0.5;
      const dx = (project.cells - next) * offset('x') * scale;
      const dy = (project.cells - next) * offset('y') * scale;
      const origin = (PICTURE_PX - project.cells * scale) / 2;
      layer.box.querySelector('#resize-picture').innerHTML = `<i class="ed-resize__old" style="left:${origin}px;top:${origin}px;width:${project.cells * scale}px;height:${project.cells * scale}px"></i><i class="ed-resize__new" style="left:${origin + dx}px;top:${origin + dy}px;width:${next * scale}px;height:${next * scale}px"></i>`;
      const lost = next < project.cells && project.demo === 'fiord' ? '<b>Po ucięciu zniknie:</b><ul><li>start gracza 2 (czerwony)</li><li>punkt „Obóz najeźdźców”, którego używa 26 reguł</li><li>około 140 obiektów</li></ul>' : '';
      layer.box.querySelector('#resize-summary').innerHTML = `<p>${next === project.cells ? 'Rozmiar bez zmian.' : next > project.cells ? `Mapa urośnie do ${next} x ${next} pól. Nowe pola dostaną podłoże z brzegu.` : `Mapa zmaleje do ${next} x ${next} pól.`} <span class="ed-note">Jasna ramka to nowa mapa, ciemne pole to obecna.</span></p>${lost}`;
    };
    layer.box.addEventListener('input', draw);
    layer.box.addEventListener('click', (event) => {
      const side = event.target.closest('[data-side]');
      if (side === null) return;
      state.side = side.dataset.side;
      for (const button of side.parentElement.children) button.setAttribute('aria-pressed', String(button === side));
      draw();
    });
    draw();
  }

  // ---------- sub-map menu ----------
  $('#submap-button').addEventListener('click', () => {
    const menu = $('#submap-menu');
    menu.hidden = !menu.hidden;
    $('#submap-button').setAttribute('aria-expanded', String(!menu.hidden));
  });
  $('#submap-menu').addEventListener('click', (event) => {
    if (!event.target.closest('button')) return;
    $('#submap-menu').hidden = true;
    toast('Makieta: mapy podrzędne są projektowane osobno.');
  });

  document.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'play') play();
    if (action === 'resize') resizeDialog();
  });

  return { play, toggleHelp };
}
