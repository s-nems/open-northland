import { type ClientMessage, MAX_CLIENT_MESSAGE_BYTES, MAX_NICK_LENGTH } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import { readsAsBlob } from '../../src/host/blob-shape.js';

const FIELDS = { kind: 'blob', tick: Number.MAX_SAFE_INTEGER } as const;
const bytes = 'QUJD'.repeat(MAX_CLIENT_MESSAGE_BYTES / 4);
/** How often a costly part is there, as large a message as a blob. */
const MANY = MAX_CLIENT_MESSAGE_BYTES;

it('knows every blob a client sends, whatever the nick it is for and wherever that stands', () => {
  const nicks = [null, ...['\\', '"', '[', ':', ',', '界'].map((sign) => sign.repeat(MAX_NICK_LENGTH))];
  const blobs = nicks.flatMap((to): ClientMessage[] => [
    { ...FIELDS, to, type: 'snapshot', world: Number.MAX_SAFE_INTEGER, bytes },
    { ...FIELDS, bytes, to, type: 'map', tick: null, mapRevision: Number.MAX_SAFE_INTEGER },
    { ...FIELDS, to, type: 'initialSave', bytes },
    { ...FIELDS, bytes, to, type: 'save' },
  ]);
  for (const blob of blobs) expect(readsAsBlob(Buffer.from(JSON.stringify(blob)))).toBe(true);
});

it.each([
  ['a list of many', `[${'{},'.repeat(MANY)}{}]`],
  ['lists in lists', `${'['.repeat(MANY)}${']'.repeat(MANY)}`],
  ['objects in objects', `${'{"a":'.repeat(MANY)}1${'}'.repeat(MANY)}`],
  ['text full of escapes', JSON.stringify('\n'.repeat(MANY))],
  ['text no base64 holds', JSON.stringify('ż'.repeat(MANY))],
])('takes %s for no blob', (_what, value) => {
  expect(readsAsBlob(Buffer.from(`{"kind":"blob","type":"map","bytes":${value}}`))).toBe(false);
});
