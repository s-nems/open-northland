import { versionName } from '@open-northland/editor/io';
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { parseRoomMapVersion } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import {
  beforeRestoreVersion,
  currentLine,
  nameOutcomeText,
  nameProblem,
  type PanelWords,
  restoredNotice,
  restoreFailureText,
  versionList,
  versionsButtonText,
} from '../../../src/editor/versions/panel-view.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

const TAG = 'en';
const FORMAT = 2;
const BUILD = { format: FORMAT, release: '0.9.2' };
const NOT_NAMED = { version: null, unsaved: false };
const KIB = 1024;
const MIB = KIB * KIB;
const MADE_AT = Date.UTC(2026, 11, 3, 14, 5);

const words = await loadEditorMessages('eng');
const panelWords: PanelWords = {
  versions: words.versions,
  save: words.shell.save,
  mapFile: words.mapFile,
  shell: words.shell,
};

function entry(fields: Partial<MapVersionEntry> & Pick<MapVersionEntry, 'name' | 'kind'>): MapVersionEntry {
  return {
    label: null,
    description: null,
    revision: 3,
    savedAt: null,
    release: '0.9.1',
    mapFormat: FORMAT,
    madeAt: MADE_AT,
    size: 40 * KIB,
    ...fields,
  } as MapVersionEntry;
}

describe("the versions panel's rows", () => {
  it('lists named and automatic versions apart, an automatic one by why the editor kept it', () => {
    const list = versionList(
      [
        entry({ name: 'Dolina 4.0.zip', kind: 'manual', label: '4.0', description: 'A\nB', size: 2 * MIB }),
        entry({
          name: 'Auto/2026-12-03 14-05 session.zip',
          kind: 'auto',
          reason: 'session',
          label: '3.0',
          description: 'C',
        }),
      ],
      words.versions,
      TAG,
      NOT_NAMED,
      BUILD,
    );
    expect(list.named.map((row) => [row.title, row.description])).toEqual([['4.0', 'A\nB']]);
    // An automatic version holds the description of the named one it is based on, not its own.
    expect(list.auto.map((row) => row.description)).toEqual([null]);
    expect(list.auto.map((row) => row.title)).toEqual(['Session start']);
    expect(list.named[0]?.facts).toContain('release 0.9.1');
    expect(list.named[0]?.facts).toContain('2 MiB');
    expect(list.auto[0]?.facts).toContain('based on 3.0');
    expect(list.auto[0]?.facts).toContain('40 KiB');
    expect(list.auto[0]?.called).toMatch(/^Session start, /);
    expect(list.total).toBe('Versions of this map take 2 MiB in total.');
    expect(
      versionList([entry({ name: 'b.zip', kind: 'manual', label: 'b' })], words.versions, TAG, NOT_NAMED, {
        ...BUILD,
        release: '0.9.1',
      }).named[0]?.facts,
    ).not.toContain('release');
  });

  it('marks the newest named version the working copy equals or moved on from, and no other row', () => {
    const listed = [
      entry({ name: 'Dolina 2.0.zip', kind: 'manual', label: '2.0' }),
      entry({ name: 'Auto/a beforeRestore.zip', kind: 'auto', reason: 'beforeRestore', label: '1.0' }),
      entry({ name: 'Dolina 1.0.zip', kind: 'manual', label: '1.0' }),
    ];
    const marks = (version: { label: string; changed: boolean } | null) => {
      const list = versionList(listed, words.versions, TAG, { version, unsaved: false }, BUILD);
      return [...list.named, ...list.auto].map((row) => row.now);
    };
    expect(marks({ label: '1.0', changed: false })).toEqual([null, 'now', null]);
    expect(marks({ label: '1.0', changed: true })).toEqual([null, 'now, with changes', null]);
    expect(marks({ label: '3.0', changed: false })).toEqual([null, null, null]);
    expect(marks(null)).toEqual([null, null, null]);
  });

  it('names the map format only where it is not this build’s, and refuses a newer one', () => {
    const [older, same, newer] = versionList(
      [
        entry({ name: 'a.zip', kind: 'manual', label: 'a', mapFormat: FORMAT - 1 }),
        entry({ name: 'b.zip', kind: 'manual', label: 'b' }),
        entry({ name: 'c.zip', kind: 'manual', label: 'c', mapFormat: FORMAT + 1 }),
      ],
      words.versions,
      TAG,
      NOT_NAMED,
      BUILD,
    ).named;
    expect(older?.facts).toContain(`map format ${FORMAT - 1}`);
    expect(older?.newer).toBeNull();
    expect(same?.facts).not.toContain('map format');
    expect(newer?.newer).toContain(`map format ${FORMAT + 1}`);
  });

  it('tells named versions of one label apart by their revision', () => {
    const [newer, older, other] = versionList(
      [
        entry({ name: 'Dolina 1.0 (2).zip', kind: 'manual', label: '1.0', revision: 7 }),
        entry({ name: 'Dolina 1.0.zip', kind: 'manual', label: '1.0 ', revision: 4 }),
        entry({ name: 'Dolina 2.0.zip', kind: 'manual', label: '2.0', revision: 9 }),
      ],
      words.versions,
      TAG,
      NOT_NAMED,
      BUILD,
    ).named;
    expect([newer?.facts, older?.facts]).toEqual([
      expect.stringContaining('Revision 7'),
      expect.stringContaining('Revision 4'),
    ]);
    expect(other?.facts).not.toContain('Revision');
  });

  it('has no total without a version', () => {
    expect(versionList([], words.versions, TAG, NOT_NAMED, BUILD).total).toBeNull();
  });
});

describe("the versions panel's messages", () => {
  it("says the working copy's version, on the panel and on the top bar's button", () => {
    const changed = { label: '4.0', changed: true };
    expect(currentLine(changed, words.versions)).toBe('Now: 4.0 + changes');
    expect(currentLine({ label: '4.0', changed: false }, words.versions)).toBe('Now: 4.0');
    expect(currentLine(null, words.versions)).toBe('Now: no named version yet');
    expect(versionsButtonText(changed, words.versions).label).toBe('4.0 + changes');
    expect(versionsButtonText(changed, words.versions).tip).toMatch(/^Now: 4\.0 \+ changes\. /);
    expect(versionsButtonText(null, words.versions)).toEqual({
      label: words.versions.open,
      tip: words.versions.openTip,
    });
  });

  it('says what a restore did, and finds the way back in the newest version kept before a restore', () => {
    const before = entry({ name: 'Auto/b beforeRestore.zip', kind: 'auto', reason: 'beforeRestore' });
    const listed = [
      entry({ name: 'Auto/c session.zip', kind: 'auto', reason: 'session' }),
      before,
      entry({ name: 'Auto/a beforeRestore.zip', kind: 'auto', reason: 'beforeRestore' }),
      entry({ name: 'Dolina 1.0.zip', kind: 'manual', label: '1.0' }),
    ];
    expect(beforeRestoreVersion(listed)).toBe(before);
    expect(beforeRestoreVersion(listed.slice(3))).toBeUndefined();
    expect(restoredNotice(listed, 'Dolina 1.0.zip', words.versions, TAG)).toBe(
      'Restored "1.0". The previous state of the map is kept as the automatic version "Before restore".',
    );
    expect(restoredNotice(listed, 'gone.zip', words.versions, TAG)).toContain('"gone.zip"');
  });

  it('refuses a label that is empty once trimmed, or a label or description longer than the format holds', () => {
    const problem = (label: string, description = '') =>
      nameProblem(versionName(label, description), words.versions, TAG);
    expect(problem('   ')).toBe(words.versions.name.empty);
    expect(problem('x'.repeat(65))).toContain('64');
    expect(problem(` ${'x'.repeat(64)} `)).toBeNull();
    expect(problem('4.0', ` ${'x'.repeat(2000)}\n`)).toBeNull();
    expect(problem('4.0', 'x'.repeat(2001))).toContain('2000');
  });

  it('refuses a label of more than one printable line, as the network does', () => {
    for (const label of ['4.0', 'Wersja zimowa', '版本 2', '4.0\nbis', 'a\u0007b', '\u202e1.0', 'a\u2028b']) {
      const announced = (() => {
        try {
          parseRoomMapVersion({ label, changed: false }, 'label');
          return true;
        } catch {
          return false;
        }
      })();
      const taken = nameProblem(versionName(label, ''), words.versions, TAG) === null;
      expect([label, taken]).toEqual([label, announced]);
    }
    expect(nameProblem(versionName('4.0\tbis', ''), words.versions, TAG)).toBe(words.versions.name.notLine);
  });

  it('tells a label saved without its kept copy apart from a version kept', () => {
    const outcome = { kind: 'notKept', put: { kind: 'full' } } as const;
    const kept = nameOutcomeText(outcome, { label: '4.0' }, panelWords, TAG, false);
    expect(kept).toEqual({
      text: `${words.versions.failure.notKept} ${words.versions.failure.full}`,
      kept: false,
    });
  });

  it('says why a restore went nowhere after the sentence that nothing was restored', () => {
    const lead = words.versions.restore.failed;
    expect(
      restoreFailureText(
        { kind: 'refused', failure: { kind: 'notKept', put: { kind: 'full' } } },
        panelWords,
      ),
    ).toBe(`${lead} ${words.versions.failure.beforeNotKept} ${words.versions.failure.full}`);
    expect(restoreFailureText({ kind: 'refused', failure: { kind: 'newer', format: 3 } }, panelWords)).toBe(
      `${lead} ${words.versions.failure.newer.replace('{format}', '3')}`,
    );
    expect(
      restoreFailureText(
        { kind: 'refused', failure: { kind: 'full', where: 'browser', needs: MIB } },
        panelWords,
      ),
    ).toMatch(new RegExp(`^${lead} Not enough room in the browser`));
  });
});
