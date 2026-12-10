// @vitest-environment jsdom
import {
  countProblems,
  type FixPlace,
  type ProblemRow,
  type ProblemSection,
  type ProblemSubject,
} from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import type { ElevationField } from '@open-northland/render/data';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { MapProblems } from '../../../src/editor/check/problems.js';
import { rowSentence } from '../../../src/editor/check/sentence.js';
import { createCheckStage } from '../../../src/editor/check/stage.js';
import { createTrail } from '../../../src/editor/shell/status/trail.js';
import { editorWordsWithFold } from '../support/editor-words.js';

const MAP_WIDTH = 10;
/** Every cell lifted alike, so a centred place shows the lift. */
const LIFT = 16;
const LIFTED: ElevationField = { maxLift: LIFT, liftAt: () => LIFT, liftAtNode: () => LIFT };

const cell = (at: number): ProblemSubject => ({ subMap: null, thing: { kind: 'cell', cell: at } });
const seat = (at: number): ProblemSubject => ({ subMap: null, thing: { kind: 'seat', seat: at } });

function row(
  section: ProblemSection,
  stage: StageId,
  name: string,
  subjects: readonly ProblemSubject[] = [cell(0)],
): ProblemRow {
  const message = { key: `test.${name}`, params: {} };
  return {
    section,
    check: 'terrain.unknownMaterial',
    stage,
    message,
    findings: subjects.map((subject, at) => ({
      check: 'terrain.unknownMaterial',
      subject,
      message,
      fix: { label: { key: `test.fix-${name}-${at}`, params: {} }, to: toward(stage) },
    })),
    blocksPlay: section === 'blocks',
  };
}

/** A fix that lands on `stage`. */
function toward(stage: StageId): FixPlace {
  switch (stage) {
    case 'terrain':
    case 'objects':
      return { kind: 'map', stage };
    case 'rules':
      return { kind: 'ending' };
    case 'texts':
      return { kind: 'description' };
    case 'players':
    case 'check':
      return { kind: 'players' };
  }
}

/** The map's rows as a list the test edits, marks moving a warning to the intended section. */
type TestProblems = Pick<MapProblems, 'rows' | 'blocking' | 'setIntended' | 'health'> & {
  list: ProblemRow[];
};

function problemsOf(initial: ProblemRow[]): TestProblems {
  return {
    list: initial,
    rows() {
      return [...this.list];
    },
    async blocking() {
      return this.list.filter((row) => row.blocksPlay);
    },
    health: () => ({ omitted: 0, failed: false }),
    setIntended(target, intended) {
      this.list = this.list.map((each) =>
        each === target ? { ...each, section: intended ? 'intended' : 'warning' } : each,
      );
      return true;
    },
  };
}

/** The stage where the shell puts it: an open stage whose change reads the rows again, the trail, toasts
 *  and the camera's centre; a fix opened hands the keyboard to `field` when given. The shell's keys
 *  reach `step`, which `keys.test.ts` covers. */
async function shellAround(problems: TestProblems, opening: StageId, field?: HTMLElement) {
  const words = await editorWordsWithFold();
  let stage = opening;
  let centre: { x: number; y: number } | null = null;
  const toasts: string[] = [];
  const cleared: Element[] = [];
  const shown: ProblemSubject[] = [];
  const openStage = (next: StageId): void => {
    stage = next;
    if (next !== 'check') check.shown(false);
    check.refresh();
    if (next === 'check') check.shown(true);
    trail.stageOpened(next);
  };
  const trail = createTrail(
    words.shell,
    (id) => words[id].name,
    openStage,
    () => undefined,
  );
  const check = createCheckStage({
    words,
    problems,
    sentence: (shownRow) =>
      rowSentence(words, shownRow, { number: (at) => at, name: () => undefined, editor: false }),
    shown: null,
    cells: { width: MAP_WIDTH, height: MAP_WIDTH, liftAt: () => LIFT },
    elevation: LIFTED,
    camera: { centreOn: (x, y) => (centre = { x, y }) },
    ring: () => {},
    trail,
    toast: (text) => toasts.push(text),
    clearOfToast: (target) => cleared.push(target),
    stage: () => stage,
    openStage,
    show: (finding) => {
      shown.push(finding.subject);
      field?.focus();
    },
    showProblems: () => check.refresh(),
  });
  document.body.append(check.element, trail.element, ...(field === undefined ? [] : [field]));
  check.refresh();
  check.shown(opening === 'check');
  const buttonIn = (root: Element, name: string): HTMLButtonElement | undefined =>
    [...root.querySelectorAll('button')].find((node) => node.textContent === name);
  return {
    check,
    toasts,
    cleared,
    shown,
    problems,
    stage: () => stage,
    centre: () => centre,
    trailText: () => (trail.element.hidden ? null : trail.element.querySelector('span')?.textContent),
    trailLabel: () => trail.element.querySelector('span'),
    trailButton: (name: string) => buttonIn(trail.element, name),
    listButton: (name: string) => buttonIn(check.element, name),
    current: () => check.element.querySelector('[aria-current="true"] .editor-check__text span')?.textContent,
    position: () => check.element.querySelector('.editor-check__position')?.textContent,
  };
}

beforeAll(() => {
  // jsdom lays nothing out, so it has no scrolling.
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('the Check stage', () => {
  it("opens a row's stage at its place from elsewhere, names it, counts the walk and leads back to it", async () => {
    // Cell 23 is column 3 of row 2; the seat has no place on the map.
    const shell = await shellAround(
      problemsOf([
        row('blocks', 'players', 'noStart', [cell(23)]),
        row('warning', 'players', 'noIron', [seat(2)]),
      ]),
      'terrain',
    );
    shell.check.step(1);
    expect([shell.stage(), shell.centre(), shell.trailText()]).toEqual([
      'players',
      { x: 204, y: 2 * 38 - LIFT },
      'Sprawdzenie 1 z 2',
    ]);
    expect([shell.trailLabel()?.dataset.tip, shell.trailLabel()?.getAttribute('aria-label')]).toEqual([
      'test.noStart',
      'Sprawdzenie 1 z 2: test.noStart',
    ]);
    // Taken from the keyboard, the step keeps it: the next Enter steps on.
    const next = shell.trailButton('Następny');
    next?.focus();
    next?.click();
    expect([shell.trailText(), document.activeElement === next]).toEqual(['Sprawdzenie 2 z 2', true]);
    expect(shell.toasts).toEqual(['1 z 2: test.noStart', '2 z 2: test.noIron (bez miejsca na mapie)']);
    // The stage that opened shows what each finding is about.
    expect(shell.shown.map((subject) => subject.thing)).toEqual([
      { kind: 'cell', cell: 23 },
      { kind: 'seat', seat: 2 },
    ]);
    shell.trailButton('Wróć do listy')?.click();
    expect([shell.stage(), shell.trailText(), document.activeElement?.textContent]).toEqual([
      'check',
      null,
      'test.fix-noIron-0',
    ]);
  });

  it("hands the keyboard to the trail's label when a row's fix leaves the list", async () => {
    const shell = await shellAround(problemsOf([row('blocks', 'players', 'noStart')]), 'check');
    const fix = shell.listButton('test.fix-noStart-0');
    fix?.focus();
    fix?.click();
    expect([shell.stage(), document.activeElement === shell.trailLabel(), shell.toasts]).toEqual([
      'players',
      true,
      [],
    ]);
  });

  it('leaves the keyboard on the field a fix opened, as „Następny” does', async () => {
    const field = document.createElement('input');
    const shell = await shellAround(problemsOf([row('blocks', 'players', 'noStart')]), 'check', field);
    const fix = shell.listButton('test.fix-noStart-0');
    fix?.focus();
    fix?.click();
    expect([shell.stage(), document.activeElement === field, shell.cleared]).toEqual([
      'players',
      true,
      [field],
    ]);
  });

  it('marks the next row inside Check and moves the view there without leaving', async () => {
    const shell = await shellAround(
      problemsOf([
        row('blocks', 'players', 'noStart', [cell(23)]),
        row('warning', 'terrain', 'steep', [cell(13)]),
      ]),
      'check',
    );
    shell.check.step(-1);
    // Cell 13 is column 3 of row 1, an odd row half a cell to the right.
    expect([shell.stage(), shell.centre(), shell.trailText(), shell.position(), shell.current()]).toEqual([
      'check',
      { x: 238, y: 38 - LIFT },
      null,
      '2 z 2',
      'test.steep',
    ]);
  });

  it('keeps its place as rows before it are fixed elsewhere, so a fix steps on to the next row', async () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const problems = problemsOf(names.map((name, at) => row('warning', 'terrain', name, [cell(at)])));
    const shell = await shellAround(problems, 'check');
    for (let step = 0; step < 5; step++) shell.check.step(1);
    expect(shell.current()).toBe('test.E');
    const without = (gone: readonly string[]) =>
      problems.list.filter((each) => !gone.includes(each.message.key.slice('test.'.length)));
    problems.list = without(['A', 'B']);
    shell.check.refresh();
    problems.list = without(['E']);
    shell.check.step(1);
    expect([shell.current(), shell.position()]).toEqual(['test.F', '3 z 4']);
  });

  it('walks past intended rows, and with only them left says there is nothing to fix', async () => {
    const problems = problemsOf([
      row('warning', 'terrain', 'steep'),
      row('intended', 'objects', 'lonelyTree'),
    ]);
    const shell = await shellAround(problems, 'terrain');
    shell.check.step(1);
    shell.check.step(1);
    expect([shell.trailText(), shell.toasts.length]).toEqual(['Sprawdzenie 1 z 1', 2]);
    problems.list = problems.list.slice(1);
    shell.check.step(1);
    expect(shell.toasts.at(-1)).toBe('Nie ma nic do poprawy.');
  });

  it('walks a folded row finding by finding, and a link to one of them sets the count', async () => {
    const lava = {
      ...row('warning', 'terrain', 'lava', [cell(1), cell(2), cell(3)]),
      message: { key: 'test.lava', params: {} },
    };
    const shell = await shellAround(problemsOf([lava, row('warning', 'objects', 'fishOnLand')]), 'terrain');
    shell.check.step(1);
    shell.check.step(1);
    expect([shell.trailText(), shell.toasts.at(-1)]).toEqual([
      'Sprawdzenie 1 z 2 · pole 2 z 3',
      '1 z 2: 3 pola z lawą.',
    ]);
    shell.trailButton('Wróć do listy')?.click();
    shell.listButton('test.fix-lava-2')?.click();
    expect(shell.trailText()).toBe('Sprawdzenie 1 z 2 · pole 3 z 3');
    shell.check.step(1);
    expect(shell.trailText()).toBe('Sprawdzenie 2 z 2');
  });

  it('keeps the trail in step with a fix made without F4', async () => {
    const problems = problemsOf(['A', 'B', 'C'].map((name) => row('warning', 'terrain', name)));
    const shell = await shellAround(problems, 'terrain');
    shell.check.step(1);
    shell.check.step(1);
    expect(shell.trailText()).toBe('Sprawdzenie 2 z 3');
    problems.list = problems.list.filter((each) => each.message.key !== 'test.A');
    shell.check.refresh();
    expect(shell.trailText()).toBe('Sprawdzenie 1 z 2');
    problems.list = problems.list.filter((each) => each.message.key !== 'test.B');
    shell.check.refresh();
    expect(shell.trailText()).toBe('Sprawdzenie: poprawione, 1 na liście');
  });

  it('marks a warning intended through the map, which takes it out of the count', async () => {
    const shell = await shellAround(problemsOf([row('warning', 'terrain', 'steep')]), 'check');
    shell.listButton('Tak ma być')?.click();
    const rows = shell.check.rows() ?? [];
    expect([rows.map((each) => each.section), countProblems(rows).warnings]).toEqual([['intended'], 0]);
  });

  it("says when the game's stages did not run, and how many findings they left out", async () => {
    const problems = problemsOf([]);
    const shell = await shellAround({ ...problems, health: () => ({ omitted: 3, failed: true }) }, 'check');
    expect(
      [...shell.check.element.querySelectorAll('.editor-check__health')].map((note) => note.textContent),
    ).toEqual([
      'Sprawdzenie, czy gra wczyta mapę, nie ruszyło. Lista pokazuje to, co edytor sprawdził sam; spróbuje znowu po następnej zmianie.',
      'Gra wymieniła tylko część uwag (pominęła co najmniej 3). Popraw te z listy, a pokażą się kolejne.',
    ]);
  });

  it('draws its list while closed only when it opens, with the rows read last', async () => {
    const shell = await shellAround(problemsOf([row('blocks', 'players', 'noStart')]), 'terrain');
    expect(shell.listButton('test.fix-noStart-0')).toBeUndefined();
    shell.problems.list = [row('warning', 'players', 'noIron')];
    shell.check.refresh();
    expect(shell.listButton('test.fix-noIron-0')).toBeUndefined();
    shell.check.shown(true);
    expect([shell.listButton('test.fix-noStart-0'), shell.listButton('test.fix-noIron-0')]).toEqual([
      undefined,
      expect.any(HTMLButtonElement),
    ]);
  });

  it('walks nothing with nothing to fix, and says so', async () => {
    const idle = await shellAround(problemsOf([]), 'terrain');
    idle.check.step(1);
    expect([idle.toasts, idle.stage()]).toEqual([['Nie ma nic do poprawy.'], 'terrain']);
  });
});
