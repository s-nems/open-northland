import type { GoalLine, ResultLine } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  addLine,
  blankGoal,
  blankResult,
  deleteLine,
  moveAction,
  setLine,
} from '../../../src/rules/script/lines.js';
import { ruleOf } from '../../../src/rules/script/rules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const time = (seconds: number): GoalLine => ({ op: 'TimeGone', seconds });
const seen: GoalLine = { op: 'PlayerSeen', player: 0, otherPlayer: 2 };
const won: ResultLine = { op: 'MissionWon', player: 1 };

describe('rule lines', () => {
  it('starts a new line with its required fields empty and its optional parts at rest', () => {
    expect(blankResult('SetHumanX')).toEqual({
      op: 'SetHumanX',
      player: null,
      tribe: null,
      job: null,
      point: null,
      people: 'untagged',
      behaviour: 0,
      amount: null,
    });
    expect(blankResult('SetLandscape')).toMatchObject({ level: 1 });
    expect(blankGoal('BuildHumans')).toMatchObject({ people: 'keep' });
  });

  it('adds a line last, before the pause of a repeating rule', () => {
    const action = addLine(rulesScript(), 'r4', { list: 'actions', line: won });
    expect(ruleOf(action.script, 'r4').actions.at(-1)).toEqual(won);
    expect(action.step.key).toBe('rules.steps.newAction');
    const condition = addLine(rulesScript(), 'r3', { list: 'conditions', line: seen });
    expect(ruleOf(condition.script, 'r3').conditions).toEqual([
      { op: 'PlayerDied', player: 2 },
      seen,
      time(60),
    ]);
    expect(condition.pause).toBeNull();
    expect(canonicalScript(condition.script)).toStrictEqual(condition.script);
  });

  it('takes the pause out of a repeating rule that gets a time, which leads as its interval', () => {
    const edit = addLine(rulesScript(), 'r3', { list: 'conditions', line: time(300) });
    expect(edit.pause).toBe('removed');
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([time(300), { op: 'PlayerDied', player: 2 }]);
  });

  it('puts the pause back when a repeating rule loses its last time, but not when the pause goes', () => {
    const timed = addLine(rulesScript(), 'r3', { list: 'conditions', line: time(300) }).script;
    const lost = deleteLine(timed, 'r3', 'conditions', 0);
    expect(lost.pause).toBe('added');
    expect(ruleOf(lost.script, 'r3').conditions).toEqual([{ op: 'PlayerDied', player: 2 }, time(60)]);
    const unpaced = deleteLine(rulesScript(), 'r3', 'conditions', 1);
    expect(unpaced.pause).toBeNull();
    expect(ruleOf(unpaced.script, 'r3').conditions).toEqual([{ op: 'PlayerDied', player: 2 }]);
    expect(deleteLine(rulesScript(), 'r5', 'conditions', 0).pause).toBeNull();
  });

  it('changes the values of a line, refusing another opcode or a value its field does not hold', () => {
    const edit = setLine(rulesScript(), 'r3', 1, { list: 'conditions', line: time(90) });
    expect(ruleOf(edit.script, 'r3').conditions[1]).toEqual(time(90));
    expect(edit.step.key).toBe('rules.steps.changeCondition');
    expect(() => setLine(rulesScript(), 'r3', 1, { list: 'conditions', line: seen })).toThrow(
      'cannot become',
    );
    expect(() => setLine(rulesScript(), 'r3', 1, { list: 'conditions', line: time(-1) })).toThrow(RangeError);
    expect(() => setLine(rulesScript(), 'r3', 5, { list: 'conditions', line: time(90) })).toThrow(RangeError);
  });

  it('moves an action to another place in the order', () => {
    const edit = moveAction(rulesScript(), 'r1', 2, 0);
    expect(ruleOf(edit.script, 'r1').actions.map((line) => line.op)).toEqual([
      'ActivateMission',
      'PlayCutscene',
      'ExploreArea',
    ]);
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });
});
