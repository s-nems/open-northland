import { loadIr } from '@open-northland/content/ir/load';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { openMapView } from '../../src/view/index.js';
import { dropEditorWorldPrestart, prestartEditorWorld } from '../../src/view/world/index.js';

vi.mock('@open-northland/content/ir/load', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@open-northland/content/ir/load')>()),
  loadIr: vi.fn(),
}));
vi.mock('@open-northland/content/map-source/index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@open-northland/content/map-source/index')>()),
  loadMapSources: () => Promise.resolve([]),
}));
vi.mock('../../src/view/world/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/view/world/index.js')>()),
  prestartEditorWorld: vi.fn(),
  dropEditorWorldPrestart: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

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
        { swap: () => Promise.resolve(), presentationPack: () => null },
      ),
    ).rejects.toBe(failure);
    expect(prestartEditorWorld).toHaveBeenCalledOnce();
    expect(dropEditorWorldPrestart).toHaveBeenCalledOnce();
  });
});
