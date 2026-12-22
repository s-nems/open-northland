import { LOCALE_CODES } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../src/i18n/index.js';

const EM_DASH = '\u2014';

/** Every text of a catalogue, however deep it nests. */
const textsOf = (entry: unknown): string[] =>
  typeof entry === 'string'
    ? [entry]
    : typeof entry === 'object' && entry !== null
      ? Object.values(entry).flatMap(textsOf)
      : [];

describe('loadEditorMessages', () => {
  it('writes no em-dash in any language', async () => {
    const dashed = await Promise.all(
      LOCALE_CODES.map(async (locale) =>
        textsOf(await loadEditorMessages(locale)).filter((text) => text.includes(EM_DASH)),
      ),
    );
    expect(dashed.flat()).toEqual([]);
  });
});
