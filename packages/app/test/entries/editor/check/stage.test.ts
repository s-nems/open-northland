// @vitest-environment jsdom
import { countProblems, type ProblemRow, type ProblemSection } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import type { ElevationField } from '@open-northland/render';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createCheckStage, type MapProblems } from '../../../../src/entries/editor/check/stage.js';
import { createTrail } from '../../../../src/entries/editor/shell/trail.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const MAP_WIDTH = 10;
/** Every cell lifted alike, so a centred place shows the lift. */
const LIFT = 16;
const LIFTED: ElevationField = { maxLift: LIFT, liftAt: () => LIFT, liftAtNode: () => LIFT };

function row(section: ProblemSection, stage: StageId, cell: number): ProblemRow {
  return {
    section,
    check: 'terrain.unknownMaterial',
    stage,
    message: { key: 'test.row', params: { cell } },
    findings: [
      {
        check: 'terrain.unknownMaterial',
        subject: { subMap: null, thing: { kind: 'cell', cell } },
        message: { key: 'test.row', params: { cell } },
        fix: { key: 'test.fix', params: {} },
      },
    ],
    blocksPlay: section === 'blocks',
  };
}

/** The map's rows as a list the test edits, marks moving a warning to the intended section. */
function problemsOf(initial: ProblemRow[]): MapProblems & { list: ProblemRow[] } {
  return {
    list: initial,
    rows() {
      return [...this.list];
    },
    setIntended(target, intended) {
      this.list = this.list.map((each) =>
        each === target ? { ...each, section: intended ? 'intended' : 'warning' } : each,
      );
    },
  };
}

/** The stage in a shell's place: open stage, trail, toasts, camera centre, wired as the shell wires them. */
async function shellAround(problems: MapProblems | null, opening: StageId) {
  const words = await loadEditorMessages('pol');
  let stage = opening;
  let centre: { x: number; y: number } | null = null;
  const toasts: string[] = [];
  const openStage = (next: StageId): void => {
    stage = next;
    check.refresh();
    trail.stageOpened(next);
    check.stageOpened(next);
  };
  const trail = createTrail(words.shell, (id) => words[id].name, openStage);
  const check = createCheckStage({
    words,
    problems,
    mapWidth: MAP_WIDTH,
    elevation: LIFTED,
    camera: { centreOn: (x, y) => (centre = { x, y }) },
    trail,
    toast: (text) => toasts.push(text),
    stage: () => stage,
    openStage,
    showProblems: () => check.refresh(),
  });
  document.body.append(check.element, trail.element);
  check.refresh();
  const trailButton = (name: string): HTMLButtonElement | undefined =>
    [...trail.element.querySelectorAll('button')].find((node) => node.textContent === name);
  return {
    check,
    toasts,
    stage: () => stage,
    centre: () => centre,
    trailText: () => (trail.element.hidden ? null : trail.element.querySelector('span')?.textContent),
    trailButton,
    position: () => check.element.querySelector('.editor-check__position')?.textContent,
  };
}

beforeAll(() => {
  // jsdom lays nothing out, so it has no scrolling.
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => {}, configurable: true });
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('the Check stage', () => {
  it("opens a row's stage at its place from elsewhere, counts the walk on the trail and leads back", async () => {
    // Cell 23 is column 3 of row 2; cell 13 is column 3 of row 1, an odd row half a cell to the right.
    const shell = await shellAround(
      problemsOf([row('blocks', 'players', 23), row('warning', 'terrain', 13)]),
      'terrain',
    );
    shell.check.step(1);
    expect([shell.stage(), shell.centre(), shell.trailText()]).toEqual([
      'players',
      { x: 204, y: 2 * 38 - LIFT },
      'Sprawdzenie 1 z 2',
    ]);
    shell.trailButton('Następny')?.click();
    expect([shell.stage(), shell.centre(), shell.trailText()]).toEqual([
      'terrain',
      { x: 238, y: 38 - LIFT },
      'Sprawdzenie 2 z 2',
    ]);
    shell.trailButton('Wróć do listy')?.click();
    expect([shell.stage(), shell.trailText(), shell.position()]).toEqual(['check', null, '2 z 2']);
  });

  it('marks the next row inside Check and moves the view there without leaving', async () => {
    const shell = await shellAround(
      problemsOf([row('blocks', 'players', 23), row('warning', 'terrain', 13)]),
      'check',
    );
    shell.check.step(-1);
    expect([shell.stage(), shell.centre(), shell.trailText(), shell.position()]).toEqual([
      'check',
      { x: 238, y: 38 - LIFT },
      null,
      '2 z 2',
    ]);
    expect(shell.check.element.querySelector('[aria-current="true"]')?.getAttribute('data-stage')).toBe(
      'terrain',
    );
  });

  it('reads the list again on every step, so a fixed problem drops out and the numbers follow', async () => {
    const problems = problemsOf([
      row('blocks', 'players', 1),
      row('blocks', 'players', 2),
      row('warning', 'terrain', 3),
    ]);
    const shell = await shellAround(problems, 'terrain');
    shell.check.step(1);
    expect(shell.trailText()).toBe('Sprawdzenie 1 z 3');
    problems.list = problems.list.slice(1);
    // The row that took the fixed one's place: cell 2, column 2 of row 0.
    shell.check.step(1);
    expect([shell.trailText(), shell.centre()]).toEqual(['Sprawdzenie 1 z 2', { x: 136, y: -LIFT }]);
  });

  it('marks a warning intended through the map, which takes it out of the count', async () => {
    const shell = await shellAround(problemsOf([row('warning', 'terrain', 5)]), 'check');
    [...shell.check.element.querySelectorAll('button')]
      .find((node) => node.textContent === 'Tak ma być')
      ?.click();
    const rows = shell.check.rows() ?? [];
    expect([rows.map((each) => each.section), countProblems(rows).warnings]).toEqual([['intended'], 0]);
  });

  it('walks nothing while no check runs or the list is empty, and says why', async () => {
    const idle = await shellAround(null, 'terrain');
    idle.check.step(1);
    const empty = await shellAround(problemsOf([]), 'terrain');
    empty.check.step(-1);
    expect([idle.toasts, empty.toasts, idle.stage(), empty.stage()]).toEqual([
      ['Sprawdzanie mapy jeszcze powstaje, więc nie ma listy do przejścia.'],
      ['Lista problemów jest pusta.'],
      'terrain',
      'terrain',
    ]);
  });
});
