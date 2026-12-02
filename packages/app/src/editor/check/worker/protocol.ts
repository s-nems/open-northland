import type { groundTable, MapContentNames } from '@open-northland/data/map-format';
import type { Finding, HouseWater } from '@open-northland/editor/check';
import type { MapContent } from '@open-northland/editor/model';
import type { PostedChange } from '../../save/changes.js';

/** What the checks in the worker read of the content. */
export interface WorkerCheckContent {
  /** The content's names, which the game's stages check the map against. */
  readonly names: MapContentNames;
  /** The rows of the ground table the checks of the ground read the map's patterns through. */
  readonly ground: Parameters<typeof groundTable>[0];
  /** Each house record that is a headquarters, as `house` and `level` joined by a NUL. */
  readonly headquarters: readonly string[];
  /** What the game's load tests against water of each house record but a ship house, keyed as
   *  `headquarters`. */
  readonly houses: readonly (readonly [string, HouseWater])[];
}

export type CheckRequest =
  | {
      readonly kind: 'open';
      /** The map as the model holds it, its lanes cloned. */
      readonly map: MapContent;
      readonly content: WorkerCheckContent;
    }
  | {
      readonly kind: 'check';
      readonly id: number;
      /** What changed since the last request posted. */
      readonly changes: readonly PostedChange[];
    };

export type CheckResponse =
  | {
      readonly kind: 'checked';
      readonly id: number;
      readonly findings: readonly Finding[];
      /** At least how many more findings the game's stages found past the most a result lists. */
      readonly omitted: number;
    }
  | { readonly kind: 'failed'; readonly id: number; readonly message: string };
