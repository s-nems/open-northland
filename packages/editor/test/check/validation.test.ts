import { describe, expect, it } from 'vitest';
import type { Finding } from '../../src/check/checker.js';
import { gameStageFindings } from '../../src/check/validation.js';
import { createHistory } from '../../src/history/index.js';
import { decodedTerrainOf, type MapModel } from '../../src/model/index.js';
import { commitSeatDeletion, deleteSeat } from '../../src/players/delete-seat.js';
import { CONTENT_NAMES, SUB_MAP } from '../fixtures/map.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { openWithScript, rulesScript } from '../fixtures/rules.js';

const findingsOf = (model: MapModel): readonly Finding[] =>
  gameStageFindings(model, CONTENT_NAMES, (scope) => decodedTerrainOf(scope.terrain)).findings;

const rowsOf = (model: MapModel, check: Finding['check']) =>
  findingsOf(model)
    .filter((finding) => finding.check === check)
    .map(({ subject, stage, fix, message }) => ({ subject, stage, fix, message }));

describe('game stage findings', () => {
  it('leads each field a deleted seat emptied to its rule line, and names the field by its kind', () => {
    const { model } = openWithScript(rulesScript());
    commitSeatDeletion(model, createHistory(), deleteSeat(model.main, 1));
    const fill = (rule: string, number: number, index: number, field: string) => ({
      subject: { subMap: null, thing: { kind: 'id', id: rule } },
      stage: 'rules',
      fix: {
        label: { key: 'check.fix.fill.actions', params: { number, index } },
        to: { kind: 'rule', rule, line: { list: 'actions', index: index - 1 } },
      },
      message: { key: 'check.problems.blocks.emptyField', params: { field } },
    });
    expect(rowsOf(model, 'references.emptyField')).toEqual([
      fill('r2', 2, 1, 'otherPlayer'),
      fill('r2', 2, 2, 'player'),
      fill('r5', 5, 3, 'point'),
    ]);
  });

  it('leads a person seat without a unit to that seat, and a missing person seat to the roster', () => {
    const { model } = openWithScript(playersScript({ seats: [seatRow(3, 'red', { type: 'human' })] }));
    expect(rowsOf(model, 'playable.personSeatWithoutUnit')).toEqual([
      {
        subject: { subMap: null, thing: { kind: 'seat', seat: 3 } },
        stage: 'players',
        fix: { label: { key: 'check.fix.seat', params: { seat: 3 } }, to: { kind: 'seat', seat: 3 } },
        message: { key: 'playable.personSeatWithoutUnit', params: { seat: 3 } },
      },
    ]);
    const { model: closed } = openWithScript(playersScript({ seats: [seatRow(3, 'red', { type: 'none' })] }));
    expect(rowsOf(closed, 'playable.noPersonSeat')).toEqual([
      {
        subject: { subMap: null, thing: { kind: 'map' } },
        stage: 'players',
        fix: { label: { key: 'check.fix.players', params: {} }, to: { kind: 'players' } },
        message: { key: 'playable.noPersonSeat', params: {} },
      },
    ]);
  });

  it('names a warning after the editor check that lists it, a raw condition apart from a raw action', () => {
    const { model } = openWithScript(rulesScript());
    expect(rowsOf(model, 'rules.rawLine')).toEqual([
      {
        subject: { subMap: null, thing: { kind: 'id', id: 'r5' } },
        stage: undefined,
        fix: {
          label: { key: 'check.fix.line.conditions', params: { number: 5, index: 2 } },
          to: { kind: 'rule', rule: 'r5', line: { list: 'conditions', index: 1 } },
        },
        message: { key: 'check.problems.rules.rawCondition', params: {} },
      },
    ]);
  });

  it("keeps a sub-map's rule finding on its scope, leading to its rule there by its number there", () => {
    const { model } = openWithScript(rulesScript());
    const raw = { op: 'raw', tokens: ['Unknown'] } as const;
    const script = playersScript({
      header: { document: 'script', format: 1, map: model.meta.identity.id, subMap: SUB_MAP },
      folders: [
        {
          id: 'f1',
          rules: [
            { id: 'r9', active: true, visible: false, require: 'all', conditions: [], actions: [] },
            { id: 'r1', active: true, visible: false, require: 'all', conditions: [], actions: [raw] },
          ],
        },
      ],
    });
    model.setDocument(SUB_MAP, 'script', script, ['rules']);
    expect(rowsOf(model, 'rules.rawLine').filter((row) => row.subject.subMap === SUB_MAP)).toEqual([
      {
        subject: { subMap: SUB_MAP, thing: { kind: 'id', id: 'r1' } },
        stage: undefined,
        fix: {
          // The main map's r1 runs first; the sub-map's runs second.
          label: { key: 'check.fix.line.actions', params: { number: 2, index: 1 } },
          to: { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 0 } },
        },
        message: { key: 'check.problems.rules.rawAction', params: {} },
      },
    ]);
  });
});
