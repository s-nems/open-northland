// The Check stage: every problem leads to the control that fixes it, and the trail in the status bar
// leads back. Equal findings on several rules fold into one row.

import { STAGES, icon, plural } from './data.js';
import { toast } from './feedback.js';
import { nodeWorld } from './map-view.js';
import { collectProblems, countProblems } from './problems.js';
import { project } from './state.js';

const SECTIONS = [
  { level: 'blocking', title: 'Blokuje grę', note: 'Gra nie wczyta mapy, dopóki tego nie poprawisz. Plik zapisze się jako wersja robocza.' },
  { level: 'warning', title: 'Warto sprawdzić', note: 'Gra wczyta mapę. Jeśli tak ma być, oznacz uwagę jako zamierzoną.' },
  { level: 'todo', title: 'Do zrobienia przed pierwszą grą', note: 'To nie błędy, tylko kolejne kroki nowej mapy.' },
  { level: 'intended', title: 'Zamierzone', note: 'Nie liczą się do uwag. Oznaczenie jest zapisane w mapie.' },
];
const MARKS = { blocking: 'blocking', warning: 'warnings', todo: 'empty', intended: 'started' };
const stageLabel = (id) => STAGES.find((stage) => stage.id === id).label;

export function setupCheck(ctx) {
  const root = document.querySelector('#check-stage');
  let problems = [];
  let currentKey = null;
  const unfolded = new Set();

  const sectionOf = (problem) => (problem.intended ? 'intended' : problem.level);
  // The order on screen, which is also the order F8 and the trail walk.
  const ordered = () => SECTIONS.flatMap((section) => problems.filter((problem) => sectionOf(problem) === section.level));

  // Rows of one section, with equal findings (`same`) folded into one row that carries a count.
  function foldRows(rows) {
    const folds = new Map();
    for (const problem of rows) {
      const key = problem.same ?? problem.key;
      folds.set(key, [...(folds.get(key) ?? []), problem]);
    }
    return [...folds.entries()];
  }

  function render(next) {
    problems = next;
    const total = countProblems(problems);
    const list = ordered();
    const position = list.findIndex((problem) => problem.key === currentKey);
    const buttons = (problem, many) => `<div class="ch-row__actions">
        ${many ? '' : `<button type="button" class="on-button on-button--primary" data-check="go">${problem.action}${icon('arrow')}</button>`}
        ${problem.level === 'warning' ? `<button type="button" class="on-button" data-check="intend" aria-pressed="${problem.intended}" data-tip="${many ? 'Oznacza wszystkie te uwagi naraz. ' : ''}Zostaje na liście przygaszona i nie liczy się do uwag">${problem.intended ? 'Cofnij oznaczenie' : many ? 'Tak ma być (wszystkie)' : 'Tak ma być'}</button>` : ''}</div>`;
    const row = ([same, group]) => {
      const first = group[0];
      const current = group.some((problem) => problem.key === currentKey);
      const mark = `<span class="ed-mark" data-state="${MARKS[sectionOf(first)]}">${first.level === 'blocking' ? '!' : group.length > 1 ? group.length : ''}</span>`;
      if (group.length === 1) return `<li class="ch-row" data-level="${sectionOf(first)}" data-key="${first.key}" ${current ? 'aria-current="true"' : ''}>${mark}<p>${first.text}<small>etap ${stageLabel(first.stage)}</small></p>${buttons(first, false)}</li>`;
      const open = unfolded.has(same) || current;
      return `<li class="ch-row ch-row--fold" data-level="${sectionOf(first)}" data-same="${same}" ${current ? 'aria-current="true"' : ''}>${mark}
        <p>${group.length} ${plural(group.length, 'reguła', 'reguły', 'reguł')} ${first.sameText}<small>etap ${stageLabel(first.stage)} · <button type="button" class="ru-link" data-check="unfold" aria-expanded="${open}">${open ? 'Zwiń listę' : 'Pokaż każdą'}</button></small></p>${buttons(first, true)}
        ${open ? `<ul class="ch-fold">${group.map((problem) => `<li data-key="${problem.key}" ${problem.key === currentKey ? 'aria-current="true"' : ''}><button type="button" class="ru-link" data-check="go">${problem.text.split(':')[0]}</button></li>`).join('')}</ul>` : ''}</li>`;
    };
    const sections = SECTIONS.map((section) => {
      const rows = problems.filter((problem) => sectionOf(problem) === section.level);
      return rows.length === 0 ? '' : `<h3 class="on-section">${section.title} <span class="ch-count">${rows.length}</span></h3><p class="ed-note">${section.note}</p><ul class="ch-list">${foldRows(rows).map(row).join('')}</ul>`;
    }).join('');
    const exportNote =
      total.blocking > 0
        ? `Zapis zawsze działa. Teraz powstanie <b>wersja robocza</b>: edytor ją otworzy, a gra pokaże ją na liście wyszarzoną, z powodem: ${total.blocking} ${plural(total.blocking, 'problem blokuje', 'problemy blokują', 'problemów blokuje')} grę.`
        : total.todo > 0
          ? 'Zapis zawsze działa. Mapa jest jeszcze w budowie, więc powstanie <b>wersja robocza</b>.'
          : 'Plik z mapą do wysłania komuś albo na kopię. Grając w pokoju, nie musisz go wysyłać: pokój sam przekaże mapę graczom.';
    root.innerHTML = `<header class="ed-panel__head"><h2 class="on-window__title on-window__title--compact">Sprawdzenie</h2><p class="on-window__subtitle">Czy gra wczyta mapę i co warto poprawić.</p></header>
      <div class="ch-stepper"><button type="button" class="on-button" data-check="prev" data-tip="Poprzedni problem" data-key="Shift + F8" ${list.length === 0 ? 'disabled' : ''}>Poprzedni</button>
        <span>${list.length === 0 ? 'brak problemów' : position < 0 ? `${list.length} na liście` : `${position + 1} z ${list.length}`}</span>
        <button type="button" class="on-button" data-check="next" data-tip="Następny problem" data-key="F8" ${list.length === 0 ? 'disabled' : ''}>Następny</button></div>
      <div class="ed-panel__body">${sections || '<p class="ch-clear">' + icon('check') + ' Nic do poprawy. Mapa jest gotowa do gry.</p>'}</div>
      <footer class="ed-panel__foot"><p class="ed-note">${exportNote}</p>
        <button type="button" class="on-button on-button--primary ed-wide" data-check="export" data-tip="Plik .zip z całą mapą">${total.blocking + total.todo > 0 ? 'Zapisz do pliku (wersja robocza)' : 'Zapisz do pliku'}</button></footer>`;
  }

  function showPlace(problem) {
    ctx.marks.problem = problem.place ?? null;
    if (problem.place) ctx.view.centreOn(nodeWorld(problem.place.x, problem.place.y));
    ctx.view.invalidate();
  }

  // Opens the stage that fixes the problem, on the control that fixes it. The status bar keeps the
  // place in the list: "Sprawdzenie 9 z 13", previous, next, back to the list.
  function open(problem) {
    currentKey = problem.key;
    ctx.hintDone('check');
    ctx.setStage(problem.stage, { focus: problem.focus ?? null });
    showPlace(problem);
    render(problems);
    const list = ordered();
    const walk = (direction) => {
      problems = collectProblems();
      const fresh = ordered();
      if (fresh.length === 0) return ctx.setStage('check');
      const index = fresh.findIndex((candidate) => candidate.key === currentKey);
      open(fresh[(Math.max(index, 0) + direction + fresh.length) % fresh.length]);
    };
    ctx.trail.leave(`Sprawdzenie ${list.findIndex((candidate) => candidate.key === problem.key) + 1} z ${list.length}`, 'check', () => root.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }), [
      { label: 'Poprzedni', run: () => walk(-1), key: 'Shift + F8', tip: 'Poprzedni problem' },
      { label: 'Następny', run: () => walk(1), key: 'F8', tip: 'Następny problem' },
    ], 'Wróć do listy');
  }

  // Marks the problem in the list and shows its place without leaving the stage.
  function point(problem) {
    currentKey = problem.key;
    showPlace(problem);
    render(problems);
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-check]');
    const row = event.target.closest('[data-key], [data-same]');
    const group = row?.dataset.same ? problems.filter((candidate) => candidate.same === row.dataset.same) : [];
    const problem = row?.dataset.key ? problems.find((candidate) => candidate.key === row.dataset.key) : (group[0] ?? null);
    if (button === null) return void (problem && point(problem));
    const action = button.dataset.check;
    if (action === 'go') open(problem);
    if (action === 'unfold') {
      if (!unfolded.delete(row.dataset.same)) unfolded.add(row.dataset.same);
      render(problems);
    }
    if (action === 'intend') {
      const keys = group.length > 0 ? group.map((candidate) => candidate.key) : [problem.key];
      const on = !project.intended.has(keys[0]);
      for (const key of keys) project.intended[on ? 'add' : 'delete'](key);
      ctx.refresh();
    }
    if (action === 'next') step(1);
    if (action === 'prev') step(-1);
    if (action === 'export') toast(countProblems(problems).blocking > 0 ? `Makieta: zapisano plik „${project.name} (wersja robocza).zip”.` : 'Makieta: zapisano plik z mapą.');
  });

  // F8 outside the Check stage walks the fixes themselves; inside it walks the list.
  function step(direction) {
    problems = collectProblems();
    const list = ordered();
    if (list.length === 0) return toast('Lista problemów jest pusta.');
    const index = list.findIndex((problem) => problem.key === currentKey);
    const next = list[(index + direction + list.length) % list.length];
    if (ctx.stage() !== 'check') return open(next);
    point(next);
    root.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  return { render, step };
}
