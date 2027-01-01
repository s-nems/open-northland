import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { Settler } from '../../src/components/index.js';
import { Simulation } from '../../src/index.js';
import { moveUnit } from '../../src/systems/orders/index.js';
import { placing } from '../fixtures/buildings.js';
import { testContent } from '../fixtures/content.js';
import { ctxOf } from '../fixtures/context.js';
import { grassNodeMap } from '../fixtures/terrain.js';

const content = testContent();

const HEADQUARTERS = 1;
const WOODCUTTER = 1;
const VIKING = 1;
const OWNER = 0;
const MAP_WIDTH = 32;
const MAP_HEIGHT = 24;
const RUN_TICKS = 240;
/** Ticks between the orders that send the walkers across the map and back. */
const ORDER_TICKS = 40;
const CORNERS = [
  { x: 2, y: 2 },
  { x: 28, y: 20 },
] as const;

/** A world whose two walkers are sent between the map's corners every {@link ORDER_TICKS}, letting go
 *  of its step caches after each tick `release` names. */
function runWorld(release: (tick: number) => boolean): Simulation {
  const sim = new Simulation({ seed: 7, content: testContent(), map: grassNodeMap(MAP_WIDTH, MAP_HEIGHT) });
  sim.enqueueSetup({ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 14, y: 10 });
  for (const { x, y } of CORNERS)
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x, y, tribe: VIKING, owner: OWNER });
  sim.step();
  const walkers = [...sim.world.query(Settler)];
  for (let tick = 1; tick <= RUN_TICKS; tick++) {
    if (tick % ORDER_TICKS === 0)
      walkers.forEach((entity, at) => {
        const { x, y } = CORNERS[(at + tick / ORDER_TICKS) % CORNERS.length] ?? CORNERS[0];
        moveUnit(sim.world, ctxOf(sim), { kind: 'moveUnit', entity, x, y });
      });
    sim.step();
    if (release(tick)) sim.releaseStepCaches();
  }
  return sim;
}

describe('step caches', () => {
  it('are made again by the steps after, which run as a world that kept them', () => {
    const kept = runWorld(() => false);
    const released = runWorld((tick) => tick % 3 === 0);
    expect(released.hashState()).toBe(kept.hashState());
    expect(released.snapshot()).toEqual(kept.snapshot());
  });

  it('leave nothing in the sim that keeps a released world in memory', async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    /** A world stepped and read, then dropped; a function of its own, so no local here still names it. */
    const ran = (): WeakRef<object> => {
      const sim = runWorld(() => false);
      sim.snapshot();
      sim.releaseStepCaches();
      return new WeakRef(sim.world);
    };
    const world = ran();
    // A weak reference holds its target until the job that made it ends.
    await new Promise((resolve) => setTimeout(resolve, 0));
    collect();
    expect(world.deref()).toBeUndefined();
  });
});
