import type { MapFileSuffix } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  autoReasonOfName,
  autoVersionName,
  freeVersionName,
  manualVersionName,
  mapZipVersion,
} from '../src/map-versions.js';
import { mapZip } from '../src/map-zip.js';

const MAP = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** A map's zip whose meta document is `meta`, beside a terrain the facts never read. */
const zipWithMeta = (meta: unknown): Uint8Array =>
  mapZip(
    MAP,
    new Map<MapFileSuffix, Uint8Array>([
      ['.meta.json', text(JSON.stringify(meta))],
      ['.terrain.json', text('not even JSON')],
    ]),
  );

describe("a version's file name", () => {
  it('is the label of a named version, or its revision where the label leaves no name', () => {
    expect(manualVersionName('4.0 / beta', 3)).toBe('4.0 beta.zip');
    expect(manualVersionName('???', 3)).toBe('revision 3.zip');
    expect(manualVersionName(null, 7)).toBe('revision 7.zip');
    expect(manualVersionName('x'.repeat(64), 1)).toBe(`${'x'.repeat(60)}.zip`);
  });

  it('is the local minute and the reason of an automatic version, under Auto/, and reads back', () => {
    const name = autoVersionName(new Date(2026, 11, 3, 9, 5, 59), 'beforeRestore');
    expect(name).toBe('Auto/2026-12-03 09-05 before restore.zip');
    expect(autoReasonOfName('2026-12-03 09-05 before restore (2).zip')).toBe('beforeRestore');
    expect(autoReasonOfName('2026-12-03 09-05 session.zip')).toBe('session');
    expect(autoReasonOfName('my copy.zip')).toBeNull();
  });

  it('takes the first free number when its name is taken, case folded', () => {
    expect(freeVersionName('4.0.zip', ['3.0.zip'])).toBe('4.0.zip');
    expect(freeVersionName('Beta.zip', ['beta.zip', 'BETA (2).zip'])).toBe('Beta (3).zip');
  });
});

describe('what a version zip says of itself', () => {
  it('reads label, revision, saved time, release and format from the meta document alone', async () => {
    const facts = await mapZipVersion(
      zipWithMeta({
        header: { document: 'meta', format: 1, map: MAP },
        identity: {
          revision: 9,
          saved: { release: '0.9.0', at: '2026-12-03T14:05:00Z' },
          version: { label: '4.0', revision: 8 },
        },
      }),
    );
    expect(facts).toEqual({
      mapId: MAP,
      label: '4.0',
      revision: 9,
      savedAt: Date.UTC(2026, 11, 3, 14, 5),
      release: '0.9.0',
      mapFormat: 1,
    });
  });

  it('reads a newer format by its envelope, and nothing from bytes that hold no map', async () => {
    const newer = await mapZipVersion(zipWithMeta({ header: { format: 7 }, identity: { revision: 'x' } }));
    expect(newer).toEqual({
      mapId: MAP,
      label: null,
      revision: null,
      savedAt: null,
      release: '',
      mapFormat: 7,
    });
    expect(await mapZipVersion(zipWithMeta({ identity: { revision: 2 } }))).toBeNull();
    expect(await mapZipVersion(text('PK not a zip'))).toBeNull();
  });
});
