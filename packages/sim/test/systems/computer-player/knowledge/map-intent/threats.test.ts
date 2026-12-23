import type { MapAiSeat, MapAiTask } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  MissionTiming,
  type SeatTerritory,
  scriptedThreats,
  threatsToward,
} from '../../../../../src/systems/computer-player/knowledge/map-intent/index.js';
import {
  type MissionDefinition,
  type MissionScript,
  SUCCESSFUL_IF,
} from '../../../../../src/systems/missions/index.js';
import { testContent } from '../../../../fixtures/content.js';

const SEAT = 0;
const RAIDER = 6;
const HOME: SeatTerritory = { anchor: { hx: 40, hy: 40 }, buildings: [] };
const FAR = { hx: 300, hy: 300 };
/** Fixture jobs: a soldier and a woodcutter. */
const SOLDIER = 31;
const WOODCUTTER = 1;
const ALWAYS_SLOT = 100000;

const content = testContent();

function attack(over: Partial<Extract<MapAiTask, { kind: 'attack' }>> = {}): MapAiTask {
  return {
    kind: 'attack',
    priority: 100,
    condition: ALWAYS_SLOT,
    x: HOME.anchor.hx,
    y: HOME.anchor.hy,
    range: 50,
    min: 1,
    max: 11,
    rallyX: HOME.anchor.hx,
    rallyY: HOME.anchor.hy,
    stance: 1,
    ...over,
  };
}

function program(player: number, tasks: readonly MapAiTask[], over: Partial<MapAiSeat> = {}): MapAiSeat {
  return {
    player,
    allDisabled: false,
    computerDisabled: true,
    disabledComputerModules: [],
    conditions: [],
    tasks: [...tasks],
    ...over,
  };
}

function mission(over: Partial<MissionDefinition>): MissionDefinition {
  return { successfullIf: SUCCESSFUL_IF.all, active: true, visible: false, goals: [], results: [], ...over };
}

function towardSeat(mapAi: readonly MapAiSeat[], missions: readonly MissionDefinition[] = []) {
  const script: MissionScript = { missions };
  return threatsToward(scriptedThreats(content, script, new MissionTiming(script), mapAi), SEAT, HOME);
}

describe('scripted threats toward a seat', () => {
  it('keeps another seat`s attack on the seat`s home and drops a far one and the seat`s own', () => {
    const found = towardSeat([
      program(RAIDER, [attack(), attack({ x: FAR.hx, y: FAR.hy })]),
      program(SEAT, [attack()]),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      source: 'mapAiAttack',
      player: RAIDER,
      task: 0,
      trigger: { kind: 'always' },
      distance: 0,
    });
  });

  it('ignores a program the map disables', () => {
    expect(towardSeat([program(RAIDER, [attack()], { allDisabled: true })])).toEqual([]);
  });

  it('follows a mission`s spawned fighters to where it sends them', () => {
    const found = towardSeat(
      [],
      [
        mission({
          goals: [{ opcode: 'TimeGone', seconds: 10 }],
          results: [
            {
              opcode: 'SetHumanX',
              player: RAIDER,
              tribe: 1,
              job: SOLDIER,
              point: FAR,
              humanId: 100,
              behaviour: 0,
              amount: 6,
            },
            {
              opcode: 'SetHuman',
              player: RAIDER,
              tribe: 1,
              job: WOODCUTTER,
              point: FAR,
              humanId: 100,
              behaviour: 0,
            },
            { opcode: 'SendHuman', humanId: 100, point: HOME.anchor },
          ],
        }),
      ],
    );
    expect(found).toEqual([
      expect.objectContaining({
        source: 'missionSend',
        player: RAIDER,
        units: [{ job: SOLDIER, count: 6 }],
        from: [FAR],
        trigger: { kind: 'atTick', tick: 120, repeats: false },
        mission: 0,
      }),
    ]);
  });
});
