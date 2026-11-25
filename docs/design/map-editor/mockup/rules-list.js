// The Rules stage: "Jak kończy się gra" in one line, the rule list in folders with search, and the
// tabs for points, areas, groups and add-ons. The opened thing shows on the right.

import { icon, plural } from './data.js';
import { toast } from './feedback.js';
import { renderAddonDetail, renderAddonList } from './rule-addons.js';
import { renderEnding, writePendingEnding } from './rule-ending.js';
import { renderRuleEditor } from './rule-editor.js';
import { cancelPick, renderGroupDetail, renderPlaceDetail, renderPlaceTabs, rulesInteraction } from './rule-places.js';
import { renderRecipes } from './rule-recipes.js';
import { escapeHtml, pauseText, ruleSearchText, ruleSummary, ruleWarnings, usesOf } from './rules-model.js';
import { ruleShort } from './rules-short.js';
import { FILTERS, openFilters, renderBulkBar, runBulk } from './rules-tools.js';
import { edit, select, selectedOf, ui } from './rules-ui.js';
import { bus, nextId, orderOf, project, ruleOf } from './state.js';

const ORDER_QUERY = /^#?(\d+)$/;
// Sample rows: the mockup's rules use neither tributes nor signals.
const TRIBUTES = [{ name: 'Okup dla Franków', rules: 3 }, { name: 'Myto za przeprawę', rules: 0 }];
const SIGNALS = [{ name: 'Brama otwarta', rules: 2 }, { name: 'Posiłki w drodze', rules: 1 }];
const usedBy = (count) => (count === 0 ? 'bez reguł' : `${count} ${plural(count, 'reguła', 'reguły', 'reguł')}`);
const signalList = (title, kind, items) => `<h3 class="on-section">${title}</h3><div class="ru-toolrow"><button type="button" class="on-button on-button--primary" data-signal-add="${kind}">Dodaj</button></div>
  <ul class="ru-items">${items.map((item) => `<li><button type="button" class="ru-signal" data-signal-add="${kind}"><b>${item.name}</b><small>${usedBy(item.rules)}</small></button></li>`).join('')}</ul>`;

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
          <label class="on-res-field on-res-field--search">${icon('search')}<input type="search" id="ru-search" placeholder="Szukaj: słowo, nazwa, #41" aria-label="Szukaj reguł" data-tip="Szuka w zdaniach, nazwach, celach i nazwach ze skryptu. #41 otwiera regułę o tym numerze"></label>
          <button type="button" class="on-button" id="ru-filter-toggle" data-rules="filters" aria-expanded="false">Filtry</button>
          <button type="button" class="on-button on-button--primary" data-rules="add" data-tip="Nowa reguła za zaznaczoną, w tym samym folderze">${icon('plus')}Dodaj regułę</button>
          <button type="button" class="on-button" data-rules="recipes" data-tip="Kilka pytań i edytor napisze zwykłe reguły">Gotowe reguły</button>
          <button type="button" class="on-button" data-rules="folder">Nowy folder</button></div>
        <div class="ru-countline" id="ru-countline"></div>
        <div class="ru-list" id="ru-list"></div></div>
      <div class="ru-tabpanel" data-tab="places" id="ru-places" hidden></div>
      <div class="ru-tabpanel" data-tab="groups" id="ru-groups" hidden></div>
      <div class="ru-tabpanel" data-tab="signals" id="ru-signals" hidden></div>
      <div class="ru-tabpanel ru-extras" data-tab="extras" id="ru-extras" hidden></div></div>
    <div class="ru-right" id="ru-detail"></div></div>`;
  const $ = (selector) => root.querySelector(selector);
  $('#ru-signals').innerHTML = `${signalList('Trybuty', 'tribute', TRIBUTES)}${signalList('Sygnały', 'signal', SIGNALS)}`;
  $('#ru-signals').addEventListener('click', (event) => {
    if (event.target.closest('[data-signal-add]')) toast('Makieta: trybuty i sygnały to dwie przykładowe listy, bez formularza.');
  });

  // ---------- list ----------
  function matches(rule) {
    const query = ui.query.trim().toLowerCase();
    const order = ORDER_QUERY.exec(query);
    if (order !== null && query.startsWith('#')) return orderOf(rule) === Number(order[1]);
    const text = ruleSearchText(rule);
    if (!(order !== null && orderOf(rule) === Number(order[1])) && !query.split(/\s+/).filter(Boolean).every((word) => text.includes(word))) return false;
    if (ui.uses !== '' && !usesOf(rule).has(ui.uses)) return false;
    return FILTERS.every((filter) => !ui.filters.has(filter.id) || filter.test(rule));
  }
  const shownRules = () => project.rules.filter(matches);

  function renderFilterButton() {
    const active = ui.filters.size + (ui.uses === '' ? 0 : 1);
    $('#ru-filter-toggle').textContent = active === 0 ? 'Filtry' : `Filtry (${active})`;
    $('#ru-filter-toggle').setAttribute('aria-pressed', String(active > 0));
  }

  function renderList() {
    const filtering = ui.query !== '' || ui.uses !== '' || ui.filters.size > 0;
    const shown = shownRules();
    const shownIds = new Set(shown.map((rule) => rule.id));
    const selected = selectedOf('rule');
    renderFilterButton();
    if (ui.picked.size > 0) renderBulkBar($('#ru-countline'));
    else {
      $('#ru-countline').innerHTML = project.rules.length === 0 ? '' : `<span data-tip="Ctrl + klik zaznacza kilka reguł, Shift + klik zaznacza od do">${filtering ? `Pasuje ${shown.length} z ${project.rules.length}` : `${project.rules.length} ${plural(project.rules.length, 'reguła', 'reguły', 'reguł')}, ${project.folders.length} ${plural(project.folders.length, 'folder', 'foldery', 'folderów')}, w kolejności sprawdzania`}</span>
        <span>${filtering ? '<button type="button" data-rules="clear">Wyczyść filtry</button>' : '<button type="button" data-rules="collapse">Zwiń</button><button type="button" data-rules="expand">Rozwiń</button>'}</span>`;
    }
    if (project.rules.length === 0) return void ($('#ru-list').innerHTML = emptyState());
    const row = (rule) => {
      const warnings = ruleWarnings(rule).length;
      const pause = pauseText(rule);
      const tags = [rule.repeat ? `<span class="ru-tag" data-tip="Powtarzaj${pause === '' ? '' : `, ${pause}`}">${icon('repeat')}</span>` : '', rule.goal !== null ? '<span class="ru-tag" data-tip="Widać ją w celach misji">cel</span>' : '', !rule.startsOn ? '<span class="ru-tag" data-tip="Wyłączona na starcie: czeka, aż inna reguła ją włączy">wył. na starcie</span>' : '', !rule.used ? '<span class="ru-tag ru-tag--skipped">pominięta</span>' : '', warnings > 0 ? `<span class="ed-mark" data-state="warnings" data-tip="${warnings} ${plural(warnings, 'uwaga', 'uwagi', 'uwag')}">${warnings}</span>` : ''].join('');
      return `<li><button type="button" class="ru-row" data-rule="${rule.id}" aria-current="${rule.id === selected}" ${ui.picked.has(rule.id) ? 'data-picked' : ''} ${rule.used ? '' : 'data-skipped'} title="${escapeHtml(ruleSummary(rule))}"><span class="ru-row__order">${orderOf(rule)}</span><b>${escapeHtml(rule.name)}</b><span class="ru-row__short">${ruleShort(rule)}</span><span class="ru-row__tags">${tags}</span><span class="ru-row__sentence">${escapeHtml(ruleSummary(rule))}</span></button></li>`;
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
    const tabs = [['rules', 'Reguły', project.rules.length], ['places', 'Miejsca', project.places.length], ['groups', 'Grupy', project.groups.length], ['signals', 'Trybuty i sygnały', TRIBUTES.length + SIGNALS.length], ['extras', 'Dodatki', null]];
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
    else if (type === 'addon') renderAddonDetail(detail, id);
    else renderRecipes(detail, type === 'recipes' ? id : null);
    ctx.view.invalidate();
  }

  function renderAll() {
    root.dataset.originals = String(ui.originals);
    for (const id of ui.picked) if (!ruleOf(id)) ui.picked.delete(id);
    renderEnding($('#ru-ending'));
    renderTabs();
    renderList();
    renderPlaceTabs($('#ru-places'), $('#ru-groups'));
    renderAddonList($('#ru-extras'));
    renderDetail();
  }
  bus.on('rules', renderAll);
  bus.on('players', renderAll);
  bus.on('texts', () => ctx.stage() === 'rules' && renderAll());
  bus.on('project', () => {
    Object.assign(ui, { tab: 'rules', query: '', uses: '', selected: null, endingOpen: false, focusField: null });
    ui.filters.clear();
    ui.picked.clear();
    $('#ru-search').value = '';
    renderAll();
  });
  bus.on('rules-select', () => {
    renderTabs();
    renderList();
    renderPlaceTabs($('#ru-places'), $('#ru-groups'));
    renderAddonList($('#ru-extras'));
    renderDetail();
    root.querySelector('.ru-tabpanel:not([hidden]) [aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    // A point, an area or a group is worth seeing on the map; a rule does not move the layout.
    if (['place', 'group'].includes(ui.selected?.type)) ctx.showOnMap();
  });

  // ---------- actions ----------
  // A new rule goes after the selected one, in its folder; without a selection, to the end of the
  // last open folder. Its name takes the focus.
  function addRule() {
    edit('nowa reguła', () => {
      if (project.folders.length === 0) project.folders.push({ id: nextId('f'), name: 'Reguły', open: true });
      const current = ruleOf(selectedOf('rule'));
      const folder = current?.folder ?? (project.folders.findLast((candidate) => candidate.open) ?? project.folders.at(-1)).id;
      const rule = { id: nextId('r'), folder, name: 'Nowa reguła', used: true, startsOn: true, repeat: false, pause: null, quorum: 'all', goal: null, note: '', conds: [], acts: [] };
      const after = current ?? project.rules.findLast((candidate) => candidate.folder === folder);
      const at = after !== undefined ? project.rules.indexOf(after) + 1 : project.rules.findIndex((candidate) => project.folders.findIndex((item) => item.id === candidate.folder) > project.folders.findIndex((item) => item.id === folder));
      project.rules.splice(at < 0 ? project.rules.length : at, 0, rule);
      project.folders.find((candidate) => candidate.id === folder).open = true;
      ui.selected = { type: 'rule', id: rule.id };
      ui.tab = 'rules';
    });
    root.querySelector('#ru-list [aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    root.querySelector('#ru-name')?.select();
  }

  // Ctrl + click adds a rule to the bulk selection, Shift + click takes the range from the open rule.
  function pickRow(id, event) {
    if (event.shiftKey && selectedOf('rule') !== null) {
      const ids = shownRules().map((rule) => rule.id);
      const [from, to] = [ids.indexOf(selectedOf('rule')), ids.indexOf(id)].sort((a, b) => a - b);
      for (const picked of ids.slice(from, to + 1)) ui.picked.add(picked);
    } else if (!ui.picked.delete(id)) ui.picked.add(id);
    renderList();
  }

  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-rule], [data-folder], [data-rutab], [data-rules], [data-bulk], #ru-originals');
    if (target === null) return;
    const { rule, folder, rutab, rules, bulk } = target.dataset;
    if (target.id === 'ru-originals') {
      ui.originals = !ui.originals;
      target.setAttribute('aria-checked', String(ui.originals));
      root.dataset.originals = String(ui.originals);
    } else if (rule && target.classList.contains('ru-row')) {
      if (event.ctrlKey || event.metaKey || event.shiftKey) pickRow(rule, event);
      else select('rule', rule);
    } else if (folder) {
      const item = project.folders.find((candidate) => candidate.id === folder);
      item.open = !item.open;
      renderList();
    } else if (rutab) {
      ui.tab = rutab;
      renderTabs();
    } else if (bulk) runBulk(bulk, target, renderList);
    else if (rules === 'filters') openFilters(target, renderList);
    else if (rules === 'add') addRule();
    else if (rules === 'recipes') select('recipes');
    else if (rules === 'folder') edit('nowy folder', () => project.folders.push({ id: nextId('f'), name: `Folder ${project.folders.length + 1}`, open: true }));
    else if (rules === 'collapse' || rules === 'expand') {
      for (const item of project.folders) item.open = rules === 'expand';
      renderList();
    } else if (rules === 'clear') showOnly('');
  });
  root.addEventListener('input', (event) => {
    if (event.target.id !== 'ru-search') return;
    ui.query = event.target.value;
    renderList();
  });

  // Sets the list to the rules that use one thing ("place:p1"), or clears every filter.
  function showOnly(token) {
    Object.assign(ui, { query: '', uses: token, tab: 'rules' });
    ui.filters.clear();
    $('#ru-search').value = '';
    renderTabs();
    renderList();
  }
  ui.showOnly = showOnly;

  function openRule(id, field = null) {
    project.folders.find((folder) => folder.id === ruleOf(id).folder).open = true;
    ui.focusField = field;
    select('rule', id);
  }

  return {
    activate() {
      cancelPick();
      ctx.view.setInteraction(rulesInteraction);
      ctx.setMouse('zaznacza punkt, obszar albo grupę');
      renderAll();
      writePendingEnding();
    },
    deactivate: cancelPick,
    // From Check, Texts or a hint: "ending", "recipes" or { rule, field }.
    focus(what) {
      if (what === 'ending') {
        ui.endingOpen = true;
        renderEnding($('#ru-ending'));
        $('#ru-ending-mode').focus();
      } else if (what === 'recipes') select('recipes');
      else if (ruleOf(what.rule)) openRule(what.rule, what.field ?? null);
    },
    select(hit) {
      if (hit.type === 'place') select('place', hit.place.id);
      if (hit.type === 'group') select('group', hit.group.id);
    },
    // What the trail brings back after a stray click on the map took the author elsewhere.
    remember: () => ({ selected: ui.selected, tab: ui.tab }),
    recall(memory) {
      Object.assign(ui, memory);
      bus.emit('rules-select');
    },
  };
}
