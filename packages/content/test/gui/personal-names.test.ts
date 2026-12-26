import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPersonalNames } from '../../src/gui/personal-names.js';

afterEach(() => vi.unstubAllGlobals());

describe('loadPersonalNames', () => {
  it('reads a language again whose file could not be fetched', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect((await loadPersonalNames('cht')).size).toBe(0);
    vi.stubGlobal('fetch', async () => Response.json({ 'viking-male': { Harald: '哈拉爾德' } }));
    expect((await loadPersonalNames('cht')).get('viking-male')?.get('Harald')).toBe('哈拉爾德');
  });

  it('asks for no file in a source language, whose pools already spell its names', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response(JSON.stringify({ 'viking-male': { Harald: '哈拉尔德' } })));
    });
    expect((await loadPersonalNames('eng')).size).toBe(0);
    const chs = await loadPersonalNames('chs');
    expect(chs.get('viking-male')?.get('Harald')).toBe('哈拉尔德');
    expect(fetched).toEqual([expect.stringMatching(/\/gui\/names\/chs\.json$/)]);
  });
});
