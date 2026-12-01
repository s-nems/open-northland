import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { type CrewRules, withoutLostCrews } from '../../src/objects/crew.js';
import type { FamilyRules } from '../../src/objects/family.js';
import type { LinkRules } from '../../src/objects/links.js';
import {
  jobAs,
  type PeopleRules,
  type PeopleTrades,
  setPeople,
  setSpecies,
  withVehicleType,
} from '../../src/objects/unit-kind.js';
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
/** A cart seats two farmers or carriers, a ship one farmer, a boat nobody. */
const CREW: CrewRules = {
  vehicle(vehicle) {
    if (vehicle === 'cart') return { seats: 2, admits: (job) => job !== 'soldier', boarded: false };
    if (vehicle === 'ship') return { seats: 1, admits: (job) => job === 'farmer', boarded: true };
    return undefined;
  },
};
const RULES: PeopleRules = {
  trade: { holds: (job) => job === 'soldier', takesBody: (job) => job === 'soldier' },
  links: LINKS,
  family: FAMILY,
  crew: CREW,
};
const CART: Extract<Unit, { kind: 'vehicle' }> = {
  id: 'u5',
  kind: 'vehicle',
  hx: 8,
  hy: 8,
  seat: 0,
  tribe: 'viking',
  vehicleType: 'cart',
  stock: [
    { good: 'wood', amount: 5 },
    { good: 'gold', amount: 2 },
    { good: 'stone', amount: 4 },
  ],
};
/** The cart's crew: a carrier, then a farmer. */
const CREWMEN: Unit[] = [
  {
    id: 'u6',
    kind: 'person',
    hx: 9,
    hy: 8,
    seat: 0,
    tribe: 'viking',
    job: 'carrier',
    crews: { vehicle: 'u5' },
  },
  {
    id: 'u7',
    kind: 'person',
    hx: 9,
    hy: 9,
    seat: 0,
    tribe: 'viking',
    job: 'farmer',
    crews: { vehicle: 'u5' },
  },
];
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
    behavior: ['needsFrozen'],
    work: 'u1',
  },
  { id: 'u3', kind: 'person', hx: 4, hy: 2, seat: 0, tribe: 'viking', job: 'woman' },
  { id: 'u4', kind: 'animal', hx: 6, hy: 6, seat: 'wild', species: 'deer', behavior: ['neverBreeds'] },
];
const scriptOf = () =>
  playersScript({
    seats: [seatRow(0, 'blue')],
    groups: [{ id: 'g1', kind: 'people', number: 1 }],
    units: UNITS,
    families: [{ kind: 'couple', woman: 'u3', man: 'u2' }],
  });

/** Vikings take up farming, Saracens do not; both raise a hero of their own; the dragon is a monster. */
const TRADES: PeopleTrades = {
  monster: (tribe) => (tribe === 'dragon' ? 'soldier_unarmed' : undefined),
  offers: (tribe, job) =>
    job === 'woman' ||
    job === 'civilian' ||
    (tribe === 'viking' ? job === 'farmer' || job === 'bjarni' : job === 'hatschi'),
  grown: (female) => (female ? 'woman' : 'civilian'),
  female: (job) => job === 'woman' || job === 'xena',
};

describe('what a placed unit is', () => {
  it('keeps a trade the new people offers, a monster’s one trade, else the grown stage of his sex', () => {
    expect(jobAs('farmer', 'viking', TRADES)).toBe('farmer');
    expect(jobAs('farmer', 'saracen', TRADES)).toBe('civilian');
    expect(jobAs('bjarni', 'saracen', TRADES)).toBe('civilian');
    expect(jobAs('xena', 'saracen', TRADES)).toBe('woman');
    expect(jobAs('woman', 'dragon', TRADES)).toBe('soldier_unarmed');
  });

  it('keeps a person of another people where he is with all that still holds', () => {
    const change = setPeople(scriptOf(), 'u2', 'saracen', 'farmer', RULES);
    expect(change.script.units[1]).toEqual({ ...UNITS[1], tribe: 'saracen' });
    expect(change).toMatchObject({ job: null, equipment: false, body: false, links: [], family: 0 });
    expect(change.script.families).toHaveLength(1);
  });

  it('says what a new trade takes away: the workplace and the marriage the game would no longer take', () => {
    const change = setPeople(scriptOf(), 'u2', 'saracen', 'soldier', RULES);
    const { work: _, ...rest } = UNITS[1] as Extract<Unit, { kind: 'person' }>;
    expect(change.script.units[1]).toEqual({ ...rest, tribe: 'saracen', job: 'soldier' });
    expect(change).toMatchObject({ job: 'soldier', links: ['work'], family: 1 });
    expect(change.script.families).toEqual([]);
  });

  it('takes a person off a crew his new trade the vehicle does not take', () => {
    const script = { ...scriptOf(), units: [...UNITS, CART, ...CREWMEN] };
    const change = setPeople(script, 'u7', 'viking', 'soldier', RULES);
    expect(change.crew).toBe(true);
    expect(change.script.units.find((unit) => unit.id === 'u7')).not.toHaveProperty('crews');
  });

  it('stows of the cargo what another type carries and has room for, and keeps the crew it seats', () => {
    const ship = withVehicleType(CART, 'ship', { room: 7, goods: new Set(['wood', 'stone']) });
    expect(ship).toEqual({
      unit: {
        ...CART,
        vehicleType: 'ship',
        stock: [
          { good: 'wood', amount: 5 },
          { good: 'stone', amount: 2 },
        ],
      },
      dropped: [
        { good: 'gold', amount: 2 },
        { good: 'stone', amount: 2 },
      ],
    });
    const { stock: _, ...empty } = CART;
    expect(withVehicleType(CART, 'boat', undefined).unit).toEqual({ ...empty, vehicleType: 'boat' });

    const before = { ...scriptOf(), units: [...UNITS, CART, ...CREWMEN] };
    const at = (type: string) => ({
      ...before,
      units: before.units.map((unit) => (unit.id === 'u5' ? { ...CART, vehicleType: type } : unit)),
    });
    // The ship takes a farmer only; the boat seats nobody.
    expect(withoutLostCrews(before, at('ship'), CREW).lost).toEqual(['u6']);
    expect(withoutLostCrews(before, at('boat'), CREW).lost).toEqual(['u6', 'u7']);
    expect(withoutLostCrews(before, at('cart'), CREW).script).toEqual(at('cart'));
    expect(setSpecies(scriptOf(), 'u4', 'bear').units[3]).toEqual({ ...UNITS[3], species: 'bear' });
  });
});
