import { describe, expect, it } from 'vitest';
import type { ProblemFinding } from '../../src/check/checker.js';
import type { CheckId } from '../../src/check/ids.js';
import { buildProblemReport, countProblems, intendedMarksToSave } from '../../src/check/report.js';
import type { ProblemSubject } from '../../src/check/subject.js';

const MAP: ProblemSubject = { subMap: null, thing: { kind: 'map' } };

function finding(
  check: CheckId,
  subject: ProblemSubject = MAP,
  params: Record<string, string | number> = {},
) {
  return { check, subject, message: { key: `check.${check}`, params } } satisfies ProblemFinding;
}

function cell(cell: number, subMap: ProblemSubject['subMap'] = null): ProblemSubject {
  return { subMap, thing: { kind: 'cell', cell } };
}

describe('problem report', () => {
  it('lists the to-do steps in place of the Playable refusals while the map has no seat', () => {
    const rows = buildProblemReport(
      [
        finding('players.noPersonSeat'),
        finding('players.addPlayers'),
        finding('players.placeStarts'),
        finding('texts.writeDescription'),
      ],
      [],
    );
    expect(rows.map((row) => [row.check, row.section, row.blocksPlay])).toEqual([
      ['players.addPlayers', 'todo', true],
      ['players.placeStarts', 'todo', true],
      ['texts.writeDescription', 'todo', false],
    ]);
  });

  it('blocks play by a person seat without a unit once seats exist, never by a missing description', () => {
    const seat = { subMap: null, thing: { kind: 'seat', seat: 2 } } satisfies ProblemSubject;
    const withSeat = buildProblemReport(
      [finding('players.personSeatWithoutUnit', seat), finding('texts.writeDescription')],
      [],
    );
    expect(
      withSeat.filter((row) => row.blocksPlay).map((row) => [row.check, row.section, row.stage]),
    ).toEqual([['players.personSeatWithoutUnit', 'blocks', 'players']]);
    expect(buildProblemReport([finding('texts.writeDescription')], []).some((row) => row.blocksPlay)).toBe(
      false,
    );
  });

  it('moves a marked warning out of the count into the intended section', () => {
    const rows = buildProblemReport(
      [
        finding('terrain.unknownMaterial', cell(7), { material: 'lava' }),
        finding('terrain.unknownMaterial', cell(9), { material: 'ash' }),
      ],
      [{ check: 'terrain.unknownMaterial', subject: '/cell7' }],
    );
    expect(rows.map((row) => [row.section, row.subjects])).toEqual([
      ['warning', [cell(9)]],
      ['intended', [cell(7)]],
    ]);
    expect(countProblems(rows, 'terrain')).toEqual({ blocks: 0, warnings: 1, todo: 0 });
  });

  it('folds equal findings into one counted row and keeps different ones apart', () => {
    const rows = buildProblemReport(
      [
        finding('terrain.unknownMaterial', cell(1), { material: 'lava' }),
        finding('terrain.unknownMaterial', cell(2), { material: 'ash' }),
        finding('terrain.unknownMaterial', cell(3, 's1'), { material: 'lava' }),
      ],
      [],
    );
    expect(rows.map((row) => row.subjects)).toEqual([[cell(1), cell(3, 's1')], [cell(2)]]);
    expect(countProblems(rows)).toEqual({ blocks: 0, warnings: 2, todo: 0 });
    expect(countProblems(rows, 'players')).toEqual({ blocks: 0, warnings: 0, todo: 0 });
  });

  it('drops on save a mark whose warning no longer fires', () => {
    const findings = [finding('terrain.unknownMaterial', cell(4, 's1'))];
    const kept = { check: 'terrain.unknownMaterial', subject: 's1/cell4' };
    expect(
      intendedMarksToSave(findings, [
        kept,
        { check: 'terrain.unknownMaterial', subject: '/cell4' },
        { check: 'rules.renamedCheck', subject: '/r3' },
        kept,
      ]),
    ).toEqual([kept]);
  });
});
