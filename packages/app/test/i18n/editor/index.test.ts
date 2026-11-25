import { describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { LOCALE_CODES } from '../../../src/i18n/index.js';

describe('loadEditorMessages', () => {
  it('loads each language its own catalogue', async () => {
    const titles = await Promise.all(
      LOCALE_CODES.map(async (locale) => (await loadEditorMessages(locale)).shell.title),
    );
    expect(new Set(titles).size).toBe(LOCALE_CODES.length);
  });
});
