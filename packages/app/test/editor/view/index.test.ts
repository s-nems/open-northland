import { loadIr } from '@open-northland/content/ir/load';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { missingFilesText, openMapView } from '../../../src/editor/view/index.js';
import { dropEditorWorldPrestart, prestartEditorWorld } from '../../../src/editor/view/world/index.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

vi.mock('@open-northland/content/ir/load', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@open-northland/content/ir/load')>()),
  loadIr: vi.fn(),
}));
vi.mock('@open-northland/content/map-source/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@open-northland/content/map-source/index')>()),
  loadMapSources: () => Promise.resolve([]),
}));
vi.mock('../../../src/editor/view/world/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/editor/view/world/index.js')>()),
  prestartEditorWorld: vi.fn(),
  dropEditorWorldPrestart: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

describe('missingFilesText', () => {
  it('names a few missing files and counts the rest of a long list', async () => {
    const words = await loadEditorMessages('eng');
    const files = (count: number) => Array.from({ length: count }, (_, n) => `m.sub-s${n + 1}.script.json`);
    expect(missingFilesText(files(2), words)).toBe(
      'These files of the map are missing: m.sub-s1.script.json, m.sub-s2.script.json.',
    );
    expect(missingFilesText(files(1024), words)).toBe(
      'These files of the map are missing: m.sub-s1.script.json, m.sub-s2.script.json, ' +
        'm.sub-s3.script.json, m.sub-s4.script.json and 1020 more.',
    );
  });
});

describe('openMapView', () => {
  it('ends the worker started ahead when opening the map throws', async () => {
    const failure = new Error('content failed');
    vi.mocked(loadIr).mockRejectedValue(failure);
    const boot = { begin: () => Promise.resolve(), finish: () => Promise.resolve() };
    const request = { kind: 'skirmish', size: { width: 50, height: 50 }, ground: 'grass', name: '' } as const;
    await expect(
      openMapView(
        // The open fails before it draws anything.
        {} as HTMLCanvasElement,
        new URLSearchParams(),
        { request },
        await loadEditorMessages('eng'),
        boot,
        () => Promise.resolve(),
        () => null,
      ),
    ).rejects.toBe(failure);
    expect(prestartEditorWorld).toHaveBeenCalledOnce();
    expect(dropEditorWorldPrestart).toHaveBeenCalledOnce();
  });
});
