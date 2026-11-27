// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocalMapInput } from '../../../../src/content/local-import/input.js';
import type { InstalledMapStore } from '../../../../src/content/map-source/store.js';
import { localImportControls } from '../../../../src/entries/main-menu/catalogue/local-import.js';
import { messages } from '../../../../src/i18n/index.js';

const installed: LocalMapInput[] = [];
vi.mock('../../../../src/content/local-import/view.js', () => ({
  loadMapConversionView: async () => ({}),
}));
vi.mock('../../../../src/content/local-import/install.js', () => ({
  installLocalMap: async (input: LocalMapInput) => {
    installed.push(input);
    return { skipped: [], maps: [], source: { record: { entryId: 'user-dropped' } } };
  },
  reconvertLocalMap: async () => {
    throw new Error('no reconversion here');
  },
}));

afterEach(() => {
  installed.length = 0;
  document.body.replaceChildren();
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
});
