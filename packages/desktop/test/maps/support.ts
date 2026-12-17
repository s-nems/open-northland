import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import { type MapDisk, nodeMapDisk } from '../../src/maps/disk.js';

export const encode = (text: string) => new TextEncoder().encode(text);

/** A map of one terrain holding `text`. */
export const pack = (mapId: string, text: string) => ({
  record: { mapId, revision: randomUUID() },
  files: [['.json', encode(text)]] as const,
});

export type Files = readonly (readonly [string, Uint8Array])[];

export const byName = (files: Files) => new Map(files.map(([suffix, bytes]) => [suffix, [...bytes]]));

const fullDisk = () => Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });

/** The real disk, failing its `step`-th change with a full disk. A failing `create` leaves the first
 *  half of its file, as a disk filling up part way does. After a crash every later change fails too,
 *  so the store cannot clean up behind it. */
export function failingDisk(step: number, crash: boolean) {
  let calls = 0;
  const fails = () => {
    calls++;
    return calls === step || (crash && calls > step);
  };
  const guard =
    <A extends unknown[]>(change: (...args: A) => Promise<void>) =>
    (...args: A): Promise<void> =>
      fails() ? Promise.reject(fullDisk()) : change(...args);
  const disk: MapDisk = {
    mkdir: guard(nodeMapDisk.mkdir),
    makeFolder: guard(nodeMapDisk.makeFolder),
    create: async (path, data) => {
      if (!fails()) return nodeMapDisk.create(path, data);
      if (calls === step)
        await writeFile(
          path,
          typeof data === 'string' ? data.slice(0, data.length / 2) : data.subarray(0, data.byteLength / 2),
          { flag: 'wx' },
        );
      throw fullDisk();
    },
    link: guard(nodeMapDisk.link),
    copy: guard(nodeMapDisk.copy),
    rename: guard(nodeMapDisk.rename),
    flushFolder: guard(nodeMapDisk.flushFolder),
    remove: guard(nodeMapDisk.remove),
    removeFile: guard(nodeMapDisk.removeFile),
    removeFolder: guard(nodeMapDisk.removeFolder),
  };
  return { disk, calls: () => calls };
}

/** The generation folders on disk. */
export async function generations(root: string): Promise<string[]> {
  return (await readdir(join(root, 'files'))).sort();
}

/** An editor's map of the format's corpus, which the maps below copy under their own ids. */
export const FIXTURE_ID = '7c1e9a42-3d5b-4f86-a0e2-9b4d6c8f1a37';
const FIXTURES = fileURLToPath(new URL('../../../map-format/test/fixtures/v2/', import.meta.url));
export const PICTURE = '.asset-fc25a5eaae747296.webp';
export const SUFFIXES = [
  '.meta.json',
  '.terrain.json',
  '.script.json',
  '.texts.json',
  '.briefing.json',
  PICTURE,
];

const fixture = new Map(
  await Promise.all(
    SUFFIXES.map(
      async (suffix) => [suffix, await readFile(join(FIXTURES, `${FIXTURE_ID}${suffix}`))] as const,
    ),
  ),
);

export const meta = (mapId: string, title: string, revision = 1, origin = 'editor') => {
  const document = JSON.parse(String(fixture.get('.meta.json')));
  document.header.map = mapId;
  document.title = { eng: title };
  document.identity.revision = revision;
  document.origin = { kind: origin };
  return `${JSON.stringify(document, null, 2)}\n`;
};

/** Every file of map `mapId` titled `title`, by suffix: the corpus map under that id. */
export function mapFiles(
  mapId: string,
  title: string,
  revision = 1,
  origin = 'editor',
): Map<string, Uint8Array> {
  return new Map(
    SUFFIXES.map((suffix) => {
      const bytes = fixture.get(suffix) as Uint8Array;
      if (suffix === '.meta.json') return [suffix, encode(meta(mapId, title, revision, origin))];
      return [suffix, suffix === PICTURE ? bytes : encode(String(bytes).replaceAll(FIXTURE_ID, mapId))];
    }),
  );
}

/** Map `mapId`'s files written into `folder` as a person copies them there. */
export async function putFolder(
  folder: string,
  files: ReadonlyMap<string, Uint8Array>,
  mapId: string,
): Promise<void> {
  await mkdir(folder, { recursive: true });
  for (const [suffix, bytes] of files) await writeFile(join(folder, `${mapId}${suffix}`), bytes);
}

export const zipOf = (mapId: string, files: ReadonlyMap<string, Uint8Array>) =>
  mapZip(mapId, files as ReadonlyMap<`.${string}`, Uint8Array>);

/** A converted original of the corpus under `mapId`. */
export async function originalFiles(mapId: string): Promise<Map<string, Uint8Array>> {
  const kinds = ['.meta.json', '.terrain.json', '.script.json', '.texts.json', '.briefing.json'];
  return new Map(
    await Promise.all(
      kinds.map(async (suffix) => {
        const text = await readFile(join(FIXTURES, `bare_fjord${suffix}`), 'utf8');
        return [suffix, encode(text.replaceAll('"bare_fjord"', `"${mapId}"`))] as const;
      }),
    ),
  );
}
