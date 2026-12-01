import type { GoalLine, ResultLine } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { blankGoal, blankResult } from '../../src/rules/script/lines.js';
import { filledSlot, restingSlot, type SlotLine, slotPick } from '../../src/rules/slots.js';

const action = (line: ResultLine): SlotLine => ({ list: 'actions', line });
const condition = (line: GoalLine): SlotLine => ({ list: 'conditions', line });
/** Seat 0 plays the vikings and seat 1 the franks. */
const names = { seatTribe: (seat: number) => ['viking', 'frank'][seat] };

describe('what a slot takes', () => {
  it('reads a tribe beside a seat as a civilization and a tribe on its own as an animal species', () => {
    expect(slotPick(action(blankResult('SetHumanX')), 'tribe')).toEqual({ kind: 'tribe' });
    expect(slotPick(action(blankResult('SetAnimal')), 'species')).toEqual({ kind: 'species' });
    expect(slotPick(action(blankResult('SetAnimal')), 'age')).toEqual({ kind: 'age' });
    expect(slotPick(action(blankResult('SetHumanX')), 'job')).toEqual({ kind: 'content', content: 'job' });
  });

  it('counts a condition from one and an action from zero', () => {
    expect(slotPick(condition(blankGoal('Population')), 'amount')).toMatchObject({ kind: 'number', min: 1 });
    expect(slotPick(action(blankResult('AddGoodsToAnyStock')), 'amount')).toMatchObject({ min: 0 });
    expect(slotPick(action(blankResult('SetHouseExtensionLevel')), 'level')).toMatchObject({ fromOne: true });
    expect(slotPick(action(blankResult('SetLandscape')), 'size')).toMatchObject({
      kind: 'size',
      min: 0,
      max: 255,
    });
    expect(slotPick(action(blankResult('ChangeAnimalPlayerIdInArea')), 'limit')).toMatchObject({
      kind: 'limit',
      min: 1,
    });
    expect(slotPick(action(blankResult('SetWeather')), 'density')).toMatchObject({
      kind: 'number',
      max: 100,
    });
    expect(slotPick(action(blankResult('SetRandomChestOnRandomPos')), 'chestKinds')).toEqual({
      kind: 'chests',
    });
    expect(slotPick(action(blankResult('SetGuiMarker')), 'marker')).toMatchObject({ min: 0, max: 9 });
  });

  it('reads the place, group and seat kinds the field holds', () => {
    expect(slotPick(action(blankResult('ExploreArea')), 'area')).toEqual({
      kind: 'place',
      place: 'area',
      named: 'wholeMap',
    });
    expect(slotPick(action(blankResult('SetGuiMarker')), 'point')).toEqual({
      kind: 'place',
      place: 'point',
      named: 'clear',
    });
    expect(slotPick(action(blankResult('SetWeather')), 'square')).toMatchObject({ place: 'square' });
    expect(slotPick(condition(blankGoal('BuildHumans')), 'people')).toEqual({
      kind: 'group',
      group: 'people',
      keep: true,
      noGroup: 'none',
    });
    expect(slotPick(action(blankResult('RemoveHumans')), 'people')).toMatchObject({ noGroup: 'untagged' });
    expect(slotPick(action(blankResult('InfoShowString')), 'player')).toEqual({
      kind: 'seat',
      form: 'every',
    });
    expect(slotPick(action(blankResult('SetAnimal')), 'behaviour')).toMatchObject({
      kind: 'number',
      max: 2 ** 32 - 1,
    });
    expect(() => slotPick(action(blankResult('PlayCutscene')), 'replay')).toThrow('flag');
  });
});

describe('a slot edit', () => {
  it('gives a tribe left out the seat picked, and keeps one the author chose', () => {
    const spawn = action(blankResult('SetHumanX'));
    const seated = filledSlot(spawn, { player: 1 }, names);
    expect(seated.line).toMatchObject({ player: 1, tribe: 'frank' });
    expect(filledSlot(seated, { player: 0 }, names).line).toMatchObject({ player: 0, tribe: 'viking' });
    const chosen = filledSlot(seated, { tribe: 'viking' }, names);
    expect(filledSlot(chosen, { player: 1 }, names).line).toMatchObject({ player: 1, tribe: 'viking' });
  });

  it('leaves an optional part out at its neutral value, a tribe at the seat own one', () => {
    const spawn = action({
      ...blankResult('SetHumanX'),
      player: 1,
      tribe: 'viking',
      people: 'g1',
    } as ResultLine);
    expect(restingSlot(spawn, 'people', names).line).toMatchObject({ people: 'none' });
    expect(restingSlot(spawn, 'tribe', names).line).toMatchObject({ tribe: 'frank' });
    expect(() => restingSlot(spawn, 'job', names)).toThrow('optional');
  });
});
