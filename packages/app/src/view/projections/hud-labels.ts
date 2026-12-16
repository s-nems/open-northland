import { formatMessage, messages } from '@open-northland/i18n';
import type { HudLabels } from '@open-northland/render';

/** Bridge the app locale catalog into render's pure HUD layout, which names a seat by its slot id. */
export function hudLabels(): HudLabels {
  const copy = messages().hud.stats;
  return {
    playerTick: (player, tick) =>
      player === null ? formatMessage(copy.tick, { tick }) : formatMessage(copy.playerTick, { player, tick }),
    population: (population) => formatMessage(copy.population, { population }),
    jobs: copy.jobs,
    stocks: copy.stocks,
    idle: copy.idle,
    job: (jobType) => formatMessage(copy.job, { jobType }),
    good: (goodType) => formatMessage(copy.good, { goodType }),
  };
}
