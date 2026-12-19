import { isRefusalReason, MAP_FORMAT_VERSION, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import type { Finding } from '../../src/check/checker.js';
import { scopeToShow } from '../../src/check/fix.js';
import { gameStageFindings } from '../../src/check/validation.js';
import { createHistory } from '../../src/history/index.js';
import { decodedTerrainOf, type MapModel, scopeOf } from '../../src/model/index.js';
import { commitSeatDeletion, deleteSeat } from '../../src/players/delete-seat.js';
import { commitScriptAndTextsEdit } from '../../src/rules/script/edit.js';
import { deleteQuestionAnswer } from '../../src/rules/script/questions.js';
import { withRule } from '../../src/rules/script/rules.js';
import { addSubMap, deleteSubMap, startLoops } from '../../src/sub-maps/index.js';
import { CONTENT_NAMES, SUB_MAP } from '../fixtures/map.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { openWithScript, rulesScript } from '../fixtures/rules.js';
import { GROUND, mapWithRules, RULES, startRule } from '../support/sub-map-rules.js';

const findingsOf = (model: MapModel): readonly Finding[] =>
  gameStageFindings(model, CONTENT_NAMES, (scope) => decodedTerrainOf(scope.terrain)).findings;

const rowsOf = (model: MapModel, check: Finding['check']) =>
  findingsOf(model)
    .filter((finding) => finding.check === check)
    .map(({ subject, stage, fix, message }) => ({ subject, stage, fix, message }));

describe('game stage findings', () => {
  it('leads an answer past its question’s own to the line that waits for it, which removing an answer never leaves', () => {
    const questions = [{ id: 'q1', title: 't1', answers: [{ text: 't1' }, { text: 't1' }, { text: 't1' }] }];
    const script = withRule(ScriptDocument.parse({ ...rulesScript(), questions }), 'r3', (rule) => ({
      ...rule,
      conditions: [{ kind: 'questionAnswered', question: 'q1', answer: 3, seat: 0 }],
    }));
    const { model } = openWithScript(script);
    expect(rowsOf(model, 'references.dangling')).toEqual([]);
    commitScriptAndTextsEdit(model, createHistory(), deleteQuestionAnswer(model.main, 'q1', 2));
    // The pick of the third answer followed it to the second.
    expect(rowsOf(model, 'references.dangling')).toEqual([]);
    const offered = model.main.script.questions?.map((question) => ({
      ...question,
      answers: question.answers.slice(0, 1),
    }));
    model.setDocument(null, 'script', { ...model.main.script, questions: offered }, ['rules']);
    const [lost] = rowsOf(model, 'references.dangling');
    expect(lost?.fix?.to).toEqual({ kind: 'rule', rule: 'r3', line: { list: 'conditions', index: 0 } });
    expect(lost?.message).toEqual({ key: 'references.dangling', params: { id: 'q1 answer 2' } });
  });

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
      fill('r2', 2, 1, 'to'),
      fill('r2', 2, 2, 'seat'),
      fill('r5', 5, 3, 'destination'),
    ]);
  });

  it('leads a person seat without a unit to that seat, and a missing person seat to the roster', () => {
    const { model } = openWithScript(playersScript({ seats: [seatRow(3, 'red', { control: 'human' })] }));
    expect(rowsOf(model, 'playable.personSeatWithoutUnit')).toEqual([
      {
        subject: { subMap: null, thing: { kind: 'seat', seat: 3 } },
        stage: 'players',
        fix: { label: { key: 'check.fix.seat', params: { seat: 3 } }, to: { kind: 'seat', seat: 3 } },
        message: { key: 'playable.personSeatWithoutUnit', params: { seat: 3 } },
      },
    ]);
    const { model: closed } = openWithScript(
      playersScript({ seats: [seatRow(3, 'red', { control: 'none' })] }),
    );
    expect(rowsOf(closed, 'playable.noPersonSeat')).toEqual([
      {
        subject: { subMap: null, thing: { kind: 'map' } },
        stage: 'players',
        fix: { label: { key: 'check.fix.players', params: {} }, to: { kind: 'players' } },
        message: { key: 'playable.noPersonSeat', params: {} },
      },
    ]);
  });

  /** A line that hands a group to a seat the roster lacks, which the validator warns of. */
  const misread = { kind: 'transferGroup', group: 'gb1', to: 3 } as const;
  const groups = [{ id: 'gb1', kind: 'buildings' }] as const;

  it('names a warning after the editor check that lists it, leading to its rule line', () => {
    const { model } = openWithScript(
      playersScript({
        folders: [
          {
            id: 'f1',
            rules: [{ id: 'r5', active: true, require: 'all', conditions: [], actions: [misread] }],
          },
        ],
        groups,
      }),
    );
    expect(rowsOf(model, 'players.unlistedSeat')).toEqual([
      {
        subject: { subMap: null, thing: { kind: 'id', id: 'r5' } },
        stage: undefined,
        fix: {
          label: { key: 'check.fix.line.actions', params: { number: 1, index: 1 } },
          to: { kind: 'rule', rule: 'r5', line: { list: 'actions', index: 0 } },
        },
        message: { key: 'check.problems.players.unlistedSeat', params: { seat: 3 } },
      },
    ]);
  });

  it("keeps a sub-map's rule finding on its scope, leading to its rule there by its number there", () => {
    const { model } = openWithScript(rulesScript());
    const script = playersScript({
      header: { document: 'script', format: MAP_FORMAT_VERSION, map: model.meta.header.map, subMap: SUB_MAP },
      folders: [
        {
          id: 'f1',
          rules: [
            { id: 'r9', active: true, require: 'all', conditions: [], actions: [] },
            { id: 'r1', active: true, require: 'all', conditions: [], actions: [misread] },
          ],
        },
      ],
      groups,
    });
    model.setDocument(SUB_MAP, 'script', script, ['rules']);
    expect(rowsOf(model, 'players.unlistedSeat').filter((row) => row.subject.subMap === SUB_MAP)).toEqual([
      {
        subject: { subMap: SUB_MAP, thing: { kind: 'id', id: 'r1' } },
        stage: undefined,
        fix: {
          // The main map's r1 runs first; the sub-map's runs second.
          label: { key: 'check.fix.line.actions', params: { number: 2, index: 1 } },
          to: { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 0 } },
        },
        message: { key: 'check.problems.players.unlistedSeat', params: { seat: 3 } },
      },
    ]);
  });
});

describe('the findings of sub-maps that start each other', () => {
  /** What the game refuses `model` for: each reason with the scope it is about. */
  const refusalsOf = (model: MapModel) => findingsOf(model).filter(({ check }) => isRefusalReason(check));
  const reasons = (model: MapModel) => refusalsOf(model).map(({ check, subject }) => [check, subject.subMap]);

  it('lead a loop from the main map to the rule in the sub-map that closes it; a delete leaves a field to fill', () => {
    const { model, history } = mapWithRules(new Map([[SUB_MAP, [startRule('r1', 's2')]]]));
    addSubMap(model, history, { size: { width: 60, height: 60 }, ground: GROUND, title: 'Wieża' }, RULES);
    const { script } = scopeOf(model, 's2');
    const [first] = script.folders;
    if (first === undefined) throw new Error('a new script holds a folder');
    const folders = [{ ...first, rules: [startRule('r1', SUB_MAP)] }];
    model.setDocument('s2', 'script', { ...script, folders }, ['rules']);
    expect(reasons(model)).toContainEqual(['references.subMapCycle', SUB_MAP]);
    const loop = refusalsOf(model).find(({ check }) => check === 'references.subMapCycle');
    expect(loop?.fix?.to).toMatchObject({ kind: 'rule', rule: 'r1' });
    expect(loop === undefined ? null : scopeToShow(loop.subject, loop.fix, null)).toBe(SUB_MAP);
    // The editor offers no start that closes a loop.
    expect(startLoops(model, SUB_MAP)('s2')).toBe('loop');

    deleteSubMap(model, history, 's2');
    expect(reasons(model)).toEqual([['references.emptyField', SUB_MAP]]);
  });

  it('lead a rule naming a sub-map the map does not list to that rule', () => {
    const { model } = mapWithRules(new Map([[null, [startRule('r9', 's9')]]]));
    const lost = refusalsOf(model).find(({ check }) => check === 'references.dangling');
    expect([lost?.subject.subMap, lost?.fix?.to]).toMatchObject([null, { kind: 'rule', rule: 'r9' }]);
  });
});
