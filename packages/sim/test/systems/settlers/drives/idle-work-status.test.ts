import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  Carrying,
  DeliveryFlag,
  JobAssignment,
  Position,
  Stockpile,
  SupplyRun,
  WorkFlag,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { FOG_MODE, fx, ONE, positionOfNode, Simulation, type TerrainMap } from '../../../../src/index.js';
import { MILITARY_MODE } from '../../../../src/systems/readviews/index.js';
import { playerSeesEntity } from '../../../../src/systems/vision/index.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { testContent } from '../../../fixtures/content.js';
import { grassCellMap, grassNodeMap } from '../../../fixtures/terrain.js';
import { DEER, fighterAtNode, HUNTER } from '../../conflict/combat-system/support.js';
import { combatantAtNode, P0 } from '../../conflict/stances/support.js';
import {
  BAKEHOUSE,
  buildingAt,
  grassMap,
  PLANK,
  settlerAt,
  siteAt,
} from '../../economy/production/producer-supply/support.js';
import { riverMap } from './gatherer-flag/support.js';

/** The hunter's node and its flag's: the ground is the flag circle around it. */
const HUNTER_AT = { hx: 20, hy: 20 } as const;
const GROUND_RADIUS = 8;
/** A half-cell column of water just past the hunter, still inside its ground. */
const RIVER_COLUMN = HUNTER_AT.hx + 3;
/** Fixture trades and buildings: a carrier that only hauls, and the passive store it is posted to. */
const CARRIER = 36;
const HEADQUARTERS = 1;
const VIKING = 1;
const WOOD = 1;
/** Enough ticks for the planner to stand an idle carrier, or to walk it to a pile. */
const SETTLE_TICKS = 40;

function hunterOn(map: TerrainMap, radius = GROUND_RADIUS): { sim: Simulation; hunter: Entity } {
  const sim = new Simulation({ seed: 1, content: testContent(), map });
  const hunter = combatantAtNode(sim, HUNTER_AT.hx, HUNTER_AT.hy, P0, MILITARY_MODE.IGNORE, {
    jobType: HUNTER,
  });
  const flag = sim.world.create();
  sim.world.add(flag, Position, positionOfNode(HUNTER_AT.hx, HUNTER_AT.hy));
  sim.world.add(flag, DeliveryFlag, {});
  sim.world.add(hunter, WorkFlag, { flag, radius });
  return { sim, hunter };
}

describe('selected hunter work diagnostics', () => {
  it('reports no game while the only game grazes outside the ground', () => {
    const { sim, hunter } = hunterOn(grassNodeMap(48, 48));
    fighterAtNode(sim, HUNTER_AT.hx + GROUND_RADIUS + 6, HUNTER_AT.hy, DEER, null);
    sim.step();
    const before = sim.hashState();
    expect(sim.workStatus(hunter)).toEqual({ kind: 'noGame' });
    expect(sim.hashState()).toBe(before);
  });

  it('reports the hunt, not the site, while its post is a building site', () => {
    const { sim, hunter } = hunterOn(grassNodeMap(48, 48));
    fighterAtNode(sim, HUNTER_AT.hx + GROUND_RADIUS + 6, HUNTER_AT.hy, DEER, null);
    sim.step();
    const site = siteAt(sim, HEADQUARTERS, 8, 8);
    sim.world.add(hunter, JobAssignment, { workplace: site });
    expect(sim.workStatus(hunter)).toEqual({ kind: 'noGame' });
  });

  it('counts game the player has not seen, as the acquisition does', () => {
    // A ground wider than the hunter's own sight, with the deer past that sight.
    const { sim, hunter } = hunterOn(grassNodeMap(64, 48), 26);
    sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.CLASSIC });
    const deer = fighterAtNode(sim, HUNTER_AT.hx + 24, HUNTER_AT.hy, DEER, null);
    sim.step();
    expect(playerSeesEntity(sim.world, sim.fog, P0, deer)).toBe(false);
    expect(sim.workStatus(hunter)).toEqual({ kind: 'unknown', reason: 'gatherSearch' });
  });

  it('reports game behind water as out of reach', () => {
    const { sim, hunter } = hunterOn(riverMap(48, 48, [RIVER_COLUMN]));
    fighterAtNode(sim, HUNTER_AT.hx + 5, HUNTER_AT.hy, DEER, null);
    sim.step();
    const before = sim.hashState();
    expect(sim.workStatus(hunter)).toEqual({ kind: 'gameOutOfReach' });
    expect(sim.hashState()).toBe(before);
  });
});

/** The fixture's bakehouse, which turns wood into planks, with one post for a carrier beside its baker. */
function workshopCarrier(shelf: [number, number][], stored: [number, number][] | null) {
  const content = testContent();
  const bakehouse = content.buildings.find((b) => b.typeId === BAKEHOUSE);
  if (bakehouse === undefined) throw new Error('fixture has no bakehouse');
  bakehouse.workers.push({ jobType: CARRIER, count: 1 });
  const sim = new Simulation({ seed: 1, content, map: grassMap(8, 1) });
  const shop = buildingAt(sim, BAKEHOUSE, 0, 0, shelf);
  if (stored !== null) buildingAt(sim, HEADQUARTERS, 6, 0, stored);
  const carrier = settlerAt(sim, 1, 0, CARRIER, shop);
  return { sim, shop, carrier };
}

describe('selected carrier work diagnostics', () => {
  it('names no post for a carrier nobody hired', () => {
    const { sim, carrier } = workshopCarrier([], null);
    sim.world.remove(carrier, JobAssignment);
    sim.step();
    expect(sim.workStatus(carrier)).toEqual({ kind: 'noWorkplace' });
  });

  it('reports nothing to carry for a workshop with no input to fetch, and no reason on an errand', () => {
    const { sim, carrier } = workshopCarrier([], []);
    sim.run(SETTLE_TICKS);
    const before = sim.hashState();
    expect(sim.workStatus(carrier)).toEqual({ kind: 'nothingToCarry' });
    expect(sim.hashState()).toBe(before);

    const fetching = workshopCarrier([], [[WOOD, 5]]);
    fetching.sim.step();
    expect(fetching.sim.world.has(fetching.carrier, SupplyRun)).toBe(true);
    expect(fetching.sim.workStatus(fetching.carrier)?.kind).toBe('unknown');
  });

  it('names the finished product no store takes', () => {
    const { sim, carrier } = workshopCarrier([[PLANK, 2]], null);
    sim.run(SETTLE_TICKS);
    expect(sim.workStatus(carrier)).toEqual({
      kind: 'noOutputDestination',
      goodType: PLANK,
      reason: 'noStorage',
    });
  });

  function postedCarrier(): { sim: Simulation; carrier: Entity } {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassCellMap(12, 4) });
    const store = sim.world.create();
    sim.world.add(store, Position, { x: fx.fromInt(10), y: fx.fromInt(1) });
    sim.world.add(store, Building, {
      ...standingHouse(sim.content, HEADQUARTERS, VIKING),
      built: ONE,
      level: 0,
    });
    sim.world.add(store, Stockpile, { amounts: new Map() });
    const carrier = sim.world.create();
    sim.world.add(carrier, Position, { x: fx.fromInt(2), y: fx.fromInt(1) });
    addPerson(sim.world, carrier, {
      tribe: VIKING,
      jobType: CARRIER,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });
    sim.world.add(carrier, JobAssignment, { workplace: store });
    return { sim, carrier };
  }

  it('reports nothing to carry once its ladder stood it idle, and nothing once a pile appears', () => {
    const { sim, carrier } = postedCarrier();
    for (let i = 0; i < SETTLE_TICKS; i++) sim.step();
    const before = sim.hashState();
    expect(sim.workStatus(carrier)).toEqual({ kind: 'nothingToCarry' });
    expect(sim.hashState()).toBe(before);

    const pile = sim.world.create();
    sim.world.add(pile, Position, { x: fx.fromInt(5), y: fx.fromInt(1) });
    sim.world.add(pile, Stockpile, { amounts: new Map([[WOOD, 3]]) });
    let hauled = false;
    for (let i = 0; i < SETTLE_TICKS * 10 && !hauled; i++) {
      sim.step();
      hauled = sim.world.has(carrier, Carrying);
    }
    expect(hauled).toBe(true);
    expect(sim.workStatus(carrier)?.kind).not.toBe('nothingToCarry');
  });
});
