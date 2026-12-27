import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { node } from '../dom.js';
import { paintMapThumb } from '../map-select/card.js';
import { mapPreviewViews } from '../map-select/model.js';
import { nameFromMapId } from '../network/model.js';

/** What the parts of the ranking work with. */
export interface RankingContext {
  readonly api: RankedApi;
  /** The account signed in, null for nobody. Settles once. */
  readonly viewer: Promise<string | null>;
  /** The maps this game lists, by id: a match names its map by id alone. */
  readonly maps: Promise<ReadonlyMap<string, MapSelectItem>>;
  /** Aborts when the view or the dialog that shows them goes. */
  readonly closed: AbortSignal;
}

export const mapTitle = (maps: ReadonlyMap<string, MapSelectItem>, id: string): string =>
  maps.get(id)?.title ?? nameFromMapId(id);

/** The map from above, where it has such a picture; empty for one this game does not list. */
export function mapPicture(
  maps: ReadonlyMap<string, MapSelectItem>,
  id: string,
  className: string,
): HTMLElement {
  const picture = node('span', `main-menu__map-thumb ${className}`);
  const item = maps.get(id);
  if (item !== undefined) paintMapThumb(picture, item, mapPreviewViews(item).at(-1));
  return picture;
}

/** Lets through only the answer to what was asked last, and none once `closed`. */
export function lastAsked(closed: AbortSignal) {
  let asked = 0;
  return {
    /** Begins a question; the result says whether its answer still counts. */
    ask(): () => boolean {
      const mine = ++asked;
      return () => mine === asked && !closed.aborted;
    },
  };
}
