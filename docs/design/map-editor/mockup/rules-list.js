// The Rules stage: "Jak kończy się gra", the rule list in folders with search and filters, and the
// tabs for points, areas, groups and the entry points of sub-maps and modules.

import { formatTime, icon, playerLabel, plural } from './data.js';
import { toast } from './feedback.js';
import { renderEnding } from './rule-ending.js';
import { renderRuleEditor } from './rule-editor.js';
import { cancelPick, renderGroupDetail, renderPlaceDetail, renderPlaceTabs, rulesInteraction } from './rule-places.js';
import { renderRecipes } from './rule-recipes.js';
import { escapeHtml, ruleSearchText, ruleSummary, ruleWarnings, usesOf } from './rules-model.js';
import { edit, select, selectedOf, ui } from './rules-ui.js';
import { bus, nextId, orderOf, project, ruleOf } from './state.js';

const FILTERS = [
  { id: 'on', label: 'Włączone', tip: 'Włączone na starcie', test: (rule) => rule.startsOn },
  { id: 'off', label: 'Wyłączone', tip: 'Wyłączone na starcie: czekają, aż włączy je inna reguła', test: (rule) => !rule.startsOn },
  { id: 'repeat', label: 'Powtarzane', test: (rule) => rule.repeat },
  { id: 'goal', label: 'Cele misji', tip: 'Pokazywane graczowi w celach misji', test: (rule) => rule.goal !== null },
  { id: 'warn', label: 'Z uwagami', test: (rule) => ruleWarnings(rule).length > 0 },
  { id: 'skipped', label: 'Pominięte', tip: 'Zostają w edytorze, gra ich nie dostaje', test: (rule) => !rule.used },
];
const EXTRAS = [
  ['Mapy podrzędne', 'Mapa może mieć w sobie inne mapy, na przykład jaskinię. Reguła przenosi tam gracza skutkiem „przejdź na mapę podrzędną”.', ['Jaskinia pod górą · 80 x 80 pól', 'Dodaj mapę podrzędną']],
  ['Dodatki do rozgrywki', 'Gotowe mechaniki, które mapa włącza i ustawia. Każda ma własny formularz.', ['Oblężenie · wyłączone', 'Bohaterowie · 1 postać', 'Dostawy uzbrojenia w czasie · wyłączone', 'Łupy po poległych · domyślnie', 'Tryb tej mapy · brak']],
];

export function setupRules(ctx) {
  ui.ctx = ctx;
  const root = document.querySelector('#rules-stage');
  root.innerHTML = `<header class="ed-panel__head ed-panel__head--wide">
      <div><h2 class="on-window__title on-window__title--compact">Reguły</h2><p class="on-window__subtitle">Co się dzieje w trakcie gry i jak się ona kończy.</p></div>
      <div class="ed-inline"><label class="ed-inline" data-tip="Pod każdym zdaniem pokazuje nazwę ze skryptu, na przykład TimeGone"><span>Oryginalne nazwy</span><button type="button" class="on-switch" role="switch" aria-checked="false" id="ru-originals" aria-label="Oryginalne nazwy"></button></label>
      <button type="button" class="on-button" data-action="pane" data-key="M">${icon('map')}<span data-pane-label>Schowaj mapę</span></button></div></header>
    <div class="ru-work"><div class="ru-left"><section class="ru-ending" id="ru-ending"></section>
      <nav class="ru-tabs" id="ru-tabs" role="tablist" aria-label="Części reguł"></nav>
      <div class="ru-tabpanel" data-tab="rules"><div class="ru-tools">
          <div class="ru-searchrow"><label class="on-res-field on-res-field--search">${icon('search')}<input type="search" id="ru-search" placeholder="Szukaj w zdaniach, nazwach i nazwach ze skryptu" aria-label="Szukaj reguł"></label>
            <button type="button" class="on-button" id="ru-filter-toggle" data-rules="filters" aria-expanded="false">Filtry</button></div>
          <div class="ru-filters" id="ru-filters" hidden></div>
          <div class="ru-toolrow"><button type="button" class="on-button on-button--primary" data-rules="add">${icon('plus')}Dodaj regułę</button><button type="button" class="on-button" data-rules="recipes">Gotowe reguły</button><button type="button" class="on-button" data-rules="folder">Nowy folder</button></div>
          <p class="ru-countline" id="ru-countline"></p></div>
        <div class="ru-list" id="ru-list"></div></div>
      <div class="ru-tabpanel" data-tab="places" id="ru-places" hidden></div>
      <div class="ru-tabpanel" data-tab="groups" id="ru-groups" hidden></div>
      <div class="ru-tabpanel ru-extras" data-tab="extras" hidden>${EXTRAS.map(([title, note, rows]) => `<h3 class="on-section">${title}</h3><p class="ed-note">${note}</p><ul class="ru-entries">${rows.map((row) => `<li><span>${row}</span><button type="button" class="on-button" data-rules="extra">Otwórz</button></li>`).join('')}</ul>`).join('')}
        <p class="ed-stub">Szkic. Te formularze są projektowane osobno; tutaj są tylko wejścia do nich.</p></div></div>
    <div class="ru-right" id="ru-detail"></div></div>`;
  const $ = (selector) => root.querySelector(selector);

  // ---------- list ----------
  function matches(rule) {
    const words = ui.query.toLowerCase().split(/\s+/).filter(Boolean);
    const text = ruleSearchText(rule);
    if (!words.every((word) => text.includes(word))) return false;
    if (ui.uses !== '' && !usesOf(rule).has(ui.uses)) return false;
    return FILTERS.every((filter) => !ui.filters.has(filter.id) || filter.test(rule));
  }

  function renderFilters() {
    const active = ui.filters.size + (ui.uses === '' ? 0 : 1);
    $('#ru-filter-toggle').textContent = active === 0 ? 'Filtry' : `Filtry (${active})`;
    $('#ru-filter-toggle').setAttribute('aria-pressed', String(active > 0));
    const options = (label, items) => `<optgroup label="${label}">${items.map(([token, name]) => `<option value="${token}" ${ui.uses === token ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}</optgroup>`;
    $('#ru-filters').innerHTML = `${FILTERS.map((filter) => `<button type="button" class="on-button" data-filter="${filter.id}" aria-pressed="${ui.filters.has(filter.id)}" ${filter.tip ? `data-tip="${filter.tip}"` : ''}>${filter.label}</button>`).join('')}
      <select class="ed-input" id="ru-uses" aria-label="Pokaż reguły, które używają"><option value="">Używa: cokolwiek</option>
        ${options('Gracze', project.players.map((player) => [`player:${player.n}`, `gracz ${playerLabel(player)}`]))}
        ${options('Punkty i obszary', project.places.map((place) => [`place:${place.id}`, place.name]))}
        ${options('Grupy', project.groups.map((group) => [`group:${group.id}`, group.name]))}</select>`;
  }

  function renderList() {
    const filtering = ui.query !== '' || ui.uses !== '' || ui.filters.size > 0;
    const shown = project.rules.filter(matches);
    const shownIds = new Set(shown.map((rule) => rule.id));
    const selected = selectedOf('rule');
    $('#ru-countline').innerHTML = project.rules.length === 0 ? '' : `<span>${filtering ? `Pasuje ${shown.length} z ${project.rules.length}` : `${project.rules.length} ${plural(project.rules.length, 'reguła', 'reguły', 'reguł')}`}, ${project.folders.length} ${plural(project.folders.length, 'folder', 'foldery', 'folderów')}, w kolejności sprawdzania</span>
      <span>${filtering ? '<button type="button" data-rules="clear">Wyczyść filtry</button>' : '<button type="button" data-rules="collapse">Zwiń</button><button type="button" data-rules="expand">Rozwiń</button>'}</span>`;
    if (project.rules.length === 0) return void ($('#ru-list').innerHTML = emptyState());
    const row = (rule) => {
      const warnings = ruleWarnings(rule).length;
      const tags = [rule.repeat ? `<span class="ru-tag" data-tip="Powtarzaj${rule.pause === null ? '' : `, nie częściej niż co ${formatTime(rule.pause)}`}">${icon('repeat')}</span>` : '', rule.goal !== null ? '<span class="ru-tag" data-tip="Widać ją w celach misji">cel</span>' : '', !rule.startsOn ? '<span class="ru-tag" data-tip="Wyłączona na starcie: czeka, aż inna reguła ją włączy">wył.</span>' : '', !rule.used ? '<span class="ru-tag ru-tag--skipped">pominięta</span>' : '', warnings > 0 ? `<span class="ed-mark" data-state="warnings" data-tip="${warnings} ${plural(warnings, 'uwaga', 'uwagi', 'uwag')}">${warnings}</span>` : ''].join('');
      return `<li><button type="button" class="ru-row" data-rule="${rule.id}" aria-current="${rule.id === selected}" ${rule.used ? '' : 'data-skipped'}><span class="ru-row__order">${orderOf(rule)}</span><b>${escapeHtml(rule.name)}</b><span class="ru-row__tags">${tags}</span><span class="ru-row__sentence">${escapeHtml(ruleSummary(rule))}</span></button></li>`;
    };
    $('#ru-list').innerHTML = project.folders.map((folder) => {
      const all = project.rules.filter((rule) => rule.folder === folder.id);
      const visible = all.filter((rule) => shownIds.has(rule.id));
      if (filtering && visible.length === 0) return '';
      const open = filtering || folder.open;
      const warned = all.filter((rule) => rule.used && ruleWarnings(rule).length > 0).length;
      return `<section class="ru-folder"><button type="button" class="ru-folder__head" data-folder="${folder.id}" aria-expanded="${open}">${icon('chevron')}<b>${escapeHtml(folder.name)}</b><span class="ru-folder__count">${filtering ? `${visible.length} z ${all.length}` : all.length}</span>${warned > 0 ? `<span class="ed-mark" data-state="warnings" data-tip="Reguły z uwagami: ${warned}">${warned}</span>` : ''}</button>${open ? `<ul>${visible.map(row).join('')}</ul>` : ''}</section>`;
    }).join('') || '<p class="ru-empty">Żadna reguła nie pasuje. Zmień wyszukiwanie albo wyczyść filtry.</p>';
  }

  const emptyState = () => `<div class="ru-empty"><h3>Ta mapa nie ma jeszcze reguł</h3>
    <p>${project.kind === 'skirmish' ? 'Potyczka ich nie potrzebuje. Gra sama rozstrzyga ją zasadą „Ostatni na mapie”: wygrywa ostatni gracz albo ostatnia drużyna.' : 'Scenariusz zwykle zaczyna od odprawy i celu. Gotowe reguły zrobią to za ciebie w kilka pytań.'}</p>
    <p>Reguły dodasz, gdy zechcesz zdarzeń: ataków o ustalonej porze, celów z nagrodą, odpraw.</p></div>`;

  function renderTabs() {
    const tabs = [['rules', 'Reguły', project.rules.length], ['places', 'Punkty i obszary', project.places.length], ['groups', 'Grupy', project.groups.length], ['extras', 'Dodatki', null]];
    $('#ru-tabs').innerHTML = tabs.map(([id, label, count]) => `<button type="button" class="on-tab" role="tab" data-rutab="${id}" aria-selected="${ui.tab === id}">${label}${count === null ? '' : `<span class="on-tab__count">${count}</span>`}</button>`).join('');
    for (const panel of root.querySelectorAll('.ru-tabpanel')) panel.hidden = panel.dataset.tab !== ui.tab;
  }

  function renderDetail() {
    const detail = $('#ru-detail');
    const { type, id } = ui.selected ?? {};
    const marks = ctx.marks.selected;
    marks.clear();
    if (type === 'rule' && ruleOf(id)) {
      for (const token of usesOf(ruleOf(id))) marks.add(token.split(':')[1]);
      renderRuleEditor(detail, ruleOf(id));
    } else if (type === 'place' && renderPlaceDetail(detail, id)) marks.add(id);
    else if (type === 'group' && renderGroupDetail(detail, id)) marks.add(id);
    else renderRecipes(detail, type === 'recipes' ? id : null);
    ctx.view.invalidate();
  }

  function renderAll() {
    root.dataset.originals = String(ui.originals);
    renderEnding($('#ru-ending'));
    renderTabs();
    renderFilters();
    renderList();
    renderPlaceTabs($('#ru-places'), $('#ru-groups'));
    renderDetail();
  }
  bus.on('rules', renderAll);
  bus.on('project', () => {
    Object.assign(ui, { tab: 'rules', query: '', uses: '', selected: null });
    ui.filters.clear();
    $('#ru-search').value = '';
    renderAll();
  });
  bus.on('rules-select', () => {
    renderTabs();
    renderList();
    renderPlaceTabs($('#ru-places'), $('#ru-groups'));
    renderDetail();
    root.querySelector('.ru-tabpanel:not([hidden]) [aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  });

  // ---------- actions ----------
  function addRule() {
    edit('nowa reguła', () => {
      if (project.folders.length === 0) project.folders.push({ id: nextId('f'), name: 'Reguły', open: true });
      const current = ruleOf(selectedOf('rule'));
      const folder = current?.folder ?? project.folders.at(-1).id;
      const rule = { id: nextId('r'), folder, name: 'Nowa reguła', used: true, startsOn: true, repeat: false, pause: null, quorum: 'all', goal: null, note: '', conds: [], acts: [] };
      const after = current ?? project.rules.findLast((candidate) => candidate.folder === folder);
      project.rules.splice(after === undefined ? project.rules.length : project.rules.indexOf(after) + 1, 0, rule);
      project.folders.find((candidate) => candidate.id === folder).open = true;
      ui.selected = { type: 'rule', id: rule.id };
    });
    root.querySelector('#ru-name')?.select();
  }

  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-rule], [data-folder], [data-filter], [data-rutab], [data-rules], #ru-originals');
    if (target === null) return;
    const { rule, folder, filter, rutab, rules } = target.dataset;
    if (target.id === 'ru-originals') {
      ui.originals = !ui.originals;
      target.setAttribute('aria-checked', String(ui.originals));
      root.dataset.originals = String(ui.originals);
    } else if (rule && target.classList.contains('ru-row')) select('rule', rule);
    else if (folder) {
      const item = project.folders.find((candidate) => candidate.id === folder);
      item.open = !item.open;
      renderList();
    } else if (filter) {
      if (!ui.filters.delete(filter)) ui.filters.add(filter);
      renderFilters();
      renderList();
    } else if (rutab) {
      ui.tab = rutab;
      renderTabs();
    } else if (rules === 'filters') {
      $('#ru-filters').hidden = !$('#ru-filters').hidden;
      target.setAttribute('aria-expanded', String(!$('#ru-filters').hidden));
    } else if (rules === 'add') addRule();
    else if (rules === 'recipes') select('recipes');
    else if (rules === 'folder') edit('nowy folder', () => project.folders.push({ id: nextId('f'), name: `Folder ${project.folders.length + 1}`, open: true }));
    else if (rules === 'extra') toast('Makieta: ten formularz jest projektowany osobno.');
    else if (rules === 'collapse' || rules === 'expand') {
      for (const item of project.folders) item.open = rules === 'expand';
      renderList();
    } else if (rules === 'clear') {
      Object.assign(ui, { query: '', uses: '' });
      ui.filters.clear();
      $('#ru-search').value = '';
      renderFilters();
      renderList();
    }
  });
  root.addEventListener('input', (event) => {
    if (event.target.id === 'ru-search') {
      ui.query = event.target.value;
      renderList();
    }
  });
  root.addEventListener('change', (event) => {
    if (event.target.id !== 'ru-uses') return;
    ui.uses = event.target.value;
    renderFilters();
    renderList();
  });

  return {
    activate() {
      cancelPick();
      ctx.view.setInteraction(rulesInteraction);
      ctx.setMouse('zaznacza punkt, obszar albo grupę');
    },
    // From Check or a hint: "ending", "recipes" or { rule }.
    focus(what) {
      if (what === 'ending') $('#ru-ending').scrollIntoView();
      else if (what === 'recipes') select('recipes');
      else {
        project.folders.find((folder) => folder.id === ruleOf(what.rule).folder).open = true;
        select('rule', what.rule);
      }
    },
    select(hit) {
      if (hit.type === 'place') select('place', hit.place.id);
      if (hit.type === 'group') select('group', hit.group.id);
    },
  };
}
