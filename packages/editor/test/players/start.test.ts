import { describe, expect, it } from 'vitest';
import {
  addBan,
  addPaper,
  bannedName,
  bansOf,
  papersOf,
  removeBan,
  removePaper,
  setPaperHouseType,
} from '../../src/players/start.js';
import { PEOPLE } from '../fixtures/people.js';
import { playersScript, seatRow } from '../fixtures/players.js';

describe('papers', () => {
  it('a seat lists its papers in their order; one is added last, renamed and removed by its place', () => {
    let script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] });
    script = addPaper(script, { seat: 0, kind: 'placeAny' });
    script = addPaper(script, { seat: 1, kind: 'placeHouse', houseType: 'well' });
    script = addPaper(script, { seat: 0, kind: 'placeHouse', houseType: 'well' });
    script = setPaperHouseType(script, 2, 'barracks');
    expect(papersOf(script, 0)).toEqual([
      { row: { seat: 0, kind: 'placeAny' }, index: 0 },
      { row: { seat: 0, kind: 'placeHouse', houseType: 'barracks' }, index: 2 },
    ]);
    // A paper that names no house type has none to rename.
    expect(setPaperHouseType(script, 0, 'barracks')).toBe(script);
    expect(removePaper(script, 0).start.papers.map((paper) => paper.seat)).toEqual([1, 0]);
  });
});

describe('map bans', () => {
  it('a ban names its subject by its kind, forbids for the seat and tribe, and is written once', () => {
    const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] });
    const banned = addBan(
      addBan(
        addBan(script, 0, 'viking', 'houseType', 'tower', PEOPLE),
        0,
        'viking',
        'profession',
        'carrier',
        PEOPLE,
      ),
      1,
      'frank',
      'good',
      'sword',
      PEOPLE,
    );
    // A ban leaves out the people of its seat and names another.
    expect(banned.start.bans).toEqual([
      { seat: 0, kind: 'houseType', houseType: 'tower' },
      { seat: 0, kind: 'profession', profession: 'carrier' },
      { seat: 1, tribe: 'frank', kind: 'good', good: 'sword' },
    ]);
    expect(addBan(banned, 0, 'viking', 'profession', 'carrier', PEOPLE)).toBe(banned);
    expect(bansOf(banned, 0).map(({ index }) => index)).toEqual([0, 1]);
    expect(removeBan(banned, 0).start.bans.map((ban) => bannedName(ban, PEOPLE))).toEqual([
      'carrier',
      'sword',
    ]);
  });

  it('a ban of a trade names it as the content plays it: a woman by her sex, every soldier as one', () => {
    const script = playersScript({ seats: [seatRow(0, 'blue')] });
    const banned = ['woman', 'soldier_bow_long', 'soldier_sword_short', 'adult_animal'].reduce(
      (now, job) => addBan(now, 0, 'viking', 'profession', job, PEOPLE),
      script,
    );
    expect(banned.start.bans).toEqual([
      { seat: 0, kind: 'profession', profession: 'civilian', sex: 'female' },
      { seat: 0, kind: 'profession', profession: 'soldier' },
    ]);
    expect(banned.start.bans.map((ban) => bannedName(ban, PEOPLE))).toEqual(['woman', 'soldier_unarmed']);
  });
});
