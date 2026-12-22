import { LOCALE_CODES } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { vocabularyProblems } from '../../../editor/test/support/vocabulary-problems.js';
import { loadEditorMessages } from '../../src/i18n/index.js';

describe('rule vocabulary', () => {
  it.each(LOCALE_CODES)(
    'gives %s a template for every goal and result, showing what English shows',
    async (locale) => {
      const english = await loadEditorMessages('eng');
      const own = await loadEditorMessages(locale);
      expect(vocabularyProblems(own.rules.vocabulary, english.rules.vocabulary)).toEqual([]);
    },
  );
});
