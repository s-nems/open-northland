// The picker for a new condition or action: the common ones first, ten groups, a search that also
// knows the original script names, and a pane that explains the chosen line.

import { openDialog } from './feedback.js';
import { ACTIONS, CATEGORIES, CONDITIONS } from './rules-catalog.js';
import { escapeHtml } from './rules-model.js';

const COMMON = 'common';
const ALL = 'all';
const WORDS = {
  condition: { title: 'Dodaj warunek', add: 'Dodaj warunek', aliases: 'warunek goal cel', line: 'goal' },
  action: { title: 'Dodaj skutek', add: 'Dodaj skutek', aliases: 'skutek result akcja wynik', line: 'result' },
};
const SLOT_WORDS = { player: 'gracz', player2: 'gracz', time: 'czas', n: 'ile', rule: 'reguła', area: 'obszar', point: 'punkt', people: 'grupa', people2: 'grupa', houses: 'grupa', vehicles: 'grupa', vehicles2: 'grupa', animals: 'grupa', good: 'towar', job: 'zawód', house: 'budynek', attitude: 'stosunek', tribute: 'trybut', text: 'tekst', page: 'odprawa', range: 'ile hexów', species: 'zwierzę', vehicle: 'wehikuł', tribe: 'plemię', traits: 'zachowanie', signal: 'sygnał', sound: 'dźwięk', submap: 'mapa', landscape: 'obiekt', chest: 'zawartość', tint: 'barwa', level: 'rozmiar', line: 'wiersz', marker: 'numer' };

// The sentence with its slots as dotted names, as the list and the description pane show it.
function preview(entry) {
  const text = entry.picks === null ? entry.text : entry.text.replace('{pick}', entry.picks.join(' / '));
  return escapeHtml(text).replace(/\{(\w+)\}/g, (_, slot) => `<i>${SLOT_WORDS[slot] ?? slot}</i>`).replace(/\[([^\]]*)\]/g, '<span class="rp-optional">$1</span>');
}

export function openPicker(part, onChoose) {
  const words = WORDS[part];
  const entries = (part === 'condition' ? CONDITIONS : ACTIONS).filter((entry) => !entry.unsupported);
  const total = part === 'condition' ? CONDITIONS.length : ACTIONS.length;
  const labelOf = (id) => CATEGORIES.find((category) => category.id === id).label;
  const haystack = new Map(entries.map((entry) => [entry, `${entry.text} ${entry.op} ${entry.synonyms} ${labelOf(entry.category)} ${words.aliases}`.toLowerCase()]));
  const state = { category: COMMON, query: '', chosen: null };

  const layer = openDialog({
    title: words.title,
    subtitle: `${entries.length} do wyboru. Szukaj po polsku albo po nazwie ze skryptu, na przykład ${part === 'condition' ? 'TimeGone' : 'SetHumanX'}.`,
    wide: true,
    className: 'rp',
    body: `<input class="ed-input rp-search" type="search" placeholder="Szukaj: stwórz, trybut, odkryj, TimeGone…" aria-label="Szukaj" data-autofocus>
      <div class="rp-columns"><ul class="rp-categories" id="rp-categories"></ul><ul class="rp-entries" id="rp-entries"></ul><aside class="rp-about" id="rp-about"></aside></div>
      <p class="ed-note">${total - entries.length > 0 ? `Format ma ${total} takich linii; ${total - entries.length} z nich gra nie wykonuje, więc tu jej nie ma. ` : ''}Strzałki przesuwają wybór, Enter dodaje.</p>`,
    actions: [{ label: 'Anuluj' }, { label: words.add, primary: true, run: () => (state.chosen === null ? false : void onChoose(state.chosen)) }],
  });
  const box = layer.box;
  const $ = (selector) => box.querySelector(selector);

  function visible() {
    const query = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (query.length > 0) return entries.filter((entry) => query.every((word) => haystack.get(entry).includes(word)));
    if (state.category === COMMON) return entries.filter((entry) => entry.common);
    return state.category === ALL ? entries : entries.filter((entry) => entry.category === state.category);
  }

  function render() {
    const searching = state.query.trim() !== '';
    const list = visible();
    if (!list.includes(state.chosen)) state.chosen = list[0] ?? null;
    const category = (id, label, count) => `<li><button type="button" data-category="${id}" aria-pressed="${!searching && state.category === id}">${label}<small>${count}</small></button></li>`;
    $('#rp-categories').innerHTML = (searching ? `<li class="rp-found">Wyniki: ${list.length}</li>` : '') + category(COMMON, 'Najczęstsze', entries.filter((entry) => entry.common).length) + CATEGORIES.map((item) => [item, entries.filter((entry) => entry.category === item.id).length]).filter(([, count]) => count > 0).map(([item, count]) => category(item.id, item.label, count)).join('') + category(ALL, 'Wszystkie', entries.length);
    $('#rp-entries').innerHTML = list.map((entry) => `<li><button type="button" data-entry="${entry.id}" aria-pressed="${entry === state.chosen}">${preview(entry)}${searching ? `<small>${labelOf(entry.category)}</small>` : ''}</button></li>`).join('') || '<li class="ed-note">Nic nie pasuje. Spróbuj innego słowa albo nazwy ze skryptu.</li>';
    const chosen = state.chosen;
    $('#rp-about').innerHTML = chosen === null ? '' : `<p class="re-sentence">${preview(chosen)}</p>${chosen.note ? `<p>${chosen.note}</p>` : ''}
      ${chosen.text.includes('[') ? '<p class="ed-note">Części w ramce są dodatkowe: możesz je zostawić puste.</p>' : ''}
      <dl><dt>Grupa</dt><dd>${labelOf(chosen.category)}</dd><dt>Nazwa w skrypcie</dt><dd><code>${words.line} ${escapeHtml(chosen.op)}</code></dd></dl>`;
    $('#rp-entries [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  box.addEventListener('click', (event) => {
    const category = event.target.closest('[data-category]');
    const entry = event.target.closest('[data-entry]');
    if (category) Object.assign(state, { category: category.dataset.category, query: '' });
    if (category) $('.rp-search').value = '';
    if (entry) state.chosen = entries.find((candidate) => candidate.id === entry.dataset.entry);
    if (category || entry) render();
  });
  box.addEventListener('dblclick', (event) => {
    if (event.target.closest('[data-entry]')) box.querySelector('[data-primary]').click();
  });
  $('.rp-search').addEventListener('input', (event) => {
    state.query = event.target.value;
    render();
  });
  $('.rp-search').addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    const list = visible();
    state.chosen = list[Math.max(0, Math.min(list.length - 1, list.indexOf(state.chosen) + step))] ?? null;
    render();
    event.preventDefault();
  });
  render();
}
