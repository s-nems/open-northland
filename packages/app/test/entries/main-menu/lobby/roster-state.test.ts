import { MAP_TYPE } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  authoredVacantMode,
  claimSeat,
  computerSeats,
  initialRosterState,
  setOpenSeats,
  setSlotColor,
  setVacantMode,
  vacantOffers,
} from '../../../../src/entries/main-menu/lobby/roster-state.js';

const SKIRMISH = [MAP_TYPE.MULTI_PLAYER_FREE];

describe('roster state', () => {
  const players = [
    {
      player: 0,
      type: 'human',
      tribeId: 1,
      colorId: 7,
      claimable: true,
      hidden: false,
      aiAllowed: true,
      noneAllowed: true,
      hasComputerControl: true,
    },
    {
      player: 1,
      type: 'human',
      tribeId: 2,
      colorId: 4,
      claimable: true,
      hidden: false,
      aiAllowed: true,
      noneAllowed: true,
      hasComputerControl: true,
    },
    {
      player: 2,
      type: 'ai',
      tribeId: 4,
      colorId: 9,
      claimable: false,
      hidden: false,
      aiAllowed: true,
      noneAllowed: true,
      hasComputerControl: true,
    },
  ] as const;

  it('hands every free seat a multiplayer map allows to the computer until it is toggled to idle', () => {
    let state = claimSeat(initialRosterState(players, SKIRMISH), 0);
    expect(computerSeats(state, players)).toEqual([1]);
    state = setVacantMode(state, 1, 'idle');
    expect(computerSeats(state, players)).toEqual([]);
  });

  it('leaves the free seats of a story map to its script until the person hands one to the computer', () => {
    let state = claimSeat(initialRosterState(players, [MAP_TYPE.SINGLE_PLAYER_FREE]), 0);
    expect(computerSeats(state, players)).toEqual([]);
    state = setVacantMode(state, 1, 'computer');
    expect(computerSeats(state, players)).toEqual([1]);
  });

  it('sets every open seat at once, where the map offers the choice, and leaves the rest', () => {
    const offered = [
      ...players,
      { ...players[1], player: 3, aiAllowed: false },
      { ...players[1], player: 4 },
    ];
    const seated = claimSeat(initialRosterState(offered, SKIRMISH), 0);
    const hard = setOpenSeats(seated, offered, { mode: 'computer', difficulty: 'hard' });
    expect(computerSeats(hard, offered)).toEqual([1, 4]);
    expect([1, 4].map((player) => hard.difficulties.get(player))).toEqual(['hard', 'hard']);
    const idle = setOpenSeats(hard, offered, { mode: 'idle' });
    expect(computerSeats(idle, offered)).toEqual([]);
    expect(idle.seat).toBe(0);
  });

  it('rejects a colour another slot wears and accepts re-picking your own', () => {
    const state = initialRosterState(players, SKIRMISH);
    expect(setSlotColor(state, 0, 4)).toBeNull(); // slot 1 wears green
    expect(setSlotColor(state, 0, 7)).not.toBeNull(); // own colour, no-op accepted
  });

  it('offers only the vacant modes the map allows, and locks the map computer seat', () => {
    const seat = {
      player: 1,
      type: 'human',
      tribeId: 1,
      colorId: 1,
      claimable: true,
      hidden: false,
      hasComputerControl: true,
    } as const;
    expect(vacantOffers({ ...seat, aiAllowed: true, noneAllowed: true })).toEqual([
      'computer',
      'idle',
      'absent',
    ]);
    expect(vacantOffers({ ...seat, aiAllowed: false, noneAllowed: true })).toEqual(['idle', 'absent']);
    expect(vacantOffers({ ...seat, aiAllowed: true, noneAllowed: false })).toEqual(['computer', 'idle']);
    expect(vacantOffers({ ...seat, aiAllowed: false, noneAllowed: false })).toEqual(['idle']);
    const noIdle = { ...seat, noIdle: true } as const;
    expect(vacantOffers({ ...noIdle, aiAllowed: false, noneAllowed: true })).toEqual(['absent']);
    expect(authoredVacantMode({ ...noIdle, aiAllowed: false, noneAllowed: true })).toBe('absent');
    expect(vacantOffers({ ...noIdle, aiAllowed: true, noneAllowed: true })).toEqual(['computer', 'absent']);
    expect(authoredVacantMode({ ...noIdle, aiAllowed: true, noneAllowed: true })).toBe('computer');
    const computer = { ...seat, type: 'ai', claimable: false, aiAllowed: true, noneAllowed: true } as const;
    expect(vacantOffers(computer)).toEqual(['map-ai']);
  });
});
