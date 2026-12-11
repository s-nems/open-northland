import { isRefusalReason } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import type { Finding } from '../../src/check/checker.js';
import type { CheckId } from '../../src/check/ids.js';
import {
  buildProblemReport,
  countProblems,
  intendedMark,
  intendedMarksToSave,
  type ProblemRow,
  problemRowKey,
} from '../../src/check/report.js';
import { type ProblemSubject, subjectKey } from '../../src/check/subject.js';

const MAP: ProblemSubject = { subMap: null, thing: { kind: 'map' } };
const SEAT = 6;

function finding(
  check: CheckId,
  subject: ProblemSubject = MAP,
  params: Record<string, string | number> = {},
): Finding {
  return {
    check,
    subject,
    message: { key: `check.${check}`, params },
    fix: {
      label: { key: `check.fix.${check}`, params: { subject: subjectKey(subject) } },
      to: { kind: 'players' },
    },
    ...(isRefusalReason(check) ? { stage: 'players' } : {}),
  };
}

const subjectsOf = (row: ProblemRow): ProblemSubject[] => row.findings.map((finding) => finding.subject);

function cell(cell: number, subMap: ProblemSubject['subMap'] = null): ProblemSubject {
  return { subMap, thing: { kind: 'cell', cell } };
}

describe('problem report', () => {
  it('lists the to-do steps in place of the Playable refusals while the map has no seat', () => {
    const rows = buildProblemReport(
      [
        finding('playable.noPersonSeat'),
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

  it('blocks play by a replacing step only while it hides a Playable refusal', () => {
    const rows = buildProblemReport([finding('players.addPlayers')], []);
    expect(rows.map((row) => [row.check, row.section, row.blocksPlay])).toEqual([
      ['players.addPlayers', 'todo', false],
    ]);
  });

  it('blocks play by a person seat without a unit once seats exist, never by a missing description', () => {
    const seat = { subMap: null, thing: { kind: 'seat', seat: 2 } } satisfies ProblemSubject;
    const rows = buildProblemReport(
      [finding('playable.personSeatWithoutUnit', seat), finding('texts.writeDescription')],
      [],
    );
    expect(rows.map((row) => [row.check, row.section, row.stage, row.blocksPlay])).toEqual([
      ['playable.personSeatWithoutUnit', 'blocks', 'players', true],
      ['texts.writeDescription', 'todo', 'texts', false],
    ]);
  });

  it("orders rows by section, refusals by the game's stages, then by the check table", () => {
    const rows = buildProblemReport(
      [
        finding('terrain.unknownMaterial', cell(1)),
        finding('rules.placeOffMap'),
        finding('playable.personSeatWithoutUnit'),
        finding('references.emptyField'),
      ],
      [],
    );
    expect(rows.map((row) => row.check)).toEqual([
      'references.emptyField',
      'playable.personSeatWithoutUnit',
      'rules.placeOffMap',
      'terrain.unknownMaterial',
    ]);
  });

  it('keeps equal refusals of two stages apart', () => {
    const rows = buildProblemReport(
      [
        { ...finding('references.emptyField'), stage: 'rules' },
        { ...finding('references.emptyField'), stage: 'players' },
        { ...finding('references.emptyField'), stage: 'rules' },
      ],
      [],
    );
    expect(rows.map((row) => [row.stage, row.findings.length])).toEqual([
      ['rules', 2],
      ['players', 1],
    ]);
  });

  it('keeps a marked refusal or step out of the intended section', () => {
    const rows = buildProblemReport(
      [finding('playable.noPersonSeat'), finding('texts.writeDescription')],
      [
        { check: 'playable.noPersonSeat', target: { kind: 'map' } },
        { check: 'texts.writeDescription', target: { kind: 'map' } },
      ],
    );
    expect(rows.map((row) => row.section)).toEqual(['blocks', 'todo']);
  });

  it('moves a marked warning out of the count into the intended section', () => {
    const rows = buildProblemReport(
      [
        finding('terrain.unknownMaterial', cell(7), { material: 'lava' }),
        finding('terrain.unknownMaterial', cell(9), { material: 'ash' }),
      ],
      [{ check: 'terrain.unknownMaterial', target: { kind: 'cell', cell: 7 } }],
    );
    expect(rows.map((row) => [row.section, subjectsOf(row)])).toEqual([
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
    expect(rows.map(subjectsOf)).toEqual([[cell(1), cell(3, 's1')], [cell(2)]]);
    expect(rows[0]?.findings.map((folded) => folded.fix?.label.params)).toEqual([
      { subject: '/cell1' },
      { subject: 's1/cell3' },
    ]);
    expect(countProblems(rows)).toEqual({ blocks: 0, warnings: 2, todo: 0 });
    expect(countProblems(rows, 'players')).toEqual({ blocks: 0, warnings: 0, todo: 0 });
  });

  it("keeps the findings of a seat of two scopes apart, as each names its own scope's seat", () => {
    const seat = (subMap: ProblemSubject['subMap']): ProblemSubject => ({
      subMap,
      thing: { kind: 'seat', seat: SEAT },
    });
    const rows = buildProblemReport(
      [
        finding('players.foreignBuildings', seat('s1'), { seat: SEAT }),
        finding('players.foreignBuildings', seat('s3'), { seat: SEAT }),
        finding('players.foreignBuildings', seat('s3'), { seat: SEAT }),
      ],
      [],
    );
    expect(rows.map(subjectsOf)).toEqual([[seat('s1')], [seat('s3'), seat('s3')]]);
    expect(new Set(rows.map(problemRowKey)).size).toBe(2);
  });

  it('keys a row by its section and fold, whatever order the findings came in', () => {
    const lava = (at: number) => finding('terrain.unknownMaterial', cell(at), { material: 'lava' });
    const first = buildProblemReport(
      [lava(1), lava(2), lava(3)],
      [{ check: 'terrain.unknownMaterial', target: { kind: 'cell', cell: 3 } }],
    );
    const again = buildProblemReport(
      [lava(3), lava(2)],
      [{ check: 'terrain.unknownMaterial', target: { kind: 'cell', cell: 3 } }],
    );
    expect(first.map(problemRowKey)).toEqual(again.map(problemRowKey));
    expect(new Set(first.map(problemRowKey)).size).toBe(2);
  });

  it('marks a finding by its check, its sub-map and what it is about, an asset with no sub-map', () => {
    expect(intendedMark('terrain.unknownMaterial', cell(4, 's1'))).toEqual({
      check: 'terrain.unknownMaterial',
      subMap: 's1',
      target: { kind: 'cell', cell: 4 },
    });
    expect(
      intendedMark('texts.unusedFile', { subMap: 's1', thing: { kind: 'asset', asset: '0123456789abcdef' } }),
    ).toEqual({
      check: 'texts.unusedFile',
      target: { kind: 'asset', asset: '0123456789abcdef' },
    });
  });

  it('drops on save a mark whose warning no longer fires', () => {
    const findings = [finding('terrain.unknownMaterial', cell(4, 's1'))];
    const kept = {
      check: 'terrain.unknownMaterial',
      subMap: 's1',
      target: { kind: 'cell', cell: 4 },
    } as const;
    expect(
      intendedMarksToSave(findings, [
        kept,
        { check: 'terrain.unknownMaterial', target: { kind: 'cell', cell: 4 } },
        { check: 'rules.renamedCheck', target: { kind: 'id', id: 'r3' } },
        kept,
      ]),
    ).toEqual([kept]);
  });
});
