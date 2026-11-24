// Tools of the rule list that open on demand: the filter popover and the bar of bulk actions.

import { icon, playerLabel, plural } from './data.js';
import { openDialog, openPopover, toast } from './feedback.js';
import { escapeHtml, referrers, ruleWarnings } from './rules-model.js';
import { edit, ui } from './rules-ui.js';
import { project, ruleOf } from './state.js';

const MAX_USE_HITS = 7;
const PLANNED_BULK = ['Zmień gracza w polach', 'Przesuń czasy', 'Zamień punkt, obszar albo grupę'];

export const FILTERS = [
  { id: 'on', label: 'Włączone na starcie', test: (rule) => rule.startsOn },
  { id: 'off', label: 'Wyłączone na starcie', tip: 'Czekają, aż włączy je inna reguła', test: (rule) => !rule.startsOn },
  { id: 'repeat', label: 'Powtarzane', test: (rule) => rule.repeat },
  { id: 'goal', label: 'Cele misji', tip: 'Pokazywane graczowi w celach misji', test: (rule) => rule.goal !== null },
  { id: 'warn', label: 'Z uwagami', test: (rule) => ruleWarnings(rule).length > 0 },
  { id: 'skipped', label: 'Pominięte', tip: 'Zostają w edytorze, w grze ich nie ma', test: (rule) => !rule.used },
  { id: 'unused', label: 'Nieużywane', tip: 'Wyłączone na starcie i żadna reguła ich nie włącza', test: (rule) => !rule.startsOn && !referrers(rule.id).some((link) => link.entry === 'R10') },
];

// Everything a rule can use, as "token" and the words the author types to find it.
const useCandidates = () => [
  ...project.players.map((player) => ({ token: `player:${player.n}`, label: `gracz ${playerLabel(player)}`, kind: 'gracz' })),
  ...project.places.map((place) => ({ token: `place:${place.id}`, label: place.name, kind: place.kind === 'area' ? 'obszar' : 'punkt' })),
  ...project.groups.map((group) => ({ token: `group:${group.id}`, label: group.name, kind: 'grupa' })),
];

export function openFilters(anchor, onChange) {
  const layer = openPopover(anchor, '', { className: 'ru-filterbox' });
  let query = '';
  const draw = (keepFocus) => {
    const candidates = useCandidates();
    const current = candidates.find((candidate) => candidate.token === ui.uses);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = words.length === 0 ? [] : candidates.filter((candidate) => words.every((word) => `${candidate.kind} ${candidate.label}`.toLowerCase().includes(word))).slice(0, MAX_USE_HITS);
    layer.box.innerHTML = `<h3 class="ed-label">Pokaż tylko reguły</h3>
      <div class="ru-filters">${FILTERS.map((filter) => `<button type="button" class="on-button" data-filter="${filter.id}" aria-pressed="${ui.filters.has(filter.id)}" ${filter.tip ? `data-tip="${filter.tip}"` : ''}>${filter.label}</button>`).join('')}</div>
      <h3 class="ed-label">Które używają</h3>
      ${current ? `<p class="ru-usechip"><span>${current.kind}: <b>${escapeHtml(current.label)}</b></span><button type="button" class="on-button" data-use="">Usuń</button></p>` : ''}
      <input class="ed-input ed-wide" type="search" id="ru-uses" placeholder="Wpisz gracza, punkt, obszar albo grupę" aria-label="Pokaż reguły, które używają" value="${escapeHtml(query)}">
      <ul class="rs-list">${hits.map((hit) => `<li><button type="button" data-use="${hit.token}"><span>${escapeHtml(hit.label)}</span><small>${hit.kind}</small></button></li>`).join('') || (words.length > 0 ? '<li class="ed-note">Nic takiego nie ma na tej mapie.</li>' : '')}</ul>`;
    if (keepFocus) {
      const input = layer.box.querySelector('#ru-uses');
      input.focus();
      input.setSelectionRange(query.length, query.length);
    }
  };
  draw(false);
  layer.box.addEventListener('input', (event) => {
    if (event.target.id !== 'ru-uses') return;
    query = event.target.value;
    draw(true);
  });
  layer.box.addEventListener('click', (event) => {
    const filter = event.target.closest('[data-filter]')?.dataset.filter;
    const use = event.target.closest('[data-use]')?.dataset.use;
    if (filter === undefined && use === undefined) return;
    if (filter !== undefined && !ui.filters.delete(filter)) ui.filters.add(filter);
    if (use !== undefined) {
      ui.uses = use;
      query = '';
    }
    draw(false);
    onChange();
  });
}

// ---------- bulk actions over the rules picked with Ctrl + click or Shift + click ----------
export function renderBulkBar(box) {
  const count = ui.picked.size;
  const picked = [...ui.picked].map(ruleOf).filter(Boolean);
  const allSkipped = picked.every((rule) => !rule.used);
  box.innerHTML = `<span class="ru-bulk"><b>Zaznaczono ${count}</b>
      <button type="button" data-bulk="skip">${allSkipped ? 'Przywróć do gry' : 'Pomiń w grze'}</button>
      <button type="button" data-bulk="move">Przenieś do folderu</button>
      <button type="button" data-bulk="more">Więcej</button>
      <button type="button" data-bulk="delete">Usuń</button></span>
    <span><button type="button" data-bulk="none" aria-label="Odznacz wszystkie" data-tip="Odznacz wszystkie">${icon('close')}</button></span>`;
}

export function runBulk(action, anchor, redraw) {
  const picked = [...ui.picked].map(ruleOf).filter(Boolean);
  const count = `${picked.length} ${plural(picked.length, 'reguła', 'reguły', 'reguł')}`;
  if (action === 'none') {
    ui.picked.clear();
    return redraw();
  }
  if (action === 'skip') {
    const used = picked.every((rule) => !rule.used);
    return edit(used ? `przywrócenie do gry: ${count}` : `pomiń w grze: ${count}`, () => picked.forEach((rule) => (rule.used = used)));
  }
  if (action === 'move') {
    const layer = openPopover(anchor, `<h3 class="ed-label">Przenieś ${count} do folderu</h3><ul class="rs-list">${project.folders.map((folder) => `<li><button type="button" data-to="${folder.id}"><span>${escapeHtml(folder.name)}</span></button></li>`).join('')}</ul>`, { className: 'rs-box' });
    layer.box.addEventListener('click', (event) => {
      const to = event.target.closest('[data-to]')?.dataset.to;
      if (to === undefined) return;
      layer.close();
      edit(`przeniesienie do folderu: ${count}`, () => {
        // Folders are contiguous blocks in run order, so the moved rules go to the end of the target.
        project.rules = project.rules.filter((rule) => !picked.includes(rule));
        const last = project.rules.findLastIndex((rule) => rule.folder === to);
        for (const rule of picked) rule.folder = to;
        project.rules.splice(last + 1, 0, ...picked);
      });
    });
    return;
  }
  if (action === 'more') {
    const layer = openPopover(anchor, `<h3 class="ed-label">Dla ${count}</h3><ul class="rs-list"><li><button type="button" data-more="on"><span>Włączone na starcie</span></button></li><li><button type="button" data-more="off"><span>Wyłączone na starcie</span></button></li>${PLANNED_BULK.map((label) => `<li><button type="button" data-more="planned"><span>${label}</span><small>makieta: tylko nazwa</small></button></li>`).join('')}</ul>`, { className: 'rs-box' });
    layer.box.addEventListener('click', (event) => {
      const more = event.target.closest('[data-more]')?.dataset.more;
      if (more === undefined) return;
      layer.close();
      if (more === 'planned') return toast('Makieta: ta zmiana zbiorcza ma tylko nazwę. Otworzy okno z jednym polem „z” i jednym „na”.');
      edit(`${more === 'on' ? 'włączone' : 'wyłączone'} na starcie: ${count}`, () => picked.forEach((rule) => (rule.startsOn = more === 'on')));
    });
    return;
  }
  if (action === 'delete') {
    const linked = picked.flatMap((rule) => referrers(rule.id).filter((link) => !picked.includes(link.rule)));
    openDialog({
      title: `Usunąć ${count}?`,
      subtitle: linked.length === 0 ? 'Żadna inna reguła się do nich nie odwołuje.' : `Odwołuje się do nich ${linked.length} ${plural(linked.length, 'linia innej reguły', 'linie innych reguł', 'linii innych reguł')}. Zostaną w nich puste pola, które pokaże Sprawdzenie.`,
      body: `<ul class="re-consequences">${picked.slice(0, 8).map((rule) => `<li><b>„${escapeHtml(rule.name)}”</b></li>`).join('')}${picked.length > 8 ? `<li>i jeszcze ${picked.length - 8}</li>` : ''}</ul><p class="ed-note">Cofnij (Ctrl + Z) przywraca wszystko.</p>`,
      actions: [{ label: 'Anuluj' }, { label: 'Usuń', danger: true, primary: true, run: () => edit(`usunięcie: ${count}`, () => {
        const ids = new Set(picked.map((rule) => rule.id));
        for (const rule of project.rules) for (const line of [...rule.conds, ...rule.acts]) if (ids.has(line.v?.rule)) line.v.rule = null;
        project.rules = project.rules.filter((rule) => !ids.has(rule.id));
        if (ids.has(ui.selected?.id)) ui.selected = null;
        ui.picked.clear();
      }) }],
    });
  }
}
