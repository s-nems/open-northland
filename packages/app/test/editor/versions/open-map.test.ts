import { FIRST_VERSION_LABEL } from '@open-northland/editor/io';
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { describe, expect, it } from 'vitest';
import type { LibraryClient } from '../../../src/editor/library/client.js';
import type { SaveOutcome, StoredIdentity } from '../../../src/editor/save/saver.js';
import { createOpenMapVersions, type OpenMapVersionsDeps } from '../../../src/editor/versions/open-map.js';
import type { MapVersionStore } from '../../../src/editor/versions/store.js';

const MAP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const STAMP = { release: '0.9.1', at: '2026-12-03T18:00:00Z' };

const entry = (name: string, kind: 'manual' | 'auto', label: string | null): MapVersionEntry => ({
  ...(kind === 'manual' ? { kind } : { kind, reason: 'session' }),
  name,
  label,
  revision: 3,
  savedAt: null,
  release: '0.9.1',
  mapFormat: 1,
  madeAt: 0,
  size: 1,
});

/** The versions of a map with a saver that records what it was asked, and the zips in `held`. */
function versionsOf(
  listed: readonly MapVersionEntry[],
  unsaved = false,
  saved: SaveOutcome = savedOutcome(),
  storedIdentity: StoredIdentity | null = null,
) {
  const asked: string[] = [];
  const store: MapVersionStore = {
    list: async () => listed,
    put: async () => ({ kind: 'full' }),
    read: async (_mapId, name) => (listed.some((each) => each.name === name) ? new Uint8Array([1]) : null),
    remove: async () => 'removed',
  };
  const deps: OpenMapVersionsDeps = {
    saver: {
      mapId: MAP_ID,
      unsaved,
      savedAt: null,
      storedIdentity,
      save: async () => {
        asked.push('save');
        return saved;
      },
      nameVersion: async (label) => {
        asked.push(`name ${label}`);
        return saved;
      },
      listen: () => () => undefined,
    },
    versions: store,
    library: {
      restoreVersion: async (_mapId, name) => {
        asked.push(`restore ${name}`);
        return { restored: true };
      },
      importZip: async () => ({ kind: 'refused', failure: { kind: 'assets' } }),
    } satisfies Pick<LibraryClient, 'restoreVersion' | 'importZip'>,
    title: () => 'Dolina',
    stamp: () => STAMP,
    copyStamp: () => null,
    takenTitles: async () => [],
    deliver: async (_zip, name) => {
      asked.push(`deliver ${name}`);
      return { kind: 'saved', name };
    },
  };
  return { versions: createOpenMapVersions(deps), asked };
}

function savedOutcome(): SaveOutcome {
  return {
    saved: true,
    mapId: MAP_ID,
    title: { pol: 'Dolina' },
    named: { kind: 'made', version: entry('Dolina 4.0.zip', 'manual', '4.0') },
  };
}

describe('the versions of the open map', () => {
  it('suggests the label after the newest named version, the first label without one', async () => {
    const listed = [entry('Auto/a session.zip', 'auto', '9.9'), entry('Dolina 4.0.zip', 'manual', '4.0')];
    expect(await versionsOf(listed).versions.naming.suggestNextLabel()).toBe('4.1');
    expect(await versionsOf([]).versions.naming.suggestNextLabel()).toBe(FIRST_VERSION_LABEL);
  });

  it('names a trimmed label and refuses one no map holds', async () => {
    const { versions, asked } = versionsOf([]);
    expect(await versions.naming.name('  4.0 ')).toMatchObject({ kind: 'named', version: { label: '4.0' } });
    expect(await versions.naming.name('   ')).toEqual({ kind: 'badLabel' });
    expect(await versions.naming.name('x'.repeat(65))).toEqual({ kind: 'badLabel' });
    expect(asked).toEqual(['name 4.0']);
  });

  it('saves unsaved changes before a restore, and restores nothing when that save is refused', async () => {
    const listed = [entry('Dolina 4.0.zip', 'manual', '4.0')];
    const saving = versionsOf(listed, true);
    expect(await saving.versions.restore('Dolina 4.0.zip')).toEqual({ kind: 'restored', mapId: MAP_ID });
    expect(saving.asked).toEqual(['save', 'restore Dolina 4.0.zip']);
    const refused = versionsOf(listed, true, { saved: false, failure: { kind: 'changed' } });
    expect(await refused.versions.restore('Dolina 4.0.zip')).toEqual({
      kind: 'notSaved',
      failure: { kind: 'changed' },
    });
    expect(refused.asked).toEqual(['save']);
  });

  it('counts edits no save stored as changes of the named version', () => {
    const at40 = { revision: 7, version: { label: '4.0', revision: 7 } };
    expect(versionsOf([], false, savedOutcome(), at40).versions.working()).toEqual({
      version: { label: '4.0', changed: false },
      unsaved: false,
    });
    expect(versionsOf([], true, savedOutcome(), at40).versions.working()).toEqual({
      version: { label: '4.0', changed: true },
      unsaved: true,
    });
    expect(versionsOf([], true).versions.working()).toEqual({ version: null, unsaved: true });
  });

  it('downloads a version under the title and its own name', async () => {
    const { versions, asked } = versionsOf([entry('Auto/2026-12-03 14-05 session.zip', 'auto', null)]);
    await versions.exportFile('Auto/2026-12-03 14-05 session.zip');
    expect(asked).toEqual(['deliver Dolina 2026-12-03 14-05 session.zip']);
    expect(await versions.exportFile('gone.zip')).toEqual({ kind: 'missing' });
  });
});
