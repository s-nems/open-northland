import {
  API_PARAM,
  apiBase,
  apiBaseUrl,
  automationWithoutServer,
} from '@open-northland/content/map-source/api';
import {
  type NewsDocument,
  type ReleaseFeed,
  type Validated,
  validateReleaseFeed,
  validateServedNewsDocument,
} from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type { MenuNews } from './model.js';

const NEWS_REQUEST_TIMEOUT_MS = 10_000;
/** The website whose release feed the menu reads unless `?site=` names another. */
const DEFAULT_SITE_URL = 'https://opennorthland.org';
const SITE_PARAM = 'site';

const newsUrl = (api: string): string => `${api}/v1/news`;
const releaseFeedUrl = (site: string): string => `${site}/releases/feed.json`;

function siteBaseUrl(search: string): string {
  return apiBase(new URLSearchParams(search).get(SITE_PARAM)) ?? DEFAULT_SITE_URL;
}

export interface MenuSourceEnv {
  readonly fetch: typeof fetch;
  readonly search: string;
  /** A browser under automation reads only the sources its URL names, so no harness reaches the live
   *  hosts by itself. */
  readonly automated: boolean;
}

export const browserEnv = (): MenuSourceEnv => ({
  fetch: (input, init) => fetch(input, init),
  search: window.location.search,
  automated: navigator.webdriver,
});

/** What `url` serves, or null when it does not answer in time or answers something else. */
export async function fetchValidated<T>(
  url: string,
  validate: (raw: unknown) => Validated<T>,
  env: MenuSourceEnv,
  signal: AbortSignal,
): Promise<T | null> {
  try {
    const response = await env.fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(NEWS_REQUEST_TIMEOUT_MS)]),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const checked = validate(await response.json());
    if (!checked.ok) throw new Error(checked.reason);
    return checked.value;
  } catch (error) {
    // A menu that closed before the answer has nobody to tell.
    if (!signal.aborted)
      diag.warn('menu', 'a source of the main screen is unavailable', { url, error: String(error) });
    return null;
  }
}

/** Both sources at once; either one that fails is left out. */
export async function loadMenuNews(
  signal: AbortSignal,
  env: MenuSourceEnv = browserEnv(),
): Promise<MenuNews> {
  const named = (param: string): boolean => !automationWithoutServer(param, env.search, env.automated);
  const [news, feed] = await Promise.all([
    named(API_PARAM)
      ? fetchValidated<NewsDocument>(newsUrl(apiBaseUrl(env.search)), validateServedNewsDocument, env, signal)
      : null,
    named(SITE_PARAM)
      ? fetchValidated<ReleaseFeed>(releaseFeedUrl(siteBaseUrl(env.search)), validateReleaseFeed, env, signal)
      : null,
  ]);
  return { news, feed };
}
