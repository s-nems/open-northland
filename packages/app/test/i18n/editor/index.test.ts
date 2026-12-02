import { describe, expect, it } from 'vitest';
import { editorEach, editorText, loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { LOCALE_CODES } from '../../../src/i18n/index.js';
import { editorWordsWithFold } from '../../editor/support/editor-words.js';

const EM_DASH = '\u2014';

/** Every text of a catalogue, however deep it nests. */
const textsOf = (entry: unknown): string[] =>
  typeof entry === 'string'
    ? [entry]
    : typeof entry === 'object' && entry !== null
      ? Object.values(entry).flatMap(textsOf)
      : [];

describe('loadEditorMessages', () => {
  it('loads each language its own catalogue', async () => {
    const titles = await Promise.all(
      LOCALE_CODES.map(async (locale) => (await loadEditorMessages(locale)).shell.title),
    );
    expect(new Set(titles).size).toBe(LOCALE_CODES.length);
  });

  it('writes no em-dash in any language', async () => {
    const dashed = await Promise.all(
      LOCALE_CODES.map(async (locale) =>
        textsOf(await loadEditorMessages(locale)).filter((text) => text.includes(EM_DASH)),
      ),
    );
    expect(dashed.flat()).toEqual([]);
  });
});

describe('editorText', () => {
  it("fills a step's catalogue text with its parameters, and shows a key the catalogue lacks as it is", async () => {
    const words = await loadEditorMessages('eng');
    expect(editorText(words, { key: 'shell.position', params: { x: 224, y: 264 } })).toBe(
      'Position: 224, 264 (hexes)',
    );
    expect(editorText(words, { key: 'terrain.steps.paint', params: {} })).toBe('terrain.steps.paint');
  });
});

describe('a folding sentence', () => {
  it('picks its plural form by the count of findings, and names one of them for the walk', async () => {
    const words = await editorWordsWithFold();
    const read = (count: number) => editorText(words, { key: 'test.lava', params: { count } }, 'pl');
    expect([read(1), read(3), read(5), read(22)]).toEqual([
      'Pole z lawą.',
      '3 pola z lawą.',
      '5 pól z lawą.',
      '22 pola z lawą.',
    ]);
    expect(editorText(words, { key: 'test.lava', params: {} }, 'pl')).toBe('test.lava');
    expect([editorEach(words, 'test.lava', 2, 3), editorEach(words, 'shell.position', 1, 2)]).toEqual([
      'pole 2 z 3',
      null,
    ]);
  });
});
