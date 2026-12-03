import type { ScriptDocument } from '@open-northland/map-format';
import { positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createWorldUnits } from '../../../src/editor/view/world-units.js';

type Unit = ScriptDocument['units'][number];

const TOWER: Unit = {
  id: 'u1',
  kind: 'building',
  hx: 10,
  hy: 10,
  seat: 0,
  houseType: 'frank tower',
  set: 'viking',
};
/** An archer the documents stand on the tower's walls, which the world's spawn pushes off them. */
const ON_WALLS: Unit = { id: 'u2', kind: 'person', hx: 10, hy: 11, seat: 0, profession: 'soldier' };
const BESIDE: Unit = { id: 'u3', kind: 'person', hx: 14, hy: 11, seat: 0, profession: 'soldier' };
/** A person of a seat the world leaves out, far from the tower. */
const FAR: Unit = { id: 'u4', kind: 'person', hx: 60, hy: 60, seat: 1, profession: 'soldier' };

const person = (id: number, hx: number, hy: number) => ({
  id,
  components: { Position: positionOfNode(hx, hy), Settler: { tribe: 0 }, Person: { person: true } },
});

const WORLD: WorldSnapshot = {
  tick: 0,
  events: [],
  entities: [
    { id: 1, components: { Position: positionOfNode(10, 10), Building: {} } },
    person(2, BESIDE.hx, BESIDE.hy),
    // The pushed archer, on the free node beside the walls.
    person(3, 11, 12),
    // A person no unit places, as a script's own spawn.
    person(4, 30, 30),
  ],
};

describe('the units of the editor world', () => {
  it('finds a person the spawn pushed off a building as the nearest unit no entity stands on', () => {
    const units = createWorldUnits(() => [TOWER, ON_WALLS, BESIDE, FAR]);
    expect([1, 2, 3, 4].map((id) => units.unitOf(WORLD, id)?.id ?? null)).toEqual(['u1', 'u3', 'u2', null]);
  });

  it('finds a monster as the settler that stands on its node', () => {
    const monster: Unit = { id: 'u5', kind: 'monster', hx: 30, hy: 30, seat: 0, species: 'werewolf' };
    const units = createWorldUnits(() => [TOWER, monster]);
    expect(units.unitOf(WORLD, 4)?.id).toBe('u5');
  });
});
