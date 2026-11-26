import { MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addGroup,
  addPlace,
  addSignal,
  addTribute,
  joinGroup,
  setSlotThingLabel,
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
    expect(addPlace(script, { kind: 'square', hx: 0, hy: 0, half: 2 }, undefined).id).toBe('sq2');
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
    const named = setSlotThingLabel(script, 'tr1', 'Okup');
    expect(named).toMatchObject({ refused: null, step: { key: 'rules.steps.tributeLabel' } });
    expect(named.script.tributes).toEqual([
      { id: 'tr1', slot: 0, label: 'Okup' },
      { id: 'tr2', slot: 1, label: 'Myto' },
    ]);
    expect(named.script.signals).toBe(script.signals);
    const taken = setSlotThingLabel(script, 'tr1', 'Myto');
    expect(taken).toMatchObject({ refused: 'taken' });
    expect(taken.script).toBe(script);
    // A signal may share a tribute's name: each kind has its own list.
    expect(setSlotThingLabel(script, 'sg1', 'Myto')).toMatchObject({ refused: null });
    expect(setSlotThingLabel(script, 'sg1', 'Atak').script).toBe(script);
    expect(setSlotThingLabel(script, 'sg1', '').script.signals).toEqual([{ id: 'sg1', slot: 3 }]);
    expect(() => setSlotThingLabel(script, 'tr9', 'Okup')).toThrow(Error);
  });
});
