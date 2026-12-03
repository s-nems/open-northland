// @vitest-environment jsdom

import type { Ban } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../editor/test/fixtures/players.js';
import { type Lift, lifts } from '../../../../src/editor/stages/players/bans.js';
import {
  DETAIL_TAB,
  openDetailTab,
  openPlayersStage,
  selectSeat,
  shown,
  usePlayersStageDom,
} from '../../support/players-stage.js';

const OWN = 'viking';
const lift = (fields: Pick<Lift, 'kind' | 'name'> & { readonly tribe?: string }): Lift => ({
  rule: 'r1',
  tribe: undefined,
  ...fields,
});

describe('a lift of a map ban', () => {
  it('lifts a ban of the same people, a ban or a figure without one being of the seat’s', () => {
    const own: Ban = { seat: 0, kind: 'houseType', houseType: 'bakery' };
    const other: Ban = { ...own, tribe: 'frank' };
    const named = lift({ kind: 'houseType', tribe: OWN, name: 'bakery' });
    expect([lifts(named, own, OWN), lifts(named, other, OWN)]).toEqual([true, false]);
    expect(lifts(lift({ kind: 'houseType', tribe: 'frank', name: 'bakery' }), other, OWN)).toBe(true);
    expect(lifts(lift({ kind: 'good', tribe: OWN, name: 'bakery' }), own, OWN)).toBe(false);

    const smith: Ban = { seat: 0, kind: 'profession', profession: 'smith' };
    const ofSeat = lift({ kind: 'profession', name: { profession: 'smith' } });
    expect([lifts(ofSeat, smith, OWN), lifts(ofSeat, { ...smith, tribe: 'frank' }, OWN)]).toEqual([
      true,
      false,
    ]);
  });

  it('lifts the soldier’s ban whatever class it names, and a civilian’s only of the same stage and sex', () => {
    const soldier: Ban = { seat: 0, kind: 'profession', profession: 'soldier' };
    const archer = lift({ kind: 'profession', name: { profession: 'soldier', weapon: 'bow_long' } });
    expect(lifts(archer, soldier, OWN)).toBe(true);
    const woman: Ban = { seat: 0, kind: 'profession', profession: 'civilian', sex: 'female' };
    const man = lift({ kind: 'profession', name: { profession: 'civilian' } });
    expect([lifts(man, woman, OWN), lifts(archer, woman, OWN)]).toEqual([false, false]);
    // A monster takes up no profession.
    expect(lifts(lift({ kind: 'profession', name: { species: 'werewolf' } }), soldier, OWN)).toBe(false);
  });
});

describe('„Zakazy mapy”', () => {
  usePlayersStageDom();

  it('names the soldier’s ban as every class of his, and another people’s ban with the people', async () => {
    const bans = [
      { seat: 0, kind: 'profession', profession: 'soldier' },
      { seat: 0, tribe: 'frank', kind: 'profession', profession: 'civilian', sex: 'female' },
    ];
    await openPlayersStage(
      { seats: [seatRow(0, 'blue')], start: { papers: [], bans, weather: [] } },
      'skirmish',
    );
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    expect([shown('bans.profession.0'), shown('bans.profession.1')]).toEqual([
      'Żołnierz (każda klasa)',
      'Kobieta [plemię: Frank]',
    ]);
  });
});
