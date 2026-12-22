import { HOUSE_BEHAVIOUR, type MapAiTask } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { AttackOrder, setHouseBehaviour } from '../../../src/components/index.js';
import { halfCellMapFromCells, type TerrainMap } from '../../../src/index.js';
import { AI_HANDLER_ROUND_TICKS } from '../../../src/systems/ai-shared/cadence.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import {
  CONDITION_ALWAYS,
  FOE,
  placeBuilt,
  planSim,
  programOf,
  runUntil,
  STOCK_TYPE,
  seatRow,
  spawnMen,
} from '../../fixtures/map-ai-seat.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

const MAP = 128;
const RALLY = { x: 70, y: 30 };
/** The foe's store nearest the rally, and one nearer the band's start but farther from the rally. */
const NEAR_RALLY = { x: 90, y: 30 };
const NEAR_BAND = { x: 40, y: 90 };
const BAND_AT = { x: 20, y: 100 };
/** Two rounds after the seat's turn: the assignment lands on an even turn, the orders on the next. */
const TWO_TURNS = 2 * AI_HANDLER_ROUND_TICKS + 1;
/** Ample time for four armed spearmen to walk across the map and raze a store. */
const RAZE_LIMIT_TICKS = 6000;

/** A map split by a strait of water, cell columns {@link STRAIT_FROM} up to {@link STRAIT_TO}. */
const STRAIT_CELLS = { width: 70, height: 60 };
const STRAIT_FROM = 22;
const STRAIT_TO = 42;
const GRASS = 0;
const WATER = 1;
/** The rally and the band on the west shore; a store on the east shore nearer the rally than one far
 *  south on the west shore. */
const WEST_RALLY = { x: 40, y: 40 };
const WEST_BAND = { x: 10, y: 20 };
const ACROSS_STRAIT = { x: 92, y: 40 };
const WEST_FAR = { x: 10, y: 100 };

function straitMap(): TerrainMap {
  const { width, height } = STRAIT_CELLS;
  const typeIds = new Array<number>(width * height).fill(GRASS);
  for (let row = 0; row < height; row++)
    for (let col = STRAIT_FROM; col < STRAIT_TO; col++) typeIds[row * width + col] = WATER;
  return halfCellMapFromCells({ width, height, typeIds });
}

const attackFoe: MapAiTask = {
  kind: 'attackPlayer',
  priority: 10,
  condition: CONDITION_ALWAYS,
  player: FOE,
  min: 1,
  max: 0,
  rallyX: RALLY.x,
  rallyY: RALLY.y,
  stance: MILITARY_MODE.ATTACK,
};

describe('ai program - attackPlayer', () => {
  it("razes the foe's building nearest the rally first, then the next, then holds no target", () => {
    const sim = planSim(grassNodeMap(MAP, MAP), seatRow([attackFoe]));
    const nearRally = placeBuilt(sim, STOCK_TYPE, NEAR_RALLY, FOE);
    const nearBand = placeBuilt(sim, STOCK_TYPE, NEAR_BAND, FOE);
    spawnMen(sim, 4, BAND_AT);
    sim.run(TWO_TURNS);
    expect(programOf(sim).tasks[0]?.target?.entity).toBe(nearRally);
    expect(programOf(sim).soldiers.every((record) => record.task === 0)).toBe(true);

    // The store nearer the band stands until the one nearest the rally fell.
    expect(runUntil(sim, RAZE_LIMIT_TICKS, () => !sim.world.isAlive(nearRally))).toBe(true);
    expect(sim.world.isAlive(nearBand)).toBe(true);
    expect(runUntil(sim, RAZE_LIMIT_TICKS, () => !sim.world.isAlive(nearBand))).toBe(true);
    sim.run(TWO_TURNS);
    expect(programOf(sim).tasks[0]?.target).toBeUndefined();
    expect(programOf(sim).soldiers.every((record) => record.task === null)).toBe(true);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('drops a house a map script makes indestructible and calls its men off it', () => {
    const sim = planSim(grassNodeMap(MAP, MAP), seatRow([attackFoe]));
    const nearRally = placeBuilt(sim, STOCK_TYPE, NEAR_RALLY, FOE);
    const nearBand = placeBuilt(sim, STOCK_TYPE, NEAR_BAND, FOE);
    const men = spawnMen(sim, 2, BAND_AT);
    const aims = () => men.map((e) => sim.world.tryGet(e, AttackOrder)?.target);
    sim.run(TWO_TURNS);
    expect(programOf(sim).tasks[0]?.target?.entity).toBe(nearRally);
    expect(aims()).toEqual([nearRally, nearRally]);

    setHouseBehaviour(sim.world, nearRally, HOUSE_BEHAVIOUR.INDESTRUCTIBLE, true);
    const switched = (): boolean => aims().every((target) => target === nearBand);
    expect(runUntil(sim, TWO_TURNS, switched)).toBe(true);
    expect(programOf(sim).tasks[0]?.target?.entity).toBe(nearBand);

    setHouseBehaviour(sim.world, nearBand, HOUSE_BEHAVIOUR.INDESTRUCTIBLE, true);
    sim.run(TWO_TURNS);
    expect(programOf(sim).tasks[0]?.target).toBeUndefined();
    expect(aims()).toEqual([undefined, undefined]);
  });

  it("strikes only what stands on the rally point's land, and takes nobody for a seat across water", () => {
    const sim = planSim(straitMap(), seatRow([{ ...attackFoe, rallyX: WEST_RALLY.x, rallyY: WEST_RALLY.y }]));
    const across = placeBuilt(sim, STOCK_TYPE, ACROSS_STRAIT, FOE);
    spawnMen(sim, 2, WEST_BAND);
    sim.run(TWO_TURNS);
    expect(programOf(sim).tasks[0]?.target).toBeUndefined();
    expect(programOf(sim).soldiers.map((record) => record.task)).toEqual([null, null]);

    // A building farther from the rally but on its land is the target, though the one across is nearer.
    const ashore = placeBuilt(sim, STOCK_TYPE, WEST_FAR, FOE);
    sim.run(TWO_TURNS);
    expect(programOf(sim).tasks[0]?.target?.entity).toBe(ashore);
    expect(sim.world.isAlive(across)).toBe(true);
  });
});
