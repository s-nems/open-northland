import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type CrewRules, withoutLostCrews } from '../../src/objects/crew.js';
import type { FamilyRules } from '../../src/objects/family.js';
import type { LinkRules } from '../../src/objects/links.js';
import {
  jobAs,
  type PeopleRules,
  type PeopleTrades,
  setIdentity,
  setPeople,
  setSpecies,
  withVehicleType,
} from '../../src/objects/unit-kind.js';
import { JOB_OF, PEOPLE } from '../fixtures/people.js';
import { playersScript, seatRow } from '../fixtures/players.js';

const SOLDIER = 'soldier_unarmed';

type Unit = ScriptDocument['units'][number];

/** A farm employs farmers; a soldier never weds; a civilian holds no armour and takes no body. */
const LINKS: LinkRules = {
  jobOf: JOB_OF,
  building: () => ({ kind: 'work', posts: new Map([['farmer', 2]]) }),
  person: (job) => ({ home: true, work: job === 'farmer' }),
};
const FAMILY: FamilyRules = {
  jobOf: JOB_OF,
  person: (job) => ({ female: job === 'woman', grown: true, fighter: job === SOLDIER }),
};
/** A cart seats two farmers or carriers, a ship one farmer, a boat nobody. */
const CREW: CrewRules = {
  jobOf: JOB_OF,
  vehicle(vehicle) {
    if (vehicle === 'cart') return { seats: 2, admits: (job) => job !== SOLDIER, boarded: false };
    if (vehicle === 'ship') return { seats: 1, admits: (job) => job === 'farmer', boarded: true };
    return undefined;
  },
};
const RULES: PeopleRules = {
  trade: { holds: (job) => job === SOLDIER, takesBody: (job) => job === SOLDIER, people: PEOPLE },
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
    profession: 'carrier',
    crews: { vehicle: 'u5' },
  },
  {
    id: 'u7',
    kind: 'person',
    hx: 9,
    hy: 9,
    seat: 0,
    profession: 'farmer',
    crews: { vehicle: 'u5' },
  },
];
const UNITS: Unit[] = [
  { id: 'u1', kind: 'building', hx: 10, hy: 10, seat: 0, houseType: 'farm', set: 'viking' },
  {
    id: 'u2',
    kind: 'person',
    hx: 2,
    hy: 2,
    seat: 0,
    profession: 'farmer',
    group: 'gp1',
    behavior: ['needsFrozen'],
    work: 'u1',
  },
  { id: 'u3', kind: 'person', hx: 4, hy: 2, seat: 0, profession: 'civilian', sex: 'female' },
  { id: 'u4', kind: 'animal', hx: 6, hy: 6, seat: 'wild', species: 'deer', behavior: ['neverBreeds'] },
];
const scriptOf = () =>
  playersScript({
    seats: [seatRow(0, 'blue')],
    groups: [{ id: 'gp1', kind: 'people' }],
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
    const change = setPeople(scriptOf(), 'u2', 'saracen', SOLDIER, RULES);
    const { work: _, ...rest } = UNITS[1] as Extract<Unit, { kind: 'person' }>;
    expect(change.script.units[1]).toEqual({ ...rest, tribe: 'saracen', profession: 'soldier' });
    expect(change).toMatchObject({ job: SOLDIER, links: ['work'], family: 1 });
    expect(change.script.families).toEqual([]);
  });

  it('makes a person a monster of the species the pair names, with what a monster holds, and back', () => {
    const boss = { ...(UNITS[1] as Extract<Unit, { kind: 'person' }>), hitpoints: 900 };
    const script = { ...scriptOf(), units: UNITS.map((unit) => (unit.id === 'u2' ? boss : unit)) };
    const change = setPeople(script, 'u2', 'weresnake', 'soldier_sword_long', RULES);
    const monster = {
      id: 'u2',
      kind: 'monster',
      hx: 2,
      hy: 2,
      seat: 0,
      species: 'weresnake_bear',
      group: 'gp1',
      behavior: ['needsFrozen'],
      hitpoints: 900,
    };
    expect(change.script.units[1]).toEqual(monster);
    expect(change).toMatchObject({ job: 'soldier_sword_long', links: ['work'], family: 1 });
    expect(change.script.families).toEqual([]);
    // A monster tribe without the form stands as its own species.
    const own = setPeople(change.script, 'u2', 'weresnake', 'farmer', RULES);
    expect(own.script.units[1]).toEqual({ ...monster, species: 'weresnake' });
    const back = setPeople(own.script, 'u2', 'frank', 'farmer', RULES);
    // A farmer takes no body of his own, as the trade rules of the test have it.
    const { species: _, hitpoints: _pool, ...held } = monster;
    expect(back.script.units[1]).toEqual({ ...held, kind: 'person', tribe: 'frank', profession: 'farmer' });
    expect(back).toMatchObject({ job: 'farmer', body: true });
    expect(setPeople(own.script, 'u2', 'wolves', 'adult_animal', RULES).script).toBe(own.script);
  });

  it('gives a person another identity of his people as one change, with what it takes away', () => {
    const script = scriptOf();
    const change = setIdentity(script, 'u2', { profession: 'soldier' }, RULES);
    const { work: _, ...rest } = UNITS[1] as Extract<Unit, { kind: 'person' }>;
    expect(change.script.units[1]).toEqual({ ...rest, profession: 'soldier' });
    expect(change).toMatchObject({ job: SOLDIER, links: ['work'], family: 1 });
    const archer = setIdentity(script, 'u2', { profession: 'soldier', weapon: 'bow_long' }, RULES);
    expect(archer.script.units[1]).toMatchObject({
      profession: 'soldier',
      equipment: { weapon: 'bow_long' },
    });
    // A hero names his people though it is the seat's own.
    const hero = setIdentity(script, 'u3', { profession: 'hero', hero: 'xena' }, RULES);
    expect(hero.script.units[2]).toMatchObject({ tribe: 'viking', profession: 'hero', hero: 'xena' });
    expect(hero.script.units[2]).not.toHaveProperty('sex');
    expect(setIdentity(script, 'u2', { profession: 'alchemist' }, RULES).script).toBe(script);
  });

  it('takes a person off a crew his new trade the vehicle does not take', () => {
    const script = { ...scriptOf(), units: [...UNITS, CART, ...CREWMEN] };
    const change = setPeople(script, 'u7', 'viking', SOLDIER, RULES);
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
