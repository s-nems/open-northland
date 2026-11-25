// The three actions of "Zaznacz" that change what the selection holds: fill with a ground, replace
// one ground with another, set one height. Each is a dialog and one undo step.

import { GROUNDS, GROUND_GROUPS, openMark, plural } from './data.js';
import { openDialog, toast } from './feedback.js';
import { MAX_HEIGHT } from './placeholder-terrain.js';

const DEFAULT_HEIGHT = 2;
const fields = (count) => `${count} ${plural(count, 'pole', 'pola', 'pól')}`;
const groundOf = (id) => GROUNDS.find((ground) => ground.id === id);
// The grounds the owner still decides about stay out of these dialogs.
const OFFERED = GROUND_GROUPS.filter((group) => group.question === undefined).flatMap((group) => group.ids);

function palette(name, chosen) {
  return `<div class="ed-palette ed-palette--dialog" data-pick="${name}">${OFFERED.map((id) => `<button type="button" class="ed-swatch" data-value="${id}" aria-pressed="${id === chosen}" data-tip="${groundOf(id).label}"><i style="background:${groundOf(id).colour}"></i><span>${groundOf(id).label}</span></button>`).join('')}</div>`;
}

export function createSelectionActions({ view, region, record, tool }) {
  const terrain = view.terrain;
  const indexes = () => (region.selection === null ? null : region.selection.cells.map((cell) => terrain.index(cell.c, cell.r)));
  const protectNote = () => `<p class="ed-note">${tool.protect ? 'Ręcznie poprawione pola zostają, bo „Chroń ręcznie poprawione pola” jest włączone.' : '„Chroń ręcznie poprawione pola” jest wyłączone: zmiana obejmie także pola poprawione ręcznie.'}</p>`;

  // Applies `change(index)` to every cell that is not protected, as one undo step.
  function run(label, cells, change) {
    const commit = record(label);
    let skipped = 0;
    for (const index of cells) {
      if (terrain.handPicked.has(index)) {
        if (tool.protect) {
          skipped++;
          continue;
        }
        terrain.handPicked.delete(index);
      }
      change(index);
    }
    commit();
    view.terrainChanged();
    if (skipped > 0) toast(`Pominięto ${skipped} ${plural(skipped, 'ręcznie poprawione pole', 'ręcznie poprawione pola', 'ręcznie poprawionych pól')}.`);
  }

  function choose(box, state) {
    box.addEventListener('click', (event) => {
      const button = event.target.closest('[data-pick] > button');
      if (button === null) return;
      state[button.parentElement.dataset.pick] = button.dataset.value;
      for (const other of button.parentElement.children) other.setAttribute('aria-pressed', String(other === button));
      state.changed?.();
    });
  }

  function fill() {
    const cells = indexes();
    const state = { ground: tool.kind };
    const layer = openDialog({
      title: 'Wypełnij podłożem',
      subtitle: `Zaznaczenie: ${fields(cells.length)}.`,
      wide: true,
      body: `${palette('ground', state.ground)}${protectNote()}
        <p class="ed-note">${openMark(9, 'czy wypełnienie wychodzi o jeden pierścień poza zaznaczenie')} Podłoże zapisuje się w wierzchołkach, więc na samej krawędzi zaznaczenia trójkąt może zostać przy podłożu sąsiada. Makieta maluje dokładnie zaznaczone pola.</p>`,
      actions: [{ label: 'Anuluj' }, { label: 'Wypełnij', primary: true, run: () => run(`wypełnienie podłożem (${groundOf(state.ground).label})`, cells, (index) => (terrain.ground[index] = view.kinds.findIndex((kind) => kind.id === state.ground))) }],
    });
    choose(layer.box, state);
  }

  function replace() {
    const selected = indexes();
    const cells = selected ?? Array.from({ length: terrain.size * terrain.size }, (_, index) => index);
    const state = { from: tool.kind, to: OFFERED.find((id) => id !== tool.kind) };
    const kindIndex = (id) => view.kinds.findIndex((kind) => kind.id === id);
    const matching = () => cells.filter((index) => terrain.ground[index] === kindIndex(state.from));
    const layer = openDialog({
      title: 'Zamień podłoże',
      subtitle: selected === null ? 'Nic nie zaznaczono: zamiana obejmie całą mapę.' : `Zaznaczenie: ${fields(cells.length)}.`,
      wide: true,
      body: `<div class="ed-replace"><div><h3 class="ed-label">Które podłoże</h3>${palette('from', state.from)}</div><div><h3 class="ed-label">Na jakie</h3>${palette('to', state.to)}</div></div>
        <p class="ed-callout" id="replace-count"></p>${protectNote()}`,
      actions: [{ label: 'Anuluj' }, { label: 'Zamień', primary: true, run: () => run(`zamiana podłoża (${groundOf(state.from).label} na ${groundOf(state.to).label})`, matching(), (index) => (terrain.ground[index] = kindIndex(state.to))) }],
    });
    state.changed = () => {
      const count = matching().length;
      const where = selected === null ? 'na całej mapie' : 'w zaznaczeniu';
      layer.box.querySelector('#replace-count').textContent = state.from === state.to ? 'Wybierz dwa różne podłoża.' : count === 0 ? `Podłoża „${groundOf(state.from).label}” nie ma ${where}. Nic się nie zmieni.` : `Zmieni się ${fields(count)} ${where}: „${groundOf(state.from).label}” na „${groundOf(state.to).label}”.`;
    };
    state.changed();
    choose(layer.box, state);
  }

  function height() {
    const cells = indexes();
    openDialog({
      title: 'Ustaw wysokość',
      subtitle: `Zaznaczenie: ${fields(cells.length)}.`,
      body: `<label class="ed-field"><span>Wysokość (0-${MAX_HEIGHT} w makiecie, 0-250 w edytorze)</span><input type="number" id="selection-height" min="0" max="${MAX_HEIGHT}" value="${DEFAULT_HEIGHT}" data-autofocus></label>
        <p class="ed-note">Woda w zaznaczeniu zostaje na wysokości 0.</p>${protectNote()}`,
      actions: [
        { label: 'Anuluj' },
        {
          label: 'Ustaw',
          primary: true,
          run(box) {
            const level = Math.max(0, Math.min(MAX_HEIGHT, Number(box.querySelector('#selection-height').value) || 0));
            run(`ustawienie wysokości zaznaczenia (${level})`, cells.filter((index) => !terrain.isWater(index)), (index) => (terrain.height[index] = level));
          },
        },
      ],
    });
  }

  return { fill, replace, height };
}
