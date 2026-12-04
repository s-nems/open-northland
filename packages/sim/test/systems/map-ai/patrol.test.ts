import { hexDistanceBetween, MAP_AI_TICKS_PER_SECOND, type MapAiTask } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  restoreSimulation,
  type Simulation,
  serializeSaveGame,
} from '../../../src/index.js';
import { AI_HANDLER_ROUND_TICKS } from '../../../src/systems/ai-shared/cadence.js';
import { PATROL_ARRIVE_POINTS, PATROL_LEG_TICKS } from '../../../src/systems/map-ai/patrol.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import {
  CONDITION_ALWAYS,
  nodeOf,
  planSim,
  programOf,
  seatRow,
  spawnMen,
} from '../../fixtures/map-ai-seat.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

const MAP = 128;
/** The round: three points far enough apart that a band walks a while between them. */
const ROUND = [
  { x: 30, y: 30 },
  { x: 90, y: 30 },
  { x: 90, y: 90 },
];
const PAUSE_SECONDS = 10;

const patrol: Extract<MapAiTask, { kind: 'patrol' }> = {
  kind: 'patrol',
  priority: 10,
  condition: CONDITION_ALWAYS,
  points: ROUND,
  min: 1,
  max: 0,
  stance: MILITARY_MODE.ATTACK,
  pauseTicks: PAUSE_SECONDS * MAP_AI_TICKS_PER_SECOND,
};

/** Where the band's round stands: the point it walks to and whether it stands there. */
function legOf(sim: Simulation): { point: number; standing: boolean } | undefined {
  const leg = programOf(sim).tasks[0]?.patrol;
  return leg === undefined ? undefined : { point: leg.point, standing: leg.resumeAt !== null };
}

/** Step until the band sets out for another point, at most a leg's walk and pause; the point it left,
 *  whether every man stood within reach of it when it did, and whether it stood there its pause. */
function nextLeg(
  sim: Simulation,
  band: readonly Entity[],
): { left: number; there: boolean; paused: boolean } {
  const start = legOf(sim)?.point;
  if (start === undefined) throw new Error('the patrol has not set out');
  const point = ROUND[start];
  if (point === undefined) throw new Error('the round has no such point');
  let there = false;
  let stood = 0;
  for (let tick = 0; tick < PATROL_LEG_TICKS + patrol.pauseTicks; tick++) {
    there = band.every((e) => {
      const at = nodeOf(sim, e);
      return hexDistanceBetween(at.hx, at.hy, point.x, point.y) <= PATROL_ARRIVE_POINTS;
    });
    if (legOf(sim)?.standing === true) stood++;
    sim.step();
    if (legOf(sim)?.point !== start) return { left: start, there, paused: stood >= patrol.pauseTicks };
  }
  throw new Error(`the patrol never left point ${start}`);
}

describe('ai program - patrol', () => {
  it('walks its band through the points in order and round again, standing at each, across a save', () => {
    const sim = planSim(grassNodeMap(MAP, MAP), seatRow([patrol]));
    const band = spawnMen(sim, 3, { x: 20, y: 20 });
    sim.run(AI_HANDLER_ROUND_TICKS);
    expect(legOf(sim)).toEqual({ point: 0, standing: false });
    expect(nextLeg(sim, band)).toEqual({ left: 0, there: true, paused: true });
    expect(nextLeg(sim, band)).toEqual({ left: 1, there: true, paused: true });

    // Mid-round, on the way to the last point, the game is saved and played on from the save.
    const bytes = serializeSaveGame(exportSaveGame(sim));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(bytes)), {
      content: sim.content,
      map: grassNodeMap(MAP, MAP),
      ...(sim.mapAiScript !== undefined ? { mapAiScript: sim.mapAiScript } : {}),
    });
    expect(restored.hashState()).toBe(sim.hashState());
    expect(legOf(restored)).toEqual({ point: 2, standing: false });
    expect(nextLeg(restored, band)).toEqual({ left: 2, there: true, paused: true });
    expect(nextLeg(restored, band)).toEqual({ left: 0, there: true, paused: true });
    expect(legOf(restored)?.point).toBe(1);
    expect(restored.checkInvariants()).toEqual([]);
  });
});
