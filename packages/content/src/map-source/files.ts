import {
  type Asset,
  assetOfSuffix,
  assetSuffix,
  isMapFileSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapDocumentSuffix,
  type MapFileSuffix,
} from '@open-northland/map-format';
import { type ContentFetch, contentUrl } from '../url.js';

/** The documents a converted map ships under `/maps/<id><suffix>`. The pipeline's `.map.png`
 *  minimap is not among them, since a catalogue map has none. */
export const DOCUMENT_SUFFIXES: readonly MapDocumentSuffix[] = Object.values(MAP_DOCUMENT_SUFFIXES);

/** The stored suffix of one asset. */
export function assetFileSuffix(asset: Pick<Asset, 'id' | 'type'>): MapFileSuffix {
  const suffix = assetSuffix(asset);
  if (!isMapFileSuffix(suffix)) throw new Error(`Invalid asset ${suffix}`);
  return suffix;
}

/** Where the app reads a map's files, whichever store actually holds them. */
export const MAPS_PATH = '/maps/';

export function mapFilePath(mapId: string, suffix: MapFileSuffix): string {
  return `${MAPS_PATH}${mapId}${suffix}`;
}

/** The URL of the terrain minimap the pipeline draws for a shipped map, `/maps/<id>.map.png`. */
export function minimapUrl(mapId: string): string {
  return contentUrl(`${MAPS_PATH}${encodeURIComponent(mapId)}.map.png`);
}

const JSON_TYPE = 'application/json';

/** The media type a stored file is served as: its asset type, or JSON for a document. */
export function mapFileContentType(suffix: MapFileSuffix): string {
  return assetOfSuffix(suffix)?.type ?? JSON_TYPE;
}

/** Where one map's files load from: `fetch` serves its `/maps/<mapId><suffix>` paths, and a served
 *  map's files are the page's own content, which a picture shows from by its URL. */
export interface MapFileSource {
  readonly mapId: string;
  readonly fetch: ContentFetch;
  readonly served: boolean;
  /** The assets of the map's meta document this copy is known to have come without, as a room's
   *  copy knows them; absent where none is known to be missing. */
  readonly lacking?: ReadonlySet<string>;
}

/** Reads one stored file of a map, or null when the map has none with that suffix. */
export type StoredMapFileReader = (suffix: MapFileSuffix) => Promise<Uint8Array | null>;

/**
 * A `fetch` that answers exactly one map's `/maps/<id><suffix>` paths from a byte store, so the map
 * loaders read an installed map the way they read a served one. Every other path is a 404.
 */
export function storedMapFetch(mapId: string, read: StoredMapFileReader): ContentFetch {
  return async (path) => {
    const prefix = `${MAPS_PATH}${mapId}`;
    const candidate = path.startsWith(prefix) ? path.slice(prefix.length) : null;
    const suffix = isMapFileSuffix(candidate) ? candidate : undefined;
    const bytes = suffix === undefined ? null : await read(suffix);
    if (suffix === undefined || bytes === null) return new Response(null, { status: 404 });
    // A copy owned by the response, so the stored buffer type never leaks into the body.
    return new Response(new Uint8Array(bytes), {
      headers: { 'content-type': mapFileContentType(suffix), 'content-length': String(bytes.byteLength) },
    });
  };
}
