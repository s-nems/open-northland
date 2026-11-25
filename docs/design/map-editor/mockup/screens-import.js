// Loading a map in the original game's format from disk: what the author picks, the conversion
// with its progress, the list of an archive's maps, the dialog „Mapa wczytana” and the refusals.
// No file is read: a list of samples stands in for the system picker.

import { plural } from './data.js';
import { openDialog, toast } from './feedback.js';

const STEP_MS = 650;
const LEFT_OUT = [
  '14 linii skryptu, których gra nie rozumie. Zostały jako tekst i nic nie robią.',
  '3 obiekty o nazwie, której nie ma w danych gry. Pominięte.',
  '2 budynki postawione poza mapą albo na zajętym miejscu. Pominięte, tak jak pomija je gra.',
  '5 tekstów i 1 strona odprawy, na które wskazuje skrypt, a których nie było w folderze. Zostały puste.',
];
const CHANGED = [
  '6 nagrań lektora przekonwertowano do Ogg Opus (18,4 → 2,1 MiB).',
  'Obraz „mapa_duza.png” miał 2048 px. Zmniejszony do 1024 px.',
  'Drogi namalowane na mapie stały się drogami w grze.',
];
const TERRAIN_ONLY = [
  'Nie było skryptu mapy, więc mapa nie ma graczy, budynków, ludzi ani reguł.',
  'Nie było tekstów, odpraw ani obrazu mapy.',
];

// `maps`: what the picked thing holds. A map with `lacks` is refused with that reason.
const SAMPLES = {
  file: [
    { name: 'wyprawa_na_polnoc.c2m', note: 'jedna mapa w starym formacie', maps: [{ title: 'Wyprawa na północ', leftOut: LEFT_OUT, changed: CHANGED, blocking: 0 }] },
    { name: 'saga_mapy.rar', note: 'archiwum z trzema mapami', maps: [{ title: 'Saga: Zatoka', leftOut: LEFT_OUT.slice(0, 2), changed: CHANGED.slice(0, 1), blocking: 0 }, { title: 'Saga: Przełęcz', leftOut: [], changed: [], blocking: 0 }, { title: 'saga_3', lacks: 'W folderze „saga_3” brakuje pliku map.dat, czyli terenu mapy.' }] },
    { name: 'czysta_dolina.zip', note: 'jedna mapa, wszystko się przenosi', maps: [{ title: 'Czysta dolina', leftOut: [], changed: [], blocking: 0 }] },
    { name: 'map.dat', note: 'sam plik terenu, bez folderu mapy', maps: [{ title: 'map', leftOut: TERRAIN_ONLY, changed: [], blocking: 0, terrainOnly: true }] },
    { name: 'zdjecia_z_wakacji.zip', note: 'archiwum bez mapy', refusal: 'W pliku „zdjecia_z_wakacji.zip” nie ma mapy. Mapa w starym formacie to folder z plikiem map.dat: wybierz archiwum, w którym jest taki folder.' },
    { name: 'fiord_polnocny.zip', note: 'zip edytora', editorZip: true },
  ],
  folder: [
    { name: 'dolina_mgiel', note: 'folder mapy; gracz 2 nie ma w niej jednostek', maps: [{ title: 'Dolina mgieł', leftOut: LEFT_OUT.slice(0, 1), changed: CHANGED.slice(2), blocking: 1 }] },
    { name: 'stare_zapisy', note: 'folder bez pliku map.dat', refusal: 'W folderze „stare_zapisy” brakuje pliku map.dat, czyli terenu mapy. Wybierz folder, w którym leży map.dat.' },
  ],
};
const PICKERS = {
  file: { title: 'Wczytaj z pliku', hint: 'Zip edytora albo mapa w formacie oryginalnej gry: ZIP, RAR, C2M, EXE instalatora. Możesz też przeciągnąć plik na to okno.' },
  folder: { title: 'Wczytaj folder', hint: 'Folder mapy w formacie oryginalnej gry: ten, w którym leży map.dat.' },
};
const COPY_NOTE = 'To kopia w nowym formacie. Plik na dysku zostaje bez zmian, a edytor nie zapisuje map w starym formacie.';
const list = (title, rows) => (rows.length === 0 ? '' : `<h3 class="ed-label">${title}</h3><ul class="im-rows">${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`);

// `library`: { add(map), show() }; `openConverted(stage)` opens the one converted map in the editor.
export function setupImport({ library, openConverted }) {
  function pick(kind) {
    const picker = PICKERS[kind];
    const layer = openDialog({
      title: picker.title,
      subtitle: 'Makieta: zamiast okna systemu wybierz przykład.',
      body: `<p class="ed-note">${picker.hint}</p><ul class="ed-maplist">${SAMPLES[kind].map((sample, index) => `<li><div><b>${sample.name}</b><span>${sample.note}</span></div><button type="button" class="on-button" data-sample="${index}">Wybierz</button></li>`).join('')}</ul>`,
      actions: [{ label: 'Anuluj' }],
    });
    layer.box.addEventListener('click', (event) => {
      const index = event.target.closest('[data-sample]')?.dataset.sample;
      if (index === undefined) return;
      layer.close();
      start(SAMPLES[kind][Number(index)], kind);
    });
  }

  function start(sample, kind) {
    if (sample.editorZip) return toast('Makieta: zip edytora wczytuje się bez konwersji. Gdy taka mapa już jest w „Moich mapach”, edytor pyta: zastąpić czy zostawić obie.');
    if (sample.refusal) return refuse(sample.name, sample.refusal, kind);
    if (sample.maps.length > 1) return choose(sample, kind);
    convert(sample, sample.maps, kind);
  }

  // An archive with several maps lists them first, all ticked.
  function choose(sample, kind) {
    openDialog({
      title: `W „${sample.name}” są ${sample.maps.length} mapy`,
      subtitle: 'Każda wczytana mapa będzie osobną kartą w „Moich mapach”.',
      body: `<ul class="im-pick">${sample.maps.map((map, index) => `<li><label><input type="checkbox" data-map-pick="${index}" checked><span>${map.title}</span></label></li>`).join('')}</ul>`,
      actions: [
        { label: 'Anuluj' },
        {
          label: 'Wczytaj zaznaczone',
          primary: true,
          run(box) {
            const chosen = sample.maps.filter((_, index) => box.querySelector(`[data-map-pick="${index}"]`).checked);
            if (chosen.length === 0) return false;
            // The dialog closes first; the progress opens over the library.
            setTimeout(() => convert(sample, chosen, kind));
          },
        },
      ],
    });
  }

  // The game's own progress lines, with „Anuluj”.
  function convert(sample, maps, kind) {
    const steps = ['Odczytywanie plików…', 'Rozpakowywanie…', ...maps.map((_, index) => `Przygotowywanie map: ${index + 1} / ${maps.length}`), 'Zapisywanie map…'];
    let at = 0;
    let timer = 0;
    const layer = openDialog({
      title: `Wczytuję „${sample.name}”`,
      className: 'ed-dialog--narrow',
      body: `<p class="im-progress" id="im-progress" role="status">${steps[0]}</p><div class="im-bar"><i id="im-bar" style="width:0"></i></div>`,
      actions: [{ label: 'Anuluj', run: () => (clearTimeout(timer), toast('Import anulowany. W „Moich mapach” nic się nie zmieniło.')) }],
    });
    const tick = () => {
      at++;
      if (at >= steps.length) {
        layer.close();
        return finish(sample, maps, kind);
      }
      layer.box.querySelector('#im-progress').textContent = steps[at];
      layer.box.querySelector('#im-bar').style.width = `${Math.round((at / (steps.length - 1)) * 100)}%`;
      timer = setTimeout(tick, STEP_MS);
    };
    layer.box.querySelector('.ed-dialog__close').addEventListener('click', () => clearTimeout(timer));
    timer = setTimeout(tick, STEP_MS);
  }

  function finish(sample, maps, kind) {
    const converted = maps.filter((map) => map.lacks === undefined);
    for (const map of converted) library.add({ name: map.title, kind: map.terrainOnly ? 'Potyczka' : 'Scenariusz', size: '200 x 200', players: map.terrainOnly ? 0 : 4, changed: 'przed chwilą', blocking: map.blocking, warnings: map.leftOut.length, hue: 40 });
    if (converted.length === 0) return refuse(sample.name, maps[0].lacks, kind);
    if (maps.length > 1) return several(sample, maps);
    const [map] = converted;
    openConverted();
    if (map.leftOut.length + map.changed.length + map.blocking === 0) return toast(`Mapa „${map.title}” wczytana jako kopia w nowym formacie. Wszystko się przeniosło.`);
    loaded(map);
  }

  // One map: the editor has opened it, and this says what the copy is and what it lacks.
  function loaded(map) {
    openDialog({
      title: 'Mapa wczytana',
      subtitle: `„${map.title}” jest teraz w „Moich mapach”.`,
      body: `<p>${COPY_NOTE}</p>
        ${map.terrainOnly ? '<p class="ed-callout">Wczytano sam teren. Żeby wczytać całą mapę, wybierz jej folder, a nie sam plik map.dat.</p>' : ''}
        ${map.blocking > 0 ? `<p class="ed-callout"><b>Kopia jest wersją roboczą.</b> Gra jej nie wczyta, dopóki nie naprawisz ${map.blocking} ${plural(map.blocking, 'problemu', 'problemów', 'problemów')}: gracz 2 (czerwony), którego może wziąć człowiek, nie ma żadnej jednostki. Edytor otwiera ją normalnie.</p>` : ''}
        ${list('Nie przeniesiono', map.leftOut)}${list('Zmieniono przy konwersji', map.changed)}
        <p class="ed-note">Te same wiersze są w Sprawdzeniu i zostają tam, dopóki ich nie naprawisz albo nie oznaczysz „Tak ma być”.</p>`,
      actions: [{ label: 'Otwórz Sprawdzenie', run: () => openConverted('check') }, { label: 'OK', primary: true }],
    });
  }

  // Several maps: one row a map, with what it lost or why it was refused.
  function several(sample, maps) {
    const converted = maps.filter((map) => map.lacks === undefined);
    const row = (map) => {
      if (map.lacks !== undefined) return `<li data-refused><b>${map.title}</b><span>Nie wczytano: ${map.lacks}</span></li>`;
      const count = map.leftOut.length + map.changed.length;
      return `<li><b>${map.title}</b><span>${count === 0 ? 'Wszystko się przeniosło.' : `Nie przeniesiono: ${map.leftOut.length}, zmieniono: ${map.changed.length}. Szczegóły w Sprawdzeniu tej mapy.`}</span></li>`;
    };
    library.show();
    openDialog({
      title: converted.length === maps.length ? `Wczytano mapy: ${converted.length}` : `Wczytano ${converted.length} z ${maps.length} map`,
      subtitle: `Z „${sample.name}”. Są w „Moich mapach”.`,
      body: `<p>${COPY_NOTE.replace('To kopia', 'To kopie')}</p><ul class="im-maps">${maps.map(row).join('')}</ul>`,
      actions: [{ label: 'OK', primary: true }],
    });
  }

  // A refusal names what was picked, what it lacks and what to pick instead.
  function refuse(name, reason, kind) {
    openDialog({
      title: 'Nie wczytano mapy',
      subtitle: `„${name}”`,
      body: `<p class="im-refusal">${reason}</p><p class="ed-note">W „Moich mapach” nic się nie zmieniło.</p>`,
      actions: [{ label: 'Zamknij' }, { label: kind === 'folder' ? 'Wybierz inny folder' : 'Wybierz inny plik', primary: true, run: () => void setTimeout(() => pick(kind)) }],
    });
  }

  return { pick };
}
