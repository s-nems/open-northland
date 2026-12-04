import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, type ConsoleMessage, type ElectronApplication } from 'playwright';
import { CURSOR_CONFINE_ENV } from '../src/cursor/confine.js';
import { API_URL_ENV, initialGameUrl, SITE_URL_ENV } from '../src/protocol/routing.js';
import { WINDOW_STATE_FILE, WINDOW_STATE_VERSION } from '../src/window/state.js';

export const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** A local port nothing listens on, so no run reaches the live catalogue, bug report server or website. */
export const E2E_API_URL = 'http://127.0.0.1:18799';
/** The shell's first page with that override for both servers. */
export const START_URL = initialGameUrl('app://game/index.html', E2E_API_URL, E2E_API_URL);
/** The main menu's news and release feed at that port: their failed loads are the expected outcome. */
const E2E_NEWS_SOURCES: readonly string[] = [`${E2E_API_URL}/v1/news`, `${E2E_API_URL}/releases/feed.json`];
/** A console error worth failing a test on: anything but a news source the dead port refused. */
export const unexpectedConsoleError = (message: ConsoleMessage): boolean =>
  message.type() === 'error' && !E2E_NEWS_SOURCES.includes(message.location().url);
/** The menu in English, silent and windowed; every page a test opens keeps the `api` parameter. */
export const MENU = `${START_URL}&lang=eng&sound=off&fullscreen=off`;

/** `ON_BENCH_WINDOW_POSITION=x,y` opens a test's window there, on a display nobody works on. */
const WINDOW_POSITION = /^(-?\d+),(-?\d+)$/.exec(process.env.ON_BENCH_WINDOW_POSITION ?? '');
const WINDOW_SIZE = { width: 1100, height: 750 };

/** A new temporary profile, its window placed where `ON_BENCH_WINDOW_POSITION` says. */
export async function openProfile(prefix: string): Promise<string> {
  const profile = await mkdtemp(join(tmpdir(), prefix));
  if (WINDOW_POSITION !== null) {
    const bounds = { x: Number(WINDOW_POSITION[1]), y: Number(WINDOW_POSITION[2]), ...WINDOW_SIZE };
    const state = { version: WINDOW_STATE_VERSION, fullscreen: false, maximized: false, bounds };
    await writeFile(join(profile, WINDOW_STATE_FILE), JSON.stringify(state));
  }
  return profile;
}

/** The built shell on `profile`, muted, with `env` over the test's own environment. */
export function launchShell(
  profile: string,
  env: Readonly<Record<string, string>> = {},
): Promise<ElectronApplication> {
  const inherited: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) inherited[key] = value;
  return _electron.launch({
    args: [packageRoot, `--user-data-dir=${profile}`, '--mute-audio'],
    // A test window never takes the cursor of whoever shares the machine, whatever the caller's shell set.
    env: {
      ...inherited,
      [CURSOR_CONFINE_ENV]: '0',
      ...env,
      [API_URL_ENV]: E2E_API_URL,
      [SITE_URL_ENV]: E2E_API_URL,
    },
    timeout: 30_000,
  });
}
