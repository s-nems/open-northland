import { describe, expect, it } from 'vitest';
import type { Command } from '../../../../src/core/commands/index.js';
import { Simulation } from '../../../../src/index.js';
import { DEFAULT_BUILD_ORDER, scoutModule } from '../../../../src/systems/computer-player/index.js';
import { baselessSignpostTarget } from '../../../../src/systems/computer-player/scout/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  CIVILIST,
  collectModule,
  ctxOf,
  MILL_TYPE,
  placeResources,
  SCOUT,
  SEAT,
  spawnMen,
  VIKING,
  WOOD,
  WOOD_HARVEST,
} from '../support.js';

/** The signposts of a seat with no base: its first site draws on the nearest deposits alone. */

const SITE = { x: 20, y: 16 };

/** A seat with a mill site and four men, its only wood `distance` nodes east of the site. */
function baselessSeat(distance: number): Simulation {
  const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(192, 64) });
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  spawnMen(sim, 4, CIVILIST);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, MILL_TYPE, VIKING),
    ...SITE,
    owner: SEAT,
    underConstruction: true,
  });
  placeResources(sim, [{ x: SITE.x + distance, y: SITE.y, good: WOOD, harvest: WOOD_HARVEST }]);
  sim.step();
  return sim;
}

function scoutHires(sim: Simulation): Command[] {
  return [...collectModule.run(sim.world, ctxOf(sim), SEAT)].filter(
    (c) => c.kind === 'setJob' && c.jobType === SCOUT,
  );
}

describe('signposts of a seat with no base', () => {
  it('hires one scout who carries posts toward a deposit past the goods search range', () => {
    const sim = baselessSeat(120);
    const [hire, ...rest] = scoutHires(sim);
    expect(rest).toEqual([]);
    if (hire === undefined) throw new Error('no scout hired');
    sim.enqueueSetup(hire);
    sim.step();
    expect(scoutHires(sim)).toEqual([]); // the one scout keeps the job

    const orders = scoutModule(DEFAULT_BUILD_ORDER).run(sim.world, ctxOf(sim), SEAT);
    expect(orders).toEqual([expect.objectContaining({ kind: 'placeSignpost' })]);
  });

  it('keeps every man on the site when the deposit lies inside the goods search range', () => {
    const sim = baselessSeat(30);
    expect(baselessSignpostTarget(sim.world, ctxOf(sim), SEAT)).toBeNull();
    expect(scoutHires(sim)).toEqual([]);
  });
});
