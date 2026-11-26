import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { addTributeOpening, type TributeOpening } from '../../../src/rules/script/tributes.js';
import { openedFixture } from '../../fixtures/map.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const strings = () => openedFixture().map.main.strings;
const OPENING: TributeOpening = {
  tribute: 'tr1',
  payer: 0,
  receiver: 2,
  text: '  Okup za jeńców ',
  goods: [
    { good: 'wood', amount: 50 },
    { good: 'gold', amount: 5 },
  ],
};
const END_OF_START = { folder: 'f1', at: 3 } as const;

describe('a tribute opening rule', () => {
  it('writes one rule, on at start, that opens the tribute and adds each good with its own line', () => {
    const script = rulesScript();
    const edit = addTributeOpening(script, strings(), 'pol', OPENING, END_OF_START, 'Okup');
    const rule = edit.script.folders[0]?.rules[3];
    expect(rule).toEqual({
      id: edit.rule,
      label: 'Okup',
      active: true,
      visible: false,
      require: 'all',
      conditions: [],
      actions: [
        { op: 'CreateTribute', tribute: 'tr1', player: 0, otherPlayer: 2, text: 't2' },
        { op: 'AddTributeGoods', tribute: 'tr1', good: 'wood', amount: 50 },
        { op: 'AddTributeGoods', tribute: 'tr1', good: 'gold', amount: 5 },
      ],
    });
    expect(edit.records.get('t2')).toEqual({ before: undefined, after: { pol: 'Okup za jeńców' } });
    expect(edit.step.key).toBe('rules.steps.openTribute');
    expect(edit.base).toBe(script);
    expect(edit.script.folders[1]).toBe(script.folders[1]);
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('leaves a blank description unfilled and writes no text', () => {
    const edit = addTributeOpening(
      rulesScript(),
      strings(),
      'pol',
      { ...OPENING, text: ' ' },
      END_OF_START,
      undefined,
    );
    const rule = edit.script.folders[0]?.rules[3];
    expect(rule?.label).toBeUndefined();
    expect(rule?.actions[0]).toMatchObject({ op: 'CreateTribute', text: null });
    expect(edit.records.size).toBe(0);
  });

  it('refuses more goods than a tribute asks for, a good twice and a tribute the script lacks', () => {
    const script = rulesScript();
    const many = Array.from({ length: MISSION_TRIBUTE_GOODS + 1 }, (_, n) => ({ good: `g${n}`, amount: 1 }));
    const open = (opening: TributeOpening) =>
      addTributeOpening(script, strings(), 'pol', opening, END_OF_START, undefined);
    expect(() => open({ ...OPENING, goods: many })).toThrow(RangeError);
    const twice = [
      { good: 'wood', amount: 1 },
      { good: 'wood', amount: 2 },
    ];
    expect(() => open({ ...OPENING, goods: twice })).toThrow(RangeError);
    expect(() => open({ ...OPENING, tribute: 'tr9' })).toThrow(Error);
  });
});
