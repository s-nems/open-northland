import type { MapContentNames } from '@open-northland/data/map-format';
import type { Finding } from '@open-northland/editor/check';
import type { MapContent } from '@open-northland/editor/model';
import type { PostedChange } from '../../save/changes.js';

export type CheckRequest =
  | {
      readonly kind: 'open';
      /** The map as the model holds it, its lanes cloned. */
      readonly map: MapContent;
      /** The content's names, which the game's stages check the map against. */
      readonly names: MapContentNames;
    }
  | {
      readonly kind: 'check';
      readonly id: number;
      /** What changed since the last request posted. */
      readonly changes: readonly PostedChange[];
    };

export type CheckResponse =
  | { readonly kind: 'checked'; readonly id: number; readonly findings: readonly Finding[] }
  | { readonly kind: 'failed'; readonly id: number; readonly message: string };
