import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPerson,
  CurrentAtomic,
  ErectSignpostOrder,
  Owner,
  PathFollow,
  PathRequest,
  PlayerOrder,
  Position,
  Resource,
  Settler,
  SIGNPOST_SPACING_NODES,
  Signpost,
} from '../../../src/components/index.js';
import { fx } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { cellAnchorNode, nodeOfPosition, positionOfNode, Simulation } from '../../../src/index.js';
import { mintFlagMarker } from '../../../src/systems/economy/work-flag.js';
import { stampResourceFootprintData, workFlagPlacementTest } from '../../../src/systems/footprint/index.js';
import { BUILD_GUIDE_ATOMIC_ID, canPlaceSignpost, signpostNetwork } from '../../../src/systems/index.js';
import { erectSignpost } from '../../../src/systems/signposts/index.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassCellMap as grassMap, waterColumnMap } from '../../fixtures/terrain.js';
import { MUSHROOM_GFX, ROW, roadSim, TREE_GFX, WOOD } from '../roads/support.js';
import { stampPost } from './support.js';

/**
 * The scout's signpost (the original's guidepost): erected by the one-shot build-guide hammer swing
 * (jobtypes.ini scout `allowatomic 43`), instant and free; blocks a work flag and a rival's building on its
 * cell but never movement; keeps the original's minimum spacing from same-player posts and links to those the
 * ground joins it to inside the link range; sees nothing under fog.
 */

const VIKING = 1;
const SCOUT = 27; // fixture job 27 - allowatomic 43 only, like the original scout
const P0 = 0;

function makeUnit(sim: Simulation, x: number, y: number, jobType: number, player = P0): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player });
  return e;
}

function signposts(sim: Simulation): Entity[] {
  return [...sim.world.query(Signpost)];
}

/** Step until a signpost exists (or the budget runs out) and return the tick count used. */
function stepUntilSignpost(sim: Simulation, budget: number): number {
  for (let t = 0; t < budget; t++) {
    sim.step();
    if (signposts(sim).length > 0) return t + 1;
  }
  return budget;
}

function freshSim(w = 32, h = 8): Simulation {
  return new Simulation({ seed: 3, content: testContent(), map: grassMap(w, h) });
}

describe('placeSignpost - the scout erects a guidepost', () => {
  it('a scout standing at the goal swings the build-guide hammer once and the signpost appears', () => {
    const sim = freshSim();
    const scout = makeUnit(sim, 4, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, x: 8, y: 4 }); // the scout's own node
    let sawSwing = false;
    for (let t = 0; t < 60 && signposts(sim).length === 0; t++) {
      sim.step();
      if (sim.world.tryGet(scout, CurrentAtomic)?.atomicId === BUILD_GUIDE_ATOMIC_ID) sawSwing = true;
    }
    expect(sawSwing).toBe(true); // the erect goes through the hammer atomic, not an instant conjure
    const posts = signposts(sim);
    expect(posts.length).toBe(1);
    const post = posts[0] as Entity;
    expect(sim.world.get(post, Owner).player).toBe(P0);
    expect(sim.world.get(post, Signpost).links).toEqual([]); // the first post of a network
    expect(sim.world.has(scout, ErectSignpostOrder)).toBe(false); // the order retired with the swing
  });

  it('the placement answer keeps the spacing around the spot for the whole hammer swing', () => {
    const sim = freshSim();
    const scout = makeUnit(sim, 4, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, x: 8, y: 4 });
    const beside = { minHx: 10, maxHx: 10, minHy: 4, maxHy: 4 };
    let swingTicks = 0;
    for (let t = 0; t < 60 && signposts(sim).length === 0; t++) {
      sim.step();
      if (sim.world.tryGet(scout, CurrentAtomic)?.atomicId !== BUILD_GUIDE_ATOMIC_ID) continue;
      swingTicks++;
      expect(sim.signpostAnswer(P0, beside)?.accepted).toEqual(new Uint8Array([0]));
    }
    expect(swingTicks).toBeGreaterThan(0);
    expect(signposts(sim)).toHaveLength(1);
  });

  // A walker reads the goal node from half a step short of its centre, and a mid-walk order first finishes
  // the step it is on, away from the goal.
  it.each([
    { name: 'arriving from the east', start: 10, walkTo: null },
    { name: 'ordered mid-walk past the goal', start: 2, walkTo: 30 },
  ])('the scout stands still on the goal centre for the whole swing ($name)', ({ start, walkTo }) => {
    const sim = freshSim();
    const scout = makeUnit(sim, start, 2, SCOUT);
    const GOAL = { x: 12, y: 4 };
    if (walkTo !== null) {
      sim.enqueueSetup({ kind: 'moveUnit', entity: scout, x: walkTo, y: 4 });
      // Under way east, mid-step just past the goal node's tile.
      for (let t = 0; t < 200 && sim.world.get(scout, Position).x <= fx.fromInt(GOAL.x / 2 + 1); t++)
        sim.step();
      expect(sim.world.has(scout, PathFollow)).toBe(true);
    }
    sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, ...GOAL });
    const swingAt: { x: number; y: number }[] = [];
    for (let t = 0; t < 400 && signposts(sim).length === 0; t++) {
      sim.step();
      if (sim.world.tryGet(scout, CurrentAtomic)?.atomicId !== BUILD_GUIDE_ATOMIC_ID) continue;
      expect(sim.world.has(scout, PathFollow)).toBe(false);
      const p = sim.world.get(scout, Position);
      swingAt.push({ x: p.x, y: p.y });
    }
    expect(signposts(sim).length).toBe(1);
    // Node (12,4) is tile (6,2): the swing plays on that exact centre from its first tick.
    expect(new Set(swingAt.map((p) => `${p.x},${p.y}`))).toEqual(
      new Set([`${fx.fromInt(6)},${fx.fromInt(2)}`]),
    );
  });

  it('a signpost walk whose route fails drops the errand without reporting the scout lost', () => {
    const sim = freshSim();
    const scout = makeUnit(sim, 2, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, x: 16, y: 4 });
    sim.step();
    expect(sim.world.has(scout, ErectSignpostOrder)).toBe(true);
    const goal = sim.world.get(scout, ErectSignpostOrder).goal;
    sim.world.add(scout, PathRequest, { start: goal, goal, failed: true });
    sim.step();
    expect(sim.world.has(scout, PlayerOrder)).toBe(false);
    expect(sim.world.has(scout, ErectSignpostOrder)).toBe(false);
    expect(sim.events.current()).not.toContainEqual({ kind: 'settlerLost', entity: scout });
  });

  it('rejects a second same-player post inside the spacing, accepts one at it and links the pair', () => {
    const sim = freshSim(96, 8);
    const scout = makeUnit(sim, 4, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, x: 8, y: 4 });
    stepUntilSignpost(sim, 60);
    expect(signposts(sim).length).toBe(1);

    // Inside the spacing (a few nodes away) - the command is skipped outright.
    const near = makeUnit(sim, 6, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: near, x: 12, y: 4 });
    for (let t = 0; t < 60; t++) sim.step();
    expect(signposts(sim).length).toBe(1);

    // Exactly the spacing away - a second post rises, inside the link range of the first.
    const far = makeUnit(sim, 4 + SIGNPOST_SPACING_NODES / 2, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: far, x: 8 + SIGNPOST_SPACING_NODES, y: 4 });
    for (let t = 0; t < 400 && signposts(sim).length < 2; t++) sim.step();
    const [first, second] = signposts(sim);
    if (first === undefined || second === undefined) throw new Error('two posts stand');
    expect(sim.world.get(first, Signpost).links).toEqual([second]);
    expect(sim.world.get(second, Signpost).links).toEqual([first]);
  });

  it('a post across a narrow strait keeps no spacing on the far bank, but keeps it on its own', () => {
    const STRAIT_CELL_COLUMN = 20;
    const POST_CELL = { x: 17, y: 3 };
    const FAR_BANK_CELL = { x: 22, y: 1 };
    const OWN_BANK_CELL = { x: 12, y: 1 }; // the far-bank spot mirrored about the post
    const sim = new Simulation({
      seed: 3,
      content: testContent(),
      map: waterColumnMap(40, 8, STRAIT_CELL_COLUMN),
    });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    stampPost(sim, POST_CELL.x, POST_CELL.y);
    const post = cellAnchorNode(POST_CELL.x, POST_CELL.y);
    const probe = sim.signpostProbe(P0);
    if (probe === null) throw new Error('mapped sim has a probe');
    for (const [cell, placeable] of [
      [FAR_BANK_CELL, true],
      [OWN_BANK_CELL, false],
    ] as const) {
      const spot = cellAnchorNode(cell.x, cell.y);
      expect(hexDistanceBetween(post.hx, post.hy, spot.hx, spot.hy)).toBeLessThan(SIGNPOST_SPACING_NODES);
      const node = terrain.nodeAt(spot.hx, spot.hy);
      expect(canPlaceSignpost(sim.world, ctxOf(sim), terrain, node, P0)).toBe(placeable);
      expect(probe.canPlace(spot.hx, spot.hy)).toBe(placeable);
    }
  });

  it('signpostProbe agrees with canPlaceSignpost node by node (the overlay seam)', () => {
    const sim = freshSim();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const scout = makeUnit(sim, 4, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, x: 8, y: 4 });
    stepUntilSignpost(sim, 60);
    const probe = sim.signpostProbe(P0);
    if (probe === null) throw new Error('mapped sim has a probe');
    // A band around the standing post: inside the spacing, on its cell, and beyond - the probe must
    // answer exactly what the command gate would.
    for (let y = 0; y < 8; y += 2) {
      for (let x = 0; x < 48; x += 2) {
        const expected = canPlaceSignpost(sim.world, ctxOf(sim), terrain, terrain.nodeAt(x, y), P0);
        expect(probe.canPlace(x, y), `node (${x},${y})`).toBe(expected);
      }
    }
    expect(probe.canPlace(-1, 0)).toBe(false); // off-map never places
  });

  it('stands over a work flag, pushing the flag to the nearest free field', () => {
    const sim = freshSim();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const FLAGGED = { hx: 12, hy: 4 };
    const flag = mintFlagMarker(sim.world, positionOfNode(FLAGGED.hx, FLAGGED.hy));
    const node = terrain.nodeAt(FLAGGED.hx, FLAGGED.hy);
    const ctx = ctxOf(sim);
    expect(workFlagPlacementTest(sim.world, sim.content, terrain)(node)).toBe(false);
    expect(sim.signpostProbe(P0)?.canPlace(FLAGGED.hx, FLAGGED.hy)).toBe(true);

    expect(erectSignpost(sim.world, ctx, terrain, node, P0)).not.toBeNull();
    const p = sim.world.get(flag, Position);
    const moved = nodeOfPosition(p.x, p.y);
    expect(moved).not.toEqual(FLAGGED);
    expect(hexDistanceBetween(moved.hx, moved.hy, FLAGGED.hx, FLAGGED.hy)).toBe(1);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('stands over a mushroom, clearing it, but not over a young tree; a work flag still refuses both', () => {
    const sim = roadSim();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const MUSHROOM = { hx: 20, hy: ROW };
    const SAPLING = { hx: 30, hy: ROW };
    const resourceAt = (at: { hx: number; hy: number }, gfx: number): Entity => {
      const e = sim.world.create();
      sim.world.add(e, Position, positionOfNode(at.hx, at.hy));
      sim.world.add(e, Resource, { goodType: WOOD, remaining: 1, harvestAtomic: 0 });
      stampResourceFootprintData(sim.world, e, { walk: [], build: [], work: [], sourceGfxIndex: gfx });
      return e;
    };
    const mushroom = resourceAt(MUSHROOM, MUSHROOM_GFX);
    resourceAt(SAPLING, TREE_GFX);
    const ctx = ctxOf(sim);
    const mushroomNode = terrain.nodeAt(MUSHROOM.hx, MUSHROOM.hy);
    const saplingNode = terrain.nodeAt(SAPLING.hx, SAPLING.hy);
    expect(workFlagPlacementTest(sim.world, sim.content, terrain)(mushroomNode)).toBe(false);
    expect(sim.signpostProbe(P0)?.canPlace(MUSHROOM.hx, MUSHROOM.hy)).toBe(true);
    expect(sim.signpostProbe(P0)?.canPlace(SAPLING.hx, SAPLING.hy)).toBe(false);
    expect(canPlaceSignpost(sim.world, ctx, terrain, saplingNode, P0)).toBe(false);

    const post = erectSignpost(sim.world, ctx, terrain, mushroomNode, P0);
    expect(post).not.toBeNull();
    expect(sim.world.isAlive(mushroom)).toBe(false);
    expect(sim.events.current().filter((ev) => ev.kind === 'groundCleared')).toEqual([
      { kind: 'groundCleared', nodes: [MUSHROOM], razed: [mushroom] },
    ]);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it("demolishSignpost tears a post down, freeing its spacing and its neighbours' links; a non-signpost target is skipped", () => {
    const sim = freshSim(64, 8);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const scout = makeUnit(sim, 4, 2, SCOUT);
    sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, x: 8, y: 4 });
    stepUntilSignpost(sim, 60);
    const post = signposts(sim)[0];
    if (post === undefined) throw new Error('post erected');
    const neighbour = stampPost(sim, 14, 2);
    expect(sim.world.get(neighbour, Signpost).links).toEqual([post]);
    const nearby = terrain.nodeAt(10, 4);
    expect(canPlaceSignpost(sim.world, ctxOf(sim), terrain, nearby, P0)).toBe(false);

    // Aiming at the scout is a skip, never a destroy - the kind gate.
    sim.enqueueSetup({ kind: 'demolishSignpost', signpost: scout });
    sim.step();
    expect(sim.world.has(scout, Settler)).toBe(true);
    expect(signposts(sim).length).toBe(2);

    sim.enqueueSetup({ kind: 'demolishSignpost', signpost: post });
    sim.step();
    expect(signposts(sim)).toEqual([neighbour]);
    expect(sim.world.get(neighbour, Signpost).links).toEqual([]);
    // The spacing fell with the post - the spot is placeable again.
    expect(canPlaceSignpost(sim.world, ctxOf(sim), terrain, nearby, P0)).toBe(true);
  });
});

describe('signpostNetwork - connected groups', () => {
  it('a post links only to posts walkable ground joins it to inside the range', () => {
    // A water column at tile 10 splits the strip; the strip is 8 tiles tall, so no way round exists.
    const sim = new Simulation({
      seed: 3,
      content: testContent(),
      map: waterColumnMap(32, 8, 10),
    });
    const west = stampPost(sim, 6, 2);
    const east = stampPost(sim, 14, 2); // 16 nodes away, well inside the range
    expect(sim.world.get(west, Signpost).links).toEqual([]);
    expect(sim.world.get(east, Signpost).links).toEqual([]);
  });

  it('a chained group is one group whatever the pair distances, with links kept in id order', () => {
    const sim = freshSim(128, 8);
    const a = stampPost(sim, 2, 2);
    const b = stampPost(sim, 20, 2);
    const c = stampPost(sim, 38, 2); // links b, not a (72 nodes)
    expect(sim.world.get(b, Signpost).links).toEqual([a, c]);
    expect(sim.world.get(c, Signpost).links).toEqual([b]);
    const posts = signpostNetwork(sim.world).get(P0) ?? [];
    expect(new Set(posts.map((s) => s.group)).size).toBe(1);
  });

  it('players never share a network', () => {
    const sim = freshSim();
    const own = stampPost(sim, 2, 2, 0);
    const rival = stampPost(sim, 3, 2, 1);
    expect(sim.world.get(own, Signpost).links).toEqual([]);
    expect(sim.world.get(rival, Signpost).links).toEqual([]);
    expect(signpostNetwork(sim.world).get(0)?.length).toBe(1);
    expect(signpostNetwork(sim.world).get(1)?.length).toBe(1);
  });

  it('follows a post handed to another player without an erect or tear-down', () => {
    const sim = freshSim();
    const post = stampPost(sim, 2, 2, 0);
    expect(signpostNetwork(sim.world).get(0)?.length).toBe(1);
    sim.world.add(post, Owner, { player: 1 });
    expect(signpostNetwork(sim.world).get(0)).toBeUndefined();
    expect(signpostNetwork(sim.world).get(1)?.length).toBe(1);
  });
});
