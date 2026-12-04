import { describe, expect, it } from 'vitest';
import { zipArchive } from '../../../src/editor-agent/claude-desktop/zip.js';
import { unzip } from './support.js';

describe('zipArchive', () => {
  const entries = [
    { name: 'manifest.json', bytes: Buffer.from('{"a":1}\n') },
    { name: 'server/proxy.cjs', bytes: Buffer.from('x'.repeat(10_000)) },
    { name: 'empty.txt', bytes: new Uint8Array() },
  ];

  it('gives back every file whole, in order, through its central directory', () => {
    const files = unzip(zipArchive(entries));
    expect([...files.keys()]).toEqual(['manifest.json', 'server/proxy.cjs', 'empty.txt']);
    for (const entry of entries) expect(files.get(entry.name)).toEqual(Buffer.from(entry.bytes));
  });

  it('deflates, and the same files give the same bytes', () => {
    const archive = zipArchive(entries);
    expect(archive.length).toBeLessThan(entries[1]?.bytes.length ?? 0);
    expect(Buffer.from(zipArchive(entries)).equals(Buffer.from(archive))).toBe(true);
  });
});
