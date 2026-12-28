import type { CheckedStage } from '@open-northland/content/map-source/installed';
import type { MapsIndexPlayerSlot } from '@open-northland/data';
import type { ConversionNotes } from '@open-northland/editor/check';
import type { CopyStamp, SaveStamp } from '@open-northland/editor/io';
import type { LoweringRows, MapContentNames, MapFileSuffix, MetaDocument } from '@open-northland/map-format';
import type { ScriptLiftReport } from '@open-northland/map-import';
import type { MapCopyComparison } from '@open-northland/map-import/map-compare';
import type { MapZipRefusal } from '@open-northland/map-import/map-zip';
import type { MissingFile } from '../map-file/refusal.js';
import type { MapLoad } from '../save/documents.js';
import type { SaveFailure } from '../save/protocol.js';
import type { RestoreFailure } from '../versions/restore.js';
import type { VersionPut } from '../versions/store.js';

/** Why a copy of a library map was not made: the map changed or left since the list showed it, its
 *  documents do not open, or the store refused the copy. The library is as it was. */
export type CopyFailure = SaveFailure | { readonly kind: 'unreadable' };

/** Why a map's file was not read into the library, which is as it was: the file is no map's zip, its
 *  documents do not read as a map's (the first stage that refuses them, as a list tells it), its
 *  pictures or recordings are missing or not the files its documents list, its texts must carry a
 *  language this build does not know, the map it was to replace changed since the author was asked
 *  or could not be kept as a version first, or the store refused it. */
export type ImportFailure =
  | { readonly kind: 'zip'; readonly refusal: MapZipRefusal }
  | { readonly kind: 'unreadable'; readonly stage: CheckedStage }
  | { readonly kind: 'assets' }
  | { readonly kind: 'language'; readonly language: string }
  | { readonly kind: 'notKept'; readonly put: Exclude<VersionPut, { readonly kind: 'made' }> }
  | Extract<SaveFailure, { readonly kind: 'full' | 'failed' | 'changed' }>;

/** How an import treats the map id its file names. */
export type ImportWay =
  /** Keeps the file's id and identity; a map the library holds under that id is asked about first.
   *  `open` is the id of the map open in the editor, which a file never takes while the store holds
   *  nothing of it: that map is the editor's all the same, and its first save would be refused. */
  | { readonly kind: 'own'; readonly open: string | null }
  /** As `own`, for map `map` of a campaign, which names it by its id: a file of another map, and one that
   *  `own` would take in as a copy, are refused. */
  | { readonly kind: 'mission'; readonly map: string; readonly open: string | null }
  /** A new map under the copy's id: „Zachowaj obie”, and a version opened as a map of its own. */
  | { readonly kind: 'copy' }
  /** In place of the editor map held under the file's id, while the store holds it at revision
   *  `over`, the one the question was asked at. */
  | { readonly kind: 'replace'; readonly over: string };

/** A map the library holds under the id a file names, and how the file stands to it. */
export interface HeldMap {
  readonly mapId: string;
  readonly title: MetaDocument['title'];
  /** The store revision the question is asked at, which a replace writes over. */
  readonly revision: string;
  readonly comparison: MapCopyComparison;
  /** Whether it may be replaced: a map of the editor, never a download or a conversion. */
  readonly replaceable: boolean;
  /** Whether it lies in the bin, which a replace takes it out of. */
  readonly binned: boolean;
}

/** A map read from a file into the library. */
export interface ImportedMap {
  readonly mapId: string;
  readonly title: MetaDocument['title'];
  /** Whether it took a copy name, since a listed map carries its title in every language. */
  readonly renamed: boolean;
  /** Whether it took the place of the map the library held under its id. */
  readonly replaced: boolean;
  /** The first stage of the game's loader that refuses it, a draft's reason; null for a map the game
   *  plays. */
  readonly refused: CheckedStage | null;
  /** The players its listing names, which the reason names one of. */
  readonly players: readonly MapsIndexPlayerSlot[];
}

/** One map the game's local import converted from the original format. */
export interface ConvertedFiles {
  /** The id its documents name. */
  readonly mapId: string;
  /** Its documents and assets by suffix, as the conversion wrote them. */
  readonly files: ReadonlyMap<MapFileSuffix, Uint8Array>;
  /** How its script lifted. */
  readonly report: ScriptLiftReport;
}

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
    }
  | {
      readonly kind: 'export';
      readonly id: number;
      /** The library map to write as one zip, as the store holds it. */
      readonly mapId: string;
    }
  | {
      readonly kind: 'exportKept';
      readonly id: number;
      /** A map whose record this build does not read, its stored files written as one zip as they are. */
      readonly mapId: string;
    }
  | {
      readonly kind: 'import';
      readonly id: number;
      /** The file the author picked, read in the worker. */
      readonly file: Blob;
      readonly way: ImportWay;
      /** The new identity the map takes in the library when it goes in as a copy. */
      readonly copy: CopyStamp;
      /** The titles a copy keeps clear of: every map the game lists and every map in the bin. */
      readonly taken: readonly MetaDocument['title'][];
      /** The store revision the map's record takes. */
      readonly storeRevision: string;
    }
  | {
      readonly kind: 'importConverted';
      readonly id: number;
      /** The converted map, its buffers transferred. */
      readonly converted: ConvertedFiles;
      /** The new identity the map takes in the library. */
      readonly copy: CopyStamp;
      /** The titles a copy keeps clear of, as for a zip. */
      readonly taken: readonly MetaDocument['title'][];
      /** The store revision the map's record takes. */
      readonly storeRevision: string;
    }
  | {
      readonly kind: 'restoreVersion';
      readonly id: number;
      /** The library map whose version `name` becomes its working copy. */
      readonly mapId: string;
      readonly name: string;
      /** What the restore stamps the map with, as a save would. */
      readonly stamp: SaveStamp;
      /** The store revision the map's record takes. */
      readonly storeRevision: string;
    };

export type LibraryResponse =
  /** The map's documents and asset files, its lanes transferred; none when the store holds it no more
   *  or its documents do not open. */
  | { readonly kind: 'loaded'; readonly id: number; readonly load: MapLoad }
  | { readonly kind: 'copied'; readonly id: number; readonly mapId: string }
  | { readonly kind: 'refused'; readonly id: number; readonly failure: CopyFailure }
  /** The zip of a library map, its buffer transferred. */
  | { readonly kind: 'exported'; readonly id: number; readonly zip: Uint8Array<ArrayBuffer> }
  /** No zip: the map lists a picture or recording its store lacks, or, null, the library holds the
   *  map, or a kept record of it with files, no more. */
  | { readonly kind: 'notExported'; readonly id: number; readonly missing: MissingFile | null }
  | { readonly kind: 'imported'; readonly id: number; readonly map: ImportedMap }
  /** Nothing stored: the library holds a map under the file's id, which the author is asked about. */
  | { readonly kind: 'held'; readonly id: number; readonly held: HeldMap }
  /** A converted map stored, with what its conversion lost and changed. */
  | {
      readonly kind: 'converted';
      readonly id: number;
      readonly map: ImportedMap;
      readonly notes: ConversionNotes;
    }
  | { readonly kind: 'notImported'; readonly id: number; readonly failure: ImportFailure }
  /** A version put back, the map as it was before kept as its automatic version `before`. */
  | { readonly kind: 'restored'; readonly id: number; readonly before: string }
  | { readonly kind: 'notRestored'; readonly id: number; readonly failure: RestoreFailure };
