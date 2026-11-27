import { describe, expect, it } from 'vitest';
import { LocalImportError } from '../../../src/content/local-import/client.js';
import { fullStoreText, localImportMessage } from '../../../src/content/local-import/message.js';
import { MapStorageFullError } from '../../../src/content/map-source/installed.js';
import { messages } from '../../../src/i18n/index.js';

describe('local import messages', () => {
  it('maps typed failures and a full store to player-facing messages', () => {
    const text = messages().mapCatalogue.localImport;
    expect(localImportMessage(new LocalImportError('no-map', 'decoder details')).text).toBe(text.noMap);
    expect(localImportMessage(new MapStorageFullError())).toEqual({ text: text.full, full: true });
    // A catalogue download a full store refuses shows the same text.
    expect(fullStoreText(new MapStorageFullError())).toBe(text.full);
    expect(fullStoreText(new Error('a download failure'))).toBeNull();
  });
});
