import type { GrowingSpriteSheet } from '../../../content/sprite-sheet/index.js';
import { diag } from '../../../diag/index.js';

/** The peoples whose art the view's sheet holds, which grow as the map gains people of another. */
export interface TribeArt {
  /** Resolves once the sheet draws every people of `tribes`, loading each it lacks once. A people whose
   *  art fails to load resolves too, drawn by the base people's art as a match would draw it. */
  ready(tribes: readonly number[]): Promise<void>;
}

/** The art of `sheet`, which holds the peoples of `loaded` already. */
export function createTribeArt(sheet: Pick<GrowingSpriteSheet, 'grow'>, loaded: readonly number[]): TribeArt {
  const held = new Map<number, Promise<void>>(loaded.map((tribe) => [tribe, Promise.resolve()]));
  const loadedOf = (tribe: number): Promise<void> => {
    let loading = held.get(tribe);
    if (loading === undefined) {
      loading = sheet.grow(tribe).catch((error: unknown) => {
        diag.warn('content', `the art of people ${tribe} did not load (${String(error)})`);
      });
      held.set(tribe, loading);
    }
    return loading;
  };
  return {
    ready: async (tribes) => {
      await Promise.all(tribes.map(loadedOf));
    },
  };
}
