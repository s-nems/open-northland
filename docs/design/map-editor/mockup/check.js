// The Check stage: every problem leads to the place and the stage that fixes it.

import { STAGES, icon, plural } from './data.js';
import { toast } from './feedback.js';
import { nodeWorld } from './map-view.js';
import { collectProblems, countProblems } from './problems.js';
import { project } from './state.js';

const SECTIONS = [
  { level: 'blocking', title: 'Blokuje grę', note: 'Gra nie wczyta mapy, dopóki to zostaje. Zapis do pliku da wersję roboczą.' },
  { level: 'warning', title: 'Warto sprawdzić', note: 'Gra wczyta mapę. Jeśli tak ma być, oznacz uwagę jako zamierzoną.' },
  { level: 'todo', title: 'Do zrobienia przed pierwszą grą', note: 'Nowa mapa: to zwykłe kolejne kroki, nie błędy.' },
  { level: 'intended', title: 'Zamierzone', note: 'Nie liczą się do uwag. Oznaczenie jest zapisane w mapie.' },
];
const stageLabel = (id) => STAGES.find((stage) => stage.id === id).label;

export function setupCheck(ctx) {
  const root = document.querySelector('#check-stage');
  let problems = [];
  let currentKey = null;

  const sectionOf = (problem) => (problem.intended ? 'intended' : problem.level);
  // The order on screen, which is also the order F8 walks.
  const ordered = () => SECTIONS.flatMap((section) => problems.filter((problem) => sectionOf(problem) === section.level));

  function render(next) {
    problems = next;
    const total = countProblems(problems);
    const list = ordered();
    const position = list.findIndex((problem) => problem.key === currentKey);
    const row = (problem) => `<li class="ch-row" data-level="${sectionOf(problem)}" data-key="${problem.key}" ${problem.key === currentKey ? 'aria-current="true"' : ''}>
        <span class="ed-mark" data-state="${{ blocking: 'blocking', warning: 'warnings', todo: 'empty', intended: 'started' }[sectionOf(problem)]}">${problem.level === 'blocking' ? '!' : ''}</span>
        <p>${problem.text}<small>etap ${stageLabel(problem.stage)}${problem.place || problem.ruleId ? '' : ' · bez miejsca na mapie'}</small></p>
        <div class="ch-row__actions">
          <button type="button" class="on-button on-button--primary" data-check="go">${problem.action}${icon('arrow')}</button>
          ${problem.level === 'warning' ? `<button type="button" class="on-button" data-check="intend" aria-pressed="${problem.intended}" data-tip="Zostaje na liście przygaszona i nie liczy się do uwag">${problem.intended ? 'Cofnij „zamierzone”' : 'Tak ma być'}</button>` : ''}
        </div></li>`;
    const sections = SECTIONS.map((section) => {
      const rows = problems.filter((problem) => sectionOf(problem) === section.level);
      return rows.length === 0 ? '' : `<h3 class="on-section">${section.title} <span class="ch-count">${rows.length}</span></h3><p class="ed-note">${section.note}</p><ul class="ch-list">${rows.map(row).join('')}</ul>`;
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

  // Marks the problem and shows its place; with `open` it also opens the stage that fixes it.
  function show(problem, open) {
    currentKey = problem.key;
    if (open && problem.ruleId) ctx.setStage('rules', { focus: { rule: problem.ruleId } });
    else if (open) ctx.setStage(problem.stage, { focus: problem.focus ?? null });
    if (problem.place) {
      ctx.marks.problem = problem.place;
      ctx.view.centreOn(nodeWorld(problem.place.x, problem.place.y));
    } else ctx.marks.problem = null;
    render(problems);
    ctx.view.invalidate();
    if (open) toast(`${problem.text}`, { label: 'Wróć do listy', run: () => ctx.setStage('check') });
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-check]');
    const row = event.target.closest('.ch-row');
    const problem = row === null ? null : problems.find((candidate) => candidate.key === row.dataset.key);
    if (button === null) return void (problem && show(problem, false));
    const action = button.dataset.check;
    if (action === 'go') show(problem, true);
    if (action === 'intend') {
      if (!project.intended.delete(problem.key)) project.intended.add(problem.key);
      ctx.refresh();
    }
    if (action === 'next') step(1);
    if (action === 'prev') step(-1);
    if (action === 'export') toast(countProblems(problems).blocking > 0 ? 'Makieta: zapisano plik „fiord-polnocny (wersja robocza).zip”.' : 'Makieta: zapisano plik z mapą.');
  });

  function step(direction) {
    problems = collectProblems();
    const list = ordered();
    if (list.length === 0) return toast('Lista problemów jest pusta.');
    const index = list.findIndex((problem) => problem.key === currentKey);
    if (ctx.stage() !== 'check') ctx.setStage('check');
    show(list[(index + direction + list.length) % list.length], false);
    root.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  return { render, step };
}
