import {
  editorDocumentSuffix,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  type MapFileSuffix,
  type MapFiles,
  placedTextDocument,
  SUB_MAP_DOCUMENTS,
  type SubMapId,
  subMapDocumentSuffix,
} from '@open-northland/data/map-format';
import { mapFilePath } from '../map-source/files.js';
import { isMapId } from '../transfer/documents.js';
import type { ContentFetch } from '../url.js';

/** A map's files as its store serves them, before any of them is trusted. */
export interface ReadMapFiles {
  /** The documents of the map and of every sub-map its meta document lists, and the editor's
   *  document where the store holds one; the asset files are left out, as a load checks none. */
  readonly files: Extract<MapFiles, { readonly copy: 'whole' }>;
  /** The files of those documents the store lacks, by name. */
  readonly absent: readonly string[];
}

/**
 * Map `mapId`'s documents and those of every sub-map its meta document lists, as `fetchFile` serves
 * them: a whole copy for the format's validator, which refuses documents too large together and
 * bounds every size they name. Each file is read whole first, as its store serves it. The editor's
 * document is read only where `editorDocument` says the store holds it, so no read asks for a file the
 * store lacks. An id that names no single file fetches nothing, and the validator finds every
 * document missing.
 */
export async function readMapFiles(
  mapId: string,
  fetchFile: ContentFetch,
  editorDocument: boolean,
): Promise<ReadMapFiles> {
  const absent: string[] = [];
  const text = async (suffix: MapFileSuffix, required = true): Promise<string | undefined> => {
    if (!isMapId(mapId)) return undefined;
    const response = await fetchFile(mapFilePath(mapId, suffix));
    if (response.ok) return response.text();
    if (required) absent.push(`${mapId}${suffix}`);
    return undefined;
  };
  const documents = Object.fromEntries(
    await Promise.all(
      MAP_DOCUMENTS.map(async (kind) => [kind, await text(MAP_DOCUMENT_SUFFIXES[kind])] as const),
    ),
  );
  // A whole copy holds every sub-map the meta lists, which the validator requires of it.
  const subMaps = new Map(
    await Promise.all(
      listedSubMaps(mapId, documents.meta).map(
        async (subMap) =>
          [
            subMap,
            Object.fromEntries(
              await Promise.all(
                SUB_MAP_DOCUMENTS.map(
                  async (kind) => [kind, await text(subMapDocumentSuffix(subMap, kind))] as const,
                ),
              ),
            ),
          ] as const,
      ),
    ),
  );
  // A map without the editor's document is whole: the editor makes one of its documents.
  const editor = editorDocument ? await text(editorDocumentSuffix(null), false) : undefined;
  return {
    files: { copy: 'whole', documents, subMaps, assets: null, ...(editor === undefined ? {} : { editor }) },
    absent: absent.sort(),
  };
}

/** The sub-maps the meta document `text` of map `mapId` lists; none for one that does not read as
 *  that map's meta, which the validator then refuses. */
function listedSubMaps(mapId: string, text: string | undefined): readonly SubMapId[] {
  if (text === undefined) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const read = placedTextDocument('meta', raw, mapId);
  return read.ok ? read.document.subMaps.map((subMap) => subMap.id) : [];
}
