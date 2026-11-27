import { MAX_TITLE_CHARS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { copyTitle } from '../../../../src/entries/editor/save/copy-name.js';

describe('the title of a copy', () => {
  it("names a copy whose title another listed map carries, each language's in that language", () => {
    const title = { pol: 'Dolina', eng: 'Valley' };
    expect(copyTitle(title, [{ pol: 'Bagna' }, title])).toEqual({
      pol: 'Dolina (kopia)',
      eng: 'Valley (copy)',
    });
  });

  it('keeps a title the author changed in any language before the first save', () => {
    const listed = [
      { pol: 'Dolina', eng: 'Valley' },
      { pol: 'Dolina (kopia)', eng: 'Valley (copy)' },
    ];
    expect(copyTitle({ pol: 'Moja dolina', eng: 'Valley' }, listed)).toBeNull();
    expect(copyTitle({ pol: 'Moja dolina' }, listed)).toBeNull();
  });

  it('names a further copy of the same name by the lowest free number', () => {
    const title = { pol: 'Dolina', eng: 'Valley' };
    const listed = [title, { pol: 'Dolina (kopia)', eng: 'Valley (copy)' }, { pol: 'Dolina (kopia 3)' }];
    expect(copyTitle(title, listed)).toEqual({ pol: 'Dolina (kopia 2)', eng: 'Valley (copy 2)' });
  });

  it('numbers a copy of a copy instead of nesting its copy name', () => {
    expect(copyTitle({ pol: 'Dolina (kopia)' }, [{ pol: 'Dolina (kopia)' }])).toEqual({
      pol: 'Dolina (kopia 2)',
    });
  });

  it("leaves a source name's spaces at its ends out of the copy name", () => {
    const title = { pol: 'KOLOS Z RODOS ' };
    expect(copyTitle(title, [title])).toEqual({ pol: 'KOLOS Z RODOS (kopia)' });
  });

  it('cuts a long name so the copy name stays within the format', () => {
    const long = { pol: 'x'.repeat(MAX_TITLE_CHARS) };
    const named = copyTitle(long, [long])?.pol ?? '';
    expect(named).toHaveLength(MAX_TITLE_CHARS);
    expect(named.endsWith(' (kopia)')).toBe(true);
  });
});
