import { describe, expect, it } from 'vitest';
import {
  lockOn,
  setLock,
  setStance,
  setTeam,
  stanceOf,
  teamChange,
  teamsOf,
} from '../../src/players/relations.js';
import { playersScript, seatRow } from '../fixtures/players.js';

const COLOURS = ['blue', 'red', 'yellow', 'cyan', 'green', 'purple'];
const seats = (count: number) =>
  Array.from({ length: count }, (_, seat) => seatRow(seat, COLOURS[seat] ?? 'grey'));
const friends = (a: number, b: number) => [
  { from: a, to: b, stance: 'friend' },
  { from: b, to: a, stance: 'friend' },
];

describe('teams', () => {
  it('read back as the largest sets of seats friendly both ways, numbered by their lowest seat', () => {
    const script = playersScript({
      seats: seats(6),
      relations: [
        ...friends(3, 4),
        ...friends(3, 5),
        ...friends(4, 5),
        ...friends(0, 2),
        // One way only, and toward a seat the roster lacks: no team.
        { from: 1, to: 2, stance: 'friend' },
        ...friends(1, 9),
      ],
    });
    expect(teamsOf(script)).toEqual([
      [0, 2],
      [3, 4, 5],
    ]);
  });

  it('a seat friendly with two seats that are not friends joins the lower one', () => {
    const script = playersScript({ seats: seats(3), relations: [...friends(0, 1), ...friends(0, 2)] });
    expect(teamsOf(script)).toEqual([[0, 1]]);
  });

  it('joining writes friendly both ways with the mates and hostile with the team left', () => {
    const start = playersScript({ seats: seats(4), relations: friends(0, 1) });
    const moved = setTeam(start, 'scenario', 1, [2]);
    expect(teamsOf(moved)).toEqual([[1, 2]]);
    expect([stanceOf(moved, 0, 1), stanceOf(moved, 1, 0)]).toEqual(['enemy', 'enemy']);
    // A scenario leaves the seat's other pairs as they were.
    expect(stanceOf(moved, 1, 3)).toBe('neutral');
  });

  it('a change of the relations names the teams it made and broke up, and whether a team took another number', () => {
    expect(teamChange([[1, 2]], [[0, 2]])).toEqual({ formed: [[0, 2]], broken: [[1, 2]], renumbered: false });
    expect(
      teamChange(
        [[1, 2]],
        [
          [0, 3],
          [1, 2],
        ],
      ),
    ).toEqual({ formed: [[0, 3]], broken: [], renumbered: true });
    // A team that took a player in grew; the team that player left broke up.
    expect(
      teamChange(
        [
          [0, 2],
          [1, 3],
        ],
        [[0, 2, 3]],
      ),
    ).toEqual({ formed: [[0, 2, 3]], broken: [[1, 3]], renumbered: false });
  });

  it('a skirmish writes hostile between players of different teams', () => {
    const script = setTeam(playersScript({ seats: seats(4) }), 'skirmish', 0, [1]);
    expect(teamsOf(script)).toEqual([[0, 1]]);
    expect([stanceOf(script, 0, 2), stanceOf(script, 3, 0), stanceOf(script, 1, 2)]).toEqual([
      'enemy',
      'enemy',
      'neutral',
    ]);
  });
});

describe('stances and locks', () => {
  it('a stance goes one way or both, and the rows stay one per direction in order', () => {
    const script = playersScript({ seats: seats(3) });
    const one = setStance(script, 2, 0, 'neutral', false);
    expect(one.relations).toEqual([{ from: 2, to: 0, stance: 'neutral' }]);
    const both = setStance(one, 2, 0, 'friend', true);
    expect(both.relations).toEqual(friends(0, 2));
    expect(setStance(both, 0, 2, 'friend', true)).toBe(both);
  });

  it('a lock belongs to the pair whichever way it is named', () => {
    const script = setLock(playersScript({ seats: seats(3) }), 'hide', 2, 1, true);
    expect(script.relationLocks).toEqual([{ kind: 'hide', a: 1, b: 2 }]);
    expect(lockOn(script, 'hide', 1, 2)).toBe(true);
    const both = setLock(script, 'notChangeable', 0, 1, true);
    expect(both.relationLocks.map((lock) => lock.kind)).toEqual(['notChangeable', 'hide']);
    expect(setLock(both, 'hide', 1, 2, false).relationLocks).toEqual([{ kind: 'notChangeable', a: 0, b: 1 }]);
  });
});
