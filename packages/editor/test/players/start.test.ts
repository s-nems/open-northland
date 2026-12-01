import { describe, expect, it } from 'vitest';
import {
  addBan,
  addPaper,
  papersOf,
  removeBan,
  removePaper,
  setPaperHouse,
} from '../../src/players/start.js';
import { playersScript, seatRow } from '../fixtures/players.js';

describe('papers', () => {
  it('a seat lists its papers in their order; one is added last, renamed and removed by its place', () => {
    let script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] });
    script = addPaper(script, { seat: 0, kind: 'placeAny' });
    script = addPaper(script, { seat: 1, kind: 'placeHouse', house: 'well' });
    script = addPaper(script, { seat: 0, kind: 'placeHouse', house: 'well' });
    script = setPaperHouse(script, 2, 'barracks');
    expect(papersOf(script, 0)).toEqual([
      { row: { seat: 0, kind: 'placeAny' }, index: 0 },
      { row: { seat: 0, kind: 'placeHouse', house: 'barracks' }, index: 2 },
    ]);
    // A paper that names no house has none to rename.
    expect(setPaperHouse(script, 0, 'barracks')).toBe(script);
    expect(removePaper(script, 0).start.papers.map((paper) => paper.seat)).toEqual([1, 0]);
  });
});

describe('map bans', () => {
  it('a ban forbids for the seat and tribe; one over a row that forbade nothing replaces it', () => {
    const allowed = { seat: 0, tribe: 'viking', kind: 'houseType', name: 'tower', allowed: true };
    const script = playersScript({
      seats: [seatRow(0, 'blue')],
      start: { papers: [], permissions: [allowed], weather: [] },
    });
    const banned = addBan(addBan(script, 0, 'viking', 'houseType', 'tower'), 0, 'viking', 'job', 'carrier');
    expect(banned.start.permissions).toEqual([
      { ...allowed, allowed: false },
      { seat: 0, tribe: 'viking', kind: 'job', name: 'carrier', allowed: false },
    ]);
    expect(addBan(banned, 0, 'viking', 'job', 'carrier')).toBe(banned);
    expect(removeBan(banned, 0).start.permissions.map((row) => row.name)).toEqual(['carrier']);
  });
});
