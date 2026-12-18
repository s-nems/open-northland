import {
  appendHistorySamples,
  HISTORY_SAMPLE_TICKS,
  isSampledPlayer,
  MAX_PLAYERS,
  type PlayerSample,
  technologiesByPlayer,
} from '../../components/index.js';
import { ownedBuildings, ownedSettlers } from '../ai-shared/seat-roster.js';
import type { System } from '../context.js';
import { playerSample } from './census.js';

/**
 * Samples every player's statistics once per {@link HISTORY_SAMPLE_TICKS}. A player enters the history
 * at the first sample it owns a person or a building at and is sampled from then on, so a seat that
 * died out keeps its row.
 */
export const statisticsSystem: System = (world, ctx) => {
  if (ctx.tick === 0 || ctx.tick % HISTORY_SAMPLE_TICKS !== 0) return;
  const technologies = technologiesByPlayer(world);
  const samples = new Map<number, PlayerSample>();
  for (let player = 0; player < MAX_PLAYERS; player++) {
    const holds = ownedSettlers(world, player).length > 0 || ownedBuildings(world, player).length > 0;
    if (!holds && !isSampledPlayer(world, player)) continue;
    samples.set(player, playerSample(world, ctx, player, technologies.get(player) ?? 0));
  }
  appendHistorySamples(world, ctx.tick, samples);
};
