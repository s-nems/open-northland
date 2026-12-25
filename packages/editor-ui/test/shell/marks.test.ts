import type { ProblemRow, ProblemStage } from '@open-northland/editor/check';
import { describe, expect, it } from 'vitest';
import { stageMark } from '../../src/shell/marks.js';

function row(section: ProblemRow['section'], stage: ProblemStage): ProblemRow {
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

  it('marks a tool panel from its own rows, with a tick when it has none', () => {
    const rows = [row('blocks', 'items'), row('warning', 'peoples'), row('todo', 'terrain')];
    expect(stageMark('items', rows)).toEqual({ state: 'blocking', count: 1 });
    expect(stageMark('peoples', rows)).toEqual({ state: 'warnings', count: 1 });
    expect(stageMark('balance', rows)).toEqual({ state: 'started', count: 0 });
    expect(stageMark('items', [row('intended', 'items')])).toEqual({ state: 'started', count: 0 });
  });
});
