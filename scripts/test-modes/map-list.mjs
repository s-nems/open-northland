#!/usr/bin/env node
// Lists maps of the editor in the game's New Game list of a running dev server as the author's own:
// a map saved in the editor, a draft naming a tribe the game lacks and a map of a newer format, each with
// the tag and the reason the list gives it, then starts the draft by its link to see the game refuse it
// with the reason, and opens it in the editor from its card on Sprawdzenie, which says the same reason
// over the map.
// Local only: it needs generated content. The maps it stores leave the library at the end.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { seedHarnessSettings } from '../browser/harness-settings.mjs';
import { verifyDevServer } from '../browser/session.mjs';

/** A shipped map the editor opens as a copy and saves into the library. */
const SAVED_MAP = 'lowcypustyni2';
/** The window sizes the list is shot at. */
const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];
/** A map and the editor open in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** The whole run ends within this, or it stops there: a wedged page never ends by itself. */
const WATCHDOG_MS = 10 * 60 * 1000;
/** A row's selection eases in over 150 ms (map-select.css); a shot waits past it. */
const SELECTION_EASE_MS = 300;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;
const DRAFT_TITLE = 'Lista: szkic';
const NEWER_TITLE = 'Lista: z nowszej gry';
/** The release a newer build saved the newer map with. */
const NEWER_RELEASE = '9.9.0';

const { values: options } = parseArgs({
  options: { origin: { type: 'string' }, shots: { type: 'string', default: 'bench-out/map-list' } },
  strict: true,
});
if (options.origin === undefined) {
  console.error('usage: npm run test:map-list -- --origin=http://127.0.0.1:<port> [--shots=dir]');
  process.exit(EXIT_USAGE);
}
const shots = resolve(process.env.INIT_CWD ?? process.cwd(), options.shots);
mkdirSync(shots, { recursive: true });
const failures = [];
const fail = (message) => {
  failures.push(message);
  console.log(`  ${message}`);
};
/** The page at `search`, windowed and in Polish, the language the checks read. */
const at = (search) =>
  new URL(`/?${search === '' ? '' : `${search}&`}fullscreen=off&lang=pol`, options.origin).href;

await verifyDevServer(new URL(at(`editor=${SAVED_MAP}`)));
const watchdog = setTimeout(() => {
  console.error(`test:map-list: no end within ${WATCHDOG_MS} ms`);
  process.exit(EXIT_FAILED);
}, WATCHDOG_MS);
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--mute-audio'] });
const [first] = VIEWPORTS;
const context = await browser.newContext({ viewport: first });
await seedHarnessSettings(context);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});

/** Stores, beside the editor map `savedId`, a draft of it whose first player is of a tribe the game
 *  lacks and a copy of it a newer build saved in a newer map format, each under a new id, through the
 *  app's own store and the check its save runs; answers their ids. */
const storeVariants = async ({ savedId, draftTitle, newerTitle, newerRelease }) => {
  const { installedMapStore } = await import('/src/content/map-source/store.ts');
  const { savedCheck } = await import('/src/content/map-source/installed.ts');
  const { servedContentNames } = await import('/src/content/map/loader.ts');
  const DOCUMENTS = {
    '.terrain.json': 'terrain',
    '.script.json': 'script',
    '.meta.json': 'meta',
    '.texts.json': 'texts',
    '.briefing.json': 'briefing',
  };
  /** The documents of a map's texts by suffix, as the format's validator takes a whole copy. */
  const wholeCopy = (texts) => {
    const documents = {};
    const subMaps = new Map();
    for (const [suffix, text] of texts) {
      const sub = /^\.sub-([^.]+)(\..+)$/.exec(suffix);
      if (sub === null) documents[DOCUMENTS[suffix]] = text;
      else subMaps.set(sub[1], { ...subMaps.get(sub[1]), [DOCUMENTS[sub[2]]]: text });
    }
    return { copy: 'whole', documents, subMaps, assets: null };
  };
  const store = installedMapStore();
  const names = await servedContentNames();
  const saved = (await store.list()).find((record) => record.mapId === savedId);
  if (store === null || names === null || saved === undefined) throw new Error('no saved map to copy');
  const read = store.fetchFor(saved);
  const variant = async (title, edit, format) => {
    const mapId = crypto.randomUUID();
    const files = new Map();
    const texts = new Map();
    for (const suffix of saved.suffixes) {
      const bytes = new Uint8Array(await (await read(`/maps/${savedId}${suffix}`)).arrayBuffer());
      if (suffix.startsWith('.asset-')) {
        files.set(suffix, bytes);
        continue;
      }
      const document = JSON.parse(new TextDecoder().decode(bytes));
      // The editor's own document names its map outside a header.
      if (suffix === '.editor.json') document.map = mapId;
      else document.header = { ...document.header, map: mapId, format };
      if (document.header?.document === 'meta') document.title = { [document.language]: title };
      const text = JSON.stringify(edit(document));
      texts.set(suffix, text);
      files.set(suffix, new TextEncoder().encode(text));
    }
    const { check: savedOne } = saved.editor;
    const check = savedCheck(wholeCopy(texts), names, {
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
      size: [...files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0),
      editor: { ...saved.editor, check: format === saved.mapFormat ? check : { ...check, refused: [] } },
    };
    await store.install(mapId, [{ record, files }]);
    return mapId;
  };
  const troll = (document) =>
    document.header?.document === 'script' && document.header.subMap === undefined
      ? {
          ...document,
          seats: document.seats.map((seat, i) => (i === 0 ? { ...seat, tribe: 'troll' } : seat)),
        }
      : document;
  return {
    draft: await variant(draftTitle, troll, saved.mapFormat),
    newer: await variant(newerTitle, (document) => document, saved.mapFormat + 1),
  };
};

/** What the list shows of the row titled `title`: its tags, its warning line and whether it is
 *  drawn as refused. */
const rowOf = (title) => {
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

/** What the card shows of the selected map: its note and its two buttons. */
const cardOf = () => {
  const [edit, play] = document.querySelectorAll('.main-menu__map-actions button');
  return {
    note: document.querySelector('.main-menu__map-refusal:not([hidden])')?.textContent ?? null,
    edit: edit !== undefined && !edit.hidden,
    play: play !== undefined && !play.disabled,
  };
};

const removeMaps = (mapIds) =>
  import('/src/content/map-source/store.ts').then(async ({ installedMapStore }) => {
    for (const mapId of mapIds) await installedMapStore()?.remove(mapId);
  });

const stored = [];
try {
  console.log(`test:map-list: saving ${SAVED_MAP} in the editor`);
  await page.goto(at(`editor=${SAVED_MAP}`));
  await page.waitForFunction(
    () => window.__opennorthlandEditor !== undefined && document.querySelector('.boot-card') === null,
    undefined,
    { timeout: OPEN_TIMEOUT_MS },
  );
  // The first Ctrl+S of a copy says what the save will do, the second stores it.
  await page.keyboard.press('Control+s');
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.__opennorthlandEditor.saver.stored, undefined, {
    timeout: OPEN_TIMEOUT_MS,
  });
  const savedId = await page.evaluate(() => window.__opennorthlandEditor.saver.mapId);
  const savedTitle = await page.evaluate(() => {
    const { meta } = window.__opennorthlandEditor.model;
    return meta.title[meta.language];
  });
  stored.push(savedId);
  const { draft, newer } = await page.evaluate(storeVariants, {
    savedId,
    draftTitle: DRAFT_TITLE,
    newerTitle: NEWER_TITLE,
    newerRelease: NEWER_RELEASE,
  });
  stored.push(draft, newer);

  console.log('test:map-list: the New Game list');
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto(at(''));
    await page.locator('[data-nav-id="newGame"]').click();
    await page.getByRole('button', { name: 'Wszystkie', exact: true }).click();
    await page.waitForFunction((title) => document.body.textContent?.includes(title), DRAFT_TITLE, {
      timeout: OPEN_TIMEOUT_MS,
    });
    const rows = [];
    for (const title of [savedTitle, DRAFT_TITLE, NEWER_TITLE])
      rows.push([title, await page.evaluate(rowOf, title)]);
    const shown = Object.fromEntries(rows);
    const saved = shown[savedTitle];
    if (saved === null || saved.refused || saved.reason !== null || saved.tags.join() !== 'Z edytora')
      fail(`the saved map does not list as a playable map of the editor: ${JSON.stringify(saved)}`);
    const drafted = shown[DRAFT_TITLE];
    if (
      drafted === null ||
      !drafted.refused ||
      drafted.tags.join() !== 'Z edytora,wersja robocza' ||
      drafted.reason !== 'Mapa używa plemienia, którego nie ma w tej wersji gry: „troll”.'
    )
      fail(`the draft does not list greyed with its reason: ${JSON.stringify(drafted)}`);
    const later = shown[NEWER_TITLE];
    if (
      later === null ||
      !later.refused ||
      later.tags.join() !== 'Z edytora,z nowszej wersji gry' ||
      later.reason !== `Zrobiona w wersji ${NEWER_RELEASE}. Zaktualizuj grę, żeby na niej zagrać.`
    )
      fail(`the newer map does not list with its release: ${JSON.stringify(later)}`);
    for (const [title, name, want] of [
      [savedTitle, 'saved', { edit: false, play: true }],
      [DRAFT_TITLE, 'draft', { edit: true, play: false }],
      [NEWER_TITLE, 'newer', { edit: false, play: false }],
    ]) {
      await page
        .locator('.main-menu__map-row')
        .filter({ has: page.locator('.main-menu__map-row-title', { hasText: title }) })
        .first()
        .click();
      await page.waitForTimeout(SELECTION_EASE_MS);
      const card = await page.evaluate(cardOf);
      if (card.edit !== want.edit || card.play !== want.play || (name === 'saved') !== (card.note === null))
        fail(`the ${name} map's card is ${JSON.stringify(card)}`);
      await page.screenshot({ path: resolve(shots, `list-${name}-${viewport.width}.png`) });
    }
  }

  console.log('test:map-list: the draft started by its link');
  await page.goto(at(`map=${draft}`));
  const halted = page.getByText('Gra nie wczyta tej mapy', { exact: true });
  await halted.waitFor({ timeout: OPEN_TIMEOUT_MS });
  const said = (await page.locator('body').textContent()) ?? '';
  if (!said.includes('plemienia, którego nie ma w tej wersji gry: „troll”'))
    fail(`the draft's start does not say why: ${said.slice(0, 300)}`);
  await page.screenshot({ path: resolve(shots, 'start-draft-refused.png') });

  console.log('test:map-list: the draft opened in the editor from its card');
  await page.goto(at(''));
  await page.locator('[data-nav-id="newGame"]').click();
  await page.getByRole('button', { name: 'Wszystkie', exact: true }).click();
  await page
    .locator('.main-menu__map-row')
    .filter({ has: page.locator('.main-menu__map-row-title', { hasText: DRAFT_TITLE }) })
    .first()
    .click();
  await page.getByRole('button', { name: 'Otwórz w edytorze' }).click();
  await page.waitForFunction(
    (mapId) =>
      window.__opennorthlandEditor?.saver.mapId === mapId && window.__opennorthlandEditor.saver.stored,
    draft,
    { timeout: OPEN_TIMEOUT_MS },
  );
  // Sprawdzenie says what the list said on its first row that blocks play, marked, and the stage
  // that holds the reason shows it.
  const marked = page.locator('.editor-check__list[data-section="blocks"] > li[aria-current="true"]');
  await marked.waitFor({ timeout: OPEN_TIMEOUT_MS });
  const noticed = (await marked.textContent()) ?? '';
  if (!noticed.includes('„troll”'))
    fail(`the editor does not say why the game will not load the draft: ${noticed}`);
  const players = await page.evaluate(
    () =>
      [...document.querySelectorAll('.editor-stages__tab')]
        .find((tab) => tab.textContent?.includes('Gracze'))
        ?.querySelector('.editor-mark')
        ?.getAttribute('data-state') ?? null,
  );
  if (players !== 'blocking') fail(`the stage Gracze marks the draft's reason as ${players}`);
  // The card opens the draft on Sprawdzenie, as its address names it.
  const opened = await page.evaluate(() => ({
    stage: new URLSearchParams(window.location.search).get('stage'),
    tab: document.querySelector('.editor-stages__tab[aria-selected="true"]')?.textContent ?? null,
    onRow:
      document.activeElement?.closest(
        '.editor-check__list[data-section="blocks"] > li[aria-current="true"]',
      ) !== null,
  }));
  // Sprawdzenie, the keyboard on the marked row.
  if (opened.stage !== 'check' || !opened.tab?.includes('Sprawdzenie') || !opened.onRow)
    fail(`the draft's card does not open the editor on Sprawdzenie: ${JSON.stringify(opened)}`);
  await page.screenshot({ path: resolve(shots, `editor-draft-${page.viewportSize()?.width}.png`) });
} catch (error) {
  fail(`stopped: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  if (stored.length > 0) await page.evaluate(removeMaps, stored).catch((error) => fail(`cleanup: ${error}`));
  await browser.close();
  clearTimeout(watchdog);
}
for (const error of errors) fail(`console: ${error}`);
console.log(failures.length === 0 ? 'test:map-list: passed' : `test:map-list: ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : EXIT_FAILED);
