import { peopleIndex } from '@open-northland/data';
import type { Person, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  figureOfPair,
  figureOfSeat,
  figureWith,
  identityOf,
  jobOfIdentity,
  jobOfPerson,
  pairOfFigure,
  pairOfUnit,
  personAs,
  placedAs,
  unitOnSeat,
} from '../../src/objects/played.js';
import { PEOPLE_TABLE } from '../fixtures/people.js';

type Unit = ScriptDocument['units'][number];

/** The fixture's people, of whom the saracens raise civilians alone and bind no weapon. */
const PEOPLE = peopleIndex({
  ...PEOPLE_TABLE,
  classes: PEOPLE_TABLE.classes.filter((row) => row.tribe !== 'saracen'),
  peoples: PEOPLE_TABLE.peoples.map((row) =>
    row.tribe === 'saracen' ? { ...row, offers: ['civilian', 'woman'] } : row,
  ),
});
const AT = { id: 'u1', hx: 2, hy: 2, seat: 0 } as const;
const person = (fields: Partial<Person> & Pick<Person, 'profession'>): Person => ({
  ...AT,
  kind: 'person',
  ...fields,
});
const ARCHER = person({ profession: 'soldier', equipment: { weapon: 'bow_long', armor: 'mail' } });
const NOBODY: Person = { ...AT, kind: 'person', noPeople: true };

describe('the job a person is played as', () => {
  it('reads an identity off a placed person, his weapon off his equipment', () => {
    expect(identityOf(ARCHER)).toMatchObject({ profession: 'soldier', weapon: 'bow_long' });
    expect(identityOf(NOBODY)).toBeUndefined();
  });

  it('names the job of a trade, a stage, a sex, a class and a hero, and none the content lacks', () => {
    const jobOf = jobOfPerson(PEOPLE);
    expect(
      [
        person({ profession: 'carrier' }),
        person({ profession: 'civilian', sex: 'female' }),
        person({ profession: 'civilian', stage: 'child' }),
        person({ profession: 'soldier' }),
        ARCHER,
        person({ tribe: 'frank', profession: 'hero', hero: 'bjarni' }),
        person({ profession: 'alchemist' }),
        NOBODY,
      ].map(jobOf),
    ).toEqual([
      'carrier',
      'woman',
      'child_male',
      'soldier_unarmed',
      'soldier_bow_long',
      'hero_sword_bjarni',
      undefined,
      undefined,
    ]);
  });

  it('names a class by the weapon alone where the people named binds none', () => {
    const archer = { profession: 'soldier', weapon: 'bow_long' };
    expect(jobOfIdentity(archer, PEOPLE, 'saracen')).toBe('soldier_bow_long');
    expect(jobOfIdentity({ profession: 'soldier', weapon: 'club' }, PEOPLE, 'viking')).toBeUndefined();
  });
});

describe('the tribe and job of a figure', () => {
  it("plays a figure that names no people as its seat's, and a monster as its species", () => {
    expect(pairOfFigure({ profession: 'carrier' }, 'viking', PEOPLE)).toEqual({
      tribe: 'viking',
      job: 'carrier',
    });
    expect(pairOfFigure({ tribe: 'frank', profession: 'carrier' }, 'viking', PEOPLE)).toEqual({
      tribe: 'frank',
      job: 'carrier',
    });
    expect(pairOfFigure({ species: 'weresnake_bear' }, 'viking', PEOPLE)).toEqual({
      tribe: 'weresnake',
      job: 'soldier_sword_long',
    });
  });

  it('gives the pair a people does not offer all the same, and none for what the content lacks', () => {
    expect(pairOfFigure({ tribe: 'saracen', profession: 'druid' }, 'viking', PEOPLE)).toEqual({
      tribe: 'saracen',
      job: 'druid',
    });
    expect(pairOfFigure({ profession: 'carrier' }, undefined, PEOPLE)).toBeUndefined();
    expect(pairOfFigure({ profession: 'alchemist' }, 'viking', PEOPLE)).toBeUndefined();
    expect(pairOfFigure({ species: 'dragon' }, 'viking', PEOPLE)).toBeUndefined();
  });

  it('reads a placed person and a placed monster alike', () => {
    expect(pairOfUnit(ARCHER, 'viking', PEOPLE)).toEqual({ tribe: 'viking', job: 'soldier_bow_long' });
    expect(pairOfUnit({ ...AT, kind: 'monster', species: 'werewolf' }, 'viking', PEOPLE)).toEqual({
      tribe: 'werewolf',
      job: 'soldier_unarmed',
    });
    expect(pairOfUnit(NOBODY, 'viking', PEOPLE)).toBeUndefined();
  });
});

describe('the figure of a tribe and job', () => {
  const named = (tribe: string, job: string, seatTribe: string | undefined = 'viking') =>
    figureOfPair({ tribe, job }, seatTribe, PEOPLE);

  it("leaves out the seat's own people, names another, and names a hero's always", () => {
    expect(named('viking', 'woman')).toEqual({ profession: 'civilian', sex: 'female' });
    expect(named('frank', 'woman')).toEqual({ tribe: 'frank', profession: 'civilian', sex: 'female' });
    expect(named('viking', 'soldier_bow_long')).toEqual({ profession: 'soldier', weapon: 'bow_long' });
    expect(named('viking', 'hero_sword_bjarni')).toEqual({
      tribe: 'viking',
      profession: 'hero',
      hero: 'bjarni',
    });
  });

  it('names a monster by the species of its form, and by its own where the form is none of its', () => {
    expect(named('weresnake', 'soldier_sword_long')).toEqual({ species: 'weresnake_bear' });
    expect(named('weresnake', 'carrier')).toEqual({ species: 'weresnake' });
    expect(named('werewolf', 'soldier_unarmed')).toEqual({ species: 'werewolf' });
  });

  it('names a person his people does not offer, and nobody for an animal, a lost tribe or a lost job', () => {
    expect(named('saracen', 'druid')).toEqual({ tribe: 'saracen', profession: 'druid' });
    expect(named('saracen', 'soldier_bow_long')).toEqual({
      tribe: 'saracen',
      profession: 'soldier',
      weapon: 'bow_long',
    });
    expect(named('wolves', 'adult_animal')).toBeUndefined();
    expect(named('goth', 'carrier')).toBeUndefined();
    expect(named('viking', 'alchemist')).toBeUndefined();
  });

  it('keeps the other half through a pick of a people or a trade, and starts a people at a grown man', () => {
    const smith = { profession: 'smith' } as const;
    expect(figureWith(smith, { tribe: 'frank' }, 'viking', PEOPLE)).toEqual({ tribe: 'frank', ...smith });
    expect(figureWith({ tribe: 'frank', ...smith }, { job: 'druid' }, 'viking', PEOPLE)).toEqual({
      tribe: 'frank',
      profession: 'druid',
    });
    expect(figureWith(undefined, { tribe: 'frank' }, 'viking', PEOPLE)).toEqual({
      tribe: 'frank',
      profession: 'civilian',
    });
    expect(figureWith({ species: 'weresnake_bear' }, { tribe: 'viking' }, 'viking', PEOPLE)).toEqual({
      profession: 'soldier',
      weapon: 'sword_long',
    });
    // Before its seat is picked a figure names no people, which a hero cannot do.
    expect(figureWith(undefined, { job: 'woman' }, undefined, PEOPLE)).toEqual({
      profession: 'civilian',
      sex: 'female',
    });
    expect(figureWith(undefined, { job: 'hero_sword_bjarni' }, undefined, PEOPLE)).toBeUndefined();
    expect(figureWith(smith, { job: 'alchemist' }, 'viking', PEOPLE)).toBeUndefined();
  });
});

describe('a figure and a unit on a seat', () => {
  it("drop a people named once it is the seat's own, and a hero keeps his", () => {
    const frank = { tribe: 'frank', profession: 'smith' };
    expect(figureOfSeat(frank, 'frank')).toEqual({ profession: 'smith' });
    expect(figureOfSeat(frank, 'viking')).toBe(frank);
    const hero = { tribe: 'frank', profession: 'hero', hero: 'bjarni' };
    expect(figureOfSeat(hero, 'frank')).toBe(hero);
    const monster = { species: 'werewolf' };
    expect(figureOfSeat(monster, 'frank')).toBe(monster);
  });

  it('keep the people a unit was of under another owner, named only where it is not the owner’s', () => {
    const smith = person({ profession: 'smith' });
    expect(unitOnSeat(smith, 'viking', 'frank')).toEqual({ ...smith, tribe: 'viking' });
    expect(unitOnSeat(smith, 'viking', 'viking')).toBe(smith);
    expect(unitOnSeat(person({ tribe: 'frank', profession: 'smith' }), 'viking', 'frank')).toEqual(smith);
    const hero = person({ tribe: 'viking', profession: 'hero', hero: 'bjarni' });
    expect(unitOnSeat(hero, 'viking', 'viking')).toBe(hero);
    expect(unitOnSeat(NOBODY, 'viking', 'frank')).toBe(NOBODY);
    const cart: Extract<Unit, { kind: 'vehicle' }> = { ...AT, kind: 'vehicle', vehicleType: 'cart' };
    expect(unitOnSeat(cart, 'viking', 'frank')).toEqual({ ...cart, tribe: 'viking' });
    // A seat that changes its people takes those who name none with it.
    expect(unitOnSeat(smith, undefined, 'frank')).toBe(smith);
  });

  it('place a soldier with the weapon of his class in hand, and a monster as a unit of its own kind', () => {
    expect(placedAs({ tribe: 'frank', job: 'soldier_bow_long' }, 0, 'viking', PEOPLE)).toEqual({
      kind: 'person',
      seat: 0,
      tribe: 'frank',
      profession: 'soldier',
      equipment: { weapon: 'bow_long' },
    });
    expect(placedAs({ tribe: 'weresnake', job: 'soldier_unarmed' }, 0, 'viking', PEOPLE)).toEqual({
      kind: 'monster',
      seat: 0,
      species: 'weresnake',
    });
    expect(placedAs({ tribe: 'wolves', job: 'adult_animal' }, 0, 'viking', PEOPLE)).toBeUndefined();
  });

  it('give a person another pair, his weapon changed for the class’s and his other goods kept', () => {
    expect(personAs(ARCHER, { tribe: 'viking', job: 'soldier_sword_short' }, 'viking', PEOPLE)).toEqual({
      ...ARCHER,
      equipment: { weapon: 'sword_short', armor: 'mail' },
    });
    const { equipment: _, ...bare } = ARCHER;
    expect(personAs(ARCHER, { tribe: 'frank', job: 'woman' }, 'viking', PEOPLE)).toEqual({
      ...bare,
      tribe: 'frank',
      profession: 'civilian',
      sex: 'female',
      equipment: { armor: 'mail' },
    });
    expect(personAs(ARCHER, { tribe: 'werewolf', job: 'soldier_unarmed' }, 'viking', PEOPLE)).toBeUndefined();
  });
});
