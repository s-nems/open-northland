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
      addBan(addBan(script, 0, 'viking', 'houseType', 'tower'), 0, 'viking', 'job', 'carrier'),
      1,
      'viking',
      'good',
      'sword',
    );
    expect(banned.start.bans).toEqual([
      { seat: 0, tribe: 'viking', kind: 'houseType', houseType: 'tower' },
      { seat: 0, tribe: 'viking', kind: 'job', job: 'carrier' },
      { seat: 1, tribe: 'viking', kind: 'good', good: 'sword' },
    ]);
    expect(addBan(banned, 0, 'viking', 'job', 'carrier')).toBe(banned);
    expect(bansOf(banned, 0).map(({ index }) => index)).toEqual([0, 1]);
    expect(removeBan(banned, 0).start.bans.map(bannedName)).toEqual(['carrier', 'sword']);
  });
});
