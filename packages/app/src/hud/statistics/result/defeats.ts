import type { SimEvent } from '@open-northland/sim';

/** The tick each player's defeat was seen at, which the world keeps nowhere: the summary's lines end
 *  there. A game loaded after a defeat never sees it. */
export interface DefeatLog {
  /** A frame's events, stepped up to `tick`. */
  onEvents(events: readonly SimEvent[], tick: number): void;
  tickOf(player: number): number | undefined;
}

export function createDefeatLog(): DefeatLog {
  const ticks = new Map<number, number>();
  return {
    onEvents(events, tick) {
      for (const event of events) {
        // A surrender is the end of a seat's play even where its defeat lands on a later check; a
        // script's announcement waits for the goal table's verdict.
        const ends =
          event.kind === 'playerSurrendered' || (event.kind === 'playerDefeated' && event.scripted !== true);
        if (ends && !ticks.has(event.player)) ticks.set(event.player, tick);
      }
    },
    tickOf: (player) => ticks.get(player),
  };
}
