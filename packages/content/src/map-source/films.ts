import { isLanguage, type MapTextLanguage } from '@open-northland/data';
import { storedFilm } from '@open-northland/formats/video/film';
import { type Asset, filmIds } from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import { contentUrl } from '../url.js';
import { assetFileSuffix, type MapFileSource, mapFilePath } from './files.js';

type FilmAsset = Extract<Asset, { readonly type: 'video/webm' }>;

/** A film of a map's files as a page plays it: its URL, its picture's size where its header was read,
 *  and the release of a URL made from its bytes. */
export interface MapFilmFile {
  readonly url: string;
  readonly picture?: { readonly width: number; readonly height: number };
  release(): void;
}

/** A map's films as the game plays them, each read from the map's files only when it plays. */
export interface MapFilmFiles {
  /** The film a rule names by its place among the map's films (`filmIds`); null for a place the map
   *  lacks. */
  idAt(place: number): string | null;
  /** The author's name for film `id`, if any. */
  label(id: string): string | undefined;
  /** The languages film `id` has subtitles in. */
  subtitleLanguages(id: string): readonly MapTextLanguage[];
  /** Whether this copy of the map is known to have come without film `id`, which no file is read
   *  for. */
  lacks(id: string): boolean;
  /** The text of film `id`'s subtitles in `language`; rejects where the map's files lack it. */
  subtitles(id: string, language: MapTextLanguage, signal: AbortSignal): Promise<string>;
  /** Film `id`, or null where this copy of the map lacks it or holds bytes that are no film a map
   *  stores; either is logged. */
  load(id: string, signal: AbortSignal): Promise<MapFilmFile | null>;
}

const NO_RELEASE = (): void => undefined;

/**
 * The films `assets` list, read from `files`. A served map's film plays from its URL, as the page's own
 * content; any other is read whole, checked as a stored film and played from a blob URL its caller
 * releases.
 */
export function mapFilmFiles(assets: readonly Asset[], files: MapFileSource | null): MapFilmFiles {
  const films = new Map(
    assets.flatMap((asset): [string, FilmAsset][] =>
      asset.type === 'video/webm' ? [[asset.id, asset]] : [],
    ),
  );
  const places = filmIds(assets);
  const pathOf = (asset: Pick<Asset, 'id' | 'type'>): string | null =>
    files === null ? null : mapFilePath(files.mapId, assetFileSuffix(asset));
  return {
    idAt: (place) => places[place] ?? null,
    label: (id) => films.get(id)?.label,
    subtitleLanguages: (id) => Object.keys(films.get(id)?.subtitles ?? {}).filter(isLanguage),
    lacks: (id) => files?.lacking?.has(id) === true,
    async subtitles(id, language, signal) {
      const asset = films.get(id)?.subtitles?.[language];
      const path = asset === undefined ? null : pathOf({ id: asset, type: 'text/vtt' });
      if (files === null || path === null) throw new Error(`film ${id} has no ${language} subtitles`);
      const response = await files.fetch(path, { signal });
      if (!response.ok) throw new Error(`subtitles ${path}: ${response.status}`);
      return response.text();
    },
    async load(id, signal) {
      const asset = films.get(id);
      const path = asset === undefined ? null : pathOf(asset);
      if (files === null || asset === undefined || path === null || files.lacking?.has(id) === true) {
        diag.warn('content', 'map film missing', { id });
        return null;
      }
      if (files.served) return { url: contentUrl(path), release: NO_RELEASE };
      try {
        const response = await files.fetch(path, { signal });
        if (!response.ok) {
          diag.warn('content', 'map film missing', { path, status: response.status });
          return null;
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        const film = storedFilm(bytes);
        if (film.kind === 'refused') {
          diag.warn('content', 'map film refused', { path, reason: film.reason });
          return null;
        }
        const url = URL.createObjectURL(new Blob([bytes], { type: asset.type }));
        return {
          url,
          picture: { width: film.width, height: film.height },
          release: () => URL.revokeObjectURL(url),
        };
      } catch (error) {
        if (!signal.aborted) diag.warn('content', 'map film unreadable', { path, error: String(error) });
        return null;
      }
    },
  };
}
