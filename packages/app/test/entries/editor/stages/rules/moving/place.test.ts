import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { moveEdit, stepPlace } from '../../../../../../src/entries/editor/stages/rules/moving/place.js';

/** The fixture's folders: „Start” f1 with r1 to r3, „Koniec” f2 with r4, r5. */
const order = (script: ScriptDocument) => script.folders.map((folder) => folder.rules.map((rule) => rule.id));

describe('moving rules of the list to a place', () => {
  it('moves one rule as „moveRule” and several as „moveRules”, gathered in run order', () => {
    const one = moveEdit(rulesScript(), ['r1'], { folder: 'f2', before: 'r5' });
    expect([order(one?.script ?? rulesScript()), one?.step.key]).toEqual([
      [
        ['r2', 'r3'],
        ['r4', 'r1', 'r5'],
      ],
      'rules.steps.moveRule',
    ]);
    const down = moveEdit(rulesScript(), ['r1'], { folder: 'f1', before: 'r3' });
    expect(order(down?.script ?? rulesScript())).toEqual([
      ['r2', 'r1', 'r3'],
      ['r4', 'r5'],
    ]);
    const many = moveEdit(rulesScript(), ['r2', 'r5'], { folder: 'f1', before: null });
    expect([order(many?.script ?? rulesScript()), many?.step]).toEqual([
      [['r1', 'r3', 'r2', 'r5'], ['r4']],
      { key: 'rules.steps.moveRules', params: { count: 2 } },
    ]);
  });

  it('makes no step where the rules already stand', () => {
    expect(moveEdit(rulesScript(), ['r1'], { folder: 'f1', before: 'r1' })).toBeNull();
    expect(moveEdit(rulesScript(), ['r1'], { folder: 'f1', before: 'r2' })).toBeNull();
    expect(moveEdit(rulesScript(), ['r5'], { folder: 'f2', before: null })).toBeNull();
    expect(moveEdit(rulesScript(), ['r4', 'r5'], { folder: 'f2', before: null })).toBeNull();
    expect(moveEdit(rulesScript(), [], { folder: 'f2', before: null })).toBeNull();
  });

  it('steps rules one place, over a heading into the next folder or the one before', () => {
    const script = rulesScript();
    expect(stepPlace(script, ['r1'], 1)).toEqual({ folder: 'f1', before: 'r3' });
    expect(stepPlace(script, ['r2'], -1)).toEqual({ folder: 'f1', before: 'r1' });
    expect(stepPlace(script, ['r3'], 1)).toEqual({ folder: 'f2', before: 'r4' });
    expect(stepPlace(script, ['r4'], -1)).toEqual({ folder: 'f1', before: null });
    // A selection steps past the rule after its last or before its first.
    expect(stepPlace(script, ['r2', 'r4'], 1)).toEqual({ folder: 'f2', before: null });
    expect(stepPlace(script, ['r1'], -1)).toBeNull();
    expect(stepPlace(script, ['r5'], 1)).toBeNull();
  });
});
