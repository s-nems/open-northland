import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assetOfSuffix, EDITOR_DOCUMENT_SUFFIX, isPictureType } from '@open-northland/map-format';
import { unzipSync, zipSync } from 'fflate';
import type { JourneyRun } from './journey.js';
import { OPEN_TIMEOUT_MS } from './page.js';

/** The names of the files a zip holds, sorted. */
const zipNames = (zip: Uint8Array): string[] => Object.keys(unzipSync(zip)).sort();

/** A map's zip by the suffix of each file, the documents without what names the map they belong to:
 *  its header's map or the editor document's `map`, and its meta document's identity, title and
 *  origin, which a map read in takes of its own. */
function mapFiles(zip: Uint8Array, mapId: string): Record<string, string> {
  const decoder = new TextDecoder();
  const out: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(unzipSync(zip))) {
    const suffix = name.slice(mapId.length);
    if (!name.startsWith(mapId) || !suffix.endsWith('.json')) {
      out[suffix] = Buffer.from(bytes).toString('base64');
      continue;
    }
    const {
      identity: _identity,
      title: _title,
      origin: _origin,
      ...rest
    } = JSON.parse(decoder.decode(bytes));
    // The editor's document names its map outside a header, and a map read in keeps it under its id.
    out[suffix] = JSON.stringify(
      suffix === EDITOR_DOCUMENT_SUFFIX
        ? { ...rest, map: '' }
        : { ...rest, header: { ...rest.header, map: '' } },
    );
  }
  return out;
}

/** The ids of the assets the open map's meta document lists. Runs in the page. */
const listedAssets = (): string[] => {
  const model = window.__opennorthlandEditor?.model;
  if (model === undefined) throw new Error('no editor');
  return model.meta.assets.map(({ id }) => id);
};

/** `zip` of map `mapId` as somebody else saved it once more: its revision one higher. */
function savedElsewhere(zip: Uint8Array, mapId: string): Uint8Array {
  const files = unzipSync(zip);
  const name = `${mapId}.meta.json`;
  const bytes = files[name];
  assert.ok(bytes !== undefined, 'the file holds the meta document');
  const meta = JSON.parse(new TextDecoder().decode(bytes));
  meta.identity.revision += 1;
  return zipSync({ ...files, [name]: new TextEncoder().encode(JSON.stringify(meta)) });
}

/** From „Moje mapy”, the open map `mapId`'s card writes its file, which holds exactly the files the
 *  library holds of it but the terrain preview, the one picture the map does not list. Read in
 *  again, it is the map already held; a later revision of it, kept beside it, comes in as a map of
 *  its own with equal documents. */
export async function fileRoundTrip(
  { page, files, stored, scratch }: JourneyRun,
  mapId: string,
): Promise<void> {
  const listed = new Set(await page.evaluate(listedAssets));
  const held = await stored(mapId);
  const unlisted = held.flatMap((suffix) => {
    const asset = assetOfSuffix(suffix);
    return asset === null || listed.has(asset.id) ? [] : [{ suffix, type: asset.type }];
  });
  assert.ok(
    unlisted.length <= 1 && unlisted.every(({ type }) => isPictureType(type)),
    `the library holds no file of the map it does not list but its terrain preview (${unlisted.map(({ suffix }) => suffix)})`,
  );
  const preview = unlisted[0]?.suffix;
  const cards = page.locator('.editor-library .editor-card');
  const card = (id: string) => page.locator(`.editor-library .editor-card[data-map-id="${id}"]`);
  const listedIds = () =>
    cards.evaluateAll((all) => all.map((element) => element.getAttribute('data-map-id')));
  await page.locator('.editor-top__library').click();
  const written = await files.save(() =>
    card(mapId).getByRole('button', { name: 'Zapisz do pliku' }).click(),
  );
  assert.deepEqual(
    zipNames(written),
    held
      .filter((suffix) => suffix !== preview)
      .map((suffix) => `${mapId}${suffix}`)
      .sort(),
    'the file holds exactly the files the library holds of the map but its terrain preview',
  );
  const path = join(scratch, `${mapId}.zip`);
  await writeFile(path, written);
  const before = await listedIds();
  const asked = page.locator('dialog[open]', { hasText: 'Masz już tę mapę' });
  await files.open(() => page.locator('.editor-library__load').click(), path);
  await asked.locator('.on-button', { hasText: 'Zamknij' }).click();
  assert.deepEqual(await listedIds(), before, 'the map already held is read in as nothing new');
  const later = join(scratch, `${mapId}-later.zip`);
  await writeFile(later, savedElsewhere(written, mapId));
  await files.open(() => page.locator('.editor-library__load').click(), later);
  await asked.getByRole('button', { name: 'Zachowaj obie' }).click();
  await cards.nth(before.length).waitFor({ timeout: OPEN_TIMEOUT_MS });
  await page.locator('.editor-library .editor-toast', { hasText: 'Wczytano mapę' }).waitFor();
  const readIn = (await listedIds()).find((id) => id !== null && !before.includes(id));
  assert.ok(readIn !== undefined && readIn !== null, 'the file comes in as a map of its own');
  const again = await files.save(() => card(readIn).getByRole('button', { name: 'Zapisz do pliku' }).click());
  assert.deepEqual(
    zipNames(again),
    (await stored(readIn)).map((suffix) => `${readIn}${suffix}`).sort(),
    'the file of the map read in holds exactly its files',
  );
  assert.deepEqual(
    mapFiles(again, readIn),
    mapFiles(written, mapId),
    'the map read in holds equal documents',
  );
}
