import { describe, expect, it } from 'vitest';
import {
  AiControl,
  Carrying,
  COMPUTER_MODULE_IDS,
  computerModuleEnables,
  Health,
  IdleStand,
  LostWay,
  Owner,
  Palisade,
  PickupClaim,
  Position,
  ResourceFootprint,
  SiteAssignment,
  Stockpile,
  SupplyRun,
  UnderConstruction,
  WallFoundation,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, Simulation } from '../../../src/index.js';
import { positionOfNode } from '../../../src/nav/halfcell.js';
import { dropGroundPile } from '../../../src/systems/settlers/atomics/effects/goods/piles.js';
import { CUT_OFF_CHECK_TICKS } from '../../../src/systems/settlers/drives/cut-off.js';
import {
  IDLE_REPLAN_PERIOD_TICKS,
  idleReplanDue,
} from '../../../src/systems/settlers/planner/idle-replan.js';
import { grassCellMap } from '../../fixtures/terrain.js';
import {
  builderAt,
  builtBuildingAt,
  constructionContent,
  HEADQUARTERS,
  HOUSE,
  STONE,
  siteAt,
  WOOD,
} from '../economy/construction/system/support.js';
import { stampPost } from './support.js';

/**
 * A builder, the stores of its material and the signpost network between them and its site. Goods are
 * found by a terrain search of 20 tiles from where the builder stands, or under the posts of a group that
 * search catches; its walks reach 25 tiles, or a caught group's cover; posts link under 20 tiles, so a post
 * 18 tiles from the next joins its group and one 36 tiles away does not. Tile coords, all on one row.
 */

const P0 = 0;
const FOE = 1;
const VIKING = 1;
const WALL_GFX = 691;
const ROW = 2;
const STORE_X = 12;
/** Sees the store, and catches the island post with its walks but not with its goods search. */
const BUILDER_X = 26;
/** Sees the store and the island post both, so the island store is found through the post. */
const BETWEEN_X = 30;
/** A post the builder catches whose cover holds the island site, out of the store's reach. */
const ISLAND_POST_X = 46;
const ISLAND_SITE_X = 50;
/** A store under the island post, farther from the builder than the first store. */
const ISLAND_STORE_X = 54;
/** Past the walk range of the store and of every post. */
const FAR_SITE_X = 60;
/** Ample for the builder's walk to the island site at a builder's pace, about 16 ticks a tile. */
const WALK_THERE_TICKS = 600;
/** Posts under the link range from the store to the island post. */
const CHAIN = [10, 28, ISLAND_POST_X];

function world(siteX: number): { sim: Simulation; builder: Entity; site: Entity } {
  const { sim, builder } = scene(siteX === FAR_SITE_X ? STORE_X + 2 : BUILDER_X);
  return { sim, builder, site: placeSite(sim, siteX) };
}

function scene(builderX: number): { sim: Simulation; builder: Entity } {
  const sim = new Simulation({ seed: 3, content: constructionContent(), map: grassCellMap(128, 8) });
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  sim.step();
  const store = builtBuildingAt(sim, HEADQUARTERS, STORE_X, ROW, [
    [STONE, 10],
    [WOOD, 10],
  ]);
  sim.world.add(store, Owner, { player: P0 });
  const builder = builderAt(sim, builderX, ROW);
  sim.world.add(builder, Owner, { player: P0 });
  return { sim, builder };
}

function placeSite(sim: Simulation, x: number): Entity {
  const site = siteAt(sim, HOUSE, x, ROW);
  sim.world.add(site, Owner, { player: P0 });
  return site;
}

/** A wall foundation at tile `x`, the site an enemy can hold off the builders. */
function placeFoundation(sim: Simulation, x: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(ROW) });
  sim.world.add(e, Owner, { player: P0 });
  sim.world.add(e, Palisade, {
    gfxIndex: WALL_GFX,
    tribe: VIKING,
    built: fx.fromInt(0),
    walk: [{ dx: 0, dy: 0 }],
    placementWalk: [{ dx: 0, dy: 0 }],
    construction: [{ goodType: STONE, amount: 2 }],
    repairPerStrike: 1,
    reservation: null,
    gate: null,
  });
  sim.world.add(e, Health, { hitpoints: 1, max: 100 });
  sim.world.add(e, Stockpile, { amounts: new Map() });
  sim.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  sim.world.add(e, WallFoundation, {});
  return e;
}

function lostNotesOver(sim: Simulation, builder: Entity, ticks: number): number {
  let notes = 0;
  for (let t = 0; t < ticks; t++) {
    sim.step();
    for (const ev of sim.events.current()) if (ev.kind === 'settlerLost' && ev.entity === builder) notes++;
  }
  return notes;
}

function fetching(sim: Simulation, builder: Entity): boolean {
  return sim.world.has(builder, SupplyRun) || sim.world.has(builder, Carrying);
}

function cutOff(sim: Simulation, builder: Entity): boolean {
  return sim.world.tryGet(builder, LostWay)?.cutOff === true;
}

/** Whether the builder's lost mark stands nearer the first store than the island site, in tiles. */
function nearerToStore(sim: Simulation, builder: Entity): boolean {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('expected a mapped sim');
  const x = terrain.xOf(sim.world.get(builder, LostWay).goal) / 2;
  return Math.abs(x - STORE_X) < Math.abs(x - ISLAND_SITE_X);
}

describe('a builder whose site the signpost network keeps from its material', () => {
  it('fetches nothing it could not carry to the site and is never told it is lost', () => {
    const { sim, builder, site } = world(ISLAND_SITE_X);
    stampPost(sim, ISLAND_POST_X, ROW);
    let fetched = false;
    for (let t = 0; t < WALK_THERE_TICKS + 2 * CUT_OFF_CHECK_TICKS; t++) {
      sim.step();
      fetched ||= fetching(sim, builder);
    }
    expect(fetched).toBe(false);
    // Material beyond the posts is the site's shortage, not a lost builder: the store is out of reach.
    expect(sim.world.has(builder, LostWay)).toBe(false);
    expect(sim.constructionSupply(site)).toMatchObject({
      kind: 'short',
      shortfalls: [
        { goodType: STONE, held: false },
        { goodType: WOOD, held: false },
      ],
    });
  });

  it('builds once a post chain links the store to the site', () => {
    const { sim, builder, site } = world(ISLAND_SITE_X);
    stampPost(sim, ISLAND_POST_X, ROW);
    for (let t = 0; t < WALK_THERE_TICKS + 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    expect(fetching(sim, builder)).toBe(false);

    for (const x of CHAIN.slice(0, -1)) stampPost(sim, x, ROW);
    expect(sim.constructionSupply(site)).toMatchObject({
      kind: 'short',
      shortfalls: [{ held: true }, { held: true }],
    });
    const delivered = (): boolean => (sim.world.tryGet(site, Stockpile)?.amounts.size ?? 0) > 0;
    for (let t = 0; t < 40 * CUT_OFF_CHECK_TICKS && !delivered(); t++) sim.step();
    expect(delivered()).toBe(true);
    expect(sim.world.has(builder, LostWay)).toBe(false);
  });
});

describe('a builder between a store and a site on the two banks of a river', () => {
  it('fetches nothing across the water, and the site reads its material as out of reach', () => {
    // The store and the site lie 12 tiles apart on the two banks, 20 tile rows above the ford the
    // builder starts on: inside each other's range, but the walk between them is the long way round.
    const RIVER_X = 20;
    const FORD_ROW = 39;
    const BANK_ROW = FORD_ROW - 20;
    const map = grassCellMap(40, FORD_ROW + 1);
    const sim = new Simulation({ seed: 3, content: constructionContent(), map });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    // The river: a wall of rock three nodes wide down to the ford row.
    for (let hy = 0; hy < 2 * FORD_ROW; hy++) {
      const rock = sim.world.create();
      sim.world.add(rock, Position, positionOfNode(2 * RIVER_X, hy));
      sim.world.add(rock, ResourceFootprint, {
        walk: [
          { dx: -1, dy: 0 },
          { dx: 0, dy: 0 },
          { dx: 1, dy: 0 },
        ],
        build: [],
        work: [],
      });
    }
    const store = builtBuildingAt(sim, HEADQUARTERS, RIVER_X - 6, BANK_ROW, [
      [STONE, 10],
      [WOOD, 10],
    ]);
    sim.world.add(store, Owner, { player: P0 });
    const builder = builderAt(sim, RIVER_X, FORD_ROW);
    sim.world.add(builder, Owner, { player: P0 });
    const site = siteAt(sim, HOUSE, RIVER_X + 6, BANK_ROW);
    sim.world.add(site, Owner, { player: P0 });
    let fetched = false;
    for (let t = 0; t < WALK_THERE_TICKS; t++) {
      sim.step();
      fetched ||= fetching(sim, builder);
    }
    expect(fetched).toBe(false);
    expect(sim.constructionSupply(site)).toMatchObject({
      kind: 'short',
      shortfalls: [
        { goodType: STONE, held: false },
        { goodType: WOOD, held: false },
      ],
    });
  });
});

describe('a builder whose nearest store cannot serve its site', () => {
  it("fetches from a farther store that can, inside the site's signpost group", () => {
    const { sim, builder } = scene(BETWEEN_X);
    const site = placeSite(sim, ISLAND_SITE_X);
    stampPost(sim, ISLAND_POST_X, ROW);
    const island = builtBuildingAt(sim, HEADQUARTERS, ISLAND_STORE_X, ROW, [
      [STONE, 10],
      [WOOD, 10],
    ]);
    sim.world.add(island, Owner, { player: P0 });
    let source: Entity | null | undefined;
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS && source === undefined; t++) {
      sim.step();
      source = sim.world.tryGet(builder, PickupClaim)?.source;
    }
    expect(source).toBe(island);
    const delivered = (): boolean => (sim.world.tryGet(site, Stockpile)?.amounts.size ?? 0) > 0;
    for (let t = 0; t < WALK_THERE_TICKS * 2 && !delivered(); t++) sim.step();
    expect(delivered()).toBe(true);
    expect(sim.world.has(builder, LostWay)).toBe(false);
  });
});

describe('a builder whose only site lies beyond every signpost', () => {
  it('is marked lost at the cut-off check', () => {
    const { sim, builder } = world(FAR_SITE_X);
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    expect(fetching(sim, builder)).toBe(false);
    expect(cutOff(sim, builder)).toBe(true);
    // The store is in reach and the site is not: the mark points at the site.
    expect(nearerToStore(sim, builder)).toBe(false);
  });

  it('is not marked, and fetches, once a post chain reaches the site', () => {
    const { sim, builder } = world(FAR_SITE_X);
    for (const x of [...CHAIN, FAR_SITE_X - 4]) stampPost(sim, x, ROW);
    let fetched = false;
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) {
      sim.step();
      fetched ||= fetching(sim, builder);
    }
    expect(fetched).toBe(true);
    expect(sim.world.has(builder, LostWay)).toBe(false);
  });
});

describe('a builder whose only site is an enemy-held foundation beyond every signpost', () => {
  it('is not marked lost while an enemy holds it, and is marked once the enemy leaves', () => {
    const { sim, builder, site } = world(FAR_SITE_X);
    sim.world.destroy(site);
    placeFoundation(sim, FAR_SITE_X);
    const enemyX = FAR_SITE_X + 4;
    const enemy = builderAt(sim, enemyX, ROW);
    sim.world.add(enemy, Owner, { player: FOE });
    sim.world.add(enemy, Health, { hitpoints: 100, max: 100 });
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) {
      sim.world.add(enemy, Position, { x: fx.fromInt(enemyX), y: fx.fromInt(ROW) });
      sim.step();
    }
    expect(cutOff(sim, builder)).toBe(false);
    sim.world.destroy(enemy);
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    expect(cutOff(sim, builder)).toBe(true);
  });
});

describe('a builder whose only material lies on a neutral pile beyond every signpost', () => {
  it('is never marked lost over it: a pile nobody owns is no store to link', () => {
    const sim = new Simulation({ seed: 3, content: constructionContent(), map: grassCellMap(128, 8) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    const builder = builderAt(sim, BUILDER_X, ROW);
    sim.world.add(builder, Owner, { player: P0 });
    placeSite(sim, BUILDER_X + 2);
    dropGroundPile(sim.world, fx.fromInt(FAR_SITE_X + 40), fx.fromInt(ROW), STONE, 5);

    expect(lostNotesOver(sim, builder, WALK_THERE_TICKS + 2 * CUT_OFF_CHECK_TICKS)).toBe(0);
    expect(sim.world.has(builder, LostWay)).toBe(false);
  });
});

describe('a builder whose signposts reach its work', () => {
  it('is never told it is lost over a site placed while it idles, whichever tick checks it', () => {
    const { sim, builder } = scene(BUILDER_X);
    for (const x of CHAIN) stampPost(sim, x, ROW);
    // Nothing to build: it idles on its tail through two checks.
    expect(lostNotesOver(sim, builder, 2 * CUT_OFF_CHECK_TICKS)).toBe(0);
    // A site placed just before a check that falls between its idle beats is in reach, so that check,
    // which runs with no site pick of its own, must not read it as beyond.
    const checkOffBeat = (tick: number): boolean =>
      tick % CUT_OFF_CHECK_TICKS === 0 && !idleReplanDue(tick, builder, IDLE_REPLAN_PERIOD_TICKS);
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS && !checkOffBeat(sim.tick + 1); t++) sim.step();
    expect(checkOffBeat(sim.tick + 1)).toBe(true);
    placeSite(sim, ISLAND_SITE_X);
    let notes = lostNotesOver(sim, builder, 1);
    let fetched = false;
    for (let t = 0; t < 3 * CUT_OFF_CHECK_TICKS; t++) {
      notes += lostNotesOver(sim, builder, 1);
      fetched ||= fetching(sim, builder);
    }
    expect(notes).toBe(0);
    expect(fetched).toBe(true);
    expect(sim.world.has(builder, LostWay)).toBe(false);
  });
});

describe("a machine seat's builder standing ready at a site in reach that nothing supplies", () => {
  it('drops that site and stands lost at the cut-off check when its only work lies beyond its signposts', () => {
    const sim = new Simulation({ seed: 3, content: constructionContent(), map: grassCellMap(128, 8) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.add(builtBuildingAt(sim, HEADQUARTERS, STORE_X, ROW, []), Owner, { player: P0 });
    const builder = builderAt(sim, STORE_X + 2, ROW);
    sim.world.add(builder, Owner, { player: P0 });
    const waiting = placeSite(sim, STORE_X + 8);
    // Hammering is the only task, and only at the supplied site past the walk range.
    const supplied = placeSite(sim, FAR_SITE_X);
    sim.world.mut(supplied, Stockpile).amounts.set(STONE, 2).set(WOOD, 1);
    sim.world.add(sim.world.create(), AiControl, {
      player: P0,
      modules: computerModuleEnables(Object.fromEntries(COMPUTER_MODULE_IDS.map((id) => [id, false]))),
      computerEnabled: true,
      mapAiEnabled: false,
      difficulty: 'hard',
    });
    // Its short beat never lands on a check tick, so only the check tick can find the work beyond.
    const beatMeetsCheck = Array.from(
      { length: CUT_OFF_CHECK_TICKS * IDLE_REPLAN_PERIOD_TICKS },
      (_, t) => t,
    ).some((t) => t % CUT_OFF_CHECK_TICKS === 0 && idleReplanDue(t, builder, IDLE_REPLAN_PERIOD_TICKS));
    expect(beatMeetsCheck).toBe(false);
    const standingReady = (): boolean =>
      sim.world.tryGet(builder, IdleStand)?.shortBeat === true &&
      sim.world.tryGet(builder, SiteAssignment)?.site === waiting;
    for (let t = 0; t < WALK_THERE_TICKS && !standingReady(); t++) sim.step();
    expect(standingReady()).toBe(true);
    for (let t = 0; t < CUT_OFF_CHECK_TICKS && !cutOff(sim, builder); t++) sim.step();
    expect(cutOff(sim, builder)).toBe(true);
    expect(sim.world.has(builder, SiteAssignment)).toBe(false);
  });
});
