import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import type { FamilyRules } from '../../src/objects/family.js';
import type { LinkRules } from '../../src/objects/links.js';
import { type PeopleRules, setPeople, setSpecies, withVehicleType } from '../../src/objects/unit-kind.js';
import { playersScript, seatRow } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];

/** A farm employs farmers; a soldier never weds; a civilian holds no armour and takes no body. */
const LINKS: LinkRules = {
  building: () => ({ kind: 'work', posts: new Map([['farmer', 2]]) }),
  person: (job) => ({ home: true, work: job === 'farmer' }),
};
const FAMILY: FamilyRules = {
  person: (job) => ({ female: job === 'woman', grown: true, fighter: job === 'soldier' }),
};
const RULES: PeopleRules = {
  trade: { holds: (job) => job === 'soldier', takesBody: (job) => job === 'soldier' },
  links: LINKS,
  family: FAMILY,
};
const UNITS: Unit[] = [
  { id: 'u1', kind: 'building', hx: 10, hy: 10, seat: 0, house: 'farm', level: 0 },
  {
    id: 'u2',
    kind: 'person',
    hx: 2,
    hy: 2,
    seat: 0,
    tribe: 'viking',
    job: 'farmer',
    group: 'g1',
    behaviour: 1,
    attachedTo: ['u1'],
  },
  { id: 'u3', kind: 'person', hx: 4, hy: 2, seat: 0, tribe: 'viking', job: 'woman' },
  { id: 'u4', kind: 'animal', hx: 6, hy: 6, seat: 'wild', species: 'deer', behaviour: 2 },
];
const scriptOf = () =>
  playersScript({
    seats: [seatRow(0, 'blue')],
    groups: [{ id: 'g1', kind: 'people', number: 1 }],
    units: UNITS,
    families: [{ kind: 'marry', woman: 'u3', man: 'u2' }],
  });

describe('what a placed unit is', () => {
  it('keeps a person of another people where he is with all that still holds', () => {
    const change = setPeople(scriptOf(), 'u2', 'saracen', 'farmer', RULES);
    expect(change.script.units[1]).toEqual({ ...UNITS[1], tribe: 'saracen' });
    expect(change).toMatchObject({ job: null, equipment: false, body: false, links: [], family: 0 });
    expect(change.script.families).toHaveLength(1);
  });

  it('says what a new trade takes away: the workplace and the marriage the game would no longer take', () => {
    const change = setPeople(scriptOf(), 'u2', 'saracen', 'soldier', RULES);
    const { attachedTo: _, ...rest } = UNITS[1] as Extract<Unit, { kind: 'person' }>;
    expect(change.script.units[1]).toEqual({ ...rest, tribe: 'saracen', job: 'soldier' });
    expect(change).toMatchObject({ job: 'soldier', links: ['work'], family: 1 });
    expect(change.script.families).toEqual([]);
  });

  it('drops the cargo a vehicle of another type does not carry, and keeps an animal’s fields', () => {
    const cart: Extract<Unit, { kind: 'vehicle' }> = {
      id: 'u5',
      kind: 'vehicle',
      hx: 8,
      hy: 8,
      seat: 0,
      tribe: 'viking',
      vehicle: 'cart',
      stock: [
        { good: 'wood', count: 5 },
        { good: 'gold', count: 2 },
      ],
    };
    const ship = withVehicleType(cart, 'ship', new Set(['wood']));
    expect(ship).toEqual({
      unit: { ...cart, vehicle: 'ship', stock: [{ good: 'wood', count: 5 }] },
      dropped: ['gold'],
    });
    const { stock: _, ...empty } = cart;
    expect(withVehicleType(cart, 'boat', undefined).unit).toEqual({ ...empty, vehicle: 'boat' });
    expect(setSpecies(scriptOf(), 'u4', 'bear').units[3]).toEqual({ ...UNITS[3], species: 'bear' });
  });
});
