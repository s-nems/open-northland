import {
  assetOfSuffix,
  documentOfSuffix,
  EDITOR_DOCUMENT_SUFFIX,
  isMapFileSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapFileSuffix,
  MapId,
} from '@open-northland/map-format';
import { isMapTreePath } from './tree.js';

/** A file of a map in the map format, as its path names it. */
export interface MapFormatFile {
  /** The folder it lies in, `/`-separated; empty at the root. */
  readonly folder: string;
  readonly mapId: MapId;
  readonly suffix: MapFileSuffix;
}

/** The map and the file of it `path` names, either separator, or null for a path that names none. Only
 *  the format's documents, the editor's and assets: a store keeps other files beside them. */
export function mapFormatFileOf(path: string): MapFormatFile | null {
  const parts = path.replace(/\\/g, '/').split('/');
  const name = parts.pop() ?? '';
  // A map id holds no dot, so its first dot starts the suffix.
  const dot = name.indexOf('.');
  if (dot < 0) return null;
  const suffix = name.slice(dot);
  if (
    !isMapFileSuffix(suffix) ||
    (documentOfSuffix(suffix) === null && suffix !== EDITOR_DOCUMENT_SUFFIX && assetOfSuffix(suffix) === null)
  )
    return null;
  const mapId = MapId.safeParse(name.slice(0, dot));
  return mapId.success ? { folder: parts.join('/'), mapId: mapId.data, suffix } : null;
}

/**
 * The maps `files` hold, each named by its meta document: those at the root, or, with none there, those
 * in a folder, which an archiver or a copied map folder puts around them.
 */
export function mapsAmong<File extends MapFormatFile>(files: readonly File[]): readonly File[] {
  const metas = files.filter((file) => file.suffix === MAP_DOCUMENT_SUFFIXES.meta);
  const atRoot = metas.filter((file) => file.folder === '');
  return atRoot.length > 0 ? atRoot : metas;
}

/** Whether a picked folder's file belongs to a map: one the conversion reads, or one of the map format. */
export function isPickedMapPath(path: string): boolean {
  return isMapTreePath(path) || mapFormatFileOf(path) !== null;
}
