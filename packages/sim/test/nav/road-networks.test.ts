import { describe, expect, it } from 'vitest';
import { latticeOffsetFloor } from '../../src/nav/terrain/index.js';
import { NO_ROAD_NETWORK, RoadNetworks } from '../../src/nav/terrain/road-networks.js';

const WIDTH = 19;
const HEIGHT = 23;

describe('road networks', () => {
  it('merges two networks when a lay bridges them, and widens the bounding box', () => {
    const networks = new RoadNetworks(WIDTH, HEIGHT);
    const west = [2, 3, 4].map((x) => 10 * WIDTH + x);
    const east = [6, 7, 8].map((x) => 10 * WIDTH + x);
    for (const node of [...west, ...east]) networks.add(node);
    const westLabel = networks.networkOf(west[0] ?? 0);
    expect(networks.networkOf(east[0] ?? 0)).not.toBe(westLabel);
    // East of x = 4 lies outside the west network's box, so the east end is a column's gap away.
    expect(networks.gapTo(westLabel, 8, 10)).toBe(latticeOffsetFloor(4, 0));

    networks.add(10 * WIDTH + 5);
    for (const node of [...west, ...east]) expect(networks.networkOf(node)).toBe(westLabel);
    expect(networks.gapTo(westLabel, 8, 10)).toBe(0);
    expect(networks.networkOf(0)).toBe(NO_ROAD_NETWORK);
  });
});
