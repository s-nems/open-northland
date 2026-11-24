// "Teksty reguł": every text the rules show, one row each, edited in place. With „Tylko brakujące”
// on it is also the list of missing translations, and then it includes the texts outside rules, so
// its count equals the language chip and the Check row.

import { icon, plural } from './data.js';
import { escapeHtml } from './rules-model.js';
import { change, project, ruleOf } from './state.js';
import { isMissing, languageOf, missingRows, orphanRows, otherTextRows, ruleTextRows, textsWord, translationOf } from './texts-data.js';

const GOAL = 'goal';

function shownRows(ui) {
  const { texts } = project;
  const language = ui.missing ?? texts.second;
  let rows = ruleTextRows();
  if (ui.missing !== null) rows = [...otherTextRows(), ...rows].filter((row) => isMissing(row, ui.missing));
  if (ui.unused) rows = [...rows.filter((row) => row.skipped), ...orphanRows()];
  const words = ui.query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = (row) => `${row.where} ${row.what} ${row.pl} ${language ? translationOf(row, language) : ''}`.toLowerCase();
  return rows.filter((row) => words.every((word) => text(row).includes(word)));
}

function writePolish(row, value) {
  if (row.group === 'map') return row.field === 'name' ? (project.name = value || 'Bez nazwy') : (project.texts.map.description.pl = value);
  if (row.group === 'page') return (project.texts.pages.find((page) => page.id === row.pageId)[row.key.endsWith(':title') ? 'title' : 'text'].pl = value);
  const rule = ruleOf(row.ruleId);
  if (row.field === GOAL) return (rule.goal = value);
  const [address, slot] = row.field.split(':');
  (address[0] === 'c' ? rule.conds : rule.acts)[Number(address.slice(1))].v[slot] = value;
}

function writeTranslation(row, language, value) {
  const { texts } = project;
  if (row.group === 'page') return (texts.pages.find((page) => page.id === row.pageId)[row.key.endsWith(':title') ? 'title' : 'text'][language] = value);
  if (row.key === 'map:description') return (texts.map.description[language] = value);
  // `source` remembers the Polish text the translation was written for.
  texts.translations[row.key] = { ...texts.translations[row.key], [language]: value, source: row.pl };
}

export function renderTable(box, env) {
  const { ui, ctx } = env;
  const { texts } = project;
  const second = ui.missing ?? texts.second;
  const all = ruleTextRows();
  const rows = shownRows(ui);
  const others = texts.languages.filter((id) => id !== texts.required);

  if (all.length === 0 && ui.missing === null && !ui.unused) {
    box.innerHTML = `<div class="tx-scroll"><div class="ru-empty"><h3>Reguły tej mapy nie pokazują jeszcze żadnych tekstów</h3>
      <p>${project.kind === 'skirmish' ? 'Potyczka nie potrzebuje reguł, więc nie ma tu czego tłumaczyć.' : 'Tekst pojawi się tu sam, gdy reguła dostanie cel misji, napis na ekranie albo opis trybutu.'}</p>
      ${project.kind === 'skirmish' ? '' : '<div class="ed-inline"><button type="button" class="on-button on-button--primary" data-table="recipes">Zacznij od gotowych reguł</button></div>'}</div></div>`;
    box.onclick = (event) => {
      if (event.target.closest('[data-table="recipes"]')) ctx.setStage('rules', { focus: 'recipes' });
    };
    return;
  }

  const where = (row) => (row.group === 'orphan' ? `<span class="tx-gone">${escapeHtml(row.where)}</span>` : `<button type="button" class="ru-link" data-where="${row.key}" data-tip="${row.group === 'rule' ? 'Otwórz regułę w tym miejscu' : 'Otwórz to miejsce'}">${escapeHtml(row.where)}</button>`);
  const stale = (row) => {
    const entry = texts.translations[row.key];
    return second !== null && entry?.[second] && entry.source !== undefined && entry.source !== row.pl ? '<span class="ru-tag" data-tip="Polski tekst zmienił się po przetłumaczeniu. Sprawdź tłumaczenie">do sprawdzenia</span>' : '';
  };
  const line = (row) => {
    const translated = second === null ? '' : translationOf(row, second);
    const orphan = row.group === 'orphan';
    return `<tr data-key="${row.key}" ${row.skipped ? 'data-skipped' : ''}>
      <td class="tx-where">${where(row)}<small>${row.what}${row.skipped ? ' · reguła pominięta w grze' : ''}</small></td>
      <td>${orphan ? `<span class="tx-gone">${escapeHtml(row.pl)}</span>` : `<input class="tx-cell" data-cell="pl" value="${escapeHtml(row.pl)}" aria-label="${row.what}, ${languageOf(texts.required).label}">`}</td>
      ${second === null ? '' : `<td ${!orphan && isMissing(row, second) ? 'data-missing' : ''}>${orphan ? `<span class="tx-gone">${escapeHtml(texts.translations[row.key][second] ?? '')}</span>` : `<input class="tx-cell" data-cell="second" value="${escapeHtml(translated)}" placeholder="brak tłumaczenia" aria-label="${row.what}, ${languageOf(second).label}">${stale(row)}`}</td>`}
      ${ui.unused ? `<td class="tx-act">${orphan ? '<button type="button" class="on-button" data-table="drop">Usuń</button>' : ''}</td>` : ''}</tr>`;
  };
  const outside = ui.missing === null ? 0 : rows.filter((row) => row.group !== 'rule').length;
  const total = ui.unused ? rows.length : ui.missing !== null ? rows.length : all.length;
  const countLine = () => (ui.missing !== null ? `Brakuje ${rows.length} ${textsWord(rows.length)} w języku ${languageOf(ui.missing).in}${outside > 0 ? `, w tym ${outside} poza regułami (nazwa i opis mapy, odprawy)` : ''}.` : ui.unused ? `${total} ${plural(total, 'tekst, którego gra nie pokaże', 'teksty, których gra nie pokaże', 'tekstów, których gra nie pokaże')}: po usuniętych regułach i w regułach pominiętych w grze.` : `${rows.length === all.length ? all.length : `Pasuje ${rows.length} z ${all.length}`} ${textsWord(all.length)} reguł: cele misji, napisy na ekranie, opisy trybutów.`);

  box.innerHTML = `<div class="tx-tools"><label class="on-res-field on-res-field--search">${icon('search')}<input type="search" id="tx-search" placeholder="Szukaj w tekstach i nazwach reguł" aria-label="Szukaj tekstów" value="${escapeHtml(ui.query)}"></label>
      <button type="button" class="on-button" data-table="missing" aria-pressed="${ui.missing !== null}" ${others.length === 0 ? 'disabled data-tip="Najpierw dodaj drugi język"' : `data-tip="Tylko teksty bez tłumaczenia na ${languageOf(second ?? others[0]).label}"`}>Tylko brakujące</button>
      <button type="button" class="on-button" data-table="unused" aria-pressed="${ui.unused}" data-tip="Teksty po usuniętych regułach i teksty reguł pominiętych w grze">Nieużywane</button>
      <p class="ed-note" id="tx-count">${countLine()}</p></div>
    <div class="tx-scroll"><table class="ed-table tx-table" role="grid"><thead><tr><th>Gdzie</th><th>${languageOf(texts.required).label} <small>wymagany</small></th>${second === null ? '' : `<th>${languageOf(second).label}</th>`}${ui.unused ? '<th></th>' : ''}</tr></thead>
      <tbody>${rows.map(line).join('') || `<tr><td colspan="4" class="tx-none">${ui.missing !== null ? `${icon('check')} Wszystko jest przetłumaczone na ${languageOf(ui.missing).label}.` : ui.unused ? 'Nie ma nieużywanych tekstów.' : 'Żaden tekst nie pasuje do wyszukiwania.'}</td></tr>`}</tbody></table>
      ${second === null && others.length === 0 ? '<p class="ed-note tx-hint">Jeden język wystarczy. Drugą kolumnę zobaczysz po kliknięciu „Dodaj język”.</p>' : ''}</div>`;

  ui.patch = () => {
    if (ui.missing !== null) box.querySelector('#tx-count').textContent = `Brakuje ${missingRows(ui.missing).length} ${textsWord(missingRows(ui.missing).length)} w języku ${languageOf(ui.missing).in}.`;
  };
  const rowOf = (element) => rows.find((row) => row.key === element.closest('tr').dataset.key);

  box.onclick = (event) => {
    const action = event.target.closest('[data-table]')?.dataset.table;
    const link = event.target.closest('[data-where]');
    if (action === 'missing') {
      ui.missing = ui.missing === null ? (texts.second ?? others[0]) : null;
      if (ui.missing !== null) Object.assign(ui, { unused: false });
      if (ui.missing !== null) texts.second = ui.missing;
      return env.render();
    }
    if (action === 'unused') {
      Object.assign(ui, { unused: !ui.unused, missing: null });
      return env.render();
    }
    if (action === 'drop') return change('usunięcie nieużywanego tekstu', () => delete texts.translations[rowOf(event.target).key], 'texts');
    if (link === null) return;
    const row = rowOf(link);
    if (row.group === 'map') return env.open({ tab: 'map', field: row.field });
    if (row.group === 'page') return env.open({ tab: 'pages', page: texts.pages.find((page) => page.id === row.pageId).name });
    const memory = { ...ui };
    ctx.setStage('rules', { focus: { rule: row.ruleId, field: row.field } });
    ctx.trail.leave('Teksty reguł', 'texts', () => {
      Object.assign(ui, memory);
      env.render();
    });
  };
  box.oninput = (event) => {
    if (event.target.id !== 'tx-search') return;
    ui.query = event.target.value;
    env.render();
    const input = box.querySelector('#tx-search');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };
  // A cell commits without redrawing the table, so the click or Tab that left it still lands.
  box.onchange = (event) => {
    const cell = event.target.dataset.cell;
    if (cell === undefined) return;
    const row = rowOf(event.target);
    const value = event.target.value.trim();
    const td = event.target.closest('td');
    if (cell === 'pl') env.commit('tekst reguły', () => writePolish(row, value), row.group === 'rule' ? 'rules' : 'texts');
    else env.commit('tłumaczenie tekstu', () => writeTranslation(row, second, value), 'texts');
    if (cell === 'pl') row.pl = value;
    else td.toggleAttribute('data-missing', value === '' && row.pl !== '' && !row.skipped);
    if (cell === 'second') td.querySelector('.ru-tag')?.remove();
  };
  // Tab walks down a column, Shift+Tab up; Enter commits and goes down too.
  box.onkeydown = (event) => {
    const cell = event.target.dataset?.cell;
    if (cell === undefined || (event.key !== 'Tab' && event.key !== 'Enter')) return;
    const row = event.target.closest('tr');
    const next = (event.shiftKey ? row.previousElementSibling : row.nextElementSibling)?.querySelector(`[data-cell="${cell}"]`);
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.select();
  };
}
