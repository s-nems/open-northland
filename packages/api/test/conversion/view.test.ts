import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { mapConversionViewPath } from '@open-northland/map-format';
import { afterEach, describe, expect, it } from 'vitest';
import { readConversionView, viewConverter } from '../../src/conversion/view.js';
import type { ArchiveConverter } from '../../src/conversion/worker-converter.js';
import { CONVERSION_VIEW, temporaryDir } from '../support/conversion-fixture.js';

const IR = 7;

describe('map conversion view', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  });

  it('reads the view of its IR version and refuses to go without it', async () => {
    dir = await temporaryDir();
    const path = join(dir, mapConversionViewPath(IR));
    await expect(readConversionView(dir, IR)).rejects.toThrow(path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(CONVERSION_VIEW));
    expect(await readConversionView(dir, IR)).toEqual(CONVERSION_VIEW);
    await expect(readConversionView(dir, IR + 1)).rejects.toThrow(/no map conversion view/);
  });

  it('gives no converter without the view, naming the file once in the log', async () => {
    dir = await temporaryDir();
    const logged: { event: string; fields?: Record<string, unknown> }[] = [];
    const unused: ArchiveConverter = {
      convert: () => Promise.reject(new Error('unused')),
      stop: async () => {},
    };
    const converter = await viewConverter(
      dir,
      IR,
      () => unused,
      (event, fields) => logged.push({ event, ...(fields === undefined ? {} : { fields }) }),
    );
    expect(converter).toBeNull();
    expect(logged).toEqual([
      {
        event: 'map conversions refused',
        fields: { error: expect.stringContaining(join(dir, mapConversionViewPath(IR))) },
      },
    ]);
  });
});
