import { API_PARAM, apiBaseUrl, automationWithoutServer } from '@open-northland/content/map-source/api';
import { validateOnlinePlayers } from '@open-northland/data';
import { browserEnv, fetchValidated, type MenuSourceEnv } from '../news/source.js';

/** The server counts at most every 30 seconds; a menu left open asks at half that pace. */
export const ONLINE_REFRESH_MS = 60_000;

/** Tells `show` how many people play on the official relays, now and while the screen stays; null when
 *  nobody does or the count is not known. */
export function watchOnlinePlayers(
  show: (players: number | null) => void,
  signal: AbortSignal,
  env: MenuSourceEnv = browserEnv(),
): void {
  if (automationWithoutServer(API_PARAM, env.search, env.automated)) return;
  const ask = async (): Promise<void> => {
    // A hidden window has nobody to tell.
    const known = document.hidden
      ? undefined
      : await fetchValidated(`${apiBaseUrl(env.search)}/v1/online`, validateOnlinePlayers, env, signal);
    if (signal.aborted) return;
    if (known !== undefined) show(known?.players || null);
    // A server that does not answer is asked again only when the screen opens again.
    if (known === null) return;
    timer = setTimeout(() => void ask(), ONLINE_REFRESH_MS);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  void ask();
}
