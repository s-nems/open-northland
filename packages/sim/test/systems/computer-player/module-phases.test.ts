import { describe, expect, it } from 'vitest';
import { AiControl } from '../../../src/components/index.js';
import { exportSaveGame, parseSaveGame, restoreSimulation, serializeSaveGame } from '../../../src/index.js';
import {
  COMPUTER_DECISION_INTERVAL_TICKS,
  COMPUTER_MODULE_PHASE_TICKS,
  computerDecisionDue,
} from '../../../src/systems/computer-player/index.js';
import { aiContent } from '../../fixtures/ai-content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import { aiSim, placeHq, placeResources, SEAT, spawnMen } from './support.js';

/** Ticks the round trip plays on, a few decisions of every module. */
const PLAYED_TICKS = 4 * COMPUTER_DECISION_INTERVAL_TICKS;
const MEN = 12;

/** The first tick from `from` on which `SEAT`'s decision begins. */
function slotFrom(from: number): number {
  let tick = from;
  while (!computerDecisionDue(tick, SEAT)) tick++;
  return tick;
}

describe('AI decision phases', () => {
  it('restores a save taken between the modules of one decision and plays on identically', () => {
    const sim = aiSim();
    placeHq(sim);
    spawnMen(sim, MEN);
    placeResources(sim);
    sim.world.add(sim.world.create(), AiControl, {
      player: SEAT,
      modules: {
        collectResources: true,
        guideBuild: true,
        homeExpansion: true,
        houseBuild: true,
        houseUpgrade: true,
        military: true,
        roadBuild: true,
      },
      computerEnabled: true,
      mapAiEnabled: false,
      difficulty: 'hard',
    });
    // Stop just after a decision's first module, with the rest still to run.
    const stopAt = slotFrom(COMPUTER_DECISION_INTERVAL_TICKS) + COMPUTER_MODULE_PHASE_TICKS;
    while (sim.tick < stopAt) sim.step();
    const bytes = serializeSaveGame(exportSaveGame(sim));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(bytes)), {
      content: aiContent(),
      map: grassNodeMap(64, 32),
    });
    expect(restored.hashState()).toBe(sim.hashState());
    for (let i = 0; i < PLAYED_TICKS; i++) {
      sim.step();
      restored.step();
    }
    expect(restored.hashState()).toBe(sim.hashState());
  });
});
