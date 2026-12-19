import { KEEP_GROUP_NUMBER, MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { addCounter, setCounterStart } from '../../../src/rules/script/counters.js';
import {
  addGroup,
  addPlace,
  addSignal,
  addTribute,
  groupRefusal,
  placeRefusal,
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
    const nodes = [
      { hx: 1, hy: 2 },
      { hx: 5, hy: 6 },
    ];
    const route = addPlace(script, { kind: 'route', nodes }, 'Szlak');
    expect(route.script.places.at(-1)).toEqual({ id: 'rt1', kind: 'route', nodes, label: 'Szlak' });
    expect(route.step.key).toBe('rules.steps.newRoute');
  });

  it('gives a new group the next number of its kind, each kind numbering apart', () => {
    const script = rulesScript();
    const people = addGroup(script, 'people', 'Fala');
    expect(people.script.groups.at(-1)).toEqual({ id: 'gp201', kind: 'people', label: 'Fala' });
    const taken = addGroup(addGroup(script, 'buildings', undefined).script, 'animals', undefined);
    expect(taken.script.groups.slice(-2)).toEqual([
      { id: 'gb301', kind: 'buildings' },
      { id: 'ga1', kind: 'animals' },
    ]);
    expect(addGroup(people.script, 'vehicles', undefined).id).toBe('gv1');
    expect(canonicalScript(taken.script)).toStrictEqual(taken.script);
    // A ship's commander carries the ship's number into the people space.
    const ships = { ...script, groups: [...script.groups, { id: 'gv250', kind: 'vehicles' } as const] };
    expect(addGroup(ships, 'people', undefined, ['vehicles']).id).toBe('gp251');
    const kept = {
      ...script,
      groups: [
        { id: `gp${KEEP_GROUP_NUMBER - 1}`, kind: 'people' } as const,
        { id: `gb${KEEP_GROUP_NUMBER - 1}`, kind: 'buildings' } as const,
      ],
    };
    expect(addGroup(kept, 'people', undefined).id).toBe(`gp${KEEP_GROUP_NUMBER + 1}`);
    expect(addGroup(kept, 'buildings', undefined).id).toBe(`gb${KEEP_GROUP_NUMBER + 1}`);
    expect(addGroup(kept, 'animals', undefined).id).toBe('ga1');
  });

  it('puts a new tribute and a new signal at the lowest free slot, and refuses once none is free', () => {
    const script = rulesScript();
    // The id carries the slot, and `tr1` and `sg1` are taken.
    expect(addTribute(script, 'Danina').script.tributes.at(-1)).toEqual({ id: 'tr0', label: 'Danina' });
    expect(addSignal(script, undefined).script.signals.at(-1)).toEqual({ id: 'sg0' });
    const full = {
      ...script,
      tributes: Array.from({ length: MISSION_TRIBUTE_SLOTS }, (_, slot) => ({ id: `tr${slot}` as const })),
      signals: Array.from({ length: MAP_AI_CONDITION_SLOTS }, (_, slot) => ({ id: `sg${slot}` as const })),
    };
    for (const refused of [addTribute(full, 'Danina'), addSignal(full, 'Atak')]) {
      expect(refused).toMatchObject({ id: null, refused: 'noFreeSlot' });
      expect(refused.script).toBe(full);
    }
  });

  it('refuses a new thing once its kind has used up the largest id, and leaves the script as it was', () => {
    const script = rulesScript();
    const last = {
      ...script,
      places: [...script.places, { id: 'p999999999', kind: 'point', hx: 0, hy: 0 } as const],
      groups: [...script.groups, { id: 'gp999999999', kind: 'people', label: 'Ostatnia' } as const],
    };
    for (const made of [
      addPlace(last, { kind: 'point', hx: 1, hy: 1 }, 'Brod'),
      addGroup(last, 'people', 'Fala'),
    ]) {
      expect(made).toMatchObject({ id: null, refused: 'noFreeId' });
      expect(made.script).toBe(last);
    }
    // An area takes ids of its own prefix, so the exhausted points leave it one; a group as well.
    expect(addPlace(last, { kind: 'area', hx: 1, hy: 1, range: 3 }, undefined).refused).toBeNull();
    expect(addGroup(last, 'vehicles', undefined).refused).toBeNull();
    // The refusal of a place is known before anything is picked or named.
    expect([placeRefusal(last, 'point'), placeRefusal(last, 'area'), groupRefusal(last)]).toEqual([
      'noFreeId',
      null,
      null,
    ]);
  });

  it('names a tribute or a signal, refusing a name another of its kind has', () => {
    const script = addTribute(rulesScript(), 'Myto').script;
    const named = setThingLabel(script, 'tr1', 'Okup');
    expect(named).toMatchObject({ refused: null, step: { key: 'rules.steps.tributeLabel' } });
    expect(named.script.tributes).toEqual([
      { id: 'tr1', label: 'Okup' },
      { id: 'tr0', label: 'Myto' },
    ]);
    expect(named.script.signals).toBe(script.signals);
    const taken = setThingLabel(script, 'tr1', 'Myto');
    expect(taken).toMatchObject({ refused: 'taken' });
    expect(taken.script).toBe(script);
    // A signal may share a tribute's name: each kind has its own list.
    expect(setThingLabel(script, 'sg1', 'Myto')).toMatchObject({ refused: null });
    expect(setThingLabel(script, 'sg1', 'Atak').script).toBe(script);
    expect(setThingLabel(script, 'sg1', '').script.signals).toEqual([{ id: 'sg1' }]);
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
    const group = setThingLabel(script, 'gb300', 'Bjarni');
    expect(group).toMatchObject({ refused: null, step: { key: 'rules.steps.groupLabel' } });
    expect(group.script.groups[1]).toEqual({ id: 'gb300', kind: 'buildings', label: 'Bjarni' });
    const people = addGroup(script, 'people', 'Fala').script;
    expect(setThingLabel(people, 'gp201', 'Bjarni')).toMatchObject({ refused: 'taken' });
    expect(setThingLabel(script, 'gp200', '').script.groups[0]).toEqual({ id: 'gp200', kind: 'people' });
  });
});

describe('the counters of the script', () => {
  it('adds a counter under the next free id, names it apart from the others and sets where it starts', () => {
    const first = addCounter(rulesScript(), 'Fale', 0);
    expect(first).toMatchObject({ id: 'ct1', refused: null });
    const second = addCounter(first.script, undefined, -3);
    expect(second.script.counters).toEqual([
      { id: 'ct1', label: 'Fale', start: 0 },
      { id: 'ct2', start: -3 },
    ]);
    expect(setThingLabel(second.script, 'ct2', 'Fale').refused).toBe('taken');
    const started = setCounterStart(second.script, 'ct2', 7);
    expect(started.script.counters?.[1]).toEqual({ id: 'ct2', start: 7 });
    expect(setCounterStart(started.script, 'ct2', 7).script).toBe(started.script);
    expect(canonicalScript(started.script)).toStrictEqual(started.script);
  });
});
