import { describe, expect, it, vi } from 'vitest';
import { readMapFiles } from '../../../src/content/map/documents.js';

/** Any text the store serves as the editor's document; the reader passes it on unread. */
const EDITOR_TEXT = '{"editorFormat":1}';

describe("reading a map's files", () => {
  it('fetches nothing for an id that names no single file', async () => {
    const fetchFile = vi.fn(async () => new Response('{}'));
    for (const id of ['../ir', 'a/b', 'mapa.sub-s1', '']) {
      const { files, absent } = await readMapFiles(id, fetchFile, true);
      expect([files.documents, [...files.subMaps], absent]).toEqual([{}, [], []]);
    }
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("asks for the editor's document only from a store that holds one", async () => {
    const asked: string[] = [];
    const fetchFile = async (path: string) => {
      asked.push(path);
      return path.endsWith('.editor.json') ? new Response(EDITOR_TEXT) : new Response(null, { status: 404 });
    };
    const without = await readMapFiles('mapa', fetchFile, false);
    expect([without.files.editor, asked.filter((path) => path.endsWith('.editor.json'))]).toEqual([
      undefined,
      [],
    ]);
    const held = await readMapFiles('mapa', fetchFile, true);
    expect([held.files.editor, held.absent.some(({ file }) => file === 'mapa.editor.json')]).toEqual([
      EDITOR_TEXT,
      false,
    ]);
  });
});
