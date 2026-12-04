// @vitest-environment jsdom
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVersionsPanel } from '../../../src/editor/versions/panel.js';
import type { MapVersions, NameOutcome } from '../../../src/editor/versions/stored-map.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

const words = await loadEditorMessages('eng');

const OLD_40: MapVersionEntry = {
  kind: 'manual',
  name: 'Dolina 4.0.zip',
  label: '4.0',
  revision: 3,
  savedAt: null,
  release: '0.9.1',
  mapFormat: 1,
  madeAt: 0,
  size: 1,
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  document.body.replaceChildren();
});

/** The editor's panel over a map holding `OLD_40`, with the versions each save made. */
function panelOf() {
  const saves: { readonly label: string; readonly replace: boolean }[] = [];
  const versions: MapVersions = {
    list: async () => [OLD_40],
    current: async () => ({ version: { label: '4.0', changed: true }, unsaved: true }),
    naming: {
      suggestNextLabel: async () => '4.1',
      replaced: async (label) => (label.trim() === '4.0' ? [OLD_40] : []),
      name: async (label, replace): Promise<NameOutcome> => {
        saves.push({ label, replace });
        return { kind: replace ? 'replaced' : 'named', version: { ...OLD_40, name: 'Dolina 4.0 (2).zip' } };
      },
    },
    restore: async () => ({ kind: 'restored', mapId: 'm' }),
    openAsMap: async () => ({ kind: 'missing' }),
    exportFile: async () => ({ kind: 'missing' }),
    remove: async () => 'removed',
    listen: () => () => undefined,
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
  const form = document.querySelector<HTMLFormElement>('.editor-versions__name');
  if (input === null || form === null) throw new Error('the panel has no field to save a version');
  const save = async (label: string): Promise<void> => {
    input.value = label;
    form.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
  };
  const question = (): HTMLDialogElement | undefined =>
    [...document.querySelectorAll('dialog')].find(
      (dialog) => dialog.getAttribute('aria-label') === 'Version 4.0 already exists',
    );
  const press = (label: string): void =>
    [...(question()?.querySelectorAll('button') ?? [])].find((node) => node.textContent === label)?.click();
  return { input, save, question, press, saves };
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
    expect(saves).toEqual([{ label: '4.0', replace: true }]);
  });

  it('saves a new label without asking', async () => {
    const { save, question, saves } = panelOf();
    await save('4.1');
    expect([question(), saves]).toEqual([undefined, [{ label: '4.1', replace: false }]]);
  });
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

  it('restores the version that restore kept, and says it is missing once removed', async () => {
    const kept = beforeRestore('Auto/kept.zip', 2);
    let entries: MapVersionEntry[] = [kept, beforeRestore('Auto/older.zip', 1), OLD_40];
    const said: string[] = [];
    const restore = vi.fn(async (name: string) =>
      entries.some((entry) => entry.name === name)
        ? ({ kind: 'restored', mapId: 'm' } as const)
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
    const { actions } = await panel.restoredNotice(OLD_40.name);
    const undo = [actions].flat().find((action) => action.label === words.versions.restored.undo);
    entries = entries.filter((entry) => entry !== kept);
    undo?.run();
    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(restore.mock.calls).toEqual([[kept.name]]);
    expect(said[0]).toContain(words.versions.failure.missing);
  });
});
