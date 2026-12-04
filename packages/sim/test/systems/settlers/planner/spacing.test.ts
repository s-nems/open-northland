import {
  type ContentSet,
  type FootprintCell,
  hexDistanceBetween,
  parseContentSet,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  CurrentAtomic,
  MoveGoal,
  Owner,
  PathFollow,
  Position,
  Settler,
  Stance,
  Stockpile,
  UnderConstruction,
} from '../../../../src/components/index.js';
import { CHANGE_FEED_LIMIT } from '../../../../src/ecs/change-feed.js';
import type { Entity } from '../../../../src/ecs/world.js';
import {
  fx,
  halfCellMapFromCells,
  nodeOfPosition,
  positionOfNode,
  Simulation,
} from '../../../../src/index.js';
import { hexNeighboursOf } from '../../../../src/nav/halfcell.js';
import type { NodeId } from '../../../../src/nav/terrain/index.js';
import { constructionWorkCells, dynamicBlockOverlay } from '../../../../src/systems/index.js';
import { MILITARY_MODE } from '../../../../src/systems/readviews/index.js';
import { PlannerSpacing } from '../../../../src/systems/settlers/planner/spacing.js';
import { openWorkCells } from '../../../../src/systems/settlers/planner/work-cells.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { settlerAt as spawnSettler } from '../../../fixtures/settler.js';
import { grassCellMap as grassMap } from '../../../fixtures/terrain.js';

/**
 * Tests for the IDLE-SPACING (de-stack) drive: owned settlers don't HARD-collide (a walker passes freely
 * through any half-cell node) but they won't come to REST stacked on top of one another - a unit that has
 * arrived with nothing to do and shares its node with a lower-id resting owned unit steps off to the
 * nearest node with no other settler on it or beside it. Gated on Owner, so the unowned golden/economy
 * fixtures never de-stack (their planner output stays byte-identical). All scenario coordinates here are
 * node coords.
 */

const GRASS = 0;
const VIKING = 1;
const WOODCUTTER = 1;
const SOLDIER = 31;
const HUMAN_PLAYER = 0;

function sim(): Simulation {
  return new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 6) });
}

/** A settler of the given trade at half-cell NODE (x,y) - the one factory both drives' tests share. */
function settlerAt(s: Simulation, x: number, y: number, jobType: number, owner: number | null): Entity {
  const e = spawnSettler(s, { jobType, position: positionOfNode(x, y) });
  if (owner !== null) s.world.add(e, Owner, { player: owner });
  return e;
}

/** An idle OWNED viking woodcutter (no job binding, so with no resources nearby it has nothing to do). */
function idleWoodcutter(s: Simulation, x: number, y: number, owner: number | null = HUMAN_PLAYER): Entity {
  return settlerAt(s, x, y, WOODCUTTER, owner);
}

/** An owned soldier at node (x,y) holding the DEFEND stance on node `anchor`. */
function guardAt(s: Simulation, x: number, y: number, anchor: { x: number; y: number }): Entity {
  const e = settlerAt(s, x, y, SOLDIER, HUMAN_PLAYER);
  const terrain = s.terrain;
  if (terrain === undefined) throw new Error('setup: terrain missing');
  s.world.add(e, Stance, {
    mode: MILITARY_MODE.DEFEND,
    anchorCell: terrain.nodeAtClamped(anchor.x, anchor.y),
  });
  return e;
}

function anchorOf(s: Simulation, e: Entity): { x: number; y: number } | null {
  const anchor = s.world.get(e, Stance).anchorCell;
  return anchor === null ? null : (s.terrain?.coordsOf(anchor) ?? null);
}

/** The half-cell node an entity stands on. */
function tileOf(s: Simulation, e: Entity): { x: number; y: number } {
  const p = s.world.get(e, Position);
  const n = nodeOfPosition(p.x, p.y);
  return { x: n.hx, y: n.hy };
}

describe('idle-spacing (de-stack) drive', () => {
  it('spreads two stacked idle owned settlers so they end on different nodes (lowest id keeps the node)', () => {
    const s = sim();
    const keeper = idleWoodcutter(s, 4, 3); // lower id - holds the node
    const mover = idleWoodcutter(s, 4, 3); // higher id - steps aside
    s.run(15); // one de-stack step (a half-cell node hop, a few move ticks) plus slack

    expect(tileOf(s, keeper)).toEqual({ x: 4, y: 3 }); // the keeper never moved
    const m = tileOf(s, mover);
    // Past the keeper's neighbours, so the two do not stand shoulder to shoulder.
    expect(hexDistanceBetween(m.x, m.y, 4, 3)).toBe(2);
  });

  it('settles to a stable, non-stacked configuration (no endless churn)', () => {
    const s = sim();
    const a = idleWoodcutter(s, 4, 3);
    const b = idleWoodcutter(s, 4, 3);
    const c = idleWoodcutter(s, 4, 3);
    s.run(40); // long enough to spread AND prove it stops moving afterwards

    const tiles = [a, b, c].map((e) => tileOf(s, e));
    const keys = new Set(tiles.map((t) => `${t.x},${t.y}`));
    expect(keys.size).toBe(3); // all three on distinct nodes
    for (const e of [a, b, c]) {
      expect(s.world.has(e, MoveGoal)).toBe(false); // arrived - no lingering order
      expect(s.world.has(e, PathFollow)).toBe(false); // and not still walking (churn would show here)
    }
  });

  it('does NOT de-stack UNOWNED settlers - the Owner gate keeps neutral/golden fixtures byte-identical', () => {
    const s = sim();
    const a = idleWoodcutter(s, 4, 3, null); // no Owner
    const b = idleWoodcutter(s, 4, 3, null);
    s.run(15);

    expect(tileOf(s, a)).toEqual({ x: 4, y: 3 });
    expect(tileOf(s, b)).toEqual({ x: 4, y: 3 }); // both still stacked - no spacing applied
    expect(s.world.has(b, MoveGoal)).toBe(false);
  });

  it('never de-stacks an unowned settler sharing a tile with TWO owned units (the owner gate is real)', () => {
    // The tricky case: occupancy holds only OWNED units, so an unowned e is never its own tile's keeper -
    // without the explicit Owner guard it would slip past the `bucket[0] === e` check and wrongly move.
    const s = sim();
    const o1 = idleWoodcutter(s, 4, 3); // owned - keeper (lowest id)
    const o2 = idleWoodcutter(s, 4, 3); // owned - steps aside
    const neutral = idleWoodcutter(s, 4, 3, null); // unowned - MUST stay put
    s.run(20);

    expect(tileOf(s, neutral)).toEqual({ x: 4, y: 3 }); // the neutral never moved
    expect(s.world.has(neutral, MoveGoal)).toBe(false);
    // ...and the owned pair still spaced out around it (spacing keeps working for the owned units).
    expect(tileOf(s, o1)).toEqual({ x: 4, y: 3 });
    expect(tileOf(s, o2)).not.toEqual({ x: 4, y: 3 });
  });

  it('leaves a lone idle owned settler exactly where it stands', () => {
    const s = sim();
    const e = idleWoodcutter(s, 4, 3);
    s.run(15);
    expect(tileOf(s, e)).toEqual({ x: 4, y: 3 });
    expect(s.world.has(e, MoveGoal)).toBe(false);
  });

  it('spreads DEFEND guards sharing their anchor, moving the post with the guard that steps aside', () => {
    const s = sim();
    const keeper = guardAt(s, 4, 3, { x: 4, y: 3 });
    const mover = guardAt(s, 4, 3, { x: 4, y: 3 });
    s.run(15);

    expect(tileOf(s, keeper)).toEqual({ x: 4, y: 3 });
    const m = tileOf(s, mover);
    expect(hexDistanceBetween(m.x, m.y, 4, 3)).toBe(2);
    expect(anchorOf(s, keeper)).toEqual({ x: 4, y: 3 });
    expect(anchorOf(s, mover)).toEqual(m);
  });

  it('moves the post with any fighter that steps off a stack on its own anchor, not only a DEFEND guard', () => {
    const s = sim();
    const keeper = guardAt(s, 4, 3, { x: 4, y: 3 });
    const mover = guardAt(s, 4, 3, { x: 4, y: 3 });
    s.world.mut(mover, Stance).mode = MILITARY_MODE.IGNORE;
    s.run(40);

    expect(tileOf(s, mover)).not.toEqual(tileOf(s, keeper));
    // A post left on the stack would call him back onto it after his next fight.
    expect(anchorOf(s, mover)).toEqual(tileOf(s, mover));
  });

  it('keeps the post of a DEFEND guard stacked away from it: walking back there is the combat pass', () => {
    const s = sim();
    guardAt(s, 4, 3, { x: 4, y: 3 });
    const away = guardAt(s, 4, 3, { x: 8, y: 3 });
    s.run(15);

    expect(anchorOf(s, away)).toEqual({ x: 8, y: 3 });
  });
});

describe('planner-pass occupancy', () => {
  it('takes a stand another settler is walking to, so the next one stepping off a stack goes elsewhere', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('setup: terrain missing');
    const [walker, idler] = [idleWoodcutter(s, 2, 3), idleWoodcutter(s, 8, 3)];
    const stand = terrain.nodeAt(5, 3);
    s.world.add(walker, MoveGoal, { cell: stand });
    const spacing = PlannerSpacing.forTick(s.world, ctxOf(s), terrain);

    expect(spacing.standTaken(stand, idler)).toBe(true);
    expect(spacing.standTaken(stand, walker)).toBe(false); // its own goal does not bar it
  });

  it('follows two walkers through more writes than its feed has entries', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('setup: terrain missing');
    const ctx = ctxOf(s);
    const [a, b] = [idleWoodcutter(s, 4, 3), idleWoodcutter(s, 6, 3)];
    PlannerSpacing.forTick(s.world, ctx, terrain);
    // Alternate so no write repeats the one before it; the feed holds each walker once.
    for (let i = 0; i <= CHANGE_FEED_LIMIT; i++) {
      const p = s.world.mut(i % 2 === 0 ? a : b, Position);
      ({ x: p.x, y: p.y } = positionOfNode(i % 2 === 0 ? 2 : 8, 3));
    }
    const occupancy = PlannerSpacing.forTick(s.world, ctx, terrain).occupancy;
    expect([occupancy.at(4, 3), occupancy.at(2, 3), occupancy.at(8, 3)]).toEqual([[], [a], [b]]);
    expect(s.world.verifyCaches()).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------
// Builder WORK SLOTS (claimWorkCell): a crew on one construction site spreads over its perimeter
// instead of stacking on its one interaction cell. Body collision can never provide this - civilians
// are deliberate pass-through and the SeparationSystem displaces only WALKING movers - so the planner
// hands each builder a distinct stand cell (see systems/settlers/drives/spacing.ts).
// ------------------------------------------------------------------------------------------------

const STONE = 2;
const WOOD = 3;
const HOUSE = 2;
const BUILDER = 7; // the builder trade (jobtypes.ini type 7); permitted to run the build-house atomic
const BUILD_HOUSE_ATOMIC = 39; // setatomic 7 39 "..._builder_build_house" (tribetypes.ini)

const WATER = 9; // walkable: false - the across-the-stream yard test's barrier

/** The home's default walk-blocking body: its anchor and the node two columns east. */
const HOME_BODY: readonly FootprintCell[] = [
  { dx: 0, dy: 0 },
  { dx: 2, dy: 0 },
];

/** Content with a builder trade and a home whose cost is 2× stone + 1× wood (12 hammer swings), with
 *  a walk-blocking footprint and a named door that construction work deliberately does not converge on. */
function builderSiteContent(blocked: readonly FootprintCell[] | null = HOME_BODY): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
        { typeId: WOOD, id: 'wood' },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: BUILDER, id: 'builder', allowedAtomics: [BUILD_HOUSE_ATOMIC] },
      ],
      landscape: [
        { typeId: GRASS, id: 'grass', walkable: true, buildable: true },
        { typeId: WATER, id: 'water', walkable: false, buildable: false },
      ],
      buildings: [
        {
          typeId: HOUSE,
          id: 'home_small',
          kind: 'home',
          homeSize: 2,
          construction: [
            { goodType: STONE, amount: 2 },
            { goodType: WOOD, amount: 1 },
          ],
          ...(blocked === null ? {} : { footprint: { blocked, door: { dx: 0, dy: 2 } } }),
        },
      ],
    }),
  );
}

/** An under-construction site at half-cell NODE (x,y) with its FULL material cost already delivered,
 *  so builders hammer at once (labor trails the delivered fraction) and never leave to fetch. */
function stockedSiteAt(s: Simulation, x: number, y: number): Entity {
  const e = s.world.create();
  s.world.add(e, Position, positionOfNode(x, y));
  s.world.add(e, Building, { ...standingHouse(s.content, HOUSE, VIKING), built: fx.fromInt(0), level: 0 });
  s.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  s.world.add(e, Stockpile, {
    amounts: new Map<number, number>([
      [STONE, 2],
      [WOOD, 1],
    ]),
  });
  return e;
}

/** A builder at half-cell NODE (x,y) - owned by default (the work-slot spread is Owner-gated). */
function builderAt(s: Simulation, x: number, y: number, owner: number | null = HUMAN_PLAYER): Entity {
  return settlerAt(s, x, y, BUILDER, owner);
}

function builderSim(): Simulation {
  return new Simulation({ seed: 1, content: builderSiteContent(), map: grassMap(12, 6) });
}

describe('builder work slots (claimWorkCell)', () => {
  it('two owned builders on one site never run stacked build swings, and both do swing', () => {
    const s = builderSim();
    const site = stockedSiteAt(s, 12, 6);
    builderAt(s, 6, 6);
    builderAt(s, 6, 7);

    let stackedSwingTicks = 0;
    let parallelSwingTicks = 0;
    let finishedAt: number | null = null;
    for (let t = 0; t < 400 && finishedAt === null; t++) {
      s.step();
      const swinging = new Map<string, number>(); // node key → swing count
      for (const e of s.world.query(Settler, Position)) {
        if (s.world.has(e, PathFollow)) continue;
        if (s.world.tryGet(e, CurrentAtomic)?.atomicId !== BUILD_HOUSE_ATOMIC) continue;
        const n = tileOf(s, e);
        const key = `${n.x},${n.y}`;
        swinging.set(key, (swinging.get(key) ?? 0) + 1);
      }
      if ([...swinging.values()].some((count) => count >= 2)) stackedSwingTicks++;
      if (swinging.size >= 2) parallelSwingTicks++;
      if (!s.world.has(site, UnderConstruction)) finishedAt = t;
    }

    expect(stackedSwingTicks).toBe(0); // the regression: never two swings on one node
    expect(parallelSwingTicks).toBeGreaterThan(0); // the crew genuinely works in parallel, spread out
    expect(finishedAt).not.toBeNull(); // spreading the crew never stalls the build
  });

  it('approaches the construction perimeter from either side instead of converging on the door', () => {
    const s = builderSim();
    stockedSiteAt(s, 12, 6);
    const west = builderAt(s, 6, 6);
    const east = builderAt(s, 20, 6);
    let westSwingX: number | null = null;
    let eastSwingX: number | null = null;

    for (let t = 0; t < 200 && (westSwingX === null || eastSwingX === null); t++) {
      s.step();
      if (s.world.tryGet(west, CurrentAtomic)?.atomicId === BUILD_HOUSE_ATOMIC) {
        westSwingX = tileOf(s, west).x;
      }
      if (s.world.tryGet(east, CurrentAtomic)?.atomicId === BUILD_HOUSE_ATOMIC) {
        eastSwingX = tileOf(s, east).x;
      }
    }

    expect(westSwingX).toBeLessThan(12); // nearest legal side west of the body
    expect(eastSwingX).toBeGreaterThan(14); // nearest legal side east of the body
  });

  it('excludes an enclosed hole from a ring-shaped footprint while outside builders keep working', () => {
    const ring = [-1, 0, 1].flatMap((dy) =>
      [-1, 0, 1].filter((dx) => dx !== 0 || dy !== 0).map((dx) => ({ dx, dy })),
    );
    const s = new Simulation({ seed: 1, content: builderSiteContent(ring), map: grassMap(12, 6) });
    const site = stockedSiteAt(s, 12, 6);
    const trapped = builderAt(s, 12, 6); // the empty centre is surrounded by the footprint body
    const west = builderAt(s, 6, 6);
    const east = builderAt(s, 20, 6);
    let trappedSwingTicks = 0;
    let outsideSwingTicks = 0;

    for (let t = 0; t < 400 && s.world.has(site, UnderConstruction); t++) {
      s.step();
      if (s.world.tryGet(trapped, CurrentAtomic)?.atomicId === BUILD_HOUSE_ATOMIC) trappedSwingTicks++;
      for (const builder of [west, east]) {
        if (s.world.tryGet(builder, CurrentAtomic)?.atomicId === BUILD_HOUSE_ATOMIC) outsideSwingTicks++;
      }
    }

    expect(trappedSwingTicks).toBe(0); // the unreachable inner hole is not a legal work cell
    expect(outsideSwingTicks).toBeGreaterThan(0);
    expect(s.world.has(site, UnderConstruction)).toBe(false); // reachable exterior slots still complete the site
  });

  it('returns no interior fallback when every exterior cell around a multi-cell hole is unavailable', () => {
    const ring = [-1, 0, 1].flatMap((dy) =>
      [-2, -1, 0, 1, 2].filter((dx) => Math.abs(dx) === 2 || Math.abs(dy) === 1).map((dx) => ({ dx, dy })),
    );
    const width = 24;
    const height = 12;
    const typeIds = new Array<number>(width * height).fill(GRASS);
    for (let y = 4; y <= 8; y++) {
      for (let x = 9; x <= 15; x++) {
        if (x === 9 || x === 15 || y === 4 || y === 8) typeIds[y * width + x] = WATER;
      }
    }
    const s = new Simulation({
      seed: 1,
      content: builderSiteContent(ring),
      map: { resolution: 'half-cell', width, height, typeIds },
    });
    const site = stockedSiteAt(s, 12, 6);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped builder sim expected');
    const blocked = dynamicBlockOverlay(s.world, ctxOf(s), terrain);

    expect(constructionWorkCells(s.world, ctxOf(s), terrain, site, blocked)).toEqual([]);
  });

  it('re-derives the held work cells of a building site once a block lands beside its body', () => {
    const s = builderSim();
    const site = stockedSiteAt(s, 12, 6);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped builder sim expected');
    const cellsOf = (): readonly NodeId[] =>
      PlannerSpacing.forTick(s.world, ctxOf(s), terrain).workCells(site);
    const before = cellsOf();
    expect(cellsOf()).toBe(before); // a later pass is served the held cells
    const east = terrain.nodeAt(15, 6);
    expect(before).toContain(east);

    stockedSiteAt(s, 15, 6); // its body covers the east work cell
    const after = cellsOf();

    expect(after).not.toContain(east);
    expect(after).toEqual(
      openWorkCells(s.world, ctxOf(s), terrain, dynamicBlockOverlay(s.world, ctxOf(s), terrain), site),
    );
    expect(s.world.verifyCaches()).toEqual([]);
  });

  it('keeps the anchor-only perimeter for a footprint-less site in the map interior', () => {
    const s = new Simulation({ seed: 1, content: builderSiteContent(null), map: grassMap(12, 6) });
    const site = stockedSiteAt(s, 12, 6);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped builder sim expected');
    const blocked = dynamicBlockOverlay(s.world, ctxOf(s), terrain);
    const work = constructionWorkCells(s.world, ctxOf(s), terrain, site, blocked).map((cell) =>
      terrain.coordsOf(cell),
    );

    // The anchor's six lattice neighbours, ascending node id.
    expect(work).toEqual([
      { x: 11, y: 5 },
      { x: 12, y: 5 },
      { x: 11, y: 6 },
      { x: 13, y: 6 },
      { x: 11, y: 7 },
      { x: 12, y: 7 },
    ]);
  });

  it('a builder across a stream - in raw radius but unreachable - walks around instead of hammering from afar', () => {
    // Water cells (7, 1..4) → node columns 14–15, rows 2–9: the footprint touches the stream, whose
    // only legal perimeter cells lie on the west bank. The builder starts east at (16,6), so it must
    // walk around an open end instead of treating raw proximity across water as permission to swing.
    const ids = new Array<number>(12 * 6).fill(GRASS);
    for (let cy = 1; cy <= 4; cy++) ids[cy * 12 + 7] = WATER;
    const s = new Simulation({
      seed: 1,
      content: builderSiteContent(),
      map: halfCellMapFromCells({ width: 12, height: 6, typeIds: ids }),
    });
    stockedSiteAt(s, 12, 4); // door at anchor+(0,2) = (12,6), west of the stream
    const builder = builderAt(s, 16, 6); // east of the stream

    let swungAcrossTheStream = 0;
    let swungOnPerimeter = 0;
    for (let t = 0; t < 500; t++) {
      s.step();
      if (s.world.tryGet(builder, CurrentAtomic)?.atomicId !== BUILD_HOUSE_ATOMIC) continue;
      if (tileOf(s, builder).x >= 14) swungAcrossTheStream++;
      else swungOnPerimeter++;
    }
    expect(swungAcrossTheStream).toBe(0); // never hammers the site from across the water
    expect(swungOnPerimeter).toBeGreaterThan(0); // walked around the stream and worked from the perimeter
  });

  it('keeps unowned builders on legal perimeter cells too', () => {
    const s = builderSim();
    const site = { hx: 12, hy: 6 }; // an even row, so the body offsets stamp literally
    stockedSiteAt(s, site.hx, site.hy);
    // A legal cell is one lattice edge off a body node; no body node neighbours another.
    const perimeter = HOME_BODY.flatMap(({ dx, dy }) => hexNeighboursOf(site.hx + dx, site.hy + dy)).map(
      (n) => `${n.hx},${n.hy}`,
    );
    const a = builderAt(s, 6, 6, null);
    const b = builderAt(s, 6, 7, null);

    const swingCells = new Set<string>();
    for (let t = 0; t < 120; t++) {
      s.step();
      for (const builder of [a, b]) {
        if (s.world.tryGet(builder, CurrentAtomic)?.atomicId !== BUILD_HOUSE_ATOMIC) continue;
        const cell = tileOf(s, builder);
        swingCells.add(`${cell.x},${cell.y}`);
      }
    }
    expect(swingCells.size).toBeGreaterThan(0);
    expect(swingCells.has('12,8')).toBe(false); // the finished building's door is not a build position
    for (const cell of swingCells) {
      expect(perimeter).toContain(cell);
    }
  });
});
