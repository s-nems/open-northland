// The map file's part of the editor pass: „Zapisz do pliku” writes what the library holds of the open
// map, from the Check stage's foot and from its card in „Moje mapy”, and the map as it is open from
// the popover of a refused save; „Wczytaj z pliku” refuses a file that holds no map beside its button
// and reads the saved file in as a new map under a copy name, since a listed map carries its title,
// which opens with the same documents; the pass then opens the map it worked on again.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';

const DATABASE = 'open-northland-installed-maps';
/** A map and its file are written in seconds; a loaded machine takes far longer. */
const FILE_TIMEOUT_MS = 120_000;
/** The bytes every PNG opens with, which make a file no zip. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The files of map `mapId` in the page's library, by the name a zip gives them: a digest of each. */
const storedDigests = ({ database, mapId }) =>
  new Promise((resolve, reject) => {
    const opening = indexedDB.open(database);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const files = db.transaction('files').objectStore('files');
      const range = IDBKeyRange.bound(`${mapId}.`, `${mapId}.\uffff`);
      const keys = files.getAllKeys(range);
      const values = files.getAll(range);
      values.onsuccess = async () => {
        db.close();
        const out = {};
        for (const [at, key] of keys.result.entries()) {
          const hash = await crypto.subtle.digest('SHA-256', values.result[at]);
          out[key] = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        }
        resolve(out);
      };
      values.onerror = () => reject(values.error);
    };
  });

/** What a map's document says beside who the map is: its header names no map, its meta document no
 *  identity, title or origin, which a copy takes of its own. */
const contentOf = (text) => {
  const document = JSON.parse(text);
  const { identity: _identity, title: _title, origin: _origin, ...rest } = document;
  return JSON.stringify({ ...rest, header: { ...document.header, map: '' } });
};

/** The documents of map `mapId` in the page's library, by suffix, as text. */
const storedTexts = ({ database, mapId }) =>
  new Promise((resolve, reject) => {
    const opening = indexedDB.open(database);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const files = db.transaction('files').objectStore('files');
      const range = IDBKeyRange.bound(`${mapId}.`, `${mapId}.\uffff`);
      const keys = files.getAllKeys(range);
      const values = files.getAll(range);
      values.onsuccess = () => {
        db.close();
        const decoder = new TextDecoder();
        const out = {};
        for (const [at, key] of keys.result.entries()) {
          const suffix = key.slice(mapId.length);
          if (!suffix.startsWith('.asset-')) out[suffix] = decoder.decode(values.result[at]);
        }
        resolve(out);
      };
      values.onerror = () => reject(values.error);
    };
  });

/** Presses `press` and answers the bytes of the file the page then hands over. */
export async function downloaded(page, press) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: FILE_TIMEOUT_MS }),
    press(),
  ]);
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile(path)), path };
}

/** Whether `zip` holds exactly the files the library holds of `mapId`. */
async function holdsStored(page, zip, mapId) {
  const stored = await page.evaluate(storedDigests, { database: DATABASE, mapId });
  const zipped = Object.fromEntries(
    Object.entries(unzipSync(zip)).map(([name, bytes]) => [name, digest(bytes)]),
  );
  return JSON.stringify(Object.entries(stored).sort()) === JSON.stringify(Object.entries(zipped).sort());
}

/** The value the terrain in `zip` holds at cell `cell` of its elevation lane. */
function elevationIn(zip, mapId, cell) {
  const terrain = JSON.parse(new TextDecoder().decode(unzipSync(zip)[`${mapId}.json`]));
  const { encoding, data } = terrain.elevation;
  const bytes = Buffer.from(data, 'base64');
  const width = { u8: 1, u16: 2, u32: 4 }[encoding];
  return width === 1
    ? bytes[cell]
    : width === 2
      ? bytes.readUInt16LE(cell * 2)
      : bytes.readUInt32LE(cell * 4);
}

/** The cell the pass raises: the middle of the main map. */
const middleCell = () => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  return Math.floor(terrain.height / 2) * terrain.width + Math.floor(terrain.width / 2);
};

/** While the library refuses writes, the popover's „Zapisz do pliku” writes the map as it is open,
 *  with the edit no save stored. Run with the popover of the refused save open. */
export async function passRefusedFile(page, { fail, mapId, height }) {
  const button = page.locator('.editor-savestate:visible button', { hasText: 'Zapisz do pliku' });
  if ((await button.count()) === 0) {
    fail('map file: the popover of a refused save offers no „Zapisz do pliku”');
    return;
  }
  const file = await downloaded(page, () => button.click()).catch(() => null);
  if (file === null) {
    fail('map file: „Zapisz do pliku” of a refused save hands over no file');
    return;
  }
  const cell = await page.evaluate(middleCell);
  if (elevationIn(file.bytes, mapId, cell) !== height)
    fail('map file: the file of a refused save does not hold the map as it is open');
}

/** „Zapisz do pliku” from the Check stage's foot and „Moje mapy”, „Wczytaj z pliku” of a file with no
 *  map and of the saved file, which comes in as a new map that opens with the same documents. */
export async function passMapFile(pass, mapId) {
  const { page, fail, shot, stageTab } = pass;
  await stageTab('check').click();
  const foot = page.locator('.editor-stage__foot:visible button');
  const label = (await foot.textContent()) ?? '';
  if (!label.startsWith('Zapisz do pliku')) fail(`map file: the Check stage's foot offers „${label}”`);
  await shot('map-file-check');
  const fromCheck = await downloaded(page, () => foot.click()).catch(() => null);
  if (fromCheck === null) {
    fail('map file: the Check stage hands over no file');
    return;
  }
  if (!(await holdsStored(page, fromCheck.bytes, mapId)))
    fail('map file: the file from the Check stage is not the map the library holds');
  if (await page.evaluate(() => document.activeElement === document.body))
    fail('map file: the keyboard fell to the page body after „Zapisz do pliku”');

  await page.locator('.editor-top__library').click();
  // The library keeps showing the bin when an earlier step left it there.
  const bin = page.locator('.editor-library__bin[aria-pressed="true"]');
  if ((await bin.count()) > 0) await bin.click();
  const card = (id) => page.locator(`.editor-library .editor-card[data-map-id="${id}"]`);
  await card(mapId).waitFor({ timeout: FILE_TIMEOUT_MS });
  const fromCard = await downloaded(page, () =>
    card(mapId).getByRole('button', { name: 'Zapisz do pliku' }).click(),
  ).catch(() => null);
  if (fromCard === null || !(await holdsStored(page, fromCard.bytes, mapId)))
    fail('map file: the file from the card is not the map the library holds');
  else if (digest(fromCard.bytes) !== digest(fromCheck.bytes))
    fail('map file: two files of one stored map differ');

  const before = await page.locator('.editor-library .editor-card').count();
  const load = page.locator('.editor-library__load');
  const pick = async (files) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), load.click()]);
    await chooser.setFiles(files);
  };
  await pick({ name: 'zdjecie.png', mimeType: 'image/png', buffer: Buffer.from(PNG_SIGNATURE) });
  const refusal = page.locator('.editor-library__file .is-refused');
  const refused = await refusal
    .waitFor({ timeout: FILE_TIMEOUT_MS })
    .then(() => refusal.textContent())
    .catch(() => null);
  if (
    refused !==
    'Nie wczytano pliku „zdjecie.png”. Nieobsługiwane archiwum. Wybierz ZIP, RAR, C2M, EXE instalatora albo folder mapy.'
  )
    fail(`map file: a file with no map is refused as „${refused}”`);
  if ((await page.locator('.editor-library .editor-card').count()) !== before)
    fail('map file: a refused file changed the library');
  await shot('map-file-refused');

  await pick(fromCheck.path);
  const grew = await page
    .waitForFunction(
      (count) => document.querySelectorAll('.editor-library .editor-card').length === count + 1,
      before,
      { timeout: FILE_TIMEOUT_MS },
    )
    .then(
      () => true,
      () => false,
    );
  if (!grew) {
    fail('map file: „Wczytaj z pliku” of the saved file adds no card');
    return;
  }
  const copyId = await page.evaluate(
    () => document.activeElement?.closest('.editor-card')?.getAttribute('data-map-id') ?? null,
  );
  const toast = (await page.locator('.editor-library .editor-toast').textContent()) ?? '';
  if (copyId === null || copyId === mapId) fail('map file: the keyboard is not on the new card');
  if (!toast.startsWith('Wczytano mapę jako „'))
    fail(`map file: the file of a listed map does not come in under a copy name („${toast}”)`);
  await shot('map-file-loaded');
  if (copyId === null) return;
  const copied = Object.fromEntries(
    Object.entries(await page.evaluate(storedTexts, { database: DATABASE, mapId: copyId })).map(
      ([suffix, text]) => [suffix, contentOf(text)],
    ),
  );
  const zipped = Object.fromEntries(
    Object.entries(unzipSync(fromCheck.bytes))
      .filter(([name]) => !name.includes('.asset-'))
      .map(([name, bytes]) => [name.slice(mapId.length), contentOf(new TextDecoder().decode(bytes))]),
  );
  if (JSON.stringify(Object.entries(copied).sort()) !== JSON.stringify(Object.entries(zipped).sort()))
    fail('map file: the copy read in holds other documents than the file');

  // The copy opens with the file's terrain, then the pass opens its own map again.
  const cell = await page.evaluate(middleCell);
  const height = elevationIn(fromCheck.bytes, mapId, cell);
  const opensAs = async (id) => {
    await card(id).getByRole('button', { name: 'Otwórz' }).click();
    return page
      .waitForFunction(
        ({ id, cell, height }) => {
          const editor = window.__opennorthlandEditor;
          return (
            editor !== undefined &&
            document.querySelector('.boot-card') === null &&
            editor.model.meta.identity.id === id &&
            editor.model.main.terrain.lanes.elevation[cell] === height
          );
        },
        { id, cell, height },
        { timeout: FILE_TIMEOUT_MS },
      )
      .then(
        () => true,
        () => false,
      );
  };
  if (!(await opensAs(copyId))) fail('map file: the copy read in does not open with the terrain of its file');
  await page.locator('.editor-top__library').click();
  await card(mapId).waitFor({ timeout: FILE_TIMEOUT_MS });
  if (!(await opensAs(mapId))) fail('map file: the map the pass worked on does not open again');
}
