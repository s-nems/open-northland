import { describe, expect, it } from 'vitest';
import { editorText, loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { LOCALE_CODES } from '../../../src/i18n/index.js';

describe('loadEditorMessages', () => {
  it('loads each language its own catalogue', async () => {
    const titles = await Promise.all(
      LOCALE_CODES.map(async (locale) => (await loadEditorMessages(locale)).shell.title),
    );
    expect(new Set(titles).size).toBe(LOCALE_CODES.length);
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
