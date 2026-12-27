import type { AssetId } from '@open-northland/data';
import { type AssetUse, assetUses } from '@open-northland/editor/assets';
import type { MapModel } from '@open-northland/editor/model';
import type { Asset, BriefingDocument, MetaDocument, ScriptDocument } from '@open-northland/map-format';
import type { FileSource } from './session.js';
import { type FileWordsContext, fallbackFileName, fileName } from './words.js';

/** How the map's files are named where the author reads them. */
export interface FileNames {
  /** Where the map uses each file. */
  uses(): ReadonlyMap<AssetId, readonly AssetUse[]>;
  /** The authored label of `asset`, else its automatic name. */
  of(asset: Asset): string;
  /** Its automatic name, whatever its label. */
  fallback(asset: Asset): string;
  /** The name `asset` was uploaded under this session, where its row is named otherwise. */
  uploadedBeside(asset: Asset): string | null;
}

/** The names of `model`'s files: by label, by use, by the name the session read them under, or by their
 *  number. The uses are read again once a document that names files is another. */
export function createFileNames(
  model: MapModel,
  source: (id: AssetId) => FileSource | undefined,
  context: () => FileWordsContext,
): FileNames {
  let read: {
    readonly meta: MetaDocument;
    readonly documents: readonly (BriefingDocument | ScriptDocument)[];
    readonly uses: ReadonlyMap<AssetId, readonly AssetUse[]>;
    readonly numbers: ReadonlyMap<AssetId, number>;
  } | null = null;
  function current(): NonNullable<typeof read> {
    // A script names recordings too, so each scope's briefing and script are read again once another.
    const documents = [model.main, ...model.subMaps.values()].flatMap((scope) => [
      scope.briefing,
      scope.script,
    ]);
    const same =
      read?.meta === model.meta &&
      read.documents.length === documents.length &&
      read.documents.every((document, at) => document === documents[at]);
    if (read === null || !same) {
      const numbers = new Map(model.meta.assets.map((asset, at) => [asset.id, at + 1]));
      read = { meta: model.meta, documents, uses: assetUses(model), numbers };
    }
    return read;
  }
  const naming = (asset: Asset) => {
    const { uses, numbers } = current();
    return {
      uploaded: source(asset.id)?.name,
      use: uses.get(asset.id)?.[0],
      number: numbers.get(asset.id) ?? 0,
    };
  };
  const names: FileNames = {
    uses: () => current().uses,
    of: (asset) => fileName(asset, naming(asset), context()),
    fallback: (asset) => fallbackFileName(asset, naming(asset), context()),
    uploadedBeside(asset) {
      const uploaded = source(asset.id)?.name;
      return uploaded === undefined || uploaded === names.of(asset) ? null : uploaded;
    },
  };
  return names;
}
