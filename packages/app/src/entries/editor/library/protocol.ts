import type { LoweringRows, MapContentNames } from '@open-northland/data/map-format';
import type { CopyStamp } from '@open-northland/editor/io';
import type { MapLoad } from '../save/documents.js';
import type { SaveFailure } from '../save/protocol.js';

/** Why a copy of a library map was not made: the map changed or left since the list showed it, its
 *  documents do not open, or the store refused the copy. The library is as it was. */
export type CopyFailure = SaveFailure | { readonly kind: 'unreadable' };

export type LibraryRequest =
  | {
      readonly kind: 'open';
      /** The content rows the game lowers a script through, which name a copy's seats. */
      readonly content: LoweringRows;
      /** The content names a map's documents are checked against. */
      readonly names: MapContentNames;
      /** The shell's map store on desktop; null in a browser, where the worker opens IndexedDB. */
      readonly desktop: MessagePort | null;
    }
  | {
      readonly kind: 'load';
      readonly id: number;
      /** The library map to open in the editor. */
      readonly mapId: string;
    }
  | {
      readonly kind: 'copy';
      readonly id: number;
      /** The map to copy, at the store revision the list showed. */
      readonly mapId: string;
      readonly revision: string;
      /** The copy's identity and title. */
      readonly copy: CopyStamp;
      /** The store revision the copy's record takes. */
      readonly storeRevision: string;
    };

export type LibraryResponse =
  /** The map's documents and asset files, its lanes transferred; none when the store holds it no more
   *  or its documents do not open. */
  | { readonly kind: 'loaded'; readonly id: number; readonly load: MapLoad }
  | { readonly kind: 'copied'; readonly id: number; readonly mapId: string }
  | { readonly kind: 'refused'; readonly id: number; readonly failure: CopyFailure };
