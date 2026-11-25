import { describe, expect, it } from 'vitest';
import { draft, PERSON, refusalsOf, SEAT, script, terrain, warningsOf } from './fixture.js';

/** The fixture map is 2 x 2 cells, so its lattice ends at node 3. */
const EDGE = 3;
const PAST = 4;

describe('fit stage', () => {
  it('keeps every unit and fish swarm on the lattice of its own terrain', () => {
    const units = [
      { ...PERSON, hx: EDGE, hy: EDGE },
      { ...PERSON, id: 'u2', hx: PAST },
      { ...PERSON, id: 'u3', hy: -1 },
    ];
    const fish = [
      { hx: EDGE, hy: 0, count: 5 },
      { hx: 0, hy: PAST, count: 5 },
    ];
    expect(refusalsOf(draft({ script: script({ units }), terrain: terrain({ fish }) }))).toEqual([
      'fit.offMap @ terrain fish.1',
      'fit.offMap @ script units.1',
      'fit.offMap @ script units.2',
    ]);
  });

  it("keeps the modules' points on the map and their seats among the script's", () => {
    const hero = { job: 'soldier', tribe: 'viking', hitpoints: 10 };
    const placed = [
      { ...hero, seat: 0, x: PAST, y: 1 },
      { ...hero, seat: 5, x: 1, y: 1 },
    ];
    const modules = { heroes: { placed }, deathDrops: { withheldSeats: [0, 6] } };
    expect(refusalsOf(draft({ script: script({ modules }) }))).toEqual([
      'fit.offMap @ script modules.heroes.placed.0',
      'fit.unlistedModuleSeat @ script modules.heroes.placed.1.seat',
      'fit.unlistedModuleSeat @ script modules.deathDrops.withheldSeats.1',
    ]);
  });

  it('only warns of a place outside the map', () => {
    const places = [
      { id: 'p1', kind: 'point', hx: PAST, hy: 0 },
      { id: 'a1', kind: 'area', hx: EDGE, hy: EDGE, range: 40 },
    ];
    const far = draft({ script: script({ places, seats: [SEAT] }) });
    expect(refusalsOf(far)).toEqual([]);
    expect(warningsOf(far)).toEqual(['script.placeOffMap @ script places.0']);
  });
});
