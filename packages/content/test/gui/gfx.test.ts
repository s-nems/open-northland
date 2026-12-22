import { diag } from '@open-northland/platform/log';
import { describe, expect, it, vi } from 'vitest';
import { loadGuiStrings, loadObjectHelp } from '../../src/gui/gfx.js';

/** The history book loader: `/gui/history/<lang>.json` validated through the data schema, null otherwise. */

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 404, json: async () => body } as unknown as Response;
}

describe('loadObjectHelp', () => {
  it("fetches the language's help file and degrades to null without a valid one", async () => {
    const help = { goods: { 1: 'Water.' }, houses: {} };
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return jsonResponse(help);
    }) as unknown as typeof fetch;
    await expect(loadObjectHelp('pol', fetchImpl)).resolves.toEqual(help);
    expect(urls[0]).toContain('/gui/help/pol.json');

    const missing = vi.fn(async () => jsonResponse(null, false));
    await expect(loadObjectHelp('chs', missing as unknown as typeof fetch)).resolves.toBeNull();
    const warn = vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
    const malformed = vi.fn(async () => jsonResponse({ goods: {} }));
    await expect(loadObjectHelp('eng', malformed as unknown as typeof fetch)).resolves.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('loadGuiStrings', () => {
  it('asks again after a failed load and keeps a loaded table', async () => {
    const STRINGS = { goods: { '1': 'Wood' } };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(null, false))
      .mockResolvedValue(jsonResponse(STRINGS));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(loadGuiStrings('retry-lang')).resolves.toBeNull();
      await expect(loadGuiStrings('retry-lang')).resolves.toEqual(STRINGS);
      await expect(loadGuiStrings('retry-lang')).resolves.toEqual(STRINGS);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
