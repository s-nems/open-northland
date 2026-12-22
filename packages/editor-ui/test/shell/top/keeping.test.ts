// @vitest-environment jsdom
import { LocalImportError } from '@open-northland/content/local-import/client';
import { afterEach, expect, it, vi } from 'vitest';
import { editorMessages as words } from '../../../src/i18n/pol/index.js';
import type { ImportOutcome, LibraryClient } from '../../../src/library/client.js';
import type { HeldMap } from '../../../src/library/protocol.js';
import type { MapSaver } from '../../../src/save/saver.js';
import { createEditorHold } from '../../../src/shell/hold.js';
import { createTopBar } from '../../../src/shell/top/bar.js';
import { createMapKeeping } from '../../../src/shell/top/keeping.js';
import type { OpenMapVersions } from '../../../src/versions/open-map.js';
import { copiedModel, PACK, SAVED, storeRevision } from '../../save/support.js';
import { fixtureProblems } from '../../support/map-check.js';
import { MAP_ID, saverIn } from '../../support/saver.js';

vi.mock('@open-northland/content/local-import/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@open-northland/content/local-import/client')>()),
  // The file of these tests holds no map in the original format.
  convertLocalMap: async () => {
    throw new LocalImportError('no-map', 'no folder holds a map.dat');
  },
}));
vi.mock('@open-northland/content/local-import/view', () => ({ loadMapConversionView: async () => ({}) }));

const NEW_ID = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
const TITLE = { pol: 'Dolina' };
const FACTS = { version: null, revision: 3, savedAt: null, author: null };
/** The open map as the library holds it beside a newer file of it. */
const HELD: HeldMap = {
  mapId: MAP_ID,
  title: TITLE,
  revision: 'stored-revision',
  comparison: { verdict: 'newer', rulesDiffer: false, incoming: { ...FACTS, revision: 4 }, held: FACTS },
  replaceable: true,
  binned: false,
};

afterEach(() => document.body.replaceChildren());

/** The keeping of the open map `saver` saves, in whose library `importZip` answers for the picked file. */
function mounted(saver: MapSaver, importZip: LibraryClient['importZip']) {
  const model = copiedModel();
  const frame = document.body.appendChild(document.createElement('div'));
  const top = createTopBar(words.shell, document.createElement('nav'), () => undefined);
  frame.append(top.element);
  const hold = createEditorHold([frame]);
  const reopened: unknown[] = [];
  const copyStamp = () => ({ id: NEW_ID, made: SAVED, pack: PACK });
  createMapKeeping(
    {
      words,
      model,
      problems: fixtureProblems(model),
      saver,
      copyOf: 'map',
      copyStamp,
      versions: {
        working: () => ({ version: null, unsaved: false }),
        listen: () => () => undefined,
      } as Partial<OpenMapVersions> as OpenMapVersions,
      library: {
        store: () => null,
        gameMapName: () => undefined,
        worker: { importZip, dispose: () => undefined } as Partial<LibraryClient> as LibraryClient,
        kept: async () => true,
        mapsFolder: null,
        revision: storeRevision,
        now: () => Date.parse(SAVED.at),
        takenTitles: async () => [],
      },
      dialogs: { newMap: () => undefined, gameMaps: () => undefined, rows: async () => [] },
      onOpen: () => undefined,
      onRestored: (...asked) => reopened.push(asked),
      onNew: () => undefined,
      onLeave: () => undefined,
      onPlay: () => undefined,
    },
    {
      top,
      frame,
      scale: () => 1,
      toast: () => undefined,
      hold,
      pointerHeld: () => false,
      menus: () => ({ toggle: (popover) => popover.toggle(), closePopovers: () => undefined }),
      stage: () => 'terrain',
      shownSubMap: null,
      check: { sentence: () => '', open: () => undefined, show: () => undefined },
    },
  );
  /** „Wczytaj z pliku” of „Moje mapy” given a file. */
  const loadFile = (): void => {
    top.library.click();
    const picker = document.querySelector<HTMLInputElement>('.editor-library input[type="file"]');
    if (picker === null) throw new Error('the library has no file picker');
    const file = new File([new Uint8Array([0x50, 0x4b])], 'dolina.zip');
    Object.defineProperty(picker, 'files', { value: [file] });
    picker.dispatchEvent(new Event('change'));
  };
  return { loadFile, reopened, hold };
}

/** The open dialog titled `title`, once it shows. */
const dialog = (title: string): Promise<HTMLElement> =>
  vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`dialog[aria-label="${title}"]`);
    if (found === null) throw new Error(`no dialog "${title}"`);
    return found;
  });
const press = (within: HTMLElement, label: string): void => {
  const found = [...within.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.textContent === label || node.getAttribute('aria-label') === label,
  );
  if (found === undefined) throw new Error(`no button "${label}"`);
  found.click();
};

const replacedBy = (): ImportOutcome => ({
  kind: 'imported',
  map: { mapId: MAP_ID, title: TITLE, renamed: false, replaced: true, refused: null, players: [] },
});

it('asks about edits made while a file took the open map’s place, and opens it once they are a new map', async () => {
  const { saver, calls, turn } = saverIn({});
  const { loadFile, reopened, hold } = mounted(saver, async (_file, way) => {
    if (way.kind !== 'replace') return { kind: 'held', held: HELD };
    // The author closes the library while its worker writes the file, and goes on editing.
    press(await dialog(words.library.title), words.library.close);
    turn({ status: 'unsaved', unsaved: true });
    calls.next = { saved: false, failure: { kind: 'changed' } };
    return replacedBy();
  });
  loadFile();
  press(await dialog(words.mapFile.held.title), words.mapFile.held.replace);

  const asked = await dialog(words.shell.save.leave.title);
  expect(asked.textContent).toContain(words.shell.save.cause.changed);
  expect([reopened, hold.held]).toEqual([[], false]);
  calls.next = { saved: true, mapId: NEW_ID, title: TITLE };
  press(asked, words.shell.save.leave.saveAsNewAndLeave);
  await vi.waitFor(() => expect(reopened).toEqual([[MAP_ID, null]]));
  // The editor takes no edit any more while the file's map opens in its place.
  expect([calls.copies, hold.held]).toEqual([1, true]);
});

it('compares a file with the open map only once the preview behind its last save is stored', async () => {
  const { saver, calls } = saverIn({});
  let stored = (): void => undefined;
  calls.settled = new Promise((resolve) => {
    stored = resolve;
  });
  const compared: boolean[] = [];
  let previewStored = false;
  const { loadFile, reopened } = mounted(saver, async (_file, way) => {
    if (way.kind === 'replace') return replacedBy();
    compared.push(previewStored);
    // The first answer finds the open map held; the preview is stored in a later task.
    if (compared.length === 1)
      setTimeout(() => {
        previewStored = true;
        stored();
      });
    return { kind: 'held', held: HELD };
  });
  loadFile();
  press(await dialog(words.mapFile.held.title), words.mapFile.held.replace);
  await vi.waitFor(() => expect(reopened).toEqual([[MAP_ID, null]]));
  expect(compared).toEqual([false, true]);
});
