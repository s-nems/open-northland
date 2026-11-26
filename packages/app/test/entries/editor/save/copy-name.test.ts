import { MAX_TITLE_CHARS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { copyTitle } from '../../../../src/entries/editor/save/copy-name.js';

describe('the title of a copy', () => {
  it("names each language's copy in that language, and a further copy by the lowest free number", () => {
    const title = { pol: 'Dolina', eng: 'Valley' };
    expect(copyTitle(title, [])).toEqual({ pol: 'Dolina (kopia)', eng: 'Valley (copy)' });
    expect(
      copyTitle(title, [{ pol: 'Dolina (kopia)', eng: 'Valley (copy)' }, { pol: 'Dolina (kopia 3)' }]),
    ).toEqual({ pol: 'Dolina (kopia 2)', eng: 'Valley (copy 2)' });
    // One language taken is enough to move on: the lists show one name per reader.
    expect(copyTitle(title, [{ eng: 'Valley (copy)' }])).toEqual({
      pol: 'Dolina (kopia 2)',
      eng: 'Valley (copy 2)',
    });
  });

  it('numbers a copy of a copy instead of nesting its copy name', () => {
    expect(copyTitle({ pol: 'Dolina (kopia)' }, [{ pol: 'Dolina (kopia)' }])).toEqual({
      pol: 'Dolina (kopia 2)',
    });
    expect(copyTitle({ pol: 'Dolina (kopia 2)' }, [])).toEqual({ pol: 'Dolina (kopia)' });
  });

  it('cuts a long name so the copy name stays within the format', () => {
    const named = copyTitle({ pol: 'x'.repeat(MAX_TITLE_CHARS) }, []).pol ?? '';
    expect(named).toHaveLength(MAX_TITLE_CHARS);
    expect(named.endsWith(' (kopia)')).toBe(true);
  });
});
