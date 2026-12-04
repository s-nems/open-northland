import { MAX_VERSION_LABEL_CHARS, mapVersion } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { FIRST_VERSION_LABEL, nextVersionLabel, restoredIdentity } from '../../src/io/versions.js';
import { SAVE_STAMP, STORED_STAMP } from '../support/save-stamps.js';

describe('the next version label', () => {
  it.each([
    ['4.0', '4.1'],
    ['4.0.1', '4.0.2'],
    ['4.0.9', '4.0.10'],
    ['Beta 3', 'Beta 4'],
    ['v09', 'v10'],
    ['12345678901234567890', '12345678901234567891'],
  ])('follows %s with %s', (last, next) => expect(nextVersionLabel(last)).toBe(next));

  it('suggests nothing after a label without a trailing number', () => {
    expect(nextVersionLabel('Final')).toBe('');
    expect(nextVersionLabel('4.0 beta')).toBe('');
  });

  it('suggests the first label for a map never given one', () => {
    expect(nextVersionLabel(null)).toBe(FIRST_VERSION_LABEL);
  });

  it('suggests nothing a label would not hold', () => {
    expect(nextVersionLabel(`${'x'.repeat(MAX_VERSION_LABEL_CHARS - 1)}9`)).toBe('');
  });
});

describe('the identity of a restored version', () => {
  const current = { revision: 9, created: STORED_STAMP, saved: STORED_STAMP };

  it('takes the next revision and the label and description unchanged when the version was named as it stands', () => {
    const restored = {
      revision: 4,
      created: STORED_STAMP,
      saved: STORED_STAMP,
      version: { label: '4.0', description: 'Nowe drogi.', revision: 4 },
    };
    const identity = restoredIdentity(current, restored, SAVE_STAMP);
    expect(identity).toEqual({
      revision: 10,
      created: STORED_STAMP,
      saved: SAVE_STAMP,
      version: { label: '4.0', description: 'Nowe drogi.', revision: 10 },
    });
    expect(mapVersion({ identity })).toEqual({ label: '4.0', changed: false });
  });

  it('keeps a label given before the version as one with changes since', () => {
    const restored = {
      revision: 6,
      created: STORED_STAMP,
      saved: STORED_STAMP,
      version: { label: '4.0', revision: 4 },
    };
    const identity = restoredIdentity(current, restored, SAVE_STAMP);
    expect(identity.version).toEqual({ label: '4.0', revision: 8 });
    expect(mapVersion({ identity })).toEqual({ label: '4.0', changed: true });
  });

  it('grows past a version of a higher revision and names no label the version had none of', () => {
    const restored = { revision: 12, created: SAVE_STAMP, saved: STORED_STAMP };
    expect(restoredIdentity(current, restored, SAVE_STAMP)).toEqual({
      revision: 13,
      created: STORED_STAMP,
      saved: SAVE_STAMP,
    });
  });
});
