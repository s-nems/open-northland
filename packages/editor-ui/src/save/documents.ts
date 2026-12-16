import { readMapFiles } from '@open-northland/content/map/documents';
import { assetFileSuffix, mapFilePath } from '@open-northland/content/map-source/files';
import { readBodyCapped } from '@open-northland/content/net';
import type { ContentFetch } from '@open-northland/content/url';
import type { AssetId } from '@open-northland/data';
import {
  type EditableMeta,
  editableMeta,
  type ReadEditorDocument,
  readEditorDocument,
} from '@open-northland/editor/model';
import {
  type Asset,
  assetRefusals,
  type MapAssetFile,
  type MapContentNames,
  type MapDocuments,
  validateMap,
} from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import { documentsKey } from './documents-key.js';

/** A map's documents as its store serves them with the files of the assets it lists by id and the
 *  editor's document as the editor reads it, null where the store holds none; or null with the files of
 *  its documents the store lacks, by name, none when the map is not there at all or its documents are
 *  there but are not a map's, the language its texts must carry where the editor does not know it, and
 *  the bytes of its documents where they are past what the game loads. */
export type MapLoad =
  | {
      readonly map: MapDocuments & { readonly meta: EditableMeta };
      readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
      readonly editor: ReadEditorDocument | null;
      /** The stored text of an editor's document this build leaves out, which a copy keeps as it is. */
      readonly keptEditor?: string;
      /** The `documentsKey` of the documents as the store served them. */
      readonly key: string;
    }
  | {
      readonly map: null;
      readonly missing: readonly string[];
      readonly language?: string;
      readonly tooLarge?: number;
    };

/**
 * Map `mapId` as its store serves it, an installed map's from its own store: the documents of the
 * map and of every sub-map it lists that pass the format's shape stage, so a map the game refuses to
 * play still opens, the files of the assets its meta document lists, and the editor's document where
 * `editorDocument` says the store holds one.
 */
export async function loadMapDocuments(
  mapId: string,
  content: MapContentNames,
  fetchFile: ContentFetch,
  editorDocument: boolean,
): Promise<MapLoad> {
  const { files, absent } = await readMapFiles(mapId, fetchFile, editorDocument);
  const read = validateMap(files, content);
  if (read.map === null) {
    // Without its meta document the map is not there; its other files are not worth naming then.
    const missing = files.documents.meta === undefined ? [] : absent.map(({ file }) => file);
    diag.warn('content', `map ${mapId} does not open`, { stage: read.ok ? null : read.stage, missing });
    const over = read.ok ? undefined : read.refusals.find((each) => each.reason === 'size.documentsTooLarge');
    const tooLarge = over?.reason === 'size.documentsTooLarge' ? { tooLarge: over.params.bytes } : {};
    return { map: null, missing, ...tooLarge };
  }
  const { meta } = read.map;
  if (!editableMeta(meta)) return { map: null, missing: [], language: meta.language };
  const assets = await Promise.all(
    meta.assets.map(async (asset) => {
      const file = await storedAsset(mapId, asset, fetchFile);
      return file === null ? null : ([asset.id, file] as const);
    }),
  );
  const editor = files.editor === undefined ? null : readEditorDocument(files.editor);
  return {
    map: { ...read.map, meta },
    assets: new Map(assets.filter((entry) => entry !== null)),
    editor,
    ...(editor?.kind === 'dropped' && files.editor !== undefined ? { keptEditor: files.editor } : {}),
    key: await documentsKey(files),
  };
}

/**
 * The stored file of `asset`, read by its id and never by a path the documents spell, or null when the
 * store lacks it, cannot read it, or holds other bytes than the meta document lists: the map opens and
 * the file shows as missing. Its declared length caps what is read.
 */
async function storedAsset(
  mapId: string,
  asset: Asset,
  fetchFile: (path: string) => Promise<Response>,
): Promise<MapAssetFile | null> {
  const missing = (why: string): null => {
    diag.warn('content', `map ${mapId} opens without its file ${asset.id} (${why})`);
    return null;
  };
  try {
    const response = await fetchFile(mapFilePath(mapId, assetFileSuffix(asset)));
    if (!response.ok) return missing(`HTTP ${response.status}`);
    const bytes = await readBodyCapped(response, asset.bytes);
    if (bytes === null) return missing(`more than ${asset.bytes} bytes`);
    const file: MapAssetFile = { type: asset.type, bytes };
    const [refused] = assetRefusals([asset], new Map([[asset.id, file]])).listed;
    return refused === undefined ? file : missing(refused.reason);
  } catch (error) {
    return missing(String(error));
  }
}
