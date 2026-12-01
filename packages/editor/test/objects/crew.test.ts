import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { type CrewRules, crewOf, leaveCrew, seatInCrew, setCrewInside } from '../../src/objects/crew.js';
import { playersScript } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { readonly kind: 'person' }>;

const id = (text: string) => text as UnitId;
const SHIP: Unit = {
  id: id('u1'),
  kind: 'vehicle',
  hx: 2,
  hy: 2,
  seat: 0,
  tribe: 'viking',
  vehicleType: 'ship',
};
const CART: Unit = {
  id: id('u2'),
  kind: 'vehicle',
  hx: 6,
  hy: 2,
  seat: 0,
  tribe: 'viking',
  vehicleType: 'cart',
};
const person = (unit: string, job: string, seat = 0): Person => ({
  id: id(unit),
  kind: 'person',
  hx: 4,
  hy: 4,
  seat,
  tribe: 'viking',
  job,
});
/** A ship seats two of any trade and starts them aboard; a cart seats one carrier beside it. */
const RULES: CrewRules = {
  vehicle: (vehicle) =>
    vehicle === 'ship'
      ? { seats: 2, admits: () => true, boarded: true }
      : vehicle === 'cart'
        ? { seats: 1, admits: (job) => job === 'carrier', boarded: false }
        : undefined,
};
const scriptOf = (units: readonly Unit[]): ScriptDocument => ({ ...playersScript(), units: [...units] });
const crews = (script: ScriptDocument, unit: string) =>
  script.units.find((each): each is Person => each.id === unit && each.kind === 'person')?.crews;

describe('a vehicle’s crew', () => {
  it('seats a person aboard a ship and beside a cart, moves him between crews, and lets him go', () => {
    const script = scriptOf([SHIP, CART, person('u3', 'carrier')]);
    const aboard = seatInCrew(script, id('u3'), id('u1'), RULES);
    if ('refused' in aboard) throw new Error(aboard.refused);
    expect(crews(aboard.script, 'u3')).toEqual({ vehicle: 'u1', inside: true });
    expect(seatInCrew(aboard.script, id('u3'), id('u1'), RULES)).toEqual({ script: aboard.script });
    const carting = seatInCrew(aboard.script, id('u3'), id('u2'), RULES);
    if ('refused' in carting) throw new Error(carting.refused);
    expect(crews(carting.script, 'u3')).toEqual({ vehicle: 'u2' });
    const inside = setCrewInside(carting.script, id('u3'), true);
    expect(crews(inside, 'u3')).toEqual({ vehicle: 'u2', inside: true });
    // Beside the vehicle is the absent flag.
    expect(setCrewInside(inside, id('u3'), false)).toEqual(carting.script);
    expect(setCrewInside(carting.script, id('u3'), false)).toBe(carting.script);
    expect(leaveCrew(carting.script, id('u3')).units).toEqual(script.units);
  });

  it('refuses whom the game would not seat, and names the crewmen of a map it leaves off', () => {
    const script = scriptOf([
      SHIP,
      CART,
      person('u3', 'soldier'),
      person('u4', 'carrier', 1),
      { ...person('u5', 'carrier'), crews: { vehicle: id('u2') } },
      { ...person('u6', 'carrier'), crews: { vehicle: id('u2') } },
      { ...person('u7', 'soldier'), crews: { vehicle: id('u9') } },
    ]);
    expect(seatInCrew(script, id('u3'), id('u2'), RULES)).toEqual({ refused: 'job' });
    expect(seatInCrew(script, id('u4'), id('u1'), RULES)).toEqual({ refused: 'otherOwner' });
    expect(seatInCrew(script, id('u1'), id('u1'), RULES)).toEqual({ refused: 'notPerson' });
    expect(seatInCrew(script, id('u3'), id('u5'), RULES)).toEqual({ refused: 'notVehicle' });
    // The cart's one seat is the first carrier's: the game leaves the second where he stands.
    expect(crewOf(script, id('u2'), RULES).map((member) => [member.person.id, member.refused])).toEqual([
      ['u5', null],
      ['u6', 'full'],
    ]);
    expect(seatInCrew(leaveCrew(script, id('u6')), id('u6'), id('u2'), RULES)).toEqual({ refused: 'full' });
  });
});
