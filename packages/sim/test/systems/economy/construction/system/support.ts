export { ctxOf } from '../../../../fixtures/context.js';

import { grassNodeMap as grassMap } from '../../../../fixtures/terrain.js';

export { grassMap };

import { type ContentSet, parseContentSet } from '@open-northland/data';
import {
  addPerson,
  Building,
  Carrying,
  Equipment,
  type EquipmentSlot,
  MISC_EQUIP_SLOTS,
  Position,
  Stockpile,
  UnderConstruction,
} from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import { fx, ONE, type SimEvent, type Simulation } from '../../../../../src/index.js';
import { standingHouse } from '../../../../fixtures/buildings.js';
import { withLooks } from '../../../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../../../fixtures/content.js';

/**
 * Unit + integration tests for the ConstructionSystem - a construction site (`UnderConstruction`) rises to
 * `built = min(builder-work, delivered-material)`, ramping its `Health` with it, and FINISHES (consumes
 * the cost, removes the marker, fills Health, emits `buildingFinished`) the tick its builder work is
 * complete AND every material is present. A free (empty-cost) type finishes at once. A built chained
 * building re-opens as an upgrade site via the `upgradeBuilding` command and rises the same way at the
 * target tier's own cost. WHO hammers/delivers is the AI planner (exercised in the builder end-to-end
 * block below); the unit tests drive `labor` by hand to isolate the system.
 *
 * Content is built with `parseContentSet` (not the shared fixture) so the `construction` cost is explicit
 * and the golden slice - whose buildings carry no cost and are placed already-built - is untouched.
 */

export const VIKING = 1;
export const FRANK = 2;
export const STONE = 1;
export const WOOD = 2;
export const HOUSE = 2; // a residence needing 2× stone + 1× wood to build (3 units → 90 steps)
export const HEADQUARTERS = 1; // free - empty construction cost
/** A workplace whose recipe turns wood into stone: its WOOD is a protected input reserve, its STONE the
 *  finished shelf a builder may still lift - both sides of the fetch reserve rule in one building. */
export const WORKSHOP = 5;
/** A temple that burns wood as its blessing's fuel, its bill taking a unit of it. */
export const TEMPLE = 6;
export const TEMPLE_FUEL_CAPACITY = 5;
export const GRASS = 0;
export const CARRIER = 36; // a job with no harvest atomics - it can only haul a load it already carries
export const BUILDER = 7; // the builder trade (jobtypes.ini type 7); permitted to run the build-house atomic
export const BUILD_HOUSE_ATOMIC = 39; // setatomic 7 39 "..._builder_build_house" (tribetypes.ini)
export const HOUSE_MAX_HP = 100; // the HOUSE fixture's `hitpoints` - small so the ramp is exact-integer to read

// The home level chain - `upgradeTarget`-linked typeIds, each a larger `home` with its own per-tier cost.
export const HOME_L0 = 2; // home level 00, homeSize 1, upgrades by paying L1's cost
export const HOME_L1 = 3; // home level 01, homeSize 2, upgrades by paying L2's cost
export const HOME_L2 = 4; // home level 02, homeSize 3 - top tier in this fixture (no upgradeTarget)

export function constructionContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      tribes: [
        { typeId: VIKING, id: 'viking', kind: 'civilization' },
        { typeId: FRANK, id: 'frank', kind: 'civilization' },
      ],
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
        { typeId: WOOD, id: 'wood' },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: CARRIER, id: 'carrier' },
        // The builder trade: permitted to run the build-house atomic (the data-driven "who constructs"
        // gate the planner reads). No atomic animation is bound, so a build swing takes the default
        // duration - enough to drive the labor loop in the end-to-end test.
        { typeId: BUILDER, id: 'builder', allowedAtomics: [BUILD_HOUSE_ATOMIC] },
      ],
      landscape: [{ typeId: GRASS, id: 'grass', walkable: true, buildable: true }],
      buildings: [
        { typeId: HEADQUARTERS, id: 'headquarters', kind: 'storage' }, // construction defaults to []
        {
          typeId: HOUSE,
          id: 'home_small',
          kind: 'home',
          homeSize: 2,
          // 2× stone + 1× wood - a repeat in the source good-id list encodes the amount.
          construction: [
            { goodType: STONE, amount: 2 },
            { goodType: WOOD, amount: 1 },
          ],
          hitpoints: HOUSE_MAX_HP, // the life pool the ConstructionSystem ramps up as it rises
          // A 2-cell body (anchor + one cell east) - the footprint the render's construction-plot decal
          // washes grey. Inert for the placement/build tests here (they bypass collision); read only by
          // constructionPlots below.
          footprint: {
            blocked: [
              { dx: 0, dy: 0 },
              { dx: 2, dy: 0 },
            ],
          },
        },
        {
          typeId: WORKSHOP,
          id: 'work_mason',
          kind: 'workplace',
          produces: [STONE],
          recipes: [{ inputs: [{ goodType: WOOD, amount: 1 }], outputs: [{ goodType: STONE, amount: 1 }] }],
          stock: [
            { goodType: WOOD, capacity: 10 },
            { goodType: STONE, capacity: 10 },
          ],
          // Its own trade builds (like real content's joiner and armorer), so an `assignWorker` into this
          // slot is what posts a builder to a foundation of it.
          workers: [{ jobType: BUILDER, count: 1 }],
          construction: [{ goodType: STONE, amount: 2 }],
        },
        {
          typeId: TEMPLE,
          id: 'work_temple',
          kind: 'workplace',
          prayerSite: 'temple',
          stock: [{ goodType: WOOD, capacity: TEMPLE_FUEL_CAPACITY }],
          construction: [
            { goodType: STONE, amount: 2 },
            { goodType: WOOD, amount: 1 },
          ],
        },
      ],
    }),
  );
}

/** A fully-built building of any type at a tile, holding the given stock. */
export function builtBuildingAt(
  sim: Simulation,
  buildingType: number,
  x: number,
  y: number,
  stock: Array<[number, number]> = [],
  level = 0,
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, buildingType, VIKING), built: ONE, level });
  sim.world.add(e, Stockpile, { amounts: new Map(stock) });
  return e;
}

/**
 * A home level chain: three `upgradeTarget`-linked `home` typeIds of rising `homeSize`, each carrying
 * the cost to BUILD that tier. An upgrade (the `upgradeBuilding` command) pays the TARGET tier's own
 * cost: upgrading a built L0 costs HOME_L1's 2 stone. HOME_L2 is the top (no `upgradeTarget`), so it
 * never upgrades.
 */
export function levelChainContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
        { typeId: WOOD, id: 'wood' },
      ],
      jobs: [{ typeId: 0, id: 'idle' }],
      landscape: [{ typeId: GRASS, id: 'grass', walkable: true, buildable: true }],
      buildings: [
        {
          typeId: HOME_L0,
          id: 'home_level_00',
          kind: 'home',
          homeSize: 1,
          construction: [{ goodType: STONE, amount: 1 }],
          upgradeTarget: HOME_L1,
          // Takes a garrison too, so the chain covers what an upgrade does to a raised alarm.
          shelterCapacity: 1,
        },
        {
          typeId: HOME_L1,
          id: 'home_level_01',
          kind: 'home',
          homeSize: 2,
          construction: [{ goodType: STONE, amount: 2 }],
          upgradeTarget: HOME_L2,
        },
        // Top tier: bigger, and its own (relevant only to a direct from-scratch placement) cost.
        {
          typeId: HOME_L2,
          id: 'home_level_02',
          kind: 'home',
          homeSize: 3,
          construction: [{ goodType: WOOD, amount: 1 }],
        },
      ],
    }),
  );
}

/** Place a fully-BUILT home of the given tier holding the given stock (the upgrade-materials sink). */
export function placeBuiltHome(
  sim: Simulation,
  buildingType: number,
  level: number,
  stock: Record<number, number> = {},
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, buildingType, VIKING), built: ONE, level });
  sim.world.add(e, Stockpile, {
    amounts: new Map<number, number>(Object.entries(stock).map(([g, n]) => [Number(g), n])),
  });
  return e;
}

export function upgradedEvents(sim: Simulation): readonly SimEvent[] {
  return sim.events.current().filter((ev) => ev.kind === 'buildingUpgraded');
}

/** Place an under-construction building (`built = 0`, labor 0) holding the given starting materials. */
export function placeSite(sim: Simulation, buildingType: number, stock: Record<number, number> = {}): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
  sim.world.add(e, Building, {
    ...standingHouse(sim.content, buildingType, VIKING),
    built: fx.fromInt(0),
    level: 0,
  });
  sim.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  sim.world.add(e, Stockpile, {
    amounts: new Map<number, number>(Object.entries(stock).map(([g, n]) => [Number(g), n])),
  });
  return e;
}

/** Fully hammer a site - the by-hand stand-in for the build swings a real builder runs, so a unit test
 *  can isolate the ConstructionSystem's completion logic from the planner. */
export function fullyHammer(sim: Simulation, site: Entity): void {
  sim.world.mut(site, UnderConstruction).labor = ONE;
}

export function finishedEvents(sim: Simulation): readonly SimEvent[] {
  return sim.events.current().filter((ev) => ev.kind === 'buildingFinished');
}

/** An under-construction site placed at a given tile (empty hold - accumulates deliveries). */
export function siteAt(sim: Simulation, buildingType: number, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, {
    ...standingHouse(sim.content, buildingType, VIKING),
    built: fx.fromInt(0),
    level: 0,
  });
  sim.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  sim.world.add(e, Stockpile, { amounts: new Map<number, number>() });
  return e;
}

/** A builder settler placed at a tile. */
export function builderAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: BUILDER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  return e;
}

/** A carrier already holding the load a producing workplace would have handed it. */
export function loadedCarrierAt(
  sim: Simulation,
  x: number,
  y: number,
  goodType: number,
  amount: number,
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: CARRIER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Carrying, { goodType, amount });
  return e;
}

/** The level chain plus the hauling + hammering trades - the delivery/e2e twin of
 *  {@link levelChainContent} (an upgrade site needs a builder's swings, like any site). */
export function levelChainWithCarrier(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
        { typeId: WOOD, id: 'wood' },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: CARRIER, id: 'carrier' },
        { typeId: BUILDER, id: 'builder', allowedAtomics: [BUILD_HOUSE_ATOMIC] },
      ],
      landscape: [{ typeId: GRASS, id: 'grass', walkable: true, buildable: true }],
      buildings: [
        {
          typeId: HOME_L0,
          id: 'home_level_00',
          kind: 'home',
          homeSize: 1,
          construction: [{ goodType: STONE, amount: 1 }],
          upgradeTarget: HOME_L1,
        },
        {
          typeId: HOME_L1,
          id: 'home_level_01',
          kind: 'home',
          homeSize: 2,
          construction: [{ goodType: STONE, amount: 2 }],
          upgradeTarget: HOME_L2,
        },
        {
          typeId: HOME_L2,
          id: 'home_level_02',
          kind: 'home',
          homeSize: 3,
          construction: [{ goodType: WOOD, amount: 1 }],
        },
      ],
    }),
  );
}

export const TOOL_IRON = 9; // an iron tool good added to the construction content: work factor 175
export const BUILDER_GENERAL_TRACK = 1; // factor 5, the shipped builder rate

/** The construction content plus an iron tool good and the builder's general experience track. */
export function tooledBuilderContent(): ContentSet {
  const base = constructionContent();
  return {
    ...base,
    goods: [
      ...base.goods,
      {
        typeId: TOOL_IRON,
        id: 'tool_iron',
        weight: 1,
        atomics: {},
        productionInputs: [],
        classification: { producedOnMap: false, producedInHouse: true, inputGood: false },
        equip: { category: 'tool', wears: true, productionBonusPct: 70, workFactorPct: 175, uses: 100 },
      },
    ],
    jobExperience: [
      {
        typeId: BUILDER_GENERAL_TRACK,
        id: 'builder_general',
        jobType: BUILDER,
        goodTypes: [],
        experienceFactor: 5,
        baseRepeatCounter: 10,
      },
    ],
  };
}

/** A builder holding `xp` on its general track and, when given, a fresh `tool`. */
export function builderWith(sim: Simulation, opts: { xp: number; tool: number | null }): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
  addPerson(
    sim.world,
    e,
    {
      tribe: VIKING,
      jobType: BUILDER,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    },
    { experience: new Map(opts.xp > 0 ? [[BUILDER_GENERAL_TRACK, opts.xp]] : []) },
  );
  if (opts.tool !== null) {
    sim.world.add(e, Equipment, {
      boots: null,
      tool: { goodType: opts.tool, degreeOfUse: fx.fromInt(0) },
      weapon: null,
      armor: null,
      misc: new Array<EquipmentSlot | null>(MISC_EQUIP_SLOTS).fill(null),
    });
  }
  return e;
}
