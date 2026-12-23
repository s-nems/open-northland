import type { ContentIr } from '@open-northland/content/ir/rows';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { exportSaveGame, type MissionScript, type SimEvent, SUCCESSFUL_IF } from '@open-northland/sim';
import { buildMapWorld, restoreMapWorld } from '@open-northland/world/game/world/map-world';
import { expect, it } from 'vitest';
import { meadowMap } from '../../../../content/test/support/world-maps.js';

/**
 * A scripted world opens on its briefing: each entry's boot hands over a world whose first live tick
 * runs the script's load pass, so the frame loop collects the opening `PlayCutscene`. A sub-mission
 * reaches the player as a save taken at boot, and its first tick after the restore does the same.
 */

const MAP_SIDE = 12;
const PAGE = 500;

const map = meadowMap(MAP_SIDE, MAP_SIDE);
const missions: MissionScript = {
  missions: [
    {
      active: true,
      visible: true,
      successfullIf: SUCCESSFUL_IF.all,
      goals: [],
      results: [{ opcode: 'PlayCutscene', cutscene: PAGE, replay: true }],
    },
  ],
};
const options = {
  seed: 7,
  map,
  ir: {} as ContentIr,
  content: {},
  machineSeats: [],
  assistantSeats: [],
  ...NO_RULE_OVERRIDES,
  missions: null,
  script: { missions },
};
const OPENING: SimEvent = { kind: 'missionCutscene', mission: 0, page: PAGE, replay: true, seat: null };

it('fires the opening briefing on the first tick after boot, not inside it', () => {
  const { sim } = buildMapWorld(options);
  expect(sim.missionBriefingHistory()).toEqual([]);
  sim.step();
  expect(sim.events.current()).toContainEqual(OPENING);
  expect(sim.missionBriefingPage()).toBe(PAGE);
});

it('fires it on the first tick after a save taken at boot is restored', () => {
  const { sim } = buildMapWorld(options);
  const { sim: restored } = restoreMapWorld(options, exportSaveGame(sim, { mapId: 'child' }));
  restored.step();
  expect(restored.events.current()).toContainEqual(OPENING);
});
