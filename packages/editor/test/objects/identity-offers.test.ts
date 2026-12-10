import { peopleIndex } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { identityOffers, pickedIdentity } from '../../src/objects/identity-offers.js';
import { PEOPLE_TABLE } from '../fixtures/people.js';

/** The fixture's people, of whom the saracens raise grown civilians and long bowmen alone. */
const TABLE = {
  ...PEOPLE_TABLE,
  peoples: PEOPLE_TABLE.peoples.map((row) =>
    row.tribe === 'saracen' ? { ...row, offers: ['civilian', 'woman', 'soldier_bow_long'] } : row,
  ),
};
const PEOPLE = peopleIndex(TABLE);
const VIKINGS = identityOffers(TABLE, PEOPLE, 'viking', ['bjarni']);
const SARACENS = identityOffers(TABLE, PEOPLE, 'saracen', []);

describe('what a people offers a person', () => {
  it('lists its professions, the weapons it binds, its heroes and its civilians', () => {
    expect(VIKINGS.professions.slice(0, 3)).toEqual(['civilian', 'soldier', 'hero']);
    expect(VIKINGS.weapons).toEqual(['sword_short', 'sword_long', 'bow_short', 'bow_long']);
    expect([VIKINGS.unarmed, VIKINGS.civilians.length]).toEqual([true, 6]);
    // Of the heroes its jobs name, those its art draws with their own figure; every one where none is told.
    expect(VIKINGS.heroes).toEqual(['bjarni']);
    expect(identityOffers(TABLE, PEOPLE, 'viking').heroes.length).toBeGreaterThan(1);
    expect(SARACENS).toEqual({
      professions: ['civilian', 'soldier'],
      weapons: ['bow_long'],
      unarmed: false,
      heroes: [],
      civilians: [
        { stage: undefined, sex: undefined },
        { stage: undefined, sex: 'female' },
      ],
    });
  });

  it('offers nothing for a tribe the content has no people row for', () => {
    expect(identityOffers(TABLE, PEOPLE, 'werewolf')).toMatchObject({ professions: [], weapons: [] });
  });
});

describe('a pick of an identity control', () => {
  const girl = { profession: 'civilian', stage: 'child', sex: 'female' } as const;

  it('clears what another profession does not hold and starts it at its first', () => {
    expect(pickedIdentity(girl, { profession: 'carrier' }, VIKINGS)).toEqual({ profession: 'carrier' });
    expect(pickedIdentity(girl, { profession: 'soldier' }, VIKINGS)).toEqual({ profession: 'soldier' });
    expect(pickedIdentity(girl, { profession: 'soldier' }, SARACENS)).toEqual({
      profession: 'soldier',
      weapon: 'bow_long',
    });
    expect(pickedIdentity(girl, { profession: 'hero' }, VIKINGS)).toEqual({
      profession: 'hero',
      hero: 'bjarni',
    });
    expect(
      pickedIdentity({ profession: 'soldier', weapon: 'bow_long' }, { profession: 'civilian' }, VIKINGS),
    ).toEqual({ profession: 'civilian' });
  });

  it('keeps a civilian’s sex through a stage where the people offers both, and takes what it offers otherwise', () => {
    expect(pickedIdentity(girl, { stage: 'baby' }, VIKINGS)).toEqual({
      profession: 'civilian',
      stage: 'baby',
      sex: 'female',
    });
    expect(pickedIdentity(girl, { stage: undefined }, SARACENS)).toEqual({
      profession: 'civilian',
      sex: 'female',
    });
    expect(pickedIdentity({ profession: 'civilian' }, { stage: 'child' }, SARACENS)).toEqual({
      profession: 'civilian',
    });
    expect(pickedIdentity(girl, { sex: undefined }, VIKINGS)).toEqual({
      profession: 'civilian',
      stage: 'child',
    });
  });

  it('arms a soldier with a picked weapon or none, and names a picked hero', () => {
    expect(pickedIdentity({ profession: 'soldier' }, { weapon: 'sword_long' }, VIKINGS)).toEqual({
      profession: 'soldier',
      weapon: 'sword_long',
    });
    expect(
      pickedIdentity({ profession: 'soldier', weapon: 'sword_long' }, { weapon: undefined }, VIKINGS),
    ).toEqual({
      profession: 'soldier',
    });
    expect(pickedIdentity({ profession: 'hero', hero: 'unarmed' }, { hero: 'bjarni' }, VIKINGS)).toEqual({
      profession: 'hero',
      hero: 'bjarni',
    });
  });
});
