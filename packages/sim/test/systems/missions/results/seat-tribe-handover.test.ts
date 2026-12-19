import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Health, JobAssignment, Person, Settler } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation, systems } from '../../../../src/index.js';
import type { MissionResultOp, MissionSeatTribe } from '../../../../src/systems/missions/index.js';
import { missionObjects } from '../../../../src/systems/missions/index.js';
import { houseRef, nationOf, placing } from '../../../fixtures/buildings.js';
import { AXE_SOLDIER, armedContent, SOLDIER_AXE_GOOD } from '../../../fixtures/content/armed.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  enableMissions,
  FRANK,
  firingMission,
  HUT,
  HUT_FOOTPRINT,
  houseContent,
  LOAD_PASS,
  MAP_NODES,
  POINT,
  runLoadPass,
  SOLDIER,
  VIKING,
  WOODCUTTER,
} from '../support.js';

/** A handover that delivers the re-tribed seat's authored people moves them to the chosen people. */

const SARACEN = 4;
/** The fixture's headquarters, which the soldier is posted to. */
const HEADQUARTERS = 1;
const PERSON_SEAT = 0;
const COMPUTER_SEAT = 2;
const STAGING_SEAT = 3;
/** The fixture's hero profession and Hatchie, the hero a line names beside it. */
const HERO_PROFESSION = 42;
const HATSCHI = 4;
const VIKING_ID = 70;
const FRANK_ID = 71;
const HERO_ID = 72;
const HOUSE_ID = 73;
const PINNED_ID = 74;

const SEAT: MissionSeatTribe = {
  player: PERSON_SEAT,
  authored: VIKING,
  chosen: SARACEN,
};

const spawnHuman = (
  tribe: number,
  job: number,
  humanId: number,
  player = STAGING_SEAT,
  hero?: number,
): MissionResultOp => ({
  opcode: 'SetHuman',
  player,
  tribe,
  job,
  point: { hx: POINT.hx + humanId - VIKING_ID, hy: POINT.hy },
  humanId,
  behaviour: 0,
  ...(hero === undefined ? {} : { hero }),
});

const VIKING_HUT_HITPOINTS = 100;
const SARACEN_HUT_HITPOINTS = 200;
/** A quarter of the viking hut's hit points, a fraction both pools divide evenly. */
const DAMAGED_HUT_HITPOINTS = VIKING_HUT_HITPOINTS / 4;

/** The hut as real content carries it: each people's own look with its own footprint object and hit
 *  points, the saracen one shifted by `shift` cells. With `vikingOnly` the hut stands in the viking set
 *  alone, a building only one nation has. */
function variantContent(shift: number, vikingOnly = false): ContentSet {
  const base = houseContent();
  const viking = base.tribes.find((tribe) => tribe.typeId === VIKING);
  const moved = {
    ...HUT_FOOTPRINT,
    blocked: HUT_FOOTPRINT.blocked.map((c) => ({ dx: c.dx + shift, dy: c.dy })),
  };
  return parseContentSet(
    withLooks({
      ...base,
      tribes:
        viking === undefined ? base.tribes : [...base.tribes, { ...viking, typeId: SARACEN, id: 'saracen' }],
      buildings: base.buildings.map((type) =>
        type.typeId !== HUT
          ? type
          : {
              ...type,
              ...(vikingOnly ? { nations: [VIKING] } : {}),
              looks: [
                {
                  nation: VIKING,
                  footprint: structuredClone(HUT_FOOTPRINT),
                  hitpoints: VIKING_HUT_HITPOINTS,
                },
                { nation: SARACEN, footprint: moved, hitpoints: SARACEN_HUT_HITPOINTS },
              ],
            },
      ),
    }),
  );
}

/** {@link variantContent} with the viking hut drawn at a second stage the saracen hut lacks. */
function stagedHutContent(): ContentSet {
  const base = variantContent(0);
  const vikingSet = base.tribes.find((tribe) => tribe.typeId === VIKING)?.buildingSet;
  const look = base.buildingLooks.find((row) => row.set === vikingSet && row.typeId === HUT);
  const body = base.buildingBobs.find((row) => row.editName === look?.record.editName);
  if (look === undefined || body === undefined) throw new Error('the fixture has no viking hut');
  return parseContentSet({
    ...base,
    buildingLooks: base.buildingLooks.map((row) => (row === look ? { ...row, stageLevels: [0, 1] } : row)),
    buildingBobs: [...base.buildingBobs, { ...body, level: 1 }],
  });
}

function handoverSim(
  handovers: readonly MissionResultOp[],
  seatTribes: readonly MissionSeatTribe[],
  content: ContentSet = variantContent(0),
) {
  const sim = new Simulation({
    seed: 1,
    content,
    map: grassNodeMap(MAP_NODES, MAP_NODES),
    missions: {
      missions: [
        firingMission([
          spawnHuman(VIKING, WOODCUTTER, VIKING_ID),
          spawnHuman(FRANK, WOODCUTTER, FRANK_ID),
          spawnHuman(VIKING, HERO_PROFESSION, HERO_ID, STAGING_SEAT, HATSCHI),
          {
            opcode: 'SetHouse',
            player: STAGING_SEAT,
            houseName: houseRef(content, HUT, VIKING),
            level: 0,
            built: true,
            point: { hx: POINT.hx, hy: POINT.hy + 10 },
            objectId: HOUSE_ID,
          },
          ...handovers,
        ]),
      ],
      seatTribes,
    },
  });
  enableMissions(sim);
  sim.run(LOAD_PASS);
  return sim;
}

function tribeOf(sim: Simulation, id: number): number | undefined {
  const e: Entity | undefined = missionObjects(sim.world, id)[0];
  if (e === undefined) return undefined;
  if (sim.world.has(e, Person)) return sim.world.get(e, Settler).tribe;
  const building = sim.world.tryGet(e, Building);
  return building === undefined ? undefined : nationOf(sim.content, building);
}

/** A placed viking hut, of the map's own pool `hitpoints` where given, that a rule hands to the seat
 *  playing the saracens once the load pass runs. */
function handedHut(hitpoints?: number): { readonly sim: Simulation; readonly house: Entity } {
  const sim = new Simulation({
    seed: 1,
    content: variantContent(0),
    map: grassNodeMap(MAP_NODES, MAP_NODES),
    missions: {
      missions: [
        firingMission([{ opcode: 'ChangeHousesPlayerId', objectId: HOUSE_ID, player: PERSON_SEAT }]),
      ],
      seatTribes: [SEAT],
    },
  });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HUT, VIKING),
    x: POINT.hx,
    y: POINT.hy,
    owner: STAGING_SEAT,
    underConstruction: false,
    force: true,
    missionId: HOUSE_ID,
    ...(hitpoints === undefined ? {} : { hitpoints }),
  });
  sim.step();
  const house = missionObjects(sim.world, HOUSE_ID)[0];
  if (house === undefined) throw new Error('the hut was not placed');
  return { sim, house };
}

const corrections = (sim: Simulation) =>
  sim.events.current().filter((event) => event.kind === 'missionSeatTribeCorrected');

describe('the handover safety net', () => {
  it("moves a handed seat's authored people, keeping another people and a hero", () => {
    const sim = handoverSim(
      [{ opcode: 'ChangePlayerPlayerId', player: STAGING_SEAT, otherPlayer: PERSON_SEAT }],
      [SEAT],
    );
    expect(tribeOf(sim, VIKING_ID)).toBe(SARACEN);
    expect(tribeOf(sim, FRANK_ID)).toBe(FRANK);
    expect(tribeOf(sim, HERO_ID)).toBe(VIKING);
    expect(tribeOf(sim, HOUSE_ID)).toBe(SARACEN);
    const house = missionObjects(sim.world, HOUSE_ID)[0];
    expect(house === undefined ? undefined : sim.world.get(house, Health)).toMatchObject({
      hitpoints: SARACEN_HUT_HITPOINTS,
      max: SARACEN_HUT_HITPOINTS,
    });
    expect(corrections(sim)).toEqual([
      { kind: 'missionSeatTribeCorrected', mission: 0, opcode: 'ChangePlayerPlayerId', count: 2 },
    ]);
  });

  it("moves a human handed by id, and keeps a house only the authored nation's set has without reporting it", () => {
    const content = variantContent(0, true);
    const sim = handoverSim(
      [
        { opcode: 'ChangeHumanPlayerId', humanId: VIKING_ID, player: PERSON_SEAT },
        { opcode: 'ChangeHousesPlayerId', objectId: HOUSE_ID, player: PERSON_SEAT },
      ],
      [SEAT],
      content,
    );
    expect(tribeOf(sim, VIKING_ID)).toBe(SARACEN);
    expect(tribeOf(sim, HOUSE_ID)).toBe(VIKING);
    const house = missionObjects(sim.world, HOUSE_ID)[0];
    expect(house === undefined ? undefined : sim.world.get(house, Building).look).toBe(
      placing(content, HUT, VIKING).look,
    );
    expect(corrections(sim).map((event) => event.opcode)).toEqual(['ChangeHumanPlayerId']);
  });

  it('keeps a handed house whose footprint cells differ between the two peoples', () => {
    const sim = handoverSim(
      [{ opcode: 'ChangeHousesPlayerId', objectId: HOUSE_ID, player: PERSON_SEAT }],
      [SEAT],
      variantContent(1),
    );
    expect(tribeOf(sim, HOUSE_ID)).toBe(VIKING);
    expect(corrections(sim)).toEqual([]);
  });

  it("rescales a damaged house to its health fraction of the chosen people's hit points", () => {
    const { sim, house } = handedHut();
    expect(sim.world.get(house, Health).max).toBe(VIKING_HUT_HITPOINTS);
    sim.world.mut(house, Health).hitpoints = DAMAGED_HUT_HITPOINTS;
    runLoadPass(sim);
    expect(tribeOf(sim, HOUSE_ID)).toBe(SARACEN);
    expect(sim.world.get(house, Health)).toMatchObject({
      hitpoints: (DAMAGED_HUT_HITPOINTS * SARACEN_HUT_HITPOINTS) / VIKING_HUT_HITPOINTS,
      max: SARACEN_HUT_HITPOINTS,
    });
  });

  it('keeps the pool the map gave a handed house', () => {
    const OWN_POOL = 777;
    const { sim, house } = handedHut(OWN_POOL);
    runLoadPass(sim);
    expect(tribeOf(sim, HOUSE_ID)).toBe(SARACEN);
    expect(sim.world.get(house, Health)).toEqual({ hitpoints: OWN_POOL, max: OWN_POOL });
  });

  it("stands a handed house at its type's rung where the chosen look lacks its stage", () => {
    const content = stagedHutContent();
    const sim = new Simulation({
      seed: 1,
      content,
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          firingMission([{ opcode: 'ChangeHousesPlayerId', objectId: HOUSE_ID, player: PERSON_SEAT }]),
        ],
        seatTribes: [SEAT],
      },
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: STAGING_SEAT,
      underConstruction: false,
      force: true,
      missionId: HOUSE_ID,
      stage: 1,
    });
    sim.step();
    const house = missionObjects(sim.world, HOUSE_ID)[0];
    if (house === undefined) throw new Error('the hut was not placed');
    expect(sim.world.get(house, Building).level).toBe(1);
    runLoadPass(sim);
    expect(tribeOf(sim, HOUSE_ID)).toBe(SARACEN);
    expect(sim.world.get(house, Building).level).toBe(0);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it("leaves a thing of another re-tribed seat carrying that seat's choice", () => {
    // Seat 0 plays its authored vikings as franks, seat 2 its authored franks as vikings: the frank the
    // build placed on seat 0 is seat 0's choice, not seat 2's authored people.
    const sim = new Simulation({
      seed: 1,
      content: variantContent(0),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          firingMission([
            spawnHuman(FRANK, WOODCUTTER, FRANK_ID, PERSON_SEAT),
            { opcode: 'ChangeHumanPlayerId', humanId: FRANK_ID, player: COMPUTER_SEAT },
          ]),
        ],
        seatTribes: [
          { player: PERSON_SEAT, authored: VIKING, chosen: FRANK },
          { player: COMPUTER_SEAT, authored: FRANK, chosen: VIKING },
        ],
      },
    });
    enableMissions(sim);
    sim.run(LOAD_PASS);
    expect(tribeOf(sim, FRANK_ID)).toBe(FRANK);
    expect(corrections(sim)).toEqual([]);
  });

  it('leaves a thing handed again to the seat that already holds it', () => {
    // Seat 2 hands its viking (its choice) to seat 0, whose authored people are vikings; a second line
    // handing the same id to seat 0 delivers nothing, so the giver's choice stands.
    const handToPerson: MissionResultOp = {
      opcode: 'ChangeHumanPlayerId',
      humanId: VIKING_ID,
      player: PERSON_SEAT,
    };
    const sim = new Simulation({
      seed: 1,
      content: variantContent(0),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          firingMission([
            spawnHuman(VIKING, WOODCUTTER, VIKING_ID, COMPUTER_SEAT),
            handToPerson,
            handToPerson,
          ]),
        ],
        seatTribes: [
          { player: PERSON_SEAT, authored: VIKING, chosen: FRANK },
          { player: COMPUTER_SEAT, authored: FRANK, chosen: VIKING },
        ],
      },
    });
    enableMissions(sim);
    sim.run(LOAD_PASS);
    expect(tribeOf(sim, VIKING_ID)).toBe(VIKING);
    expect(corrections(sim)).toEqual([]);
  });

  it('moves a person pinned to the authored people as one of his seat, and leaves each his membership', () => {
    const handToPerson = (humanId: number): MissionResultOp => ({
      opcode: 'ChangeHumanPlayerId',
      humanId,
      player: PERSON_SEAT,
    });
    const sim = new Simulation({
      seed: 1,
      content: variantContent(0),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          firingMission([
            spawnHuman(VIKING, WOODCUTTER, VIKING_ID),
            {
              opcode: 'SetHuman',
              player: STAGING_SEAT,
              tribe: VIKING,
              job: WOODCUTTER,
              point: { hx: POINT.hx + PINNED_ID - VIKING_ID, hy: POINT.hy },
              humanId: PINNED_ID,
              behaviour: 0,
              pinned: true,
            },
            handToPerson(VIKING_ID),
            handToPerson(PINNED_ID),
          ]),
        ],
        seatTribes: [SEAT],
      },
    });
    enableMissions(sim);
    sim.run(LOAD_PASS);
    const membership = (id: number) => {
      const e = missionObjects(sim.world, id)[0];
      return e === undefined ? null : sim.world.get(e, Settler).membership;
    };
    expect([tribeOf(sim, VIKING_ID), tribeOf(sim, PINNED_ID)]).toEqual([SARACEN, SARACEN]);
    expect([membership(VIKING_ID), membership(PINNED_ID)]).toEqual(['seat', undefined]);
  });

  it('stays silent for a seat the session plays as the map authored it', () => {
    const sim = handoverSim(
      [{ opcode: 'ChangePlayerPlayerId', player: STAGING_SEAT, otherPlayer: PERSON_SEAT }],
      [],
    );
    expect(tribeOf(sim, VIKING_ID)).toBe(VIKING);
    expect(corrections(sim)).toEqual([]);
  });
});

describe('the handover safety net, for a soldier', () => {
  // The handover cuts a man loose from his post before his people changes, so nothing of his old class
  // stays held; the class he is played as is read off his new people.
  it('plays a re-tribed soldier as his new people plays his weapon, holding no post of his old class', () => {
    const SOLDIER_ID = 75;
    const base = armedContent();
    const viking = base.tribes.find((tribe) => tribe.typeId === VIKING);
    if (viking === undefined) throw new Error('the fixture has no vikings');
    // The saracens bind no weapon row to the axe the vikings arm their axemen with.
    const content = parseContentSet(
      withLooks({ ...base, tribes: [...base.tribes, { ...viking, typeId: SARACEN, id: 'saracen' }] }),
    );
    const sim = new Simulation({
      seed: 1,
      content,
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          firingMission([{ opcode: 'ChangeHumanPlayerId', humanId: SOLDIER_ID, player: PERSON_SEAT }]),
        ],
        seatTribes: [SEAT],
      },
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(content, HEADQUARTERS, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: 0,
      force: true,
    });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: SOLDIER,
      tribe: VIKING,
      x: POINT.hx + 4,
      y: POINT.hy,
      owner: STAGING_SEAT,
      missionId: SOLDIER_ID,
      equipment: { weapon: { goodType: SOLDIER_AXE_GOOD } },
    });
    sim.step();
    const [post] = sim.world.query(Building);
    const [soldier] = missionObjects(sim.world, SOLDIER_ID);
    if (post === undefined || soldier === undefined) throw new Error('the post or the soldier was not made');
    expect(systems.playedJobOf(sim.world, content, soldier)).toBe(AXE_SOLDIER);
    sim.world.add(soldier, JobAssignment, { workplace: post });
    enableMissions(sim);
    sim.step();
    expect(sim.world.get(soldier, Settler).tribe).toBe(SARACEN);
    expect(systems.playedJobOf(sim.world, content, soldier)).toBe(SOLDIER);
    expect(sim.world.has(soldier, JobAssignment)).toBe(false);
  });
});
