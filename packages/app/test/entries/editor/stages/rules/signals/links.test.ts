import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/data/map-format';
import { scriptIndex } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { testNames } from '../../../../../../../editor/test/support/rule-vocabulary.js';
import {
  signalLines,
  signalWaits,
  tributeAsks,
  tributeLines,
} from '../../../../../../src/entries/editor/stages/rules/signals/links.js';
import { rulesNaming } from '../../../../../../src/entries/editor/stages/rules/things/lines.js';

/** The fixture with r4 asking goods of `tr1`, withdrawing it and the signal, r5 waiting for the payment
 *  and sending the signal to seat 2, r3 left out of the game and sending it to seat 0, and a second
 *  computer seat whose plan waits for the signal raised at the start. */
function named(): ScriptDocument {
  const base = rulesScript();
  const lines: Readonly<Record<string, { conditions?: readonly object[]; actions?: readonly object[] }>> = {
    r3: { actions: [{ op: 'SetExternalFlag', player: 0, signal: 'sg1', raised: true }] },
    r4: {
      actions: [
        { op: 'AddTributeGoods', tribute: 'tr1', good: 'wood', amount: 20 },
        { op: 'ClearTribute', tribute: 'tr1' },
        { op: 'SetExternalFlag', player: 1, signal: 'sg1', raised: false },
      ],
    },
    r5: {
      conditions: [{ op: 'PayTribute', tribute: 'tr1' }],
      actions: [{ op: 'SetExternalFlag', player: 2, signal: 'sg1', raised: null }],
    },
  };
  const computer = base.computer[0];
  return ScriptSchema.parse({
    ...base,
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => {
        const extra = lines[rule.id];
        if (extra === undefined) return rule;
        return {
          ...rule,
          ...(rule.id === 'r3' ? { skip: true } : {}),
          conditions: [...rule.conditions, ...(extra.conditions ?? [])],
          actions: [...rule.actions, ...(extra.actions ?? [])],
        };
      }),
    })),
    computer: [
      ...base.computer,
      {
        ...computer,
        seat: 2,
        conditions: [
          { kind: 'onExternal', signal: 'sg1', label: 'Brama', raised: true },
          { kind: 'onExternal', signal: 'sg4', raised: false },
        ],
        tasks: [],
      },
    ],
  });
}

describe('what the rules and the computers do with a tribute or a signal', () => {
  it('lists the lines that open, price, wait for and withdraw a tribute, in run order', () => {
    const index = scriptIndex({ script: named() });
    expect(Object.fromEntries(tributeLines(index, 'tr1'))).toEqual({
      opens: [{ rule: 'r2', list: 'actions', index: 0, skipped: false }],
      goods: [{ rule: 'r4', list: 'actions', index: 1, skipped: false }],
      withdraws: [{ rule: 'r4', list: 'actions', index: 2, skipped: false }],
      paid: [{ rule: 'r5', list: 'conditions', index: 2, skipped: false }],
    });
    expect(rulesNaming(index, 'tr1')).toBe(3);
    expect(tributeLines(index, 'tr9').size).toBe(0);
  });

  it('tells a line that sends a signal from one that withdraws it, and the seats a played rule sends it to', () => {
    const index = scriptIndex({ script: named() });
    const { lines, sentTo } = signalLines(index, 'sg1');
    expect(lines.get('sends')?.map((line) => [line.rule, line.skipped])).toEqual([
      ['r2', false],
      ['r3', true],
      ['r5', false],
    ]);
    expect(lines.get('withdraws')?.map((line) => line.rule)).toEqual(['r4']);
    // The rule left out of the game sends to seat 0 for nobody.
    expect([...sentTo].sort()).toEqual([1, 2]);
  });

  it("finds the computers' conditions that wait for the signal, seat by seat", () => {
    expect(signalWaits(named(), 'sg1')).toEqual([
      { seat: 1, index: 0, label: undefined, raised: false },
      { seat: 2, index: 0, label: 'Brama', raised: true },
    ]);
    expect(signalWaits(named(), 'sg9')).toEqual([]);
  });

  it('titles a tribute by its first three goods and counts the rest in words', () => {
    const base = named();
    const goods = ['stone', 'food', 'water', 'iron'].map((good) => ({
      op: 'AddTributeGoods',
      tribute: 'tr1',
      good,
      amount: 5,
    }));
    const script = ScriptSchema.parse({
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r4' ? { ...rule, actions: [...rule.actions, ...goods] } : rule,
        ),
      })),
    });
    const names = testNames({ content: (_kind, name) => name });
    const words = {
      asks: '{amount} × {good}',
      list: ', ',
      more: { one: 'i {count} inny', few: 'i {count} inne', many: 'i {count} innych' },
    };
    expect(tributeAsks(scriptIndex({ script }), 'tr1', names, words)).toBe(
      '20 × wood, 5 × stone, 5 × food i 2 inne',
    );
  });
});
