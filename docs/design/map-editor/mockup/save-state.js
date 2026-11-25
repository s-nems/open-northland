// The save state of the top bar: „Zapisano”, „Zapisywanie…” and „Nie zapisano”, what the last one
// tells the author, and the question asked before unsaved work could be lost. Nothing is saved: a
// button in the popover makes the next write fail.

import { openDialog, openPopover, toast } from './feedback.js';
import { plural } from './data.js';

const SAVE_DELAY_MS = 900;
const LAST_SAVE = '14:32';
const WORDS = { saved: 'Zapisano', saving: 'Zapisywanie…', failed: 'Nie zapisano' };
// The three causes a store names with its numbers; the mockup shows them in turn.
const CAUSES = [
  'Za mało miejsca w bibliotece map: zajęte 498 z 512 MiB, ta mapa potrzebuje 26 MiB.',
  'Za mało miejsca w przeglądarce na tę mapę (26 MiB).',
  'Za mało miejsca na dysku na tę mapę (26 MiB).',
];
const GUARDED = '[data-action="play"], [data-screen="menu"], [data-screen="open"], [data-screen="copy"], [data-screen="play-card"]';

// `showLibrary` opens „Moje mapy”, where maps can be deleted to make room.
export function setupSaveState({ showLibrary }) {
  const chip = document.querySelector('#save-state');
  let failing = false;
  let cause = -1;
  let unsaved = 0;
  let timer = 0;

  function show(state) {
    chip.dataset.state = state;
    chip.lastElementChild.textContent = WORDS[state];
    chip.dataset.tip = state === 'failed' ? `Mapa nie jest zapisana. Ostatni zapis: ${LAST_SAVE}. Kliknij, aby zobaczyć powód` : 'Mapa zapisuje się sama i od razu jest na liście map w grze. Kliknij, aby zapisać ją do pliku';
  }

  // One write: it runs, then ends as the store answers.
  function write() {
    show('saving');
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!failing) unsaved = 0;
      show(failing ? 'failed' : 'saved');
    }, SAVE_DELAY_MS);
  }

  function retry() {
    failing = false;
    write();
    setTimeout(() => toast('Mapa zapisana.'), SAVE_DELAY_MS);
  }

  const unsavedLine = () => `Niezapisane: ${unsaved} ${plural(unsaved, 'zmiana', 'zmiany', 'zmian')}. Są w otwartym edytorze: pracujesz dalej, cofanie działa. Przepadną dopiero, gdy zamkniesz edytor bez zapisu.`;
  const actions = '<div class="ed-actions sv-actions"><button type="button" class="on-button" data-save="file">Zapisz do pliku</button><button type="button" class="on-button" data-save="library">Otwórz Moje mapy</button><button type="button" class="on-button on-button--primary" data-save="retry">Spróbuj ponownie</button></div>';

  chip.addEventListener('click', () => {
    const failed = chip.dataset.state === 'failed';
    const layer = openPopover(chip, failed
      ? `<h3 class="on-section">Nie zapisano</h3><p class="sv-cause">${CAUSES[cause]}</p><p>Ostatni zapis z ${LAST_SAVE} jest nienaruszony.</p><p>${unsavedLine()}</p>
        <p class="ed-note">Edytor spróbuje znowu po następnej zmianie. „Zapisz do pliku” działa zawsze: zapisuje mapę taką, jaka jest teraz otwarta.</p>${actions}`
      : `<h3 class="on-section">Zapis mapy</h3><p class="ed-note">Ostatni zapis: dziś, ${LAST_SAVE}. Mapa zapisuje się sama: 2 s po ostatniej zmianie, a przy ciągłej pracy co najwyżej co 30 s.</p>
        <button type="button" class="on-button ed-wide" data-save="file">Zapisz do pliku</button>
        <button type="button" class="on-button ed-wide sv-fake" data-save="fail">Makieta: niech następny zapis się nie uda</button>`, { className: 'ed-versionbox' });
    layer.box.addEventListener('click', (event) => {
      const action = event.target.closest('[data-save]')?.dataset.save;
      if (action === undefined) return;
      layer.close();
      run(action);
    });
  });

  function run(action) {
    if (action === 'file') toast('Makieta: tu zapisze się plik .zip z mapą, taką, jaka jest teraz otwarta.');
    if (action === 'library') showLibrary();
    if (action === 'retry') retry();
    if (action === 'fail') {
      failing = true;
      cause = (cause + 1) % CAUSES.length;
      unsaved++;
      write();
      setTimeout(() => toast('Nie udało się zapisać mapy. Powód jest pod „Nie zapisano” na górnym pasku.'), SAVE_DELAY_MS);
    }
  }

  // Leaving the open map, or playing it, while it is not saved asks first. Capture phase, so the
  // click never reaches the control that would leave.
  function guard(doing, proceed) {
    if (chip.dataset.state !== 'failed') return false;
    const play = doing === 'play';
    openDialog({
      title: 'Mapa nie jest zapisana',
      subtitle: CAUSES[cause],
      body: `<p>Ostatni zapis z ${LAST_SAVE} jest nienaruszony. ${unsavedLine()}</p>
        <p>${play ? '„Zagraj” gra na zapisanej mapie, więc najpierw mapa musi się zapisać.' : 'Jeśli teraz wyjdziesz, zostanie zapis z ' + LAST_SAVE + '.'}</p>`,
      actions: [
        ...(play ? [] : [{ label: 'Wyjdź bez zapisu', danger: true, run: () => ((failing = false), show('saved'), (unsaved = 0), proceed()) }]),
        { label: 'Zapisz do pliku', run: () => run('file') },
        { label: 'Spróbuj ponownie', run: retry },
        { label: 'Zostań w edytorze', primary: true },
      ],
    });
    return true;
  }
  document.addEventListener('click', (event) => {
    const target = event.target.closest(GUARDED);
    if (target === null || chip.dataset.state !== 'failed' || target.dataset.unguarded === 'true') return;
    event.stopPropagation();
    event.preventDefault();
    guard(target.dataset.action === 'play' || target.dataset.screen === 'play-card' ? 'play' : 'leave', () => {
      target.dataset.unguarded = 'true';
      target.click();
      delete target.dataset.unguarded;
    });
  }, true);

  return {
    // A change was made: the autosave runs, and a refused one stays refused until a retry works.
    changed() {
      if (failing) unsaved++;
      write();
    },
    guard,
  };
}
