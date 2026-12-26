// @vitest-environment jsdom
import type { VersionName } from '@open-northland/editor/io';
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { createVersionsPanel } from '../../src/versions/panel.js';
import type { MapVersions, NameOutcome } from '../../src/versions/stored-map.js';

const words = await loadEditorMessages('eng');

const OLD_40: MapVersionEntry = {
  kind: 'manual',
  name: 'Dolina 4.0.zip',
  label: '4.0',
  description: null,
  revision: 3,
  savedAt: null,
  release: '0.9.1',
  mapFormat: 1,
  madeAt: 0,
  size: 1,
};

afterEach(() => {
  document.body.replaceChildren();
});

/** The editor's panel over a map holding `OLD_40`, with the versions each save made. */
function panelOf(more: Partial<MapVersions> = {}) {
  const saves: { readonly name: VersionName; readonly replace: boolean }[] = [];
  const versions: MapVersions = {
    list: async () => [OLD_40],
    current: async () => ({ version: { label: '4.0', changed: true }, unsaved: true }),
    naming: {
      suggestNextLabel: async () => '4.1',
      replaced: async ({ label }) => (label === '4.0' ? [OLD_40] : []),
      name: async (name, replace): Promise<NameOutcome> => {
        saves.push({ name, replace });
        return { kind: replace ? 'replaced' : 'named', version: { ...OLD_40, name: 'Dolina 4.0 (2).zip' } };
      },
    },
    restore: async () => ({ kind: 'restored', mapId: 'm', before: 'Auto/kept.zip' }),
    openAsMap: async () => ({ kind: 'missing' }),
    exportFile: async () => ({ kind: 'missing' }),
    remove: async () => 'removed',
    listen: () => () => undefined,
    ...more,
  };
  const panel = createVersionsPanel({
    words,
    versions,
    mapName: null,
    scale: () => 1,
    trash: false,
    hold: () => undefined,
    reopen: null,
    openMap: () => undefined,
    say: () => undefined,
    closed: () => undefined,
  });
  panel.show();
  const input = document.querySelector<HTMLInputElement>('.editor-versions__input');
  const described = document.querySelector<HTMLTextAreaElement>('.editor-versions__description-field');
  const form = document.querySelector<HTMLFormElement>('.editor-versions__name');
  if (input === null || described === null || form === null)
    throw new Error('the panel has no field to save a version');
  const save = async (label: string, description = ''): Promise<void> => {
    input.value = label;
    described.value = description;
    form.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
  };
  const question = (): HTMLDialogElement | undefined =>
    [...document.querySelectorAll('dialog')].find(
      (dialog) => dialog.getAttribute('aria-label') === 'Version 4.0 already exists',
    );
  const press = (label: string): void =>
    [...(question()?.querySelectorAll('button') ?? [])].find((node) => node.textContent === label)?.click();
  return { input, described, save, question, press, saves };
}

describe('saving a version in the editor', () => {
  it('asks before replacing a named version of the label, and a cancel saves nothing', async () => {
    const { input, save, question, press, saves } = panelOf();
    await save('4.0');
    expect(question()?.textContent).toContain(words.versions.replace.warning);
    press(words.versions.restore.cancel);
    await new Promise((resolve) => setTimeout(resolve));
    expect([question(), saves, input.value, document.activeElement]).toEqual([undefined, [], '4.0', input]);
    await save('4.0');
    press(words.versions.replace.confirm);
    await new Promise((resolve) => setTimeout(resolve));
    expect(saves).toEqual([{ name: { label: '4.0' }, replace: true }]);
  });

  it('saves a new label without asking, its description trimmed, and then empties the description', async () => {
    const { described, save, question, saves } = panelOf();
    await save(' 4.1 ', '\n Nowe drogi.\r\nMniej wilków. \n');
    expect([question(), saves]).toEqual([
      undefined,
      [{ name: { label: '4.1', description: 'Nowe drogi.\nMniej wilków.' }, replace: false }],
    ]);
    expect(described.value).toBe('');
  });
});

it('says a version could not be read when the store fails, and answers the next press', async () => {
  const exportFile = vi
    .fn<MapVersions['exportFile']>()
    .mockRejectedValue(new Error('the database is closing'));
  panelOf({ exportFile });
  const download = await vi.waitFor(() => {
    const found = document.querySelector<HTMLButtonElement>(
      `.editor-version [aria-label="${words.versions.action.download}"]`,
    );
    if (found === null) throw new Error('no version is listed yet');
    return found;
  });
  download.click();
  await vi.waitFor(() => expect(document.body.textContent).toContain(words.versions.unavailable));
  download.click();
  expect(exportFile).toHaveBeenCalledTimes(2);
});

describe('undoing a restore', () => {
  const beforeRestore = (name: string, madeAt: number): MapVersionEntry => ({
    ...OLD_40,
    kind: 'auto',
    reason: 'beforeRestore',
    name,
    label: null,
    madeAt,
  });

  it('restores the version that restore kept, not one a clock set back dates after it, and says it is missing once removed', async () => {
    const kept = beforeRestore('Auto/kept.zip', 1);
    let entries: MapVersionEntry[] = [beforeRestore('Auto/ahead.zip', 2), kept, OLD_40];
    const said: string[] = [];
    const restore = vi.fn(async (name: string) =>
      entries.some((entry) => entry.name === name)
        ? ({ kind: 'restored', mapId: 'm', before: 'Auto/ahead.zip' } as const)
        : ({ kind: 'refused', failure: { kind: 'missing' } } as const),
    );
    const panel = createVersionsPanel({
      words,
      versions: {
        list: async () => entries,
        current: async () => ({ version: null, unsaved: false }),
        naming: null,
        restore,
        openAsMap: async () => ({ kind: 'missing' }),
        exportFile: async () => ({ kind: 'missing' }),
        remove: async () => 'removed',
        listen: () => () => undefined,
      },
      mapName: null,
      scale: () => 1,
      trash: false,
      hold: () => undefined,
      reopen: null,
      openMap: () => undefined,
      say: (text) => said.push(text),
      closed: () => undefined,
    });
    const { actions } = await panel.restoredNotice({ version: OLD_40.name, before: kept.name });
    const undo = [actions].flat().find((action) => action.label === words.versions.restored.undo);
    entries = entries.filter((entry) => entry !== kept);
    undo?.run();
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(restore.mock.calls).toEqual([[kept.name]]);
    expect(said[0]).toContain(words.versions.failure.missing);
  });
});
