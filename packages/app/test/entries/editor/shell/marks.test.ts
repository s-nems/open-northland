import type { ProblemRow } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { problemSummary, stageMark } from '../../../../src/entries/editor/shell/marks.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

function row(section: ProblemRow['section'], stage: StageId): ProblemRow {
  return {
    section,
    check: 'playable.noPersonSeat',
    stage,
    message: { key: 'check.row', params: {} },
    findings: [],
    blocksPlay: section === 'blocks',
  };
}

describe('stageMark', () => {
  it("shows a stage's own rows that block play, else its warnings, else whether it was begun", () => {
    const rows = [
      row('blocks', 'players'),
      row('warning', 'players'),
      row('warning', 'rules'),
      row('todo', 'texts'),
    ];
    expect(stageMark('players', rows, true)).toEqual({ state: 'blocking', count: 1 });
    expect(stageMark('rules', rows, true)).toEqual({ state: 'warnings', count: 1 });
    expect(stageMark('texts', rows, true)).toEqual({ state: 'started', count: 0 });
    expect(stageMark('terrain', rows, false)).toEqual({ state: 'empty', count: 0 });
    expect(stageMark('objects', [row('intended', 'objects')], true)).toEqual({ state: 'started', count: 0 });
  });

  it('marks no stage but Check while no check runs: the begun stages keep their tick', () => {
    expect(stageMark('check', null, true)).toEqual({ state: 'notBuilt', count: 0 });
    expect(stageMark('terrain', null, true)).toEqual({ state: 'started', count: 0 });
    expect(stageMark('rules', null, false)).toEqual({ state: 'empty', count: 0 });
  });

  it('marks a stage that holds a reason the game refuses the map for, never with a tick', () => {
    expect(stageMark('players', null, true, 2)).toEqual({ state: 'blocking', count: 2 });
    expect(stageMark('check', null, true, 3)).toEqual({ state: 'blocking', count: 3 });
  });

  it('marks Check for the whole map, with a tick only once no step is left to do', () => {
    expect(stageMark('check', [row('warning', 'rules'), row('warning', 'terrain')], false)).toEqual({
      state: 'warnings',
      count: 2,
    });
    expect(stageMark('check', [row('todo', 'players')], true)).toEqual({ state: 'empty', count: 0 });
    expect(stageMark('check', [], false)).toEqual({ state: 'started', count: 0 });
  });
});

describe('problemSummary', () => {
  it('names what blocks play and the notes, else the steps left, else that the map is ready', async () => {
    const words = (await loadEditorMessages('pol')).shell.problems;
    const many = (section: ProblemRow['section'], count: number): ProblemRow[] =>
      Array.from({ length: count }, () => row(section, 'rules'));
    expect(
      problemSummary([...many('blocks', 1), ...many('warning', 12), ...many('todo', 3)], words, 'pl'),
    ).toEqual({
      state: 'blocking',
      text: '1 problem blokuje grę, 12 uwag',
    });
    expect(problemSummary([...many('warning', 2), ...many('todo', 3)], words, 'pl')).toEqual({
      state: 'warnings',
      text: '2 uwagi',
    });
    expect(problemSummary(many('todo', 2), words, 'pl')).toEqual({
      state: 'empty',
      text: 'mapa w budowie: 2 kroki do zrobienia',
    });
    expect(problemSummary([], words, 'pl')).toEqual({ state: 'started', text: 'gotowa do gry' });
  });

  it('promises nothing while no check runs', async () => {
    const words = (await loadEditorMessages('pol')).shell.problems;
    expect(problemSummary(null, words, 'pl')).toEqual({ state: 'notBuilt', text: 'sprawdzanie w budowie' });
  });
});
