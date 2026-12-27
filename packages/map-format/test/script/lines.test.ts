import { describe, expect, it } from 'vitest';
import { type LineScope, lowerResult } from '../../src/lower/lines.js';
import { lineTable } from '../../src/script/line-table.js';
import { lineSchema } from '../../src/script/lines.js';

const NOTHING: LineScope = {
  places: new Map(),
  movedPlaces: new Map(),
  groups: new Map(),
  rules: new Map(),
  ruleCopies: new Map(),
  counters: new Map(),
  signals: new Map(),
  tributes: new Map(),
  buttons: new Map(),
  questions: new Map(),
  subMaps: [],
  recordings: [],
  films: [],
  building: () => {
    throw new Error('no line of this scope names a building');
  },
  isMonster: () => false,
  figure: () => {
    throw new Error('no line of this scope names a figure');
  },
  identity: () => {
    throw new Error('no line of this scope names an identity');
  },
  professionJob: () => {
    throw new Error('no line of this scope names an identity');
  },
  seatTribe: () => undefined,
};

describe('a field added to a kind', () => {
  // A table of the test's own, apart from the fields the game's kinds have.
  const table = lineTable([['ExploreArea', 'player', 'point', 'range']], {
    overrides: {},
    names: { ExploreArea: 'revealArea' },
    own: {},
    added: { revealArea: [{ field: 'lasting', value: 'flag', into: 'lasting', default: true }] },
    picks: {},
  });
  const schema = lineSchema(table.fields, table.picks);
  const before = { kind: 'revealArea', seat: 0, area: 'a1' };

  it('reads a line written before the field as one written with its default', () => {
    expect(schema.parse(before)).toEqual(before);
    expect(schema.parse({ ...before, lasting: true })).toEqual(before);
    expect(JSON.stringify(schema.parse({ lasting: true, ...before }))).toBe(JSON.stringify(before));
  });
});

describe('lowering a typed line', () => {
  it('reveals an area that touches the map edge or has no range as that area, not the whole map', () => {
    const scope: LineScope = {
      ...NOTHING,
      places: new Map([['a1', { id: 'a1', kind: 'area', hx: 0, hy: 12, range: 0 }]]),
    };
    expect(lowerResult(scope, { kind: 'revealArea', seat: 0, area: 'a1' }, 'line')).toMatchObject({
      point: { hx: 0, hy: 12 },
      range: 0,
      wholeMap: false,
    });
  });

  it('turns people into an animal or monster, and their own form back into people', () => {
    const scope: LineScope = {
      ...NOTHING,
      groups: new Map([['gp1', { id: 'gp1', kind: 'people' }]]),
      isMonster: (name) => name === 'werewolf',
    };
    expect(
      lowerResult(scope, { kind: 'transformPeople', people: 'gp1', form: 'werewolf' }, 'line'),
    ).toMatchObject({
      opcode: 'TurnHumansIntoAnimals',
      humanId: 1,
      tribe: { ref: 'name', name: 'werewolf' },
      monster: true,
    });
    expect(
      lowerResult(scope, { kind: 'transformPeople', people: 'gp1', form: 'wolves' }, 'line'),
    ).toMatchObject({ opcode: 'TurnHumansIntoAnimals', tribe: { ref: 'name', name: 'wolves' } });
    expect(lowerResult(scope, { kind: 'transformPeople', people: 'gp1', form: 'ownForm' }, 'line')).toEqual({
      opcode: 'TurnAnimalsIntoHumans',
      objectId: 1,
    });
  });
});
