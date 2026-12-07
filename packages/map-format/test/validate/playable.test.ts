import { describe, expect, it } from 'vitest';
import { draft, meta, multiplayerMeta, PERSON, refusalsOf, rule, SEAT, script, subMap } from './fixture.js';

const seat = (number: number, control: string) => ({ ...SEAT, seat: number, control });
const lobby = (offers: object[]) => ({ offers });
const refused = (fields: Record<string, unknown>) =>
  refusalsOf(draft({ script: script(fields), ...('lobby' in fields ? { meta: multiplayerMeta() } : {}) }));

describe('playable stage', () => {
  it('needs a seat a person may take', () => {
    expect(refused({ seats: [seat(0, 'computer')] })).toEqual(['playable.noPersonSeat @ script seats']);
    expect(refused({ seats: [seat(0, 'none')] })).toEqual(['playable.noPersonSeat @ script seats']);
    expect(refused({ seats: [], units: [] })).toEqual(['playable.noPersonSeat @ script seats']);
  });

  it('reads who may take a seat from its lobby row, and from its control only without one', () => {
    const offered = lobby([{ seat: 0, allowed: ['human', 'computer'] }]);
    expect(refused({ seats: [seat(0, 'computer')], lobby: offered })).toEqual([]);
    const machineOnly = lobby([{ seat: 0, allowed: ['computer'] }]);
    expect(refused({ seats: [seat(0, 'human')], lobby: machineOnly })).toEqual([
      'playable.noPersonSeat @ script seats',
    ]);
    expect(refused({ seats: [seat(0, 'none')], lobby: offered })).toEqual([
      'playable.noPersonSeat @ script seats',
    ]);
  });

  it('needs a unit of every seat a person may take, and of no other seat', () => {
    const seats = [seat(0, 'human'), seat(1, 'human'), seat(2, 'computer'), seat(3, 'human')];
    const units = [PERSON, { id: 'u2', kind: 'signpost', hx: 2, hy: 2, seat: 3 }];
    expect(refused({ seats, units })).toEqual(['playable.personSeatWithoutUnit @ script seats.1']);
  });

  it('asks no unit of a seat that never dies or that a rule the game plays gives one', () => {
    const seats = [
      seat(0, 'human'),
      { ...seat(1, 'human'), neverDies: true },
      seat(2, 'human'),
      seat(3, 'human'),
    ];
    const group = { kind: 'transferGroup', group: 'gp1', to: 2 };
    const everything = { kind: 'transferEverything', from: 0, to: 3 };
    const groups = [{ id: 'gp1', kind: 'people' }];
    const folders = (skip: boolean) => [
      {
        id: 'f1',
        rules: [rule('r1', [], [group]), rule('r2', [], [everything], skip ? { skip: true } : {})],
      },
    ];
    expect(refused({ seats, groups, folders: folders(false) })).toEqual([]);
    expect(refused({ seats, groups, folders: folders(true) })).toEqual([
      'playable.personSeatWithoutUnit @ script seats.3',
    ]);
  });

  it('asks nothing of the seats of a sub-map', () => {
    const listed = meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const empty = subMap('s1', { script: script({ seats: [], units: [] }, 's1') });
    expect(refusalsOf(draft({ meta: listed, subMaps: { s1: empty } }))).toEqual([]);
  });
});
