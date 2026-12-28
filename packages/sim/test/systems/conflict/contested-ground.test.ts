import { footprintCellDx, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  FOG_MODE,
  Garrison,
  Position,
  Settler,
  setDiplomacyStance,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { type Paper, positionOfNode, Simulation } from '../../../src/index.js';
import {
  armyUnderPlots,
  CONTESTED_GROUND_RADIUS_NODES,
  CONTESTED_SIEGE_RADIUS_POINTS,
  contestedGroundFor,
} from '../../../src/systems/conflict/contested-ground.js';
import { VISION_CADENCE_TICKS } from '../../../src/systems/vision/index.js';
import { aiContent, aiContentWithPlots } from '../../fixtures/ai-content.js';
import { placing } from '../../fixtures/buildings.js';
import { combatContent } from '../../fixtures/content/combat.js';
import { economyContent } from '../../fixtures/content/economy.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { societyContent } from '../../fixtures/content/societies.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/**
 * Contested ground: the placement rule that refuses a site near a hostile army or vehicle, and the
 * `placeBuilding` gate that reads it. A deliberate divergence from the original, which places freely under
 * an enemy army, so nothing here claims fidelity.
 */

const VIKING = 1;
const SEAT = 2;
const FOE = 3;
const ALLY = 4;
const CIVILIST = 6;
const SPEARMAN = 32;
const HQ_TYPE = 1;
/** The fixture's catapult and its crew's trade, and its handcart. */
const CATAPULT = 5;
const CATAPULT_JOB = 54;
const HANDCART = 1;
/** A ship, the fixture's one vehicle whose disc is wider than its anchor. */
const SHIP = 3;
/** The weapon arming the catapult's crew, and the catapult weapon class. */
const CATAPULT_WEAPON = 21;
const CATAPULT_MAIN_TYPE = 7;
const RADIUS = CONTESTED_GROUND_RADIUS_NODES;

/** Where the fighter stands in every case. */
const CAMP = { x: 20, y: 10 };

function fresh(): Simulation {
  return new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(64, 32) });
}

function spawn(sim: Simulation, jobType: number, owner: number, at = CAMP): Entity {
  const before = new Set(sim.world.query(Settler));
  sim.enqueueSetup({ kind: 'spawnSettler', jobType, x: at.x, y: at.y, tribe: VIKING, owner });
  sim.step();
  const spawned = [...sim.world.query(Settler)].find((e) => !before.has(e));
  if (spawned === undefined) throw new Error('setup: nothing spawned');
  return spawned;
}

/** The synthetic content with a weapon for the catapult's crew, so the catapult is armed. */
function armedVehicleContent() {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      ...economyContent,
      ...combatContent,
      ...societyContent,
      jobs: [...economyContent.jobs, { typeId: CATAPULT_JOB, id: 'vehicle_catapult' }],
      weapons: [
        ...combatContent.weapons,
        {
          typeId: CATAPULT_WEAPON,
          id: 'catapult',
          tribeType: VIKING,
          jobType: CATAPULT_JOB,
          mainType: CATAPULT_MAIN_TYPE,
        },
      ],
    }),
  );
}

/** A world with one of `FOE`'s vehicles of `vehicleType`, nobody aboard, parked on the camp. */
function vehicleSim(vehicleType: number): Simulation {
  const sim = new Simulation({ seed: 1, content: armedVehicleContent(), map: grassNodeMap(128, 64) });
  sim.enqueueSetup({ kind: 'createVehicle', vehicleType, ...CAMP, tribe: VIKING, owner: FOE });
  sim.step();
  return sim;
}

function groundOf(sim: Simulation, player: number) {
  return contestedGroundFor(sim.world, sim.content, sim.fog, player);
}

function contestedFor(sim: Simulation, player: number, at: { x: number; y: number }): boolean {
  return groundOf(sim, player).contested(at.x, at.y);
}

describe('contested ground - who contests it', () => {
  it('a hostile fighter contests the ground within the radius and nothing beyond it', () => {
    const sim = fresh();
    spawn(sim, SPEARMAN, FOE);

    expect(contestedFor(sim, SEAT, CAMP)).toBe(true);
    expect(contestedFor(sim, SEAT, { x: CAMP.x + RADIUS, y: CAMP.y })).toBe(true);
    expect(contestedFor(sim, SEAT, { x: CAMP.x + RADIUS + 1, y: CAMP.y })).toBe(false);
    expect(contestedFor(sim, SEAT, { x: CAMP.x + 5, y: CAMP.y + RADIUS - 5 })).toBe(true);
  });

  it('counts only the fighters the seat can see', () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.RECON_FOG_OF_WAR });
    spawn(sim, SPEARMAN, FOE);
    // Nobody of the seat's is near, so the fighter stands in its fog: the ghost is no enemy detector.
    expect(contestedFor(sim, SEAT, CAMP)).toBe(false);

    // An eye of the seat's within civilian vision of him, once the masks next rebuild.
    spawn(sim, CIVILIST, SEAT, { x: CAMP.x + 8, y: CAMP.y });
    sim.run(VISION_CADENCE_TICKS);
    expect(contestedFor(sim, SEAT, CAMP)).toBe(true);
  });

  it("is contested by neither a civilian, the seat's own soldier, nor a friendly seat's", () => {
    const sim = fresh();
    spawn(sim, CIVILIST, FOE);
    spawn(sim, SPEARMAN, SEAT);
    setDiplomacyStance(sim.world, ALLY, SEAT, 'friend');
    spawn(sim, SPEARMAN, ALLY);

    expect(contestedFor(sim, SEAT, CAMP)).toBe(false);
  });

  it("is not contested by a lobby peace partner's soldier while the peace holds", () => {
    const sim = fresh();
    sim.enqueueSetup({ kind: 'setPeaceTime', untilTick: 10_000, players: [SEAT, FOE] });
    spawn(sim, SPEARMAN, FOE);

    expect(contestedFor(sim, SEAT, CAMP)).toBe(false);
  });

  it('a fighter holding his tower post is a fortification, not an army', () => {
    const sim = fresh();
    const post = sim.world.create();
    sim.world.add(post, Position, positionOfNode(CAMP.x, CAMP.y));
    const archer = spawn(sim, SPEARMAN, FOE, { x: CAMP.x + 4, y: CAMP.y });
    expect(contestedFor(sim, SEAT, CAMP)).toBe(true);

    const at = sim.world.get(post, Position);
    sim.world.add(archer, Garrison, { post, returnTo: { x: at.x, y: at.y } });
    Object.assign(sim.world.mut(archer, Position), { x: at.x, y: at.y });
    expect(contestedFor(sim, SEAT, CAMP)).toBe(false);
  });

  it('an empty hostile catapult contests as far as it looks for a target, measured in map points', () => {
    const sim = vehicleSim(CATAPULT);
    const r = CONTESTED_SIEGE_RADIUS_POINTS;

    expect(contestedFor(sim, SEAT, { x: CAMP.x + r, y: CAMP.y })).toBe(true);
    expect(contestedFor(sim, SEAT, { x: CAMP.x + r + 1, y: CAMP.y })).toBe(false);
    // Off its row the reach is a hexagon, wider than a diamond: r map points here are 1.5 r nodes.
    expect(contestedFor(sim, SEAT, { x: CAMP.x + r / 2, y: CAMP.y + r })).toBe(true);
    expect(contestedFor(sim, SEAT, { x: CAMP.x + r / 2 + 1, y: CAMP.y + r })).toBe(false);
    expect(contestedFor(sim, FOE, CAMP)).toBe(false);
  });

  it('an unarmed hostile vehicle contests as a fighter does', () => {
    const sim = vehicleSim(HANDCART);

    expect(contestedFor(sim, SEAT, { x: CAMP.x + RADIUS, y: CAMP.y })).toBe(true);
    expect(contestedFor(sim, SEAT, { x: CAMP.x + RADIUS + 1, y: CAMP.y })).toBe(false);
  });
});

describe('placeBuilding - refusing a site under the enemy army', () => {
  const SITE = { x: CAMP.x + 6, y: CAMP.y };

  function place(
    sim: Simulation,
    owner: number | undefined,
    extra: { force?: true; paper?: Paper; x?: number } = {},
  ): void {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HQ_TYPE, VIKING),
      x: SITE.x,
      y: SITE.y,
      ...(owner === undefined ? {} : { owner }),
      ...extra,
    });
    sim.step();
  }

  function buildings(sim: Simulation): number {
    return [...sim.world.query(Building)].length;
  }

  it("drops the seat's placement while a hostile fighter stands over it, and lands it once he is gone", () => {
    const sim = fresh();
    const man = spawn(sim, SPEARMAN, FOE);
    place(sim, SEAT);
    expect(buildings(sim)).toBe(0);

    sim.world.destroy(man);
    place(sim, SEAT);
    expect(buildings(sim)).toBe(1);
  });

  it('lets a paper stand its building under the enemy army, once', () => {
    const paper: Paper = { kind: 'placeHouse', param: HQ_TYPE };
    const sim = fresh();
    spawn(sim, SPEARMAN, FOE);
    sim.enqueueSetup({ kind: 'grantPaper', player: SEAT, paper });
    place(sim, SEAT, { paper });
    expect(buildings(sim)).toBe(1);
    expect(sim.papers(SEAT)).toEqual([]);

    place(sim, SEAT, { paper, x: SITE.x - 18 });
    expect(buildings(sim)).toBe(1);
  });

  it('refuses a paper on a plot an enemy fighter stands on, keeps the paper, and passes one beside him', () => {
    const paper: Paper = { kind: 'placeHouse', param: HQ_TYPE };
    const sim = new Simulation({ seed: 1, content: aiContentWithPlots(), map: grassNodeMap(64, 32) });
    spawn(sim, SPEARMAN, FOE);
    sim.enqueueSetup({ kind: 'grantPaper', player: SEAT, paper });
    place(sim, SEAT, { paper, x: CAMP.x });
    expect(buildings(sim)).toBe(0);
    expect(sim.papers(SEAT)).toEqual([paper]);

    place(sim, SEAT, { paper });
    expect(buildings(sim)).toBe(1);
  });

  it('counts the whole plot and the whole disc of a vehicle, from anchors on both row parities', () => {
    const sim = vehicleSim(SHIP);
    const { stoodOn } = groundOf(sim, SEAT);
    expect(stoodOn.length).toBeGreaterThan(1);
    const plot = [
      { dx: 0, dy: 0 },
      { dx: 2, dy: 1 },
      { dx: -1, dy: -3 },
    ];
    const footprint = { blocked: [], familyBody: [], workArea: [], reserved: plot };
    const area = { minHx: 0, minHy: 0, maxHx: 2 * CAMP.x, maxHy: 2 * CAMP.y };
    const under = armyUnderPlots(stoodOn, footprint, area);
    const width = area.maxHx + 1;
    const expected = Array.from(under, (_, i) => {
      const [x, y] = [i % width, Math.floor(i / width)];
      return plot.some((c) => stoodOn.some((n) => n.hx === x + footprintCellDx(y, c) && n.hy === y + c.dy));
    });
    expect(Array.from(under, (node) => node === 1)).toEqual(expected);
  });

  it('lets an authored placement and an ownerless one through - neither is a seat building', () => {
    const sim = fresh();
    spawn(sim, SPEARMAN, FOE);
    place(sim, SEAT, { force: true });
    place(sim, undefined);
    expect(buildings(sim)).toBe(2);
  });
});
