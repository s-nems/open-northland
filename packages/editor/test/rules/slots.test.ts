import { INT32_MAX } from '@open-northland/data';
import { type ActionLine, type ConditionLine, HEALTH_SHARE_MAX_PCT } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { blankGoal, blankResult } from '../../src/rules/script/blank.js';
import {
  filledSlot,
  flippedSlot,
  restingSlot,
  type SlotLine,
  slotPick,
  switchedSlot,
} from '../../src/rules/slots.js';
import { playersScript, seatRow } from '../fixtures/players.js';

const action = (line: ActionLine): SlotLine => ({ list: 'actions', line });
const condition = (line: ConditionLine): SlotLine => ({ list: 'conditions', line });
/** Seat 0 plays the vikings and seat 1 the franks. */
const names = { seatTribe: (seat: number) => ['viking', 'frank'][seat] };
/** The same seats, both the computer's. */
const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red', { tribe: 'frank' })] });

describe('what a slot takes', () => {
  it('reads a tribe beside a seat as a civilization and a tribe on its own as an animal species', () => {
    expect(slotPick(action(blankResult('spawnPeople')), 'tribe')).toEqual({ kind: 'tribe' });
    expect(slotPick(action(blankResult('spawnAnimal')), 'species')).toEqual({ kind: 'species' });
    expect(slotPick(action(blankResult('spawnAnimal')), 'age')).toEqual({ kind: 'age' });
    expect(slotPick(action(blankResult('spawnPeople')), 'job')).toEqual({ kind: 'content', content: 'job' });
  });

  it('takes a countdown of at least a second, and a time to wait of none', () => {
    expect(slotPick(action(blankResult('showInfoCountdown')), 'seconds')).toEqual({
      kind: 'countdown',
      min: 1,
      max: INT32_MAX,
    });
    expect(slotPick(condition(blankGoal('timePassed')), 'seconds')).toEqual({
      kind: 'time',
      min: 0,
      max: INT32_MAX,
    });
  });

  it('counts a condition from one and an action from zero', () => {
    expect(slotPick(condition(blankGoal('inhabitantCount')), 'count')).toMatchObject({
      kind: 'number',
      min: 1,
    });
    expect(slotPick(action(blankResult('addGoodsToStock')), 'amount')).toMatchObject({ min: 0 });
    expect(slotPick(action(blankResult('setBuildingLevel')), 'level')).toMatchObject({ fromOne: true });
    expect(slotPick(action(blankResult('placeObject')), 'size')).toMatchObject({
      kind: 'size',
      min: 0,
      max: 255,
    });
    expect(slotPick(action(blankResult('transferAnimalsInArea')), 'limit')).toMatchObject({
      kind: 'limit',
      min: 1,
    });
    expect(slotPick(action(blankResult('setWeather')), 'density')).toMatchObject({
      kind: 'density',
      max: 10000,
      step: 100,
    });
    expect(slotPick(action(blankResult('dropChest')), 'chestContents')).toEqual({
      kind: 'chests',
    });
    expect(slotPick(action(blankResult('setScreenMarker')), 'marker')).toMatchObject({ min: 0, max: 9 });
  });

  it('lists the closed chests for the object of a chest line, and other objects for an object line', () => {
    expect(slotPick(action(blankResult('placeChest')), 'object')).toEqual({ kind: 'chest' });
    expect(slotPick(action(blankResult('placeChest')), 'contents')).toEqual({ kind: 'chestType' });
    expect(slotPick(action(blankResult('placeObject')), 'object')).toEqual({ kind: 'landscape' });
  });

  it('reads the place, group and seat kinds the field holds', () => {
    expect(slotPick(action(blankResult('revealArea')), 'area')).toEqual({
      kind: 'place',
      place: 'area',
      named: 'wholeMap',
    });
    expect(slotPick(action(blankResult('setScreenMarker')), 'point')).toEqual({
      kind: 'place',
      place: 'point',
      named: 'clear',
    });
    expect(slotPick(action(blankResult('dropChest')), 'point')).toMatchObject({ named: 'anywhere' });
    expect(slotPick(action(blankResult('setWeather')), 'square')).toMatchObject({ place: 'square' });
    expect(slotPick(condition(blankGoal('personCount')), 'into')).toEqual({
      kind: 'group',
      groups: ['people'],
      keep: true,
      noGroup: 'none',
      untagged: false,
    });
    expect(slotPick(action(blankResult('removeGroup')), 'group')).toEqual({
      kind: 'group',
      groups: ['people', 'vehicles', 'buildings', 'animals'],
      keep: false,
      noGroup: null,
      untagged: true,
    });
    expect(slotPick(condition(blankGoal('groupGone')), 'group')).toMatchObject({
      noGroup: null,
      untagged: true,
    });
    expect(slotPick(action(blankResult('damageBuildingsInArea')), 'except')).toMatchObject({
      noGroup: 'none',
      untagged: true,
    });
    expect(slotPick(action(blankResult('showInfoText')), 'seat')).toEqual({
      kind: 'seat',
      form: 'every',
    });
    expect(slotPick(action(blankResult('spawnAnimal')), 'behavior')).toEqual({ kind: 'animalTraits' });
    expect(slotPick(action(blankResult('setBuildingBehavior')), 'trait')).toEqual({
      kind: 'buildingTrait',
      min: 0,
      max: 31,
    });
    expect(() => slotPick(action(blankResult('showPage')), 'current')).toThrow('flag');
  });

  it('offers a choice of more than two values as the sentences the line reads with each', () => {
    expect(slotPick(condition(blankGoal('casualtyCount')), 'tally')).toEqual({
      kind: 'reading',
      field: 'tally',
      values: ['peopleLost', 'soldiersLost', 'peopleKilled'],
    });
    expect(() => slotPick(action(blankResult('setAreaMarkers')), 'style')).toThrow('markerStyle');
  });
});

describe('a field the words of a line read', () => {
  it('flips an unfilled weather to snow, then between snow and rain', () => {
    const blank = action(blankResult('setWeather'));
    expect(blank.line).toMatchObject({ weather: null });
    const snow = flippedSlot(blank, 'weather', names);
    expect(snow.line).toMatchObject({ weather: 'snow' });
    const rain = flippedSlot(snow, 'weather', names);
    expect(rain.line).toMatchObject({ weather: 'rain' });
    expect(flippedSlot(rain, 'weather', names).line).toEqual(snow.line);
  });

  it('flips an unfilled flag off, since it reads on, and refuses a field that is a slot', () => {
    const blank = action(blankResult('showPage'));
    const off = flippedSlot(blank, 'current', names);
    expect(off.line).toMatchObject({ current: false });
    expect(flippedSlot(off, 'current', names).line).toMatchObject({ current: true });
    expect(() => flippedSlot(blank, 'page', names)).toThrow('flips no page in its words');
  });

  it('flips a choice of two to its other value, and refuses a choice of more', () => {
    const plain = action(blankResult('setAreaMarkers'));
    expect(plain.line).toMatchObject({ style: 'plain' });
    expect(flippedSlot(plain, 'style', names).line).toMatchObject({ style: 'magicCircle' });
    expect(() => flippedSlot(condition(blankGoal('casualtyCount')), 'tally', names)).toThrow(
      'flips no tally',
    );
  });

  it('bounds hit points in percent to a whole pool, and moves them into it when the unit flips to percent', () => {
    const points = action({ kind: 'repairBuildings', buildings: 'go1', amount: 500, unit: 'points' });
    expect(slotPick(points, 'amount')).toMatchObject({ min: 1, max: INT32_MAX });
    const percent = flippedSlot(points, 'unit', names);
    expect(percent.line).toMatchObject({ unit: 'percent', amount: HEALTH_SHARE_MAX_PCT });
    expect(slotPick(percent, 'amount')).toMatchObject({ min: 1, max: HEALTH_SHARE_MAX_PCT });
    expect(flippedSlot(percent, 'unit', names).line).toMatchObject({
      unit: 'points',
      amount: HEALTH_SHARE_MAX_PCT,
    });
  });
});

describe('a slot edit', () => {
  it('gives a tribe left out the seat picked, and keeps one the author chose', () => {
    const spawn = action(blankResult('spawnPeople'));
    const seated = filledSlot(spawn, { seat: 1 }, names);
    expect(seated.line).toMatchObject({ seat: 1, tribe: 'frank' });
    expect(filledSlot(seated, { seat: 0 }, names).line).toMatchObject({ seat: 0, tribe: 'viking' });
    const chosen = filledSlot(seated, { tribe: 'viking' }, names);
    expect(filledSlot(chosen, { seat: 1 }, names).line).toMatchObject({ seat: 1, tribe: 'viking' });
  });

  it('leaves an optional part out at its neutral value, a tribe at the seat own one', () => {
    const spawn = action({
      ...blankResult('spawnPeople'),
      seat: 1,
      tribe: 'viking',
      into: 'gp1',
    } as ActionLine);
    expect(restingSlot(spawn, 'into', names).line).toMatchObject({ into: 'none' });
    expect(restingSlot(spawn, 'tribe', names).line).toMatchObject({ tribe: 'frank' });
    expect(() => restingSlot(spawn, 'job', names)).toThrow('optional');
  });
});

describe('a line switched within its family', () => {
  it('keeps each value the field of the same name takes, the rest starting as a new line', () => {
    const counted = condition({ kind: 'personCount', seat: 1, job: 'carrier', count: 4, into: 'gp2' });
    expect(switchedSlot(counted, 'soldierCount', script).line).toEqual({
      kind: 'soldierCount',
      seat: 1,
      count: 4,
    });
    // A group of people does not name buildings, so the count starts at keep.
    expect(switchedSlot(counted, 'buildingCount', script).line).toEqual({
      kind: 'buildingCount',
      seat: 1,
      houseType: null,
      count: 4,
      into: 'keep',
    });
    // An animal's seat may also be the wild one, so it takes a player's seat too.
    expect(switchedSlot(counted, 'animalCount', script).line).toMatchObject({ seat: 1, count: 4 });
  });

  it('keeps a count the new field takes, though its field counts from one, and starts one it refuses', () => {
    const near = (count: number) => condition({ kind: 'soldierCountInArea', seat: 1, area: 'a1', count });
    expect(switchedSlot(near(7), 'animalCountInArea', script).line).toMatchObject({ count: 7 });
    expect(switchedSlot(near(0), 'animalCountInArea', script).line).toMatchObject({ count: 1 });
  });

  it('keeps a point and a seat with its tribe, but not an object a chest cannot show', () => {
    const people = action({
      ...blankResult('spawnPeople'),
      seat: 1,
      tribe: 'viking',
      point: 'p1',
    } as ActionLine);
    expect(switchedSlot(people, 'spawnVehicle', script).line).toMatchObject({
      seat: 1,
      tribe: 'viking',
      point: 'p1',
    });
    const tree = action({ ...blankResult('placeObject'), point: 'p1', object: 'tree' } as ActionLine);
    expect(switchedSlot(tree, 'placeChest', script).line).toMatchObject({ point: 'p1', object: null });
  });

  it('starts a field the line had not as a new line does, on the one seat a person plays', () => {
    const grouped = condition({ kind: 'goodsAmountInGroup', group: null, good: 'wood', amount: 5 });
    const played = playersScript({
      seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red', { tribe: 'frank' })],
    });
    expect(switchedSlot(grouped, 'goodsAmount', played).line).toEqual({
      kind: 'goodsAmount',
      seat: 0,
      good: 'wood',
      amount: 5,
    });
  });

  it('refuses a kind outside the line family', () => {
    expect(() => switchedSlot(condition(blankGoal('soldierCount')), 'ruleActive', script)).toThrow(
      'does not switch',
    );
  });
});
