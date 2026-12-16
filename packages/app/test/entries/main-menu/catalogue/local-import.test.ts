// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapDat } from '../../../../../map-import/test/support/maps.js';
import { LocalImportError } from '../../../../src/content/local-import/client.js';
import type { LocalMapInput } from '../../../../src/content/local-import/input.js';
import * as install from '../../../../src/content/local-import/install.js';
import * as conversionView from '../../../../src/content/local-import/view.js';
import type { InstalledMapStore } from '../../../../src/content/map-source/store.js';
import * as menuImport from '../../../../src/editor/map-file/menu-import.js';
import { localImportControls } from '../../../../src/entries/main-menu/catalogue/local-import.js';
import { messages } from '../../../../src/i18n/index.js';

type Installed = Awaited<ReturnType<typeof install.installLocalMap>>;
type ConversionView = Awaited<ReturnType<typeof conversionView.loadMapConversionView>>;

const installed: LocalMapInput[] = [];

beforeEach(() => {
  // Spies, not `vi.mock`: another file may have loaded these modules first.
  vi.spyOn(conversionView, 'loadMapConversionView').mockResolvedValue({} as ConversionView);
  vi.spyOn(install, 'installLocalMap').mockImplementation(async (input) => {
    installed.push(input);
    return { skipped: [], maps: [], source: { record: { entryId: 'user-dropped' } } } as unknown as Installed;
  });
});

afterEach(() => {
  installed.length = 0;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('the catalogue’s import', () => {
  it('reads a dropped file while its drop lasts, since the browser empties the drop after it', async () => {
    const target = document.createElement('section');
    document.body.append(target);
    const changed: string[] = [];
    const controls = localImportControls({
      store: {} as InstalledMapStore,
      target,
      changed: async (entryId) => {
        changed.push(entryId);
      },
      manage: () => undefined,
    });
    const file = new File(['map'], 'mapa.zip');
    let during = true;
    const transfer = {
      types: ['Files'],
      get items() {
        return during ? [{ kind: 'file', getAsFile: () => file, webkitGetAsEntry: () => null }] : [];
      },
    };
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: transfer });
    target.dispatchEvent(drop);
    during = false;
    await vi.waitFor(() => expect(changed).toEqual(['user-dropped']));
    expect(installed.map((input) => input.name)).toEqual(['mapa.zip']);
    expect(controls.root.querySelector('.catalogue-import__status')?.textContent).not.toBe(
      messages().mapCatalogue.localImport.oneInput,
    );
    controls.dispose();
  });

  it('hands a file with no original map to the library, and says what came of it', async () => {
    vi.spyOn(install, 'installLocalMap').mockRejectedValue(new LocalImportError('no-map', 'none'));
    const ended: menuImport.MenuOwnMap[] = [
      { kind: 'held', mapId: 'own-map', text: 'Loaded it.' },
      { kind: 'refused', reason: 'It is damaged.' },
      { kind: 'cancelled' },
      { kind: 'noMap' },
    ];
    const read = vi.spyOn(menuImport, 'loadOwnMapFromMenu');
    const changed: string[] = [];
    const controls = localImportControls({
      store: {} as InstalledMapStore,
      target: document.createElement('section'),
      changed: async (entryId) => {
        changed.push(entryId);
      },
      manage: () => undefined,
    });
    const text = messages().mapCatalogue.localImport;
    const picker = controls.root.querySelector<HTMLInputElement>('input[type="file"]');
    const status = controls.root.querySelector('.catalogue-import__status');
    const cancel = controls.root.querySelector<HTMLButtonElement>('.main-menu__ghost');
    const said: (readonly [string | null | undefined, boolean | undefined])[] = [];
    for (const result of ended) {
      read.mockResolvedValueOnce(result);
      const file = new File(['map'], 'mapa.zip');
      Object.defineProperty(picker, 'files', { value: [file], configurable: true });
      picker?.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(cancel?.hidden).toBe(true));
      expect(read.mock.lastCall?.[0]).toMatchObject({ kind: 'archive', file });
      said.push([status?.textContent, status?.classList.contains('is-error')]);
    }
    expect(said).toEqual([
      ['Loaded it.', false],
      ['It is damaged.', true],
      [text.cancelled, false],
      [text.noMap, true],
    ]);
    expect(changed).toEqual(['own-map']);
    controls.dispose();
  });

  it('converts a lone map.dat as a folder of it, and reads a broken one as nothing else', async () => {
    const convert = vi.spyOn(install, 'installLocalMap');
    convert.mockRejectedValue(new LocalImportError('no-map', 'none'));
    const read = vi.spyOn(menuImport, 'loadOwnMapFromMenu');
    const controls = localImportControls({
      store: {} as InstalledMapStore,
      target: document.createElement('section'),
      changed: async () => undefined,
      manage: () => undefined,
    });
    const picker = controls.root.querySelector<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(picker, 'files', { value: [new File([new Uint8Array(mapDat())], 'Wyspa.dat')] });
    picker?.dispatchEvent(new Event('change'));
    await vi.waitFor(() =>
      expect(controls.root.querySelector('.catalogue-import__status')?.textContent).toBe(
        messages().mapCatalogue.localImport.noMap,
      ),
    );
    expect(convert.mock.lastCall?.[0]).toMatchObject({ kind: 'folder', files: [{ path: 'map.dat' }] });
    expect(read).not.toHaveBeenCalled();
    controls.dispose();
  });
});
