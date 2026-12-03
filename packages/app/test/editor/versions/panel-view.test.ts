import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { describe, expect, it } from 'vitest';
import {
  currentLine,
  labelProblem,
  nameOutcomeText,
  type PanelWords,
  restoreFailureText,
  versionList,
} from '../../../src/editor/versions/panel-view.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

const TAG = 'en';
const FORMAT = 2;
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
        entry({ name: 'Dolina 4.0.zip', kind: 'manual', label: '4.0', size: 2 * MIB }),
        entry({ name: 'Auto/2026-12-03 14-05 session.zip', kind: 'auto', reason: 'session', label: '3.0' }),
      ],
      words.versions,
      TAG,
      FORMAT,
    );
    expect(list.named.map((row) => [row.title, row.badge])).toEqual([['4.0', 'named']]);
    expect(list.auto.map((row) => [row.title, row.badge])).toEqual([['Session start', 'automatic']]);
    expect(list.named[0]?.facts).toContain('release 0.9.1');
    expect(list.named[0]?.facts).toContain('2 MiB');
    expect(list.auto[0]?.facts).toContain('40 KiB');
    expect(list.auto[0]?.called).toMatch(/^Session start, /);
    expect(list.total).toBe('Versions of this map take 2 MiB in total.');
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
      FORMAT,
    ).named;
    expect(older?.facts).toContain(`map format ${FORMAT - 1}`);
    expect(older?.newer).toBeNull();
    expect(same?.facts).not.toContain('map format');
    expect(newer?.newer).toContain(`map format ${FORMAT + 1}`);
  });

  it('has no total without a version', () => {
    expect(versionList([], words.versions, TAG, FORMAT).total).toBeNull();
  });
});

describe("the versions panel's messages", () => {
  it('says the stored version, with its changes since, and a map without one', () => {
    const named = { revision: 7, version: { label: '4.0', revision: 5 } };
    expect(currentLine(named, words.versions)).toBe('Now: 4.0 + changes, revision 7');
    expect(currentLine({ revision: 5, version: { label: '4.0', revision: 5 } }, words.versions)).toBe(
      'Now: 4.0, revision 5',
    );
    expect(currentLine({ revision: 2 }, words.versions)).toBe('Now: no version yet, revision 2');
    expect(currentLine(null, words.versions)).toBeNull();
  });

  it('refuses a label that is empty once trimmed or longer than the format holds', () => {
    expect(labelProblem('   ', words.versions, TAG)).toBe(words.versions.name.empty);
    expect(labelProblem('x'.repeat(65), words.versions, TAG)).toContain('64');
    expect(labelProblem(` ${'x'.repeat(64)} `, words.versions, TAG)).toBeNull();
  });

  it('tells a label saved without its kept copy apart from a version kept', () => {
    const kept = nameOutcomeText({ kind: 'notKept', put: { kind: 'full' } }, '4.0', panelWords, TAG);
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
