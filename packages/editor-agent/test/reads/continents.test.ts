import { GROUND_LAND, GROUND_WATER, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { continentLabels, groundLatticeOf, groundTable } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { groundRules } from '../../../editor/src/terrain/ground-rules.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../../editor/test/support/ground.js';
import { RULED_SIZE, ruledMap } from '../../../editor/test/support/ruled-map.js';
import { continentsOf } from '../../src/reads/continents.js';

const NODE_WIDTH = RULED_SIZE.width * HALF_CELLS_PER_CELL;
const NODE_HEIGHT = RULED_SIZE.height * HALF_CELLS_PER_CELL;

/** The continents of the ruled map: meadow and mud west of its shore column, water east of it. */
function ruledContinents() {
  const { terrain } = ruledMap(groundRules(GROUND_VIEW, GROUND_TRANSITIONS)).model.main;
  const ground = { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB };
  const { kinds } = groundLatticeOf(terrain.width, terrain.height, ground, groundTable(GROUND_VIEW));
  const labels = continentLabels(kinds, NODE_WIDTH, NODE_HEIGHT);
  return { kinds, labels, continents: continentsOf(kinds, labels, NODE_WIDTH, NODE_HEIGHT) };
}

describe('the continents of a lattice', () => {
  it('splits the ruled map into its land and its sea, largest first, each node counted once', () => {
    const { labels, continents } = ruledContinents();
    expect(continents.map(({ kind, compass }) => ({ kind, compass }))).toEqual([
      { kind: 'land', compass: 'middle' },
      { kind: 'water', compass: 'east' },
    ]);
    const labelled = Array.from(labels).filter((label) => label !== 0).length;
    expect(continents.reduce((sum, continent) => sum + continent.nodes, 0)).toBe(labelled);
    const [land, sea] = continents;
    expect(land?.box.minHx).toBe(0);
    expect(sea?.box.maxHx).toBe(NODE_WIDTH - 1);
    expect((land?.centre.hx ?? 0) < (sea?.box.minHx ?? 0)).toBe(true);
  });

  it('puts each centre on a node of its own continent, inside its box', () => {
    const { labels, continents } = ruledContinents();
    for (const { label, centre, box } of continents) {
      expect(labels[centre.hy * NODE_WIDTH + centre.hx]).toBe(label);
      expect(centre.hx >= box.minHx && centre.hx <= box.maxHx).toBe(true);
      expect(centre.hy >= box.minHy && centre.hy <= box.maxHy).toBe(true);
    }
  });

  it('takes the centre of a ring off its lake, onto the ring', () => {
    const side = 12;
    const rim = 3;
    const kinds = Array.from({ length: side * side }, (_, node) => {
      const hx = node % side;
      const hy = Math.floor(node / side);
      const inside = hx >= rim && hx < side - rim && hy >= rim && hy < side - rim;
      return inside ? GROUND_WATER : GROUND_LAND;
    });
    const labels = continentLabels(kinds, side, side);
    const ring = continentsOf(kinds, labels, side, side).find((continent) => continent.kind === 'land');
    expect(ring).toBeDefined();
    const { hx = 0, hy = 0 } = ring?.centre ?? {};
    expect(kinds[hy * side + hx]).toBe(GROUND_LAND);
  });
});
