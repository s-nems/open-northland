import { describe, expect, it } from 'vitest';
import { missingFilesText } from '../../../../src/entries/editor/view/index.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

describe('missingFilesText', () => {
  it('names a few missing files and counts the rest of a long list', async () => {
    const words = await loadEditorMessages('eng');
    const files = (count: number) => Array.from({ length: count }, (_, n) => `m.sub-s${n + 1}.script.json`);
    expect(missingFilesText(files(2), words)).toBe(
      'These files of the map are missing: m.sub-s1.script.json, m.sub-s2.script.json.',
    );
    expect(missingFilesText(files(1024), words)).toBe(
      'These files of the map are missing: m.sub-s1.script.json, m.sub-s2.script.json, ' +
        'm.sub-s3.script.json, m.sub-s4.script.json and 1020 more.',
    );
  });
});
