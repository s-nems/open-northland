import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  Damaged,
  Health,
  JobAssignment,
  Owner,
  Position,
  Settler,
  Stockpile,
  Vehicle,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { cellAnchorNode, ONE, Simulation } from '../../../../src/index.js';
import { nationOf, placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { testContent } from '../../../fixtures/content.js';
import {
  CARPENTER,
  FRANK,
  fresh,
  HEADQUARTERS,
  nthEntity,
  PLANK,
  SAWMILL,
  SMITHY,
  VIKING,
  WOOD,
  WOODCUTTER,
} from './support.js';

/** The fixture HQ's capacity for every good it stores. */
const HQ_SLOT_CAPACITY = 150;

/** A hit point pool the fixture HQ takes for the condition cases, and a cart yard standing as a cart. */
const HQ_POOL = 10000;
const CART_YARD = 77;
const HANDCART = 1;

/** The fixture with a pool and a bill on the HQ, so a site of it stays one, and a cart yard that stands
 *  as its handcart once finished. */
function pooled(): Simulation {
  const content = testContent();
  const buildings = content.buildings.map((building) =>
    building.typeId === HEADQUARTERS
      ? { ...building, hitpoints: HQ_POOL, construction: [{ goodType: WOOD, amount: 5 }] }
      : building,
  );
  const hq = buildings.find((building) => building.typeId === HEADQUARTERS);
  if (hq === undefined) throw new Error('the fixture has no headquarters');
  const yard: typeof hq = {
    ...hq,
    typeId: CART_YARD,
    id: 'handcart_yard',
    kind: 'vehicle',
    vehicleType: HANDCART,
    workers: [],
    stock: [],
  };
  return new Simulation({
    seed: 1,
    content: parseContentSet(withLooks({ ...content, buildings: [...buildings, yard] })),
  });
}

describe('CommandSystem - buildings and demolition', () => {
  it('placeBuilding creates a built building with an empty stockpile and emits buildingPlaced', () => {
    const sim = fresh();
    // Command coords are half-cell nodes; cell (3,4)'s anchor node (6,8) sits exactly on tile (3,4).
    const anchor = cellAnchorNode(3, 4);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: anchor.hx,
      y: anchor.hy,
    });
    expect(sim.commands.pendingCount).toBe(1);

    sim.step();

    expect(sim.commands.pendingCount).toBe(0);
    expect(sim.world.canonicalEntities()).toHaveLength(1);
    const e = nthEntity(sim, 0);
    const b = sim.world.get(e, Building);
    expect(b.buildingType).toBe(HEADQUARTERS);
    expect(nationOf(sim.content, b)).toBe(VIKING);
    // A slot declares what the house may hold; nothing is in it until goods arrive.
    expect(sim.world.get(e, Stockpile).amounts.size).toBe(0);
    const pos = sim.world.get(e, Position);
    expect([pos.x, pos.y]).toEqual([3 * 65536, 4 * 65536]);
    const placed = sim.events.current().filter((ev) => ev.kind === 'buildingPlaced');
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ at: { hx: anchor.hx, hy: anchor.hy } }); // events echo node coords
  });

  it('placeBuilding initialGoods (authored addgoods) add on top of a full stock', () => {
    const sim = fresh();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: 3,
      y: 4,
      fillStock: true,
      initialGoods: [
        { good: WOOD, amount: 15 },
        { good: PLANK, amount: 5 },
      ],
    });
    sim.step();
    const stock = sim.world.get(nthEntity(sim, 0), Stockpile).amounts;
    expect(stock.get(WOOD)).toBe(HQ_SLOT_CAPACITY + 15);
    expect(stock.get(PLANK)).toBe(HQ_SLOT_CAPACITY + 5);
  });

  it('placeBuilding initialGoods are ignored for an under-construction site (empty hold)', () => {
    const sim = fresh();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: 3,
      y: 4,
      underConstruction: true,
      initialGoods: [{ good: WOOD, amount: 15 }],
    });
    sim.step();
    expect(sim.world.get(nthEntity(sim, 0), Stockpile).amounts.size).toBe(0);
  });

  it("placeBuilding starts a map's finished house at its condition's share of the pool, on the mend list", () => {
    const sim = pooled();
    const at = { x: 3, y: 4, owner: 0 };
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      ...at,
      conditionPct: 30,
    });
    sim.step();
    const house = nthEntity(sim, 0);
    expect(sim.world.get(house, Health)).toEqual({ hitpoints: 3000, max: HQ_POOL });
    expect(sim.world.get(house, Damaged)).toEqual({ lastHitTick: null });
  });

  it("the building hitpoint rule sizes a map's house pool, and its condition takes its share of that", () => {
    const BUILDING_HITPOINTS_PCT = 250;
    const CONDITION_PCT = 30;
    const sim = pooled();
    sim.enqueueSetup({ kind: 'setCustomRules', buildingHitpointsPct: BUILDING_HITPOINTS_PCT });
    const at = { x: 3, y: 4, owner: 0 };
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      ...at,
      conditionPct: CONDITION_PCT,
    });
    sim.step();
    const max = (HQ_POOL * BUILDING_HITPOINTS_PCT) / 100;
    expect(sim.world.get(nthEntity(sim, 0), Health)).toEqual({ hitpoints: (max * CONDITION_PCT) / 100, max });
  });

  it("a map's own pool stands in for the type's, and the building hitpoint rule sizes it", () => {
    const BUILDING_HITPOINTS_PCT = 250;
    const OWN_POOL = 400;
    const sim = pooled();
    sim.enqueueSetup({ kind: 'setCustomRules', buildingHitpointsPct: BUILDING_HITPOINTS_PCT });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: 3,
      y: 4,
      owner: 0,
      hitpoints: OWN_POOL,
    });
    sim.step();
    const max = (OWN_POOL * BUILDING_HITPOINTS_PCT) / 100;
    expect(sim.world.get(nthEntity(sim, 0), Health)).toEqual({ hitpoints: max, max });
  });

  it('placeBuilding ignores a condition on a site under construction and on a vehicle house', () => {
    const sim = pooled();
    const at = { y: 4, owner: 0, conditionPct: 30 };
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: 3,
      ...at,
      underConstruction: true,
    });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, CART_YARD, VIKING), x: 20, ...at });
    sim.step();
    const site = nthEntity(sim, 0);
    expect(sim.world.get(site, Health)).toEqual({ hitpoints: 1, max: HQ_POOL });
    expect(sim.world.has(site, Damaged)).toBe(false);
    const cart = nthEntity(sim, 1);
    expect(sim.world.get(cart, Vehicle).vehicleType).toBe(HANDCART);
    expect(sim.world.has(cart, Building)).toBe(false);
    expect(sim.world.get(cart, Health).hitpoints).toBe(sim.world.get(cart, Health).max);
  });

  it('placeBuilding with a valid owner stamps an Owner on the building', () => {
    const sim = fresh();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: 3,
      y: 4,
      owner: 2,
    });
    sim.step();
    expect(sim.world.get(nthEntity(sim, 0), Owner)).toEqual({ player: 2 });
  });

  it('skips a command with an unknown type id (recoverable bad input - no throw, still logged)', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, 999, VIKING), x: 0, y: 0 });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: 999, x: 0, y: 0, tribe: VIKING });
    expect(() => sim.step()).not.toThrow();

    expect(sim.world.entityCount).toBe(0); // nothing created from bad input
    expect(sim.commands.log).toHaveLength(2); // but both are still recorded for faithful replay
  });

  it('demolish destroys a placed building (ids are never recycled)', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HEADQUARTERS, VIKING), x: 0, y: 0 });
    sim.step();
    const e = nthEntity(sim, 0);
    expect(sim.world.isAlive(e)).toBe(true);

    sim.enqueueSetup({ kind: 'demolish', building: e });
    sim.step();
    expect(sim.world.isAlive(e)).toBe(false);
    expect(sim.world.entityCount).toBe(0);
    // Announced with the same cue combat razing emits (typed so render can replay the collapse sprite).
    const razed = sim.events.current().filter((ev) => ev.kind === 'buildingDestroyed');
    expect(razed).toHaveLength(1);
    expect(razed[0]).toMatchObject({ entity: e, buildingType: HEADQUARTERS, built: ONE });
  });

  it('demolish aimed at a non-building entity is skipped (never destroys a settler)', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING });
    sim.step();
    const settler = nthEntity(sim, 0);

    // A stale/hostile command targeting a live NON-building must validate the target kind at
    // execution (in lockstep any peer can send any command) - skip, don't destroy.
    sim.enqueueSetup({ kind: 'demolish', building: settler });
    sim.step();
    expect(sim.world.isAlive(settler)).toBe(true);
    expect(sim.commands.log).toHaveLength(2); // still logged for faithful replay
  });

  it('demolish unbinds the workplace operators: each keeps its trade and is re-postable', () => {
    const sim = fresh();
    // A sawmill (type 2, one carpenter slot) and its bound carpenter. Employment is directed, so the
    // binding is stamped here rather than grown by the schedule.
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, SAWMILL, VIKING), x: 5, y: 5 });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CARPENTER, x: 5, y: 5, tribe: VIKING });
    sim.step();
    const mill = nthEntity(sim, 0);
    const worker = nthEntity(sim, 1);
    sim.world.add(worker, JobAssignment, { workplace: mill });

    // Demolish the mill: its operator must be released, not left latched to a dead entity.
    sim.enqueueSetup({ kind: 'demolish', building: mill });
    sim.step();
    expect(sim.world.isAlive(mill)).toBe(false);
    expect(sim.world.has(worker, JobAssignment)).toBe(false); // binding cleared
    // The trade survives: nothing re-employs a settler on its own, so dropping it would cost the player
    // the earned profession as well as the post.
    expect(sim.world.get(worker, Settler).jobType).toBe(CARPENTER);
  });

  it('gates a tech-locked building: skipped (still logged) until the enabling job exists', () => {
    const sim = fresh();
    // No carpenter yet - the SMITHY is locked behind `jobEnablesHouse 2 4`, so placement is skipped.
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, SMITHY, VIKING), x: 0, y: 0 });
    sim.step();
    expect(sim.world.entityCount).toBe(0); // gated out - nothing built
    expect(sim.commands.log).toHaveLength(1); // but still recorded for faithful replay

    // Spawn the enabling carpenter, then retry: now the smithy unlocks and is placed.
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CARPENTER, x: 1, y: 0, tribe: VIKING });
    sim.step();
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, SMITHY, VIKING), x: 0, y: 0 });
    sim.step();

    const buildings = [...sim.world.query(Building)];
    expect(buildings).toHaveLength(1);
    expect(sim.world.get(buildings[0] as Entity, Building).buildingType).toBe(SMITHY);
  });

  it('does not gate the building for a different tribe whose carpenter is enabling', () => {
    const sim = fresh();
    // A carpenter exists, but in a DIFFERENT tribe - the smithy stays gated for the viking tribe.
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CARPENTER, x: 1, y: 0, tribe: FRANK });
    sim.step();
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, SMITHY, VIKING), x: 0, y: 0 });
    sim.step();
    expect([...sim.world.query(Building)]).toHaveLength(0); // wrong tribe's carpenter doesn't unlock it
  });

  it('leaves ungated buildings (the headquarters) placeable with no enabling settler', () => {
    const sim = fresh();
    // The HQ carries no `jobEnablesHouse` edge, so it places without any settler present.
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HEADQUARTERS, VIKING), x: 0, y: 0 });
    sim.step();
    expect([...sim.world.query(Building)]).toHaveLength(1);
  });

  it('gates nothing for a nation without tech-graph data', () => {
    const sim = fresh();
    // The fixture's FRANK nation carries no tech graph, so it gates nothing - even the otherwise-locked
    // smithy places (a map with no tribe data still gets its start buildings).
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, SMITHY, FRANK), x: 0, y: 0 });
    sim.step();
    expect([...sim.world.query(Building)]).toHaveLength(1);
  });
});
