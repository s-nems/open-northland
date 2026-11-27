import { describe, expect, it, vi } from 'vitest';
import { readMapFiles } from '../../../src/content/map/documents.js';

describe("reading a map's files", () => {
  it('fetches nothing for an id that names no single file', async () => {
    const fetchFile = vi.fn(async () => new Response('{}'));
    for (const id of ['../ir', 'a/b', 'mapa.sub-s1', '']) {
      const { files, absent } = await readMapFiles(id, fetchFile);
      expect([files.documents, [...files.subMaps], absent]).toEqual([{}, [], []]);
    }
    expect(fetchFile).not.toHaveBeenCalled();
  });
});
