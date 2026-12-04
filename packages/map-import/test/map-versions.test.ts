import type { MapFileSuffix } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  autoReasonOfName,
  autoVersionName,
  freeVersionName,
  type MapVersionEntry,
  manualVersionName,
  mapZipVersion,
  versionFileName,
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
  it('is the title and label of a named version, its revision where the label leaves no name', () => {
    expect(manualVersionName('Wielka Kolonizacja', '4.0 / beta', 3)).toBe('Wielka Kolonizacja 4.0 beta.zip');
    expect(manualVersionName('Mapa', '???', 3)).toBe('Mapa revision 3.zip');
    expect(manualVersionName(null, null, 7)).toBe('revision 7.zip');
    expect(manualVersionName('t'.repeat(80), 'x'.repeat(64), 1)).toBe(
      `${'t'.repeat(60)} ${'x'.repeat(60)}.zip`,
    );
  });

  it("keeps a long name within a file system's bytes", () => {
    const name = manualVersionName('地'.repeat(60), '图'.repeat(60), 1);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
    expect(name.startsWith('地'.repeat(60))).toBe(true);
  });

  it('downloads an automatic version under the title, its time and reason', () => {
    const auto: MapVersionEntry = {
      kind: 'auto',
      reason: 'session',
      name: 'Auto/2026-12-03 14-05 session.zip',
      label: '4.0',
      description: null,
      revision: 9,
      savedAt: null,
      release: '0.9.0',
      mapFormat: 1,
      madeAt: 0,
      size: 1,
    };
    expect(versionFileName('Mapa', auto)).toBe('Mapa 2026-12-03 14-05 session.zip');
    expect(versionFileName('Mapa', { ...auto, kind: 'manual', name: 'x.zip' })).toBe('Mapa 4.0.zip');
  });

  it('is the local minute and the reason of an automatic version, under Auto/, and reads back', () => {
    const name = autoVersionName(new Date(2026, 11, 3, 9, 5, 59), 'beforeRestore');
    expect(name).toBe('Auto/2026-12-03 09-05 before restore.zip');
    expect(autoReasonOfName('2026-12-03 09-05 before restore (2).zip')).toBe('beforeRestore');
    expect(autoReasonOfName('2026-12-03 09-05 session.zip')).toBe('session');
    expect(autoReasonOfName('my copy.zip')).toBeNull();
    // A file the editor did not name is no automatic version, even one ending in a reason's words.
    expect(autoReasonOfName('x session.zip')).toBeNull();
    expect(autoReasonOfName('2026-12-03 09-05 old session.zip')).toBeNull();
    expect(autoReasonOfName('2026-12-03 09-05 session (copy).zip')).toBeNull();
    expect(autoReasonOfName('2026-12-03 09-05 session')).toBeNull();
  });

  it('takes the first free number when its name is taken, case folded', () => {
    expect(freeVersionName('4.0.zip', ['3.0.zip'])).toBe('4.0.zip');
    expect(freeVersionName('Beta.zip', ['beta.zip', 'BETA (2).zip'])).toBe('Beta (3).zip');
  });
});

describe('what a version zip says of itself', () => {
  it('reads label, description, revision, saved time, release and format from the meta document alone', async () => {
    const facts = await mapZipVersion(
      zipWithMeta({
        header: { document: 'meta', format: 1, map: MAP },
        title: { pol: 'Wielka Kolonizacja', eng: 'Great Colonisation' },
        language: 'pol',
        identity: {
          revision: 9,
          saved: { release: '0.9.0', at: '2026-12-03T14:05:00Z' },
          version: { label: '4.0', description: 'Nowe drogi.\nMniej wilków.', revision: 8 },
        },
      }),
    );
    expect(facts).toEqual({
      mapId: MAP,
      label: '4.0',
      description: 'Nowe drogi.\nMniej wilków.',
      revision: 9,
      savedAt: Date.UTC(2026, 11, 3, 14, 5),
      release: '0.9.0',
      mapFormat: 1,
      title: 'Wielka Kolonizacja',
    });
  });

  it('reads a newer format by its envelope, and nothing from bytes that hold no map', async () => {
    const newer = await mapZipVersion(zipWithMeta({ header: { format: 7 }, identity: { revision: 'x' } }));
    expect(newer).toEqual({
      mapId: MAP,
      label: null,
      description: null,
      revision: null,
      savedAt: null,
      release: '',
      mapFormat: 7,
      title: null,
    });
    expect(await mapZipVersion(zipWithMeta({ identity: { revision: 2 } }))).toBeNull();
    expect(await mapZipVersion(text('PK not a zip'))).toBeNull();
  });
});
