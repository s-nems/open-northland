// "Plan komputera (dla wprawnych)": the per-player table the map's own AI runs, in the sentence
// form of the Rules stage and with the same slots and picker (../RULES.md section 6).

import { icon, playerLabel, playerText, plural } from './data.js';
import { AI_CATEGORIES, AI_CONDITIONS, AI_LINE_DEFAULTS, AI_MODULES, AI_TASKS, ALWAYS, NEVER, SLOW_CONDITIONS, SLOW_PERIOD_SECONDS, STANCES, WEIGHTED_TASKS } from './players-data.js';
import { openPicker } from './rule-picker.js';
import { clickSlot, registerSlotKind } from './rule-slots.js';
import { ENTRY } from './rules-catalog.js';
import { escapeHtml, lineHtml } from './rules-model.js';
import { change, nextId, playerOf, project } from './state.js';

const SIGNAL_ENTRY = 'R18';
const MAX_UNITS = 999;
const PERCENT = 100;
const COMPUTER_CONTROLS = new Set(['Komputer', 'AI mapy']);
const PICKER_WORDS = {
  condition: { title: 'Dodaj warunek komputera', add: 'Dodaj warunek', line: 'AI_Condition', sample: 'czas, żołnierze, sygnał, OnTime' },
  task: { title: 'Dodaj zadanie komputera', add: 'Dodaj zadanie', line: 'AI_MainTask', sample: 'broń, atakuj, Defend' },
};

// The plan on screen; the slot lists below read it.
let shown = null;
registerSlotKind('aicond', { title: 'Warunek komputera', options: () => [{ value: ALWAYS, label: ALWAYS, note: 'spełniony przez całą grę' }, { value: NEVER, label: NEVER, note: 'wyłącza zadanie bez usuwania' }, ...(shown?.plan.conds ?? []).map((cond) => ({ value: cond.name, label: cond.name, note: 'nazwany warunek tego gracza' }))] });
registerSlotKind('stance', { title: 'Postawa żołnierzy', options: () => STANCES.map((stance) => ({ value: stance, label: stance })) });
registerSlotKind('min', { title: 'Najmniej żołnierzy', number: true });
registerSlotKind('max', { title: 'Najwięcej żołnierzy', number: true });
registerSlotKind('weight', { title: 'Waga zadania', number: true });

const paneLabel = () => (document.querySelector('#app').dataset.pane === 'open' ? 'Schowaj mapę' : 'Pokaż mapę');
const usesOf = (plan, name) => plan.tasks.filter((task) => task.v?.aicond === name).length + plan.conds.filter((cond) => Object.entries(cond.line.v).some(([slot, value]) => slot.startsWith('aicond') && value === name)).length;

function shareOf(plan, task) {
  const total = plan.tasks.filter((other) => WEIGHTED_TASKS.has(other.e)).reduce((sum, other) => sum + (Number(other.v.weight) || 0), 0);
  return total === 0 ? 0 : Math.round(((Number(task.v.weight) || 0) / total) * PERCENT);
}

function formHtml(player) {
  const { plan } = player;
  const areas = project.places.filter((place) => place.kind === 'area');
  const toggle = (key, label, sub, tip) => `<div class="ed-row"><span>${label}<small class="re-sub">${sub}</small></span><button type="button" class="on-switch" role="switch" data-plan-switch="${key}" data-fid="plan-${key}" aria-checked="${plan[key]}" aria-label="${label}" data-tip="W skrypcie: ${tip}"></button></div>`;
  const number = (key, label, tip) => `<label class="ed-row"><span>${label}</span><input class="ed-number" type="number" min="0" max="${MAX_UNITS}" value="${plan[key]}" data-plan-number="${key}" data-fid="plan-${key}" data-tip="W skrypcie: ${tip}"></label>`;
  const signals = project.rules.filter((rule) => rule.acts.some((line) => line.e === SIGNAL_ENTRY && line.v.player === player.n)).length;
  return `<section class="pl-plan__form"><h3 class="on-section">Przełączniki gracza</h3>
    ${toggle('mapAiOff', 'Wyłącz plan i komputer', 'Gracz stoi w miejscu: nic nie buduje i nie wykonuje zadań.', 'AI_Disable')}
    ${toggle('computerOff', 'Wyłącz komputer', 'Zostają tylko zadania z tego planu. Osady nikt nie rozwija.', 'HAI_Disable')}
    <h4 class="ed-label">Co komputer robi sam</h4>
    <div class="ed-chips">${AI_MODULES.map((module) => `<button type="button" class="on-button" data-plan-module="${module}" data-fid="module-${module}" aria-pressed="${!plan.modulesOff.includes(module)}" ${plan.computerOff || plan.mapAiOff ? 'disabled' : ''}>${module}</button>`).join('')}</div>
    <p class="ed-note">${plan.computerOff || plan.mapAiOff ? 'Komputer jest wyłączony, więc te części też.' : 'Odznacz część, którą mają zastąpić reguły albo zadania planu.'}</p>
    ${number('unitLimit', 'Do ilu ludzi dąży', 'AI_UnitLimit')}
    ${number('maxUnits', 'Najwyżej ludzi (0: bez limitu)', 'AI_MaxUnitLimit')}
    <label class="ed-field"><span>Gdzie stoją wolni żołnierze</span><select class="ed-input" data-plan-area data-fid="plan-area" data-tip="W skrypcie: AI_SoldiersDefaultPosition"><option value="">w środku osady</option>${areas.map((area) => `<option value="${area.id}" ${area.id === plan.soldiersArea ? 'selected' : ''}>obszar „${escapeHtml(area.name)}”</option>`).join('')}</select></label>
    <h4 class="ed-label">Sygnały z reguł</h4>
    <p class="ed-note">Reguła nadaje sygnał skutkiem „nadaj sygnał … dla komputera gracza”, a warunek „reguły nadały sygnał” go odbiera. To jedna lista sygnałów. Reguły, które nadają sygnał temu graczowi: <b>${signals}</b>.</p></section>`;
}

function linesHtml(player) {
  const { plan } = player;
  const remove = (address, what) => `<button type="button" class="re-remove" data-plan-remove="${address}" data-fid="remove-${address}" aria-label="Usuń ${what}" data-tip="Usuń ${what}">${icon('close')}</button>`;
  const conds = plan.conds.map((cond, index) => {
    const used = usesOf(plan, cond.name);
    return `<li><span class="re-line"><input class="pl-condname" data-plan-name="${index}" data-fid="condname-${index}" value="${escapeHtml(cond.name)}" aria-label="Nazwa warunku">: ${lineHtml(cond.line, null, `k${index}`)}</span>
      <small class="pl-lineinfo">${used === 0 ? 'nie używa go żadne zadanie' : `${plural(used, 'używa go', 'używają go', 'używa go')} ${used} ${plural(used, 'linia', 'linie', 'linii')} planu`}${SLOW_CONDITIONS.has(cond.line.e) ? ` · gra sprawdza ten warunek co ${SLOW_PERIOD_SECONDS} s, zasięg bez brzegu` : ''}</small>
      <small class="re-op">AI_Condition ${ENTRY[cond.line.e].op}</small>${remove(`k${index}`, 'ten warunek')}</li>`;
  }).join('');
  const tasks = plan.tasks.map((task, index) => {
    if (task.raw !== undefined) return `<li><span class="re-line"><code class="ru-raw">${escapeHtml(task.raw)}</code></span><small class="re-rawnote">${icon('warning')} Edytor nie rozumie tej linii. Zostaje w mapie bez zmian.</small>${remove(`t${index}`, 'tę linię')}</li>`;
    const share = WEIGHTED_TASKS.has(task.e) ? `<small class="pl-lineinfo">udział: ${shareOf(plan, task)}% wolnych żołnierzy, gdy wszystkie zadania są czynne</small>` : '';
    return `<li><span class="re-line">${lineHtml(task, null, `t${index}`)}</span>${share}<small class="re-op">AI_MainTask ${ENTRY[task.e].op}</small>${remove(`t${index}`, 'to zadanie')}</li>`;
  }).join('');
  return `<section class="pl-plan__lines"><h3 class="on-section">Nazwane warunki</h3>
    <p class="ed-note">Warunek ma nazwę, po której wybierają go zadania. „${ALWAYS}” i „${NEVER}” są zawsze na liście.</p>
    <ol class="re-lines">${conds}</ol>${plan.conds.length === 0 ? '<p class="ed-note">Jeszcze żadnego.</p>' : ''}
    <button type="button" class="on-button" data-plan-add="condition" data-fid="plan-add-condition">${icon('plus')}Dodaj warunek</button>
    <h3 class="on-section">Zadania</h3>
    <p class="ed-note">„dopóki” trwa tak długo, jak warunek jest spełniony; „gdy” wykonuje się raz. Zadania dzielą wolnych żołnierzy według wagi.</p>
    <ol class="re-lines">${tasks}</ol>${plan.tasks.length === 0 ? '<p class="ed-note">Gracz bez zadań broni środka swojej osady.</p>' : ''}
    <button type="button" class="on-button" data-plan-add="task" data-fid="plan-add-task">${icon('plus')}Dodaj zadanie</button></section>`;
}

export function renderPlan(ui) {
  const player = playerOf(ui.planPlayer);
  shown = player;
  const computers = project.players.filter((other) => COMPUTER_CONTROLS.has(other.control));
  return `<div class="pl-wide" data-plan="${player.n}" data-originals="${ui.planOriginals === true}"><header class="ed-panel__head ed-panel__head--wide">
      <div><h2 class="on-window__title on-window__title--compact">Plan komputera: ${escapeHtml(playerText(player))}</h2><p class="on-window__subtitle">Dla wprawnych. Bez planu gra poprowadzi tego gracza sama.</p></div>
      <div class="ed-inline"><label class="ed-inline" data-tip="Pod każdym zdaniem pokazuje nazwę ze skryptu"><span>Oryginalne nazwy</span><button type="button" class="on-switch" role="switch" data-plan-originals data-fid="plan-originals" aria-checked="${ui.planOriginals === true}" aria-label="Oryginalne nazwy"></button></label>
        <select class="ed-input" data-plan-player data-fid="plan-player" aria-label="Gracz, którego plan widać">${computers.map((other) => `<option value="${other.n}" ${other === player ? 'selected' : ''}>gracz ${escapeHtml(playerLabel(other))}</option>`).join('')}</select>
        <button type="button" class="on-button" data-action="pane" data-key="M">${icon('map')}<span data-pane-label>${paneLabel()}</span></button>
        <button type="button" class="on-button on-button--primary" data-do="back" data-fid="plan-back">${icon('back')}Wróć do listy graczy</button></div></header>
    <div class="pl-wide__body pl-plan">${formHtml(player)}${linesHtml(player)}</div></div>`;
}

function lineAt(plan, address) {
  const index = Number(address.slice(1));
  return address[0] === 'k' ? plan.conds[index].line : plan.tasks[index];
}

function rename(plan, cond, name) {
  const old = cond.name;
  cond.name = name;
  for (const line of [...plan.tasks, ...plan.conds.map((other) => other.line)]) for (const slot of Object.keys(line.v ?? {})) if (slot.startsWith('aicond') && line.v[slot] === old) line.v[slot] = name;
}

function addLine(player, part) {
  const tasks = part === 'task';
  openPicker(tasks ? 'action' : 'condition', (entry) => {
    const line = { e: entry.id, v: Object.fromEntries(entry.required.map((slot) => [slot, slot === 'aicond' && tasks ? ALWAYS : (AI_LINE_DEFAULTS[slot.replace(/\d+$/, '')] ?? null)])) };
    change(tasks ? 'nowe zadanie komputera' : 'nowy warunek komputera', () => {
      if (tasks) player.plan.tasks.push(line);
      else player.plan.conds.push({ id: nextId('k'), name: `Warunek ${player.plan.conds.length + 1}`, line });
    }, 'players');
  }, { entries: tasks ? AI_TASKS : AI_CONDITIONS, categories: AI_CATEGORIES, words: PICKER_WORDS[part] });
}

// Returns true when the event belonged to the plan view.
export function handlePlan(event, ui) {
  const view = event.target.closest('[data-plan]');
  if (view === null) return false;
  const player = playerOf(Number(view.dataset.plan));
  const { plan } = player;
  const target = event.target;
  const edit = (label, apply) => change(`plan komputera gracza ${player.n}: ${label}`, apply, 'players');
  if (event.type === 'change') {
    if (target.dataset.planPlayer !== undefined) return void ((ui.planPlayer = Number(target.value)), ui.render()), true;
    if (target.dataset.planNumber) edit('liczba ludzi', () => (plan[target.dataset.planNumber] = Math.max(0, Math.min(MAX_UNITS, Number(target.value) || 0))));
    if (target.dataset.planArea !== undefined) edit('miejsce wolnych żołnierzy', () => (plan.soldiersArea = target.value || null));
    if (target.dataset.planName !== undefined) edit('nazwa warunku', () => rename(plan, plan.conds[Number(target.dataset.planName)], target.value.trim() || plan.conds[Number(target.dataset.planName)].name));
    return true;
  }
  if (target.closest('[data-do="back"], [data-action]')) return false;
  const slot = target.closest('.ru-slot, .ru-option');
  if (slot?.dataset.line) return clickSlot(slot, lineAt(plan, slot.dataset.line)), true;
  const toggle = target.closest('[data-plan-switch]')?.dataset.planSwitch;
  if (toggle) return edit('przełącznik', () => (plan[toggle] = !plan[toggle])), true;
  const module = target.closest('[data-plan-module]')?.dataset.planModule;
  if (module) return edit(`część „${module}”`, () => (plan.modulesOff = plan.modulesOff.includes(module) ? plan.modulesOff.filter((other) => other !== module) : [...plan.modulesOff, module])), true;
  const add = target.closest('[data-plan-add]')?.dataset.planAdd;
  if (add) return addLine(player, add), true;
  const remove = target.closest('[data-plan-remove]')?.dataset.planRemove;
  if (remove) {
    const index = Number(remove.slice(1));
    if (remove[0] === 't') return edit('usunięcie zadania', () => plan.tasks.splice(index, 1)), true;
    return edit('usunięcie warunku', () => {
      const [gone] = plan.conds.splice(index, 1);
      // Lines that named it keep an empty slot, which the plan shows as a field to fill.
      for (const line of [...plan.tasks, ...plan.conds.map((other) => other.line)]) for (const key of Object.keys(line.v ?? {})) if (key.startsWith('aicond') && line.v[key] === gone.name) line.v[key] = null;
    }), true;
  }
  if (target.closest('[data-plan-originals]')) return void ((ui.planOriginals = ui.planOriginals !== true), ui.render()), true;
  return true;
}
