// "Odprawy": the briefing pages of the map. A page made in the editor has one layout (title, text,
// picture, voice) and translated texts; a page of a converted map keeps its own layout and is shown
// read-only. The preview is drawn on the game's mission book art.

import { icon, placeholder, plural } from './data.js';
import { openDialog } from './feedback.js';
import { ENTRY, kindOfSlot } from './rules-catalog.js';
import { escapeHtml } from './rules-model.js';
import { change, nextId, orderOf, project } from './state.js';
import { languageOf } from './texts-data.js';
import { fileSlot, handleFileSlot } from './texts-files.js';

const TEXT_ROWS = 7;
const TITLE_MAX = 60;

// Every place where a rule shows this page: [{ rule, field }].
function usesOfPage(name) {
  const uses = [];
  for (const rule of project.rules) {
    rule.acts.forEach((line, index) => {
      if (line.raw !== undefined) return;
      for (const slot of ENTRY[line.e].slots) if (kindOfSlot(slot) === 'page' && line.v[slot] === name) uses.push({ rule, line, slot, field: `a${index}:${slot}` });
    });
  }
  return uses;
}

function uniqueName(wanted, self = null) {
  const taken = new Set(project.texts.pages.filter((page) => page !== self).map((page) => page.name));
  let name = wanted;
  for (let copy = 2; taken.has(name); copy++) name = `${wanted} ${copy}`;
  return name;
}

function previewHtml(page, language) {
  const { texts } = project;
  const fallback = (part) => page[part][language]?.trim() || page[part][texts.required] || '';
  const picture = texts.files.find((file) => file.id === page.picture);
  const voice = page.voice[language] ?? page.voice[texts.required];
  return `<div class="tx-book"><div class="tx-book__left"><small>Odprawa</small><h4>${escapeHtml(fallback('title')) || '<i>bez tytułu</i>'}</h4>
      <div class="tx-book__picture">${placeholder(picture ? `obraz: ${escapeHtml(picture.name)}` : 'bez obrazu')}</div></div>
    <div class="tx-book__right"><p>${escapeHtml(fallback('text')) || '<i>Tu będzie tekst odprawy.</i>'}</p>${voice ? `<span class="tx-book__voice">${icon('sound')} lektor czyta ten tekst</span>` : ''}</div></div>`;
}

export function renderPages(box, env) {
  const { ui, ctx } = env;
  const { texts } = project;
  const second = texts.second;
  const page = texts.pages.find((candidate) => candidate.id === ui.pageId) ?? texts.pages[0] ?? null;
  ui.pageId = page?.id ?? null;
  ui.previewLanguage = texts.languages.includes(ui.previewLanguage) ? ui.previewLanguage : texts.required;
  const tag = (id) => `<span class="ru-tag">${languageOf(id).short}</span>`;

  const listRow = (item) => {
    const uses = usesOfPage(item.name).length;
    const gaps = item.layout === 'editor' && second !== null && ['title', 'text'].some((part) => (item[part].pl ?? '') !== '' && (item[part][second] ?? '') === '');
    return `<li><button type="button" class="ru-item" data-page="${item.id}" aria-current="${item.id === ui.pageId}"><i class="tx-pagemark"></i><b>${escapeHtml(item.name)}</b><small>${item.layout === 'imported' ? 'z przekonwertowanej mapy' : gaps ? `brakuje tłumaczenia: ${languageOf(second).label}` : 'strona edytora'}</small><span>${uses === 0 ? 'bez reguł' : `${uses} ${plural(uses, 'reguła', 'reguły', 'reguł')}`}</span></button></li>`;
  };
  const listHtml = () => texts.pages.map(listRow).join('');
  const list = `<div class="tx-pagelist"><div class="ru-toolrow"><button type="button" class="on-button on-button--primary" data-pages="new">${icon('plus')}Nowa strona</button><button type="button" class="on-button" data-pages="recipe" data-tip="Gotowa reguła: gracz zaczyna od odprawy i widzi główny cel">Odprawa na start</button></div>
      <p class="ed-note">Reguła pokazuje stronę skutkiem „pokaż odprawę”. Gracz wraca do niej w księdze misji.</p><ul class="ru-items" id="tx-pages">${listHtml()}</ul></div>`;

  let detail;
  if (page === null) {
    detail = `<div class="ru-empty"><h3>Ta mapa nie ma jeszcze odpraw</h3>
      <p>${project.kind === 'skirmish' ? 'Potyczka nie potrzebuje odprawy: gracze i tak wiedzą, że wygrywa ostatni na mapie.' : 'Odprawa to strona z tytułem, tekstem, obrazem i głosem lektora. Scenariusz zwykle zaczyna od jednej.'}</p>
      <p>„Nowa strona” tworzy pustą stronę. „Odprawa na start” od razu dodaje też regułę, która ją pokaże.</p></div>`;
  } else {
    const uses = usesOfPage(page.name);
    const usesHtml = uses.length === 0 ? '<p class="ed-note">Żadna reguła nie pokazuje tej strony, więc gracz jej nie zobaczy. Dodaj w regule skutek „pokaż odprawę”.</p>' : `<ul class="ru-usedby">${uses.map((use, index) => `<li><button type="button" class="ru-link" data-use="${index}">#${orderOf(use.rule)} „${escapeHtml(use.rule.name)}”</button></li>`).join('')}</ul>`;
    const imported = page.layout === 'imported';
    const text = (part, language, control) => `<label class="tx-pair__${language === texts.required ? 'first' : 'second'}">${tag(language)}${control(language, escapeHtml(page[part][language] ?? ''))}</label>`;
    const pair = (label, part, control) => `<div class="tx-pair"><div class="ed-field"><span>${label}</span>${text(part, texts.required, control)}</div>${second === null ? '' : text(part, second, control)}</div>`;
    const voices = [texts.required, ...(second === null ? [] : [second])].map((language) => `<div class="tx-voice">${tag(language)}${fileSlot('voice', page.voice[language] ?? null, `voice:${language}`, 'bez nagrania')}</div>`).join('');
    const fields = imported
      ? `<p class="ed-callout">Ta strona pochodzi z przekonwertowanej mapy i ma własny układ. Edytor pokazuje ją tak, jak jest, i jej nie zmienia.</p>
        <div class="ed-inline"><button type="button" class="on-button" data-pages="convert">Zastąp stroną edytora</button><span class="ed-note">Tytuł i tekst zostaną, układ będzie zwykły.</span></div>`
      : `${pair(`Tytuł (najwyżej ${TITLE_MAX} znaków)`, 'title', (language, value) => `<input class="ed-input" data-part="title" data-language="${language}" maxlength="${TITLE_MAX}" value="${value}" placeholder="${language === texts.required ? '' : 'brak tłumaczenia'}">`)}
        ${pair('Tekst', 'text', (language, value) => `<textarea class="ed-input" data-part="text" data-language="${language}" rows="${TEXT_ROWS}" placeholder="${language === texts.required ? 'Co gracz ma wiedzieć, zanim zacznie.' : 'brak tłumaczenia'}">${value}</textarea>`)}
        <h3 class="on-section">Obraz</h3>${fileSlot('picture', page.picture, 'page-picture', 'bez obrazu')}
        <h3 class="on-section">Nagranie lektora</h3>${voices}<p class="ed-note">Nagranie jest dodatkiem: bez niego gracz po prostu czyta tekst.</p>`;
    detail = `<article class="re tx-page"><header class="re-head"><i class="tx-pagemark"></i><input class="re-name" data-page-name value="${escapeHtml(page.name)}" aria-label="Nazwa strony" data-tip="Nazwa, po której wybierasz stronę w regule. Gracz jej nie widzi" ${imported ? 'readonly' : ''}>
        <div class="re-head__actions"><button type="button" class="on-button ed-danger" data-pages="delete">Usuń</button></div></header>
      <div class="tx-pagegrid"><div>${fields}<h3 class="on-section">Używają jej reguły</h3>${usesHtml}</div>
        <aside><div class="tx-previewhead"><h3 class="on-section">Tak wygląda w księdze misji</h3>${second === null ? '' : `<div class="on-segmented" aria-label="Język podglądu">${[texts.required, second].map((language) => `<button type="button" data-preview="${language}" aria-pressed="${ui.previewLanguage === language}">${languageOf(language).short}</button>`).join('')}</div>`}</div>
          <div id="tx-preview">${previewHtml(page, ui.previewLanguage)}</div><p class="ed-note">${imported ? 'Podgląd jest przybliżony: prawdziwy układ tej strony zapisany jest w mapie.' : 'Jedna strona, jeden układ: tytuł i obraz po lewej, tekst po prawej. Brakujące tłumaczenie zastępuje tekst polski.'}</p></aside></div></article>`;
    env.uses = uses;
  }
  box.innerHTML = `<div class="tx-work">${list}<div class="tx-scroll">${detail}</div></div>`;

  // After a field commit only the preview and the list change, so the next click still lands.
  ui.patch = () => {
    if (page === null) return;
    box.querySelector('#tx-preview').innerHTML = previewHtml(page, ui.previewLanguage);
    const items = box.querySelector('#tx-pages');
    if (items.innerHTML !== listHtml()) items.innerHTML = listHtml();
  };

  const createPage = () => {
    const created = { id: nextId('pg'), name: uniqueName(`Strona ${texts.pages.length + 1}`), layout: 'editor', title: { pl: '' }, text: { pl: '' }, picture: null, voice: {} };
    ui.pageId = created.id;
    change('nowa strona odprawy', () => texts.pages.push(created), 'texts');
    box.querySelector('[data-page-name]')?.select();
  };

  const deletePage = () => {
    const uses = usesOfPage(page.name);
    const remove = () => change('usunięcie strony odprawy', () => {
      texts.pages = texts.pages.filter((other) => other !== page);
      for (const use of uses) use.line.v[use.slot] = null;
      ui.pageId = texts.pages[0]?.id ?? null;
    }, 'texts');
    if (uses.length === 0) return remove();
    openDialog({
      title: `Usunąć stronę „${page.name}”?`,
      subtitle: `${uses.length} ${plural(uses.length, 'reguła ją pokazuje', 'reguły ją pokazują', 'reguł ją pokazuje')}.`,
      body: `<ul class="re-consequences">${uses.map((use) => `<li><b>#${orderOf(use.rule)} „${escapeHtml(use.rule.name)}”</b></li>`).join('')}</ul><p class="ed-note">W tych regułach zostanie puste pole, a Sprawdzenie pokaże każde z nich. Cofnij (Ctrl + Z) przywraca wszystko.</p>`,
      actions: [{ label: 'Anuluj' }, { label: 'Usuń stronę', danger: true, primary: true, run: remove }],
    });
  };

  box.oninput = null;
  box.onkeydown = null;
  box.onclick = (event) => {
    if (page !== null && handleFileSlot(event, env, (id, slot) => (slot === 'page-picture' ? (page.picture = id) : (page.voice[slot.split(':')[1]] = id)))) return;
    const target = event.target.closest('[data-page], [data-pages], [data-use], [data-preview]');
    if (target === null) return;
    const { page: pageId, pages, use, preview } = target.dataset;
    if (pageId) {
      ui.pageId = pageId;
      env.render();
    } else if (preview) {
      ui.previewLanguage = preview;
      env.render();
    } else if (use !== undefined) {
      const { rule, field } = env.uses[Number(use)];
      const memory = { ...ui };
      ctx.setStage('rules', { focus: { rule: rule.id, field } });
      ctx.trail.leave(`Odprawa „${page.name}”`, 'texts', () => {
        Object.assign(ui, memory);
        env.render();
      });
    } else if (pages === 'new') createPage();
    else if (pages === 'recipe') {
      ctx.setStage('rules', { focus: 'recipes' });
      ctx.trail.leave('Gotowe reguły', 'texts');
    } else if (pages === 'delete') deletePage();
    else if (pages === 'convert') change('zastąpienie strony odprawy', () => (page.layout = 'editor'), 'texts');
  };
  box.onchange = (event) => {
    if (page === null) return;
    const { part, language, fileSlot: slot } = event.target.dataset;
    const value = event.target.value;
    if (slot === 'page-picture') return change('obraz odprawy', () => (page.picture = value === '' ? null : value), 'texts');
    if (slot?.startsWith('voice:')) return change('nagranie lektora', () => (value === '' ? delete page.voice[slot.split(':')[1]] : (page.voice[slot.split(':')[1]] = value)), 'texts');
    if (part) return env.commit(language === texts.required ? `odprawa „${page.name}”: ${part === 'title' ? 'tytuł' : 'tekst'}` : 'tłumaczenie tekstu', () => (page[part][language] = value.trim()), 'texts');
    if (event.target.dataset.pageName === undefined) return;
    const old = page.name;
    const name = uniqueName(value.trim() || old, page);
    event.target.value = name;
    // Rules name a page by its name, so a rename travels to every rule that shows it.
    env.commit('zmiana nazwy strony odprawy', () => {
      for (const use of usesOfPage(old)) use.line.v[use.slot] = name;
      page.name = name;
    }, 'rules');
  };
}
