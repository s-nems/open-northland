import { describe, expect, it } from 'vitest';
import {
  rulesNaming,
  signalLines,
  signalWaits,
  tributeLines,
} from '../../../src/rules/script/thing-lines.js';
import { scriptIndex } from '../../../src/rules/script/used-by.js';
import { thingsScript } from '../../fixtures/rules.js';

describe('what the rules and the computers do with a tribute or a signal', () => {
  it('lists the lines that open, price, wait for and withdraw a tribute, in run order', () => {
    const index = scriptIndex({ script: thingsScript() });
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
    const index = scriptIndex({ script: thingsScript() });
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
    expect(signalWaits(thingsScript(), 'sg1')).toEqual([
      { seat: 1, index: 0, label: undefined, raisedAtStart: false },
      { seat: 2, index: 0, label: 'Brama', raisedAtStart: true },
    ]);
    expect(signalWaits(thingsScript(), 'sg9')).toEqual([]);
  });
});
