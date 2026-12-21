import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  Health,
  MissionObjectId,
  OwnPool,
  Position,
  Stockpile,
  UnderConstruction,
  UnlimitedStock,
  UpgradeLocked,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { ONE, type Simulation } from '../../../../src/index.js';
import { nodeOfPosition } from '../../../../src/nav/halfcell.js';
import type { MissionResultOp } from '../../../../src/systems/missions/index.js';
import { missionObjects } from '../../../../src/systems/missions/index.js';
import { houseRef, placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { firingSim, HUT, HUT_LARGE, houseContent, LOAD_PASS, POINT, VIKING } from '../support.js';

const ID = 5;
const WOOD = 1;
/** A fixture wonder: one typeId whose `[GfxHouse]` record draws three levels, with a wood shelf and a
 *  wood bill, so a scripted site stays one. */
const WONDER = 40;
const WONDER_TOP = 2;

const WONDER_SECOND_STAGE = 1;
/** The pool a map gives its house in place of its type's. */
const OWN_POOL = 5000;

function setHouse(content: ContentSet, typeId: number, built = true, stage = 0): MissionResultOp {
  return {
    opcode: 'SetHouse',
    player: 1,
    houseName: houseRef(content, typeId, VIKING, stage),
    level: 0,
    built,
    point: POINT,
    objectId: ID,
  };
}

function extend(level: number): MissionResultOp {
  return { opcode: 'SetHouseExtensionLevel', objectId: ID, amount: level };
}

function wonderContent(): ContentSet {
  const base = houseContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          typeId: WONDER,
          id: 'wonder',
          kind: 'wonder',
          hitpoints: 1000,
          construction: [{ goodType: WOOD, amount: 1 }],
          stock: [{ goodType: WOOD, capacity: 10 }],
        },
      ],
      buildingBobs: [
        ...base.buildingBobs,
        ...[0, 1, WONDER_TOP].map((level) => ({
          tribeId: VIKING,
          typeId: WONDER,
          level,
          bmd: 'wonders',
          paletteName: 'wonders',
          bobId: level,
        })),
      ],
    }),
  );
}

/** {@link wonderContent} with the wonder's default look drawn at its first stage alone, beside a second
 *  look of the wonder that draws all three. */
function oneStageWonderContent(): ContentSet {
  const base = wonderContent();
  const wonder = base.buildingLooks.find((look) => look.typeId === WONDER);
  if (wonder === undefined) throw new Error('the fixture has no wonder look');
  return parseContentSet({
    ...base,
    buildingLooks: [
      ...base.buildingLooks.map((look) => (look === wonder ? { ...look, stageLevels: [0] } : look)),
      { ...wonder, variant: 'full' },
    ],
  });
}

/** A world whose map stands a house of `typeId` with the script's id, held to its tier with a pool of its
 *  own, on which `results` fire. */
function heldHouseSim(content: ContentSet, typeId: number, results: readonly MissionResultOp[]): Simulation {
  const sim = firingSim(results, content);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(content, typeId, VIKING),
    x: POINT.hx,
    y: POINT.hy,
    force: true,
    missionId: ID,
    hitpoints: OWN_POOL,
    noUpgrade: true,
    noStockLimit: true,
  });
  sim.run(LOAD_PASS);
  return sim;
}

function house(sim: Simulation): Entity {
  const [e, ...rest] = missionObjects(sim.world, ID);
  if (e === undefined || rest.length > 0) throw new Error('expected one house');
  return e;
}

function failures(sim: Simulation): unknown[] {
  return sim.events.current().filter((e) => e.kind === 'missionResultFailed');
}

describe('SetHouse', () => {
  it('stands a wonder at the stage the line names', () => {
    const sim = firingSim([setHouse(wonderContent(), WONDER, true, WONDER_SECOND_STAGE)], wonderContent());
    sim.run(LOAD_PASS);
    expect(sim.world.get(house(sim), Building)).toMatchObject({
      buildingType: WONDER,
      level: WONDER_SECOND_STAGE,
      built: ONE,
    });
  });

  it('lays a wonder site at the stage the line names', () => {
    const sim = firingSim([setHouse(wonderContent(), WONDER, false, WONDER_SECOND_STAGE)], wonderContent());
    sim.run(LOAD_PASS);
    const e = house(sim);
    expect(sim.world.has(e, UnderConstruction)).toBe(true);
    expect(sim.world.get(e, Building)).toMatchObject({ buildingType: WONDER, level: WONDER_SECOND_STAGE });
  });
  it("stands a stage its look does not draw at the type's rung", () => {
    const content = oneStageWonderContent();
    const sim = firingSim([setHouse(content, WONDER, true, WONDER_SECOND_STAGE)], content);
    sim.run(LOAD_PASS);
    expect(sim.world.get(house(sim), Building)).toMatchObject({ buildingType: WONDER, level: 0 });
  });
});

describe('SetHouseExtensionLevel', () => {
  it('sets the house again at the next type of its chain, finished, on the same anchor', () => {
    const before = firingSim([setHouse(houseContent(), HUT)], houseContent());
    before.run(LOAD_PASS);
    const sim = firingSim([setHouse(houseContent(), HUT), extend(1)], houseContent());
    sim.run(LOAD_PASS);
    const e = house(sim);
    expect(e).not.toBe(house(before));
    expect(sim.world.get(e, Building)).toMatchObject({ buildingType: HUT_LARGE, level: 1, built: ONE });
    expect(sim.world.get(e, Health)).toEqual({ hitpoints: 300, max: 300 });
    expect(sim.world.get(e, MissionObjectId).id).toBe(ID);
    const at = sim.world.get(e, Position);
    const was = before.world.get(house(before), Position);
    expect(nodeOfPosition(at.x, at.y)).toEqual(nodeOfPosition(was.x, was.y));
    // A fresh house, not an upgrade: nothing announces one.
    expect(sim.events.current().filter((ev) => ev.kind === 'buildingUpgraded')).toEqual([]);
  });

  it('drops the old house stock', () => {
    const goods: MissionResultOp = { opcode: 'AddGoodsToHouses', objectId: ID, good: WOOD, amount: 3 };
    const stocked = firingSim([setHouse(wonderContent(), WONDER), goods], wonderContent());
    stocked.run(LOAD_PASS);
    expect(stocked.world.get(house(stocked), Stockpile).amounts.get(WOOD)).toBe(3);
    const sim = firingSim([setHouse(wonderContent(), WONDER), goods, extend(1)], wonderContent());
    sim.run(LOAD_PASS);
    expect(sim.world.get(house(sim), Stockpile).amounts.get(WOOD)).toBeUndefined();
  });

  it('finishes a construction site', () => {
    const sim = firingSim([setHouse(houseContent(), HUT, false), extend(0)], houseContent());
    sim.run(LOAD_PASS);
    const e = house(sim);
    expect(sim.world.has(e, UnderConstruction)).toBe(false);
    expect(sim.world.get(e, Building)).toMatchObject({ buildingType: HUT, level: 0, built: ONE });
  });

  it("keeps the map's hold and stock limit on the house, and its own pool only while the house keeps its type", () => {
    const raised = heldHouseSim(houseContent(), HUT, [extend(1)]);
    const e = house(raised);
    expect(raised.world.get(e, Building).buildingType).toBe(HUT_LARGE);
    expect(raised.world.has(e, UpgradeLocked)).toBe(true);
    expect(raised.world.has(e, UnlimitedStock)).toBe(true);
    expect(raised.world.has(e, OwnPool)).toBe(false);
    expect(raised.world.get(e, Health)).toEqual({ hitpoints: 300, max: 300 });

    const wonder = heldHouseSim(wonderContent(), WONDER, [extend(WONDER_TOP)]);
    const w = house(wonder);
    expect(wonder.world.get(w, Building)).toMatchObject({ buildingType: WONDER, level: WONDER_TOP });
    expect(wonder.world.has(w, UpgradeLocked)).toBe(true);
    expect(wonder.world.get(w, Health)).toEqual({ hitpoints: OWN_POOL, max: OWN_POOL });
  });

  it('walks back down the chain', () => {
    const sim = firingSim([setHouse(houseContent(), HUT), extend(1), extend(0)], houseContent());
    sim.run(LOAD_PASS);
    expect(sim.world.get(house(sim), Building)).toMatchObject({ buildingType: HUT, level: 0 });
  });

  it('keeps a wonder on its one type and moves it to the level its record draws', () => {
    const sim = firingSim(
      [setHouse(wonderContent(), WONDER), extend(1), extend(WONDER_TOP)],
      wonderContent(),
    );
    sim.run(LOAD_PASS);
    expect(sim.world.get(house(sim), Building)).toMatchObject({ buildingType: WONDER, level: WONDER_TOP });
    expect(failures(sim)).toEqual([]);
  });

  it("fails a level the house's own look does not draw, though another look of its type does", () => {
    const content = oneStageWonderContent();
    const sim = firingSim([setHouse(content, WONDER), extend(WONDER_SECOND_STAGE)], content);
    sim.run(LOAD_PASS);
    expect(sim.world.get(house(sim), Building)).toMatchObject({ buildingType: WONDER, level: 0 });
    expect(failures(sim)).toEqual([
      { kind: 'missionResultFailed', mission: 0, opcode: 'SetHouseExtensionLevel' },
    ]);
  });

  it('fails a level the type does not reach and leaves the house standing', () => {
    const sim = firingSim([setHouse(wonderContent(), WONDER), extend(WONDER_TOP + 1)], wonderContent());
    sim.run(LOAD_PASS);
    expect(sim.world.get(house(sim), Building)).toMatchObject({ buildingType: WONDER, level: 0 });
    expect(failures(sim)).toEqual([
      { kind: 'missionResultFailed', mission: 0, opcode: 'SetHouseExtensionLevel' },
    ]);
  });
});
