// The Texts and files stage: the language bar, its four tabs and the "Mapa" tab. The other tabs
// live in texts-table.js, texts-pages.js and texts-files.js.

import { icon, placeholder, plural } from './data.js';
import { openDialog, openPopover, closePopovers } from './feedback.js';
import { registerProblems } from './problems.js';
import { escapeHtml } from './rules-model.js';
import { LISTS } from './rules-data.js';
import { bus, change, project } from './state.js';
import { LANGUAGES, MAP_BUDGET_BYTES, MUSIC, WEATHERS, blankTexts, demoTexts, fileUses, formatMib, languageOf, missingRows, ruleTextRows, textsWord, usedBytes } from './texts-data.js';
import { fileSlot, handleFileSlot, renderFiles } from './texts-files.js';
import { askKind, kindHtml } from './texts-kind.js';
import { renderPages } from './texts-pages.js';
import { renderTable } from './texts-table.js';

const TABS = [
  ['map', 'Mapa'],
  ['rule-texts', 'Teksty reguł'],
  ['pages', 'Odprawy'],
  ['files', 'Pliki'],
];
const DESCRIPTION_MAX = 240;
const KIND_WORDS = { skirmish: 'Potyczka', scenario: 'Scenariusz' };

export function setupTexts(ctx) {
  const root = document.querySelector('#texts-stage');
  // Session state only: which tab, filter and page are open is not part of the map.
  const ui = { tab: 'map', missing: null, unused: false, query: '', pageId: null, uploadError: null, uploads: {}, quiet: false, patch: null };
  root.innerHTML = `<header class="ed-panel__head ed-panel__head--wide">
      <div><h2 class="on-window__title on-window__title--compact">Teksty i pliki</h2><p class="on-window__subtitle">To, co gracz czyta, widzi i słyszy.</p></div>
      <button type="button" class="on-button" data-action="pane" data-key="M">${icon('map')}<span data-pane-label>Pokaż mapę</span></button></header>
    <div class="tx-langbar" id="tx-langbar"></div>
    <nav class="ru-tabs" id="tx-tabs" role="tablist" aria-label="Części tekstów i plików"></nav>
    <div class="tx-panel" id="tx-panel" role="tabpanel"></div>`;
  const $ = (selector) => root.querySelector(selector);
  // `commit` is for a field that was just left: the map changes, but the panel is patched instead
  // of redrawn, so the click or Tab that left the field still lands on what it aimed at.
  const env = { ctx, ui, render, open, commit };
  function commit(label, apply, topic = 'texts') {
    ui.quiet = true;
    change(label, apply, topic);
    ui.quiet = false;
  }
  const drawn = new WeakMap();
  const setHtml = (element, html) => {
    if (drawn.get(element) === html) return;
    drawn.set(element, html);
    element.innerHTML = html;
  };

  // ---------- language bar ----------
  function renderLanguages() {
    const { texts } = project;
    const chip = (id) => {
      const language = languageOf(id);
      if (id === texts.required) return `<span class="tx-lang" data-required><b>${language.label}</b><small>wymagany</small></span>`;
      const missing = missingRows(id).length;
      return `<span class="tx-lang"><button type="button" class="tx-lang__main" data-lang="${id}" aria-pressed="${ui.missing === id}" data-tip="${missing > 0 ? 'Pokaż brakujące teksty' : 'Wszystko przetłumaczone'}"><b>${language.label}</b>${missing > 0 ? `<span class="ed-mark" data-state="warnings">${missing}</span><small>brakuje</small>` : `<span class="ed-mark" data-state="started">${icon('check')}</span><small>komplet</small>`}</button><button type="button" class="tx-lang__remove" data-lang-remove="${id}" aria-label="Usuń język ${language.label}" data-tip="Usuń język">${icon('close')}</button></span>`;
    };
    const others = texts.languages.filter((id) => id !== texts.required);
    setHtml($('#tx-langbar'), `<div class="tx-langs">${texts.languages.map(chip).join('')}<button type="button" class="on-button" id="tx-add-language" aria-expanded="false" ${others.length === LANGUAGES.length - 1 ? 'disabled' : ''}>${icon('plus')}Dodaj język</button></div>
      <label class="tx-beside"><span>Pokaż obok:</span><select class="ed-input" id="tx-second" ${others.length === 0 ? 'disabled' : ''}><option value="">tylko ${languageOf(texts.required).label}</option>${others.map((id) => `<option value="${id}" ${texts.second === id ? 'selected' : ''}>${languageOf(id).label}</option>`).join('')}</select></label>
      <p class="ed-note tx-fallback">Gdy brakuje tłumaczenia, gracz zobaczy tekst po polsku.</p>`);
  }

  function addLanguage(anchor) {
    const free = LANGUAGES.filter((language) => !project.texts.languages.includes(language.id));
    const layer = openPopover(anchor, `<h3 class="ed-label">Dodaj język</h3><ul class="rs-list">${free.map((language) => `<li><button type="button" data-add-lang="${language.id}"><span>${language.label}</span></button></li>`).join('')}</ul><p class="ed-note">Nowy język zaczyna pusty. Nie musisz tłumaczyć wszystkiego naraz.</p>`, { className: 'rs-box' });
    layer.box.addEventListener('click', (event) => {
      const id = event.target.closest('[data-add-lang]')?.dataset.addLang;
      if (id === undefined) return;
      closePopovers();
      change(`nowy język: ${languageOf(id).label}`, () => {
        project.texts.languages.push(id);
        project.texts.second = id;
      }, 'texts');
    });
  }

  // Removing a language deletes texts, so the dialog says how many.
  function removeLanguage(id) {
    const { texts } = project;
    const language = languageOf(id);
    const pageTexts = texts.pages.flatMap((page) => [page.title[id], page.text[id]]);
    const written = [...Object.values(texts.translations).map((entry) => entry[id]), texts.map.description[id], ...pageTexts].filter((text) => (text ?? '').trim() !== '').length;
    const voices = texts.pages.filter((page) => page.voice[id]).length;
    const remove = () => change(`usunięcie języka: ${language.label}`, () => {
      texts.languages = texts.languages.filter((other) => other !== id);
      if (texts.second === id) texts.second = null;
      for (const entry of Object.values(texts.translations)) delete entry[id];
      delete texts.map.description[id];
      for (const page of texts.pages) for (const part of [page.title, page.text, page.voice]) delete part[id];
    }, 'texts');
    if (ui.missing === id) ui.missing = null;
    if (written + voices === 0) return remove();
    openDialog({
      title: `Usunąć język ${language.label}?`,
      className: 'ed-dialog--narrow',
      body: `<p>Zniknie <b>${written} ${plural(written, 'przetłumaczony tekst', 'przetłumaczone teksty', 'przetłumaczonych tekstów')}</b>${voices > 0 ? ` i przypisanie ${voices} ${plural(voices, 'nagrania', 'nagrań', 'nagrań')} lektora (pliki zostają w zakładce Pliki)` : ''}.</p><p class="ed-note">Cofnij (Ctrl + Z) przywraca wszystko.</p>`,
      actions: [{ label: 'Anuluj' }, { label: 'Usuń język', danger: true, primary: true, run: remove }],
    });
  }

  // ---------- tabs ----------
  function renderTabs() {
    const { texts } = project;
    const counts = { 'rule-texts': ruleTextRows().length, pages: texts.pages.length, files: texts.files.length };
    setHtml($('#tx-tabs'), TABS.map(([id, label]) => `<button type="button" class="on-tab" role="tab" data-txtab="${id}" aria-selected="${ui.tab === id}">${label}${id === 'map' ? '' : `<span class="on-tab__count">${counts[id]}</span>`}</button>`).join(''));
  }

  // ---------- "Mapa": what the map list in the game shows ----------
  function renderMap(box) {
    const { texts } = project;
    const second = texts.second;
    const skirmish = project.kind === 'skirmish';
    const tag = (id) => `<span class="ru-tag">${languageOf(id).short}</span>`;
    const beside = (key, value, control) => (second === null ? '' : `<label class="tx-pair__second">${tag(second)}${control(second, value)}</label>`);
    const description = texts.map.description;
    const card = () => `<div class="tx-card__picture">${texts.map.picture === null ? placeholder('obraz mapy') : placeholder(`obraz: ${escapeHtml(texts.files.find((file) => file.id === texts.map.picture)?.name ?? '')}`)}</div>
          <div class="tx-card__mini">${placeholder('minimapa (robi ją edytor)')}</div>
          <h4>${escapeHtml(project.name)}</h4><p class="tx-card__meta">${KIND_WORDS[project.kind]} · ${project.cells} x ${project.cells} pól · ${project.players.length} ${plural(project.players.length, 'gracz', 'graczy', 'graczy')}${texts.map.author ? ` · autor: ${escapeHtml(texts.map.author)}` : ''}</p>
          <p>${description.pl ? escapeHtml(description.pl) : '<i>Bez opisu. Gracz zobaczy tylko nazwę.</i>'}</p>`;
    ui.patch = () => (box.querySelector('#tx-card').innerHTML = card());
    const more = `<label class="ed-field"><span>Autor (nazwa, którą zobaczą gracze)</span><input class="ed-input" data-map="author" value="${escapeHtml(texts.map.author)}" maxlength="40" placeholder="na przykład twój pseudonim"></label>
      <div class="tx-two"><label class="ed-field"><span>Pogoda</span><select class="ed-input" data-map="weather">${WEATHERS.map((item) => `<option ${item === texts.map.weather ? 'selected' : ''}>${item}</option>`).join('')}</select></label>
      <label class="ed-field"><span>Muzyka</span><select class="ed-input" data-map="music">${MUSIC.map((item) => `<option ${item === texts.map.music ? 'selected' : ''}>${item}</option>`).join('')}</select></label></div>
      <p class="ed-note">Pogoda i muzyka to wartości domyślne mapy. Gracze mogą je zmienić w ustawieniach rozgrywki.</p>`;
    box.innerHTML = `<div class="tx-scroll tx-map"><section>
        ${kindHtml()}
        <h3 class="on-section">Mapa na liście map</h3>
        <div class="tx-pair"><label class="ed-field"><span>Nazwa mapy</span><span class="tx-pair__first">${tag(texts.required)}<input class="ed-input" data-map="name" value="${escapeHtml(project.name)}" maxlength="40"></span></label>
          ${beside('name', texts.translations['map:name']?.[second] ?? '', (id, value) => `<input class="ed-input" data-map-second="name" value="${escapeHtml(value)}" maxlength="40" placeholder="brak tłumaczenia" aria-label="Nazwa mapy, ${languageOf(id).label}">`)}</div>
        <div class="tx-pair"><label class="ed-field"><span>Opis (najwyżej ${DESCRIPTION_MAX} znaków)</span><span class="tx-pair__first">${tag(texts.required)}<textarea class="ed-input" data-map="description" rows="3" maxlength="${DESCRIPTION_MAX}" placeholder="Dwa zdania o tym, czym ta mapa jest.">${escapeHtml(description.pl ?? '')}</textarea></span></label>
          ${beside('description', description[second] ?? '', (id, value) => `<textarea class="ed-input" data-map-second="description" rows="3" maxlength="${DESCRIPTION_MAX}" placeholder="brak tłumaczenia" aria-label="Opis, ${languageOf(id).label}">${escapeHtml(value)}</textarea>`)}</div>
        <h3 class="on-section">Obraz mapy</h3>
        ${fileSlot('picture', texts.map.picture, 'map-picture', 'bez obrazu')}
        <p class="ed-note">Obraz widać obok opisu na liście map. Minimapę edytor robi sam z terenu.</p>
        ${skirmish ? `<p class="tx-enough">${icon('check')} Potyczka nie potrzebuje więcej.</p><details class="re-advanced"><summary>Autor, pogoda i muzyka</summary>${more}</details>` : `<h3 class="on-section">Autor i nastrój</h3>${more}`}
      </section>
      <aside><h3 class="on-section">Tak zobaczy ją gracz</h3>
        <div class="tx-card" id="tx-card">${card()}</div>
        <p class="ed-note">Liczbę graczy, rozmiar i języki gra odczytuje z mapy sama.</p></aside></div>`;
    box.onkeydown = null;
    box.oninput = null;
    box.onclick = (event) => {
      const kind = event.target.closest('[data-kind]')?.dataset.kind;
      if (kind !== undefined) return askKind(kind);
      handleFileSlot(event, env, (id) => change('obraz mapy', () => (texts.map.picture = id), 'texts'));
    };
    box.onchange = (event) => {
      const { map, mapSecond } = event.target.dataset;
      const value = event.target.value;
      if (event.target.dataset.fileSlot === 'map-picture') return change('obraz mapy', () => (texts.map.picture = value === '' ? null : value), 'texts');
      if (map === 'name') return commit('zmiana nazwy mapy', () => (project.name = value.trim() || 'Bez nazwy'));
      if (map === 'description') return commit('opis mapy', () => (description.pl = value.trim()));
      if (map !== undefined) return commit({ author: 'autor mapy', weather: 'pogoda mapy', music: 'muzyka mapy' }[map], () => (texts.map[map] = value.trim()));
      if (mapSecond === 'name') return commit('tłumaczenie tekstu', () => (texts.translations['map:name'] = { ...texts.translations['map:name'], [second]: value.trim() }));
      if (mapSecond === 'description') commit('tłumaczenie tekstu', () => (description[second] = value.trim()));
    };
  }

  function render() {
    if (project.texts === null) return;
    if (ui.missing !== null && !project.texts.languages.includes(ui.missing)) ui.missing = null;
    renderLanguages();
    renderTabs();
    if (ui.quiet) return void ui.patch?.();
    ui.patch = null;
    const box = $('#tx-panel');
    box.dataset.tab = ui.tab;
    const scroll = box.querySelector('.tx-scroll')?.scrollTop ?? 0;
    ({ map: renderMap, 'rule-texts': renderTable, pages: renderPages, files: renderFiles })[ui.tab](box, env);
    if (box.querySelector('.tx-scroll')) box.querySelector('.tx-scroll').scrollTop = scroll;
  }

  // Opens a tab, optionally on a page, a field or the missing list of a language.
  function open({ tab = ui.tab, missing, page, newPage = false, field } = {}) {
    ui.tab = tab;
    if (missing !== undefined) {
      Object.assign(ui, { missing, unused: false, query: '' });
      if (missing !== null) project.texts.second = missing;
    }
    if (page !== undefined) ui.pageId = project.texts.pages.find((candidate) => candidate.name === page)?.id ?? ui.pageId;
    render();
    if (newPage) root.querySelector('[data-pages="new"]')?.click();
    if (field === 'description') root.querySelector('[data-map="description"]')?.focus();
    if (missing) root.querySelector('.tx-table [data-missing] input, .tx-table [data-missing] textarea')?.focus();
  }

  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-txtab], [data-lang], [data-lang-remove], #tx-add-language');
    if (target === null) return;
    if (target.dataset.txtab) open({ tab: target.dataset.txtab });
    else if (target.dataset.lang) open({ tab: 'rule-texts', missing: ui.missing === target.dataset.lang && ui.tab === 'rule-texts' ? null : target.dataset.lang });
    else if (target.dataset.langRemove) removeLanguage(target.dataset.langRemove);
    else addLanguage(target);
  });
  root.addEventListener('change', (event) => {
    if (event.target.id !== 'tx-second') return;
    // Which language stands beside is a view choice, not a change of the map.
    project.texts.second = event.target.value === '' ? null : event.target.value;
    if (project.texts.second === null) ui.missing = null;
    render();
  });

  bus.on('project', () => {
    project.texts ??= project.demo === 'fiord' ? demoTexts(LISTS.page) : blankTexts();
    Object.assign(ui, { tab: 'map', missing: null, unused: false, query: '', pageId: project.texts.pages[0]?.id ?? null, uploadError: null, uploads: {} });
    render();
  });
  bus.on('texts', render);
  bus.on('rules', () => {
    if (ctx.stage() === 'texts') render();
  });

  // ---------- what Check hears from this stage ----------
  registerProblems(() => {
    const { texts } = project;
    if (texts === null) return [];
    const rows = [];
    if (project.demo === null && (texts.map.description.pl ?? '') === '') rows.push({ key: 'todo-texts', level: 'todo', stage: 'texts', text: 'Dodaj krótki opis mapy na listę map.', action: 'Otwórz etap Teksty i pliki', focus: { tab: 'map', field: 'description' } });
    for (const id of texts.languages.filter((other) => other !== texts.required)) {
      const count = missingRows(id).length;
      if (count > 0) rows.push({ key: `lang-${id}`, level: 'warning', stage: 'texts', text: `W języku ${languageOf(id).in} brakuje ${count} ${textsWord(count)}. Gracz zobaczy ${count === 1 ? 'go' : 'je'} po polsku.`, action: 'Pokaż brakujące teksty', focus: { tab: 'rule-texts', missing: id } });
    }
    const used = usedBytes();
    if (used > MAP_BUDGET_BYTES) rows.push({ key: 'files-budget', level: 'warning', stage: 'texts', text: `Pliki mapy zajmują ${formatMib(used)} z ${formatMib(MAP_BUDGET_BYTES)} MiB. Pokój nie wyśle graczom wszystkich.`, action: 'Pokaż pliki', focus: { tab: 'files' } });
    const idle = texts.files.filter((file) => fileUses(file).length === 0);
    if (idle.length > 0) rows.push({ key: 'files-unused', level: 'warning', stage: 'texts', text: `${idle.length} ${plural(idle.length, 'plik nie jest używany, a zajmuje', 'pliki nie są używane, a zajmują', 'plików nie jest używanych, a zajmuje')} ${formatMib(idle.reduce((sum, file) => sum + file.bytes, 0))} MiB.`, action: 'Pokaż pliki', focus: { tab: 'files' } });
    return rows;
  });

  return {
    activate() {
      ctx.view.setInteraction(ctx.selectInteraction);
      ctx.setMouse('zaznacza');
      render();
    },
    focus: open,
    remember: () => ({ tab: ui.tab, missing: ui.missing, pageId: ui.pageId }),
    recall(memory) {
      Object.assign(ui, memory);
      render();
    },
  };
}
