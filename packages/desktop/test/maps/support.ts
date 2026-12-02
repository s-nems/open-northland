import { randomUUID } from 'node:crypto';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
  };
  return { disk, calls: () => calls };
}

/** The generation folders on disk. */
export async function generations(root: string): Promise<string[]> {
  return (await readdir(join(root, 'files'))).sort();
}
