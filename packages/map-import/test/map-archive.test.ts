import type { MapFileSuffix } from '@open-northland/map-format';
import { describe, expect, it, vi } from 'vitest';
import { readMapArchive } from '../src/map-archive.js';
import { mapZip } from '../src/map-zip.js';
import { encodeRar4, type RarEntry } from './support/rar.js';
import { unrarWasm } from './support/unrar.js';

const MAP = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const OTHER = '0c1b2a3f-4e5d-4c6b-9a8f-7e9d0c1b2a3f';
const MIB = 1024 * 1024;
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const FILES = new Map<MapFileSuffix, Uint8Array>([
  ['.meta.json', text('{"header":{"document":"meta"}}')],
  ['.texts.json', text('{"texts":{"t1":{"pol":"Łódź"}}}')],
  ['.asset-0123456789abcdef.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
]);
const META: RarEntry = { path: `${MAP}.meta.json`, bytes: text('{}') };

const wasm = async (): Promise<ArrayBuffer> => unrarWasm();
const packed = (folder = ''): Uint8Array =>
  encodeRar4([...FILES].map(([suffix, bytes]) => ({ path: `${folder}${MAP}${suffix}`, bytes })));

describe('a map packed into a RAR', () => {
  it('reads as the map’s zip does, at the root or in a folder', async () => {
    const zip = await readMapArchive(mapZip(MAP, FILES), wasm);
    expect(zip.ok).toBe(true);
    expect(await readMapArchive(packed(), wasm)).toEqual(zip);
    expect(await readMapArchive(packed('Dolina/'), wasm)).toEqual(zip);
  });

  it('asks for the decoder only for a RAR, and rejects without it', async () => {
    const unavailable = vi.fn(async (): Promise<ArrayBuffer> => {
      throw new Error('decoder offline');
    });
    expect((await readMapArchive(mapZip(MAP, FILES), unavailable)).ok).toBe(true);
    expect(unavailable).not.toHaveBeenCalled();
    await expect(readMapArchive(packed(), unavailable)).rejects.toThrow('decoder offline');
  });

  it.each<[string, readonly RarEntry[]]>([
    ['noMap', [{ path: 'notes.txt', bytes: text('x') }]],
    ['severalMaps', [META, { ...META, path: `${OTHER}.meta.json` }]],
    ['locked', [{ ...META, passworded: true }]],
    ['overfull', [META, { path: `${MAP}.terrain.json`, bytes: text('x'), declaredSize: 129 * MIB }]],
    ['damaged', [{ ...META, declaredSize: 1 }]],
    ['badName', [META, { path: '../evil.txt', bytes: text('x') }]],
    ['sameName', [META, { path: 'Notes.txt', bytes: text('x') }, { path: 'NOTES.TXT', bytes: text('y') }]],
  ])('is refused as a zip is: %s', async (refusal, entries) => {
    expect(await readMapArchive(encodeRar4(entries), wasm)).toEqual({ ok: false, refusal });
  });

  it('is damaged when a byte of a file differs, or when cut short or followed by other bytes', async () => {
    const rar = packed();
    const flipped = rar.slice();
    const at = rar.length >> 1;
    flipped[at] = (flipped[at] ?? 0) ^ 1;
    // The end block alone is missing: every file of the map is still whole.
    const cut = rar.subarray(0, rar.length - 7);
    for (const bytes of [flipped, cut, new Uint8Array([...rar, 0])])
      expect(await readMapArchive(bytes, wasm)).toEqual({ ok: false, refusal: 'damaged' });
  });
});
