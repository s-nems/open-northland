import type { MapListedVersion, MapText, SubMapId } from '@open-northland/data';
import {
  assetOfSuffix,
  documentOfSuffix,
  EDITOR_DOCUMENT_SUFFIX,
  isEditorMapId,
  MAP_DOCUMENT_SUFFIXES,
  type MapAssetFile,
  type MapDocuments,
  type MapFileSuffix,
  type MapRefusal,
  mapVersion,
  readMapDocuments,
  subMapDocumentSuffix,
  type ValidationStage,
  versionEnvelope,
} from '@open-northland/map-format';
import type { EntryProblem } from '@open-northland/map-import/maps-folder';
import { mapFileName } from './folder.js';
import { jsonErrorPlace } from './problems.js';

/** What a record and the choice between two places of one map are made from, read off the map's
 *  documents as the format parses them. */
export interface MapFacts {
  /** The format the stored documents are written in, before any lift. */
  readonly mapFormat: number;
  readonly title: MapText;
  /** The title in the map's own language, which names its folder; null without one. */
  readonly ownTitle: string | null;
  readonly version: MapListedVersion | null;
  /** `identity.revision`. */
  readonly revision: number;
  readonly copyOf: string | null;
  readonly width: number;
  readonly height: number;
}

export type ReadMap =
  | { readonly kind: 'read'; readonly documents: MapDocuments; readonly facts: MapFacts }
  | { readonly kind: 'problem'; readonly problem: EntryProblem };

/** The file a refusal lies in, named as in the map's folder and zip; the meta document's for a
 *  refusal of the whole map. */
function fileOf(mapId: string, { document, subMap }: MapRefusal): string {
  const kind = document ?? 'meta';
  // A refusal names a sub-map by the id the meta document listed it under.
  const suffix =
    subMap === null || kind === 'meta'
      ? MAP_DOCUMENT_SUFFIXES[kind]
      : subMapDocumentSuffix(subMap as SubMapId, kind);
  return mapFileName(mapId, suffix);
}

/** What keeps a map whose documents `texts` holds out of the list, told by the first refusal of the
 *  stage that refuses it. */
function problemOf(
  mapId: string,
  stage: ValidationStage,
  refusal: MapRefusal | undefined,
  texts: ReadonlyMap<MapFileSuffix, string>,
): EntryProblem {
  if (stage === 'size') return { reason: 'tooLarge', file: null };
  if (refusal?.reason === 'version.newer') return { reason: 'newer' };
  if (refusal === undefined) return { reason: 'document', file: mapFileName(mapId, '.meta.json'), path: '' };
  const file = fileOf(mapId, refusal);
  if (refusal.reason === 'parse.missingDocument') return { reason: 'missingFile', file };
  if (refusal.reason === 'parse.invalidJson') {
    const text = texts.get(file.slice(mapId.length) as MapFileSuffix);
    const place = text === undefined ? null : jsonErrorPlace(text);
    return { reason: 'json', file, line: place?.line ?? null, column: place?.column ?? null };
  }
  return { reason: 'document', file, path: refusal.path.join('.') };
}

/**
 * Map `mapId`'s files read as the game's loader reads them up to the shape stage, which needs no
 * content: its documents and what a record is made from, or the problem that keeps it out of the
 * list. Only an editor's or generator's map under an editor map id passes (`isEditorMapId`): any other
 * map put into the maps folder could stand in the place of a map of another kind.
 */
export function readMapOf(mapId: string, files: ReadonlyMap<MapFileSuffix, Uint8Array>): ReadMap {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const texts = new Map<MapFileSuffix, string>();
  const documents: Record<string, string> = {};
  const subMaps = new Map<string, Record<string, string>>();
  const assets = new Map<string, MapAssetFile>();
  let editor: string | undefined;
  for (const [suffix, bytes] of files) {
    const asset = assetOfSuffix(suffix);
    if (asset !== null) {
      assets.set(asset.id, { type: asset.type, bytes });
      continue;
    }
    const place = documentOfSuffix(suffix);
    if (place === null && suffix !== EDITOR_DOCUMENT_SUFFIX) continue;
    let text: string;
    try {
      text = decoder.decode(bytes);
    } catch {
      return {
        kind: 'problem',
        problem: { reason: 'json', file: mapFileName(mapId, suffix), line: null, column: null },
      };
    }
    texts.set(suffix, text);
    if (place === null) editor = text;
    else if (place.subMap === null) documents[place.document] = text;
    else subMaps.set(place.subMap, { ...subMaps.get(place.subMap), [place.document]: text });
  }
  // Assets are checked when a map is played; the shape stage reads none of them.
  const read = readMapDocuments({ copy: 'whole', documents, subMaps, assets: null, editor });
  if ('stage' in read)
    return { kind: 'problem', problem: problemOf(mapId, read.stage, read.refusals[0], texts) };
  const { meta, main } = read;
  if (meta.header.map !== mapId) return { kind: 'problem', problem: { reason: 'notMap' } };
  if (!isEditorMapId(mapId) || meta.origin.kind === 'original')
    return { kind: 'problem', problem: { reason: 'foreignId' } };
  const stored = versionEnvelope(texts.get(MAP_DOCUMENT_SUFFIXES.meta) ?? '');
  const ownTitle = meta.title[meta.language];
  return {
    kind: 'read',
    documents: read,
    facts: {
      mapFormat: stored?.format ?? meta.header.format,
      title: meta.title,
      ownTitle: ownTitle === undefined || ownTitle === '' ? null : ownTitle,
      version: mapVersion(meta) ?? null,
      revision: meta.identity.revision,
      copyOf: meta.origin.copyOf?.map ?? null,
      width: main.terrain.width,
      height: main.terrain.height,
    },
  };
}

/** The files `mapId`'s documents lie in among `suffixes`: what a check of its content reads. */
export const documentSuffixes = (suffixes: Iterable<MapFileSuffix>): MapFileSuffix[] =>
  [...suffixes].filter((suffix) => documentOfSuffix(suffix) !== null || suffix === EDITOR_DOCUMENT_SUFFIX);
