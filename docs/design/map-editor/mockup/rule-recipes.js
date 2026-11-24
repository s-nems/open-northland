// "Gotowe reguły": a recipe asks a few questions and writes ordinary rules into a folder of its
// own. There is no way back to the form; the result is edited like any other rule.

import { formatTime, icon, parseTime, placeholder, playerText, plural } from './data.js';
import { toast } from './feedback.js';
import { LISTS } from './rules-data.js';
import { CHECK_PERIOD, escapeHtml, ruleSummary } from './rules-model.js';
import { pickPlace } from './rule-places.js';
import { edit, select, ui } from './rules-ui.js';
import { bus, nextId, project } from './state.js';

const BASE = { used: true, startsOn: true, repeat: false, pause: null, quorum: 'all', goal: null, note: '' };
const PLANNED = ['Porażka po śmierci postaci', 'Sklep: trybut za nagrodę', 'Dotrzyj do miejsca', 'Odkryj obszar', 'Zmiana stosunku', 'Wioska się przyłącza', 'Odblokuj budynek, zawód lub wyrób', 'Otwórz przejście', 'Posiłki'];
const PLACE_KEYS = new Set(['from', 'to', 'area']);
const MIN_PLAYERS = 2;
const pagesOf = () => project.texts?.pages?.map((page) => page.name) ?? LISTS.page;
const ASKS = { goods: 'Dostarcz towary do obszaru', reach: 'Dotrzyj do obszaru', build: 'Zbuduj budynki', people: 'Miej mieszkańców' };

const nth = (kind, index) => project.places.filter((place) => place.kind === kind).at(index)?.id ?? null;
const first = (kind) => nth(kind, 0);
const forms = {};
bus.on('project', () => Object.keys(forms).forEach((id) => delete forms[id]));
function stateOf(id) {
  forms[id] ??= {
    waves: { attacker: project.players.find((player) => player.control === 'Komputer')?.n ?? project.players.at(-1)?.n ?? 0, n: 8, job: 'Miecznik', from: first('point'), to: nth('point', -1), start: 600, every: 600, endless: true, count: 3 },
    goal: { text: 'Zbierz 50 × Drewno przy kwaterze.', ask: 'goods', n: 50, good: 'Drewno', house: 'Dom', area: first('area'), rewardN: 20, rewardGood: 'Żywność', page: '' },
    briefing: { page: pagesOf()[0] ?? '', goal: 'Zbuduj osadę i przetrwaj.' },
  }[id];
  return forms[id];
}

// `missing(state)` names the fields without which the rules would have holes.
const RECIPES = [
  { id: 'briefing', name: 'Odprawa na start', note: 'Gracz zaczyna od odprawy i widzi główny cel w księdze misji.', build: buildBriefing, form: briefingForm, missing: (state) => (state.page === '' ? ['strona odprawy'] : []) },
  { id: 'waves', name: 'Fale ataków', note: 'Wróg dostaje wojsko o ustalonej porze i wysyła je na wskazany punkt.', players: true, build: buildWaves, form: wavesForm, missing: (state) => [state.from === null ? 'gdzie się pojawia' : '', state.to === null ? 'dokąd idzie' : ''].filter(Boolean) },
  { id: 'goal', name: 'Cel z nagrodą', note: 'Cel w księdze misji, a po jego spełnieniu nagroda.', players: true, build: buildGoal, form: goalForm, missing: (state) => ((state.ask === 'goods' || state.ask === 'reach') && state.area === null ? ['obszar'] : []) },
];

// ---------- what each recipe writes ----------
function buildBriefing(state) {
  return { folder: 'Odprawa na start', rules: [{ name: 'Odprawa na start', conds: [], acts: [{ e: 'R9', v: { page: state.page, flag0: true } }], goal: state.goal.trim() === '' ? null : state.goal }] };
}

function buildWaves(state) {
  const group = project.groups.find((candidate) => candidate.name === 'Fala') ?? { id: nextId('g'), type: 'people', name: 'Fala', player: state.attacker, number: 600, members: [] };
  const acts = () => [{ e: 'R86', v: { player: state.attacker, n: state.n, job: state.job, point: state.from, people: group.id } }, { e: 'R23', v: { people: group.id, point: state.to } }];
  if (state.endless) return { folder: 'Fale ataków', groups: [group], rules: [{ name: 'Fala', repeat: true, pause: null, conds: [{ e: 'G28', v: { time: state.every } }], acts: acts() }] };
  const ids = Array.from({ length: state.count }, () => nextId('r'));
  return {
    folder: 'Fale ataków',
    groups: [group],
    rules: ids.map((id, index) => ({ id, name: `Fala ${index + 1}`, startsOn: index === 0, conds: [{ e: 'G28', v: { time: index === 0 ? state.start : state.every } }], acts: [...acts(), ...(index < ids.length - 1 ? [{ e: 'R10', v: { rule: ids[index + 1] } }] : [])] })),
  };
}

function buildGoal(state) {
  const human = project.players.find((player) => player.control === 'Człowiek')?.n ?? 0;
  const cond = {
    goods: { e: 'G54', v: { area: state.area, n: state.n, good: state.good, player: human } },
    reach: { e: 'G22', v: { player: human, area: state.area } },
    build: { e: 'G3', v: { player: human, n: state.n, house: state.house } },
    people: { e: 'G31', v: { player: human, n: state.n } },
  }[state.ask];
  const acts = [{ e: 'R41', v: { player: human, n: state.rewardN, good: state.rewardGood } }];
  if (state.page !== '') acts.push({ e: 'R9', v: { page: state.page } });
  return { folder: 'Cel z nagrodą', rules: [{ name: `Cel: ${state.text.slice(0, 28)}`, conds: [cond], acts, goal: state.text }] };
}

// ---------- forms ----------
const options = (items, value) => items.map(([id, label]) => `<option value="${escapeHtml(String(id))}" ${String(id) === String(value) ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
const field = (label, control, wide = false) => `<label class="ed-field${wide ? ' rr-wide' : ''}"><span>${label}</span>${control}</label>`;
const selectOf = (key, items, value) => `<select class="ed-input" data-rr="${key}">${options(items, value)}</select>`;
const input = (key, value, type = 'text') => `<input class="ed-input" data-rr="${key}" data-type="${type}" value="${escapeHtml(String(value))}" ${type === 'number' ? 'type="number" min="1"' : ''}>`;
const players = () => project.players.map((player) => [player.n, playerText(player)]);
const simple = (list) => list.map((item) => [item, item]);

// A place field is the same control as a slot: a list of named places and "Wskaż na mapie".
function placeField(label, key, kind, value) {
  const word = kind === 'area' ? 'obszar' : 'punkt';
  const items = [['', `wybierz ${word}`], ...project.places.filter((place) => place.kind === kind).map((place) => [place.id, place.name])];
  return field(label, `<span class="ed-inline rr-place">${selectOf(key, items, value ?? '')}<button type="button" class="on-button" data-rr-pick="${key}:${kind}" data-tip="Wskaż na mapie nowy ${word}">${icon('target')}Wskaż na mapie</button></span>`);
}

function briefingForm(state) {
  const pages = pagesOf();
  const page = pages.length === 0 ? '<span class="ed-inline"><span class="ed-note">Ta mapa nie ma jeszcze stron odprawy.</span><button type="button" class="on-button" data-rr-do="new-page">Nowa strona odprawy</button></span>' : selectOf('page', simple(pages), state.page);
  return field('Która strona odprawy', page) + field('Główny cel w księdze misji (można zostawić pusty)', input('goal', state.goal), true) + '<p class="ed-note rr-wide">Strony odpraw piszesz w etapie Teksty i pliki.</p>';
}

function wavesForm(state) {
  return `<div class="rr-wide rr-question"><b>Jak ma atakować wróg?</b>
      <p><b>Sam z siebie.</b> Gracz sterowany przez Komputer atakuje bez żadnych reguł. Ustawisz to w etapie Gracze.</p>
      <p><b>O ustalonej porze.</b> To robią te gotowe reguły. Ustaw je poniżej.</p>
      <p><b>Długim oblężeniem z rosnącymi siłami.</b> Do tego jest dodatek „Oblężenie” w zakładce Dodatki.</p></div>
    ${field('Kto atakuje', selectOf('attacker', players(), state.attacker))}
    ${field('Jakie wojsko', `<span class="ed-inline">${input('n', state.n, 'number')} × ${selectOf('job', simple(LISTS.job.slice(0, 3)), state.job)}</span>`)}
    ${placeField('Gdzie się pojawia', 'from', 'point', state.from)}
    ${placeField('Dokąd idzie', 'to', 'point', state.to)}
    ${field('Fale', selectOf('endless', [['true', 'bez końca'], ['false', 'określona liczba']], state.endless))}
    ${state.endless ? '' : field('Ile fal', input('count', state.count, 'number'))}
    ${state.endless ? '' : field('Pierwsza fala po', input('start', formatTime(state.start), 'time'))}
    ${field(state.endless ? 'Fala co' : 'Kolejne co', input('every', formatTime(state.every), 'time'))}`;
}

function goalForm(state) {
  const amount = state.ask === 'reach' ? '' : field('Ile', input('n', state.n, 'number'));
  const what = { goods: field('Czego', selectOf('good', simple(LISTS.good), state.good)), build: field('Jakich budynków', selectOf('house', simple(LISTS.house), state.house)), reach: '', people: '' }[state.ask];
  const where = state.ask === 'goods' || state.ask === 'reach' ? placeField('Obszar', 'area', 'area', state.area) : '';
  return `${field('Tekst celu, który zobaczy gracz', input('text', state.text), true)}${field('Co trzeba zrobić', selectOf('ask', Object.entries(ASKS), state.ask))}${amount}${what}${where}
    ${field('Nagroda do magazynów', `<span class="ed-inline">${input('rewardN', state.rewardN, 'number')} × ${selectOf('rewardGood', simple(LISTS.good), state.rewardGood)}</span>`)}
    ${field('Odprawa po spełnieniu', selectOf('page', [['', 'bez odprawy'], ...simple(pagesOf())], state.page))}`;
}

// ---------- rendering ----------
// Rules that are not on the list yet still need to be found by name while their sentences render.
function sentences(built) {
  const rules = built.rules.map((rule) => ({ ...BASE, id: rule.id ?? nextId('r'), ...rule }));
  project.rules.push(...rules);
  project.groups.push(...(built.groups ?? []).filter((group) => !project.groups.includes(group)));
  const lines = rules.map((rule) => `<li><b>${escapeHtml(rule.name)}</b><span>${escapeHtml(ruleSummary(rule))}</span></li>`);
  project.rules.splice(-rules.length);
  for (const group of built.groups ?? []) if (project.groups.at(-1) === group) project.groups.pop();
  return lines.join('');
}

export function renderRecipes(detail, recipeId) {
  const recipe = RECIPES.find((candidate) => candidate.id === recipeId);
  detail.oninput = null;
  if (recipe === undefined) {
    detail.innerHTML = `<article class="re rr">${project.rules.length > 0 ? '<p class="rr-pick">Wybierz regułę z listy po lewej, żeby ją otworzyć.</p>' : ''}
      <h3 class="on-section">Gotowe reguły</h3><p class="ed-note">Kilka pytań i edytor napisze zwykłe reguły w osobnym folderze. Potem zmieniasz je jak każde inne.</p>
      <div class="rr-cards">${RECIPES.map((item) => `<button type="button" class="rr-card" data-recipe="${item.id}">${placeholder('obrazek')}<b>${item.name}</b><span>${item.note}</span></button>`).join('')}</div>
      <p class="ed-note">W planie: ${PLANNED.join(', ')}.</p>
      <h3 class="on-section">Jak działają reguły</h3>
      <ol class="rr-how"><li>Co ${CHECK_PERIOD} sekundy gra sprawdza po kolei, z góry na dół, wszystkie włączone reguły.</li><li>Reguła zadziała, gdy spełnione są jej warunki. Wtedy się wyłącza i wykonuje skutki po kolei.</li><li>Reguła zadziała raz. „Powtarzaj” włącza ją z powrotem.</li><li>Czas w warunku liczy się od włączenia reguły, a nie od startu gry.</li><li>Warunki są sprawdzane na świeżo: gdy ktoś wyjdzie z obszaru, warunek znów nie jest spełniony.</li></ol></article>`;
    detail.onchange = null;
    detail.onclick = (event) => {
      const id = event.target.closest('[data-recipe]')?.dataset.recipe;
      if (id) select('recipes', id);
    };
    return;
  }
  // A recipe that names players has nothing to offer before they exist.
  if (recipe.players && project.players.length < MIN_PLAYERS) {
    detail.innerHTML = `<article class="re rr"><header class="re-head"><h3 class="re-title">${recipe.name}</h3><div class="re-head__actions"><button type="button" class="on-button" data-rr-do="back">Inne gotowe reguły</button></div></header>
      <p class="ed-note">${recipe.note}</p>
      <div class="rr-need"><b>Najpierw dodaj graczy</b><p>Te reguły mówią, kto atakuje i kto dostaje nagrodę, a mapa nie ma jeszcze graczy.</p><button type="button" class="on-button on-button--primary" data-action="stage" data-stage="players">Otwórz etap Gracze${icon('arrow')}</button></div></article>`;
    detail.onchange = null;
    detail.onclick = (event) => event.target.closest('[data-rr-do="back"]') && select('recipes');
    return;
  }
  const state = stateOf(recipe.id);
  const draw = () => {
    const built = recipe.build(state);
    const missing = recipe.missing(state);
    detail.innerHTML = `<article class="re rr"><header class="re-head"><h3 class="re-title">${recipe.name}</h3><div class="re-head__actions"><button type="button" class="on-button" data-rr-do="back">Inne gotowe reguły</button></div></header>
      <p class="ed-note">${recipe.note}</p><div class="rr-form">${recipe.form(state)}</div>
      <h3 class="on-section">Powstaną takie reguły</h3><ul class="rr-preview">${sentences(built)}</ul>
      <p class="ed-note">Trafią do nowego folderu „${built.folder}”. Do tego formularza nie da się potem wrócić.</p>
      <div class="ru-toolrow rr-create"><button type="button" class="on-button on-button--primary" data-rr-do="create" ${missing.length > 0 ? 'disabled' : ''}>Utwórz reguły</button>${missing.length > 0 ? `<span class="rr-missing">${icon('warning')}Brakuje: ${missing.join(', ')}.</span>` : ''}</div></article>`;
  };
  draw();
  detail.onchange = (event) => {
    const key = event.target.dataset.rr;
    if (key === undefined) return;
    const raw = event.target.value;
    const type = event.target.dataset.type;
    if (type === 'number') state[key] = Math.max(1, Number(raw));
    else if (type === 'time') state[key] = parseTime(raw) ?? state[key];
    else if (key === 'endless') state.endless = raw === 'true';
    else if (key === 'attacker') state.attacker = Number(raw);
    else if (PLACE_KEYS.has(key)) state[key] = raw === '' ? null : raw;
    else state[key] = raw;
    draw();
  };
  detail.onclick = (event) => {
    const action = event.target.closest('[data-rr-do]')?.dataset.rrDo;
    const pick = event.target.closest('[data-rr-pick]')?.dataset.rrPick;
    if (pick) {
      const [key, kind] = pick.split(':');
      // The new place fills this field in the same undo step that creates it.
      pickPlace(kind, (place) => (state[key] = place.id), `${recipe.name}, pole „${event.target.closest('.ed-field').firstElementChild.textContent}”`);
    }
    if (action === 'back') select('recipes');
    if (action === 'new-page') {
      ui.ctx.setStage('texts', { focus: { tab: 'pages', newPage: true } });
      ui.ctx.trail.leave('Nowa strona odprawy', 'rules', () => select('recipes', recipe.id));
    }
    if (action !== 'create' || recipe.missing(state).length > 0) return;
    const built = recipe.build(state);
    edit(`gotowe reguły: ${recipe.name}`, () => {
      const folder = { id: nextId('f'), name: built.folder, open: true };
      project.folders.push(folder);
      for (const group of built.groups ?? []) if (!project.groups.includes(group)) project.groups.push(group);
      const rules = built.rules.map((rule) => ({ ...BASE, id: rule.id ?? nextId('r'), ...rule, folder: folder.id }));
      project.rules.push(...rules);
      ui.selected = { type: 'rule', id: rules[0].id };
      ui.tab = 'rules';
    });
    delete forms[recipe.id];
    const count = built.rules.length;
    toast(`W folderze „${built.folder}” ${count === 1 ? 'powstała 1 reguła. Zmienisz ją jak każdą inną.' : `${plural(count, 'powstała', 'powstały', 'powstało')} ${count} ${plural(count, 'reguła', 'reguły', 'reguł')}. Zmienisz je jak każde inne.`}`);
    document.querySelector('#ru-list [aria-current="true"]')?.scrollIntoView({ block: 'center' });
  };
}
