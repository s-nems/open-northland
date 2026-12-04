import { describe, expect, it } from 'vitest';
import { zipArchive } from '../../../src/editor-agent/claude-desktop/zip.js';
import { unzip } from './support.js';

const LOCAL_HEADER_BYTES = 30;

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

  it('fails the check of a reader that verifies every checksum once a byte of the data changes', () => {
    const archive = Buffer.from(zipArchive(entries));
    const flipped = Buffer.from(archive);
    const firstData = LOCAL_HEADER_BYTES + 'manifest.json'.length;
    flipped.writeUInt8(archive.readUInt8(firstData) ^ 1, firstData);
    expect(() => unzip(flipped)).toThrow();
  });

  it('deflates, and the same files give the same bytes', () => {
    const archive = zipArchive(entries);
    expect(archive.length).toBeLessThan(entries[1]?.bytes.length ?? 0);
    expect(Buffer.from(zipArchive(entries)).equals(Buffer.from(archive))).toBe(true);
  });
});
