import type { ProblemRow } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { problemSummary, stageMark } from '../../../src/editor/shell/marks.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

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
  it("shows a stage's own rows that block play, else its warnings, else its steps left, else a tick", () => {
    const rows = [
      row('blocks', 'players'),
      row('warning', 'players'),
      row('warning', 'rules'),
      row('todo', 'texts'),
    ];
    expect(stageMark('players', rows)).toEqual({ state: 'blocking', count: 1 });
    expect(stageMark('rules', rows)).toEqual({ state: 'warnings', count: 1 });
    expect(stageMark('texts', rows)).toEqual({ state: 'empty', count: 0 });
    expect(stageMark('terrain', rows)).toEqual({ state: 'started', count: 0 });
    expect(stageMark('objects', [row('intended', 'objects')])).toEqual({ state: 'started', count: 0 });
  });

  it('marks Check for the whole map, with a tick only once no step is left to do', () => {
    expect(stageMark('check', [row('warning', 'rules'), row('warning', 'terrain')])).toEqual({
      state: 'warnings',
      count: 2,
    });
    expect(stageMark('check', [row('todo', 'players')])).toEqual({ state: 'empty', count: 0 });
    expect(stageMark('check', [])).toEqual({ state: 'started', count: 0 });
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
});
