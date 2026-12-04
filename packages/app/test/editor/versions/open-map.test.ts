import { FIRST_VERSION_LABEL } from '@open-northland/editor/io';
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { describe, expect, it } from 'vitest';
import type { LibraryClient } from '../../../src/editor/library/client.js';
import type { SaveOutcome, StoredIdentity } from '../../../src/editor/save/saver.js';
import { createOpenMapVersions, type OpenMapVersionsDeps } from '../../../src/editor/versions/open-map.js';
import type { MapVersionStore, VersionPut } from '../../../src/editor/versions/store.js';

const MAP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const STAMP = { release: '0.9.1', at: '2026-12-03T18:00:00Z' };

const entry = (name: string, kind: 'manual' | 'auto', label: string | null): MapVersionEntry => ({
  ...(kind === 'manual' ? { kind } : { kind, reason: 'session' }),
  name,
  label,
  description: null,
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
  saved: SaveOutcome | (() => SaveOutcome) = savedOutcome(),
  storedIdentity: StoredIdentity | null = null,
  store: MapVersionStore = {
    list: async () => listed,
    put: async () => ({ kind: 'full' }),
    read: async (_mapId, name) => (listed.some((each) => each.name === name) ? new Uint8Array([1]) : null),
    remove: async () => 'removed',
  },
) {
  const asked: string[] = [];
  const outcome = (): SaveOutcome => (typeof saved === 'function' ? saved() : saved);
  const deps: OpenMapVersionsDeps = {
    saver: {
      mapId: MAP_ID,
      unsaved,
      savedAt: null,
      storedIdentity,
      save: async () => {
        asked.push('save');
        return outcome();
      },
      nameVersion: async ({ label }) => {
        asked.push(`name ${label}`);
        return outcome();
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

function savedOutcome(
  named: VersionPut = { kind: 'made', version: entry('Dolina 4.0.zip', 'manual', '4.0') },
): SaveOutcome {
  return { saved: true, mapId: MAP_ID, title: { pol: 'Dolina' }, named };
}

describe('the versions of the open map', () => {
  it('suggests the label after the newest named version, the first label without one', async () => {
    const listed = [entry('Auto/a session.zip', 'auto', '9.9'), entry('Dolina 4.0.zip', 'manual', '4.0')];
    expect(await versionsOf(listed).versions.naming.suggestNextLabel()).toBe('4.1');
    expect(await versionsOf([]).versions.naming.suggestNextLabel()).toBe(FIRST_VERSION_LABEL);
  });

  it('names a trimmed label and refuses one no map holds', async () => {
    const { versions, asked } = versionsOf([]);
    expect(await versions.naming.name({ label: '  4.0 ' }, false)).toMatchObject({
      kind: 'named',
      version: { label: '4.0' },
    });
    expect(await versions.naming.name({ label: '   ' }, false)).toEqual({ kind: 'badName' });
    expect(await versions.naming.name({ label: 'x'.repeat(65) }, false)).toEqual({ kind: 'badName' });
    const long = { label: '4.0', description: 'x'.repeat(2001) };
    expect(await versions.naming.name(long, false)).toEqual({ kind: 'badName' });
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

const OLD_ZIP = new Uint8Array([1]);
const NEW_ZIP = new Uint8Array([2]);
const OLD_40 = { ...entry('Dolina 4.0.zip', 'manual', '4.0'), revision: 3 };
const NEW_40 = { ...entry('Dolina 4.0 (2).zip', 'manual', '4.0'), revision: 5 };

/** A shelf holding `OLD_40`, whose save of label 4.0 keeps `NEW_40` unless `keep` is false, and whose
 *  removals fail where `removable` is false. */
function shelfOf(keep = true, removable = true) {
  const zips = new Map<string, readonly [MapVersionEntry, Uint8Array]>([[OLD_40.name, [OLD_40, OLD_ZIP]]]);
  const store: MapVersionStore = {
    list: async () => [...zips.values()].map(([version]) => version).reverse(),
    put: async () => ({ kind: 'full' }),
    read: async (_mapId, name) => zips.get(name)?.[1] ?? null,
    remove: async (_mapId, name) => (removable && zips.delete(name) ? 'removed' : 'failed'),
  };
  const saved = (): SaveOutcome => {
    if (!keep) return savedOutcome({ kind: 'full' });
    zips.set(NEW_40.name, [NEW_40, NEW_ZIP]);
    return savedOutcome({ kind: 'made', version: NEW_40 });
  };
  const identity = { revision: 5, version: { label: '4.0', revision: 5 } };
  const { versions } = versionsOf([], true, saved, identity, store);
  const labelled = async () =>
    Promise.all(
      (await store.list(MAP_ID))
        .filter((version) => version.label === '4.0')
        .map(async (version) => store.read(MAP_ID, version.name)),
    );
  return { versions, labelled };
}

describe('saving a version under a label a named version holds', () => {
  it('replaces every named version of the label, its spaces aside, and only with changes since', async () => {
    const listed = [OLD_40, entry('Dolina 4.1.zip', 'manual', '4.1'), entry('Auto/a.zip', 'auto', '4.0')];
    const at = (revision: number) => ({ revision, version: { label: '4.0', revision } });
    expect(
      await versionsOf(listed, false, savedOutcome(), at(4)).versions.naming.replaced({ label: ' 4.0 ' }),
    ).toEqual([OLD_40]);
    expect(
      await versionsOf(listed, true, savedOutcome(), at(3)).versions.naming.replaced({ label: '4.0' }),
    ).toEqual([OLD_40]);
    // Unchanged since that version: the save writes nothing and asks nothing.
    expect(
      await versionsOf(listed, false, savedOutcome(), at(3)).versions.naming.replaced({ label: '4.0' }),
    ).toEqual([]);
    expect(await versionsOf(listed).versions.naming.replaced({ label: '4.0 beta' })).toEqual([]);
    // The same label with another description is a save of its own, and replaces.
    const described = { label: '4.0', description: 'Nowe drogi.' };
    expect(
      await versionsOf(listed, false, savedOutcome(), at(3)).versions.naming.replaced(described),
    ).toEqual([OLD_40]);
  });

  it('keeps exactly one version of the label, holding the new content', async () => {
    const { versions, labelled } = shelfOf();
    expect(await versions.naming.name({ label: '4.0' }, true)).toEqual({ kind: 'replaced', version: NEW_40 });
    expect(await labelled()).toEqual([NEW_ZIP]);
  });

  it('leaves the old version where the new one was not kept', async () => {
    const { versions, labelled } = shelfOf(false);
    expect(await versions.naming.name({ label: '4.0' }, true)).toEqual({
      kind: 'notKept',
      put: { kind: 'full' },
    });
    expect(await labelled()).toEqual([OLD_ZIP]);
  });

  it('keeps both and says so where the old one cannot be removed', async () => {
    const { versions, labelled } = shelfOf(true, false);
    expect(await versions.naming.name({ label: '4.0' }, true)).toEqual({ kind: 'oldKept', version: NEW_40 });
    expect(await labelled()).toEqual([NEW_ZIP, OLD_ZIP]);
  });
});
