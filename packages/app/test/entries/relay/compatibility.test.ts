import { messages } from '@open-northland/i18n';
import { expect, it } from 'vitest';
import { compatibilityIssuesText } from '../../../src/entries/relay/compatibility.js';

it('names the member and the file that differ, and another release by both versions', () => {
  const copy = messages().net;
  const text = compatibilityIssuesText([
    { nick: 'Ania', kind: 'client', reason: 'mismatch' },
    { nick: 'Bartek', kind: 'map', reason: 'missing' },
    { nick: 'Cezary', kind: 'version', reason: 'mismatch', version: '0.7.0', expected: '0.8.0' },
  ]);
  expect(text).toContain(copy.compatibilityKinds.client);
  expect(text).toContain('Ania');
  expect(text).toContain(copy.compatibilityKinds.map);
  expect(text).toContain('Cezary');
  expect(text).toContain('0.7.0');
  expect(text).toContain('0.8.0');
});
