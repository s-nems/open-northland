import { existsSync } from 'node:fs';
import { dynamicBlockOverlay, findPath } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realMapPath, realMapWorld } from '../real-map-world.js';

/**
 * A mountain path on wybrzeze_czarow that the original keeps open between stone heaps: the map's own
 * blocking lane leaves a straight way south from node (16, 226). Blocking every heap at its full-grown
 * size, or as its good's first record, closed it and sent soldiers round the mountains.
 */
const MAP_ID = 'wybrzeze_czarow';
const PATH_TOP = { hx: 16, hy: 226 };
const PATH_BOTTOM = { hx: 15, hy: 280 };
/** Nodes a straight walk may take for each row it goes down; the way round the mountains takes several
 *  times more. */
const STRAIGHT_NODES_PER_ROW = 1.5;

describe.runIf(hasRealIr() && existsSync(realMapPath(MAP_ID)))(`${MAP_ID} mountain path`, () => {
  it('leaves a straight way down the path between the stone heaps', async () => {
    const { sim } = await realMapWorld({ mapId: MAP_ID, machineSeats: [], missions: false });
    const { terrain } = sim;
    if (terrain === undefined) throw new Error('expected terrain');
    const route = findPath(
      terrain,
      terrain.nodeAt(PATH_TOP.hx, PATH_TOP.hy),
      terrain.nodeAt(PATH_BOTTOM.hx, PATH_BOTTOM.hy),
      dynamicBlockOverlay(sim.world, { content: sim.content }, terrain),
    );
    expect(route).not.toBeNull();
    expect(route?.length).toBeLessThan((PATH_BOTTOM.hy - PATH_TOP.hy) * STRAIGHT_NODES_PER_ROW);
  });
});
