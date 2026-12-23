import { describe, expect, it } from 'vitest';
import { MoveSpeed, PathFollow, PathRoute, Position } from '../../../src/components/index.js';
import { fx, positionOfNode, Simulation } from '../../../src/index.js';
import {
  leadPoint,
  mapPointDistance,
  marksmanSpread,
  shotFlightTicks,
  shotLandDelay,
} from '../../../src/systems/conflict/shot-aim.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { addSettlerOfTribe } from '../../fixtures/settler.js';
import { grassCellMap } from '../../fixtures/terrain.js';
import { routeOf } from '../../fixtures/waypoints.js';
import { VIKING } from './combat-system/support.js';

const DRAWS = 400;
const LONG_SHOT_NODES = 20;
/** Under four nodes a quarter of the range rounds to nothing, so no shot can scatter. */
const POINT_BLANK_NODES = 3;
/** Fight points past which a bowman never scatters: the roll tops out at 99, against points plus 10. */
const MARKSMAN_POINTS = 90;
const BOW_SPEED = 8;

function sim(): Simulation {
  return new Simulation({ seed: 7, content: testContent(), map: grassCellMap(32, 32) });
}

describe('shot scatter', () => {
  it('a novice strays on most long shots, never beyond a quarter of the range', () => {
    const s = sim();
    const spreads = Array.from({ length: DRAWS }, () => marksmanSpread(ctxOf(s), LONG_SHOT_NODES, 0));
    const strays = spreads.filter((spread) => spread > 0).length;
    expect(strays).toBeGreaterThan(DRAWS / 2);
    expect(Math.max(...spreads)).toBeLessThanOrEqual(LONG_SHOT_NODES / 4);
  });

  it('a practised bowman and a point-blank shot land true', () => {
    const s = sim();
    for (let i = 0; i < DRAWS; i++) {
      expect(marksmanSpread(ctxOf(s), LONG_SHOT_NODES, MARKSMAN_POINTS)).toBe(0);
      expect(marksmanSpread(ctxOf(s), POINT_BLANK_NODES, 0)).toBe(0);
    }
  });
});

describe('leading a walker', () => {
  it('aims where a walking target will be when the shot comes down', () => {
    const s = sim();
    const walker = s.world.create();
    const start = positionOfNode(10, 10);
    s.world.add(walker, Position, { x: start.x, y: start.y });
    const pace = fx.div(fx.fromInt(1), fx.fromInt(BOW_SPEED)); // an eighth of a tile a tick
    s.world.add(walker, MoveSpeed, { perTick: pace });
    const end = positionOfNode(30, 10);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapless sim');
    s.world.add(walker, PathRoute, routeOf(terrain, [terrain.nodeAt(30, 10)]));
    s.world.add(walker, PathFollow, { index: 0, legElapsed: 0, legCost: 0 });
    const from = positionOfNode(10, 2);

    const lead = leadPoint(s.world, ctxOf(s), from, walker, BOW_SPEED);
    expect(lead.y).toBe(start.y);
    // Ahead along its walk by its pace for the flight: the map points to it times 8 over the speed.
    const flight = shotFlightTicks(mapPointDistance(from, start), BOW_SPEED);
    expect(lead.x).toBe(fx.add(start.x, fx.mul(pace, fx.fromInt(flight))));
    expect(lead.x).toBeLessThan(end.x);

    // A shot at a standing target aims at it.
    s.world.remove(walker, PathFollow);
    expect(leadPoint(s.world, ctxOf(s), from, walker, BOW_SPEED)).toEqual(start);
  });

  it('leads a walking person on the tick it steps onto a node, before its next leg is timed', () => {
    const s = sim();
    const walker = s.world.create();
    const start = positionOfNode(10, 10);
    s.world.add(walker, Position, { x: start.x, y: start.y });
    addSettlerOfTribe(s, walker, {
      tribe: VIKING,
      jobType: null,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapless sim');
    s.world.add(
      walker,
      PathRoute,
      routeOf(terrain, [terrain.nodeAt(10, 10), terrain.nodeAt(12, 10), terrain.nodeAt(30, 10)]),
    );
    s.world.add(walker, PathFollow, { index: 1, legElapsed: 0, legCost: 0 });

    const lead = leadPoint(s.world, ctxOf(s), positionOfNode(10, 2), walker, BOW_SPEED);
    expect(lead.x).toBeGreaterThan(start.x);
  });
});

describe('shot flight time', () => {
  it('strikes one tick short of the flight, and never on the release tick', () => {
    expect(shotLandDelay(16)).toBe(15);
    expect(shotLandDelay(2)).toBe(1);
    expect(shotLandDelay(1)).toBe(1);
    expect(shotLandDelay(0)).toBe(1);
  });
});
