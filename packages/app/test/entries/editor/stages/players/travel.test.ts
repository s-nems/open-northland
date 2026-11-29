import { playerStep } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { travelTarget } from '../../../../../src/entries/editor/stages/players/travel.js';

const seats = new Set([0, 1, 2]);

describe('travelTarget', () => {
  it("a seat's step lands on the control of its detail that shows it, players added on the list", () => {
    expect(travelTarget(playerStep('colour', { seat: 1 }), seats, null)).toEqual({
      at: 'seat',
      seat: 1,
      key: 'seat.1.colour',
    });
    expect(travelTarget(playerStep('paper', { seat: 2 }), seats, 2)).toEqual({
      at: 'seat',
      seat: 2,
      key: 'papers.add',
    });
    // Undone or redone, adding players lands on the list, not on what the added rows changed.
    expect(travelTarget(playerStep('addPlayers', { count: 4 }), seats, null)).toEqual({ at: 'list' });
    // A seat the step took away has no detail to land on.
    expect(travelTarget(playerStep('addPlayer', { seat: 3 }), seats, 0)).toEqual({ at: 'list' });
  });

  it("a team step lands on the team select of the shown seat, else in the list of teams; a pair's step on the control it changed", () => {
    expect(travelTarget(playerStep('team', { seat: 2 }), seats, null)).toEqual({ at: 'map', team: 2 });
    expect(travelTarget(playerStep('team', { seat: 2 }), seats, 1)).toEqual({ at: 'map', team: 2 });
    expect(travelTarget(playerStep('team', { seat: 2 }), seats, 2)).toEqual({
      at: 'seat',
      seat: 2,
      key: 'seat.2.team',
    });
    expect(travelTarget(playerStep('stance', { from: 2, to: 1 }), seats, null)).toEqual({
      at: 'map',
      from: 2,
      to: 1,
    });
    expect(travelTarget(playerStep('bothWays', { a: 0, b: 2 }), seats, null)).toEqual({
      at: 'map',
      from: 0,
      to: 2,
      key: 'pair.both',
    });
    expect(travelTarget(playerStep('lock', { a: 0, b: 2, kind: 'notChangeable' }), seats, 0)).toEqual({
      at: 'map',
      from: 0,
      to: 2,
      key: 'pair.lock.notChangeable',
    });
  });

  it("a plan's step opens the seat's plan on the line or the control it changed", () => {
    expect(travelTarget(playerStep('task', { seat: 2, number: 3 }), seats, null)).toEqual({
      at: 'plan',
      seat: 2,
      key: 'actions:2:line',
    });
    expect(travelTarget(playerStep('planPost', { seat: 1 }), seats, 1)).toEqual({
      at: 'plan',
      seat: 1,
      key: 'plan.post',
    });
    expect(travelTarget(playerStep('conditionAdd', { seat: 5, number: 1 }), seats, null)).toEqual({
      at: 'list',
    });
  });

  it("another stage's step goes nowhere", () => {
    expect(travelTarget({ key: 'rules.steps.add', params: {} }, seats, null)).toBeNull();
  });
});
