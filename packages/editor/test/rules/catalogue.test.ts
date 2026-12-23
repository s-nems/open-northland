import {
  type ActionLine,
  GOAL_FIELDS,
  type Group,
  type GroupId,
  picksByKind,
  RESULT_FIELDS,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { GOAL_ROWS, RESULT_ROWS } from '../../src/rules/catalogue.js';
import { testNames } from '../support/rule-vocabulary.js';

/** The kind whose readings name the kinds of its two groups. */
const NEAR = 'groupNear';

describe('rule catalogue', () => {
  it('reads a line of one group field of several kinds once for each kind, in the order of the field', () => {
    const tables = [
      [GOAL_ROWS, GOAL_FIELDS],
      [RESULT_ROWS, RESULT_FIELDS],
    ] as const;
    const wrong = tables.flatMap(([rows, fields]) =>
      Object.entries(fields).flatMap(([kind, list]) => {
        // A field read of any kind by one opcode reads in one sentence.
        const groups = list.find((field) => field.name === 'group' && picksByKind(field))?.groups;
        if (groups === undefined || kind === NEAR) return [];
        const row = (
          rows as Readonly<Record<string, { readonly readings?: { readonly names: readonly string[] } }>>
        )[kind];
        // The readings of each kind come first; a kind may read further ones by another field.
        return row?.readings?.names.slice(0, groups.length).join() === groups.join() ? [] : [kind];
      }),
    );
    expect(wrong).toEqual([]);
  });

  it('reads a line of several kinds of group by the kind of the group it names, an unfilled one as the first', () => {
    const others: Readonly<Record<string, Group>> = {
      gb4: { id: 'gb4', kind: 'buildings' },
      ga5: { id: 'ga5', kind: 'animals' },
    };
    const known = testNames();
    const names = testNames({ group: (id) => known.group(id) ?? others[id] });
    const gone = (group: string | null) => GOAL_ROWS.groupGone.readings.pick({ group }, names);
    expect(['gp200', 'gv60', 'gb4', 'ga5', null].map(gone)).toEqual([
      'people',
      'vehicles',
      'buildings',
      'animals',
      'people',
    ]);
    const near = (group: GroupId | null, otherGroup: GroupId | null) =>
      GOAL_ROWS.groupNear.readings.pick({ kind: NEAR, group, otherGroup, range: 2 }, names);
    expect([near('gp200', 'gv60'), near('gv60', 'gp200'), near('gv60', 'gb4'), near(null, null)]).toEqual([
      'peopleNearVehicles',
      'vehiclesNearPeople',
      'vehiclesNearBuildings',
      'peopleNearPeople',
    ]);
    const send = (fields: Partial<Extract<ActionLine, { kind: 'sendGroup' }>>) =>
      RESULT_ROWS.sendGroup.readings.pick(
        { kind: 'sendGroup', group: 'untaggedPeople', destination: null, ...fields },
        names,
      );
    expect(send({})).toBe('peopleNowhere');
    expect(send({ group: 'gv60' })).toBe('vehiclesNowhere');
    expect(send({ group: 'gv60', destination: 'p1' })).toBe('vehicles');
    expect(send({ group: 'gv60', destination: 'rt1', fromEnd: true, atEnd: 'backAndForth' })).toBe(
      'vehiclesBackAndForthFromEnd',
    );
    // A peaceful group reads so wherever it would attack on the way: people anywhere, vehicles along a route.
    expect(send({ peaceful: true })).toBe('peopleNowherePeaceful');
    expect(send({ group: 'gp200', destination: 'p1', peaceful: true })).toBe('peoplePeaceful');
    expect(send({ group: null, destination: 'rt1', fromEnd: true, atEnd: 'loop', peaceful: true })).toBe(
      'peopleLoopFromEndPeaceful',
    );
    expect(send({ group: 'gv60', destination: 'rt1', peaceful: true })).toBe('vehiclesStayPeaceful');
    expect(send({ group: 'gv60', destination: 'p1', peaceful: true })).toBe('vehicles');
    expect(send({ group: 'gv60', peaceful: true })).toBe('vehiclesNowhere');
    const select = (people: GroupId | 'untaggedPeople' | null) =>
      RESULT_ROWS.selectPerson.readings.pick({ kind: 'selectPerson', people }, names);
    expect([select('untaggedPeople'), select('gp200'), select(null)]).toEqual(['untagged', 'group', 'group']);
  });
});
