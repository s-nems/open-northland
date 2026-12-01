import { MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addGroup,
  addPlace,
  addSignal,
  addTribute,
  emptyGroup,
  groupMembers,
  groupRefusal,
  joinGroup,
  numberTwins,
  placeRefusal,
  setGroupPalettes,
  setPlaceSpot,
  setThingLabel,
} from '../../../src/rules/script/things.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

describe('new things of the script', () => {
  it('numbers a new place after the places of its own kind and keeps the others', () => {
    const script = rulesScript();
    const point = addPlace(script, { kind: 'point', hx: 3, hy: 4 }, 'Brod');
    expect(point).toMatchObject({ id: 'p2', refused: null });
    expect(point.script.places.at(-1)).toEqual({ id: 'p2', kind: 'point', hx: 3, hy: 4, label: 'Brod' });
    expect(point.script.places.slice(0, -1)).toEqual(script.places);
    expect(point.step.key).toBe('rules.steps.newPoint');
    expect(canonicalScript(point.script)).toStrictEqual(point.script);
    const area = addPlace(script, { kind: 'area', hx: 3, hy: 4, range: 10 }, '');
    expect(area.id).toBe('a3');
    expect(area.script.places.at(-1)).toEqual({ id: 'a3', kind: 'area', hx: 3, hy: 4, range: 10 });
    expect(addPlace(script, { kind: 'square', hx: 0, hy: 0, range: 2 }, undefined).id).toBe('sq2');
  });

  it('gives a new group the lowest number its kind lacks, buildings and animals counting as one', () => {
    const script = rulesScript();
    const people = addGroup(script, 'people', 'Fala');
    expect(people.script.groups.at(-1)).toEqual({ id: 'g3', kind: 'people', number: 1, label: 'Fala' });
    const taken = addGroup(addGroup(script, 'buildings', undefined).script, 'animals', undefined);
    expect(taken.script.groups.slice(-2).map((group) => [group.kind, group.number])).toEqual([
      ['buildings', 1],
      ['animals', 2],
    ]);
    expect(addGroup(people.script, 'vehicles', undefined).script.groups.at(-1)?.number).toBe(1);
    expect(canonicalScript(taken.script)).toStrictEqual(taken.script);
  });

  it('puts a new tribute and a new signal at the lowest free slot, and refuses once none is free', () => {
    const script = rulesScript();
    expect(addTribute(script, 'Danina').script.tributes.at(-1)).toEqual({
      id: 'tr2',
      slot: 1,
      label: 'Danina',
    });
    expect(addSignal(script, undefined).script.signals.at(-1)).toEqual({ id: 'sg2', slot: 0 });
    const full = {
      ...script,
      tributes: Array.from({ length: MISSION_TRIBUTE_SLOTS }, (_, slot) => ({
        id: `tr${slot + 1}` as const,
        slot,
      })),
    };
    const refused = addTribute(full, 'Danina');
    expect(refused).toMatchObject({ id: null, refused: 'noFreeSlot' });
    expect(refused.script).toBe(full);
  });

  it('refuses a new thing once its kind has used up the largest id, and leaves the script as it was', () => {
    const script = rulesScript();
    const last = {
      ...script,
      places: [...script.places, { id: 'p999999999', kind: 'point', hx: 0, hy: 0 } as const],
      groups: [...script.groups, { id: 'g999999999', kind: 'people', number: 9, label: 'Ostatnia' } as const],
      tributes: [{ id: 'tr999999999', slot: 0 } as const],
      signals: [{ id: 'sg999999999', slot: 0 } as const],
    };
    for (const made of [
      addPlace(last, { kind: 'point', hx: 1, hy: 1 }, 'Brod'),
      addGroup(last, 'people', 'Fala'),
      addTribute(last, 'Danina'),
      addSignal(last, 'Atak'),
    ]) {
      expect(made).toMatchObject({ id: null, refused: 'noFreeId' });
      expect(made.script).toBe(last);
    }
    // An area takes ids of its own prefix, so the exhausted points leave it one.
    expect(addPlace(last, { kind: 'area', hx: 1, hy: 1, range: 3 }, undefined).refused).toBeNull();
    // The refusal is known before anything is picked or named.
    expect([placeRefusal(last, 'point'), placeRefusal(last, 'area'), groupRefusal(last)]).toEqual([
      'noFreeId',
      null,
      'noFreeId',
    ]);
    expect(groupRefusal(script)).toBeNull();
  });

  it('puts a placed unit into a group of its kind and refuses one of another kind', () => {
    const script = rulesScript();
    const joined = joinGroup(script, 'u3', 'g1');
    expect(joined.script.units[2]).toMatchObject({ id: 'u3', group: 'g1' });
    expect(joined.script.units.filter((unit, at) => unit !== script.units[at])).toHaveLength(1);
    expect(joined.parts).toContain('units');
    expect(joinGroup(script, 'u1', 'g1').script).toBe(script);
    expect(() => joinGroup(script, 'u2', 'g1')).toThrow(RangeError);
  });

  it('names a tribute or a signal, refusing a name another of its kind has', () => {
    const script = addTribute(rulesScript(), 'Myto').script;
    const named = setThingLabel(script, 'tr1', 'Okup');
    expect(named).toMatchObject({ refused: null, step: { key: 'rules.steps.tributeLabel' } });
    expect(named.script.tributes).toEqual([
      { id: 'tr1', slot: 0, label: 'Okup' },
      { id: 'tr2', slot: 1, label: 'Myto' },
    ]);
    expect(named.script.signals).toBe(script.signals);
    const taken = setThingLabel(script, 'tr1', 'Myto');
    expect(taken).toMatchObject({ refused: 'taken' });
    expect(taken.script).toBe(script);
    // A signal may share a tribute's name: each kind has its own list.
    expect(setThingLabel(script, 'sg1', 'Myto')).toMatchObject({ refused: null });
    expect(setThingLabel(script, 'sg1', 'Atak').script).toBe(script);
    expect(setThingLabel(script, 'sg1', '').script.signals).toEqual([{ id: 'sg1', slot: 3 }]);
    expect(() => setThingLabel(script, 'tr9', 'Okup')).toThrow(Error);
  });

  it('names a place or a group, refusing a name another of its own kind has', () => {
    const script = rulesScript();
    const point = setThingLabel(script, 'p1', 'Brod');
    expect(point).toMatchObject({ refused: null, step: { key: 'rules.steps.placeLabel' } });
    expect(point.script.places[0]).toEqual({ id: 'p1', kind: 'point', hx: 10, hy: 12, label: 'Brod' });
    expect(point.script.groups).toBe(script.groups);
    // An area may share a point's name; another area may not.
    expect(setThingLabel(script, 'a2', 'Plaża').refused).toBeNull();
    expect(setThingLabel(script, 'a2', 'Wioska')).toMatchObject({ refused: 'taken', script });
    const group = setThingLabel(script, 'g2', 'Bjarni');
    expect(group).toMatchObject({ refused: null, step: { key: 'rules.steps.groupLabel' } });
    expect(group.script.groups[1]).toEqual({ id: 'g2', kind: 'buildings', number: 300, label: 'Bjarni' });
    const people = addGroup(script, 'people', 'Fala').script;
    expect(setThingLabel(people, 'g3', 'Bjarni')).toMatchObject({ refused: 'taken' });
    expect(setThingLabel(script, 'g1', '').script.groups[0]).toEqual({
      id: 'g1',
      kind: 'people',
      number: 200,
    });
  });

  it('moves a place and sizes an area or a square, naming the step by what changed', () => {
    const script = rulesScript();
    const moved = setPlaceSpot(script, 'a1', { hx: 7, hy: 8 });
    expect(moved.script.places[1]).toEqual({
      id: 'a1',
      kind: 'area',
      hx: 7,
      hy: 8,
      range: 5,
      label: 'Wioska',
    });
    expect(moved.step.key).toBe('rules.steps.moveArea');
    expect(moved.script.folders).toBe(script.folders);
    const sized = setPlaceSpot(script, 'sq1', { hx: 40, hy: 42, size: 9 });
    expect(sized.script.places[3]).toEqual({ id: 'sq1', kind: 'square', hx: 40, hy: 42, range: 9 });
    expect(sized.step.key).toBe('rules.steps.squareHalf');
    expect(setPlaceSpot(script, 'a1', { hx: 20, hy: 22, size: 6 }).step.key).toBe('rules.steps.areaRange');
    expect(setPlaceSpot(script, 'p1', { hx: 1, hy: 2, size: 4 }).script.places[0]).toEqual({
      id: 'p1',
      kind: 'point',
      hx: 1,
      hy: 2,
      label: 'Plaża',
    });
    expect(setPlaceSpot(script, 'a1', { hx: 20, hy: 22, size: 5 }).script).toBe(script);
    expect(canonicalScript(sized.script)).toStrictEqual(sized.script);
    expect(() => setPlaceSpot(script, 'a1', { hx: 1.5, hy: 2 })).toThrow(RangeError);
    expect(() => setPlaceSpot(script, 'a1', { hx: 1, hy: 2, size: -1 })).toThrow(RangeError);
  });

  it('dresses a people group in the chosen looks and gives it back the look the game picks', () => {
    const script = rulesScript();
    const people = script.groups.find((group) => group.kind === 'people');
    if (people === undefined) throw new Error('the fixture holds a people group');
    const dressed = setGroupPalettes(script, people.id, ['hero_bjarni']);
    expect(dressed.step.key).toBe('rules.steps.groupClothing');
    expect(dressed.script.groups.find((group) => group.id === people.id)).toEqual({
      ...people,
      palettes: ['hero_bjarni'],
    });
    expect(setGroupPalettes(dressed.script, people.id, ['hero_bjarni']).script).toBe(dressed.script);
    const plain = setGroupPalettes(dressed.script, people.id, []).script;
    expect(plain.groups).toEqual(script.groups);
    expect(canonicalScript(dressed.script)).toStrictEqual(dressed.script);
  });

  it('takes every placed member out of a group and keeps the rest', () => {
    const script = joinGroup(rulesScript(), 'u3', 'g1').script;
    const emptied = emptyGroup(script, 'g1');
    expect(emptied.step.key).toBe('rules.steps.emptyGroup');
    expect(emptied.parts).toContain('units');
    expect(emptied.script.units.map((unit) => ('group' in unit ? unit.group : undefined))).toEqual([
      undefined,
      'g2',
      undefined,
    ]);
    expect(emptied.script.groups).toBe(script.groups);
    expect(emptyGroup(emptied.script, 'g1').script).toBe(emptied.script);
    expect(
      [...groupMembers(script.units)].map(([group, units]) => [group, units.map((unit) => unit.id)]),
    ).toEqual([
      ['g1', ['u1', 'u3']],
      ['g2', ['u2']],
    ]);
  });

  it('finds the groups the game cannot tell apart, buildings and animals sharing their numbers', () => {
    const script = rulesScript();
    const animals = { id: 'g3', kind: 'animals', number: 300 } as const;
    const people = { id: 'g4', kind: 'people', number: 300 } as const;
    const groups = [...script.groups, animals, people];
    expect(numberTwins(groups, animals).map((group) => group.id)).toEqual(['g2']);
    expect(numberTwins(groups, people)).toEqual([]);
  });
});
