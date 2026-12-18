import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  appendDeathRecord,
  appendHistorySamples,
  FOG_MODE,
  RoadSite,
  recordKill,
  Settler,
  seatPassenger,
  soldierKitKey,
  Vehicle,
  VehicleDrive,
} from '../../src/components/index.js';
import type { Entity } from '../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../src/index.js';
import { layRoad } from '../../src/systems/roads/index.js';
import { playerSample } from '../../src/systems/statistics/census.js';
import { boardRider } from '../../src/systems/vehicles/index.js';
import { allyVision } from '../fixtures/allies.js';
import { placing } from '../fixtures/buildings.js';
import { testContent } from '../fixtures/content.js';
import { ctxOf } from '../fixtures/context.js';
import { grassCellMap } from '../fixtures/terrain.js';

/** Golden guard of the persisted layout: a change that moves the bytes - content, IR, behavior anywhere
 *  in the fixture's tick schedule, or the layout itself - regenerates this one file, and a layout change
 *  also bumps SAVE_FORMAT_VERSION in the same commit. */
const FIXTURE_PATH = fileURLToPath(new URL('../fixtures/save.golden', import.meta.url));

const VIKING = 1;
const P0 = 0;
const P1 = 1;
const JOB_IDLE = 0;
const JOB_SCOUT = 27;
const JOB_CIVILIAN = 6;
/** The fixture's hero profession and Hatchie, the hero a spawn names beside it. */
const JOB_HERO = 42;
const HATSCHI = 4;
/** The fixture's monster tribe and its one species. */
const MONSTER_TRIBE = 16;
const MONSTER_SPECIES = 1;
const HQ_BUILDING = 1;
const WOOD_GOOD = 1;
const SHOES_GOOD = 8;
const TOOL_GOOD = 11;
const HANDCART = 1;
const MAP_CELLS = 8;
/** A reveal in the far corner, so the mask holds the revealed byte beside the scout's sight. */
const REVEAL_POINT = { hx: 14, hy: 14 };
const REVEAL_RANGE = 1;
const FIXTURE_TICKS = 24;
/** A road stretch under the cart's drive east. */
const ROAD_ROW = 4;
const ROAD_FROM_HX = 12;
const ROAD_TO_HX = 15;
/** The fixture map, one of its sub-maps and the rules fingerprint of its documents, so the header
 *  holds every world field. */
const FIXTURE_WORLD = {
  mapId: 'fixture',
  subMapId: 's1',
  mapRulesFingerprint: 'f1'.repeat(32),
} as const;
/** A dead man the fixture's death record names: an id past the fixture's entities, a name and a
 *  workplace id that no longer stand. */
const FALLEN_SETTLER = 1000 as Entity;
const FALLEN_WORKPLACE = 1001 as Entity;
const FALLEN_NAME_POOL = 'viking_male';
const FALLEN_NAME = 'Olaf';
/** A road ordered but not yet laid. */
const ROAD_SITE = { hx: 2, hy: 12 };

/** The world the fixture freezes: every section populated - an allied-vision pair and its fog mask
 *  from a scout and a script-style reveal, several component stores including a vehicle's, a growing
 *  girl's of her seat's people, a hero's, a monster's and the road network and a road site, a statistics
 *  sample, a death record with its kill, an advanced rng stream, and one pending envelope. */
function fixtureSim(): Simulation {
  const sim = new Simulation({ seed: 9, content: testContent(), map: grassCellMap(MAP_CELLS, MAP_CELLS) });
  sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.RECON_FOG_OF_WAR });
  allyVision(sim, P0, P1);
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: JOB_SCOUT, x: 4, y: 4, tribe: VIKING, owner: P0 });
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: JOB_IDLE, x: 8, y: 8, tribe: VIKING, owner: P0 });
  // A girl of her seat's people, so the layout holds a growing settler's stage, a sex and a membership.
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: JOB_CIVILIAN,
    stage: 'child',
    female: true,
    membership: 'seat',
    x: 2,
    y: 8,
    tribe: VIKING,
    owner: P0,
  });
  // A hero, so the layout holds which hero a person of the hero profession is.
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: JOB_HERO,
    hero: HATSCHI,
    x: 4,
    y: 12,
    tribe: VIKING,
    owner: P0,
  });
  // A monster, so the layout holds the species of a person who holds no profession.
  sim.enqueueSetup({
    kind: 'spawnSettler',
    species: MONSTER_SPECIES,
    x: 14,
    y: 14,
    tribe: MONSTER_TRIBE,
    owner: P0,
  });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HQ_BUILDING, VIKING),
    x: 10,
    y: 10,
    owner: P0,
  });
  sim.enqueueSetup({ kind: 'placeRoadSite', x: ROAD_SITE.hx, y: ROAD_SITE.hy, tribe: VIKING, owner: P0 });
  sim.enqueueSetup({ kind: 'dropGood', good: WOOD_GOOD, x: 6, y: 6, amount: 3 });
  sim.enqueueSetup({ kind: 'dropGood', good: SHOES_GOOD, x: 6, y: 8, amount: 1 });
  sim.enqueueSetup({ kind: 'dropGood', good: TOOL_GOOD, x: 6, y: 10, amount: 1 });
  sim.enqueueSetup({ kind: 'createVehicle', vehicleType: HANDCART, x: 12, y: 4, tribe: VIKING, owner: P0 });
  sim.run(FIXTURE_TICKS);
  sim.fog?.revealArea(P0, REVEAL_POINT, REVEAL_RANGE);
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('save fixture sim has no terrain');
  const road = [];
  for (let hx = ROAD_FROM_HX; hx <= ROAD_TO_HX; hx++) road.push(terrain.nodeAt(hx, ROAD_ROW));
  layRoad(sim.world, terrain, road);
  const scout = [...sim.world.query(Settler)][0];
  if (scout === undefined) throw new Error('save fixture scout missing');
  sim.enqueueSetup({ kind: 'equipGood', entity: scout, group: 'boots', slot: 0, goodType: SHOES_GOOD });
  sim.enqueueSetup({ kind: 'equipGood', entity: scout, group: 'tool', slot: 0, goodType: TOOL_GOOD });
  // The idle settler commands the cart from inside (seated and boarded directly, the way the boarding
  // drive leaves it), so the frozen world holds a rider off the map and, after the goto, a leg under way.
  const [cart] = sim.world.query(Vehicle);
  const idle = [...sim.world.query(Settler)][1];
  if (cart === undefined || idle === undefined) throw new Error('save fixture cart or idle settler missing');
  if (!seatPassenger(sim.world, cart, idle)) throw new Error('save fixture commander seat taken');
  boardRider(sim.world, idle, cart);
  sim.enqueueSetup({ kind: 'moveVehicle', vehicle: cart, x: 20, y: 4 });
  sim.step(); // freeze one active equip order with the second intent queued behind it
  // One statistics sample of the seat, so the layout holds a history's columns.
  appendHistorySamples(sim.world, sim.tick, new Map([[P0, playerSample(sim.world, ctxOf(sim), P0, 0)]]));
  // One of the seat's men struck dead at his post by the other seat, so the layout holds a death record
  // and a combat ledger's nested counts.
  const fallen = { kind: 'civilian', kit: soldierKitKey(undefined, undefined) } as const;
  appendDeathRecord(sim.world, P0, {
    tick: sim.tick,
    settler: FALLEN_SETTLER,
    tribe: VIKING,
    name: { pool: FALLEN_NAME_POOL, name: FALLEN_NAME },
    jobType: JOB_CIVILIAN,
    kind: fallen.kind,
    workplace: FALLEN_WORKPLACE,
    workplaceType: HQ_BUILDING,
    cause: 'combat',
    at: { ...REVEAL_POINT },
    killer: P1,
  });
  recordKill(sim.world, P1, P0, fallen);
  sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  return sim;
}

describe('committed save fixture', () => {
  it('is reproduced byte for byte by exporting the fixture world', () => {
    const sim = fixtureSim();
    expect([...sim.world.query(VehicleDrive)]).toHaveLength(1); // the layout covers a drive under way
    expect([...sim.world.query(RoadSite)]).toHaveLength(1);
    const bytes = serializeSaveGame(exportSaveGame(sim, FIXTURE_WORLD));
    if (process.env.UPDATE_SAVE_FIXTURE === '1') writeFileSync(FIXTURE_PATH, `${bytes}\n`);
    expect(readFileSync(FIXTURE_PATH, 'utf8')).toBe(`${bytes}\n`);
  });

  it('parses, restores, and re-exports byte-identically on the current build', () => {
    const committed = readFileSync(FIXTURE_PATH, 'utf8').trimEnd();
    const save = parseSaveGame(JSON.parse(committed));
    const sim = restoreSimulation(save, {
      content: testContent(),
      map: grassCellMap(MAP_CELLS, MAP_CELLS),
      mapRulesFingerprint: FIXTURE_WORLD.mapRulesFingerprint,
    });
    expect(sim.checkInvariants()).toEqual([]);
    expect(serializeSaveGame(exportSaveGame(sim, FIXTURE_WORLD))).toBe(committed);
  });
});
