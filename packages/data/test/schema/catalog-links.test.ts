import { expect, it } from 'vitest';
import { CatalogEntry, CatalogFile } from '../../src/index.js';

it('takes only web pages for the links a catalogue shows, since a link can name any server for it', () => {
  const page = (url: string) => CatalogEntry.shape.source.shape.page.safeParse(url).success;
  const file = (url: string) => CatalogFile.safeParse({ kind: 'external', url }).success;
  for (const takes of [page, file]) {
    expect(takes('https://maps.example.org/mapa/1')).toBe(true);
    expect(takes('http://maps.example.org/mapa/1')).toBe(true);
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) {
      expect(takes(url), url).toBe(false);
    }
  }
});
