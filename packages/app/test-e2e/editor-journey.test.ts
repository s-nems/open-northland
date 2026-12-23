import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, chromium } from 'playwright';
import type { ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkoutRoot } from '../test/support/checkout-root.js';
import { startAppDevServer } from './dev-server.js';
import { editorJourney, JOURNEY_LANGUAGE, JOURNEY_MAP, journeyMaps } from './editor-journey/journey.js';
import { BROWSER_ARGS, PAST_THE_GATE, seedSettings } from './settings.js';

/** The author's journey with a map of the game in Chromium over the app's dev server, which serves the
 *  checkout's content. */

/** Booting the editor, a match and the editor again on a loaded machine. */
const JOURNEY_TIMEOUT_MS = 900_000;
const VIEWPORT = { width: 1366, height: 768 };
/** One step of the page waits this long for what it expects. */
const STEP_TIMEOUT_MS = 60_000;
/** The browser's library of installed maps and the store of their records. */
const DATABASE = 'open-northland-installed-maps';
const RECORDS = 'records';
/** The journey copies maps of the generated content, which a checkout without it lacks. */
const contentMap = (map: string): string =>
  resolve(checkoutRoot(), process.env.ON_CONTENT_DIR ?? 'content', 'maps', `${map}.terrain.json`);
const { maps, chosen } = journeyMaps();

let server: ViteDevServer | undefined;
let browser: Browser | undefined;
let origin = '';
let scratch = '';

describe.skipIf(!chosen && !existsSync(contentMap(JOURNEY_MAP)))(
  `the editor journey (needs ${JOURNEY_MAP} in the content)`,
  () => {
    beforeAll(async () => {
      ({ server, origin } = await startAppDevServer());
      browser = await chromium.launch({ channel: 'chromium', headless: true, args: BROWSER_ARGS });
      scratch = await mkdtemp(join(tmpdir(), 'northland-journey-'));
    });

    afterAll(async () => {
      await browser?.close();
      await server?.close();
      if (scratch !== '') await rm(scratch, { recursive: true, force: true });
    });

    for (const map of maps) {
      it(`takes a copy of ${map} from the menu through a save, a match and its file`, {
        timeout: JOURNEY_TIMEOUT_MS,
      }, async () => {
        expect(existsSync(contentMap(map)), `${map} is in the content`).toBe(true);
        if (browser === undefined) throw new Error('the browser did not launch');
        const context = await browser.newContext({ viewport: VIEWPORT, locale: 'pl-PL' });
        await seedSettings(context, PAST_THE_GATE);
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(String(error)));
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text());
        });
        page.setDefaultTimeout(STEP_TIMEOUT_MS);
        try {
          await editorJourney({
            page,
            menu: `${origin}/?${new URLSearchParams({ lang: JOURNEY_LANGUAGE, sound: 'off', fullscreen: 'off' })}`,
            map,
            scratch,
            stored: (mapId) =>
              page.evaluate(
                ({ database, records, mapId }) =>
                  new Promise<string[]>((resolve, reject) => {
                    const opening = indexedDB.open(database);
                    opening.onerror = () => reject(opening.error);
                    opening.onsuccess = () => {
                      const reading = opening.result.transaction(records).objectStore(records).get(mapId);
                      reading.onsuccess = () => {
                        opening.result.close();
                        resolve(reading.result?.suffixes ?? []);
                      };
                      reading.onerror = () => reject(reading.error);
                    };
                  }),
                { database: DATABASE, records: RECORDS, mapId },
              ),
            files: {
              async save(press) {
                const [download] = await Promise.all([page.waitForEvent('download'), press()]);
                return new Uint8Array(await readFile(await download.path()));
              },
              async open(press, path) {
                const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press()]);
                await chooser.setFiles(path);
              },
            },
          });
          expect(errors, 'the page logs no error').toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
  },
);
