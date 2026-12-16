import type { GrowingSpriteSheet } from '@open-northland/content/sprite-sheet/index';
import { diag } from '@open-northland/platform/log';

/** The peoples and building looks whose art the view's sheet holds, which grow as the map gains people
 *  of another and houses of other looks. */
export interface TribeArt {
  /** Resolves once the sheet draws every people of `tribes` and every look of `looks`, loading each it
   *  lacks once. Art that fails to load resolves too, drawn as a match would draw it without (the base
   *  people's figures, the default house), and is tried again at the next ask. */
  ready(tribes: readonly number[], looks?: Iterable<number>): Promise<void>;
}

/** The art of `sheet`, which holds the peoples of `loaded` already; `grew` tells the renderer the sheet
 *  took looks it lacked. */
export function createTribeArt(
  sheet: Pick<GrowingSpriteSheet, 'grow' | 'growLooks'>,
  loaded: readonly number[],
  grew: () => void,
): TribeArt {
  const held = new Map<number, Promise<void>>(loaded.map((tribe) => [tribe, Promise.resolve()]));
  const loadedOf = (tribe: number): Promise<void> => {
    let loading = held.get(tribe);
    if (loading === undefined) {
      loading = sheet.grow(tribe).catch((error: unknown) => {
        held.delete(tribe);
        diag.warn('content', `the art of people ${tribe} did not load (${String(error)})`);
      });
      held.set(tribe, loading);
    }
    return loading;
  };
  const looksOf = (looks: Iterable<number>): Promise<void> =>
    sheet.growLooks(looks).then(
      (bound) => {
        if (bound) grew();
      },
      (error: unknown) => diag.warn('content', `building art did not load (${String(error)})`),
    );
  return {
    ready: async (tribes, looks = []) => {
      await Promise.all([...tribes.map(loadedOf), looksOf(looks)]);
    },
  };
}

/** The worlds built after the view's first, each shown once the art of its peoples is ready. */
export interface WorldGate<World> {
  /** Show `world`, of the peoples `tribes` and the building `looks`, once their art is ready, unless a
   *  later world came first. */
  arrive(world: World, tribes: readonly number[], looks: Iterable<number>): void;
  /** The view is gone: no world waiting shows. */
  close(): void;
}

/** A gate that shows its worlds through `show`, the newest only. */
export function createWorldGate<World>(art: TribeArt, show: (world: World) => void): WorldGate<World> {
  let arrived = 0;
  let closed = false;
  return {
    arrive(world, tribes, looks) {
      const at = ++arrived;
      art
        .ready(tribes, looks)
        .then(() => {
          if (!closed && at === arrived) show(world);
        })
        .catch((error: unknown) => {
          diag.warn('content', `the editor's world was not shown (${String(error)})`);
        });
    },
    close() {
      closed = true;
    },
  };
}
