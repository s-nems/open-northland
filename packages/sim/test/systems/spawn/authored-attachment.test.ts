import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  JobAssignment,
  ProductionCounters,
  productionCountOf,
  Residence,
  Settler,
  WALK_RANGE_NODES,
  WorkFlag,
} from '../../../src/components/index.js';
import type { Command } from '../../../src/core/commands/index.js';
import { type Entity, Simulation } from '../../../src/index.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { gatherPick } from '../../fixtures/production-counters.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/**
 * A decoded map's `attachtohouse`, applied as the settler spawns: it moves into the home and takes the post
 * standing on each anchor half-cell the verb names.
 */

const VIKING = 1;
const SMITH = 5;
const COLLECTOR = 6;
const CARRIER = 8;
/** The civilian, the profession a child holds, and the job of a boy it folds into. */
const CIVILIAN = 9;
const CHILD_MALE = 4;
const HOME = 2;
const SMITHY = 3;
const CHAPEL = 4;
const YARD = 5;
const FORGE = 6;
const SWORD = 2;
const SPEAR = 3;
const WOOD_HARVEST_ATOMIC = 24;

/** Far enough apart that a confined civilian's walk range cannot reach across. */
const NEAR_X = 4;
const FAR_X = NEAR_X + 2 * WALK_RANGE_NODES;

function attachContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        {
          typeId: 1,
          id: 'wood',
          atomics: { harvest: WOOD_HARVEST_ATOMIC },
          gathering: { bioLandscape: true },
        },
        { typeId: SWORD, id: 'sword' },
        { typeId: SPEAR, id: 'spear' },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: SMITH, id: 'smith' },
        { typeId: COLLECTOR, id: 'collector', allowedAtomics: [WOOD_HARVEST_ATOMIC] },
        { typeId: CARRIER, id: 'carrier' },
        { typeId: CIVILIAN, id: 'civilian' },
        { typeId: CHILD_MALE, id: 'child_male', plays: { profession: CIVILIAN, stage: 'child' } },
      ],
      buildings: [
        { typeId: HOME, id: 'home', kind: 'home', homeSize: 1 },
        // The carrier slot every real workplace offers - the demotion an authored post must never take.
        {
          typeId: SMITHY,
          id: 'smithy',
          kind: 'workplace',
          workers: [
            { jobType: SMITH, count: 2 },
            { jobType: CARRIER, count: 2 },
          ],
        },
        // The `frank church` shape: a workplace kind that employs nobody.
        { typeId: CHAPEL, id: 'chapel', kind: 'workplace' },
        // A collector post, so an authored gatherer can be both flag-capable and employable.
        { typeId: YARD, id: 'yard', kind: 'storage', workers: [{ jobType: COLLECTOR, count: 1 }] },
        // Two products, so a hire has one to start on and one to leave stopped.
        {
          typeId: FORGE,
          id: 'forge',
          kind: 'workplace',
          workers: [{ jobType: SMITH, count: 3 }],
          produces: [SWORD, SPEAR],
          recipes: [SWORD, SPEAR].map((goodType) => ({
            inputs: [],
            outputs: [{ goodType, amount: 1 }],
            ticks: 10,
          })),
        },
      ],
      landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
    }),
  );
}

type SpawnFields = Omit<Extract<Command, { kind: 'spawnSettler' }>, 'kind'>;

/** A world with signpost confinement on, like every playable world, then one building and the settlers. */
function attachWorld(building: { type: number; x: number }, ...spawns: SpawnFields[]): Simulation {
  const sim = new Simulation({
    seed: 1,
    content: attachContent(),
    map: grassNodeMap(FAR_X + 8, 8),
  });
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, building.type, VIKING),
    x: building.x,
    y: 2,
    owner: 0,
    force: true,
  });
  for (const spawn of spawns) sim.enqueueSetup({ kind: 'spawnSettler', ...spawn });
  sim.run(1);
  return sim;
}

const settler = (jobType: number, x: number, extra: Partial<SpawnFields> = {}): SpawnFields => ({
  jobType,
  x,
  y: 2,
  tribe: VIKING,
  owner: 0,
  ...extra,
});

const only = (sim: Simulation, component: Parameters<Simulation['world']['query']>[0]): Entity => {
  const [first, ...rest] = [...sim.world.query(component)];
  if (first === undefined || rest.length > 0) throw new Error('expected exactly one match');
  return first;
};

const settlers = (sim: Simulation): Entity[] => [...sim.world.query(Settler)];

describe('authored attachtohouse on spawn', () => {
  it('moves the settler into the home standing on the named anchor', () => {
    const sim = attachWorld({ type: HOME, x: NEAR_X }, settler(SMITH, 0, { home: { x: NEAR_X, y: 2 } }));
    const house = only(sim, Building);
    expect(sim.world.get(settlers(sim)[0] as Entity, Residence).home).toBe(house);
  });

  it('posts the settler to the workplace on the named anchor, keeping its own trade', () => {
    const sim = attachWorld(
      { type: SMITHY, x: NEAR_X },
      settler(SMITH, 0, { workplace: { x: NEAR_X, y: 2 } }),
    );
    const smithy = only(sim, Building);
    const e = settlers(sim)[0] as Entity;
    expect(sim.world.get(e, JobAssignment).workplace).toBe(smithy);
    expect(sim.world.get(e, Settler).jobType).toBe(SMITH);
  });

  // 32 of the corpus's 180 resolvable attachments sit outside their settler's walk range; the spawn
  // posts them all the same.
  it('attaches a target outside the settler’s walk range', () => {
    const sim = attachWorld(
      { type: SMITHY, x: FAR_X },
      settler(SMITH, NEAR_X, { workplace: { x: FAR_X, y: 2 } }),
    );
    expect(sim.world.get(settlers(sim)[0] as Entity, JobAssignment).workplace).toBe(only(sim, Building));
  });

  it('leaves the settler unposted rather than demoting it when its trade’s slots are full', () => {
    const sim = attachWorld(
      { type: SMITHY, x: NEAR_X },
      ...[0, 1, 3].map((x) => settler(SMITH, x, { workplace: { x: NEAR_X, y: 2 } })),
    );
    const posted = settlers(sim).filter((e) => sim.world.has(e, JobAssignment));
    expect(posted).toHaveLength(2); // the type's two smith slots
    // The third smith stays a smith rather than taking one of the two free carrier slots.
    for (const e of settlers(sim)) expect(sim.world.get(e, Settler).jobType).toBe(SMITH);
  });

  it('starts a posted worker on the product its map names, and on the first one without a usable name', () => {
    const at = { x: NEAR_X, y: 2 };
    const sim = attachWorld(
      { type: FORGE, x: NEAR_X },
      settler(SMITH, 0, { workplace: { ...at, product: SPEAR } }),
      settler(SMITH, 1, { workplace: { ...at, product: 1 } }), // wood, which the forge does not make
      settler(SMITH, 3, { workplace: at }),
    );
    const made = settlers(sim).map((e) =>
      [SWORD, SPEAR].filter((good) => productionCountOf(sim.world.tryGet(e, ProductionCounters), good) > 0),
    );
    expect(made).toEqual([[SPEAR], [SWORD], [SWORD]]);
  });

  // Employment retires the work flag a bound gatherer no longer works, and with it the counters its
  // authored `setproducedgood` would set.
  it('retires an employed gatherer’s work flag, and with it the authored gather pick', () => {
    const sim = attachWorld(
      { type: YARD, x: NEAR_X },
      settler(COLLECTOR, 0, { gatherGood: 1 }),
      settler(COLLECTOR, 1, { gatherGood: 1, workplace: { x: NEAR_X, y: 2 } }),
    );
    const [unposted, posted] = settlers(sim) as [Entity, Entity];
    expect(gatherPick(sim, unposted)).toBe(1);
    expect(sim.world.has(posted, JobAssignment)).toBe(true);
    expect(sim.world.has(posted, WorkFlag)).toBe(false);
    expect(sim.world.has(posted, ProductionCounters)).toBe(false);
  });
});
