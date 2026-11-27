import type {
  AssetId,
  LoweringRows,
  MapAssetFile,
  MapContentNames,
  MetaDocument,
  SubMapId,
} from '@open-northland/data/map-format';
import type { CopyStamp, SaveStamp } from '@open-northland/editor/io';
import type {
  EditorTerrain,
  MapContent,
  ScopeDocuments,
  TerrainLanes,
  TerrainNames,
} from '@open-northland/editor/model';
import type { MissingFile } from '../map-file/refusal.js';

/** One document as it changed since the save before: a value document whole, a terrain as the lanes
 *  and dictionaries that changed, each whole, with its size, which a resize changes, and its fish. */
export type PostedChange =
  | { readonly subMap: null; readonly document: 'meta'; readonly meta: MetaDocument }
  | {
      readonly [Kind in keyof ScopeDocuments]: {
        readonly subMap: SubMapId | null;
        readonly document: Kind;
        readonly value: ScopeDocuments[Kind];
      };
    }[keyof ScopeDocuments]
  | {
      readonly subMap: SubMapId | null;
      readonly document: 'terrain';
      readonly width: number;
      readonly height: number;
      readonly lanes: Partial<TerrainLanes>;
      readonly names: Partial<TerrainNames>;
      readonly fish: EditorTerrain['fish'];
    };

/** Why a save wrote nothing: the store has no room, the stored map is no longer the one the editor
 *  opened or is gone, or anything else went wrong. Either way the stored map is as it was. */
export type SaveFailure =
  | {
      /** The browser's quota or the disk ran out; the editor's maps count against no budget of the
       *  game's own. */
      readonly kind: 'full';
      readonly where: 'browser' | 'disk';
      readonly needs: number;
    }
  | { readonly kind: 'changed' }
  | { readonly kind: 'removed' }
  /** Somebody moved the stored map into the bin; a save that restores it may still write. */
  | { readonly kind: 'binned' }
  | { readonly kind: 'failed'; readonly message: string };

/** Whether the same write may succeed when tried again: nothing was refused, or the store had no room
 *  or failed. A map stored as another's or gone since refuses it every time. */
export function mayRetry(failure: SaveFailure | null): boolean {
  return failure?.kind !== 'changed' && failure?.kind !== 'removed';
}

export type SaveRequest =
  | {
      readonly kind: 'open';
      /** The map as the model holds it, its lanes cloned. */
      readonly map: MapContent;
      /** The revision of the meta document the library holds of the map, as the page knows it: the
       *  one it opened, then the one each save wrote. Null for a map the library holds nothing of. */
      readonly stored: number | null;
      /** The store revisions of saves a worker died without answering: a stored copy at one of them
       *  is the page's own write, not somebody else's. */
      readonly own: readonly string[];
      /** The content rows the game lowers a script through. */
      readonly content: LoweringRows;
      /** The content's names, which each save checks the stored documents against as the game's
       *  loader does. */
      readonly names: MapContentNames;
      /** The shell's map store on desktop; null in a browser, where the worker opens IndexedDB. */
      readonly desktop: MessagePort | null;
    }
  | {
      readonly kind: 'save';
      readonly id: number;
      /** The store revision the write takes, a UUID the page makes so that it knows its own write. */
      readonly revision: string;
      readonly changes: readonly PostedChange[];
      /** The files of the assets the map lists and the store may lack. */
      readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
      readonly stamp: SaveStamp;
      /** Set to save the map as a new one under another id and leave the stored map alone. */
      readonly copy?: CopyStamp;
      /** Set to write over the stored map in the bin, which takes it out of the bin. */
      readonly restore?: true;
    }
  | {
      readonly kind: 'export';
      readonly id: number;
      /** What changed since the last save the store took, as a save posts it. */
      readonly changes: readonly PostedChange[];
      /** The files of every asset the map lists that the editor holds. */
      readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
      /** What a save now would stamp the map with. */
      readonly stamp: SaveStamp;
    };

export type SaveResponse =
  | {
      readonly kind: 'saved';
      readonly id: number;
      /** False when the store already held the map as it stands. */
      readonly wrote: boolean;
      /** The id the map is stored under, and the revision of its stored meta document. */
      readonly mapId: string;
      readonly revision: number;
      /** The assets the store holds of it. */
      readonly assets: readonly AssetId[];
    }
  | { readonly kind: 'refused'; readonly id: number; readonly failure: SaveFailure }
  /** The map as one zip, its buffer transferred. */
  | { readonly kind: 'exported'; readonly id: number; readonly zip: Uint8Array<ArrayBuffer> }
  /** No zip, since the map lists a picture or recording the editor holds no file of. */
  | { readonly kind: 'notExported'; readonly id: number; readonly missing: MissingFile };
