import { errorText } from '@open-northland/client-shell/diag/error-text';
import { apiBaseUrl, loadMapSources } from '@open-northland/content/map-source/index';
import { type MapSelectItem, mapSourceItem } from '@open-northland/content/map-source/listing';
import type { VerifiedMapDocuments } from '@open-northland/content/transfer/index';
import type { MapText } from '@open-northland/data';
import type { SessionWorld } from '@open-northland/lockstep';
import { diag } from '@open-northland/platform/log';
import { worldTitle } from './model.js';

/** What this player's own lists say of a map: its name and its card. Until they answer, a map goes by its id. */
export function ownMaps(onChanged: () => void) {
  let names: ReadonlyMap<string, MapText | undefined> = new Map();
  let cards: ReadonlyMap<string, MapSelectItem> = new Map();
  /** Reads the lists, to which a map fetched for a room may be new. */
  const load = (): void => {
    const api = apiBaseUrl();
    loadMapSources()
      .then((sources) => {
        names = new Map(sources.map((source) => [source.entry.id, source.entry.name]));
        cards = new Map(sources.map((source) => [source.entry.id, mapSourceItem(source, api)]));
        onChanged();
      })
      .catch((error: unknown) => diag.warn('content', 'no list of maps', { error: errorText(error) }));
  };
  load();
  return {
    load,
    card: (mapId: string): MapSelectItem | null => cards.get(mapId) ?? null,
    /** `fetched` is the copy a room delivered, which names a map that no list has. */
    title: (world: SessionWorld, fetched: VerifiedMapDocuments | null = null): string =>
      worldTitle(world, names, fetched),
  };
}
export type OwnMaps = ReturnType<typeof ownMaps>;
