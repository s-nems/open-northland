import { INT32_MAX } from '@open-northland/data';
import type { ConditionLine } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  moveRules,
  replaceInRules,
  setRules,
  shiftPlan,
  shiftTimes,
} from '../../../src/rules/script/bulk.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { PEOPLE } from '../../fixtures/people.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const order = (script: ReturnType<typeof rulesScript>) =>
  script.folders.map((folder) => folder.rules.map((rule) => rule.id));
const time = (seconds: number): ConditionLine => ({ kind: 'timePassed', seconds });

describe('bulk edits', () => {
  it('moves rules in run order to the end of a folder, every other rule keeping its place', () => {
    const edit = moveRules(rulesScript(), ['r4', 'r1'], 'f1');
    expect(order(edit.script)).toEqual([['r2', 'r3', 'r1', 'r4'], ['r5']]);
    expect(edit.step).toEqual({ key: 'rules.steps.moveRules', params: { count: 2 } });
    expect(edit.script.folders[1]?.label).toBe('Koniec');
    expect(moveRules(rulesScript(), ['r5'], 'f2').script).toEqual(rulesScript());
    expect(() => moveRules(rulesScript(), ['r9'], 'f1')).toThrow('lacks a rule');
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('moves rules in run order before a rule of a folder, a rule among them standing for the next that stays', () => {
    expect(order(moveRules(rulesScript(), ['r4', 'r1'], 'f1', 'r3').script)).toEqual([
      ['r2', 'r1', 'r4', 'r3'],
      ['r5'],
    ]);
    expect(order(moveRules(rulesScript(), ['r1', 'r2'], 'f1', 'r2').script)).toEqual([
      ['r1', 'r2', 'r3'],
      ['r4', 'r5'],
    ]);
    expect(moveRules(rulesScript(), ['r1', 'r2'], 'f1', 'r1').script).toEqual(rulesScript());
    expect(() => moveRules(rulesScript(), ['r1'], 'f1', 'r5')).toThrow('holds no rule');
  });

  it('switches every selected rule on or off at start, or out of the game and back', () => {
    const base = rulesScript();
    const off = setRules(base, ['r1', 'r4'], { setting: 'active', value: false });
    expect(ruleOf(off.script, 'r1')).not.toHaveProperty('active');
    expect(ruleOf(off.script, 'r4')).not.toHaveProperty('active');
    const on = setRules(off.script, ['r1'], { setting: 'active', value: true });
    expect(ruleOf(on.script, 'r1').active).toBe(true);
    expect(ruleOf(off.script, 'r5')).toBe(ruleOf(base, 'r5'));
    expect(off.step).toEqual({ key: 'rules.steps.inactiveRules', params: { count: 2 } });
    const skipped = setRules(rulesScript(), ['r2', 'r3'], { setting: 'skip', value: true });
    const back = setRules(skipped.script, ['r2', 'r3'], { setting: 'skip', value: false });
    expect(back.script).toEqual(rulesScript());
    expect(back.step.key).toBe('rules.steps.restoreRules');
    expect(canonicalScript(back.script)).toStrictEqual(back.script);
  });

  it('changes a seat in every field of the selected rules only', () => {
    const edit = replaceInRules(rulesScript(), ['r1', 'r2'], 0, 2, PEOPLE);
    expect(ruleOf(edit.script, 'r1').actions[1]).toEqual({ kind: 'revealArea', seat: 2, area: 'wholeMap' });
    expect(ruleOf(edit.script, 'r2').actions[0]).toMatchObject({ from: 2, to: 1 });
    expect(ruleOf(edit.script, 'r4').actions[0]).toEqual({ kind: 'winMatch', seat: 0 });
    expect(edit.step).toEqual({ key: 'rules.steps.replaceSeat', params: { count: 2 } });
    expect(edit.replaced).toBe(2);
    expect(() => replaceInRules(rulesScript(), ['r1'], 0, 20, PEOPLE)).toThrow('no seat');
  });

  it("keeps a person beside a swapped seat of the new seat's people where he names none, and of the one the author chose", () => {
    const spawn = (tribe?: string) =>
      ({
        kind: 'spawnPeople',
        seat: 1,
        figure: { ...(tribe === undefined ? {} : { tribe }), profession: 'carrier' },
        point: 'p1',
        into: 'none',
        behavior: [] as never[],
        count: 2,
      }) as const;
    const script = withRule(rulesScript(), 'r4', (rule) => ({
      ...rule,
      actions: [...rule.actions, spawn(), spawn('saracen'), spawn('frank')],
    }));
    // Seat 1 plays the vikings, seat 2 the franks, whose own people a line of theirs leaves out.
    const edit = replaceInRules(script, ['r4'], 1, 2, PEOPLE);
    expect(ruleOf(edit.script, 'r4').actions.slice(1)).toEqual([
      { ...spawn(), seat: 2 },
      { ...spawn('saracen'), seat: 2 },
      { ...spawn(), seat: 2 },
    ]);
  });

  it('replaces a place or a group by one of its kind and refuses another kind', () => {
    const places = [...rulesScript().places, { id: 'p2', kind: 'point', hx: 1, hy: 1 } as const];
    const point = replaceInRules({ ...rulesScript(), places }, ['r3', 'r5'], 'p1', 'p2', PEOPLE);
    expect(ruleOf(point.script, 'r3').actions[0]).toEqual({
      kind: 'sendGroup',
      group: 'gp200',
      destination: 'p2',
    });
    expect(point.script.computer).toEqual(rulesScript().computer);
    expect(point.step.key).toBe('rules.steps.replacePlace');
    const area = replaceInRules(rulesScript(), ['r2'], 'a1', 'a2', PEOPLE);
    expect(ruleOf(area.script, 'r2').conditions[0]).toMatchObject({ area: 'a2' });
    expect(() => replaceInRules(rulesScript(), ['r2'], 'a1', 'p1', PEOPLE)).toThrow('not of one kind');
    expect(() => replaceInRules(rulesScript(), ['r2'], 'gp200', 'gb300', PEOPLE)).toThrow('not of one kind');
    expect(() => replaceInRules(rulesScript(), ['r2'], 'a1', 'a9', PEOPLE)).toThrow('no place or group a9');
    const base = rulesScript();
    expect(replaceInRules(base, ['r2'], 'a1', 'a1', PEOPLE).script).toBe(base);
  });

  it('shifts every time of the selected rules, leaving the pause, and names the rules it repaces', () => {
    const script = withRule(rulesScript(), 'r1', (rule) => ({
      ...rule,
      conditions: [time(600), { kind: 'randomTimePassed', seconds: 120 }],
    }));
    const edit = shiftTimes(script, ['r1', 'r3', 'r5'], 300);
    expect(ruleOf(edit.script, 'r1').conditions).toEqual([
      time(900),
      { kind: 'randomTimePassed', seconds: 420 },
    ]);
    // r3 repeats with its pause last, which stays; r5 does not repeat (it switches itself on with an
    // ordinary line), so its time is a moment like any other.
    expect(ruleOf(edit.script, 'r3')).toBe(ruleOf(script, 'r3'));
    expect(ruleOf(edit.script, 'r5').conditions[0]).toEqual(time(900));
    expect(edit.paceChanged).toEqual([]);
    expect(edit.refused).toBeNull();
    const interval = withRule(script, 'r3', (rule) => ({
      ...rule,
      conditions: [time(600), { kind: 'seatDefeated', seat: 2 }],
    }));
    expect(shiftTimes(interval, ['r3'], 60).paceChanged).toEqual(['r3']);
    expect(edit.step).toEqual({ key: 'rules.steps.shiftTimes', params: { count: 3 } });
  });

  it('plans a shift: the times it moves in run order, the pauses it keeps, how far each way it may go', () => {
    const script = withRule(rulesScript(), 'r1', (rule) => ({
      ...rule,
      conditions: [time(600), { kind: 'randomTimePassed', seconds: 120 }],
    }));
    // The two times of r1 and r5's time; neither r3's pause nor a time left unset moves.
    const plan = shiftPlan(script, ['r5', 'r3', 'r1']);
    expect(plan.times).toEqual([
      { rule: 'r1', at: 0, seconds: 600 },
      { rule: 'r1', at: 1, seconds: 120 },
      { rule: 'r5', at: 0, seconds: 600 },
    ]);
    expect(plan.paused).toEqual(['r3']);
    expect(plan.reach).toEqual({
      earlier: { most: 120, by: { rule: 'r1', at: 1, seconds: 120 } },
      later: { most: INT32_MAX - 600, by: { rule: 'r1', at: 0, seconds: 600 } },
    });
    const unset = withRule(script, 'r2', (rule) => ({
      ...rule,
      conditions: [{ kind: 'timePassed', seconds: null }],
    }));
    expect(shiftPlan(unset, ['r2'])).toEqual({ times: [], paused: [], reach: null });
  });

  it('shifts the last time of a repeating rule that needs any one condition, where it paces nothing', () => {
    // By position the last time is the pause, but under „którykolwiek z warunków” no time paces the
    // repeats (the sentence reads it as a plain condition), so it moves like one.
    const any = withRule(rulesScript(), 'r3', (rule) => ({
      ...rule,
      require: 'any',
      conditions: [{ kind: 'always' }, time(100)],
    }));
    const edit = shiftTimes(any, ['r3'], 60);
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([{ kind: 'always' }, time(160)]);
    expect(edit.paceChanged).toEqual([]);
  });

  it("moves a random time's fewest seconds with it, and no fewer than one second", () => {
    const bounded = { kind: 'randomTimePassed', seconds: 120, minSeconds: 60 } as const;
    const script = withRule(rulesScript(), 'r1', (rule) => ({ ...rule, conditions: [bounded] }));
    expect(ruleOf(shiftTimes(script, ['r1'], 300).script, 'r1').conditions).toEqual([
      { ...bounded, seconds: 420, minSeconds: 360 },
    ]);
    expect(shiftPlan(script, ['r1']).reach?.earlier).toMatchObject({ most: 59, least: 60 });
    expect(shiftTimes(script, ['r1'], -59).refused).toBeNull();
    expect(shiftTimes(script, ['r1'], -60).refused).toBe('outOfRange');
  });

  it('refuses a shift that takes a time before the start, leaving the script as it was', () => {
    const edit = shiftTimes(rulesScript(), ['r5'], -601);
    expect(edit.refused).toBe('outOfRange');
    expect(edit.script).toBe(edit.base);
    expect(shiftTimes(rulesScript(), ['r5'], -600).refused).toBeNull();
  });

  it('refuses a shift past the longest time a line holds, as a script from another player may hold it', () => {
    const longest = withRule(rulesScript(), 'r5', (rule) => ({
      ...rule,
      conditions: [time(INT32_MAX), ...rule.conditions.slice(1)],
    }));
    expect(shiftTimes(longest, ['r5'], 1).refused).toBe('outOfRange');
    expect(ruleOf(shiftTimes(longest, ['r5'], -1).script, 'r5').conditions[0]).toEqual(time(INT32_MAX - 1));
  });
});
