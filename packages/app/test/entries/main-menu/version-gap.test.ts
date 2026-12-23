// @vitest-environment jsdom

import { downloadPage } from '@open-northland/client-shell/update/outdated';
import { messages } from '@open-northland/i18n';
import { expect, it } from 'vitest';
import { versionGapCard } from '../../../src/entries/main-menu/version-gap.js';

const pl = messages('pol');

it('sends an older desktop game to the download page, naming the version it needs', () => {
  const card = versionGapCard(
    { kind: 'outdated', required: '0.8.0' },
    'relay',
    { version: '0.7.0', web: false },
    pl,
  );
  expect([...card.querySelectorAll('dd')].map((dd) => dd.textContent)).toEqual(['0.7.0', '0.8.0']);
  const link = card.querySelector('a');
  expect(link?.textContent).toBe('Pobierz wersję 0.8.0');
  expect(link?.getAttribute('href')).toBe(downloadPage());
  expect(link?.target).toBe('_blank');
  expect(card.querySelector('button')).toBeNull();
});
