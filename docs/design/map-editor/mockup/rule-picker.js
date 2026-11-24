// The picker for a new condition or action: the common ones first, ten categories, a search over
// everyday words and original script names, and a pane that explains the chosen line. A row shows
// the sentence with gaps where the author will choose, and one filled example under it.

import { openDialog } from './feedback.js';
import { ACTIONS, CATEGORIES, CONDITIONS } from './rules-catalog.js';
import { escapeHtml } from './rules-model.js';

const COMMON = 'common';
const ALL = 'all';
const GAP = '…';
const WORDS = {
  condition: { title: 'Dodaj warunek', add: 'Dodaj warunek', line: 'goal', sample: 'minęło, zginęli, TimeGone', other: 'action', otherLabel: 'skutkach' },
  action: { title: 'Dodaj skutek', add: 'Dodaj skutek', line: 'result', sample: 'stwórz, wojownik, trybut, SetHumanX', other: 'condition', otherLabel: 'warunkach' },
};
// What an example line puts in each kind of gap.
const EXAMPLES = { player: '2', time: '10:00', n: '8', rule: '„Fala 1”', area: '„Dolina”', point: '„Plaża”', people: '„Fala”', houses: '„Koszary Franków”', vehicles: '„Statki najeźdźców”', animals: '„Wilki z lasu”', good: 'Drewno', job: 'Miecznik', house: 'Koszary', attitude: 'wrogi', tribute: '„Okup za jeńców”', text: '„Zima nadchodzi”', page: '„Wstęp”', range: '6 hexów', species: 'Wilk', vehicle: 'Statek', tribe: 'Wiking', traits: 'stoi na straży', signal: '„Do ataku”', sound: 'Róg wojenny', submap: '„Jaskinia pod górą”', landscape: 'Głaz', chest: 'towary', tint: 'ciemniej', level: '2', line: '1', marker: '3', min: '4', max: '12', weight: '2', stance: 'napastliwa', aicond: '„Wróg blisko”' };
const SECOND_PLAYER = '0';
const kindOf = (slot) => slot.replace(/\d+$/, '');

const withPick = (entry) => (entry.picks === null ? entry.text : entry.text.replace('{pick}', entry.picks.join(' / ')));

// "gracz … dostaje: … × … w punkcie …" with the optional parts as quiet chips.
function gapped(entry) {
  return escapeHtml(withPick(entry)).replace(/\[([^\]]*)\]/g, (_, part) => `<span class="rp-optional">${part.replace(/[:„”]|\{\w+\}/g, '').trim()}</span>`).replace(/\{\w+\}/g, `<i>${GAP}</i>`);
}

function example(entry) {
  const text = entry.text.replace(/\[[^\]]*\]/g, '').replace('{pick}', entry.picks?.[0] ?? '');
  return text.replace(/\{(\w+)\}/g, (_, slot) => (slot === 'player2' ? SECOND_PLAYER : (EXAMPLES[kindOf(slot)] ?? GAP))).replace(/ +/g, ' ').trim();
}

// `custom` lets another sentence table (the computer plan) use the same picker:
// { entries, categories, words: { title, add, line, sample } }.
export function openPicker(part, onChoose, custom = {}) {
  const words = custom.words ?? WORDS[part];
  const categories = custom.categories ?? CATEGORIES;
  const all = custom.entries ?? (part === 'condition' ? CONDITIONS : ACTIONS);
  const entries = all.filter((entry) => !entry.unsupported && !entry.mergedInto);
  const hidden = all.filter((entry) => entry.unsupported).length;
  const labelOf = (id) => categories.find((category) => category.id === id)?.label ?? '';
  // Words of the kind ("warunek", "cel", "akcja") are not in the haystack: they matched everything.
  const haystackOf = (entry) => `${entry.text.replace(/\{\w+\}/g, ' ')} ${entry.picks?.join(' ') ?? ''} ${entry.op} ${entry.synonyms}`.toLowerCase();
  const haystack = new Map(entries.map((entry) => [entry, haystackOf(entry)]));
  const state = { category: custom.entries ? ALL : COMMON, query: custom.query ?? '', chosen: null };
  const queryWords = (query) => query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '' && !/^\d+$/.test(word));
  const otherPart = custom.entries ? null : words.other;
  const otherHits = () => {
    if (otherPart === null) return 0;
    const query = queryWords(state.query);
    return (otherPart === 'condition' ? CONDITIONS : ACTIONS).filter((entry) => !entry.unsupported && !entry.mergedInto && query.every((word) => haystackOf(entry).includes(word))).length;
  };

  const layer = openDialog({
    title: words.title,
    subtitle: `${entries.length} do wyboru. Szukaj zwykłymi słowami albo nazwą ze skryptu.`,
    wide: true,
    className: 'rp',
    body: `<input class="ed-input rp-search" type="search" placeholder="Szukaj: ${words.sample}…" aria-label="Szukaj" value="${escapeHtml(state.query)}" data-autofocus>
      <div class="rp-columns"><ul class="rp-categories" id="rp-categories"></ul><ul class="rp-entries" id="rp-entries"></ul><aside class="rp-about" id="rp-about"></aside></div>
      <p class="ed-note">${hidden === 1 ? `Jednego ${part === 'condition' ? 'warunku' : 'skutku'} z oryginalnego edytora gra nie obsługuje, więc tu go nie ma. ` : hidden > 1 ? `${hidden} linii z oryginalnego edytora gra nie obsługuje, więc tu ich nie ma. ` : ''}Strzałki przesuwają wybór, Enter dodaje.</p>`,
    actions: [{ label: 'Anuluj' }, { label: words.add, primary: true, run: () => (state.chosen === null ? false : void onChoose(state.chosen)) }],
  });
  const box = layer.box;
  const $ = (selector) => box.querySelector(selector);

  function visible() {
    const query = queryWords(state.query);
    if (query.length > 0) return entries.filter((entry) => query.every((word) => haystack.get(entry).includes(word)));
    if (state.category === COMMON) return entries.filter((entry) => entry.common);
    return state.category === ALL ? entries : entries.filter((entry) => entry.category === state.category);
  }

  function emptyState() {
    const hits = otherHits();
    return `<li class="rp-none"><p>Nic nie pasuje do „${escapeHtml(state.query.trim())}”. Spróbuj innego słowa albo nazwy ze skryptu.</p>
      <div class="ed-inline"><button type="button" class="on-button" data-category="${COMMON}">Pokaż najczęstsze</button>${hits > 0 ? `<button type="button" class="on-button on-button--primary" data-other>Szukaj w ${words.otherLabel} (${hits})</button>` : ''}</div></li>`;
  }

  function render() {
    const searching = queryWords(state.query).length > 0;
    const list = visible();
    if (!list.includes(state.chosen)) state.chosen = list[0] ?? null;
    const category = (id, label, count) => `<li><button type="button" data-category="${id}" aria-pressed="${!searching && state.category === id}">${label}<small>${count}</small></button></li>`;
    const common = entries.filter((entry) => entry.common).length;
    $('#rp-categories').innerHTML = (searching ? `<li class="rp-found">Wyniki: ${list.length}</li>` : '') + (common > 0 ? category(COMMON, 'Najczęstsze', common) : '') + categories.map((item) => [item, entries.filter((entry) => entry.category === item.id).length]).filter(([, count]) => count > 0).map(([item, count]) => category(item.id, item.label, count)).join('') + category(ALL, 'Wszystkie', entries.length);
    $('#rp-entries').innerHTML = list.map((entry) => `<li><button type="button" data-entry="${entry.id}" aria-pressed="${entry === state.chosen}"><span class="rp-line">${gapped(entry)}</span><small class="rp-example">np. ${escapeHtml(example(entry))}</small></button></li>`).join('') || emptyState();
    const chosen = state.chosen;
    $('#rp-about').innerHTML = chosen === null ? '' : `<p class="re-sentence">${escapeHtml(example(chosen))}</p>${chosen.note ? `<p>${chosen.note}</p>` : ''}
      ${chosen.text.includes('[') ? '<p class="ed-note">Części w ramce są dodatkowe: możesz je zostawić puste.</p>' : ''}
      <dl><dt>Kategoria</dt><dd>${labelOf(chosen.category)}</dd><dt>Nazwa w skrypcie</dt><dd><code>${words.line} ${escapeHtml(chosen.op)}</code></dd></dl>`;
    $('#rp-entries [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  box.addEventListener('click', (event) => {
    const category = event.target.closest('[data-category]');
    const entry = event.target.closest('[data-entry]');
    if (event.target.closest('[data-other]')) {
      const query = state.query;
      layer.close();
      return custom.onOther?.(otherPart, query);
    }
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
