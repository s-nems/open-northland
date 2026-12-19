import { describe, expect, it } from 'vitest';
import { pictureSheetUrl } from '../../src/atlas-sheet/index.js';
import { atlasImagePath, contentUrl } from '../../src/url.js';

const PALETTED = { image: 'i.png', palette: 'AAAA', imageEncoding: 'index-coverage-png' } as const;

describe('a DOM picture of a stem', () => {
  it('shows a paletted sheet from its picture in colour, and a sheet in colour from itself', () => {
    expect(pictureSheetUrl({ ...PALETTED, picture: 'p.webp' })).toBe(contentUrl(atlasImagePath('p.webp')));
    expect(pictureSheetUrl({ image: 'c.webp' })).toBe(contentUrl(atlasImagePath('c.webp')));
    expect(pictureSheetUrl(PALETTED)).toBeNull();
  });
});
