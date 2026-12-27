import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import { type ActionLine, type ConditionLine, HEALTH_SHARE_MAX_PCT } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { blankGoal, blankResult } from '../../src/rules/script/blank.js';
import { filledSlot, flippedSlot, type SlotLine, slotPick, switchedSlot } from '../../src/rules/slots.js';
import { PEOPLE } from '../fixtures/people.js';
import { playersScript, seatRow } from '../fixtures/players.js';

const action = (line: ActionLine): SlotLine => ({ list: 'actions', line });
const condition = (line: ConditionLine): SlotLine => ({ list: 'conditions', line });
/** Seat 0 plays the vikings and seat 1 the franks. */
const names = { seatTribe: (seat: number) => ['viking', 'frank'][seat], people: PEOPLE };
/** The same seats, both the computer's. */
const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red', { tribe: 'frank' })] });

describe('what a slot takes', () => {
  it('reads a tribe beside a seat as a civilization, one on its own as an animal species, and who a line makes whole', () => {
    expect(slotPick(action(blankResult('spawnVehicle')), 'tribe')).toEqual({ kind: 'tribe' });
    expect(slotPick(action(blankResult('spawnAnimal')), 'species')).toEqual({ kind: 'species' });
    expect(slotPick(action(blankResult('transformPeople')), 'form')).toEqual({
      kind: 'species',
      monsters: true,
      ownForm: true,
    });
    expect(slotPick(action(blankResult('spawnAnimal')), 'age')).toEqual({ kind: 'age' });
    expect(slotPick(action(blankResult('spawnPeople')), 'figure')).toEqual({ kind: 'figure' });
    expect(slotPick(condition(blankGoal('personCount')), 'identity')).toEqual({ kind: 'identity' });
    expect(() => slotPick(action(blankResult('spawnPeople')), 'tribe')).toThrow();
  });

  it('takes a countdown, a reveal and a camera hold of at least a second, and a time to wait of none', () => {
    expect(slotPick(action(blankResult('showInfoCountdown')), 'seconds')).toEqual({
      kind: 'countdown',
      min: 1,
      max: INT32_MAX,
    });
    for (const kind of ['revealAreaFor', 'fixCamera'] as const)
      expect(slotPick(action(blankResult(kind)), 'seconds')).toEqual({
        kind: 'duration',
        min: 1,
        max: INT32_MAX,
      });
    expect(slotPick(condition(blankGoal('timePassed')), 'seconds')).toEqual({
      kind: 'time',
      min: 0,
      max: INT32_MAX,
    });
  });

  it('bounds the fewest seconds of a random time by its seconds, and its seconds by the fewest', () => {
    const random = (seconds: number | null, minSeconds: number): SlotLine =>
      condition({ ...blankGoal('randomTimePassed'), seconds, minSeconds } as ConditionLine);
    expect(slotPick(random(null, 0), 'minSeconds')).toEqual({ kind: 'time', min: 1, max: INT32_MAX });
    expect(slotPick(random(300, 0), 'minSeconds')).toEqual({ kind: 'time', min: 1, max: 300 });
    expect(slotPick(random(300, 0), 'seconds')).toEqual({ kind: 'time', min: 0, max: INT32_MAX });
    expect(slotPick(random(300, 120), 'seconds')).toEqual({ kind: 'time', min: 120, max: INT32_MAX });
    // A time of no seconds offers only the draw from half of it.
    expect(slotPick(random(0, 0), 'minSeconds')).toEqual({ kind: 'time', min: 0, max: 0 });
  });

  it('counts a condition from one and an action from zero', () => {
    expect(slotPick(condition(blankGoal('inhabitantCount')), 'count')).toMatchObject({
      kind: 'number',
      min: 1,
    });
    expect(slotPick(action(blankResult('addGoodsToStock')), 'amount')).toMatchObject({ min: 0 });
    // An info line's second number is of either sign, as the format stores it.
    expect(slotPick(action(blankResult('showInfoPersonCountInArea')), 'secondNumber')).toMatchObject({
      kind: 'number',
      min: INT32_MIN,
      max: INT32_MAX,
    });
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

  it('reads the place, group and seat kinds the field holds', () => {
    expect(slotPick(action(blankResult('revealArea')), 'area')).toEqual({
      kind: 'place',
      places: ['area'],
      named: 'wholeMap',
    });
    expect(slotPick(action(blankResult('setScreenMarker')), 'point')).toEqual({
      kind: 'place',
      places: ['point'],
      named: 'clear',
    });
    expect(slotPick(action(blankResult('dropChest')), 'point')).toMatchObject({ named: 'anywhere' });
    expect(slotPick(action(blankResult('setWeather')), 'square')).toMatchObject({ places: ['square'] });
    expect(slotPick(action(blankResult('sendGroup')), 'destination')).toEqual({
      kind: 'place',
      places: ['point', 'route'],
      named: null,
    });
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
});

describe('a field the words of a line read', () => {
  it('bounds hit points in percent to a whole pool, and moves them into it when the unit flips to percent', () => {
    const points = action({ kind: 'repairBuildings', buildings: 'gb1', amount: 500, unit: 'points' });
    expect(slotPick(points, 'amount')).toMatchObject({ min: 1, max: INT32_MAX });
    const percent = flippedSlot(points, 'unit');
    expect(percent.line).toMatchObject({ unit: 'percent', amount: HEALTH_SHARE_MAX_PCT });
    expect(slotPick(percent, 'amount')).toMatchObject({ min: 1, max: HEALTH_SHARE_MAX_PCT });
    expect(flippedSlot(percent, 'unit').line).toMatchObject({
      unit: 'points',
      amount: HEALTH_SHARE_MAX_PCT,
    });
  });
});

describe('a slot edit', () => {
  it('drops the ends of a march along a route once its line names a point, and flips neither there', () => {
    const march = action({
      kind: 'sendGroup',
      group: 'gp200',
      destination: 'rt1',
      fromEnd: true,
      atEnd: 'loop',
    });
    expect(filledSlot(march, { destination: 'rt2' }, names).line).toEqual({
      ...march.line,
      destination: 'rt2',
    });
    const walk = filledSlot(march, { destination: 'p1' }, names);
    expect(walk.line).toEqual({ kind: 'sendGroup', group: 'gp200', destination: 'p1' });
    expect(() => flippedSlot(walk, 'fromEnd')).toThrow('does not read fromEnd');
    const again = filledSlot(walk, { destination: 'rt1' }, names);
    expect(flippedSlot(again, 'fromEnd').line).toEqual({ ...again.line, fromEnd: true });
  });

  it('writes a march peaceful, and leaves the field out once flipped back to its default', () => {
    const walk = action({ kind: 'sendGroup', group: 'gp200', destination: 'p1' });
    const peaceful = flippedSlot(walk, 'peaceful');
    expect(peaceful.line).toEqual({ ...walk.line, peaceful: true });
    expect(flippedSlot(peaceful, 'peaceful').line).toEqual(walk.line);
    const reversed = flippedSlot(
      action({ kind: 'sendGroup', group: 'gp200', destination: 'rt1' }),
      'fromEnd',
    );
    expect(flippedSlot(reversed, 'fromEnd').line).not.toHaveProperty('fromEnd');
  });
});

describe('a line switched within its family', () => {
  it('keeps each value the field of the same name takes, the rest starting as a new line', () => {
    const counted = condition({
      kind: 'personCount',
      seat: 1,
      identity: { profession: 'carrier' },
      count: 4,
      into: 'gp2',
    });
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

  it('keeps a point and a seat, but not an object a chest cannot show', () => {
    const people = action({
      ...blankResult('spawnPeople'),
      seat: 1,
      figure: { tribe: 'viking', profession: 'carrier' },
      point: 'p1',
    } as ActionLine);
    expect(switchedSlot(people, 'spawnVehicle', script).line).toMatchObject({ seat: 1, point: 'p1' });
    const tree = action({ ...blankResult('placeObject'), point: 'p1', object: 'tree' } as ActionLine);
    expect(switchedSlot(tree, 'placeChest', script).line).toMatchObject({ point: 'p1', object: null });
  });
});
