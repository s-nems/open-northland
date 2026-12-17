import { describe, expect, it } from 'vitest';
import { clearSeat } from '../../../src/rules/script/delete.js';
import { ruleOf } from '../../../src/rules/script/rules.js';
import { setPerSeat, setRuleSeats, setSeatNode } from '../../../src/rules/script/seats.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

describe('a rule for each seat', () => {
  it('runs a rule for the seats given, in ascending order, and once again for none', () => {
    const script = rulesScript();
    const each = setRuleSeats(script, 'r1', [2, 0, 2]);
    expect(ruleOf(each.script, 'r1').seats).toEqual([0, 2]);
    expect(each.step.key).toBe('rules.steps.ruleSeats');
    expect(canonicalScript(each.script)).toStrictEqual(each.script);
    expect(setRuleSeats(each.script, 'r1', [0, 2]).script).toBe(each.script);
    const once = setRuleSeats(each.script, 'r1', []);
    expect('seats' in ruleOf(once.script, 'r1')).toBe(false);
    expect(once.step.key).toBe('rules.steps.ruleOnce');
  });

  it('gives each seat one of a thing, and a place loses its seats nodes as it becomes one again', () => {
    const script = rulesScript();
    const each = ['gp200', 'tr1', 'a1'].reduce((held, id) => setPerSeat(held, id, true).script, script);
    expect(each.groups[0]).toMatchObject({ id: 'gp200', perSeat: true });
    expect(each.tributes[0]).toEqual({ id: 'tr1', perSeat: true });
    expect(setPerSeat(each, 'a1', true).script).toBe(each);
    const placed = setSeatNode(setSeatNode(each, 'a1', 1, { hx: 3, hy: 4 }).script, 'a1', 0, {
      hx: 5,
      hy: 6,
    });
    expect(placed.script.places[1]).toMatchObject({
      perSeat: true,
      seatNodes: [
        { seat: 0, hx: 5, hy: 6 },
        { seat: 1, hx: 3, hy: 4 },
      ],
    });
    expect(placed.step.key).toBe('rules.steps.seatNode');
    expect(canonicalScript(placed.script)).toStrictEqual(placed.script);
    const cleared = setSeatNode(placed.script, 'a1', 1, null).script;
    expect(cleared.places[1]).toMatchObject({ seatNodes: [{ seat: 0, hx: 5, hy: 6 }] });
    const one = setPerSeat(placed.script, 'a1', false);
    expect(one.script.places[1]).toEqual(script.places[1]);
    expect(one.step.key).toBe('rules.steps.oneForAll');
    expect(() => setPerSeat(script, 'sq1', true)).toThrow();
    expect(() => setSeatNode(script, 'a1', 0, { hx: 1, hy: 1 })).toThrow();
  });

  it('takes a seat that goes out of the seats of a rule and the nodes of a place', () => {
    const script = setSeatNode(
      setPerSeat(setRuleSeats(rulesScript(), 'r1', [0, 1]).script, 'p1', true).script,
      'p1',
      1,
      { hx: 3, hy: 4 },
    ).script;
    const gone = clearSeat(script, 1).script;
    expect(ruleOf(gone, 'r1').seats).toEqual([0]);
    expect('seatNodes' in (gone.places[0] ?? {})).toBe(false);
    // A rule that ran for that seat alone runs once.
    expect('seats' in ruleOf(clearSeat(gone, 0).script, 'r1')).toBe(false);
  });
});
