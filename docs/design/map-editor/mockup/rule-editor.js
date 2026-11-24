// One rule, opened: its switches, its sentence, Warunki and Skutki with typed slots, the mission
// goal text, a note and what else on the map points at it.

import { formatTime, icon, parseTime, plural } from './data.js';
import { openDialog, toast } from './feedback.js';
import { openPicker } from './rule-picker.js';
import { clickSlot } from './rule-slots.js';
import { ENTRY, QUORUMS } from './rules-catalog.js';
import { CHECK_PERIOD, escapeHtml, hasTimeCondition, isSwitchedOnByOthers, lineHtml, lineText, referrers, ruleSummary, ruleWarnings, usesOf } from './rules-model.js';
import { edit, select, ui } from './rules-ui.js';
import { groupOf, nextId, orderOf, placeOf, project } from './state.js';

const DEFAULT_PAUSE_SECONDS = 60;
const LINE_DEFAULTS = { n: 1, time: 600, pick: 0, range: 10, line: 1, marker: 0, level: 1 };
const TIME_ENTRIES = new Set(['G28', 'G45']);
const QUORUM_FROM = 2;
const FLASH_MS = 1600;

const linesOf = (rule, address) => (address[0] === 'c' ? rule.conds : rule.acts);
const lineAt = (rule, address) => linesOf(rule, address)[Number(address.slice(1))];

export function renderRuleEditor(detail, rule) {
  const warnings = ruleWarnings(rule);
  const links = referrers(rule.id);
  const order = orderOf(rule);
  const inFolder = project.rules.filter((other) => other.folder === rule.folder);
  const timed = hasTimeCondition(rule);
  const lines = (list, prefix) => list.map((line, index) => `<li data-address="${prefix}${index}"><span class="re-line">${lineHtml(line, rule, `${prefix}${index}`)}</span>
      ${line.raw === undefined ? `<small class="re-op">${ENTRY[line.e].op}</small>` : `<small class="re-rawnote">${icon('warning')} Gra nie rozumie tej linii. ${prefix === 'c' ? 'Czyta ją jako warunek zawsze spełniony.' : 'Ten skutek nic nie robi.'} Linia zostaje w mapie bez zmian.</small>`}
      <button type="button" class="re-remove" data-remove="${prefix}${index}" aria-label="Usuń tę linię" data-tip="Usuń tę linię">${icon('close')}</button></li>`).join('');
  // One interval per repeating rule: a time condition is the interval; without one the pause is the
  // last line of Warunki.
  const pauseLine = !rule.repeat || timed ? '' : rule.pause === null
    ? `<li class="re-pause" data-address="pause"><span class="re-line"><button type="button" class="ru-option" data-re="pause-add" aria-pressed="false">nie częściej niż co</button></span></li>`
    : `<li class="re-pause" data-address="pause"><span class="re-line">i nie częściej niż co <input class="ed-number" data-re="pause" value="${formatTime(rule.pause)}" aria-label="Nie częściej niż co" data-tip="Minuty i sekundy, na przykład 1:00. Same sekundy też działają"></span>
        <small class="re-op">TimeGone ${rule.pause} · tę linię dopisuje edytor</small><button type="button" class="re-remove" data-re="pause-remove" aria-label="Usuń odstęp" data-tip="Usuń odstęp: reguła wykona się przy każdym sprawdzeniu">${icon('close')}</button></li>`;
  const uses = [...usesOf(rule)].map((token) => token.split(':')).filter(([type]) => type === 'place' || type === 'group');
  const usesHtml = uses.map(([type, id]) => `<button type="button" class="ru-link" data-open="${type}:${id}">${type === 'place' ? (placeOf(id).kind === 'area' ? 'obszar' : 'punkt') : 'grupa'} „${escapeHtml((type === 'place' ? placeOf(id) : groupOf(id)).name)}”</button>`).join(', ');
  const warningHtml = (warning) => warning.parts ? `Uzupełnij: ${warning.parts.map((part) => `<button type="button" class="ru-link" data-fix="${part.focus}">${part.label}</button>`).join(', ')}.` : `<button type="button" class="ru-link re-fix" data-fix="${warning.focus}">${escapeHtml(warning.text)}</button>`;
  const repeatNote = !rule.repeat ? 'Po wykonaniu reguła się wyłącza.' : timed ? 'Po wykonaniu włącza się sama. Odstęp to czas z warunku.' : rule.pause === null ? `Bez odstępu wykona się przy każdym sprawdzeniu, co ${CHECK_PERIOD} s.` : 'Po wykonaniu włącza się sama. Odstęp jest ostatnią linią Warunków.';

  detail.innerHTML = `<article class="re" data-rule="${rule.id}">
    <header class="re-head"><span class="re-order" data-tip="Miejsce w kolejności sprawdzania">#${order}</span>
      <input class="re-name" id="ru-name" value="${escapeHtml(rule.name)}" aria-label="Nazwa reguły" data-tip="Nazwa reguły (w skrypcie: debuginfo)">
      <div class="re-head__actions"><button type="button" class="on-button" data-re="up" aria-label="Przesuń wyżej" data-tip="Przesuń wyżej: reguła będzie sprawdzana wcześniej" ${inFolder[0] === rule ? 'disabled' : ''}>↑</button><button type="button" class="on-button" data-re="down" aria-label="Przesuń niżej" data-tip="Przesuń niżej" ${inFolder.at(-1) === rule ? 'disabled' : ''}>↓</button>
        <button type="button" class="on-button" data-re="duplicate">Powiel</button><button type="button" class="on-button ed-danger" data-re="delete">Usuń</button></div></header>
    <div class="re-state">
      <label class="re-state__item" data-tip="${rule.startsOn ? 'Od początku gry czeka na swoje warunki. W skrypcie: active 1' : `Czeka, aż włączy ją inna reguła${isSwitchedOnByOthers(rule) ? '' : '. Teraz nie robi tego żadna'}. W skrypcie: active 0`}"><span>Włączona na starcie</span><button type="button" class="on-switch" role="switch" data-re="startsOn" aria-checked="${rule.startsOn}" aria-label="Włączona na starcie"></button></label>
      <div class="on-segmented re-state__repeat" role="radiogroup" aria-label="Ile razy" data-tip="${repeatNote}"><button type="button" data-re="once" aria-pressed="${!rule.repeat}">Raz</button><button type="button" data-re="repeat" aria-pressed="${rule.repeat}">Powtarzaj</button></div>
      <label class="re-state__item" data-tip="Reguła zostaje w edytorze, ale w grze jej nie ma. Przydaje się przy próbach"><span>Pomiń w grze</span><button type="button" class="on-switch" role="switch" data-re="skip" aria-checked="${!rule.used}" aria-label="Pomiń w grze"></button></label>
    </div>
    ${rule.startsOn || isSwitchedOnByOthers(rule) ? '' : '<p class="re-statenote">Wyłączona na starcie i żadna reguła jej nie włącza, więc nie zadziała.</p>'}
    <p class="re-sentence">${escapeHtml(ruleSummary(rule))}</p>
    ${warnings.length === 0 ? '' : `<ul class="re-warnings">${warnings.map((warning) => `<li>${icon('warning')}<span>${warningHtml(warning)}</span></li>`).join('')}</ul>`}

    <h3 class="on-section">Warunki</h3>
    ${rule.conds.length === 0 ? `<p class="ed-note">Bez warunków skutki wykonają się ${rule.startsOn && !isSwitchedOnByOthers(rule) ? 'na początku gry' : 'od razu po włączeniu reguły'}.</p>` : rule.conds.length < QUORUM_FROM ? '<p class="re-lead">Gdy:</p>' : `<p class="re-lead">Gdy spełnione są <select class="ed-input" data-re="quorum" aria-label="Ile warunków musi być spełnionych">${QUORUMS.map((quorum) => `<option value="${quorum.id}" ${quorum.id === rule.quorum ? 'selected' : ''} title="${quorum.original}">${quorum.label}</option>`).join('')}</select>:</p>`}
    <ol class="re-lines">${lines(rule.conds, 'c')}${pauseLine}</ol>
    <div class="re-addrow"><button type="button" class="on-button" data-re="add-condition">${icon('plus')}Dodaj warunek</button><span class="ed-note">${repeatNote}</span></div>
    ${rule.repeat ? `<p class="re-op re-hidden">ActivateMission (ta reguła) · tę linię dopisuje edytor</p>` : ''}

    <h3 class="on-section">Skutki</h3>
    <p class="re-lead">${rule.acts.length === 0 ? 'Ta reguła jeszcze nic nie robi.' : 'Gra wykonuje je po kolei:'}</p>
    <ol class="re-lines">${lines(rule.acts, 'a')}</ol>
    <div class="re-addrow"><button type="button" class="on-button" data-re="add-action">${icon('plus')}Dodaj skutek</button></div>

    <h3 class="on-section">Cele misji</h3>
    <div class="ed-row"><span>Pokaż w celach misji<small class="re-sub">Gracz widzi ten tekst w księdze misji, dopóki reguła czeka.</small></span><button type="button" class="on-switch" role="switch" data-re="goal" aria-checked="${rule.goal !== null}" aria-label="Pokaż w celach misji" data-tip="W skrypcie: visible, description"></button></div>
    ${rule.goal === null ? '' : `<label class="re-goal"><span class="ru-tag" data-tip="Język, w którym teraz piszesz. Inne języki są w etapie Teksty i pliki">PL</span><input class="ed-input" data-re="goal-text" value="${escapeHtml(rule.goal)}" aria-label="Tekst celu"></label>`}

    <h3 class="on-section">Notatka</h3>
    <textarea class="ed-input re-note" data-re="note" rows="2" placeholder="Tylko dla ciebie. Gra jej nie pokazuje." aria-label="Notatka">${escapeHtml(rule.note)}</textarea>

    <h3 class="on-section">Powiązania</h3>
    <p class="re-links">${links.length === 0 ? 'Żadna inna reguła nie odwołuje się do tej.' : links.map((link) => `${link.before} <button type="button" class="ru-link" data-open="rule:${link.rule.id}">#${orderOf(link.rule)} „${escapeHtml(link.rule.name)}”</button>`).join('. ') + '.'}</p>
    ${uses.length === 0 ? '' : `<p class="re-links">Używa: ${usesHtml}.</p>`}
  </article>`;

  detail.oninput = null;
  detail.onclick = (event) => {
    const target = event.target.closest('.ru-slot, .ru-option, [data-remove], [data-re], [data-open], [data-fix]');
    if (target === null) return;
    if (target.dataset.fix) return focusField(detail, target.dataset.fix);
    if (target.dataset.open) return select(...target.dataset.open.split(':'));
    if (target.dataset.remove) return removeLine(rule, target.dataset.remove);
    if (target.dataset.line) return clickSlot(target, lineAt(rule, target.dataset.line));
    const action = target.dataset.re;
    if (action === 'add-condition') addLine(rule, 'condition');
    if (action === 'add-action') addLine(rule, 'action');
    if (action === 'startsOn') edit('włączona na starcie', () => (rule.startsOn = !rule.startsOn));
    if (action === 'skip') edit('pomiń w grze', () => (rule.used = !rule.used));
    if (action === 'goal') edit('cel misji', () => (rule.goal = rule.goal === null ? '' : null));
    if (action === 'once' && rule.repeat) edit('raz', () => Object.assign(rule, { repeat: false, pause: null }));
    // A new repeating rule without a time condition gets a pause, so it cannot fire at every check.
    if (action === 'repeat' && !rule.repeat) edit('powtarzaj', () => Object.assign(rule, { repeat: true, pause: timed ? null : DEFAULT_PAUSE_SECONDS }));
    if (action === 'pause-add') edit('odstęp powtarzania', () => (rule.pause = DEFAULT_PAUSE_SECONDS));
    if (action === 'pause-remove') edit('usunięcie odstępu', () => (rule.pause = null));
    if (action === 'duplicate') duplicate(rule);
    if (action === 'delete') confirmDelete(rule, links);
    if (action === 'up' || action === 'down') move(rule, action === 'up' ? -1 : 1);
  };
  detail.onchange = (event) => {
    const action = event.target.dataset.re;
    const value = event.target.value;
    if (event.target.id === 'ru-name') edit('zmiana nazwy reguły', () => (rule.name = value.trim() || 'Bez nazwy'));
    if (action === 'quorum') edit('ile warunków', () => (rule.quorum = value));
    if (action === 'pause') edit('odstęp powtarzania', () => (rule.pause = value.trim() === '' ? null : (parseTime(value) ?? rule.pause)));
    if (action === 'goal-text') edit('tekst celu', () => (rule.goal = value));
    if (action === 'note') edit('notatka', () => (rule.note = value));
  };
  if (ui.focusField !== null) {
    const field = ui.focusField;
    ui.focusField = null;
    focusField(detail, field);
  }
}

// Scrolls to the control a warning or a Check row names and puts the focus on it. `field` is
// "c0:player" (a slot), "a1" (a line), "pause", "acts", "conds" or "goal".
function focusField(detail, field) {
  const [address, slot] = field.split(':');
  const target = slot !== undefined ? detail.querySelector(`[data-line="${address}"][data-slot="${slot}"]`)
    : field === 'acts' ? detail.querySelector('[data-re="add-action"]')
    : field === 'conds' ? detail.querySelector('[data-re="add-condition"]')
    : field === 'goal' ? detail.querySelector('[data-re="goal-text"]') ?? detail.querySelector('[data-re="goal"]')
    : field === 'pause' ? detail.querySelector('[data-re="pause"], [data-re="pause-add"]')
    : detail.querySelector(`[data-address="${address}"] :is(.ru-slot, .re-remove)`);
  if (target === null) return;
  target.scrollIntoView({ block: 'center' });
  target.focus();
  const row = target.closest('li, label, .re-addrow') ?? target;
  row.dataset.flash = 'true';
  setTimeout(() => delete row.dataset.flash, FLASH_MS);
}

// When the word typed is found among the other kind of lines, the picker offers to switch.
function addLine(rule, part, query = '') {
  openPicker(part, (entry) => {
    const takesOverInterval = part === 'condition' && TIME_ENTRIES.has(entry.id) && rule.repeat && rule.pause !== null;
    edit(part === 'condition' ? 'nowy warunek' : 'nowy skutek', () => {
      (part === 'condition' ? rule.conds : rule.acts).push({ e: entry.id, v: Object.fromEntries(entry.required.map((slot) => [slot, LINE_DEFAULTS[slot] ?? null])) });
      if (takesOverInterval) rule.pause = null;
    });
    if (takesOverInterval) toast('Odstęp powtarzania bierze się teraz z warunku czasu, więc osobna linia „nie częściej niż co” zniknęła.');
  }, { query, onOther: (other, typed) => addLine(rule, other, typed) });
}

function removeLine(rule, address) {
  edit('usunięcie linii', () => {
    linesOf(rule, address).splice(Number(address.slice(1)), 1);
    // The interval went with the time condition; the pause takes its place.
    if (rule.repeat && rule.pause === null && !hasTimeCondition(rule) && address[0] === 'c') rule.pause = DEFAULT_PAUSE_SECONDS;
  });
}

function duplicate(rule) {
  edit('powielenie reguły', () => {
    const copy = { ...structuredClone(rule), id: nextId('r'), name: `${rule.name} (kopia)` };
    project.rules.splice(project.rules.indexOf(rule) + 1, 0, copy);
    ui.selected = { type: 'rule', id: copy.id };
  });
}

function move(rule, direction) {
  edit('zmiana kolejności', () => {
    const index = project.rules.indexOf(rule);
    project.rules.splice(index, 1);
    project.rules.splice(index + direction, 0, rule);
  });
}

// Deleting shows who points at the rule, and lets the author decide what happens to those lines.
function confirmDelete(rule, links) {
  const remove = (alsoLines) => edit('usunięcie reguły', () => {
    for (const other of project.rules) {
      for (const list of [other.conds, other.acts]) {
        for (let index = list.length - 1; index >= 0; index--) {
          if (list[index].v?.rule !== rule.id || other === rule) continue;
          if (alsoLines) list.splice(index, 1);
          else list[index].v.rule = null;
        }
      }
    }
    project.rules.splice(project.rules.indexOf(rule), 1);
    ui.selected = null;
  });
  if (links.length === 0) return remove(false);
  openDialog({
    title: `Usunąć regułę „${rule.name}”?`,
    subtitle: `Odwołuje się do niej ${links.length} ${plural(links.length, 'linia innej reguły', 'linie innych reguł', 'linii innych reguł')}.`,
    body: `<ul class="re-consequences">${links.map((link) => `<li><b>#${orderOf(link.rule)} „${escapeHtml(link.rule.name)}”</b>: ${escapeHtml(lineText(link.line, link.rule))}</li>`).join('')}</ul>
      <p class="ed-note">Możesz usunąć też te linie, albo je zostawić: wtedy zostaną w nich puste pola, a Sprawdzenie pokaże każde z nich. Cofnij (Ctrl + Z) przywraca wszystko.</p>`,
    actions: [{ label: 'Anuluj' }, { label: 'Usuń regułę, linie zostaw', run: () => remove(false) }, { label: 'Usuń regułę i te linie', danger: true, primary: true, run: () => remove(true) }],
  });
}
