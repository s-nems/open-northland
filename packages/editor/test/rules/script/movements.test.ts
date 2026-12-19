import type { Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { scriptMovements } from '../../../src/rules/script/movements.js';
import { rulesScript } from '../../fixtures/rules.js';

const GROUP = 'gp200';
/** Where the fixture places the one member of the group. */
const PLACED = { hx: 2, hy: 2 };
const BEACH = { hx: 10, hy: 12 };
const VILLAGE = { hx: 20, hy: 22 };
const PASS = [
  { hx: 5, hy: 5 },
  { hx: 9, hy: 3 },
  { hx: 14, hy: 6 },
];

/** The rules fixture with one rule per list of `actions`, in order, and route `rt1` through the pass. */
function moving(...actions: readonly Rule['actions'][]): ScriptDocument {
  const script = rulesScript();
  return {
    ...script,
    places: [
      ...script.places,
      { id: 'p2', kind: 'point', ...VILLAGE },
      { id: 'rt1', kind: 'route', nodes: PASS },
    ],
    folders: [
      {
        id: 'f1',
        rules: actions.map(
          (lines, at): Rule => ({
            id: `r${at + 1}`,
            active: true,
            require: 'all',
            conditions: [],
            actions: lines,
          }),
        ),
      },
    ],
  };
}

describe('the movements a script orders', () => {
  it('leads a march from where the group is placed, and the next one from where the first ended', () => {
    const moves = scriptMovements(
      moving(
        [{ kind: 'sendGroup', group: GROUP, destination: 'p1' }],
        [{ kind: 'sendGroup', group: GROUP, destination: 'p2' }],
      ),
    );
    expect(moves).toEqual([
      { rule: 'r1', line: 0, walked: true, path: [PLACED, BEACH], origin: 'placed', end: 'stay' },
      { rule: 'r2', line: 0, walked: true, path: [BEACH, VILLAGE], origin: 'line', end: 'stay' },
    ]);
  });

  it('walks a route from its end when the line says so, and a round leaves the group nowhere', () => {
    const moves = scriptMovements(
      moving([
        { kind: 'sendGroup', group: GROUP, destination: 'rt1', fromEnd: true, atEnd: 'loop' },
        { kind: 'teleportPeople', people: GROUP, point: 'p1' },
        { kind: 'sendGroup', group: GROUP, destination: 'p2' },
      ]),
    );
    expect(moves).toEqual([
      {
        rule: 'r1',
        line: 0,
        walked: true,
        path: [PLACED, ...[...PASS].reverse()],
        origin: 'placed',
        end: 'loop',
      },
      // Where the round left the group nothing tells, so the jump draws no way; it places the group again.
      { rule: 'r1', line: 2, walked: true, path: [BEACH, VILLAGE], origin: 'line', end: 'stay' },
    ]);
  });

  it('draws a route whole for a group it cannot place, and nothing for a lone point or an unfilled line', () => {
    const moves = scriptMovements(
      moving([
        { kind: 'sendGroup', group: 'gp999', destination: 'rt1' },
        { kind: 'sendGroup', group: 'gp998', destination: 'p1' },
        { kind: 'sendGroup', group: null, destination: null },
      ]),
    );
    expect(moves).toEqual([{ rule: 'r1', line: 0, walked: true, path: PASS, origin: null, end: 'stay' }]);
  });
});
