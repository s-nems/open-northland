import type { BrowserContext } from 'playwright';

/** Where the app keeps its settings in a page's local storage. */
export const SETTINGS_KEY = 'open-northland.settings';

/** The original game marked found and no automatic reports, so a run neither meets the folder check
 *  nor files a report of its own. */
export const PAST_THE_GATE = { originalGameVerified: true, autoErrorReports: false } as const;

/** Stores `settings` in every page `context` opens, before the app reads them. */
export async function seedSettings(
  context: BrowserContext,
  settings: Readonly<Record<string, unknown>>,
): Promise<void> {
  await context.addInitScript(({ key, value }) => window.localStorage.setItem(key, JSON.stringify(value)), {
    key: SETTINGS_KEY,
    value: settings,
  });
}
