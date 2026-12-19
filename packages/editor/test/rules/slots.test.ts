import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  type Figure,
  HEALTH_SHARE_MAX_PCT,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { blankGoal, blankResult } from '../../src/rules/script/blank.js';
import {
  filledSlot,
  flippedSlot,
  restingSlot,
  type SlotLine,
  slotPick,
  slotValue,
  switchedSlot,
} from '../../src/rules/slots.js';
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

  it('lists the closed chests for the object of a chest line, and other objects for an object line', () => {
    expect(slotPick(action(blankResult('placeChest')), 'object')).toEqual({ kind: 'chest' });
    expect(slotPick(action(blankResult('placeChest')), 'contents')).toEqual({ kind: 'chestType' });
    expect(slotPick(action(blankResult('placeObject')), 'object')).toEqual({ kind: 'landscape' });
  });

  it('offers only equipment for the good a line gives or asks people to carry, and flips some to every', () => {
    const equipment = { kind: 'content', content: 'equipment' };
    expect(slotPick(action(blankResult('equipPeople')), 'good')).toEqual(equipment);
    const carried = condition(blankGoal('peopleCarryEquipment'));
    expect(slotPick(carried, 'good')).toEqual(equipment);
    expect(flippedSlot(carried, 'members').line).toMatchObject({ members: 'every' });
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

  it('offers a choice of more than two values as the sentences the line reads with each', () => {
    expect(slotPick(condition(blankGoal('casualtyCount')), 'tally')).toEqual({
      kind: 'reading',
      field: 'tally',
      values: ['peopleLost', 'soldiersLost', 'peopleKilled'],
    });
    expect(slotPick(action(blankResult('setAreaMarkers')), 'style')).toEqual({
      kind: 'reading',
      field: 'style',
      values: ['plain', 'magicCircle', 'fireCircle'],
    });
  });

  it('offers what people do at the end of a route as the sentences the march reads with each', () => {
    expect(slotPick(action(blankResult('sendGroup')), 'atEnd')).toEqual({
      kind: 'reading',
      field: 'atEnd',
      values: ['stay', 'loop', 'backAndForth'],
    });
  });
});

describe('a field the words of a line read', () => {
  it('flips an unfilled weather to snow, then between snow and rain', () => {
    const blank = action(blankResult('setWeather'));
    expect(blank.line).toMatchObject({ weather: null });
    const snow = flippedSlot(blank, 'weather');
    expect(snow.line).toMatchObject({ weather: 'snow' });
    const rain = flippedSlot(snow, 'weather');
    expect(rain.line).toMatchObject({ weather: 'rain' });
    expect(flippedSlot(rain, 'weather').line).toEqual(snow.line);
  });

  it('flips an unfilled flag off, since it reads on, and refuses a field that is a slot', () => {
    const blank = action(blankResult('showPage'));
    const off = flippedSlot(blank, 'current');
    expect(off.line).toMatchObject({ current: false });
    expect(flippedSlot(off, 'current').line).toMatchObject({ current: true });
    expect(() => flippedSlot(blank, 'page')).toThrow('flips no page in its words');
  });

  it('flips a choice of two to its other value, and refuses a choice of more', () => {
    const counted = condition(blankGoal('casualtyCount'));
    expect(flippedSlot(counted, 'since').line).toMatchObject({ since: 'activation' });
    expect(() => flippedSlot(counted, 'tally')).toThrow('flips no tally');
    expect(() => flippedSlot(action(blankResult('setAreaMarkers')), 'style')).toThrow('flips no style');
  });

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

  it("writes who a line makes whole, his people left out while it is the seat's own but a hero's", () => {
    const spawn = action(blankResult('spawnPeople'));
    const seated = filledSlot(spawn, { seat: 1, figure: { tribe: 'frank', profession: 'carrier' } }, names);
    expect(seated.line).toMatchObject({ seat: 1, figure: { profession: 'carrier' } });
    expect(slotValue(seated, 'figure', names)).toEqual({ profession: 'carrier' });
    // A figure that names no people follows the seat picked.
    const moved = filledSlot(seated, { seat: 0 }, names);
    expect(moved.line).toMatchObject({ seat: 0, figure: { profession: 'carrier' } });
    // A people the author chose stays, until it is the seat's own.
    const chosen = filledSlot(seated, { figure: { tribe: 'viking', profession: 'carrier' } }, names);
    expect(chosen.line).toMatchObject({ seat: 1, figure: { tribe: 'viking', profession: 'carrier' } });
    expect(filledSlot(chosen, { seat: 0 }, names).line).toEqual(moved.line);
    const hero = { tribe: 'frank', profession: 'hero', hero: 'bjarni' };
    expect(filledSlot(seated, { figure: hero }, names).line).toMatchObject({ figure: hero });
    const snake = filledSlot(chosen, { figure: { species: 'weresnake' } }, names);
    expect(snake.line).toMatchObject({ figure: { species: 'weresnake' } });
  });

  it('writes an identity whole, and a vehicle of the seat without its people', () => {
    const woman = { profession: 'civilian', sex: 'female' };
    const counted = filledSlot(condition(blankGoal('personCount')), { identity: woman }, names);
    expect(counted.line).toMatchObject({ identity: woman });
    expect(slotValue(counted, 'identity', names)).toEqual(woman);
    const cart = action(blankResult('spawnVehicle'));
    const own = filledSlot(cart, { seat: 1, tribe: 'frank' }, names);
    expect(own.line).not.toHaveProperty('tribe');
    expect(slotValue(own, 'tribe', names)).toBe('frank');
    const lent = filledSlot(own, { tribe: 'viking' }, names);
    expect(lent.line).toMatchObject({ seat: 1, tribe: 'viking' });
    expect(filledSlot(lent, { seat: 0 }, names).line).not.toHaveProperty('tribe');
  });

  it('leaves an optional part out at its neutral value, a tribe at the seat own one', () => {
    const spawn = action({ ...blankResult('spawnPeople'), seat: 1, into: 'gp1' } as ActionLine);
    expect(restingSlot(spawn, 'into', names).line).toMatchObject({ into: 'none' });
    const cart = action({ ...blankResult('spawnVehicle'), seat: 1, tribe: 'viking' } as ActionLine);
    expect(restingSlot(cart, 'tribe', names).line).not.toHaveProperty('tribe');
    expect(() => restingSlot(spawn, 'figure', names)).toThrow('optional');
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

  it('keeps a count the new field takes, though its field counts from one, and starts one it refuses', () => {
    const near = (count: number) => condition({ kind: 'soldierCountInArea', seat: 1, area: 'a1', count });
    expect(switchedSlot(near(7), 'animalCountInArea', script).line).toMatchObject({ count: 7 });
    expect(switchedSlot(near(0), 'animalCountInArea', script).line).toMatchObject({ count: 1 });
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

  it('gives a vehicle the people its figure named, and none where the figure named none', () => {
    const spawned = (figure: Figure) =>
      action({ ...blankResult('spawnPeople'), seat: 1, figure, point: 'p1' } as ActionLine);
    const named = switchedSlot(spawned({ tribe: 'viking', profession: 'carrier' }), 'spawnVehicle', script);
    expect(named.line).toMatchObject({ seat: 1, tribe: 'viking', point: 'p1' });
    const own = switchedSlot(spawned({ profession: 'carrier' }), 'spawnVehicle', script);
    expect(own.line).toMatchObject({ seat: 1, point: 'p1' });
    expect(own.line).not.toHaveProperty('tribe');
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
