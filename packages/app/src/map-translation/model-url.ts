import { apiBase } from '@open-northland/content/map-source/api';

declare const __TRANSLATE_MODEL_URL__: string | null;

/**
 * Where the compressed translation model files download from. They are not shipped with the game:
 * a player uses one or two of the pinned packs, so the client fetches just the pair it needs, as
 * `<sha256>.gz` under this base, and verifies every file against its pinned digest.
 */
export const DEFAULT_TRANSLATE_MODEL_URL = 'https://opennorthland.org/translate-models';

/** The URL query parameter that names another model server, as `?api=` does the catalogue's. */
export const TRANSLATE_MODELS_PARAM = 'translate-models';

/** `?translate-models=` first, then the build's `ON_TRANSLATE_MODEL_URL`, then the production server.
 *  Dev and tests point the override at a local copy of the pack. */
export function translateModelBaseUrl(search?: string): string {
  const query = search ?? (typeof window === 'undefined' ? '' : window.location.search);
  return (
    apiBase(new URLSearchParams(query).get(TRANSLATE_MODELS_PARAM)) ??
    apiBase(typeof __TRANSLATE_MODEL_URL__ === 'string' ? __TRANSLATE_MODEL_URL__ : null) ??
    DEFAULT_TRANSLATE_MODEL_URL
  );
}
