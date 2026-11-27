import { playerStep } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { travelTarget } from '../../../../../src/entries/editor/stages/players/travel.js';

const seats = new Set([0, 1, 2]);

describe('travelTarget', () => {
  it("a seat's step lands on the row control or detail block that shows it, players added on the list", () => {
    expect(travelTarget(playerStep('colour', { seat: 1 }), seats, 'teams')).toEqual({
      tab: 'roster',
      seat: 1,
      row: 'colour',
    });
    expect(travelTarget(playerStep('paper', { seat: 2 }), seats, 'roster')).toEqual({
      tab: 'roster',
      seat: 2,
      key: 'papers.add',
    });
    // Undone or redone, adding players lands on the list, not on what the added rows changed.
    expect(travelTarget(playerStep('addPlayers', { count: 4 }), seats, 'room')).toEqual({
      tab: 'roster',
      list: true,
    });
    // A seat the step took away has no row to land on.
    expect(travelTarget(playerStep('addPlayer', { seat: 3 }), seats, 'roster')).toEqual({
      tab: 'roster',
      list: true,
    });
  });

  it("a team step lands on the seat's own team select, a pair's step on the control it changed", () => {
    expect(travelTarget(playerStep('team', { seat: 2 }), seats, 'teams')).toEqual({ tab: 'teams', team: 2 });
    expect(travelTarget(playerStep('team', { seat: 2 }), seats, 'roster')).toEqual({
      tab: 'roster',
      seat: 2,
      row: 'team',
    });
    expect(travelTarget(playerStep('stance', { from: 2, to: 1 }), seats, 'teams')).toEqual({
      tab: 'teams',
      from: 2,
      to: 1,
    });
    expect(travelTarget(playerStep('bothWays', { a: 0, b: 2 }), seats, 'teams')).toEqual({
      tab: 'teams',
      from: 0,
      to: 2,
      key: 'pair.both',
    });
    expect(travelTarget(playerStep('lock', { a: 0, b: 2, kind: 'notChangeable' }), seats, 'teams')).toEqual({
      tab: 'teams',
      from: 0,
      to: 2,
      key: 'pair.lock.notChangeable',
    });
  });

  it("a plan's step opens the seat's plan on the line or the control it changed", () => {
    expect(travelTarget(playerStep('task', { seat: 2, number: 3 }), seats, 'roster')).toEqual({
      tab: 'plan',
      seat: 2,
      key: 'actions:2:line',
    });
    expect(travelTarget(playerStep('planPost', { seat: 1 }), seats, 'teams')).toEqual({
      tab: 'plan',
      seat: 1,
      key: 'plan.post',
    });
    expect(travelTarget(playerStep('conditionAdd', { seat: 5, number: 1 }), seats, 'roster')).toEqual({
      tab: 'roster',
      list: true,
    });
  });

  it("another stage's step goes nowhere", () => {
    expect(travelTarget({ key: 'rules.steps.add', params: {} }, seats, 'roster')).toBeNull();
  });
});
