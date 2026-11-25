import { describe, expect, it } from 'vitest';
import { draft, meta, PERSON, refusalsOf, SEAT, script, subMap } from './fixture.js';

const seat = (number: number, type: string) => ({ ...SEAT, seat: number, type });
const lobby = (offers: object[]) => ({ offers, hidden: [], fixedColours: false, unparsed: [] });
const refused = (fields: Record<string, unknown>) => refusalsOf(draft({ script: script(fields) }));

describe('playable stage', () => {
  it('needs a seat a person may take', () => {
    expect(refused({ seats: [seat(0, 'computer')] })).toEqual(['playable.noPersonSeat @ script seats']);
    expect(refused({ seats: [seat(0, 'none')] })).toEqual(['playable.noPersonSeat @ script seats']);
    expect(refused({ seats: [] })).toEqual(['playable.noPersonSeat @ script seats']);
  });

  it('reads who may take a seat from its lobby row, and from its type only without one', () => {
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

  it('asks nothing of the seats of a sub-map', () => {
    const listed = meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const empty = subMap('s1', { script: script({ seats: [], units: [] }, 's1') });
    expect(refusalsOf(draft({ meta: listed, subMaps: { s1: empty } }))).toEqual([]);
  });
});
