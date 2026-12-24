import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch } from '@open-northland/data';
import type { LaunchEntry } from '../../../launch.js';

/** Where the window can stand. */
export type RankingPlace =
  | { readonly kind: 'table' }
  /** Without a season, the running one. */
  | { readonly kind: 'profile'; readonly account: string; readonly season?: number | undefined }
  | { readonly kind: 'match'; readonly id: string; readonly known?: RankedMatch };

/** What a page of the window works with. */
export interface RankingContext {
  readonly api: RankedApi;
  /** The account signed in, null for nobody. Settles once; a page may show before it does. */
  readonly viewer: Promise<string | null>;
  /** The maps this game lists, by id: a match names its map by id alone. */
  readonly maps: Promise<ReadonlyMap<string, MapSelectItem>>;
  /** Null where a replay cannot be opened from, such as a room it would leave. */
  readonly launch: LaunchEntry | null;
  /** Aborts when the window closes. */
  readonly closed: AbortSignal;
  readonly go: (place: RankingPlace) => void;
}

/** One page of the window. */
export interface RankingPage {
  readonly element: HTMLElement;
  /** Shown as the window's title; the page may fill it in later. */
  readonly heading: HTMLElement;
  /** Controls beside the title. */
  readonly tools?: HTMLElement;
  /** What a way back to this page is called. */
  readonly name: () => string;
  /** What scrolls, whose place is kept while another page stands over this one. */
  readonly scroller: () => HTMLElement;
  /** Takes an Escape the page has a use for; false lets it lead back. */
  readonly escape?: () => boolean;
  readonly dispose?: () => void;
}

export const mapTitle = (maps: ReadonlyMap<string, MapSelectItem>, id: string): string =>
  maps.get(id)?.title ?? id;
