import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { EDITOR_DOCUMENT_SUFFIX } from '@open-northland/map-format';
import { type Browser, chromium, type Page } from 'playwright';
import type { ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkoutRoot } from '../test/support/checkout-root.js';
import { servedPackageFile, startAppDevServer } from './dev-server.js';
import { BROWSER_ARGS, PAST_THE_GATE, seedSettings } from './settings.js';

/** How the game's New Game list shows, refuses and starts the author's maps of the editor, in Chromium
 *  over the app's dev server: a saved copy, a draft naming a tribe the game lacks and a map of a newer
 *  map format. */

/** A shipped map the editor opens as a copy and saves into the library. */
const SAVED_MAP = 'lowcypustyni2';
const VIEWPORT = { width: 1366, height: 768 };
/** A map and the editor open in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** One step of the page waits this long for what it expects. */
const STEP_TIMEOUT_MS = 60_000;
const DRAFT_TITLE = 'Lista: szkic';
const NEWER_TITLE = 'Lista: z nowszej gry';
/** The release a newer build saved the newer map with. */
const NEWER_RELEASE = '9.9.0';
/** The tribe the draft's first player takes, which the game lacks. */
const MISSING_TRIBE = 'troll';
/** The content modules the variants are stored through, as the dev server serves them to the page. */
const MODULES = `
  import * as store from '${servedPackageFile('content/src/map-source/store.ts')}';
  import * as installed from '${servedPackageFile('content/src/map-source/installed.ts')}';
  import * as files from '${servedPackageFile('content/src/map-source/files.ts')}';
  import * as loader from '${servedPackageFile('content/src/map/loader.ts')}';
  import * as documents from '${servedPackageFile('content/src/map/documents.ts')}';
  window.mapListCheck = { store, installed, files, loader, documents };
`;
/** The copy is of a map of the generated content, which a checkout without it lacks. */
const CONTENT_MAP = resolve(
  checkoutRoot(),
  process.env.ON_CONTENT_DIR ?? 'content',
  'maps',
  `${SAVED_MAP}.terrain.json`,
);

interface CheckWindow {
  readonly mapListCheck: {
    readonly store: typeof import('@open-northland/content/map-source/store');
    readonly installed: typeof import('@open-northland/content/map-source/installed');
    readonly files: typeof import('@open-northland/content/map-source/files');
    readonly loader: typeof import('@open-northland/content/map/loader');
    readonly documents: typeof import('@open-northland/content/map/documents');
  };
}

/** A map's document as JSON, with the fields the variants change. */
interface MapJson {
  map?: string;
  header?: { readonly document?: string; readonly subMap?: string; readonly [field: string]: unknown };
  language?: string;
  title?: Record<string, string>;
  seats?: readonly Record<string, unknown>[];
  readonly [field: string]: unknown;
}

let server: ViteDevServer | undefined;
let browser: Browser | undefined;
let page: Page | undefined;
let origin = '';
const errors: string[] = [];
/** The saved copy's title and the draft's id, once the variants are stored. */
let stored: { savedTitle: string; draft: string } | undefined;

/** The page at `search`, windowed and in Polish, the language the checks read. */
const at = (search: string): string =>
  new URL(`/?${search === '' ? '' : `${search}&`}fullscreen=off&lang=pol`, origin).href;

/**
 * Stores, beside the editor map `savedId`, a draft of it whose first player is of a tribe the game
 * lacks and a copy of it a newer build saved in a newer map format, each under a new id, through the
 * app's own store and the check its save runs; answers their ids. Runs in the page.
 */
const storeVariants = async ({
  savedId,
  editorSuffix,
  draftTitle,
  newerTitle,
  newerRelease,
  tribe,
}: {
  savedId: string;
  editorSuffix: string;
  draftTitle: string;
  newerTitle: string;
  newerRelease: string;
  tribe: string;
}) => {
  const { store, installed, files, loader, documents } = (window as unknown as CheckWindow).mapListCheck;
  const library = store.installedMapStore();
  const names = await loader.servedContentNames();
  const saved = (await library?.list())?.find((record) => record.mapId === savedId);
  if (library === null || names === null || saved?.editor === undefined)
    throw new Error('no saved map to copy');
  const { editor } = saved;
  const { check: savedOne } = editor;
  const read = library.fetchFor(saved);
  const variant = async (title: string, edit: (document: MapJson) => MapJson, format: number) => {
    const mapId = crypto.randomUUID();
    const bytes = new Map<(typeof saved.suffixes)[number], Uint8Array>();
    const served = new Map<string, string>();
    for (const suffix of saved.suffixes) {
      const data = new Uint8Array(await (await read(files.mapFilePath(savedId, suffix))).arrayBuffer());
      if (suffix.startsWith('.asset-')) {
        bytes.set(suffix, data);
        continue;
      }
      const document: MapJson = JSON.parse(new TextDecoder().decode(data));
      // The editor's own document names its map outside a header.
      if (suffix === editorSuffix) document.map = mapId;
      else document.header = { ...document.header, map: mapId, format };
      if (document.header?.document === 'meta') document.title = { [document.language ?? '']: title };
      const text = JSON.stringify(edit(document));
      served.set(files.mapFilePath(mapId, suffix), text);
      bytes.set(suffix, new TextEncoder().encode(text));
    }
    const whole = await documents.readMapFiles(
      mapId,
      async (path) => new Response(served.get(path) ?? null, { status: served.has(path) ? 200 : 404 }),
      false,
    );
    const check = installed.savedCheck(whole.files, names, {
      pack: savedOne.pack,
      build: savedOne.build,
      release: format === saved.mapFormat ? savedOne.release : newerRelease,
    });
    const record = {
      ...saved,
      revision: crypto.randomUUID(),
      mapId,
      entryId: mapId,
      mapFormat: format,
      index: { ...saved.index, id: mapId, name: { pol: title }, provenance: { kind: 'user', folder: mapId } },
      size: [...bytes.values()].reduce((sum, data) => sum + data.byteLength, 0),
      editor: { ...editor, check: format === saved.mapFormat ? check : { ...check, refused: [] } },
    } satisfies typeof saved;
    await library.install(mapId, [{ record, files: bytes }]);
    return mapId;
  };
  const strange = (document: MapJson): MapJson => {
    const { header, seats } = document;
    return header?.document === 'script' && header.subMap === undefined && seats !== undefined
      ? { ...document, seats: seats.map((seat, i) => (i === 0 ? { ...seat, tribe } : seat)) }
      : document;
  };
  return {
    draft: await variant(draftTitle, strange, saved.mapFormat),
    newer: await variant(newerTitle, (document) => document, saved.mapFormat + 1),
  };
};

/** What the list shows of the row titled `title`: its tags, its warning line and whether it is drawn
 *  as refused. Runs in the page. */
const rowOf = (title: string) => {
  const row = [...document.querySelectorAll('.main-menu__map-row')].find(
    (item) => item.querySelector('.main-menu__map-row-title')?.textContent === title,
  );
  if (row === undefined) return null;
  return {
    tags: [...row.querySelectorAll('.main-menu__map-tag')].map((tag) => tag.textContent),
    reason: row.querySelector('.main-menu__map-row-reason')?.textContent ?? null,
    refused: row.classList.contains('is-refused'),
  };
};

/** What the card shows of the selected map: whether it has a note and its two buttons. Runs in the
 *  page. */
const cardOf = () => {
  const edit = document.querySelector<HTMLButtonElement>('.main-menu__map-edit');
  const play = document.querySelector<HTMLButtonElement>('.main-menu__map-play');
  return {
    note: document.querySelector('.main-menu__map-refusal:not([hidden])') !== null,
    edit: edit !== null && !edit.hidden,
    play: play !== null && !play.disabled,
  };
};

function openPage(): Page {
  if (page === undefined) throw new Error('the page did not open');
  return page;
}

/** New Game's list of the multiplayer maps, which the saved copy and its variants are. */
async function newGameList(page: Page): Promise<void> {
  await page.goto(at(''));
  await page.locator('[data-nav-id="newGame"]').click({ timeout: OPEN_TIMEOUT_MS });
  await page.getByRole('button', { name: 'Multiplayer', exact: true }).click();
  await page
    .locator('.main-menu__map-row-title', { hasText: DRAFT_TITLE })
    .waitFor({ timeout: OPEN_TIMEOUT_MS });
}

const rowTitled = (page: Page, title: string) =>
  page
    .locator('.main-menu__map-row')
    .filter({ has: page.locator('.main-menu__map-row-title', { hasText: title }) })
    .first();

describe.skipIf(!existsSync(CONTENT_MAP))(`the map list (needs ${SAVED_MAP} in the content)`, () => {
  beforeAll(async () => {
    ({ server, origin } = await startAppDevServer());
    browser = await chromium.launch({ channel: 'chromium', headless: true, args: BROWSER_ARGS });
    const context = await browser.newContext({ viewport: VIEWPORT });
    await seedSettings(context, PAST_THE_GATE);
    page = await context.newPage();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    // The copy saved in the editor, and its variants stored beside it.
    await page.goto(at(`editor=${SAVED_MAP}`));
    await page.waitForFunction(
      () => window.__opennorthlandEditor !== undefined && document.querySelector('.boot-card') === null,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );
    // The first Ctrl+S of a copy stores it at once.
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => window.__opennorthlandEditor?.saver.stored === true);
    const saved = await page.evaluate(() => {
      const editor = window.__opennorthlandEditor;
      if (editor === undefined) throw new Error('no editor');
      const { meta } = editor.model;
      return { id: editor.saver.mapId, title: meta.title[meta.language] ?? '' };
    });
    await page.addScriptTag({ type: 'module', content: MODULES });
    await page.waitForFunction(() => 'mapListCheck' in window);
    const variants = await page.evaluate(storeVariants, {
      savedId: saved.id,
      editorSuffix: EDITOR_DOCUMENT_SUFFIX,
      draftTitle: DRAFT_TITLE,
      newerTitle: NEWER_TITLE,
      newerRelease: NEWER_RELEASE,
      tribe: MISSING_TRIBE,
    });
    stored = { savedTitle: saved.title, draft: variants.draft };
  }, OPEN_TIMEOUT_MS);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it('lists a saved map as playable, and a draft and a newer map greyed with their reasons', async () => {
    const page = openPage();
    if (stored === undefined) throw new Error('no maps stored');
    await newGameList(page);
    expect(await page.evaluate(rowOf, stored.savedTitle), 'the saved map').toEqual({
      tags: ['Z edytora'],
      reason: null,
      refused: false,
    });
    expect(await page.evaluate(rowOf, DRAFT_TITLE), 'the draft').toEqual({
      tags: ['Z edytora', 'wersja robocza'],
      reason: `Mapa używa plemienia, którego nie ma w tej wersji gry: „${MISSING_TRIBE}”.`,
      refused: true,
    });
    expect(await page.evaluate(rowOf, NEWER_TITLE), 'the newer map').toEqual({
      tags: ['Z edytora', 'z nowszej wersji gry'],
      reason: `Zrobiona w wersji ${NEWER_RELEASE}. Zaktualizuj grę, żeby na niej zagrać.`,
      refused: true,
    });
    for (const [title, card] of [
      [stored.savedTitle, { note: false, edit: false, play: true }],
      [DRAFT_TITLE, { note: true, edit: true, play: false }],
      [NEWER_TITLE, { note: true, edit: false, play: false }],
    ] as const) {
      await rowTitled(page, title).click();
      await expect.poll(() => page.evaluate(cardOf), { message: `the card of ${title}` }).toEqual(card);
    }
    expect(errors).toEqual([]);
  });

  it("refuses the draft's link and says why", async () => {
    const page = openPage();
    if (stored === undefined) throw new Error('no maps stored');
    await page.goto(at(`map=${stored.draft}`));
    await page.getByText('Gra nie wczyta tej mapy', { exact: true }).waitFor({ timeout: OPEN_TIMEOUT_MS });
    expect(await page.locator('body').textContent()).toContain(
      `plemienia, którego nie ma w tej wersji gry: „${MISSING_TRIBE}”`,
    );
    expect(errors).toEqual([]);
  });

  it('opens the draft from its card in the editor on Sprawdzenie, its reason marked', async () => {
    const page = openPage();
    if (stored === undefined) throw new Error('no maps stored');
    await newGameList(page);
    await rowTitled(page, DRAFT_TITLE).click();
    await page.getByRole('button', { name: 'Otwórz w edytorze' }).click();
    await page.waitForFunction(
      (mapId) => {
        const saver = window.__opennorthlandEditor?.saver;
        return saver?.mapId === mapId && saver.stored;
      },
      stored.draft,
      { timeout: OPEN_TIMEOUT_MS },
    );
    // Sprawdzenie says what the list said on its first row that blocks play, marked, and the stage
    // that holds the reason shows it.
    const marked = page.locator('.editor-check__list[data-section="blocks"] > li[aria-current="true"]');
    await marked.waitFor({ timeout: OPEN_TIMEOUT_MS });
    expect(await marked.textContent()).toContain(`„${MISSING_TRIBE}”`);
    const opened = await page.evaluate(() => ({
      stage: new URLSearchParams(window.location.search).get('stage'),
      tab: document.querySelector('.editor-stages__tab[aria-selected="true"]')?.textContent ?? null,
      onRow:
        document.activeElement?.closest(
          '.editor-check__list[data-section="blocks"] > li[aria-current="true"]',
        ) !== null,
      players:
        [...document.querySelectorAll('.editor-stages__tab')]
          .find((tab) => tab.textContent?.includes('Gracze'))
          ?.querySelector('.editor-mark')
          ?.getAttribute('data-state') ?? null,
    }));
    expect(opened).toEqual({
      stage: 'check',
      tab: expect.stringContaining('Sprawdzenie'),
      onRow: true,
      players: 'blocking',
    });
    expect(errors).toEqual([]);
  });
});
